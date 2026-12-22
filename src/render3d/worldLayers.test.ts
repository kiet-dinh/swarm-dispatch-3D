import { describe, expect, it } from 'vitest';
import { LEVELS, PING_TICKS, TPS, createSim, levelSeed, reach, step, withDefaults } from '../sim';
import type { Speed } from '../game/frame';
import { cellToWorld } from './sceneController';
import {
  BEACON_ARC_Y,
  SCENT_COLOR_DANGER,
  SCENT_COLOR_FLEET_B,
  SCENT_COLOR_TRAIL,
  SCENT_SHIMMER_MAX,
  WorldLayers3D,
  beaconArcPoint,
} from './worldLayers';
import type { WorldLayersPalette } from './worldLayers';

const PALETTE: WorldLayersPalette = {
  ink: '#dbe6ea',
  trail: '#2fd6b8',
  fleetB: '#9be26b',
  danger: '#ff6464',
  radio: '#c792ff',
  ore: '#e5803c',
  beacon: '#f78fb3',
  coatPale: '#ede0c8',
  coatDark: '#3d3733',
};

function levelById(id: string) {
  const idx = LEVELS.findIndex((l) => l.id === id);
  if (idx < 0) throw new Error(`Unknown level: ${id}`);
  return { level: LEVELS[idx], idx };
}

