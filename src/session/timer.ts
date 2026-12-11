const TICK_GAP_MS = 2000;

/** R23/R24: elapsed time accumulated from performance.now() deltas while running. */
export class SessionTimer {
  private elapsed: number;
  private running = false;
  private lastTick = 0;

  constructor(
    private plannedSeconds: number,
    elapsedMs = 0,
  ) {
    this.elapsed = elapsedMs;
  }

  get elapsedMs(): number {
    return this.elapsed;
  }

  get isRunning(): boolean {
    return this.running;
  }

  run(now: number): void {
    this.running = true;
    this.lastTick = now;
  }

  stop(): void {
    this.running = false;
  }

  /** 'gap' when > 2 s passed since the last tick (that interval is not counted); 'done' at the planned duration. */
  tick(now: number): 'ok' | 'gap' | 'done' {
    if (!this.running) return 'ok';
    const delta = now - this.lastTick;
    this.lastTick = now;
    if (delta > TICK_GAP_MS) return 'gap';
    this.elapsed += Math.max(0, delta);
    return this.elapsed >= this.plannedSeconds * 1000 ? 'done' : 'ok';
  }

  /** Elapsed including the partial interval since the last tick (ignored if it is a gap). */
  measureAt(now: number): number {
    if (!this.running) return this.elapsed;
    const delta = now - this.lastTick;
    return delta > TICK_GAP_MS ? this.elapsed : this.elapsed + Math.max(0, delta);
  }

  /** mm:ss of ceil(planned − elapsed) seconds. */
  remainingLabel(): string {
    const rem = Math.max(0, Math.ceil(this.plannedSeconds - this.elapsed / 1000));
    return `${String(Math.floor(rem / 60)).padStart(2, '0')}:${String(rem % 60).padStart(2, '0')}`;
  }
}
