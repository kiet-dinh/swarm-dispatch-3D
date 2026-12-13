import { describe, expect, it } from 'vitest';
import { LEVELS, createSim, levelSeed, withDefaults } from '../sim';
import { minimapRect } from '../render/camera';
import { DEFAULT_POLAR_ANGLE, MAX_POLAR_ANGLE, MIN_POLAR_ANGLE, cellToWorld } from './sceneController';
import type { Camera3DPose } from './sceneController';
import {
  BASE_LABEL_CELL_PX,
  BillboardLabelCache3D,
  applyMinimapJump,
  computeStormBar,
  hitTestMinimap,
  projectFrustumToGround,
} from './hudAndLabels';
import { DETAIL_CELL_PX } from './worldLayers';

function levelById(id: string) {
  const idx = LEVELS.findIndex((l) => l.id === id);
  if (idx < 0) throw new Error(`Unknown level: ${id}`);
  return { level: LEVELS[idx], idx };
}

const HUD_PALETTE = {
  danger: '#ff6464',
  line: '#2a3a44',
  ink: '#dbe6ea',
  mute: '#7a8f9b',
  fleetB: '#9be26b',
};

describe('hudAndLabels — 2D HUD overlays & billboard label cache', () => {
  it('computes the 3px storm clock bar width and switches to danger color below 20% remaining time', () => {
    const full = computeStormBar({ tick: 0, limit: 1000 }, 800, HUD_PALETTE);
    expect(full.fraction).toBeCloseTo(1, 6);
    expect(full.width).toBeCloseTo(800, 6);
    expect(full.height).toBe(3);
    expect(full.danger).toBe(false);
    expect(full.color).toBe(HUD_PALETTE.line);

    const threshold = computeStormBar({ tick: 800, limit: 1000 }, 800, HUD_PALETTE);
    expect(threshold.fraction).toBeCloseTo(0.2, 6);
    expect(threshold.width).toBeCloseTo(160, 6);
    expect(threshold.danger).toBe(false);
    expect(threshold.color).toBe(HUD_PALETTE.line);

    const urgent = computeStormBar({ tick: 801, limit: 1000 }, 800, HUD_PALETTE);
    expect(urgent.fraction).toBeCloseTo(0.199, 6);
    expect(urgent.width).toBeCloseTo(800 * 0.199, 4);
    expect(urgent.danger).toBe(true);
    expect(urgent.color).toBe(HUD_PALETTE.danger);

    const expired = computeStormBar({ tick: 1200, limit: 1000 }, 800, HUD_PALETTE);
    expect(expired.fraction).toBe(0);
    expect(expired.width).toBe(0);
    expect(expired.danger).toBe(true);
    expect(expired.color).toBe(HUD_PALETTE.danger);
  });

  it('projects a tilted 3D camera frustum onto y = 0 as a perspective trapezoid clamped to map bounds', () => {
    const grid = { w: 120, h: 80 };
    const pose: Camera3DPose = {
      targetX: 0,
      targetZ: 0,
      distance: 28,
      polar: DEFAULT_POLAR_ANGLE,
      azimuth: 0,
    };
    const proj = projectFrustumToGround(pose, 800, 533, grid);
    expect(proj.kind).toBe('quad');
    if (proj.kind !== 'quad') return;

    const [tl, tr, br, bl] = proj.corners;
    // Center is at map midpoint (60, 40).
    expect(proj.center.x).toBeCloseTo(60, 4);
    expect(proj.center.y).toBeCloseTo(40, 4);

    // Top corners are further north (smaller y) than bottom corners, and symmetric around x = 60.
    expect(tl.y).toBeLessThan(proj.center.y);
    expect(tr.y).toBeLessThan(proj.center.y);
    expect(bl.y).toBeGreaterThan(proj.center.y);
    expect(br.y).toBeGreaterThan(proj.center.y);
    expect(tl.y).toBeCloseTo(tr.y, 4);
    expect(bl.y).toBeCloseTo(br.y, 4);
    expect(tl.x + tr.x).toBeCloseTo(120, 4);
    expect(bl.x + br.x).toBeCloseTo(120, 4);

    // Perspective trapezoid: far (top) edge is wider in world cells than near (bottom) edge.
    const topWidth = tr.x - tl.x;
    const bottomWidth = br.x - bl.x;
    expect(topWidth).toBeGreaterThan(bottomWidth);

    // Corner near map edge clamps cleanly inside [0, grid.w] x [0, grid.h].
    const edgePose: Camera3DPose = {
      targetX: -grid.w / 2,
      targetZ: -grid.h / 2,
      distance: 40,
      polar: MIN_POLAR_ANGLE,
      azimuth: 0,
    };
    const edgeProj = projectFrustumToGround(edgePose, 800, 533, grid);
    expect(edgeProj.kind).toBe('quad');
    if (edgeProj.kind !== 'quad') return;
    for (const pt of edgeProj.corners) {
      expect(pt.x).toBeGreaterThanOrEqual(0);
      expect(pt.x).toBeLessThanOrEqual(grid.w);
      expect(pt.y).toBeGreaterThanOrEqual(0);
      expect(pt.y).toBeLessThanOrEqual(grid.h);
    }
  });

  it('falls back to a center crosshair when a viewport corner ray misses the y = 0 ground plane', () => {
    const grid = { w: 120, h: 80 };
    // At polar = 70 deg with 45 deg vertical FOV, the top edge tilts 2.5 deg above the horizon.
    const lowAngle: Camera3DPose = {
      targetX: 10,
      targetZ: -5,
      distance: 30,
      polar: MAX_POLAR_ANGLE,
      azimuth: 0,
    };
    const proj = projectFrustumToGround(lowAngle, 800, 533, grid);
    expect(proj.kind).toBe('crosshair');
    expect(proj.center.x).toBeCloseTo(70, 4);
    expect(proj.center.y).toBeCloseTo(35, 4);
  });

  it('rotates the projected frustum quad when camera azimuth changes', () => {
    const grid = { w: 120, h: 80 };
    const poseEast: Camera3DPose = {
      targetX: 0,
      targetZ: 0,
      distance: 28,
      polar: DEFAULT_POLAR_ANGLE,
      azimuth: Math.PI / 2,
    };
    const proj = projectFrustumToGround(poseEast, 800, 533, grid);
    expect(proj.kind).toBe('quad');
    if (proj.kind !== 'quad') return;

    const [tl, tr, br, bl] = proj.corners;
    // Camera sits East (+X) looking West (-X): top corners are further West (smaller x) than bottom corners.
    expect(tl.x).toBeLessThan(proj.center.x);
    expect(tr.x).toBeLessThan(proj.center.x);
    expect(bl.x).toBeGreaterThan(proj.center.x);
    expect(br.x).toBeGreaterThan(proj.center.x);
  });

  it('hit-tests minimap clicks only when zoomed in and maps clicks to exact 3D orbit targets', () => {
    const grid = { w: 120, h: 80 };
    const width = 800;
    const height = 533;
    const m = minimapRect({ width, height }, grid);

    // At fit zoom (<= 1.02), minimap is hidden so clicks do not intercept.
    expect(hitTestMinimap(m.x + m.w / 2, m.y + m.h / 2, width, height, 1.0, grid)).toBeNull();
    expect(hitTestMinimap(m.x + m.w / 2, m.y + m.h / 2, width, height, 1.02, grid)).toBeNull();

    // Outside minimap bounds returns null even when zoomed in.
    expect(hitTestMinimap(m.x - 5, m.y + 10, width, height, 2.0, grid)).toBeNull();

    // Center of minimap maps to center of map -> world (0, 0).
    const centerHit = hitTestMinimap(m.x + m.w / 2, m.y + m.h / 2, width, height, 2.0, grid);
    expect(centerHit).not.toBeNull();
    expect(centerHit!.cellX).toBeCloseTo(60, 4);
    expect(centerHit!.cellY).toBeCloseTo(40, 4);
    expect(centerHit!.worldX).toBeCloseTo(0, 4);
    expect(centerHit!.worldZ).toBeCloseTo(0, 4);

    // Quarter-way click maps to (30, 60) -> matching cellToWorld(30, 60).
    const qHit = hitTestMinimap(m.x + m.w * 0.25, m.y + m.h * 0.75, width, height, 2.5, grid);
    const expectedWorld = cellToWorld(30, 60, grid);
    expect(qHit).not.toBeNull();
    expect(qHit!.cellX).toBeCloseTo(30, 4);
    expect(qHit!.cellY).toBeCloseTo(60, 4);
    expect(qHit!.worldX).toBeCloseTo(expectedWorld.x, 4);
    expect(qHit!.worldZ).toBeCloseTo(expectedWorld.z, 4);

    // Jumping updates targetX/targetZ while preserving distance, polar, and azimuth.
    const pose: Camera3DPose = {
      targetX: 0,
      targetZ: 0,
      distance: 32,
      polar: DEFAULT_POLAR_ANGLE,
      azimuth: 0.4,
    };
    const jumped = applyMinimapJump(pose, qHit!, width, height, grid);
    expect(jumped.targetX).toBeCloseTo(expectedWorld.x, 4);
    expect(jumped.targetZ).toBeCloseTo(expectedWorld.z, 4);
    expect(jumped.distance).toBeCloseTo(pose.distance, 4);
    expect(jumped.polar).toBeCloseTo(pose.polar, 4);
    expect(jumped.azimuth).toBeCloseTo(pose.azimuth, 4);
  });

  it('shows Base and Ore deposit billboard labels only above zoom thresholds and respects View Fleet Visibility', () => {
    const { level: singleLvl, idx: singleIdx } = levelById('running-dry');
    const singleSim = createSim(singleLvl, withDefaults(singleLvl), levelSeed(singleIdx));
    // Reveal the first non-dropped deposit and mark a second deposit as depleted + seen.
    const d0 = singleSim.deposits.find((d) => !d.dropped)!;
    const d1 = singleSim.deposits.find((d) => !d.dropped && d.id !== d0.id)!;
    d0.seen = true;
    singleSim.shown[singleSim.grid.idx(d0.x, d0.y)] = 1;
    singleSim.fleets[0].seen[singleSim.grid.idx(d0.x, d0.y)] = 1;
    d1.seen = true;
    d1.amt = 0;
    singleSim.shown[singleSim.grid.idx(d1.x, d1.y)] = 1;
    singleSim.fleets[0].seen[singleSim.grid.idx(d1.x, d1.y)] = 1;

    // Also add a dropped Ore entry: dropped Ore must never emit a label.
    singleSim.deposits.push({
      id: 9999,
      x: d0.x,
      y: d0.y,
      r: 0,
      amt: 3,
      amt0: 3,
      seen: true,
      rivalSeen: false,
      announced: false,
      dots: [[0, 0]],
      dropped: true,
    });

    const cache = new BillboardLabelCache3D();

    // Zoomed far out: no labels at all.
    const far = cache.update(singleSim, HUD_PALETTE, { viewFleet: null, cellPx: DETAIL_CELL_PX - 0.5 });
    expect(far.labels.length).toBe(0);

    // Between deposit detail threshold (7) and base label threshold (10): deposit labels appear, base label hidden.
    const mid = cache.update(singleSim, HUD_PALETTE, { viewFleet: null, cellPx: DETAIL_CELL_PX });
    const midDeposit0 = mid.labels.find((l) => l.key === `deposit:${d0.id}`);
    const midDeposit1 = mid.labels.find((l) => l.key === `deposit:${d1.id}`);
    expect(midDeposit0?.text).toBe(String(d0.amt));
    expect(midDeposit0?.color).toBe(HUD_PALETTE.ink);
    expect(midDeposit1?.text).toBe('empty');
    expect(midDeposit1?.color).toBe(HUD_PALETTE.mute);
    expect(mid.labels.some((l) => l.key === 'deposit:9999')).toBe(false);
    expect(mid.labels.some((l) => l.key.startsWith('base:'))).toBe(false);

    // Zoomed in (>= 10 px/cell): single-fleet BASE label appears alongside deposit labels.
    const close = cache.update(singleSim, HUD_PALETTE, { viewFleet: null, cellPx: BASE_LABEL_CELL_PX });
    const baseLabel = close.labels.find((l) => l.key === 'base:0');
    expect(baseLabel?.text).toBe('BASE');
    expect(baseLabel?.color).toBe(HUD_PALETTE.ink);

    // Multi-fleet mission emits BASE A and BASE B (respecting View Fleet Visibility).
    const { level: twoLvl, idx: twoIdx } = levelById('two-fleets');
    const twoSim = createSim(twoLvl, withDefaults(twoLvl), levelSeed(twoIdx));
    const twoAll = cache.update(twoSim, HUD_PALETTE, { viewFleet: null, cellPx: BASE_LABEL_CELL_PX });
    expect(twoAll.labels.find((l) => l.key === 'base:0')?.text).toBe('BASE A');
    expect(twoAll.labels.find((l) => l.key === 'base:1')?.text).toBe('BASE B');
    expect(twoAll.labels.find((l) => l.key === 'base:1')?.color).toBe(HUD_PALETTE.fleetB);

    // Contested Ground: RIVAL base label hidden until seen by the active View Fleet.
    const { level: rivalLvl, idx: rivalIdx } = levelById('contested-ground');
    const rivalSim = createSim(rivalLvl, withDefaults(rivalLvl), levelSeed(rivalIdx));
    const rival = rivalSim.fleets.find((f) => f.opponent)!;
    const rivalBaseIdx = rivalSim.grid.idx(rival.base.x, rival.base.y);
    expect(rivalSim.fleets[0].seen[rivalBaseIdx]).toBe(0);

    const playerViewBefore = cache.update(rivalSim, HUD_PALETTE, { viewFleet: 0, cellPx: BASE_LABEL_CELL_PX });
    expect(playerViewBefore.labels.some((l) => l.text === 'RIVAL')).toBe(false);

    // Once player fleet sees rival base, RIVAL label appears in danger color.
    rivalSim.fleets[0].seen[rivalBaseIdx] = 1;
    const playerViewAfter = cache.update(rivalSim, HUD_PALETTE, { viewFleet: 0, cellPx: BASE_LABEL_CELL_PX });
    const rivalLabel = playerViewAfter.labels.find((l) => l.text === 'RIVAL');
    expect(rivalLabel).toBeDefined();
    expect(rivalLabel?.color).toBe(HUD_PALETTE.danger);
  });

  it('regenerates billboard textures only when label text or color changes and reports removals on zoom-out or clear', () => {
    const { level, idx } = levelById('first-light');
    const sim = createSim(level, withDefaults(level), levelSeed(idx));
    const d0 = sim.deposits.find((d) => !d.dropped)!;
    d0.seen = true;
    sim.shown[sim.grid.idx(d0.x, d0.y)] = 1;
    sim.fleets[0].seen[sim.grid.idx(d0.x, d0.y)] = 1;

    const cache = new BillboardLabelCache3D();

    // First zoomed-in frame builds textures for BASE + d0.
    const frame1 = cache.update(sim, HUD_PALETTE, { viewFleet: null, cellPx: BASE_LABEL_CELL_PX });
    expect(frame1.labels.length).toBeGreaterThanOrEqual(2);
    expect(frame1.labels.every((l) => l.dirty)).toBe(true);
    const initialBuilds = cache.textureBuildCount;
    expect(initialBuilds).toBe(frame1.labels.length);

    // Subsequent frames with identical text/color trigger zero texture regenerations.
    const frame2 = cache.update(sim, HUD_PALETTE, { viewFleet: null, cellPx: BASE_LABEL_CELL_PX + 2 });
    expect(frame2.labels.every((l) => !l.dirty)).toBe(true);
    expect(cache.textureBuildCount).toBe(initialBuilds);

    // Mutating only d0's Ore count regenerates ONLY d0's texture.
    d0.amt = Math.max(0, d0.amt - 1);
    const frame3 = cache.update(sim, HUD_PALETTE, { viewFleet: null, cellPx: BASE_LABEL_CELL_PX + 2 });
    const d0Entry = frame3.labels.find((l) => l.key === `deposit:${d0.id}`)!;
    const baseEntry = frame3.labels.find((l) => l.key === 'base:0')!;
    expect(d0Entry.dirty).toBe(true);
    expect(baseEntry.dirty).toBe(false);
    expect(cache.textureBuildCount).toBe(initialBuilds + 1);

    // Zooming out below threshold removes all active labels so GPU textures can be disposed.
    const zoomedOut = cache.update(sim, HUD_PALETTE, { viewFleet: null, cellPx: DETAIL_CELL_PX - 1 });
    expect(zoomedOut.labels.length).toBe(0);
    expect(zoomedOut.removedKeys).toContain('base:0');
    expect(zoomedOut.removedKeys).toContain(`deposit:${d0.id}`);

    // Re-entering zoomed view and calling clear() reports all active keys for unmount/toggle disposal.
    cache.update(sim, HUD_PALETTE, { viewFleet: null, cellPx: BASE_LABEL_CELL_PX });
    const cleared = cache.clear();
    expect(cleared).toContain('base:0');
    expect(cleared).toContain(`deposit:${d0.id}`);
    expect(cache.clear()).toEqual([]);
  });
});
