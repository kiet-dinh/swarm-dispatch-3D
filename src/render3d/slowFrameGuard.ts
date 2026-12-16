/** A median gap between drawn frames above this (under 20 fps) is slow. Clear of a 30 fps battery-saver cap. */
export const SLOW_FRAME_MS = 50;
/** Ignored at the start of each measurement: shaders compile and textures upload then. */
export const WARMUP_MS = 500;
const WARMUP_FRAMES = 2;
/** How much drawing a verdict rests on: this long, and at least this many frames. */
export const MEASURE_MS = 2000;
const MEASURE_FRAMES = 5;

/** What to do about slow drawing: turn Selective Bloom off, or suggest the 2D view. */
export type SlowFrameAction = 'bloom-off' | 'suggest-2d';

/**
 * Watches how fast the 3D view (Tactical or Diorama) really draws, so a weak GPU, or a browser drawing WebGL
 * on the CPU, gets a lighter view. Slow with Selective Bloom on: turn it off and measure again. Slow without
 * it: suggest 2D.
 * Each action is taken at most once in the guard's life, so a player who turns Bloom back on keeps it.
 */
export class SlowFrameGuard {
  private readonly taken = new Set<SlowFrameAction>();
  private readonly gaps: number[] = [];
  private lastDrawnAt: number | null = null;
  private warmupMs = 0;
  private warmupFrames = 0;
  private measuredMs = 0;
  private judged = false;

  /** Measure afresh: the view was opened, or what it draws changed. */
  restart(): void {
    this.gaps.length = 0;
    this.lastDrawnAt = null;
    this.warmupMs = 0;
    this.warmupFrames = 0;
    this.measuredMs = 0;
    this.judged = false;
  }

  /** This frame was not drawn (redraws are throttled), so the gap around it says nothing about drawing. */
  skipped(): void {
    this.lastDrawnAt = null;
  }

  /** A frame was drawn at `nowMs`, its animation-frame time. Returns an action once a measurement calls for one. */
  drawn(nowMs: number, bloomActive: boolean): SlowFrameAction | null {
    if (this.judged) return null;
    const last = this.lastDrawnAt;
    this.lastDrawnAt = nowMs;
    if (last == null) return null;
    const gap = nowMs - last;
    if (this.warmupMs < WARMUP_MS || this.warmupFrames < WARMUP_FRAMES) {
      this.warmupMs += gap;
      this.warmupFrames++;
      return null;
    }
    this.gaps.push(gap);
    this.measuredMs += gap;
    if (this.measuredMs < MEASURE_MS || this.gaps.length < MEASURE_FRAMES) return null;

    this.judged = true;
    // The median, so one hitch or a spell in a background tab cannot decide it.
    const median = this.gaps.sort((a, b) => a - b)[this.gaps.length >> 1];
    if (median <= SLOW_FRAME_MS) return null;
    const action: SlowFrameAction = bloomActive ? 'bloom-off' : 'suggest-2d';
    if (this.taken.has(action)) return null;
    this.taken.add(action);
    return action;
  }
}
