import { describe, expect, it } from 'vitest';
import { DIG, LEVELS, createSim, levelSeed, step, withDefaults } from '../sim';
import { centerOn, fitCamera } from '../render/camera';
import {
  DEFAULT_POLAR_ANGLE,
  DisposalTracker,
  MAX_POLAR_ANGLE,
  MIN_POLAR_ANGLE,
  TerrainCache3D,
  camera2dTo3d,
  camera3dTo2d,
  cellToWorld,
  clampCamera3d,
  fillShadeRgba,
  fitCamera3d,
  shouldPreserveCameraOnSimChange,
  worldToCell,
} from './sceneController';

const PALETTE = {
  ground: '#0f1b21',
  fog: '#070c0f',
  rock: '#2b3d47',
  rubble: '#5e4c3c',
};

describe('3D coordinate mapping', () => {
  const grid = { w: 88, h: 56 };

  it('maps the grid center to the 3D world origin and round-trips cell coordinates', () => {
    expect(cellToWorld(44, 28, grid)).toEqual({ x: 0, z: 0 });
    expect(cellToWorld(0.5, 0.5, grid)).toEqual({ x: -43.5, z: -27.5 });
    expect(cellToWorld(87.5, 55.5, grid)).toEqual({ x: 43.5, z: 27.5 });

    const roundTrip = worldToCell(-43.5, -27.5, grid);
    expect(roundTrip).toEqual({ x: 0.5, y: 0.5 });
  });
});

