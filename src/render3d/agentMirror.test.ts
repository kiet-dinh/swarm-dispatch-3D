import { describe, expect, it } from 'vitest';
import { LEVELS, createSim, levelSeed, step, withDefaults } from '../sim';
import { cellToWorld } from './sceneController';
import { AgentMirror3D, FrameThrottle3D, MAX_DRAW_MS, lerpAngle } from './agentMirror';
import type { AgentPalette } from './agentMirror';

const PALETTE: AgentPalette = {
  scout: '#4cc9f0',
  hauler: '#f4a261',
  beacon: '#a8dadc',
  digger: '#e9c46a',
  guard: '#8ac926',
  ore: '#ffbe0b',
  rubble: '#5e4c3c',
  danger: '#e63946',
  lead: '#90be6d',
  fleetB: '#b5179e',
  types: ['#4895ef', '#4cc9f0', '#f4a261', '#f77f00'],
};

describe('AgentMirror3D Read-Only Mirror', () => {
  it('initializes agents in place without mutating Sim or Agent.rx/ry', () => {
    const sim = createSim(LEVELS[0], withDefaults(LEVELS[0]), levelSeed(0));
    step(sim);

    const beforeAgents = sim.agents.map((a) => ({
      id: a.id,
      x: a.x,
      y: a.y,
      rx: a.rx,
      ry: a.ry,
      heading: a.heading,
    }));

    const mirror = new AgentMirror3D();
    const snap = mirror.update(sim, PALETTE, {
      dtMs: 16,
      speed: 1,
      running: true,
      viewFleet: null,
    });

    // Zero mutation of Sim Agent fields (including rx/ry).
    expect(
      sim.agents.map((a) => ({
        id: a.id,
        x: a.x,
        y: a.y,
        rx: a.rx,
        ry: a.ry,
        heading: a.heading,
      })),
    ).toEqual(beforeAgents);

    expect(snap.mirrorSize).toBe(sim.agents.length);
    expect(snap.count).toBe(sim.agents.length);

    // Every initial agent spawns in place at its current grid cell center (no sliding from origin).
    for (let i = 0; i < snap.count; i++) {
      const p = snap.agents[i];
      const a = sim.byId.get(p.id)!;
      const expected = cellToWorld(a.x + 0.5, a.y + 0.5, sim.grid);
      expect(p.wx).toBeCloseTo(expected.x);
      expect(p.wz).toBeCloseTo(expected.z);
    }
  });

  it('interpolates position and shortest-arc heading at 1x-16x and advances ambientTime', () => {
    const sim = createSim(LEVELS[0], withDefaults(LEVELS[0]), levelSeed(0));
    const mirror = new AgentMirror3D();

    // Advance until at least one agent moves to a new cell.
    let movedId: number | null = null;
    let prevX = 0;
    let prevY = 0;
    let currX = 0;
    let currY = 0;

    mirror.update(sim, PALETTE, { dtMs: 16, speed: 1, running: true, viewFleet: null });
    for (let t = 0; t < 40 && movedId === null; t++) {
      const before = new Map(sim.agents.map((a) => [a.id, { x: a.x, y: a.y }]));
      step(sim);
      for (const a of sim.agents) {
        const b = before.get(a.id);
        if (b && (b.x !== a.x || b.y !== a.y)) {
          movedId = a.id;
          prevX = b.x;
          prevY = b.y;
          currX = a.x;
          currY = a.y;
          break;
        }
      }
      if (movedId === null) {
        mirror.update(sim, PALETTE, { dtMs: 100, speed: 1, running: true, viewFleet: null });
      }
    }
    expect(movedId).not.toBeNull();

    // At 1x (100 ms/tick), a 50 ms frame after the tick should interpolate halfway between prev and curr.
    const halfSnap = mirror.update(sim, PALETTE, { dtMs: 50, speed: 1, running: true, viewFleet: null });
    const halfAgent = halfSnap.agents.slice(0, halfSnap.count).find((p) => p.id === movedId)!;
    const expectedMid = cellToWorld((prevX + currX) / 2 + 0.5, (prevY + currY) / 2 + 0.5, sim.grid);
    expect(halfAgent.wx).toBeCloseTo(expectedMid.x);
    expect(halfAgent.wz).toBeCloseTo(expectedMid.z);
    const ambientAtHalf = halfSnap.ambientTime;
    expect(ambientAtHalf).toBeGreaterThan(0);

    // Another 50 ms reaches the full current-tick cell and advances ambientTime.
    const fullSnap = mirror.update(sim, PALETTE, { dtMs: 50, speed: 1, running: true, viewFleet: null });
    const fullAgent = fullSnap.agents.slice(0, fullSnap.count).find((p) => p.id === movedId)!;
    const expectedCurr = cellToWorld(currX + 0.5, currY + 0.5, sim.grid);
    expect(fullAgent.wx).toBeCloseTo(expectedCurr.x);
    expect(fullAgent.wz).toBeCloseTo(expectedCurr.z);
    expect(fullSnap.ambientTime).toBeCloseTo(ambientAtHalf + 0.05);

    // Verify shortest-arc heading wrap-around (e.g. from +170 deg to -170 deg passes through +/-180 deg, not 0).
    expect(lerpAngle((170 * Math.PI) / 180, (-170 * Math.PI) / 180, 0.5)).toBeCloseTo(Math.PI);
  });

  it('snaps directly to current-tick positions at 64x and Max without sub-tick lerping', () => {
    for (const fastSpeed of [64, 'max'] as const) {
      const sim = createSim(LEVELS[0], withDefaults(LEVELS[0]), levelSeed(0));
      const mirror = new AgentMirror3D();
      mirror.update(sim, PALETTE, { dtMs: 16, speed: fastSpeed, running: true, viewFleet: null });

      let movedId: number | null = null;
      for (let t = 0; t < 40 && movedId === null; t++) {
        const before = new Map(sim.agents.map((a) => [a.id, { x: a.x, y: a.y }]));
        step(sim);
        for (const a of sim.agents) {
          const b = before.get(a.id);
          if (b && (b.x !== a.x || b.y !== a.y)) {
            movedId = a.id;
            break;
          }
        }
      }
      expect(movedId).not.toBeNull();

      // Even with a tiny 1 ms dt, 64x/Max snaps immediately to currX/currY.
      const snap = mirror.update(sim, PALETTE, { dtMs: 1, speed: fastSpeed, running: true, viewFleet: null });
      const p = snap.agents.slice(0, snap.count).find((x) => x.id === movedId)!;
      const a = sim.byId.get(movedId!)!;
      const expected = cellToWorld(a.x + 0.5, a.y + 0.5, sim.grid);
      expect(p.wx).toBeCloseTo(expected.x);
      expect(p.wz).toBeCloseTo(expected.z);
    }
  });

  it('freezes interpolation and ambient animations when paused', () => {
    const sim = createSim(LEVELS[0], withDefaults(LEVELS[0]), levelSeed(0));
    const mirror = new AgentMirror3D();
    mirror.update(sim, PALETTE, { dtMs: 16, speed: 1, running: true, viewFleet: null });

    let movedId: number | null = null;
    for (let t = 0; t < 40 && movedId === null; t++) {
      const before = new Map(sim.agents.map((a) => [a.id, { x: a.x, y: a.y }]));
      step(sim);
      for (const a of sim.agents) {
        const b = before.get(a.id);
        if (b && (b.x !== a.x || b.y !== a.y)) {
          movedId = a.id;
          break;
        }
      }
      if (movedId === null) {
        mirror.update(sim, PALETTE, { dtMs: 100, speed: 1, running: true, viewFleet: null });
      }
    }
    expect(movedId).not.toBeNull();

    // Advance partway through the tick while running, then pause.
    const beforePause = mirror.update(sim, PALETTE, { dtMs: 30, speed: 1, running: true, viewFleet: null });
    const pBefore = beforePause.agents.slice(0, beforePause.count).find((x) => x.id === movedId)!;
    const savedWx = pBefore.wx;
    const savedWz = pBefore.wz;
    const savedAmbient = beforePause.ambientTime;

    // Several frames pass while paused: pose and ambientTime stay completely frozen.
    const paused1 = mirror.update(sim, PALETTE, { dtMs: 500, speed: 1, running: false, viewFleet: null });
    const pPaused = paused1.agents.slice(0, paused1.count).find((x) => x.id === movedId)!;
    expect(pPaused.wx).toBe(savedWx);
    expect(pPaused.wz).toBe(savedWz);
    expect(paused1.ambientTime).toBe(savedAmbient);
  });

  it('spawns new agents in place, prunes despawned IDs, and clears cleanly on mission reset', () => {
    const levelIdx = LEVELS.findIndex((l) => l.id === 'boom-and-bust');
    const sim = createSim(LEVELS[levelIdx], withDefaults(LEVELS[levelIdx]), levelSeed(levelIdx));
    const mirror = new AgentMirror3D();

    mirror.update(sim, PALETTE, { dtMs: 16, speed: 1, running: true, viewFleet: null });
    const initialIds = new Set(sim.agents.map((a) => a.id));

    // Step until at least one birth AND at least one death have occurred.
    let sawBirth = false;
    let sawDeath = false;
    let birthId: number | null = null;

    for (let t = 0; t < 2500 && (!sawBirth || !sawDeath); t++) {
      const prevIds = new Set(sim.agents.map((a) => a.id));
      step(sim);

      for (const a of sim.agents) {
        if (!prevIds.has(a.id) && !sawBirth) {
          sawBirth = true;
          birthId = a.id;
          // On the very first frame after birth (dt=10ms -> alpha=0.1 at 1x), newborn must be in place (prev === curr).
          const snap = mirror.update(sim, PALETTE, { dtMs: 10, speed: 1, running: true, viewFleet: null });
          const p = snap.agents.slice(0, snap.count).find((x) => x.id === birthId)!;
          const expected = cellToWorld(a.x + 0.5, a.y + 0.5, sim.grid);
          expect(p.wx).toBeCloseTo(expected.x);
          expect(p.wz).toBeCloseTo(expected.z);
          expect(snap.mirrorSize).toBe(sim.agents.length);
        }
      }

      for (const id of prevIds) {
        if (!sim.byId.has(id) && !sawDeath) {
          sawDeath = true;
          const snap = mirror.update(sim, PALETTE, { dtMs: 16, speed: 1, running: true, viewFleet: null });
          expect(snap.mirrorSize).toBe(sim.agents.length);
          expect(snap.agents.slice(0, snap.count).some((x) => x.id === id)).toBe(false);
        }
      }

      if (t % 25 === 0) {
        mirror.update(sim, PALETTE, { dtMs: 16, speed: 1, running: true, viewFleet: null });
      }
    }

    expect(sawBirth).toBe(true);
    expect(sawDeath).toBe(true);
    expect(initialIds.size).toBeGreaterThan(0);

    // Mission reset (new Sim instance) clears the mirror cleanly and resets ambientTime.
    const freshSim = createSim(LEVELS[0], withDefaults(LEVELS[0]), levelSeed(0));
    const resetSnap = mirror.update(freshSim, PALETTE, { dtMs: 0, speed: 1, running: false, viewFleet: null });
    expect(resetSnap.mirrorSize).toBe(freshSim.agents.length);
    expect(resetSnap.ambientTime).toBe(0);
  });

  it('hides Rival Fleet and opposing Fleet Agents outside active View Fleet Visibility', () => {
    const levelIdx = LEVELS.findIndex((l) => l.id === 'contested-ground');
    const sim = createSim(LEVELS[levelIdx], withDefaults(LEVELS[levelIdx]), levelSeed(levelIdx));
    const mirror = new AgentMirror3D();

    // At tick 0, player fleet 0 has not seen the rival fleet's base or agents.
    const playerView = mirror.update(sim, PALETTE, { dtMs: 16, speed: 1, running: true, viewFleet: 0 });
    const rivalFleetIdx = sim.fleets.findIndex((f) => f.opponent);
    expect(rivalFleetIdx).toBeGreaterThan(0);

    const visibleInPlayerView = playerView.agents.slice(0, playerView.count);
    const rivalAgentsInSim = sim.agents.filter((a) => a.fleet === rivalFleetIdx);
    expect(rivalAgentsInSim.length).toBeGreaterThan(0);

    // Every emitted rival agent in playerView must be standing on a cell seen by fleet 0.
    const fleet0Seen = sim.fleets[0].seen;
    for (const p of visibleInPlayerView) {
      if (p.opponent) {
        const a = sim.byId.get(p.id)!;
        expect(fleet0Seen[sim.grid.idx(a.x, a.y)]).toBeTruthy();
        expect(p.color).toBe(PALETTE.danger);
      }
    }
    // At least some rival agents are hidden outside fleet 0 Visibility at tick 0.
    const unseenRivals = rivalAgentsInSim.filter((a) => !fleet0Seen[sim.grid.idx(a.x, a.y)]);
    expect(unseenRivals.length).toBeGreaterThan(0);
    for (const hidden of unseenRivals) {
      expect(visibleInPlayerView.some((p) => p.id === hidden.id)).toBe(false);
    }

    // Switching View Fleet to the rival fleet reveals rival agents inside rival's Visibility.
    const rivalView = mirror.update(sim, PALETTE, { dtMs: 16, speed: 1, running: true, viewFleet: rivalFleetIdx });
    const visibleInRivalView = rivalView.agents.slice(0, rivalView.count);
    expect(visibleInRivalView.filter((p) => p.opponent).length).toBe(rivalAgentsInSim.length);
  });

  it('projects evolving Hauler gene scaling/colors, Fleet B+ rings, planted Beacons, and payloads', () => {
    // Evolving colony: haulers have distinct gene-based radiusScale and type colors.
    const evoIdx = LEVELS.findIndex((l) => l.id === 'evolution');
    const evoSim = createSim(LEVELS[evoIdx], withDefaults(LEVELS[evoIdx]), levelSeed(evoIdx));
    const mirror = new AgentMirror3D();
    const evoSnap = mirror.update(evoSim, PALETTE, { dtMs: 16, speed: 1, running: true, viewFleet: null });
    const haulers = evoSnap.agents.slice(0, evoSnap.count).filter((p) => p.role === 'hauler');
    expect(haulers.length).toBeGreaterThan(0);
    for (const p of haulers) {
      const a = evoSim.byId.get(p.id)!;
      if (a.gene !== null) {
        expect(p.radiusScale).toBeCloseTo(0.26 + 0.05 * a.gene);
        expect(p.color).toBe(PALETTE.types[a.gene]);
      }
    }

    // Two-fleets: Fleet B non-opponent agents get fleetRing = true, Fleet A gets fleetRing = false.
    const twoIdx = LEVELS.findIndex((l) => l.id === 'two-fleets');
    const twoSim = createSim(LEVELS[twoIdx], withDefaults(LEVELS[twoIdx]), levelSeed(twoIdx));
    const twoSnap = mirror.update(twoSim, PALETTE, { dtMs: 16, speed: 1, running: true, viewFleet: null });
    const visibleTwo = twoSnap.agents.slice(0, twoSnap.count);
    expect(visibleTwo.some((p) => p.fleet === 0 && !p.fleetRing)).toBe(true);
    expect(visibleTwo.some((p) => p.fleet === 1 && p.fleetRing)).toBe(true);

    // Echo Canyon: stepping lets a Beacon plant so plantedBeacon becomes true.
    const echoIdx = LEVELS.findIndex((l) => l.id === 'echo-canyon');
    const echoSim = createSim(LEVELS[echoIdx], withDefaults(LEVELS[echoIdx]), levelSeed(echoIdx));
    for (let t = 0; t < 300 && !echoSim.agents.some((a) => a.role === 'beacon' && a.state === 'planted'); t++) {
      step(echoSim);
    }
    const echoSnap = mirror.update(echoSim, PALETTE, { dtMs: 16, speed: 1, running: true, viewFleet: null });
    expect(echoSnap.agents.slice(0, echoSnap.count).some((p) => p.plantedBeacon)).toBe(true);
  });
});

