import type { Outcome } from '../domain/types';
import { AFFIRMATION, buildCycle, type Queue } from './queue';
import { displaySeconds, type SayResult } from './speech';
import { SessionTimer } from './timer';

const GAP_MS = 8000;
const FADE_MS = 2000;

export interface SpeakerLike {
  say(text: string): Promise<SayResult>;
  cancel(): void;
}

export interface EnginePorts {
  /** null → text-only from the start (R22). */
  speaker: SpeakerLike | null;
  wakeLock: { acquire(): void; release(): void };
  ambient: { play(): void; pause(): void; fadeOut(ms: number): void };
  /** Status or current item changed. */
  onChange(): void;
  onEnd(outcome: Outcome, elapsedMs: number): void;
}

export type EngineStatus = 'running' | 'paused' | 'completed' | 'ended_early';

/**
 * R20–R26, R41: plays the affirmation and cycles of items with 8 s gaps until the timer ends.
 * All playback deadlines are in session-elapsed ms, so pausing freezes them.
 */
export class SessionEngine {
  status: EngineStatus = 'running';
  currentText: string | null = null;
  textOnly: boolean;
  banner: 'text-only' | null = null;
  phase: 'idle' | 'present' | 'gap' = 'idle';

  private timer: SessionTimer;
  private upcoming: string[] = [];
  private showUntil = 0;
  private gapUntil = 0;
  private token = 0;
  private stalls = 0;
  private started = false;

  constructor(
    private o: { plannedSeconds: number; queue: Queue; randInt: (n: number) => number; ports: EnginePorts; ambient: boolean; elapsedMs?: number },
  ) {
    this.timer = new SessionTimer(o.plannedSeconds, o.elapsedMs ?? 0);
    this.textOnly = o.ports.speaker === null;
    if (this.textOnly) this.banner = 'text-only';
  }

  get elapsedMs(): number {
    return this.timer.elapsedMs;
  }

  get plannedSeconds(): number {
    return this.o.plannedSeconds;
  }

  remainingLabel(): string {
    return this.timer.remainingLabel();
  }

  start(now: number): void {
    if (this.started) return;
    this.started = true;
    this.status = 'running';
    this.timer.run(now);
    this.o.ports.wakeLock.acquire();
    if (this.o.ambient) this.o.ports.ambient.play();
    this.next();
  }

  tick(now: number): void {
    if (this.status !== 'running') return;
    const r = this.timer.tick(now);
    if (r === 'gap') return this.pause(now);
    if (r === 'done') return this.finish('completed', this.timer.elapsedMs);
    const e = this.timer.elapsedMs;
    if (this.phase === 'present' && this.textOnly && e >= this.showUntil) this.beginGap();
    else if (this.phase === 'gap' && e >= this.gapUntil) this.next();
  }

  pause(_now?: number): void {
    if (this.status !== 'running') return;
    this.timer.stop();
    this.status = 'paused';
    this.token++;
    this.o.ports.speaker?.cancel();
    if (this.o.ambient) this.o.ports.ambient.pause();
    this.o.ports.wakeLock.release();
    this.o.ports.onChange();
  }

  resume(now: number): void {
    if (this.status !== 'paused') return;
    this.status = 'running';
    this.timer.run(now);
    this.o.ports.wakeLock.acquire();
    if (this.o.ambient) this.o.ports.ambient.play();
    if (this.phase === 'present' && this.currentText !== null) this.present(this.currentText);
    else this.o.ports.onChange();
  }

  end(now: number): void {
    if (this.status === 'running') {
      const e = this.timer.measureAt(now);
      this.finish(e >= this.o.plannedSeconds * 1000 ? 'completed' : 'ended_early', e);
    } else if (this.status === 'paused') {
      this.finish('ended_early', this.timer.elapsedMs);
    }
  }

  private finish(outcome: Outcome, elapsedMs: number): void {
    const wasRunning = this.status === 'running';
    this.timer.stop();
    this.status = outcome;
    this.token++;
    this.o.ports.speaker?.cancel();
    if (this.o.ambient && wasRunning) {
      if (outcome === 'completed') this.o.ports.ambient.fadeOut(FADE_MS);
      else this.o.ports.ambient.pause();
    }
    if (wasRunning) this.o.ports.wakeLock.release();
    this.o.ports.onChange();
    this.o.ports.onEnd(outcome, elapsedMs);
  }

  private next(): void {
    if (this.upcoming.length === 0) this.upcoming = [AFFIRMATION, ...buildCycle(this.o.queue, this.o.randInt)];
    this.present(this.upcoming.shift()!);
  }

  private present(text: string): void {
    this.currentText = text;
    this.phase = 'present';
    const t = ++this.token;
    if (this.textOnly || !this.o.ports.speaker) {
      this.showUntil = this.timer.elapsedMs + displaySeconds(text) * 1000;
    } else {
      this.o.ports.speaker.say(text).then((r) => this.onSaid(t, r));
    }
    this.o.ports.onChange();
  }

  private onSaid(t: number, r: SayResult): void {
    if (t !== this.token || this.status !== 'running' || this.phase !== 'present') return;
    switch (r) {
      case 'cancelled':
        return;
      case 'interrupted':
        return this.pause();
      case 'failed':
        this.toTextOnly();
        return this.beginGap();
      case 'stalled':
        if (++this.stalls >= 2) this.toTextOnly();
        return this.beginGap();
      case 'ended':
        return this.beginGap();
    }
  }

  private toTextOnly(): void {
    this.textOnly = true;
    this.banner = 'text-only';
  }

  private beginGap(): void {
    this.phase = 'gap';
    this.gapUntil = this.timer.elapsedMs + GAP_MS;
    this.o.ports.onChange();
  }
}
