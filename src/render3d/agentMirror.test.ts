import { describe, expect, it } from 'vitest';
import { LEVELS, TPS, createSim, levelSeed, step, withDefaults } from '../sim';
import type { Sim } from '../sim';
import type { Speed } from '../game/frame';
import { cellToWorld } from './sceneController';
import { AgentMirror3D, FrameThrottle3D, MAX_DRAW_MS, lerpAngle } from './agentMirror';
import type { AgentPalette } from './agentMirror';

const PALETTE: AgentPalette = {
  scout: '#4cc9f0',
  hauler: '#f4a261',
  beacon: '#a8dadc',
  digger: '#e9c46a',
  guard: '#8ac926',
  forger: '#2fd6b8',
  ore: '#ffbe0b',
  rubble: '#5e4c3c',
  trail: '#2fd6b8',
  danger: '#e63946',
  lead: '#90be6d',
  fleetB: '#b5179e',
  types: ['#4895ef', '#4cc9f0', '#f4a261', '#f77f00'],
};

function stepUntilAgentMoves(
  sim: Sim,
  mirror: AgentMirror3D,
  speed: Speed,
): { id: number; prevX: number; prevY: number; currX: number; currY: number } {
  mirror.update(sim, PALETTE, { dtMs: 16, speed, running: true, viewFleet: null });
  for (let t = 0; t < 40; t++) {
    const before = new Map(sim.agents.map((a) => [a.id, { x: a.x, y: a.y }]));
    step(sim);
    for (const a of sim.agents) {
      const b = before.get(a.id);
      if (b && (b.x !== a.x || b.y !== a.y)) {
        return { id: a.id, prevX: b.x, prevY: b.y, currX: a.x, currY: a.y };
      }
    }
    mirror.update(sim, PALETTE, { dtMs: 100, speed, running: true, viewFleet: null });
  }
  throw new Error('Expected at least one agent to move within 40 ticks');
}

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
    // 1x: 100 ms per tick -> 50 ms interpolates halfway.
    const sim1 = createSim(LEVELS[0], withDefaults(LEVELS[0]), levelSeed(0));
    const mirror1 = new AgentMirror3D();
    const moved1 = stepUntilAgentMoves(sim1, mirror1, 1);

    const halfSnap = mirror1.update(sim1, PALETTE, { dtMs: 50, speed: 1, running: true, viewFleet: null });
    const halfAgent = halfSnap.agents.slice(0, halfSnap.count).find((p) => p.id === moved1.id)!;
    const expectedMid = cellToWorld((moved1.prevX + moved1.currX) / 2 + 0.5, (moved1.prevY + moved1.currY) / 2 + 0.5, sim1.grid);
    expect(halfAgent.wx).toBeCloseTo(expectedMid.x);
    expect(halfAgent.wz).toBeCloseTo(expectedMid.z);
    const ambientAtHalf = halfSnap.ambientTime;
    expect(ambientAtHalf).toBeGreaterThan(0);

    const fullSnap = mirror1.update(sim1, PALETTE, { dtMs: 50, speed: 1, running: true, viewFleet: null });
    const fullAgent = fullSnap.agents.slice(0, fullSnap.count).find((p) => p.id === moved1.id)!;
    const expectedCurr = cellToWorld(moved1.currX + 0.5, moved1.currY + 0.5, sim1.grid);
    expect(fullAgent.wx).toBeCloseTo(expectedCurr.x);
    expect(fullAgent.wz).toBeCloseTo(expectedCurr.z);
    expect(fullSnap.ambientTime).toBeCloseTo(ambientAtHalf + 0.05);

    // 16x: 6.25 ms per tick -> 3.125 ms interpolates halfway.
    const sim16 = createSim(LEVELS[0], withDefaults(LEVELS[0]), levelSeed(0));
    const mirror16 = new AgentMirror3D();
    const moved16 = stepUntilAgentMoves(sim16, mirror16, 16);
    const half16 = mirror16.update(sim16, PALETTE, { dtMs: 3.125, speed: 16, running: true, viewFleet: null });
    const p16 = half16.agents.slice(0, half16.count).find((p) => p.id === moved16.id)!;
    const expectedMid16 = cellToWorld((moved16.prevX + moved16.currX) / 2 + 0.5, (moved16.prevY + moved16.currY) / 2 + 0.5, sim16.grid);
    expect(p16.wx).toBeCloseTo(expectedMid16.x);
    expect(p16.wz).toBeCloseTo(expectedMid16.z);

    // Verify shortest-arc heading wrap-around (+170 deg -> -170 deg passes through +/-180 deg, not 0).
    expect(lerpAngle((170 * Math.PI) / 180, (-170 * Math.PI) / 180, 0.5)).toBeCloseTo(Math.PI);
  });

  it('snaps directly to current-tick positions at 64x and Max and never rewinds when slowing down', () => {
    for (const fastSpeed of [64, 'max'] as const) {
      const sim = createSim(LEVELS[0], withDefaults(LEVELS[0]), levelSeed(0));
      const mirror = new AgentMirror3D();
      mirror.update(sim, PALETTE, { dtMs: 16, speed: fastSpeed, running: true, viewFleet: null });

      // Step many ticks as happens between throttled 64x/Max draws.
      for (let t = 0; t < 20; t++) step(sim);

      // Even with a tiny 1 ms dt, 64x/Max snaps immediately to currX/currY.
      const fastSnap = mirror.update(sim, PALETTE, { dtMs: 1, speed: fastSpeed, running: true, viewFleet: null });
      for (let i = 0; i < fastSnap.count; i++) {
        const p = fastSnap.agents[i];
        const a = sim.byId.get(p.id)!;
        const expected = cellToWorld(a.x + 0.5, a.y + 0.5, sim.grid);
        expect(p.wx).toBeCloseTo(expected.x);
        expect(p.wz).toBeCloseTo(expected.z);
      }

      // Switching down to 1x before the next tick must NOT rewind agents to a stale multi-tick-ago position.
      const slowedSnap = mirror.update(sim, PALETTE, { dtMs: 16, speed: 1, running: true, viewFleet: null });
      for (let i = 0; i < slowedSnap.count; i++) {
        const p = slowedSnap.agents[i];
        const a = sim.byId.get(p.id)!;
        const expected = cellToWorld(a.x + 0.5, a.y + 0.5, sim.grid);
        expect(p.wx).toBeCloseTo(expected.x);
        expect(p.wz).toBeCloseTo(expected.z);
      }
    }
  });

  it('freezes interpolation and ambient animations when paused', () => {
    const sim = createSim(LEVELS[0], withDefaults(LEVELS[0]), levelSeed(0));
    const mirror = new AgentMirror3D();
    const moved = stepUntilAgentMoves(sim, mirror, 1);

    // Advance partway through the tick while running, then pause.
    const beforePause = mirror.update(sim, PALETTE, { dtMs: 30, speed: 1, running: true, viewFleet: null });
    const pBefore = beforePause.agents.slice(0, beforePause.count).find((x) => x.id === moved.id)!;
    const savedWx = pBefore.wx;
    const savedWz = pBefore.wz;
    const savedAmbient = beforePause.ambientTime;

    // Several frames pass while paused: pose and ambientTime stay completely frozen.
    const paused1 = mirror.update(sim, PALETTE, { dtMs: 500, speed: 1, running: false, viewFleet: null });
    const pPaused = paused1.agents.slice(0, paused1.count).find((x) => x.id === moved.id)!;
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

    for (let t = 0; t < 2500 && (!sawBirth || !sawDeath); t++) {
      const prevIds = new Set(sim.agents.map((a) => a.id));
      step(sim);

      for (const a of sim.agents) {
        if (!prevIds.has(a.id) && !sawBirth) {
          sawBirth = true;
          // On the very first frame after birth (dt=10ms -> alpha=0.1 at 1x), newborn must be in place (prev === curr).
          const snap = mirror.update(sim, PALETTE, { dtMs: 10, speed: 1, running: true, viewFleet: null });
          const p = snap.agents.slice(0, snap.count).find((x) => x.id === a.id)!;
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

  it('projects Hauler gene/lead colors, Fleet B+ & blocked rings, planted Beacons, and Ore/Rubble payloads', () => {
    const mirror = new AgentMirror3D();

    // 1. Evolving colony: haulers have distinct gene-based radiusScale and type colors.
    const evoIdx = LEVELS.findIndex((l) => l.id === 'evolution');
    const evoSim = createSim(LEVELS[evoIdx], withDefaults(LEVELS[evoIdx]), levelSeed(evoIdx));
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

    // 2. First Light (with trails enabled): step until haulers carry Ore and follow a lead.
    const firstSim = createSim(LEVELS[0], { ...withDefaults(LEVELS[0]), comm: 'trails' }, levelSeed(0));
    let sawOre = false;
    let sawLead = false;
    for (let t = 0; t < 600 && (!sawOre || !sawLead); t++) {
      step(firstSim);
      if (
        (!sawOre && firstSim.agents.some((a) => a.carry > 0)) ||
        (!sawLead && firstSim.agents.some((a) => a.role === 'hauler' && a.lead && !a.carry))
      ) {
        const snap = mirror.update(firstSim, PALETTE, { dtMs: 16, speed: 1, running: true, viewFleet: null });
        const list = snap.agents.slice(0, snap.count);
        if (!sawOre && list.some((p) => p.carryingOre)) sawOre = true;
        if (!sawLead && list.some((p) => p.role === 'hauler' && !p.carryingOre && p.color === PALETTE.lead)) {
          sawLead = true;
        }
      }
    }
    expect(sawOre).toBe(true);
    expect(sawLead).toBe(true);

    // 2b. The Gap (Stubborn policy): step until an agent jams (blocked >= 8) and gets a blockedRing.
    const gapIdx = LEVELS.findIndex((l) => l.id === 'the-gap');
    const gapSim = createSim(LEVELS[gapIdx], { ...withDefaults(LEVELS[gapIdx]), policy: 0 }, levelSeed(gapIdx));
    let sawBlocked = false;
    for (let t = 0; t < 800 && !sawBlocked; t++) {
      step(gapSim);
      if (gapSim.agents.some((a) => a.blocked >= 8)) {
        const snap = mirror.update(gapSim, PALETTE, { dtMs: 16, speed: 1, running: true, viewFleet: null });
        if (snap.agents.slice(0, snap.count).some((p) => p.blockedRing)) sawBlocked = true;
      }
    }
    expect(sawBlocked).toBe(true);

    // 3. Shifting Ground: step until a Digger carries Rubble.
    const digIdx = LEVELS.findIndex((l) => l.id === 'shifting-ground');
    const digSim = createSim(LEVELS[digIdx], withDefaults(LEVELS[digIdx]), levelSeed(digIdx));
    for (let t = 0; t < 400 && !digSim.agents.some((a) => a.load > 0); t++) {
      step(digSim);
    }
    const digSnap = mirror.update(digSim, PALETTE, { dtMs: 16, speed: 1, running: true, viewFleet: null });
    expect(digSnap.agents.slice(0, digSnap.count).some((p) => p.carryingRubble)).toBe(true);

    // 4. Two-fleets: Fleet B non-opponent agents get fleetRing = true, Fleet A gets fleetRing = false.
    const twoIdx = LEVELS.findIndex((l) => l.id === 'two-fleets');
    const twoSim = createSim(LEVELS[twoIdx], withDefaults(LEVELS[twoIdx]), levelSeed(twoIdx));
    const twoSnap = mirror.update(twoSim, PALETTE, { dtMs: 16, speed: 1, running: true, viewFleet: null });
    const visibleTwo = twoSnap.agents.slice(0, twoSnap.count);
    expect(visibleTwo.some((p) => p.fleet === 0 && !p.fleetRing)).toBe(true);
    expect(visibleTwo.some((p) => p.fleet === 1 && p.fleetRing)).toBe(true);

    // 5. Echo Canyon: stepping lets a Beacon plant so plantedBeacon becomes true.
    const echoIdx = LEVELS.findIndex((l) => l.id === 'echo-canyon');
    const echoSim = createSim(LEVELS[echoIdx], withDefaults(LEVELS[echoIdx]), levelSeed(echoIdx));
    for (let t = 0; t < 300 && !echoSim.agents.some((a) => a.role === 'beacon' && a.state === 'planted'); t++) {
      step(echoSim);
    }
    const echoSnap = mirror.update(echoSim, PALETTE, { dtMs: 16, speed: 1, running: true, viewFleet: null });
    expect(echoSnap.agents.slice(0, echoSnap.count).some((p) => p.plantedBeacon)).toBe(true);
  });

  it('projects scalar animation state without exposing mutable Sim records', () => {
    const sim = createSim(LEVELS[0], withDefaults(LEVELS[0]), levelSeed(0));
    const agent = sim.agents.find((a) => a.role === 'hauler')!;
    agent.state = 'mining';
    agent.blocked = 5;
    agent.hurt = 2;
    agent.worker = true;
    const mirror = new AgentMirror3D();

    const snap = mirror.update(sim, PALETTE, {
      dtMs: 16,
      speed: 1,
      running: true,
      viewFleet: null,
    });
    const projected = snap.agents.slice(0, snap.count).find((p) => p.id === agent.id)!;

    expect(projected.state).toBe('mining');
    expect(projected.blocked).toBe(5);
    expect(projected.hurt).toBe(2);
    expect(projected.worker).toBe(true);
    expect(projected).not.toBe(agent);
  });

  it('projects Lure forgers with victim trail rigColor and misled player haulers', () => {
    const idx = LEVELS.findIndex((l) => l.id === 'lure');
    expect(idx).toBeGreaterThanOrEqual(0);
    const sim = createSim(LEVELS[idx], withDefaults(LEVELS[idx]), levelSeed(idx));
    const forger = sim.agents.find((a) => a.role === 'forger');
    expect(forger).toBeDefined();
    // Reveal the forger's cell so it is visible in the player's view.
    sim.shown[sim.grid.idx(forger!.x, forger!.y)] = 1;
    forger!.forge = { victim: 0, left: 4, fork: 0 };

    const hauler = sim.agents.find((a) => a.fleet === 0 && a.role === 'hauler')!;
    hauler.fooled = true;
    hauler.state = 'seek';

    const mirror = new AgentMirror3D();
    const snap = mirror.update(sim, PALETTE, { dtMs: 16, speed: 1, running: true, viewFleet: null });
    const projected = snap.agents.slice(0, snap.count);

    const pForger = projected.find((p) => p.id === forger!.id);
    expect(pForger).toBeDefined();
    expect(pForger!.color).toBe(PALETTE.danger);
    expect(pForger!.rigColor).toBe(PALETTE.trail);
    expect(pForger!.forgePhase).toBe('prowl');

    const pHauler = projected.find((p) => p.id === hauler.id);
    expect(pHauler).toBeDefined();
    expect(pHauler!.misled).toBe(true);
  });

  it('follows a forger from prowl to stalk to laying through a real Lure run', () => {
    const idx = LEVELS.findIndex((l) => l.id === 'lure');
    const sim = createSim(LEVELS[idx], withDefaults(LEVELS[idx]), levelSeed(idx));
    const mirror = new AgentMirror3D();
    const last = new Map<number, string>();
    const changes = new Set<string>();
    for (let t = 0; t < 900; t++) {
      step(sim);
      const snap = mirror.update(sim, PALETTE, { dtMs: 1000 / TPS, speed: 1, running: true, viewFleet: null });
      const drawn = new Set<number>();
      for (const p of snap.agents.slice(0, snap.count)) {
        if (p.role !== 'forger') {
          expect(p.forgePhase).toBeNull();
          continue;
        }
        drawn.add(p.id);
        const a = sim.agents.find((x) => x.id === p.id)!;
        expect(p.forgePhase).toBe(a.state === 'recruit' ? 'lay' : a.state === 'seek' ? 'stalk' : 'prowl');
        expect(p.trailLeft > 0).toBe(p.forgePhase === 'lay' && a.forge!.left > 0);
        expect(p.trailLeft).toBeLessThanOrEqual(1);
        if (p.forgePhase !== 'stalk') expect(p.aim).toBe(0);
        if (p.fork.shown) expect(sim.shown[a.forge!.fork]).toBe(1);
        const before = last.get(p.id);
        if (before && before !== p.forgePhase) {
          changes.add(`${before}>${p.forgePhase}`);
          expect(p.phaseAge).toBeLessThan(1.01 / TPS);
        }
        last.set(p.id, p.forgePhase!);
      }
      for (const id of last.keys()) if (!drawn.has(id)) last.delete(id);
    }
    expect([...changes]).toEqual(expect.arrayContaining(['prowl>stalk', 'stalk>lay', 'lay>prowl']));
  });

  it('projects Hidden in Plain Sight hauler coats, hidden state, and blown cover', () => {
    const idx = LEVELS.findIndex((l) => l.id === 'hidden-in-plain-sight');
    expect(idx).toBeGreaterThanOrEqual(0);
    const sim = createSim(LEVELS[idx], withDefaults(LEVELS[idx]), levelSeed(idx));
    expect(sim.shade).not.toBeNull();

    const hauler = sim.agents.find((a) => a.fleet === 0 && a.role === 'hauler')!;
    expect(hauler.coat).not.toBeNull();
    const cellIdx = sim.grid.idx(hauler.x, hauler.y);
    // Match the ground shade -> hidden (when no guard is hunting its coat in sight).
    sim.shade![cellIdx] = hauler.coat!;
    const mirror = new AgentMirror3D();
    const snapHidden = mirror.update(sim, PALETTE, { dtMs: 16, speed: 1, running: true, viewFleet: null });
    const pHidden = snapHidden.agents.slice(0, snapHidden.count).find((p) => p.id === hauler.id)!;
    expect(pHidden.coat).toBe(hauler.coat);
    expect(pHidden.hidden).toBe(true);
    expect(pHidden.coverBlown).toBe(false);

    // Put a rival guard hunting this hauler's coat within sight -> coverBlown overrides hidden.
    const guard = sim.agents.find((a) => a.role === 'guard' && sim.fleets[a.fleet].opponent)!;
    guard.x = hauler.x;
    guard.y = hauler.y;
    guard.image = { coat: hauler.coat!, until: sim.tick + 100 };
    const snapBlown = mirror.update(sim, PALETTE, { dtMs: 16, speed: 1, running: true, viewFleet: null });
    const pBlown = snapBlown.agents.slice(0, snapBlown.count).find((p) => p.id === hauler.id)!;
    expect(pBlown.coverBlown).toBe(true);
    expect(pBlown.hidden).toBe(false);
  });
  it('draws Rival guards\' sight lines and search images from the poses on screen, and none for unseen guards', () => {
    const idx = LEVELS.findIndex((l) => l.id === 'hidden-in-plain-sight');
    const sim = createSim(LEVELS[idx], withDefaults(LEVELS[idx]), levelSeed(idx));
    const guard = sim.agents.find((a) => a.role === 'guard' && sim.fleets[a.fleet].opponent)!;
    const hauler = sim.agents.find((a) => a.fleet === 0 && a.role === 'hauler')!;
    const frame = { dtMs: 0, speed: 1, running: true, viewFleet: null } as const;
    const mirror = new AgentMirror3D();
    mirror.update(sim, PALETTE, frame);

    // Both walk a cell east, and are drawn half way there.
    for (const a of [guard, hauler]) a.x += 1;
    sim.tick += 1;
    sim.shown[sim.grid.idx(guard.x, guard.y)] = 1;
    guard.mind.intruders.set(hauler.id, { x: hauler.x, y: hauler.y, t: sim.tick, hop: 0, carrying: false });
    guard.image = { coat: 1, until: sim.tick + sim.level.camo!.image * TPS * 0.5 };
    const snap = mirror.update(sim, PALETTE, { ...frame, dtMs: 1000 / TPS / 2 });
    const drawn = (id: number) => snap.agents.slice(0, snap.count).find((p) => p.id === id)!;
    const [g, h] = [drawn(guard.id), drawn(hauler.id)];
    expect(g.wx).toBeCloseTo(guard.x - sim.grid.w / 2, 5);
    expect(snap.sightLineCount).toBe(1);
    [g.wx, g.wz, h.wx, h.wz].forEach((v, k) => expect(snap.sightLines[k]).toBeCloseTo(v, 4));
    expect(g.huntedCoat).toBe(1);
    expect(g.huntLeft).toBeCloseTo(0.5, 5);

    // News of a hauler from another guard is not something this one sees.
    guard.mind.intruders.get(hauler.id)!.hop = 1;
    expect(mirror.update(sim, PALETTE, frame).sightLineCount).toBe(0);

    guard.mind.intruders.get(hauler.id)!.hop = 0;
    sim.shown[sim.grid.idx(guard.x, guard.y)] = 0;
    const unseen = mirror.update(sim, PALETTE, frame);
    expect(unseen.sightLineCount).toBe(0);
    expect(unseen.agents.slice(0, unseen.count).some((p) => p.id === guard.id)).toBe(false);
  });
});

describe('FrameThrottle3D speed-tier redraw throttling', () => {
  it('draws at once on going from 1x-16x to 64x or Max, so nothing from the slower speed lingers on screen', () => {
    const sim = createSim(LEVELS[0], withDefaults(LEVELS[0]), levelSeed(0));
    const view = { sim, viewFleet: null, selectedId: null };
    for (const speed of [64, 'max'] as const) {
      const throttle = new FrameThrottle3D();
      throttle.markDrawn({ nowMs: 1000, speed: 16, ...view });
      expect(throttle.shouldDraw({ nowMs: 1016, speed, running: true, cameraDirty: false, ...view })).toBe(true);
      throttle.markDrawn({ nowMs: 1016, speed, ...view });
      expect(throttle.shouldDraw({ nowMs: 1032, speed, running: true, cameraDirty: false, ...view })).toBe(false);
    }
  });

  it('throttles redraws to MAX_DRAW_MS at 64x and Max unless interaction occurs, and never throttles at 1x-16x', () => {
    const sim = createSim(LEVELS[0], withDefaults(LEVELS[0]), levelSeed(0));
    const throttle = new FrameThrottle3D();

    expect(MAX_DRAW_MS).toBe(100);

    // Initial draw always runs.
    expect(
      throttle.shouldDraw({ nowMs: 1000, speed: 64, running: true, sim, viewFleet: null, selectedId: null, cameraDirty: false }),
    ).toBe(true);
    throttle.markDrawn({ nowMs: 1000, speed: 64, sim, viewFleet: null, selectedId: null });

    // Within MAX_DRAW_MS at 64x or Max with no interaction -> throttled.
    expect(
      throttle.shouldDraw({ nowMs: 1050, speed: 64, running: true, sim, viewFleet: null, selectedId: null, cameraDirty: false }),
    ).toBe(false);
    expect(
      throttle.shouldDraw({ nowMs: 1099, speed: 'max', running: true, sim, viewFleet: null, selectedId: null, cameraDirty: false }),
    ).toBe(false);

    // Camera dirty, selection change, or View Fleet change bypasses throttle immediately.
    expect(
      throttle.shouldDraw({ nowMs: 1050, speed: 'max', running: true, sim, viewFleet: null, selectedId: null, cameraDirty: true }),
    ).toBe(true);
    expect(
      throttle.shouldDraw({ nowMs: 1050, speed: 'max', running: true, sim, viewFleet: null, selectedId: 7, cameraDirty: false }),
    ).toBe(true);
    expect(
      throttle.shouldDraw({ nowMs: 1050, speed: 'max', running: true, sim, viewFleet: 0, selectedId: null, cameraDirty: false }),
    ).toBe(true);

    // Once MAX_DRAW_MS elapses -> draw allowed again.
    expect(
      throttle.shouldDraw({ nowMs: 1100, speed: 64, running: true, sim, viewFleet: null, selectedId: null, cameraDirty: false }),
    ).toBe(true);

    // Interactive speeds (1x-16x) and paused camera interaction are never throttled.
    expect(
      throttle.shouldDraw({ nowMs: 1016, speed: 16, running: true, sim, viewFleet: null, selectedId: null, cameraDirty: false }),
    ).toBe(true);
    expect(
      throttle.shouldDraw({ nowMs: 1016, speed: 64, running: false, sim, viewFleet: null, selectedId: null, cameraDirty: false }),
    ).toBe(true);
  });
});