describe('WorldLayers3D — Signals, Stigmergy, Ore deposits & Base markers', () => {
  it('projects Fleet scent trail Signals with 2D color/intensity scaling and strict View Fleet Visibility', () => {
    const { level, idx } = levelById('contested-ground');
    const sim = createSim(level, withDefaults(level), levelSeed(idx));
    const playerFleet = sim.fleets[0];
    const rivalFleet = sim.fleets.find((f) => f.opponent)!;

    // Pick a seen open cell for Fleet 0 and an unseen open cell for both fleets.
    let seenOpen = -1;
    let unseenOpen = -1;
    for (let i = 0; i < sim.grid.size; i++) {
      if (sim.rock[i]) continue;
      if (seenOpen < 0 && playerFleet.seen[i] && !rivalFleet.seen[i]) seenOpen = i;
      if (unseenOpen < 0 && !sim.shown[i]) unseenOpen = i;
      if (seenOpen >= 0 && unseenOpen >= 0) break;
    }
    expect(seenOpen).toBeGreaterThanOrEqual(0);
    expect(unseenOpen).toBeGreaterThanOrEqual(0);

    // Seed scent Signal values directly on the test Sim (player strong + below-threshold + unseen, rival on seen cell).
    playerFleet.ph[seenOpen] = 2.0; // alpha = min(0.75, 0.12 + 2/4) = 0.62
    playerFleet.ph[unseenOpen] = 4.0; // unseen -> must never be projected
    rivalFleet.ph[seenOpen] = 1.0; // alpha = min(0.75, 0.12 + 1/4) = 0.37

    const layers = new WorldLayers3D();

    // All-fleets view: both fleets emit on seenOpen, neither emits on unseenOpen.
    const allSnap = layers.update(sim, PALETTE, {
      dtMs: 16,
      speed: 1,
      running: true,
      viewFleet: null,
      cellPx: 12,
    });

    const seenX = seenOpen % sim.grid.w;
    const seenY = Math.floor(seenOpen / sim.grid.w);
    const expectedWorld = cellToWorld(seenX + 0.5, seenY + 0.5, sim.grid);
    const unseenX = unseenOpen % sim.grid.w;
    const unseenY = Math.floor(unseenOpen / sim.grid.w);
    const unseenWorld = cellToWorld(unseenX + 0.5, unseenY + 0.5, sim.grid);

    const allCells: Array<{ wx: number; wz: number; alpha: number; colorSlot: number }> = [];
    for (let k = 0; k < allSnap.scentCount; k++) {
      const o = k * 4;
      allCells.push({
        wx: allSnap.scentData[o],
        wz: allSnap.scentData[o + 1],
        alpha: allSnap.scentData[o + 2],
        colorSlot: allSnap.scentData[o + 3],
      });
    }

    const playerHit = allCells.find(
      (c) => Math.abs(c.wx - expectedWorld.x) < 1e-4 && Math.abs(c.wz - expectedWorld.z) < 1e-4 && c.colorSlot === SCENT_COLOR_TRAIL,
    );
    const rivalHit = allCells.find(
      (c) => Math.abs(c.wx - expectedWorld.x) < 1e-4 && Math.abs(c.wz - expectedWorld.z) < 1e-4 && c.colorSlot === SCENT_COLOR_DANGER,
    );
    const unseenHit = allCells.find(
      (c) => Math.abs(c.wx - unseenWorld.x) < 1e-4 && Math.abs(c.wz - unseenWorld.z) < 1e-4,
    );

    expect(playerHit).toBeDefined();
    expect(playerHit!.alpha).toBeCloseTo(0.62, 5);
    expect(rivalHit).toBeDefined();
    expect(rivalHit!.alpha).toBeCloseTo(0.37, 5);
    expect(unseenHit).toBeUndefined();

    // View Fleet = 0: only Fleet 0 scent is emitted; Rival scent is excluded.
    const f0Snap = layers.update(sim, PALETTE, {
      dtMs: 16,
      speed: 1,
      running: true,
      viewFleet: 0,
      cellPx: 12,
    });
    for (let k = 0; k < f0Snap.scentCount; k++) {
      expect(f0Snap.scentData[k * 4 + 3]).toBe(SCENT_COLOR_TRAIL);
    }

    // View Fleet = rival: rival has NOT seen `seenOpen`, so zero scent at `seenOpen`.
    const rivalSnap = layers.update(sim, PALETTE, {
      dtMs: 16,
      speed: 1,
      running: true,
      viewFleet: rivalFleet.id,
      cellPx: 12,
    });
    for (let k = 0; k < rivalSnap.scentCount; k++) {
      const wx = rivalSnap.scentData[k * 4];
      const wz = rivalSnap.scentData[k * 4 + 1];
      expect(Math.abs(wx - expectedWorld.x) < 1e-4 && Math.abs(wz - expectedWorld.z) < 1e-4).toBe(false);
    }
  });

  it('uses Fleet B color for allied Fleet B scent Signals and projects worn path Stigmergy on Rubble maps', () => {
    // Allied Fleet B scent color on a multi-fleet level.
    const multiIdx = LEVELS.findIndex((l) => l.fleets && l.fleets.some((f) => !f.opponent));
    expect(multiIdx).toBeGreaterThanOrEqual(0);
    const multiSim = createSim(LEVELS[multiIdx], withDefaults(LEVELS[multiIdx]), levelSeed(multiIdx));
    const fleetB = multiSim.fleets[1];
    const fbCell = multiSim.grid.idx(fleetB.base.x, fleetB.base.y);
    fleetB.ph[fbCell] = 3.0; // alpha = min(0.75, 0.12 + 0.75) = 0.75

    const layers = new WorldLayers3D();
    const multiSnap = layers.update(multiSim, PALETTE, {
      dtMs: 16,
      speed: 1,
      running: true,
      viewFleet: fleetB.id,
      cellPx: 12,
    });
    const fbWorld = cellToWorld(fleetB.base.x + 0.5, fleetB.base.y + 0.5, multiSim.grid);
    let foundFleetB = false;
    for (let k = 0; k < multiSnap.scentCount; k++) {
      const o = k * 4;
      if (Math.abs(multiSnap.scentData[o] - fbWorld.x) < 1e-4 && Math.abs(multiSnap.scentData[o + 1] - fbWorld.z) < 1e-4) {
        expect(multiSnap.scentData[o + 2]).toBeCloseTo(0.75, 5);
        expect(multiSnap.scentData[o + 3]).toBe(SCENT_COLOR_FLEET_B);
        foundFleetB = true;
      }
    }
    expect(foundFleetB).toBe(true);

    // Worn paths (Stigmergy) on Shifting Ground (hasRubble = true).
    const { level: sgLevel, idx: sgIdx } = levelById('shifting-ground');
    const sgSim = createSim(sgLevel, withDefaults(sgLevel), levelSeed(sgIdx));
    expect(sgSim.hasRubble).toBe(true);

    // Step a few ticks and also seed explicit wear values (seen above threshold, below threshold, unseen).
    for (let t = 0; t < 5; t++) step(sgSim);
    let seenOpen = -1;
    let belowThresh = -1;
    let unseenOpen = -1;
    for (let i = 0; i < sgSim.grid.size; i++) {
      if (sgSim.rock[i]) continue;
      if (seenOpen < 0 && sgSim.shown[i]) seenOpen = i;
      else if (belowThresh < 0 && sgSim.shown[i] && i !== seenOpen) belowThresh = i;
      else if (unseenOpen < 0 && !sgSim.shown[i]) unseenOpen = i;
    }
    sgSim.wear[seenOpen] = 6.0; // alpha = min(0.7, 6/12) = 0.5
    sgSim.wear[belowThresh] = 0.49; // < 0.5 -> excluded
    if (unseenOpen >= 0) sgSim.wear[unseenOpen] = 10.0; // unseen -> excluded

    const sgSnap = layers.update(sgSim, PALETTE, {
      dtMs: 16,
      speed: 1,
      running: true,
      viewFleet: null,
      cellPx: 12,
    });

    const seenPos = cellToWorld((seenOpen % sgSim.grid.w) + 0.5, Math.floor(seenOpen / sgSim.grid.w) + 0.5, sgSim.grid);
    const belowPos = cellToWorld((belowThresh % sgSim.grid.w) + 0.5, Math.floor(belowThresh / sgSim.grid.w) + 0.5, sgSim.grid);
    let hitSeenAlpha = -1;
    let hitBelow = false;
    for (let k = 0; k < sgSnap.wearCount; k++) {
      const o = k * 3;
      const wx = sgSnap.wearData[o];
      const wz = sgSnap.wearData[o + 1];
      if (Math.abs(wx - seenPos.x) < 1e-4 && Math.abs(wz - seenPos.z) < 1e-4) hitSeenAlpha = sgSnap.wearData[o + 2];
      if (Math.abs(wx - belowPos.x) < 1e-4 && Math.abs(wz - belowPos.z) < 1e-4) hitBelow = true;
    }
    expect(hitSeenAlpha).toBeCloseTo(0.5, 5);
    expect(hitBelow).toBe(false);
  });

  it('projects survey grid markers only when zoomed in past the detail threshold', () => {
    const { level, idx } = levelById('first-light');
    const sim = createSim(level, withDefaults(level), levelSeed(idx));
    const layers = new WorldLayers3D();

    const zoomedOut = layers.update(sim, PALETTE, {
      dtMs: 16,
      speed: 1,
      running: true,
      viewFleet: null,
      cellPx: 6.9,
    });
    expect(zoomedOut.showSurveyGrid).toBe(false);
    expect(zoomedOut.surveyCount).toBe(0);

    const zoomedIn = layers.update(sim, PALETTE, {
      dtMs: 16,
      speed: 1,
      running: true,
      viewFleet: null,
      cellPx: 7,
    });
    expect(zoomedIn.showSurveyGrid).toBe(true);
    const expectedCols = Math.ceil(sim.grid.w / 4);
    const expectedRows = Math.ceil(sim.grid.h / 4);
    expect(zoomedIn.surveyCount).toBe(expectedCols * expectedRows);
    // First marker sits at cell corner (0, 0) -> world (-w/2, -h/2).
    const first = cellToWorld(0, 0, sim.grid);
    expect(zoomedIn.surveyCoords[0]).toBeCloseTo(first.x, 5);
    expect(zoomedIn.surveyCoords[1]).toBeCloseTo(first.z, 5);
  });

  it('projects Base footprints for player, allied Fleet B, and seen Rival Base with Visibility filtering', () => {
    // 1. Rival mission: Rival Base is hidden from Fleet 0 until Fleet 0 sees it, and dashed danger-colored when seen.
    const { level: rivalLevel, idx: rivalIdx } = levelById('contested-ground');
    const rivalSim = createSim(rivalLevel, withDefaults(rivalLevel), levelSeed(rivalIdx));
    const rival = rivalSim.fleets.find((f) => f.opponent)!;
    const layers = new WorldLayers3D();

    // Initially Fleet 0 has not seen the Rival Base.
    expect(rivalSim.fleets[0].seen[rivalSim.grid.idx(rival.base.x, rival.base.y)]).toBe(0);
    const f0Snap = layers.update(rivalSim, PALETTE, {
      dtMs: 16,
      speed: 1,
      running: true,
      viewFleet: 0,
      cellPx: 12,
    });
    const f0Bases = f0Snap.bases.slice(0, f0Snap.baseCount);
    expect(f0Bases).toHaveLength(1);
    expect(f0Bases[0].fleet).toBe(0);
    expect(f0Bases[0].dashed).toBe(false);
    expect(f0Bases[0].color).toBe(PALETTE.ink);

    // All-fleets view includes Rival's own sightings -> Rival Base is visible as dashed danger.
    const allSnap = layers.update(rivalSim, PALETTE, {
      dtMs: 16,
      speed: 1,
      running: true,
      viewFleet: null,
      cellPx: 12,
    });
    const allBases = allSnap.bases.slice(0, allSnap.baseCount);
    expect(allBases).toHaveLength(2);
    const rivalBaseMarker = allBases.find((b) => b.opponent)!;
    const expectedRivalPos = cellToWorld(rival.base.x + 0.5, rival.base.y + 0.5, rivalSim.grid);
    expect(rivalBaseMarker.wx).toBeCloseTo(expectedRivalPos.x, 5);
    expect(rivalBaseMarker.wz).toBeCloseTo(expectedRivalPos.z, 5);
    expect(rivalBaseMarker.dashed).toBe(true);
    expect(rivalBaseMarker.color).toBe(PALETTE.danger);

    // 2. Allied multi-fleet mission: Fleet B base is solid in fleetB color when seen.
    const multiIdx = LEVELS.findIndex((l) => l.fleets && l.fleets.some((f) => !f.opponent));
    const multiSim = createSim(LEVELS[multiIdx], withDefaults(LEVELS[multiIdx]), levelSeed(multiIdx));
    const multiSnap = layers.update(multiSim, PALETTE, {
      dtMs: 16,
      speed: 1,
      running: true,
      viewFleet: null,
      cellPx: 12,
    });
    const multiBases = multiSnap.bases.slice(0, multiSnap.baseCount);
    expect(multiBases).toHaveLength(2);
    const baseB = multiBases.find((b) => b.fleet === 1)!;
    expect(baseB.dashed).toBe(false);
    expect(baseB.opponent).toBe(false);
    expect(baseB.color).toBe(PALETTE.fleetB);
  });

  it('projects Common Picture live-link radii only when board mode is live and respecting View Fleet', () => {
    const { level, idx } = levelById('common-picture');
    const liveCfg = { ...withDefaults(level), board: 'live' as const };
    const liveSim = createSim(level, liveCfg, levelSeed(idx));
    const layers = new WorldLayers3D();

    const liveSnap = layers.update(liveSim, PALETTE, {
      dtMs: 16,
      speed: 1,
      running: true,
      viewFleet: null,
      cellPx: 12,
    });
    expect(liveSnap.liveLinkCount).toBe(1);
    const link = liveSnap.liveLinks[0];
    const baseWorld = cellToWorld(liveSim.fleets[0].base.x + 0.5, liveSim.fleets[0].base.y + 0.5, liveSim.grid);
    expect(link.wx).toBeCloseTo(baseWorld.x, 5);
    expect(link.wz).toBeCloseTo(baseWorld.z, 5);
    expect(link.radius).toBe(level.board!.reach);
    expect(link.color).toBe(PALETTE.radio);
    expect(link.opacity).toBeCloseTo(0.4, 5);

    // When board is 'base' (not live), no live-link radius is emitted.
    const baseOnlySim = createSim(level, { ...withDefaults(level), board: 'base' }, levelSeed(idx));
    const baseOnlySnap = layers.update(baseOnlySim, PALETTE, {
      dtMs: 16,
      speed: 1,
      running: true,
      viewFleet: null,
      cellPx: 12,
    });
    expect(baseOnlySnap.liveLinkCount).toBe(0);

    // Explicit View Fleet filtering on live-link radii: viewFleet = 0 includes Fleet 0's live link,
    // while a multi-fleet setup with a second fleet excludes Fleet 0 when viewing Fleet 1.
    const multiIdx = LEVELS.findIndex((l) => l.fleets && l.fleets.some((f) => !f.opponent));
    const multiLevel = { ...LEVELS[multiIdx], board: { reach: 10, cost: 0 } };
    const multiSim = createSim(multiLevel, { ...withDefaults(multiLevel), board: 'live' }, levelSeed(multiIdx));
    multiSim.fleets[0].cfg.board = 'live';
    multiSim.fleets[1].cfg.board = 'base';
    const vf0Snap = layers.update(multiSim, PALETTE, {
      dtMs: 16,
      speed: 1,
      running: true,
      viewFleet: 0,
      cellPx: 12,
    });
    expect(vf0Snap.liveLinkCount).toBe(1);
    expect(vf0Snap.liveLinks[0].fleet).toBe(0);
    const vf1Snap = layers.update(multiSim, PALETTE, {
      dtMs: 16,
      speed: 1,
      running: true,
      viewFleet: 1,
      cellPx: 12,
    });
    expect(vf1Snap.liveLinkCount).toBe(0);
  });

  it('projects Ore deposits and dropped Ore clusters scaled by remaining Ore with strict View Fleet Visibility', () => {
    const { level, idx } = levelById('contested-ground');
    const sim = createSim(level, withDefaults(level), levelSeed(idx));
    const rival = sim.fleets.find((f) => f.opponent)!;
    const layers = new WorldLayers3D();

    // Ensure we have deposits with distinct visibility & remaining Ore states.
    expect(sim.deposits.length).toBeGreaterThanOrEqual(2);
    const dPlayer = sim.deposits[0];
    const dRivalOnly = sim.deposits[1];

    // Configure dPlayer as half-depleted and seen by Fleet 0.
    dPlayer.seen = true;
    dPlayer.rivalSeen = false;
    sim.fleets[0].seen[sim.grid.idx(dPlayer.x, dPlayer.y)] = 1;
    sim.shown[sim.grid.idx(dPlayer.x, dPlayer.y)] = 1;
    dPlayer.amt = Math.floor(dPlayer.amt0 / 2);

    // Configure dRivalOnly as empty and seen only by the Rival Fleet.
    dRivalOnly.seen = false;
    dRivalOnly.rivalSeen = true;
    dRivalOnly.amt = 0;

    // Hide all other deposits so counts are exact.
    for (let i = 2; i < sim.deposits.length; i++) {
      sim.deposits[i].seen = false;
      sim.deposits[i].rivalSeen = false;
    }

    // Add a dropped Ore cluster on a cell seen by Fleet 0 (no perimeter ring, 2 chunks).
    sim.deposits.push({
      id: 999,
      x: sim.fleets[0].base.x,
      y: sim.fleets[0].base.y,
      r: 0.5,
      amt: 2,
      amt0: 2,
      seen: true,
      rivalSeen: false,
      announced: false,
      dots: [[0.1, -0.1], [-0.2, 0.2], [0.2, 0.1]],
      dropped: true,
    });

    // Fleet 0 view: sees dPlayer (active perimeter + half chunks) and dropped Ore (2 chunks, no perimeter), NOT dRivalOnly.
    const f0Snap = layers.update(sim, PALETTE, {
      dtMs: 16,
      speed: 1,
      running: true,
      viewFleet: 0,
      cellPx: 12,
    });
    expect(f0Snap.depositPerimeterCount).toBe(1);
    const p0 = f0Snap.depositPerimeters[0];
    const expectedP0 = cellToWorld(dPlayer.x + 0.5, dPlayer.y + 0.5, sim.grid);
    expect(p0.wx).toBeCloseTo(expectedP0.x, 5);
    expect(p0.wz).toBeCloseTo(expectedP0.z, 5);
    expect(p0.radius).toBeCloseTo(dPlayer.r + 0.9, 5);
    expect(p0.depleted).toBe(false);
    expect(p0.opacity).toBeCloseTo(0.35, 5);

    const expectedPlayerChunks = Math.ceil((dPlayer.amt / dPlayer.amt0) * dPlayer.dots.length);
    expect(f0Snap.oreChunkCount).toBe(expectedPlayerChunks + 2);

    // Rival view: sees ONLY dRivalOnly (depleted perimeter, 0 chunks).
    const rivalSnap = layers.update(sim, PALETTE, {
      dtMs: 16,
      speed: 1,
      running: true,
      viewFleet: rival.id,
      cellPx: 12,
    });
    expect(rivalSnap.depositPerimeterCount).toBe(1);
    expect(rivalSnap.depositPerimeters[0].depleted).toBe(true);
    expect(rivalSnap.depositPerimeters[0].opacity).toBeCloseTo(0.15, 5);
    expect(rivalSnap.oreChunkCount).toBe(0);

    // All-fleets view: sees both regular deposit perimeters (dPlayer + dRivalOnly) + dropped Ore chunks.
    const allSnap = layers.update(sim, PALETTE, {
      dtMs: 16,
      speed: 1,
      running: true,
      viewFleet: null,
      cellPx: 12,
    });
    expect(allSnap.depositPerimeterCount).toBe(2);
    expect(allSnap.oreChunkCount).toBe(expectedPlayerChunks + 2);
  });

  it('deduplicates and animates radio ping Signals over PING_TICKS, freezing when paused and snapping at 64x/Max', () => {
    const { level, idx } = levelById('contested-ground');
    const sim = createSim(level, withDefaults(level), levelSeed(idx));
    const rival = sim.fleets.find((f) => f.opponent)!;

    // Seed two close player pings (should deduplicate to the newest one) + one far player ping + one rival ping.
    const t0 = sim.tick;
    sim.fleets[0].pings.push(
      { x: 10, y: 10, r: 12, t: t0 }, // older, within r/2 (6) of (12, 10) -> deduplicated out
      { x: 12, y: 10, r: 12, t: t0 }, // newer -> kept
      { x: 30, y: 10, r: 12, t: t0 }, // far -> kept
    );
    rival.pings.push({ x: 50, y: 20, r: 10, t: t0 });

    const layers = new WorldLayers3D();

    // First frame at 1x (100ms per tick), dtMs = 0 -> age = 0, radius = r * 0.35, opacity = 0.55.
    const s0 = layers.update(sim, PALETTE, { dtMs: 0, speed: 1, running: true, viewFleet: null, cellPx: 12 });
    expect(s0.radioPingCount).toBe(3); // 2 deduplicated player pings + 1 rival ping
    const pNew = s0.radioPings.slice(0, s0.radioPingCount).find((p) => p.fleet === 0 && Math.abs(p.wx - cellToWorld(12.5, 10.5, sim.grid).x) < 1e-4)!;
    expect(pNew).toBeDefined();
    expect(pNew.age).toBeCloseTo(0, 5);
    expect(pNew.radius).toBeCloseTo(12 * 0.35, 5);
    expect(pNew.opacity).toBeCloseTo(0.55, 5);
    expect(pNew.color).toBe(PALETTE.radio);

    const pRival = s0.radioPings.slice(0, s0.radioPingCount).find((p) => p.fleet === rival.id)!;
    expect(pRival.color).toBe(PALETTE.danger);

    // Advance 50ms at 1x (half a tick) -> age = 0.5 / PING_TICKS.
    const sHalf = layers.update(sim, PALETTE, { dtMs: 50, speed: 1, running: true, viewFleet: 0, cellPx: 12 });
    expect(sHalf.radioPingCount).toBe(2); // View Fleet = 0 excludes rival ping
    const expectedAge = 0.5 / PING_TICKS;
    expect(sHalf.radioPings[0].age).toBeCloseTo(expectedAge, 5);
    expect(sHalf.radioPings[0].radius).toBeCloseTo(12 * (0.35 + 0.65 * expectedAge), 5);
    expect(sHalf.radioPings[0].opacity).toBeCloseTo(0.55 * (1 - expectedAge), 5);

    // While paused, dtMs must NOT advance ping expansion or decay.
    const sPaused = layers.update(sim, PALETTE, { dtMs: 500, speed: 1, running: false, viewFleet: 0, cellPx: 12 });
    expect(sPaused.radioPings[0].age).toBeCloseTo(expectedAge, 5);
    expect(sPaused.radioPings[0].radius).toBeCloseTo(sHalf.radioPings[0].radius, 5);

    // At 64x (snapped), age snaps to discrete (sim.tick - p.t) / PING_TICKS = 0.
    const sSnap = layers.update(sim, PALETTE, { dtMs: 50, speed: 64, running: true, viewFleet: 0, cellPx: 12 });
    expect(sSnap.radioPings[0].age).toBeCloseTo(0, 5);
  });

  it('projects planted Beacon network links for same-Fleet beacons within radio reach with radio-aware opacity', () => {
    const { level, idx } = levelById('echo-canyon');
    const radioCfg = { ...withDefaults(level), comm: 'radio' as const, crew: { ...withDefaults(level).crew, beacon: 3 } };
    const sim = createSim(level, radioCfg, levelSeed(idx));

    const beacons = sim.agents.filter((a) => a.role === 'beacon');
    expect(beacons.length).toBeGreaterThanOrEqual(3);
    const r = reach(sim, beacons[0]);

    // Plant beacons 0 and 1 within reach of each other; plant beacon 2 out of reach of both.
    beacons[0].state = 'planted';
    beacons[0].x = 2;
    beacons[0].y = 10;
    beacons[1].state = 'planted';
    beacons[1].x = 2 + Math.floor(r / 2);
    beacons[1].y = 10;
    beacons[2].state = 'planted';
    beacons[2].x = Math.min(sim.grid.w - 2, beacons[1].x + r + 4);
    beacons[2].y = 10;
    expect(beacons[2].x - beacons[1].x).toBeGreaterThan(r);

    const layers = new WorldLayers3D();
    const radioSnap = layers.update(sim, PALETTE, {
      dtMs: 16,
      speed: 1,
      running: true,
      viewFleet: null,
      cellPx: 12,
    });
    expect(radioSnap.beaconLinkCount).toBe(1);
    const link = radioSnap.beaconLinks[0];
    const p0 = cellToWorld(beacons[0].x + 0.5, beacons[0].y + 0.5, sim.grid);
    const p1 = cellToWorld(beacons[1].x + 0.5, beacons[1].y + 0.5, sim.grid);
    expect(link.x1).toBeCloseTo(p0.x, 5);
    expect(link.z1).toBeCloseTo(p0.z, 5);
    expect(link.x2).toBeCloseTo(p1.x, 5);
    expect(link.z2).toBeCloseTo(p1.z, 5);
    expect(link.radioActive).toBe(true);
    expect(link.opacity).toBeCloseTo(0.45, 5);
    expect(link.color).toBe(PALETTE.beacon);

    // When fleet comm is not 'radio', beacon link opacity dims to 0.15.
    const trailsCfg = { ...withDefaults(level), comm: 'trails' as const, crew: { ...withDefaults(level).crew, beacon: 2 } };
    const dimSim = createSim(level, trailsCfg, levelSeed(idx));
    const dimBeacons = dimSim.agents.filter((a) => a.role === 'beacon');
    dimBeacons[0].state = 'planted';
    dimBeacons[0].x = 10;
    dimBeacons[0].y = 10;
    dimBeacons[1].state = 'planted';
    dimBeacons[1].x = 12;
    dimBeacons[1].y = 10;

    const dimSnap = layers.update(dimSim, PALETTE, {
      dtMs: 16,
      speed: 1,
      running: true,
      viewFleet: null,
      cellPx: 12,
    });
    expect(dimSnap.beaconLinkCount).toBe(1);
    expect(dimSnap.beaconLinks[0].radioActive).toBe(false);
    expect(dimSnap.beaconLinks[0].opacity).toBeCloseTo(0.15, 5);

    // Cross-fleet isolation: planted Beacons from different Fleets never link even when adjacent.
    const multiIdx = LEVELS.findIndex((l) => l.fleets && l.fleets.some((f) => !f.opponent));
    const multiSim = createSim(LEVELS[multiIdx], withDefaults(LEVELS[multiIdx]), levelSeed(multiIdx));
    const a0 = multiSim.agents.find((a) => a.fleet === 0)!;
    const a1 = multiSim.agents.find((a) => a.fleet === 1)!;
    a0.state = 'planted';
    a0.x = 10;
    a0.y = 10;
    a1.state = 'planted';
    a1.x = 11;
    a1.y = 10;
    const crossSnap = layers.update(multiSim, PALETTE, {
      dtMs: 16,
      speed: 1,
      running: true,
      viewFleet: null,
      cellPx: 12,
    });
    expect(crossSnap.beaconLinkCount).toBe(0);

    // View Fleet Visibility filtering: Fleet B's planted Beacon pair on unseen cells is hidden from Fleet 0 view.
    const bAgents = multiSim.agents.filter((a) => a.fleet === 1);
    expect(bAgents.length).toBeGreaterThanOrEqual(2);
    // Find two adjacent cells unseen by Fleet 0.
    let bx = -1;
    let by = -1;
    for (let y = 1; y < multiSim.grid.h - 1 && bx < 0; y++) {
      for (let x = 1; x < multiSim.grid.w - 2; x++) {
        if (!multiSim.fleets[0].seen[multiSim.grid.idx(x, y)] && !multiSim.fleets[0].seen[multiSim.grid.idx(x + 1, y)]) {
          bx = x;
          by = y;
          break;
        }
      }
    }
    expect(bx).toBeGreaterThanOrEqual(0);
    bAgents[0].state = 'planted';
    bAgents[0].x = bx;
    bAgents[0].y = by;
    bAgents[1].state = 'planted';
    bAgents[1].x = bx + 1;
    bAgents[1].y = by;
    const f0HiddenSnap = layers.update(multiSim, PALETTE, {
      dtMs: 16,
      speed: 1,
      running: true,
      viewFleet: 0,
      cellPx: 12,
    });
    expect(f0HiddenSnap.beaconLinkCount).toBe(0);
    const f1VisibleSnap = layers.update(multiSim, PALETTE, {
      dtMs: 16,
      speed: 1,
      running: true,
      viewFleet: 1,
      cellPx: 12,
    });
    expect(f1VisibleSnap.beaconLinkCount).toBe(1);
  });
});

