import { test, expect } from 'vitest';
import { SessionTimer } from '../../../src/session/timer';

test('AC26: remaining label and completion', () => {
  const t = new SessionTimer(60);
  t.run(0);
  for (let now = 250; now <= 59_000; now += 250) expect(t.tick(now)).toBe('ok');
  expect(t.tick(59_200)).toBe('ok');
  expect(t.elapsedMs).toBe(59_200);
  expect(t.remainingLabel()).toBe('00:01');
  expect(t.tick(60_000)).toBe('done');
  expect(t.remainingLabel()).toBe('00:00');
});

test('labels for long durations', () => {
  const t = new SessionTimer(3600);
  expect(t.remainingLabel()).toBe('60:00');
  t.run(0);
  t.tick(500);
  expect(t.remainingLabel()).toBe('60:00');
  t.tick(1500);
  expect(t.remainingLabel()).toBe('59:59');
});

test('AC29: a tick gap > 2 s accrues nothing', () => {
  const t = new SessionTimer(300);
  t.run(0);
  t.tick(1000);
  expect(t.tick(31_000)).toBe('gap');
  expect(t.elapsedMs).toBe(1000);
  expect(t.tick(31_100)).toBe('ok');
  expect(t.elapsedMs).toBe(1100);
});

test('stopped timer does not accrue; run() resumes from now', () => {
  const t = new SessionTimer(300);
  t.run(0);
  t.tick(1000);
  t.stop();
  expect(t.tick(50_000)).toBe('ok');
  expect(t.elapsedMs).toBe(1000);
  t.run(60_000);
  t.tick(60_250);
  expect(t.elapsedMs).toBe(1250);
});

test('AC69: measureAt includes the partial interval since the last tick', () => {
  const t = new SessionTimer(60);
  t.run(0);
  for (let now = 250; now <= 59_750; now += 250) t.tick(now);
  t.tick(59_900);
  expect(t.measureAt(60_100)).toBe(60_100);
  expect(t.measureAt(70_000)).toBe(59_900);
});

test('initial elapsed is honoured', () => {
  expect(new SessionTimer(60, 30_000).remainingLabel()).toBe('00:30');
});