describe('3D terrain Visibility and Terrain Version caching', () => {
  it('emits zero rock or Rubble instances for unseen cells and renders them as fog', () => {
    const levelIndex = LEVELS.findIndex((l) => l.id === 'all-hands');
    const sim = createSim(LEVELS[levelIndex], withDefaults(LEVELS[levelIndex]), levelSeed(levelIndex));
    const cache = new TerrainCache3D();
    const snap = cache.update(sim, PALETTE, null);

    expect(snap.changed).toBe(true);
    let unseenCount = 0;
    let seenRockCount = 0;
    let seenRubbleCount = 0;
    for (let i = 0; i < sim.grid.size; i++) {
      if (!sim.shown[i]) unseenCount++;
      else if (sim.rock[i] === 1) seenRockCount++;
      else if (sim.rock[i] === 2) seenRubbleCount++;
    }
    expect(unseenCount).toBeGreaterThan(0);
    expect(snap.fogCount).toBe(unseenCount);
    expect(snap.rockCount).toBe(seenRockCount);
    expect(snap.rubbleCount).toBe(seenRubbleCount);

    // Every emitted rock or rubble coordinate must correspond to a seen cell.
    for (let k = 0; k < snap.rockCount; k++) {
      const cell = worldToCell(snap.rockCoords[k * 2], snap.rockCoords[k * 2 + 1], sim.grid);
      const idx = Math.floor(cell.y) * sim.grid.w + Math.floor(cell.x);
      expect(sim.shown[idx]).toBeTruthy();
      expect(sim.rock[idx]).toBe(1);
    }
    for (let k = 0; k < snap.rubbleCount; k++) {
      const cell = worldToCell(snap.rubbleData[k * 3], snap.rubbleData[k * 3 + 1], sim.grid);
      const idx = Math.floor(cell.y) * sim.grid.w + Math.floor(cell.x);
      expect(sim.shown[idx]).toBeTruthy();
      expect(sim.rock[idx]).toBe(2);
    }
  });

  it('varies each rock column and Rubble mound by its own cell only, so lifting the fog never reshuffles the cliffs', () => {
    const levelIndex = LEVELS.findIndex((l) => l.id === 'all-hands');
    const sim = createSim(LEVELS[levelIndex], withDefaults(LEVELS[levelIndex]), levelSeed(levelIndex));
    for (let k = 0; k < 300; k++) step(sim);
    const variantsByCell = (snap: ReturnType<TerrainCache3D['update']>) => {
      const out = new Map<string, string>();
      for (let k = 0; k < snap.rockCount; k++) {
        const key = `r${snap.rockCoords[k * 2]},${snap.rockCoords[k * 2 + 1]}`;
        out.set(key, Array.from(snap.rockVariants.subarray(k * 3, k * 3 + 3)).join('|'));
      }
      for (let k = 0; k < snap.rubbleCount; k++) {
        const key = `b${snap.rubbleData[k * 3]},${snap.rubbleData[k * 3 + 1]}`;
        out.set(key, Array.from(snap.rubbleVariants.subarray(k * 2, k * 2 + 2)).join('|'));
      }
      return out;
    };

    const all = variantsByCell(new TerrainCache3D().update(sim, PALETTE, null));
    const again = variantsByCell(new TerrainCache3D().update(sim, PALETTE, null));
    expect(again).toEqual(all);

    // Fleet 0 sees fewer cells; every cell it does see keeps the very same variant.
    const fleetView = variantsByCell(new TerrainCache3D().update(sim, PALETTE, 0));
    expect(fleetView.size).toBeGreaterThan(0);
    for (const [key, v] of fleetView) expect(all.get(key)).toBe(v);

    const snap = new TerrainCache3D().update(sim, PALETTE, null);
    const heights = new Set<number>();
    for (let k = 0; k < snap.rockCount; k++) {
      const [height, turns, lum] = snap.rockVariants.subarray(k * 3, k * 3 + 3);
      expect(height).toBeGreaterThanOrEqual(0.8);
      expect(height).toBeLessThanOrEqual(1.3);
      expect([0, 1, 2, 3]).toContain(turns);
      expect(lum).toBeGreaterThanOrEqual(0.86);
      expect(lum).toBeLessThanOrEqual(1.06);
      heights.add(height);
    }
    expect(heights.size).toBeGreaterThan(5);
    for (let k = 0; k < snap.rubbleCount; k++) {
      const [turns, lum] = snap.rubbleVariants.subarray(k * 2, k * 2 + 2);
      expect([0, 1, 2, 3]).toContain(turns);
      expect(lum).toBeGreaterThanOrEqual(0.86);
      expect(lum).toBeLessThanOrEqual(1.06);
    }
  });

  it('scales partial Rubble vertically in proportion to remaining Rubble amount', () => {
    const levelIndex = LEVELS.findIndex((l) => l.id === 'shifting-ground');
    const sim = createSim(LEVELS[levelIndex], withDefaults(LEVELS[levelIndex]), levelSeed(levelIndex));
    // Step until diggers have modified rubble piles multiple times.
    for (let t = 0; t < 2000 && sim.terrainV < 10; t++) step(sim);
    expect(sim.terrainV).toBeGreaterThan(0);

    const cache = new TerrainCache3D();
    const snap = cache.update(sim, PALETTE, null);
    expect(snap.rubbleCount).toBeGreaterThan(0);

    const observed: Array<{ left: number; scaleY: number }> = [];
    for (let k = 0; k < snap.rubbleCount; k++) {
      const wx = snap.rubbleData[k * 3];
      const wz = snap.rubbleData[k * 3 + 1];
      const scaleY = snap.rubbleData[k * 3 + 2];
      const cell = worldToCell(wx, wz, sim.grid);
      const idx = Math.floor(cell.y) * sim.grid.w + Math.floor(cell.x);
      const left = sim.rubble[idx];
      observed.push({ left, scaleY });
      if (left >= DIG.cellCap) {
        expect(scaleY).toBe(1);
      } else {
        expect(scaleY).toBeGreaterThan(0);
        expect(scaleY).toBeLessThan(1);
      }
    }
    // Verify monotonic scaling: higher remaining rubble produces taller (or equal at floor clamp) scaleY.
    const sorted = [...observed].sort((a, b) => a.left - b.left);
    expect(sorted[0].left).toBeLessThan(sorted[sorted.length - 1].left);
    expect(sorted[0].scaleY).toBeLessThan(sorted[sorted.length - 1].scaleY);
  });

  it('rebuilds only when Sim identity, View Fleet Visibility, Terrain Version, or palette changes', () => {
    const levelIndex = LEVELS.findIndex((l) => l.id === 'two-fleets');
    const sim = createSim(LEVELS[levelIndex], withDefaults(LEVELS[levelIndex]), levelSeed(levelIndex));
    const cache = new TerrainCache3D();

    const first = cache.update(sim, PALETTE, null);
    expect(first.changed).toBe(true);
    expect(cache.rebuildCount).toBe(1);

    // Same state -> cache hit, no rebuild.
    const second = cache.update(sim, PALETTE, null);
    expect(second.changed).toBe(false);
    expect(cache.rebuildCount).toBe(1);

    // Switching View Fleet triggers rebuild and uses that Fleet's Visibility.
    const fleet0 = cache.update(sim, PALETTE, 0);
    expect(fleet0.changed).toBe(true);
    expect(cache.rebuildCount).toBe(2);
    expect(fleet0.fogCount).toBe(sim.grid.size - sim.fleets[0].seenCount);

    // Palette change triggers rebuild.
    const recolored = cache.update(sim, { ...PALETTE, rock: '#334455' }, 0);
    expect(recolored.changed).toBe(true);
    expect(cache.rebuildCount).toBe(3);

    // Stepping until Visibility or Terrain Version changes triggers rebuild.
    const prevSeen = sim.fleets[0].seenCount;
    const prevTerrainV = sim.terrainV;
    for (let t = 0; t < 40 && sim.fleets[0].seenCount === prevSeen && sim.terrainV === prevTerrainV; t++) {
      step(sim);
    }
    const afterStep = cache.update(sim, { ...PALETTE, rock: '#334455' }, 0);
    expect(afterStep.changed).toBe(true);
    expect(cache.rebuildCount).toBe(4);
  });
});

