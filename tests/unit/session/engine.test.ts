import { test, expect } from 'vitest';
import { SessionEngine, type EnginePorts, type SpeakerLike } from '../../../src/session/engine';
import { AFFIRMATION, type Queue } from '../../../src/session/queue';
import type { SayResult } from '../../../src/session/speech';
import type { Outcome } from '../../../src/domain/types';

class FakeSpeaker implements SpeakerLike {
  said: Array<{ text: string; at: number }> = [];
  cancels = 0;
  now = 0;
  private pending: ((r: SayResult) => void) | null = null;
  say(text: string): Promise<SayResult> {
    this.said.push({ text, at: this.now });
    return new Promise((r) => (this.pending = r));
  }
  cancel(): void {
    this.cancels++;
    const p = this.pending;
    this.pending = null;
    p?.('cancelled');
  }
  finish(r: SayResult = 'ended'): void {
    const p = this.pending;
    this.pending = null;
    p?.(r);
  }
  get speaking(): boolean {
    return this.pending !== null;
  }
}

const flush = () => new Promise((r) => setTimeout(r, 0));

function personQueue(texts: string[]): Queue {
  return { target_type: 'person', group_id: null, person_ids: ['p'], items: texts.map((text) => ({ personId: 'p', label: 'P', text })) };
}

function harness(opts: { texts?: string[]; planned?: number; speaker?: boolean; ambient?: boolean } = {}) {
  const log: string[] = [];
  const ended: Array<[Outcome, number]> = [];
  const speaker = new FakeSpeaker();
  const ports: EnginePorts = {
    speaker: opts.speaker === false ? null : speaker,
    wakeLock: { acquire: () => log.push('wake:acquire'), release: () => log.push('wake:release') },
    ambient: { play: () => log.push('amb:play'), pause: () => log.push('amb:pause'), fadeOut: (ms) => log.push(`amb:fade:${ms}`) },
    onChange: () => {},
    onEnd: (o, e) => ended.push([o, e]),
  };
  const engine = new SessionEngine({ plannedSeconds: opts.planned ?? 300, queue: personQueue(opts.texts ?? ['a', 'b']), randInt: () => 0, ports, ambient: opts.ambient ?? false });
  let now = 0;
  const h = {
    engine, speaker, log, ended,
    get now() { return now; },
    start() { engine.start(now); },
    /** Advance in 250 ms ticks up to `to`, letting promises settle each tick. */
    async to(to: number) {
      while (now < to) {
        now = Math.min(to, now + 250);
        speaker.now = now;
        engine.tick(now);
        await flush();
      }
    },
  };
  return h;
}

test('AC23: A, a, b, A, a, b … with an 8 s gap after each', async () => {
  const h = harness();
  h.start();
  await flush();
  expect(h.speaker.said[0]).toEqual({ text: AFFIRMATION, at: 0 });
  for (let i = 0; i < 6; i++) {
    await h.to(h.now + 2000);
    const spokenBefore = h.speaker.said.length;
    const doneAt = h.now;
    h.speaker.finish();
    await flush();
    expect(h.engine.currentText).toBe(h.speaker.said[spokenBefore - 1].text);
    await h.to(doneAt + 7750);
    expect(h.speaker.said.length).toBe(spokenBefore);
    expect(h.engine.currentText).toBe(h.speaker.said[spokenBefore - 1].text);
    await h.to(doneAt + 8250);
    expect(h.speaker.said.length).toBe(spokenBefore + 1);
    expect(Math.abs(h.speaker.said[spokenBefore].at - (doneAt + 8000))).toBeLessThanOrEqual(250);
  }
  expect(h.speaker.said.map((s) => s.text)).toEqual([AFFIRMATION, 'a', 'b', AFFIRMATION, 'a', 'b', AFFIRMATION]);
});

test('single-point target alternates the affirmation and the point', async () => {
  const h = harness({ texts: ['only'] });
  h.start();
  for (let i = 0; i < 4; i++) {
    await flush();
    h.speaker.finish();
    await h.to(h.now + 8250);
  }
  expect(h.speaker.said.map((s) => s.text).slice(0, 4)).toEqual([AFFIRMATION, 'only', AFFIRMATION, 'only']);
});

test('AC26: the timer ends mid-utterance → cancel, completed, fade 2 s', async () => {
  const h = harness({ planned: 60, ambient: true });
  h.start();
  await h.to(59_750);
  expect(h.engine.remainingLabel()).toBe('00:01');
  h.speaker.finish();
  await h.to(h.now);
  await h.to(60_000);
  expect(h.engine.status).toBe('completed');
  expect(h.ended).toEqual([['completed', 60_000]]);
  expect(h.log).toContain('amb:fade:2000');
  expect(h.log.at(-1)).toBe('wake:release');
});

test('AC26: completion cancels speech in progress', async () => {
  const h = harness({ planned: 60 });
  h.start();
  await h.to(50_000);
  h.speaker.finish();
  await h.to(58_500);
  expect(h.speaker.speaking).toBe(true);
  const cancels = h.speaker.cancels;
  await h.to(60_000);
  expect(h.speaker.cancels).toBe(cancels + 1);
  expect(h.engine.status).toBe('completed');
});

test('AC27: pause cancels speech and freezes elapsed until resume', async () => {
  const h = harness();
  h.start();
  await h.to(1000);
  h.engine.pause(h.now);
  expect(h.engine.status).toBe('paused');
  expect(h.speaker.cancels).toBe(1);
  const frozen = h.engine.elapsedMs;
  await h.to(20_000);
  expect(h.engine.elapsedMs).toBe(frozen);
  expect(h.engine.status).toBe('paused');
});

