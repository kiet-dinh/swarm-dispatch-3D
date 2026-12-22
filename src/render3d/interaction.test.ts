import { describe, expect, it } from 'vitest';
import { LEVELS, cfgOf, createSim, levelSeed, reach, rivalFleet, step, vision, withDefaults } from '../sim';
import { AgentMirror3D } from './agentMirror';
import type { AgentPalette } from './agentMirror';
import { cellToWorld, distanceBounds3d, fitCamera3d } from './sceneController';
import type { Camera3DPose } from './sceneController';
import {
  ChaseCamera3D,
  FOLLOW_ZOOM,
  computeHoverReticle,
  computeSelectionOverlay,
  followDistance3d,
  isClickGesture,
  isPanDrag,
  pickAgentHybrid,
  pickRadiusCells,
  resolveCameraMode,
  stepCameraTransition,
  stepFollowCamera3d,
} from './interaction';

const PALETTE: AgentPalette = {
  scout: '#56b4e9',
  hauler: '#e69f00',
  beacon: '#009e73',
  digger: '#cc79a7',
  guard: '#0072b2',
  forger: '#2fd6b8',
  ore: '#f0e442',
  rubble: '#8b7355',
  trail: '#2fd6b8',
  danger: '#d55e00',
  lead: '#f4a261',
  fleetB: '#9b7ede',
  types: ['#f1c40f', '#e67e22', '#e74c3c', '#9b59b6'],
  coatPale: '#ede0c8',
  coatDark: '#3d3733',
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

describe('which drags pan', () => {
  const plain = { shiftKey: false, ctrlKey: false, metaKey: false };

  it('pans on a plain left-drag and orbits on a plain right-drag', () => {
    expect(isPanDrag({ ...plain, button: 0 })).toBe(true);
    expect(isPanDrag({ ...plain, button: 2 })).toBe(false);
  });

  it.each(['shiftKey', 'ctrlKey', 'metaKey'] as const)('swaps the two while %s is held', (key) => {
    expect(isPanDrag({ ...plain, button: 0, [key]: true })).toBe(false);
    expect(isPanDrag({ ...plain, button: 2, [key]: true })).toBe(true);
  });

  it('never pans on a middle-drag, which zooms', () => {
    expect(isPanDrag({ ...plain, button: 1 })).toBe(false);
    expect(isPanDrag({ ...plain, button: 1, shiftKey: true })).toBe(false);
  });
});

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

    const overlay = computeSelectionOverlay(sim, snap, targetAgent!.id, 12);
    expect(overlay).not.toBeNull();
    expect(overlay!.agentId).toBe(targetAgent!.id);
    expect(overlay!.wx).toBeCloseTo(mirrored.wx, 6);
    expect(overlay!.wz).toBeCloseTo(mirrored.wz, 6);
    expect(overlay!.ringRadius).toBeCloseTo(0.7, 6);
    expect(overlay!.visionRadius).toBe(vision(targetAgent!));
    expect(overlay!.radioRadius).toBe(reach(sim, targetAgent!));

    const expectedTarget = cellToWorld(targetAgent!.target!.x + 0.5, targetAgent!.target!.y + 0.5, sim.grid);
    expect(overlay!.target).toEqual({ wx: expectedTarget.x, wz: expectedTarget.z });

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

    const overlay = computeSelectionOverlay(sim, snap, a.id, 5);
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

    expect(computeSelectionOverlay(sim, snap, null, 10)).toBeNull();
    expect(computeSelectionOverlay(sim, snap, 999999, 10)).toBeNull();
    expect(computeSelectionOverlay(sim, snap, hiddenRival!.id, 10)).toBeNull();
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

/** Where the camera stands on the ground plane, relative to its orbit target, and how far back. */
function cameraOffset(pose: Camera3DPose) {
  const back = pose.distance * Math.sin(pose.polar);
  return { dx: back * Math.sin(pose.azimuth), dz: back * Math.cos(pose.azimuth), back };
}

describe('Chase Cam', () => {
  const grid = { w: 132, h: 84 };
  const view = { width: 1200, height: 764, grid };
  const start = fitCamera3d(view.width, view.height, grid);
  const east = { id: 1, wx: 3, wz: -2, yaw: 0 };
  const DEG = Math.PI / 180;

  function run(cam: ChaseCamera3D, from: Camera3DPose, target: typeof east, seconds: number, fps = 60) {
    let pose = from;
    for (let i = 0; i < seconds * fps; i++) pose = cam.step(pose, target, { ...view, dtSec: 1 / fps });
    return pose;
  }

  it('settles 6-8 cells behind the Agent at about 55 degrees, closer than the map zoom normally allows', () => {
    // The player's zoom limit stands further out than the chase distance here.
    expect(distanceBounds3d(view.width, view.height, grid).minDistance).toBeGreaterThan(8);

    const pose = run(new ChaseCamera3D(), start, east, 8);
    expect(pose.targetX).toBeCloseTo(3, 1);
    expect(pose.targetZ).toBeCloseTo(-2, 1);
    expect(pose.polar / DEG).toBeCloseTo(55, 0);
    const { dx, dz, back } = cameraOffset(pose);
    expect(back).toBeGreaterThanOrEqual(6);
    expect(back).toBeLessThanOrEqual(8);
    // Facing east (+X), so the camera stands due west.
    expect(dx).toBeCloseTo(-back, 1);
    expect(dz).toBeCloseTo(0, 1);

    // Facing south (+Z, yaw -90 degrees), so the camera stands due north.
    const south = cameraOffset(run(new ChaseCamera3D(), start, { ...east, yaw: -Math.PI / 2 }, 8));
    expect(south.dx).toBeCloseTo(0, 1);
    expect(south.dz).toBeCloseTo(-south.back, 1);
  });

  it('eases into a 90 degree turn, keeps it slow, and ends up behind the new heading without swinging past', () => {
    const cam = new ChaseCamera3D();
    let pose = run(cam, start, east, 8);
    const from = pose.azimuth;
    let fastest = 0;
    let furthest = 0;
    for (let i = 0; i < 5 * 60; i++) {
      const next = cam.step(pose, { ...east, yaw: Math.PI / 2 }, { ...view, dtSec: 1 / 60 });
      const turned = next.azimuth - pose.azimuth;
      if (i === 0) expect(turned / DEG).toBeLessThan(0.2);
      fastest = Math.max(fastest, turned * 60);
      furthest = Math.max(furthest, next.azimuth - from);
      pose = next;
    }
    expect(fastest / DEG).toBeLessThan(90);
    expect(furthest / DEG).toBeLessThan(90.5);
    expect((pose.azimuth - from) / DEG).toBeCloseTo(90, 0);
  });

  it('turns the short way round across the +/-180 degree seam', () => {
    const cam = new ChaseCamera3D();
    // Behind yaw -80 is azimuth -170; behind yaw -100 is azimuth -190, which is 170 the other way.
    let pose = run(cam, start, { ...east, yaw: -80 * DEG }, 8);
    let travelled = 0;
    for (let i = 0; i < 5 * 60; i++) {
      const next = cam.step(pose, { ...east, yaw: -100 * DEG }, { ...view, dtSec: 1 / 60 });
      travelled += Math.abs(next.azimuth - pose.azimuth);
      pose = next;
    }
    expect(travelled / DEG).toBeCloseTo(20, 0);
  });

  it('barely sways while an Agent jitters between two headings', () => {
    const cam = new ChaseCamera3D();
    let pose = run(cam, start, { ...east, yaw: 45 * DEG }, 8);
    let low = Infinity;
    let high = -Infinity;
    for (let i = 0; i < 4 * 60; i++) {
      const yaw = Math.floor(i / 12) % 2 === 0 ? 0 : 90 * DEG;
      pose = cam.step(pose, { ...east, yaw }, { ...view, dtSec: 1 / 60 });
      low = Math.min(low, pose.azimuth);
      high = Math.max(high, pose.azimuth);
    }
    expect((high - low) / DEG).toBeLessThan(10);
  });

  it('glides to a distant Agent, then never falls more than a few cells behind one moving at 16x', () => {
    const cam = new ChaseCamera3D();
    const far = { ...east, wx: -60, wz: 0 };
    const first = cam.step(start, far, { ...view, dtSec: 1 / 60 });
    expect(Math.abs(first.targetX - start.targetX)).toBeLessThan(10);

    let pose = run(cam, first, far, 4);
    // 80 cells a second: a cell every other tick at 16x.
    for (let i = 1; i <= 60; i++) {
      const target = { ...far, wx: -60 + (80 * i) / 60 };
      pose = cam.step(pose, target, { ...view, dtSec: 1 / 60 });
      expect(target.wx - pose.targetX).toBeLessThanOrEqual(2);
    }

    // Following another Agent instead glides again rather than cutting.
    const other = { ...east, id: 2, wx: -60 };
    const cut = cam.step(pose, other, { ...view, dtSec: 1 / 60 });
    expect(Math.abs(cut.targetX - pose.targetX)).toBeLessThan(10);
  });

  it('leaves the angles and distance to the player while they steer, but stays with the Agent', () => {
    const cam = new ChaseCamera3D();
    const behind = run(cam, start, east, 8);
    const held = { ...behind, azimuth: 1, polar: 0.5, distance: 20 };
    const next = cam.step(held, { ...east, wx: 4 }, { ...view, dtSec: 0.1, steer: false, zoom: false });
    expect(next.azimuth).toBe(1);
    expect(next.polar).toBe(0.5);
    expect(next.distance).toBe(20);
    expect(next.targetX).toBeGreaterThan(behind.targetX);

    // Letting go swings it back; a distance the player picked with the wheel is kept.
    let pose = next;
    for (let i = 0; i < 8 * 60; i++) pose = cam.step(pose, east, { ...view, dtSec: 1 / 60, zoom: false });
    expect(pose.azimuth).toBeCloseTo(behind.azimuth, 2);
    expect(pose.distance).toBe(20);
  });

  it('holds still on a zero time step', () => {
    expect(new ChaseCamera3D().step(start, east, { ...view, dtSec: 0 })).toEqual(start);
  });
});

describe('Chase Cam exit rules', () => {
  const chasing = { diorama: true, follow: true, followMode: 'chase', hasTarget: true } as const;

  it('chases only while Follow is on, in 3D+, with a visible Agent to ride along with', () => {
    expect(resolveCameraMode(chasing)).toBe('chase');
    // Manual pan, Fit and a minimap jump all turn Follow off.
    expect(resolveCameraMode({ ...chasing, follow: false })).toBe('free');
    // The Agent despawned or left the View Fleet's sight, or the player switched to Tactical 3D.
    expect(resolveCameraMode({ ...chasing, hasTarget: false })).toBe('orbit');
    expect(resolveCameraMode({ ...chasing, diorama: false })).toBe('orbit');
    expect(resolveCameraMode({ ...chasing, followMode: 'orbit' })).toBe('orbit');
  });

  it('eases back out to the Orbit Follow distance instead of cutting to it', () => {
    const grid = { w: 132, h: 84 };
    const view = { width: 1200, height: 764, grid };
    const close: Camera3DPose = { targetX: 3, targetZ: -2, distance: 8, polar: 0.96, azimuth: 1.2 };
    const target = { wx: 3, wz: -2 };

    const first = stepFollowCamera3d(close, target, { ...view, dtSec: 1 / 60, zoomOut: true });
    expect(first.distance).toBeGreaterThan(8);
    expect(first.distance).toBeLessThan(15);
    let pose = first;
    for (let i = 0; i < 120; i++) pose = stepFollowCamera3d(pose, target, { ...view, dtSec: 1 / 60, zoomOut: true });
    expect(pose.distance).toBeCloseTo(followDistance3d(view.width, view.height, grid), 1);
    expect(pose.azimuth).toBe(1.2);

    // A player already closer than the map's zoom limit is not thrown back to it either.
    expect(stepFollowCamera3d(close, target, { ...view, dtSec: 1 / 60 }).distance).toBe(8);
  });
});

describe('damped camera transitions', () => {
  const from: Camera3DPose = { targetX: 20, targetZ: -10, distance: 30, polar: 1, azimuth: 3 };
  const goal: Camera3DPose = { targetX: 0, targetZ: 0, distance: 120, polar: 0.8, azimuth: -3 };

  it('moves every part of the pose steadily to the goal, lands exactly on it, and turns the short way', () => {
    let pose = from;
    let seconds = 0;
    let turned = 0;
    for (let next = stepCameraTransition(pose, goal, 1 / 60); next !== goal; next = stepCameraTransition(pose, goal, 1 / 60)) {
      expect(next.distance).toBeGreaterThan(pose.distance);
      expect(next.distance).toBeLessThan(goal.distance);
      expect(next.targetX).toBeLessThan(pose.targetX);
      turned += Math.abs(next.azimuth - pose.azimuth);
      pose = next;
      seconds += 1 / 60;
      if (seconds > 5) throw new Error('never arrived');
    }
    expect(seconds).toBeGreaterThan(0.4);
    expect(seconds).toBeLessThan(2);
    // 3 to -3 radians is 0.28 the short way, not 6.
    expect(turned).toBeLessThan(0.3);
  });

  it('covers the same ground at any frame rate and waits on a zero time step', () => {
    const one = stepCameraTransition(from, goal, 0.1);
    const half = stepCameraTransition(stepCameraTransition(from, goal, 0.05), goal, 0.05);
    expect(half.distance).toBeCloseTo(one.distance, 6);
    expect(half.targetX).toBeCloseTo(one.targetX, 6);
    expect(stepCameraTransition(from, goal, 0)).toEqual(from);
  });
});

describe('hover reticle', () => {
  it('rings the hovered Agent where the mirror draws it, except one already selected', () => {
    const sim = makeStandardSim();
    const snap = new AgentMirror3D().update(sim, PALETTE, { dtMs: 0, speed: 1, running: false, viewFleet: null });
    const a = snap.agents[0];
    expect(computeHoverReticle(snap, a.id, null, 20)).toEqual({ wx: a.wx, wz: a.wz, radius: 0.7 });
    // Zoomed out it keeps a readable size on screen, like the selection ring: 6 px at 5 px a cell.
    expect(computeHoverReticle(snap, a.id, snap.agents[1].id, 5)?.radius).toBeCloseTo(1.2, 6);
    expect(computeHoverReticle(snap, a.id, a.id, 20)).toBeNull();
    expect(computeHoverReticle(snap, null, null, 20)).toBeNull();
  });

  it('never rings a Rival Agent the View Fleet cannot see', () => {
    const sim = makeRivalSim();
    const rival = rivalFleet(sim)!;
    const hidden = sim.agents.find((a) => a.fleet === rival.id && !sim.fleets[0].seen[sim.grid.idx(a.x, a.y)])!;
    const snap = new AgentMirror3D().update(sim, PALETTE, { dtMs: 0, speed: 1, running: false, viewFleet: 0 });
    expect(computeHoverReticle(snap, hidden.id, null, 20)).toBeNull();
  });
});
