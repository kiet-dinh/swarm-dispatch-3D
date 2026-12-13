import { describe, expect, it } from 'vitest';
import { LEVELS, cfgOf, createSim, levelSeed, reach, rivalFleet, step, vision, withDefaults } from '../sim';
import { AgentMirror3D } from './agentMirror';
import type { AgentPalette } from './agentMirror';
import { cellToWorld, distanceBounds3d, fitCamera3d } from './sceneController';
import {
  FOLLOW_ZOOM,
  computeSelectionOverlay,
  followDistance3d,
  isClickGesture,
  pickAgentHybrid,
  pickRadiusCells,
  stepFollowCamera3d,
} from './interaction';
import type { SelectionPalette } from './interaction';

const PALETTE: AgentPalette = {
  scout: '#56b4e9',
  hauler: '#e69f00',
  beacon: '#009e73',
  digger: '#cc79a7',
  guard: '#0072b2',
  ore: '#f0e442',
  rubble: '#8b7355',
  danger: '#d55e00',
  lead: '#f4a261',
  fleetB: '#9b7ede',
  types: ['#f1c40f', '#e67e22', '#e74c3c', '#9b59b6'],
};

function makeStandardSim() {
  return createSim(LEVELS[0], withDefaults(LEVELS[0]), levelSeed(0));
}

function makeRivalSim() {
  const idx = LEVELS.findIndex((l) => l.id === 'contested-ground');
  if (idx < 0) throw new Error('Missing contested-ground level');
  return createSim(LEVELS[idx], withDefaults(LEVELS[idx]), levelSeed(idx));
}

describe('hybrid click-to-select picking', () => {
  it('prefers direct 3D Agent mesh raycast hit over a closer ground-plane candidate', () => {
    const sim = makeStandardSim();
    const mirror = new AgentMirror3D();
    const snap = mirror.update(sim, PALETTE, { dtMs: 0, speed: 1, running: false, viewFleet: null });
    expect(snap.count).toBeGreaterThanOrEqual(2);

    const directAgent = snap.agents[0];
    const groundAgent = snap.agents[1];

    const picked = pickAgentHybrid({
      directHitAgentId: directAgent.id,
      groundHit: { wx: groundAgent.wx, wz: groundAgent.wz },
      snapshot: snap,
      cellPx: 12,
    });

    expect(picked).toBe(directAgent.id);
  });

  it('falls back to ground-plane nearest visible Agent within 2D generous cell hit radius', () => {
    const sim = makeStandardSim();
    const mirror = new AgentMirror3D();
    const snap = mirror.update(sim, PALETTE, { dtMs: 0, speed: 1, running: false, viewFleet: null });
    // Pick the rightmost visible agent so offsetting +1.8 in +X has no nearer neighbor.
    let target = snap.agents[0];
    for (let i = 1; i < snap.count; i++) {
      if (snap.agents[i].wx > target.wx) target = snap.agents[i];
    }

    // At cellPx = 5, 2D radius is max(1.6, 10 / 5) = 2.0 cells.
    expect(pickRadiusCells(5)).toBeCloseTo(2.0, 5);
    // At cellPx = 20, 2D radius clamps to 1.6 cells.
    expect(pickRadiusCells(20)).toBeCloseTo(1.6, 5);

    // Click 1.8 cells away: hits at cellPx = 5 (radius 2.0), misses at cellPx = 20 (radius 1.6).
    const hitZoomedOut = pickAgentHybrid({
      directHitAgentId: null,
      groundHit: { wx: target.wx + 1.8, wz: target.wz },
      snapshot: snap,
      cellPx: 5,
    });
    expect(hitZoomedOut).toBe(target.id);

    const missZoomedIn = pickAgentHybrid({
      directHitAgentId: null,
      groundHit: { wx: target.wx + 1.8, wz: target.wz },
      snapshot: snap,
      cellPx: 20,
    });
    expect(missZoomedIn).toBeNull();
  });

  it('never picks hidden Rival Fleet Agents outside active View Fleet Visibility', () => {
    const sim = makeRivalSim();
    const rival = rivalFleet(sim)!;
    const hiddenRival = sim.agents.find((a) => a.fleet === rival.id && !sim.fleets[0].seen[sim.grid.idx(a.x, a.y)]);
    expect(hiddenRival).toBeDefined();

    const mirror = new AgentMirror3D();
    const snap = mirror.update(sim, PALETTE, { dtMs: 0, speed: 1, running: false, viewFleet: 0 });
    const wx = hiddenRival!.x + 0.5 - sim.grid.w / 2;
    const wz = hiddenRival!.y + 0.5 - sim.grid.h / 2;

    // Even if a caller passed the hidden rival's id or clicked directly on its coordinates, it cannot be picked.
    const pickedDirect = pickAgentHybrid({
      directHitAgentId: hiddenRival!.id,
      groundHit: { wx, wz },
      snapshot: snap,
      cellPx: 8,
    });
    expect(pickedDirect).toBeNull();

    const pickedGround = pickAgentHybrid({
      directHitAgentId: null,
      groundHit: { wx, wz },
      snapshot: snap,
      cellPx: 8,
    });
    expect(pickedGround).toBeNull();
  });

  it('returns null when clicking empty terrain or when both rays miss', () => {
    const sim = makeStandardSim();
    const mirror = new AgentMirror3D();
    const snap = mirror.update(sim, PALETTE, { dtMs: 0, speed: 1, running: false, viewFleet: null });

    expect(
      pickAgentHybrid({
        directHitAgentId: null,
        groundHit: { wx: -sim.grid.w / 2, wz: -sim.grid.h / 2 },
        snapshot: snap,
        cellPx: 12,
      }),
    ).toBeNull();

    expect(
      pickAgentHybrid({
        directHitAgentId: null,
        groundHit: null,
        snapshot: snap,
        cellPx: 12,
      }),
    ).toBeNull();
  });

  it('distinguishes click gestures from drag gestures using the 4px threshold', () => {
    expect(isClickGesture(0, 0)).toBe(true);
    expect(isClickGesture(2, 3)).toBe(true); // hypot = 3.605 < 4
    expect(isClickGesture(4, 0)).toBe(false);
    expect(isClickGesture(3, 3)).toBe(false); // hypot = 4.24 >= 4
  });
});