describe('2D <-> 3D camera sync and lifecycle', () => {
  const grid = { w: 88, h: 56 };
  const W = 880;
  const H = 560;

  it('syncs fitCamera and zoomed/panned views bidirectionally between 2D and 3D', () => {
    const fit3d = camera2dTo3d(fitCamera(), W, H, grid);
    expect(fit3d.targetX).toBeCloseTo(0);
    expect(fit3d.targetZ).toBeCloseTo(0);
    expect(fit3d.polar).toBeCloseTo(DEFAULT_POLAR_ANGLE);
    expect(fit3d.azimuth).toBe(0);

    const backFit = camera3dTo2d(fit3d, W, H, grid);
    expect(backFit.zoom).toBeCloseTo(1);
    expect(backFit.x).toBeCloseTo(0);
    expect(backFit.y).toBeCloseTo(0);

    const zoomed2d = centerOn({ zoom: 2.5, x: 0, y: 0 }, 30, 20, W, H, grid);
    const zoomed3d = camera2dTo3d(zoomed2d, W, H, grid);
    expect(zoomed3d.distance).toBeCloseTo(fit3d.distance / 2.5);
    const expectedTarget = cellToWorld(30, 20, grid);
    expect(zoomed3d.targetX).toBeCloseTo(expectedTarget.x);
    expect(zoomed3d.targetZ).toBeCloseTo(expectedTarget.z);

    const roundTrip2d = camera3dTo2d(zoomed3d, W, H, grid);
    expect(roundTrip2d.zoom).toBeCloseTo(zoomed2d.zoom);
    expect(roundTrip2d.x).toBeCloseTo(zoomed2d.x);
    expect(roundTrip2d.y).toBeCloseTo(zoomed2d.y);
  });

  it('clamps polar angle within ~15-70 degrees, distance within zoom bounds, and target within map bounds', () => {
    const fit = fitCamera3d(W, H, grid);
    expect(MIN_POLAR_ANGLE).toBeCloseTo((15 * Math.PI) / 180);
    expect(MAX_POLAR_ANGLE).toBeCloseTo((70 * Math.PI) / 180);

    const tooSteep = clampCamera3d({ ...fit, polar: 0.01, distance: 99999, targetX: -999, targetZ: 999 }, W, H, grid);
    expect(tooSteep.polar).toBe(MIN_POLAR_ANGLE);
    expect(tooSteep.distance).toBeCloseTo(fit.distance);
    expect(tooSteep.targetX).toBe(-grid.w / 2);
    expect(tooSteep.targetZ).toBe(grid.h / 2);

    const tooFlat = clampCamera3d({ ...fit, polar: Math.PI / 2, distance: 0.01 }, W, H, grid);
    expect(tooFlat.polar).toBe(MAX_POLAR_ANGLE);
    expect(tooFlat.distance).toBeGreaterThan(0.01);
  });

  it('preserves 3D framing on sameStart rule edits at tick 0 and resets on mission switch, new map, or reset after ticks', () => {
    const s0 = createSim(LEVELS[0], withDefaults(LEVELS[0]), levelSeed(0));
    const s0Edited = createSim(LEVELS[0], withDefaults(LEVELS[0]), levelSeed(0));
    const s0NewMap = createSim(LEVELS[0], withDefaults(LEVELS[0]), levelSeed(0) + 1);
    const s1 = createSim(LEVELS[1], withDefaults(LEVELS[1]), levelSeed(1));

    expect(shouldPreserveCameraOnSimChange(null, s0)).toBe(false);
    expect(shouldPreserveCameraOnSimChange(s0, s0Edited)).toBe(true);
    expect(shouldPreserveCameraOnSimChange(s0, s0NewMap)).toBe(false);
    expect(shouldPreserveCameraOnSimChange(s0, s1)).toBe(false);

    step(s0);
    expect(shouldPreserveCameraOnSimChange(s0, s0Edited)).toBe(false);
  });
});

