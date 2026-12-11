import { test, expect, vi, beforeEach, afterEach } from 'vitest';
import { pickVoice, loadVoices, displaySeconds, endTimeoutSeconds, Speaker } from '../../../src/session/speech';
import { AFFIRMATION } from '../../../src/session/queue';
import { FakeSynth, FakeUtterance, voice } from '../fakes';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

test('AC66: default local English voice wins; otherwise first local English', () => {
  const gb = voice('en-GB', true);
  const us = voice('en-US', true, true);
  expect(pickVoice([gb, us])).toBe(us);
  expect(pickVoice([voice('fr-FR', true, true), gb])).toBe(gb);
  expect(pickVoice([voice('en-US', false, true), voice('en-GB', false)])).toBeNull();
  expect(pickVoice([])).toBeNull();
});

test('AC66: voice loading waits up to 2 s for voiceschanged', async () => {
  const late = new FakeSynth();
  const p = loadVoices(late);
  setTimeout(() => late.loadVoices([voice('en-US', true)]), 1500);
  await vi.advanceTimersByTimeAsync(1500);
  expect(await p).toHaveLength(1);

  const never = new FakeSynth();
  const q = loadVoices(never);
  await vi.advanceTimersByTimeAsync(2000);
  expect(await q).toEqual([]);

  const ready = new FakeSynth();
  ready.voices = [voice('en-US', true)];
  const listen = vi.spyOn(ready, 'addEventListener');
  expect(await loadVoices(ready)).toHaveLength(1);
  expect(listen).not.toHaveBeenCalled();
});

test('AC25/AC64: text-only and watchdog timings', () => {
  expect(displaySeconds('x'.repeat(100))).toBe(7);
  expect(displaySeconds(AFFIRMATION)).toBe(3);
  expect(displaySeconds('😀'.repeat(46))).toBe(4);
  expect(endTimeoutSeconds('x'.repeat(300))).toBe(60);
  expect(endTimeoutSeconds('x'.repeat(500))).toBe(100);
  expect(endTimeoutSeconds('short')).toBe(10);
});

const speaker = (synth: FakeSynth) => new Speaker(synth, voice('en-US', true), (t) => new FakeUtterance(t));

test('utterance settings and a normal end', async () => {
  const synth = new FakeSynth();
  const p = speaker(synth).say('hello');
  expect(synth.last).toMatchObject({ text: 'hello', rate: 1, pitch: 1, volume: 1 });
  expect(synth.last.voice?.lang).toBe('en-US');
  synth.last.onstart?.({});
  synth.last.onend?.({});
  expect(await p).toBe('ended');
});

test('AC62: no end within the limit → stalled 60 s after start; no start → stalled at 3 s', async () => {
  const synth = new FakeSynth();
  const sp = speaker(synth);
  const a = sp.say('x'.repeat(300));
  synth.last.onstart?.({});
  await vi.advanceTimersByTimeAsync(59_999);
  expect(synth.cancels).toBe(0);
  await vi.advanceTimersByTimeAsync(1);
  expect(await a).toBe('stalled');
  expect(synth.cancels).toBe(1);

  const b = sp.say('y');
  await vi.advanceTimersByTimeAsync(3000);
  expect(await b).toBe('stalled');
  expect(synth.cancels).toBe(2);
});

test('AC63: error classes', async () => {
  const synth = new FakeSynth();
  const sp = speaker(synth);
  const a = sp.say('a');
  synth.last.onerror?.({ error: 'synthesis-failed' });
  expect(await a).toBe('failed');
  const b = sp.say('b');
  synth.last.onerror?.({ error: 'interrupted' });
  expect(await b).toBe('interrupted');
  const c = sp.say('c');
  synth.last.onerror?.({ error: 'audio-busy' });
  expect(await c).toBe('interrupted');
});

test('own cancel resolves cancelled and later errors are ignored', async () => {
  const synth = new FakeSynth();
  const sp = speaker(synth);
  const p = sp.say('a');
  const u = synth.last;
  sp.cancel();
  u.onerror?.({ error: 'interrupted' });
  u.onend?.({});
  expect(await p).toBe('cancelled');
  expect(synth.cancels).toBe(1);
  await vi.advanceTimersByTimeAsync(10_000);
  expect(synth.cancels).toBe(1);
});