const SEL_PALETTE: SelectionPalette = {
  ink: '#e5edf2',
  radio: '#4cc9f0',
};

describe('3D selection overlay state', () => {
  it('computes highlight ring, vision radius, radio reach when radio enabled, and target line from Read-Only Mirror pose', () => {
    const radioLevelIdx = LEVELS.findIndex((l) => withDefaults(l).comm === 'radio');
    expect(radioLevelIdx).toBeGreaterThanOrEqual(0);
    const sim = createSim(LEVELS[radioLevelIdx], withDefaults(LEVELS[radioLevelIdx]), levelSeed(radioLevelIdx));
    const mirror = new AgentMirror3D();

    // Step until some agent acquires an active Ore deposit target.
    let targetAgent = sim.agents.find((a) => a.target !== null);
    for (let t = 0; t < 200 && !targetAgent; t++) {
      step(sim);
      targetAgent = sim.agents.find((a) => a.target !== null);
    }
    expect(targetAgent).toBeDefined();

    const rxBefore = targetAgent!.rx;
    const ryBefore = targetAgent!.ry;
    const snap = mirror.update(sim, PALETTE, { dtMs: 16, speed: 1, running: false, viewFleet: null });
    const mirrored = snap.agents.slice(0, snap.count).find((p) => p.id === targetAgent!.id)!;

    const overlay = computeSelectionOverlay(sim, snap, targetAgent!.id, SEL_PALETTE, 12);
    expect(overlay).not.toBeNull();
    expect(overlay!.agentId).toBe(targetAgent!.id);
    expect(overlay!.wx).toBeCloseTo(mirrored.wx, 6);
    expect(overlay!.wz).toBeCloseTo(mirrored.wz, 6);
    expect(overlay!.ringRadius).toBeCloseTo(0.7, 6);
    expect(overlay!.visionRadius).toBe(vision(targetAgent!));
    expect(overlay!.radioRadius).toBe(reach(sim, targetAgent!));
    expect(overlay!.ringColor).toBe(SEL_PALETTE.ink);
    expect(overlay!.radioColor).toBe(SEL_PALETTE.radio);

    const expectedTarget = cellToWorld(targetAgent!.target!.x + 0.5, targetAgent!.target!.y + 0.5, sim.grid);
    expect(overlay!.target).toEqual(expectedTarget);

    // Strictly read-only: Sim agent rx/ry untouched.
    expect(targetAgent!.rx).toBe(rxBefore);
    expect(targetAgent!.ry).toBe(ryBefore);
  });

  it('omits radio-reach circle when selected Agent Fleet does not use radio', () => {
    const sim = createSim(LEVELS[0], { ...withDefaults(LEVELS[0]), comm: 'silent' }, levelSeed(0));
    const mirror = new AgentMirror3D();
    const snap = mirror.update(sim, PALETTE, { dtMs: 0, speed: 1, running: false, viewFleet: null });
    const a = sim.agents[0];
    expect(cfgOf(sim, a).comm).toBe('silent');

    const overlay = computeSelectionOverlay(sim, snap, a.id, SEL_PALETTE, 5);
    expect(overlay).not.toBeNull();
    expect(overlay!.radioRadius).toBeNull();
    // Zoomed out (cellPx = 5): ringRadius expands to 6 / 5 = 1.2 cells matching 2D max(c * 0.7, 6).
    expect(overlay!.ringRadius).toBeCloseTo(1.2, 6);
  });

  it('returns null when nothing is selected or when selected Rival Agent is hidden by View Fleet Visibility', () => {
    const sim = makeRivalSim();
    const rival = rivalFleet(sim)!;
    const hiddenRival = sim.agents.find((a) => a.fleet === rival.id && !sim.fleets[0].seen[sim.grid.idx(a.x, a.y)]);
    expect(hiddenRival).toBeDefined();

    const mirror = new AgentMirror3D();
    const snap = mirror.update(sim, PALETTE, { dtMs: 0, speed: 1, running: false, viewFleet: 0 });

    expect(computeSelectionOverlay(sim, snap, null, SEL_PALETTE, 10)).toBeNull();
    expect(computeSelectionOverlay(sim, snap, 999999, SEL_PALETTE, 10)).toBeNull();
    expect(computeSelectionOverlay(sim, snap, hiddenRival!.id, SEL_PALETTE, 10)).toBeNull();
  });
});