test('AC28: pause mid-item restarts it; pause 3 s into a gap leaves 5 s', async () => {
  const h = harness();
  h.start();
  await h.to(1000);
  h.engine.pause(h.now);
  await h.to(5000);
  h.engine.resume(h.now);
  await flush();
  expect(h.speaker.said.map((s) => s.text)).toEqual([AFFIRMATION, AFFIRMATION]);

  h.speaker.finish();
  const gapStart = h.now;
  await h.to(gapStart + 3000);
  h.engine.pause(h.now);
  await h.to(gapStart + 30_000);
  const resumedAt = h.now;
  h.engine.resume(resumedAt);
  await h.to(resumedAt + 4750);
  expect(h.speaker.said).toHaveLength(2);
  await h.to(resumedAt + 5250);
  expect(h.speaker.said).toHaveLength(3);
  expect(Math.abs(h.speaker.said[2].at - (resumedAt + 5000))).toBeLessThanOrEqual(250);
});

test('AC64: text-only items restart with their full display time', async () => {
  const h = harness({ speaker: false, texts: ['x'.repeat(100)] });
  h.start();
  expect(h.engine.textOnly).toBe(true);
  expect(h.engine.banner).toBe('text-only');
  expect(h.engine.currentText).toBe(AFFIRMATION);
  await h.to(2750);
  expect(h.engine.phase).toBe('present');
  await h.to(3000);
  expect(h.engine.phase).toBe('gap');
  await h.to(11_000);
  expect(h.engine.currentText).toBe('x'.repeat(100));
  expect(h.engine.phase).toBe('present');
  await h.to(15_000);
  h.engine.pause(h.now);
  await h.to(40_000);
  const resumedAt = h.now;
  h.engine.resume(resumedAt);
  await h.to(resumedAt + 6750);
  expect(h.engine.phase).toBe('present');
  await h.to(resumedAt + 7000);
  expect(h.engine.phase).toBe('gap');
});

test('AC30: wake lock on start and resume, released on pause and end', async () => {
  const h = harness();
  h.start();
  await h.to(1000);
  h.engine.pause(h.now);
  await h.to(3000);
  expect(h.log.filter((l) => l.startsWith('wake'))).toEqual(['wake:acquire', 'wake:release']);
  h.engine.resume(h.now);
  await h.to(4000);
  h.engine.end(h.now);
  expect(h.log.filter((l) => l.startsWith('wake'))).toEqual(['wake:acquire', 'wake:release', 'wake:acquire', 'wake:release']);
});

test('AC31: ambient only while running, never when off', async () => {
  const on = harness({ ambient: true });
  on.start();
  await on.to(1000);
  on.engine.pause(on.now);
  on.engine.resume(on.now);
  on.engine.end(on.now);
  expect(on.log.filter((l) => l.startsWith('amb'))).toEqual(['amb:play', 'amb:pause', 'amb:play', 'amb:pause']);
  const off = harness({ ambient: false });
  off.start();
  await off.to(1000);
  off.engine.end(off.now);
  expect(off.log.filter((l) => l.startsWith('amb'))).toEqual([]);
});

test('R41: a second stall switches to text-only from the next item', async () => {
  const h = harness();
  h.start();
  await flush();
  h.speaker.finish('stalled');
  await h.to(8250);
  expect(h.speaker.said).toHaveLength(2);
  expect(h.engine.textOnly).toBe(false);
  h.speaker.finish('stalled');
  await flush();
  expect(h.engine.textOnly).toBe(true);
  expect(h.engine.banner).toBe('text-only');
  await h.to(h.now + 8250);
  expect(h.speaker.said).toHaveLength(2);
  expect(h.engine.currentText).toBe('b');
});

test('R41: a failed utterance switches to text-only', async () => {
  const h = harness();
  h.start();
  await flush();
  h.speaker.finish('failed');
  await flush();
  expect(h.engine.textOnly).toBe(true);
  await h.to(8250);
  expect(h.speaker.said).toHaveLength(1);
  expect(h.engine.currentText).toBe('a');
});

test('R24: an external interruption pauses', async () => {
  const h = harness();
  h.start();
  await flush();
  h.speaker.finish('interrupted');
  await flush();
  expect(h.engine.status).toBe('paused');
});

test('AC29: a tick gap pauses without counting the gap', async () => {
  const h = harness();
  h.start();
  await h.to(1000);
  h.engine.tick(31_000);
  expect(h.engine.status).toBe('paused');
  expect(h.engine.elapsedMs).toBe(1000);
});

test('AC69: End at 60.1 s of a 60 s session is completed', async () => {
  const h = harness({ planned: 60 });
  h.start();
  await h.to(59_750);
  h.engine.tick(59_900);
  h.engine.end(60_100);
  expect(h.ended).toEqual([['completed', 60_100]]);
});

test('End early while running or paused → ended_early with elapsed', async () => {
  const h = harness();
  h.start();
  await h.to(12_500);
  h.engine.end(12_600);
  expect(h.ended).toEqual([['ended_early', 12_600]]);
  const p = harness();
  p.start();
  await p.to(5000);
  p.engine.pause(p.now);
  p.engine.end(9000);
  expect(p.ended).toEqual([['ended_early', 5000]]);
  p.engine.end(9000);
  expect(p.ended).toHaveLength(1);
});