describe('resource disposal tracking and read-only Sim invariant', () => {
  it('tracks and disposes every registered resource exactly once in LIFO order', () => {
    const tracker = new DisposalTracker();
    const order: string[] = [];

    tracker.add(() => order.push('renderer'));
    tracker.add(() => order.push('geometry'));
    tracker.add(() => {
      order.push('controls');
      throw new Error('simulated cleanup error');
    });
    tracker.add(() => order.push('listener'));

    expect(tracker.activeCount).toBe(4);
    expect(tracker.disposedCount).toBe(0);

    tracker.disposeAll();
    expect(order).toEqual(['listener', 'controls', 'geometry', 'renderer']);
    expect(tracker.activeCount).toBe(0);
    expect(tracker.disposedCount).toBe(4);

    // Idempotent on repeat calls.
    tracker.disposeAll();
    expect(order).toEqual(['listener', 'controls', 'geometry', 'renderer']);
  });

  it('never mutates Sim fields during terrain cache updates', () => {
    const sim = createSim(LEVELS[0], withDefaults(LEVELS[0]), levelSeed(0));
    step(sim);
    const beforeAgents = sim.agents.map((a) => ({ id: a.id, x: a.x, y: a.y, rx: a.rx, ry: a.ry }));
    const beforeTerrainV = sim.terrainV;
    const beforeShown = new Uint8Array(sim.shown);

    const cache = new TerrainCache3D();
    cache.update(sim, PALETTE, null);

    expect(sim.terrainV).toBe(beforeTerrainV);
    expect(sim.shown).toEqual(beforeShown);
    expect(sim.agents.map((a) => ({ id: a.id, x: a.x, y: a.y, rx: a.rx, ry: a.ry }))).toEqual(beforeAgents);
  });

  it('tracks Camouflage shade ground in TerrainCache3D and gates fillShadeRgba by Visibility', () => {
    const idx = LEVELS.findIndex((l) => l.id === 'hidden-in-plain-sight');
    expect(idx).toBeGreaterThanOrEqual(0);
    const sim = createSim(LEVELS[idx], withDefaults(LEVELS[idx]), levelSeed(idx));
    expect(sim.shade).not.toBeNull();

    const cache = new TerrainCache3D();
    const camoPalette = { ...PALETTE, sand: '#d6c6a5', shade: '#4c4640' };
    const snap1 = cache.update(sim, camoPalette, null);
    expect(snap1.changed).toBe(true);
    expect(snap1.hasShade).toBe(true);

    // Changing sand/shade palette invalidates the cache.
    const snap2 = cache.update(sim, { ...camoPalette, shade: '#33302c' }, null);
    expect(snap2.changed).toBe(true);

    const rgba = new Uint8Array(sim.grid.size * 4);
    const sand: [number, number, number] = [214, 198, 165];
    const shade: [number, number, number] = [76, 70, 64];
    const fog: [number, number, number] = [10, 14, 18];
    fillShadeRgba(sim, sim.shown, sand, shade, fog, rgba);

    const seenPale = sim.shade!.findIndex((v, i) => v === 0 && sim.shown[i] === 1);
    const seenDark = sim.shade!.findIndex((v, i) => v === 1 && sim.shown[i] === 1);
    const unseen = sim.shown.findIndex((v) => v === 0);
    if (seenPale >= 0) {
      expect([rgba[seenPale * 4], rgba[seenPale * 4 + 1], rgba[seenPale * 4 + 2]]).toEqual(sand);
    }
    if (seenDark >= 0) {
      expect([rgba[seenDark * 4], rgba[seenDark * 4 + 1], rgba[seenDark * 4 + 2]]).toEqual(shade);
    }
    if (unseen >= 0) {
      expect([rgba[unseen * 4], rgba[unseen * 4 + 1], rgba[unseen * 4 + 2]]).toEqual(fog);
    }
  });
});