describe('FrameThrottle3D speed-tier redraw throttling', () => {
  it('throttles redraws to MAX_DRAW_MS at 64x and Max unless interaction occurs, and never throttles at 1x-16x', () => {
    const sim = createSim(LEVELS[0], withDefaults(LEVELS[0]), levelSeed(0));
    const throttle = new FrameThrottle3D();

    expect(MAX_DRAW_MS).toBe(100);

    // Initial draw always runs.
    expect(throttle.shouldDraw(1000, 64, true, sim, null, null, false)).toBe(true);
    throttle.markDrawn(1000, sim, null, null);

    // Within MAX_DRAW_MS at 64x or Max with no interaction -> throttled.
    expect(throttle.shouldDraw(1050, 64, true, sim, null, null, false)).toBe(false);
    expect(throttle.shouldDraw(1099, 'max', true, sim, null, null, false)).toBe(false);

    // Camera dirty, selection change, or View Fleet change bypasses throttle immediately.
    expect(throttle.shouldDraw(1050, 'max', true, sim, null, null, true)).toBe(true);
    expect(throttle.shouldDraw(1050, 'max', true, sim, null, 7, false)).toBe(true);
    expect(throttle.shouldDraw(1050, 'max', true, sim, 0, null, false)).toBe(true);

    // Once MAX_DRAW_MS elapses -> draw allowed again.
    expect(throttle.shouldDraw(1100, 64, true, sim, null, null, false)).toBe(true);

    // Interactive speeds (1x-16x) and paused camera interaction are never throttled.
    expect(throttle.shouldDraw(1016, 16, true, sim, null, null, false)).toBe(true);
    expect(throttle.shouldDraw(1016, 64, false, sim, null, null, false)).toBe(true);
  });
});