describe('3D Follow camera tracking', () => {
  it('smoothly eases camera target toward the selected Agent and zooms to closer tactical orbit distance while preserving orbit angles', () => {
    const sim = makeRivalSim();
    const width = 800;
    const height = 509;
    const startPose = { ...fitCamera3d(width, height, sim.grid), polar: 0.72, azimuth: 0.4 };
    const target = { wx: 12.5, wz: -8.25 };
    const expectedFollowDist = followDistance3d(width, height, sim.grid);

    expect(expectedFollowDist).toBeCloseTo(startPose.distance / FOLLOW_ZOOM, 4);

    // Single 16ms step moves partway toward target and closer distance, keeping polar/azimuth intact.
    const step1 = stepFollowCamera3d(startPose, target, {
      dtSec: 0.016,
      width,
      height,
      grid: sim.grid,
      zoomIn: true,
    });
    expect(step1.targetX).toBeGreaterThan(startPose.targetX);
    expect(step1.targetX).toBeLessThan(target.wx);
    expect(step1.targetZ).toBeLessThan(startPose.targetZ);
    expect(step1.targetZ).toBeGreaterThan(target.wz);
    expect(step1.distance).toBeLessThan(startPose.distance);
    expect(step1.distance).toBeGreaterThan(expectedFollowDist);
    expect(step1.polar).toBeCloseTo(0.72, 6);
    expect(step1.azimuth).toBeCloseTo(0.4, 6);

    // After ~1 second of frames, camera converges onto target and tactical follow distance.
    let pose = step1;
    for (let i = 0; i < 60; i++) {
      pose = stepFollowCamera3d(pose, target, {
        dtSec: 1 / 60,
        width,
        height,
        grid: sim.grid,
        zoomIn: true,
      });
    }
    expect(pose.targetX).toBeCloseTo(target.wx, 2);
    expect(pose.targetZ).toBeCloseTo(target.wz, 2);
    expect(pose.distance).toBeCloseTo(expectedFollowDist, 2);
  });

  it('does not pull camera out when already zoomed closer than tactical follow distance', () => {
    const sim = makeRivalSim();
    const width = 800;
    const height = 509;
    const followDist = followDistance3d(width, height, sim.grid);
    const { minDistance } = distanceBounds3d(width, height, sim.grid);
    const closeDist = (minDistance + followDist) / 2;
    expect(closeDist).toBeLessThan(followDist);
    const startPose = { ...fitCamera3d(width, height, sim.grid), distance: closeDist };

    const next = stepFollowCamera3d(startPose, { wx: 4, wz: 3 }, {
      dtSec: 0.05,
      width,
      height,
      grid: sim.grid,
      zoomIn: true,
    });

    expect(next.distance).toBeCloseTo(closeDist, 6);
  });

  it('keeps camera target clamped inside map bounds and stationary on zero dt', () => {
    const sim = makeStandardSim();
    const width = 800;
    const height = 509;
    const startPose = fitCamera3d(width, height, sim.grid);

    const zeroDt = stepFollowCamera3d(startPose, { wx: 10, wz: 10 }, {
      dtSec: 0,
      width,
      height,
      grid: sim.grid,
      zoomIn: true,
    });
    expect(zeroDt).toEqual(startPose);

    const clamped = stepFollowCamera3d(startPose, { wx: 9999, wz: -9999 }, {
      dtSec: 5,
      width,
      height,
      grid: sim.grid,
      zoomIn: false,
    });
    expect(clamped.targetX).toBeLessThanOrEqual(sim.grid.w / 2);
    expect(clamped.targetZ).toBeGreaterThanOrEqual(-sim.grid.h / 2);
  });
});
