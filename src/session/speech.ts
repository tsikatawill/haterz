import { cpLen } from '../domain/text';

export interface VoiceLike {
  localService: boolean;
  lang: string;
  default: boolean;
  name: string;
}

export interface UtteranceLike {
  text: string;
  voice: VoiceLike | null;
  rate: number;
  pitch: number;
  volume: number;
  lang: string;
  onstart: ((e: unknown) => void) | null;
  onend: ((e: unknown) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
}

export interface SynthLike {
  speak(u: UtteranceLike): void;
  cancel(): void;
  getVoices(): VoiceLike[];
  addEventListener(type: 'voiceschanged', fn: () => void): void;
  removeEventListener(type: 'voiceschanged', fn: () => void): void;
}

const qualifies = (v: VoiceLike) => v.localService === true && v.lang.toLowerCase().startsWith('en');

/** R22: the default voice if it qualifies, else the first local English voice; null → text-only. */
export function pickVoice<V extends VoiceLike>(voices: V[]): V | null {
  const def = voices.find((v) => v.default);
  if (def && qualifies(def)) return def;
  return voices.find(qualifies) ?? null;
}

/** R22: voices now, or after `voiceschanged` within waitMs, else whatever is there (usually none). */
export function loadVoices(synth: SynthLike, waitMs = 2000): Promise<VoiceLike[]> {
  const now = synth.getVoices();
  if (now.length > 0) return Promise.resolve(now);
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      synth.removeEventListener('voiceschanged', done);
      resolve(synth.getVoices());
    };
    const timer = setTimeout(done, waitMs);
    synth.addEventListener('voiceschanged', done);
  });
}

/** R22: text-only display time in seconds. */
export const displaySeconds = (text: string): number => Math.max(3, Math.ceil(cpLen(text) / 15));

/** R41: seconds allowed between `start` and `end`. */
export const endTimeoutSeconds = (text: string): number => Math.max(10, Math.ceil(cpLen(text) / 5));

export type SayResult = 'ended' | 'stalled' | 'failed' | 'interrupted' | 'cancelled';

const START_TIMEOUT_MS = 3000;

/** Speaks one utterance at a time with the R41 watchdog. */
export class Speaker {
  private settle: ((r: SayResult) => void) | null = null;

  constructor(
    private synth: SynthLike,
    private voice: VoiceLike,
    private makeUtterance: (text: string) => UtteranceLike,
  ) {}

  say(text: string): Promise<SayResult> {
    this.cancel();
    return new Promise<SayResult>((resolve) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      let settled = false;
      const finish = (r: SayResult) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (this.settle === finish) this.settle = null;
        resolve(r);
      };
      const stall = () => {
        if (settled) return;
        finish('stalled');
        this.synth.cancel();
      };
      this.settle = finish;

      const u = this.makeUtterance(text);
      u.voice = this.voice;
      u.lang = this.voice.lang;
      u.rate = 1;
      u.pitch = 1;
      u.volume = 1;
      u.onstart = () => {
        if (settled) return;
        clearTimeout(timer);
        timer = setTimeout(stall, endTimeoutSeconds(text) * 1000);
      };
      u.onend = () => finish('ended');
      u.onerror = (e) => finish(e.error === 'interrupted' || e.error === 'audio-busy' ? 'interrupted' : 'failed');
      timer = setTimeout(stall, START_TIMEOUT_MS);
      this.synth.speak(u);
    });
  }

  /** Cancels the current utterance; its say() resolves 'cancelled' and later events are ignored. */
  cancel(): void {
    const s = this.settle;
    if (!s) return;
    this.settle = null;
    s('cancelled');
    this.synth.cancel();
  }
}
