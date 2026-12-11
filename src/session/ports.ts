import type { AmbientPort } from './runner';

/** R25: Screen Wake Lock while running; silently absent where unsupported. */
export function browserWakeLock(): { acquire(): void; release(): void } {
  let sentinel: { release(): Promise<void> } | null = null;
  let wanted = false;
  return {
    acquire() {
      wanted = true;
      const wl = (navigator as Navigator & { wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock;
      if (!wl) return;
      wl.request('screen').then(
        (s) => {
          if (wanted) sentinel = s;
          else s.release().catch(() => {});
        },
        () => {},
      );
    },
    release() {
      wanted = false;
      sentinel?.release().catch(() => {});
      sentinel = null;
    },
  };
}

const AMBIENT_VOLUME = 0.3;

/** R26: the bundled loop via Web Audio (HTMLAudioElement volume is fixed on iOS). */
export function createAmbient(url = '/ambient.m4a'): AmbientPort {
  let ctx: AudioContext | null = null;
  let gain: GainNode | null = null;
  let buffer: Promise<AudioBuffer | null> | null = null;
  let source: AudioBufferSourceNode | null = null;
  let playing = false;

  const load = () =>
    (buffer ??= fetch(url)
      .then((r) => r.arrayBuffer())
      .then((b) => ctx!.decodeAudioData(b))
      .catch(() => null));

  const stop = () => {
    try {
      source?.stop();
    } catch {
      // already stopped
    }
    source?.disconnect();
    source = null;
  };

  return {
    unlock() {
      if (!ctx) {
        const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AC) return;
        ctx = new AC();
        gain = ctx.createGain();
        gain.connect(ctx.destination);
      }
      void ctx.resume().catch(() => {});
    },
    play() {
      if (!ctx || !gain) return;
      playing = true;
      void ctx.resume().catch(() => {});
      gain.gain.cancelScheduledValues(ctx.currentTime);
      gain.gain.setValueAtTime(AMBIENT_VOLUME, ctx.currentTime);
      void load().then((buf) => {
        if (!buf || !playing || !ctx || !gain || source) return;
        source = ctx.createBufferSource();
        source.buffer = buf;
        source.loop = true;
        source.connect(gain);
        source.start();
      });
    },
    pause() {
      playing = false;
      stop();
    },
    fadeOut(ms) {
      playing = false;
      if (!ctx || !gain) return;
      const t = ctx.currentTime;
      gain.gain.cancelScheduledValues(t);
      gain.gain.setValueAtTime(gain.gain.value, t);
      gain.gain.linearRampToValueAtTime(0, t + ms / 1000);
      const s = source;
      setTimeout(() => {
        if (source === s) stop();
      }, ms);
    },
  };
}

/** R37: media metadata is the app name only. */
export function setMediaSession(): void {
  if ('mediaSession' in navigator && typeof MediaMetadata !== 'undefined') {
    navigator.mediaSession.metadata = new MediaMetadata({ title: 'Haterz' });
  }
}