describe('WorldLayers3D — Diorama 3D crystalline Ore & Base stations', () => {
  const opts = { dtMs: 16, speed: 1 as const, running: true, viewFleet: null, cellPx: 12 };

  /** Show only the first deposit (on a seen cell), so crystal counts are exact. */
  function soloDeposit(sim: ReturnType<typeof createSim>) {
    const d = sim.deposits.find((dep) => !dep.dropped && sim.shown[sim.grid.idx(dep.x, dep.y)]) ?? sim.deposits[0];
    sim.shown[sim.grid.idx(d.x, d.y)] = 1;
    for (const other of sim.deposits) {
      if (other === d) continue;
      other.seen = false;
      other.rivalSeen = false;
    }
    d.seen = true;
    return d;
  }

  it('sheds crystal shards as a deposit depletes: 7 full, 4 at half, 1 at its last unit, none when empty', () => {
    const { level, idx } = levelById('first-light');
    const sim = createSim(level, withDefaults(level), levelSeed(idx));
    const d = soloDeposit(sim);
    d.amt0 = 100;
    const layers = new WorldLayers3D();
    const shardsAt = (amt: number) => {
      d.amt = amt;
      const snap = layers.update(sim, PALETTE, opts);
      return snap.crystalCount === 0 ? 0 : snap.crystals[0].shards;
    };
    expect(shardsAt(100)).toBe(7);
    expect(shardsAt(50)).toBe(4);
    expect(shardsAt(1)).toBe(1);
    expect(shardsAt(0)).toBe(0);

    d.amt = 50;
    const c = layers.update(sim, PALETTE, opts).crystals[0];
    const expected = cellToWorld(d.x + 0.5, d.y + 0.5, sim.grid);
    expect(c.wx).toBeCloseTo(expected.x, 5);
    expect(c.wz).toBeCloseTo(expected.z, 5);
  });

  it('emits zero crystals on an unseen cell, in every view, even for a deposit flagged seen', () => {
    const { level, idx } = levelById('contested-ground');
    const sim = createSim(level, withDefaults(level), levelSeed(idx));
    const d = soloDeposit(sim);
    d.amt = d.amt0;
    const layers = new WorldLayers3D();
    expect(layers.update(sim, PALETTE, opts).crystalCount).toBe(1);

    const cell = sim.grid.idx(d.x, d.y);
    sim.shown[cell] = 0;
    for (const f of sim.fleets) f.seen[cell] = 0;
    d.rivalSeen = true;
    for (const viewFleet of [null, 0, sim.fleets.find((f) => f.opponent)!.id]) {
      expect(layers.update(sim, PALETTE, { ...opts, viewFleet }).crystalCount).toBe(0);
    }
  });

  it('shimmers a crystal only while its deposit is regrowing in place', () => {
    const regrowLevel = levelById('boom-and-bust');
    const sim = createSim(regrowLevel.level, withDefaults(regrowLevel.level), levelSeed(regrowLevel.idx));
    expect(sim.fleets[0].cfg.growth?.regrow ?? 0).toBeGreaterThan(0);
    const d = soloDeposit(sim);
    const layers = new WorldLayers3D();

    d.amt = Math.ceil(d.amt0 / 2);
    expect(layers.update(sim, PALETTE, opts).crystals[0].shimmer).toBeGreaterThan(0);
    d.amt = d.amt0;
    expect(layers.update(sim, PALETTE, opts).crystals[0].shimmer).toBe(0);

    const still = levelById('first-light');
    const fixed = createSim(still.level, withDefaults(still.level), levelSeed(still.idx));
    const fd = soloDeposit(fixed);
    fd.amt = Math.ceil(fd.amt0 / 2);
    expect(new WorldLayers3D().update(fixed, PALETTE, opts).crystals[0].shimmer).toBe(0);
  });

  it('dims a fading deposit on the colony schedule: full brightness before it starts, 0.4632 once faded to fadeTo 0.024', () => {
    const { level, idx } = levelById('evolution');
    const sim = createSim(level, withDefaults(level), levelSeed(idx));
    const d = soloDeposit(sim);
    d.fades = true;
    sim.fleets[0].cfg.evolve = { mutation: 0, fade: 10, fadeFor: 10 };
    const layers = new WorldLayers3D();

    expect(layers.update(sim, PALETTE, opts).crystals[0].brightness).toBe(1);
    sim.tick = 30 * TPS;
    // 0.45 + 0.55 * fadeTo (0.024), the evolution level's own floor.
    expect(layers.update(sim, PALETTE, opts).crystals[0].brightness).toBeCloseTo(0.4632, 4);
    d.fades = false;
    expect(layers.update(sim, PALETTE, opts).crystals[0].brightness).toBe(1);
  });

  it('fills the Base Ore hopper from the store on growth missions (6 births full) and from delivered/quota elsewhere', () => {
    const grow = levelById('boom-and-bust');
    const colony = createSim(grow.level, withDefaults(grow.level), levelSeed(grow.idx));
    const cost = colony.fleets[0].cfg.growth!.cost;
    const layers = new WorldLayers3D();
    colony.fleets[0].store = cost * 3;
    expect(layers.update(colony, PALETTE, opts).bases[0].fill).toBeCloseTo(0.5, 5);
    colony.fleets[0].store = cost * 60;
    expect(layers.update(colony, PALETTE, opts).bases[0].fill).toBe(1);

    const quota = levelById('first-light');
    const run = createSim(quota.level, withDefaults(quota.level), levelSeed(quota.idx));
    expect(run.quota).toBeGreaterThan(0);
    run.fleets[0].delivered = run.quota / 4;
    expect(new WorldLayers3D().update(run, PALETTE, opts).bases[0].fill).toBeCloseTo(0.25, 5);
  });

  it('pulses the Base alarm strobe only while fleet.alarm > 0, holding its phase on Pause', () => {
    const { level, idx } = levelById('first-light');
    const sim = createSim(level, withDefaults(level), levelSeed(idx));
    const layers = new WorldLayers3D();
    sim.fleets[0].alarm = 0;
    expect(layers.update(sim, PALETTE, opts).bases[0].alarm).toBe(0);

    sim.fleets[0].alarm = 2;
    const pulses = new Set<number>();
    for (let k = 0; k < 12; k++) {
      const a = layers.update(sim, PALETTE, { ...opts, dtMs: 70 }).bases[0].alarm;
      expect(a).toBeGreaterThanOrEqual(0.25);
      expect(a).toBeLessThanOrEqual(1);
      pulses.add(Number(a.toFixed(3)));
    }
    expect(pulses.size).toBeGreaterThan(3);

    const paused = { ...opts, dtMs: 70, running: false };
    const held = layers.update(sim, PALETTE, paused).bases[0].alarm;
    expect(layers.update(sim, PALETTE, paused).bases[0].alarm).toBe(held);
  });

  it('packs loose (dropped) Ore chunks first so Diorama 3D can keep them while deposits become crystals', () => {
    const { level, idx } = levelById('first-light');
    const sim = createSim(level, withDefaults(level), levelSeed(idx));
    const d = soloDeposit(sim);
    d.amt = d.amt0;
    const base = sim.fleets[0].base;
    sim.deposits.push({
      id: 998, x: base.x, y: base.y, r: 0.5, amt: 2, amt0: 2, seen: true, rivalSeen: false, announced: false,
      dots: [[0.1, -0.1], [-0.2, 0.2], [0.2, 0.1]], dropped: true,
    });
    const snap = new WorldLayers3D().update(sim, PALETTE, opts);
    expect(snap.droppedChunkCount).toBe(2);
    expect(snap.oreChunkCount).toBeGreaterThan(2);
    const pile = cellToWorld(base.x + 0.5, base.y + 0.5, sim.grid);
    for (let k = 0; k < 2; k++) {
      expect(Math.abs(snap.oreChunkData[k * 4] - pile.x)).toBeLessThan(0.5);
      expect(Math.abs(snap.oreChunkData[k * 4 + 1] - pile.z)).toBeLessThan(0.5);
    }
  });

  it("never shows the rival Fleet's private store, score or alarm on its Base station: an empty, quiet hopper", () => {
    const { level, idx } = levelById('contested-ground');
    const sim = createSim(level, withDefaults(level), levelSeed(idx));
    const rival = sim.fleets.find((f) => f.opponent)!;
    sim.shown[sim.grid.idx(rival.base.x, rival.base.y)] = 1;
    rival.store = 500;
    rival.delivered = sim.quota;
    rival.alarm = 3;
    const snap = new WorldLayers3D().update(sim, PALETTE, opts);
    const rivalBase = snap.bases.slice(0, snap.baseCount).find((b) => b.opponent)!;
    expect(rivalBase).toBeDefined();
    expect(rivalBase.fill).toBe(0);
    expect(rivalBase.alarm).toBe(0);
  });

  it('dims the alarm strobe as fleet.alarm decays and turns it off below 0.05, since the Sim only halves it, never zeroes it', () => {
    const { level, idx } = levelById('first-light');
    const sim = createSim(level, withDefaults(level), levelSeed(idx));
    const layers = new WorldLayers3D();
    const peak = (alarm: number) => {
      sim.fleets[0].alarm = alarm;
      let most = 0;
      for (let k = 0; k < 40; k++) most = Math.max(most, layers.update(sim, PALETTE, { ...opts, dtMs: 40 }).bases[0].alarm);
      return most;
    };
    // A residue far below one hurt mark, as left by exponential decay: off.
    expect(peak(1e-6)).toBe(0);
    expect(peak(0.04)).toBe(0);
    // Fading: the strobe is weaker than at full alarm, but still on.
    const faint = peak(0.2);
    expect(faint).toBeGreaterThan(0);
    expect(faint).toBeLessThanOrEqual(0.2 + 1e-9);
    expect(peak(2)).toBeGreaterThan(0.9);
  });
});

