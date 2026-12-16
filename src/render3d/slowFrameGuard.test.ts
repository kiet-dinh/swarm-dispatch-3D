import { describe, expect, it } from 'vitest';
import { SlowFrameGuard } from './slowFrameGuard';
import type { SlowFrameAction } from './slowFrameGuard';

/** Draws frames `gapMs` apart for `forMs`, and returns the actions asked for. */
function player(guard: SlowFrameGuard) {
  let now = 0;
  return (gapMs: number, forMs: number, bloom: boolean): SlowFrameAction[] => {
    const actions: SlowFrameAction[] = [];
    for (let t = 0; t < forMs; t += gapMs) {
      now += gapMs;
      const action = guard.drawn(now, bloom);
      if (action) actions.push(action);
    }
    return actions;
  };
}

describe('SlowFrameGuard', () => {
  it('leaves a smooth view alone, including one capped at 30 fps', () => {
    for (const gap of [1000 / 60, 1000 / 30]) {
      expect(player(new SlowFrameGuard())(gap, 20_000, true)).toEqual([]);
    }
  });

  it('turns Bloom off when slow, then suggests 2D if it is still slow', () => {
    const guard = new SlowFrameGuard();
    const play = player(guard);
    expect(play(120, 10_000, true)).toEqual(['bloom-off']);
    guard.restart();
    expect(play(90, 10_000, false)).toEqual(['suggest-2d']);
  });

  it('says nothing more when turning Bloom off was enough', () => {
    const guard = new SlowFrameGuard();
    const play = player(guard);
    expect(play(80, 10_000, true)).toEqual(['bloom-off']);
    guard.restart();
    expect(play(20, 10_000, false)).toEqual([]);
  });

  it('acts once each, so Bloom turned back on by the player stays on', () => {
    const guard = new SlowFrameGuard();
    const play = player(guard);
    play(120, 10_000, true);
    guard.restart();
    play(120, 10_000, false);
    for (const bloom of [true, false]) {
      guard.restart();
      expect(play(120, 10_000, bloom)).toEqual([]);
    }
  });

  it('still reaches a verdict at around one frame a second', () => {
    expect(player(new SlowFrameGuard())(1000, 10_000, true)).toEqual(['bloom-off']);
  });

  it('is not fooled by a slow start or one long gap', () => {
    const play = player(new SlowFrameGuard());
    expect(play(300, 600, true)).toEqual([]);
    expect(play(16, 500, true)).toEqual([]);
    expect(play(60_000, 60_000, true)).toEqual([]);
    expect(play(16, 5000, true)).toEqual([]);
  });

  it('does not count gaps around throttled redraws', () => {
    const guard = new SlowFrameGuard();
    for (let now = 0; now < 20_000; now += 100) {
      expect(guard.drawn(now, true)).toBeNull();
      guard.skipped();
    }
  });
});