describe('WorldLayers3D — Diorama 3D Beacon arcs and scent shimmer', () => {
  const LIVE = { dtMs: 100, speed: 1, running: true, viewFleet: null, cellPx: 20 } as const;

  /** Two planted Beacons in radio reach, `gap` cells apart. */
  function linkedSim(gap: number, comm: 'radio' | 'trails' = 'radio') {
    const { level, idx } = levelById('echo-canyon');
    const base = withDefaults(level);
    const sim = createSim(level, { ...base, comm, crew: { ...base.crew, beacon: 2 } }, levelSeed(idx));
    const [a, b] = sim.agents.filter((x) => x.role === 'beacon' && x.fleet === 0);
    for (const x of [a, b]) x.state = 'planted';
    a.x = 4;
    a.y = 10;
    b.x = 4 + gap;
    b.y = 10;
    return { sim, a, b };
  }

  it('lifts a link into a parabola: ends on the Beacons, highest halfway, the same both ways', () => {
    const { sim, a, b } = linkedSim(6);
    const link = new WorldLayers3D().update(sim, PALETTE, LIVE).beaconLinks[0];
    const at = (t: number) => beaconArcPoint(link, t, { x: 0, y: 0, z: 0 });
    const pa = cellToWorld(a.x + 0.5, a.y + 0.5, sim.grid);
    const pb = cellToWorld(b.x + 0.5, b.y + 0.5, sim.grid);

    expect(at(0)).toEqual({ x: pa.x, y: BEACON_ARC_Y, z: pa.z });
    expect(at(1)).toEqual({ x: pb.x, y: BEACON_ARC_Y, z: pb.z });
    expect(at(0.5).x).toBeCloseTo((pa.x + pb.x) / 2, 6);
    const apex = at(0.5).y - BEACON_ARC_Y;
    expect(apex).toBeGreaterThan(0.5);
    // A parabola is at three quarters of its height a quarter of the way along.
    expect(at(0.25).y - BEACON_ARC_Y).toBeCloseTo(0.75 * apex, 6);
    expect(at(0.75).y).toBeCloseTo(at(0.25).y, 6);
  });

  it('arches longer links higher, but never out of the diorama', () => {
    const rise = (gap: number) => new WorldLayers3D().update(linkedSim(gap).sim, PALETTE, LIVE).beaconLinks[0].rise;
    expect(rise(8)).toBeGreaterThan(rise(4));
    const { sim, a } = linkedSim(1);
    expect(rise(Math.floor(reach(sim, a)))).toBeLessThanOrEqual(3);
  });

  it('sends a pulse along a live radio link, holds it on Pause, and sends none without radio', () => {
    const { sim } = linkedSim(6);
    const layers = new WorldLayers3D();
    const first = layers.update(sim, PALETTE, LIVE).beaconLinks[0].pulse!;
    const second = layers.update(sim, PALETTE, LIVE).beaconLinks[0].pulse!;
    expect(first).toBeGreaterThanOrEqual(0);
    expect(first).toBeLessThan(1);
    expect(second).not.toBe(first);

    expect(layers.update(sim, PALETTE, { ...LIVE, running: false }).beaconLinks[0].pulse).toBe(second);

    const silent = new WorldLayers3D().update(linkedSim(6, 'trails').sim, PALETTE, LIVE);
    expect(silent.beaconLinks[0].pulse).toBeNull();
  });

  it('keeps Signals moving at 64x and Max, in real time, and holds them on Pause and once the run is over', () => {
    const { sim } = linkedSim(6);
    const layers = new WorldLayers3D();
    const at = (speed: Speed, running = true) => {
      const snap = layers.update(sim, PALETTE, { ...LIVE, speed, running });
      return { sec: snap.signalSec, pulse: snap.beaconLinks[0].pulse! };
    };
    // 100 ms a frame at 4 cells a second over 6 cells: the same small step at every speed, so none makes it jump.
    let last = at(1);
    for (const speed of [16, 64, 'max', 'max', 1] as const) {
      const next = at(speed);
      expect(next.sec - last.sec).toBeCloseTo(0.1, 6);
      expect((next.pulse - last.pulse + 1) % 1).toBeCloseTo(0.4 / 6, 6);
      last = next;
    }
    expect(at(64, false)).toEqual(last);
    expect(at('max', false)).toEqual(last);
    sim.over = 'done';
    expect(at('max')).toEqual(last);
  });

  it('still rests the Base alarm strobe at 64x and Max', () => {
    const { sim } = linkedSim(6);
    sim.fleets[0].alarm = 1;
    const layers = new WorldLayers3D();
    const strobe = (speed: Speed) => layers.update(sim, PALETTE, { ...LIVE, speed }).bases[0].alarm;
    const held = strobe(1);
    expect(strobe(64)).toBe(held);
    expect(strobe('max')).toBe(held);
    expect(strobe(1)).not.toBe(held);
  });

  it('animates scent only while running, and its crest never outshines the Fleet color', () => {
    const { sim } = linkedSim(6);
    const layers = new WorldLayers3D();
    const t0 = layers.update(sim, PALETTE, LIVE).signalSec;
    const t1 = layers.update(sim, PALETTE, LIVE).signalSec;
    expect(t1).toBeGreaterThan(t0);
    expect(layers.update(sim, PALETTE, { ...LIVE, running: false }).signalSec).toBe(t1);

    const open = sim.rock.findIndex((r, i) => r === 0 && sim.shown[i] === 1);
    sim.fleets[0].ph[open] = 1000;
    const snap = layers.update(sim, PALETTE, LIVE);
    let strongest = 0;
    for (let i = 0; i < snap.scentCount; i++) strongest = Math.max(strongest, snap.scentData[i * 4 + 2]);
    expect(strongest).toBeCloseTo(0.75, 6);
    expect(strongest * SCENT_SHIMMER_MAX).toBeLessThanOrEqual(1);
  });

  it('projects Lure forged scent into both base scent and forgedScentData, gated by Visibility', () => {
    const { level, idx } = levelById('lure');
    const sim = createSim(level, withDefaults(level), levelSeed(idx));
    const playerFleet = sim.fleets[0];
    expect(playerFleet.forged).not.toBeNull();

    const openSeen = sim.rock.findIndex((r, i) => r === 0 && sim.shown[i] === 1);
    const openUnseen = sim.rock.findIndex((r, i) => r === 0 && sim.shown[i] === 0);
    expect(openSeen).toBeGreaterThanOrEqual(0);
    expect(openUnseen).toBeGreaterThanOrEqual(0);

    playerFleet.ph.fill(0);
    playerFleet.forged!.fill(0);
    playerFleet.forged![openSeen] = 1.6;
    playerFleet.forged![openUnseen] = 2.0;

    const layers = new WorldLayers3D();
    const snap = layers.update(sim, PALETTE, { dtMs: 16, speed: 1, running: true, viewFleet: null, cellPx: 12 });
    expect(snap.scentCount).toBe(1);
    expect(snap.scentData[3]).toBe(SCENT_COLOR_TRAIL);
    expect(snap.forgedScentCount).toBe(1);
    expect(snap.forgedScentData[2]).toBeCloseTo(Math.min(1, 0.6 + 1.6 / 4), 5);
  });

  it('projects Camouflage rival guard sight lines and depleting search-image rings, gated by Visibility', () => {
    const { level, idx } = levelById('hidden-in-plain-sight');
    const sim = createSim(level, withDefaults(level), levelSeed(idx));
    const guard = sim.agents.find((a) => a.role === 'guard' && sim.fleets[a.fleet].opponent)!;
    const hauler = sim.agents.find((a) => a.fleet === 0 && a.role === 'hauler')!;

    guard.mind.intruders.set(hauler.id, { x: hauler.x, y: hauler.y, t: sim.tick, hop: 0, carrying: false });
    guard.image = { coat: 1, until: sim.tick + level.camo!.image * TPS * 0.5 };

    // Unseen guard emits neither sight lines nor search-image ring.
    sim.shown[sim.grid.idx(guard.x, guard.y)] = 0;
    const layers = new WorldLayers3D();
    const hiddenSnap = layers.update(sim, PALETTE, { dtMs: 16, speed: 1, running: true, viewFleet: null, cellPx: 12 });
    expect(hiddenSnap.guardSightLineCount).toBe(0);
    expect(hiddenSnap.guardSearchImageCount).toBe(0);

    // Reveal the guard -> both sight line and half-full dark-coat search-image ring appear.
    sim.shown[sim.grid.idx(guard.x, guard.y)] = 1;
    const shownSnap = layers.update(sim, PALETTE, { dtMs: 16, speed: 1, running: true, viewFleet: null, cellPx: 12 });
    expect(shownSnap.guardSightLineCount).toBe(1);
    expect(shownSnap.guardSearchImageCount).toBe(1);
    expect(shownSnap.guardSearchImages[0].coat).toBe(1);
    expect(shownSnap.guardSearchImages[0].color).toBe(PALETTE.coatDark);
    expect(shownSnap.guardSearchImages[0].left).toBeCloseTo(0.5, 5);
  });
});
