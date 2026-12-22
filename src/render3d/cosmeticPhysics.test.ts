import { describe, expect, it } from 'vitest';
import { LEVELS, createSim, levelSeed, misled, step, withDefaults } from '../sim';
import type { Sim } from '../sim';
import type { Speed } from '../game/frame';
import { AgentMirror3D } from './agentMirror';
import type { AgentFrameSnapshot, AgentPalette, ProjectedAgent } from './agentMirror';
import {
  CosmeticPhysics3D, DEAD_END_WISPS, DUST_MOTE, FORK_WISPS, ORE_SPARK, ParticleRing, ROCK_CHUNK, SCENT_WISP, WIND_STREAK,
  stepParticles, stepSpring,
} from './cosmeticPhysics';
import type { CosmeticPhysicsFrame } from './cosmeticPhysics';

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

function simOf(id: string): Sim {
  const idx = LEVELS.findIndex((l) => l.id === id);
  if (idx < 0) throw new Error(`Unknown level: ${id}`);
  return createSim(LEVELS[idx], withDefaults(LEVELS[idx]), levelSeed(idx));
}

function projected(patch: Partial<ProjectedAgent> = {}): AgentFrameSnapshot {
  return {
    agents: [{
      id: 1, role: 'scout', fleet: 0, opponent: false, wx: 0, wz: 0, yaw: 0, radiusScale: 0.34, color: '#fff',
      rigColor: null, carryingOre: false, carryingRubble: false, plantedBeacon: false, forgePhase: null, phaseAge: Infinity, aim: 0, trailLeft: 0, fork: { wx: 0, wz: 0, shown: false }, misled: false, deadEndAge: Infinity, doubting: false,
      coat: null, hidden: false, coverBlown: false, huntedCoat: null, huntLeft: 0, fleetRing: false, blockedRing: false,
      state: 'explore', blocked: 0, hurt: 0, worker: false, ...patch,
    }],
    count: 1,
    sightLines: new Float32Array(0),
    sightLineCount: 0,
    ambientTime: 0,
    mirrorSize: 1,
  };
}

const NOBODY: AgentFrameSnapshot = { agents: [], count: 0, sightLines: new Float32Array(0), sightLineCount: 0, ambientTime: 0, mirrorSize: 0 };
const FRAME = { dtMs: 16, speed: 1 as Speed, running: true, viewFleet: null };

describe('ParticleRing', () => {
  it('overwrites the oldest particle once full and never grows', () => {
    const ring = new ParticleRing(4);
    for (let n = 1; n <= 6; n++) {
      const i = ring.spawn(ROCK_CHUNK, n, 1, 0, 10);
      expect(i).toBeLessThan(4);
    }
    expect(ring.activeCount).toBe(4);
    // Particles 1 and 2 were the oldest, so 3 to 6 remain.
    expect([...ring.x].sort()).toEqual([3, 4, 5, 6]);
    expect(ring.x).toHaveLength(4);
  });

  it('clears every particle at once', () => {
    const ring = new ParticleRing(4);
    ring.spawn(ROCK_CHUNK, 0, 1, 0, 10);
    ring.clear();
    expect(ring.activeCount).toBe(0);
  });
});

describe('stepParticles', () => {
  const drop = (dt: number, seconds: number) => {
    const ring = new ParticleRing(1);
    ring.spawn(ROCK_CHUNK, 0, 2, 0, 60);
    const heights: number[] = [];
    let landings = 0;
    for (let t = 0; t < seconds; t += dt) {
      stepParticles(ring, dt, () => landings++);
      heights.push(ring.y[0]);
    }
    return { heights, landings };
  };

  it('falls under gravity, bounces once with restitution, then rests on its floor', () => {
    const { heights, landings } = drop(1 / 120, 3);
    const hit = heights.findIndex((y, k) => k > 0 && y > heights[k - 1]);
    expect(hit).toBeGreaterThan(0);
    const rebound = Math.max(...heights.slice(hit));
    expect(rebound).toBeGreaterThan(0.05);
    expect(rebound).toBeLessThan(1);
    expect(landings).toBe(1);
    expect(heights[heights.length - 1]).toBe(0);
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(0);
    // A second bounce would leave the floor again after the rebound came down.
    const rest = heights.indexOf(0, hit + 1);
    expect(heights.slice(rest).every((y) => y === 0)).toBe(true);
  });

  it('expires particles at the end of their life', () => {
    const ring = new ParticleRing(2);
    ring.spawn(ROCK_CHUNK, 0, 1, 0, 0.5);
    stepParticles(ring, 0.4);
    expect(ring.activeCount).toBe(1);
    stepParticles(ring, 0.2);
    expect(ring.activeCount).toBe(0);
  });
});

describe('stepSpring', () => {
  it('settles on its target without overshooting, at any frame length', () => {
    for (const dt of [1 / 240, 1 / 60, 0.1, 2]) {
      const spring = { x: 0, v: 0 };
      let peak = 0;
      for (let t = 0; t < 4; t += dt) {
        stepSpring(spring, 1, 12, dt);
        peak = Math.max(peak, spring.x);
      }
      expect(peak).toBeLessThanOrEqual(1 + 1e-9);
      expect(spring.x).toBeCloseTo(1, 4);
      expect(spring.v).toBeCloseTo(0, 4);
    }
  });
});

describe('CosmeticPhysics3D mech suspension', () => {
  /** Drive one mech along a path of (x, z, yaw) per frame, collecting its suspension. */
  const drive = (path: (k: number) => [number, number, number], frames: number, speed: Speed = 1) => {
    const sim = simOf('first-light');
    const physics = new CosmeticPhysics3D();
    const out: { pitch: number; roll: number; heave: number }[] = [];
    for (let k = 0; k < frames; k++) {
      const [wx, wz, yaw] = path(k);
      const { suspension } = physics.update(sim, projected({ wx, wz, yaw }), { ...FRAME, speed });
      out.push({ pitch: suspension[0], roll: suspension[1], heave: suspension[2] });
    }
    return out;
  };

  it('leans nose down into a sprint and squats on the stop', () => {
    // +X is forward at yaw 0: 5 cells a second for 60 frames, then a dead stop.
    const run = drive((k) => [Math.min(k, 60) * 0.08, 0, 0], 200);
    expect(run[0]).toEqual({ pitch: 0, roll: 0, heave: 0 });
    expect(run[30].pitch).toBeLessThan(-0.02);
    expect(Math.min(...run.slice(61, 100).map((p) => p.heave))).toBeLessThan(-0.01);
    expect(run[199].pitch).toBeCloseTo(0, 3);
    expect(run[199].heave).toBeCloseTo(0, 3);
  });

  it('banks into a turn: left when turning left, right when turning right', () => {
    // Yaw grows turning left, and a roll above 0 tips the mech to its right (+Z at yaw 0).
    const turn = (side: number) => drive((k) => [0, 0, side * k * 0.04], 30)[29].roll;
    expect(turn(1)).toBeLessThan(-0.02);
    expect(turn(-1)).toBeGreaterThan(0.02);
  });

  it('leans the same whatever the run speed, since a mech covers the same ground per tick', () => {
    const slow = drive((k) => [k * 0.08, 0, 0], 40, 1)[39].pitch;
    const fast = drive((k) => [k * 0.08 * 16, 0, 0], 40, 16)[39].pitch;
    expect(fast).toBeCloseTo(slow, 5);
  });

  it('holds its lean through the hops and rests of a steady walk, and squats only once it stops', () => {
    // As the mirror shows a mech at 1x: one cell in one tick, then two ticks at rest, 12 times over; then it stops.
    const tick = 6;
    const at = (k: number) => {
      const step = Math.min(12, Math.floor(k / (3 * tick)));
      return step === 12 ? 12 : step + Math.min(1, (k % (3 * tick)) / tick);
    };
    const run = drive((k) => [at(k), 0, 0], 330);
    const cruise = run.slice(60, 210);
    for (const p of cruise) {
      expect(p.heave).toBeCloseTo(0, 2);
      expect(p.pitch).toBeLessThan(-0.02);
    }
    expect(Math.min(...run.slice(216).map((p) => p.heave))).toBeLessThan(-0.03);
    expect(run[329].heave).toBeCloseTo(0, 2);
  });

  it('banks as far through one turn at 16x as at 1x', () => {
    const peak = (frames: number, speed: Speed) =>
      Math.min(...drive((k) => [0, 0, Math.min(1, k / frames) * (Math.PI / 4)], 40, speed).map((p) => p.roll));
    expect(peak(6, 1)).toBeLessThan(-0.05);
    expect(peak(1, 16) / peak(6, 1)).toBeGreaterThan(0.8);
  });

  it('freezes mid-lean on Pause and is level again at 64x and Max', () => {
    const sim = simOf('first-light');
    const physics = new CosmeticPhysics3D();
    for (let k = 0; k < 20; k++) physics.update(sim, projected({ wx: k * 0.08 }), FRAME);
    const at = projected({ wx: 19 * 0.08 });
    const lean = physics.update(sim, at, { ...FRAME, running: false }).suspension[0];
    expect(lean).toBeLessThan(-0.01);
    for (let k = 0; k < 30; k++) {
      expect(physics.update(sim, at, { ...FRAME, running: false }).suspension[0]).toBe(lean);
    }
    for (const speed of [64, 'max'] as const) {
      expect(physics.update(sim, at, { ...FRAME, speed }).suspension[0]).toBe(0);
    }
  });
});

/** Drop rubble on one open cell, as a cave-in does. */
function caveIn(s: Sim, i: number, units = 10): void {
  s.rock[i] = 2;
  s.rubble[i] += units;
  s.terrainV++;
}

/** The first open cell with no rubble that `pick` accepts. */
function openCell(s: Sim, pick: (i: number) => boolean): number {
  for (let i = 0; i < s.grid.size; i++) if (!s.rock[i] && !s.free[i] && pick(i)) return i;
  throw new Error('No such cell');
}

const liveCells = (ring: ParticleRing, s: Sim) => {
  const cells: number[] = [];
  for (let i = 0; i < ring.capacity; i++) {
    if (ring.life[i] <= 0) continue;
    cells.push(s.grid.idx(Math.floor(ring.x[i] + s.grid.w / 2), Math.floor(ring.z[i] + s.grid.h / 2)));
  }
  return cells;
};

describe('CosmeticPhysics3D cave-in rockfalls', () => {
  it('drops at most 8 chunks over a visible cave-in cell, which land and kick up dust', () => {
    const sim = simOf('shifting-ground');
    const physics = new CosmeticPhysics3D();
    expect(physics.update(sim, NOBODY, FRAME).solids.activeCount).toBe(0);

    const cell = openCell(sim, (i) => sim.shown[i] === 1);
    caveIn(sim, cell, 20);
    const { solids, motes } = physics.update(sim, NOBODY, FRAME);
    expect(solids.activeCount).toBeGreaterThan(0);
    expect(solids.activeCount).toBeLessThanOrEqual(8);
    expect(new Set(liveCells(solids, sim))).toEqual(new Set([cell]));
    for (let i = 0; i < solids.activeCount; i++) expect(solids.y[i]).toBeGreaterThan(1);
    expect(motes.activeCount).toBe(0);

    for (let t = 0; t < 1000; t += 16) physics.update(sim, NOBODY, FRAME);
    expect(motes.activeCount).toBeGreaterThan(0);
    for (let t = 0; t < 6000; t += 16) physics.update(sim, NOBODY, FRAME);
    expect(solids.activeCount + motes.activeCount).toBe(0);
  });

  it('shows nothing of a cave-in on unseen ground, then or when that ground is later seen', () => {
    const sim = simOf('contested-ground');
    const physics = new CosmeticPhysics3D();
    const unseen = openCell(sim, (i) => !sim.shown[i]);
    physics.update(sim, NOBODY, FRAME);
    caveIn(sim, unseen);
    expect(physics.update(sim, NOBODY, FRAME).solids.activeCount).toBe(0);

    sim.shown[unseen] = 1;
    sim.shownCount++;
    sim.terrainV++;
    expect(physics.update(sim, NOBODY, FRAME).solids.activeCount).toBe(0);
  });

  it('gates by the View Fleet, and keeps nothing on screen from the view before', () => {
    const sim = simOf('contested-ground');
    const rival = sim.fleets.findIndex((f) => f.opponent);
    const cell = openCell(sim, (i) => Boolean(sim.fleets[rival].seen[i]) && !sim.fleets[0].seen[i]);
    const fallIn = (viewFleet: number) => {
      const physics = new CosmeticPhysics3D();
      physics.update(sim, NOBODY, { ...FRAME, viewFleet });
      caveIn(sim, cell);
      return { physics, solids: physics.update(sim, NOBODY, { ...FRAME, viewFleet }).solids };
    };
    expect(fallIn(0).solids.activeCount).toBe(0);
    const { physics, solids } = fallIn(rival);
    expect(solids.activeCount).toBeGreaterThan(0);
    physics.update(sim, NOBODY, { ...FRAME, viewFleet: 0, running: false });
    expect(solids.activeCount).toBe(0);
  });

  it('hangs chunks in mid-air on Pause, and clears them at once at 64x and Max', () => {
    for (const speed of [64, 'max'] as const) {
      const sim = simOf('shifting-ground');
      const physics = new CosmeticPhysics3D();
      physics.update(sim, NOBODY, FRAME);
      caveIn(sim, openCell(sim, (i) => sim.shown[i] === 1));
      const { solids } = physics.update(sim, NOBODY, FRAME);
      const held = [...solids.y];
      const count = solids.activeCount;
      for (let k = 0; k < 30; k++) physics.update(sim, NOBODY, { ...FRAME, running: false });
      expect([...solids.y]).toEqual(held);
      expect(solids.activeCount).toBe(count);
      physics.update(sim, NOBODY, { ...FRAME, speed, running: false });
      expect(solids.activeCount).toBe(0);

      // Ground that fell at a fast speed does not fall again on coming back to 1x.
      caveIn(sim, openCell(sim, (i) => sim.shown[i] === 1));
      physics.update(sim, NOBODY, { ...FRAME, speed });
      expect(physics.update(sim, NOBODY, FRAME).solids.activeCount).toBe(0);
    }
  });

  it('lets what is in the air land once the run is over, rather than hanging there', () => {
    const sim = simOf('shifting-ground');
    const physics = new CosmeticPhysics3D();
    physics.update(sim, NOBODY, FRAME);
    caveIn(sim, openCell(sim, (i) => sim.shown[i] === 1));
    const { solids, motes } = physics.update(sim, NOBODY, FRAME);
    expect(solids.activeCount).toBeGreaterThan(0);
    sim.tick = sim.limit;
    sim.over = 'lose';
    for (let t = 0; t < 6000; t += 16) physics.update(sim, NOBODY, { ...FRAME, running: false });
    expect(solids.activeCount + motes.activeCount).toBe(0);
  });

  it('stays within 512 solid particles however much falls at once', () => {
    const sim = simOf('shifting-ground');
    const physics = new CosmeticPhysics3D();
    physics.update(sim, NOBODY, FRAME);
    sim.shown.fill(1);
    let fell = 0;
    for (let i = 0; i < sim.grid.size && fell < 200; i++) {
      if (sim.rock[i]) continue;
      caveIn(sim, i);
      fell++;
    }
    expect(fell).toBe(200);
    expect(physics.update(sim, NOBODY, FRAME).solids.activeCount).toBe(512);
  });
});

const countOf = (ring: ParticleRing, kind: number) => {
  let n = 0;
  for (let i = 0; i < ring.capacity; i++) if (ring.life[i] > 0 && ring.kind[i] === kind) n++;
  return n;
};

describe('CosmeticPhysics3D work particles', () => {
  /** Step a real mission a tick at a time until `happened`, drawing every tick, and return what that last frame added. */
  const runUntil = (sim: Sim, kind: number, ring: 'solids' | 'motes', happened: () => boolean) => {
    const mirror = new AgentMirror3D();
    const physics = new CosmeticPhysics3D();
    const draw = () => physics.update(sim, mirror.update(sim, PALETTE, FRAME), FRAME)[ring];
    draw();
    for (let t = 0; t < 4000 && !sim.over; t++) {
      // Long enough apart for every earlier particle to have gone.
      for (let k = 0; k < 40; k++) physics.update(sim, NOBODY, { ...FRAME, dtMs: 100 });
      step(sim);
      if (happened()) return countOf(draw(), kind);
      draw();
    }
    throw new Error('Never happened');
  };

  it('throws Rubble fragments when a Digger takes Rubble', () => {
    const sim = simOf('shifting-ground');
    const loads = new Map(sim.agents.map((a) => [a.id, a.load]));
    const n = runUntil(sim, ROCK_CHUNK, 'solids', () => {
      const dug = sim.agents.some((a) => a.load > (loads.get(a.id) ?? 0));
      for (const a of sim.agents) loads.set(a.id, a.load);
      return dug;
    });
    expect(n).toBeGreaterThan(0);
  });

  it('throws the fragments away from the Rubble it digs, whichever way the Digger faces', () => {
    const sim = simOf('shifting-ground');
    const digger = sim.agents.find((a) => a.role === 'digger')!;
    for (const heading of [0, 2, 4, 6]) {
      const physics = new CosmeticPhysics3D();
      digger.heading = heading;
      digger.load = 0;
      physics.update(sim, NOBODY, FRAME);
      digger.load = 1;
      digger.from = sim.grid.idx(digger.x + 1, digger.y); // Rubble to the east, so fragments fly west.
      sim.tick++;
      const { solids } = physics.update(sim, NOBODY, FRAME);
      expect(solids.activeCount).toBeGreaterThan(0);
      for (let i = 0; i < solids.activeCount; i++) expect(solids.vx[i]).toBeLessThan(0);
    }
  });

  it('throws Ore sparks when a Hauler mines a load', () => {
    const sim = simOf('first-light');
    const n = runUntil(sim, ORE_SPARK, 'solids', () => sim.agents.some((a) => a.carry > 0));
    expect(n).toBeGreaterThan(0);
    expect(n).toBeLessThanOrEqual(6);
  });

  it('throws at most 6 Ore sparks for a Guard knock, and none on unseen ground', () => {
    for (const seen of [1, 0]) {
      const sim = simOf('contested-ground');
      const physics = new CosmeticPhysics3D();
      const cell = openCell(sim, (i) => !sim.shown[i]);
      sim.shown[cell] = seen;
      physics.update(sim, NOBODY, FRAME);
      // As the Sim records a knock: Ore lying loose where the Hauler stood, and one more knock counted.
      const pile = {
        ...sim.deposits[0], id: 999, x: cell % sim.grid.w, y: Math.floor(cell / sim.grid.w), r: 0, amt: 9, amt0: 9,
        dropped: true, knockedBy: 1,
      };
      sim.deposits.push(pile);
      sim.knocks++;
      sim.tick++;
      const first = countOf(physics.update(sim, NOBODY, FRAME).solids, ORE_SPARK);
      expect(first > 0).toBe(seen === 1);
      expect(first).toBeLessThanOrEqual(6);

      // Ore picked up from the pile is not a knock.
      pile.amt -= 3;
      sim.tick++;
      expect(countOf(physics.update(sim, NOBODY, FRAME).solids, ORE_SPARK)).toBe(first);
    }
  });

  it('raises dust behind moving Haulers and Diggers on seen ground only, never behind others', () => {
    const trail = (role: ProjectedAgent['role'], seen: number) => {
      const sim = simOf('first-light');
      sim.shown.fill(seen);
      const physics = new CosmeticPhysics3D();
      for (let k = 0; k < 60; k++) physics.update(sim, projected({ role, wx: k * 0.08 }), FRAME);
      return countOf(physics.update(sim, projected({ role, wx: 4.8 }), FRAME).motes, DUST_MOTE);
    };
    expect(trail('hauler', 1)).toBeGreaterThan(0);
    expect(trail('digger', 1)).toBeGreaterThan(0);
    expect(trail('scout', 1)).toBe(0);
    expect(trail('hauler', 0)).toBe(0);
  });
});

describe('CosmeticPhysics3D storm', () => {
  const at = (share: number, speed: Speed = 1, seen = 1) => {
    const sim = simOf('first-light');
    sim.shown.fill(seen);
    sim.tick = Math.round(sim.limit * share);
    const physics = new CosmeticPhysics3D();
    let frame = physics.update(sim, NOBODY, { ...FRAME, speed });
    for (let k = 0; k < 60; k++) frame = physics.update(sim, NOBODY, { ...FRAME, speed });
    return { storm: frame.storm, streaks: countOf(frame.motes, WIND_STREAK) };
  };

  it('builds from 70% of the storm clock to its full strength at 100%', () => {
    expect(at(0.5)).toEqual({ storm: 0, streaks: 0 });
    expect(at(0.7).storm).toBeCloseTo(0, 2);
    expect(at(0.85).storm).toBeCloseTo(0.5, 2);
    expect(at(1).storm).toBeCloseTo(1, 2);
    expect(at(0.85).streaks).toBeGreaterThan(0);
    expect(at(1).streaks).toBeGreaterThan(at(0.85).streaks);
  });

  it('never carries wind on over unseen ground or off the map', () => {
    const sim = simOf('first-light');
    const { w, h } = sim.grid;
    for (let i = 0; i < sim.grid.size; i++) sim.shown[i] = i % w < w / 2 ? 1 : 0;
    sim.tick = sim.limit - 1;
    const physics = new CosmeticPhysics3D();
    let most = 0;
    for (let k = 0; k < 200; k++) {
      const { motes } = physics.update(sim, NOBODY, FRAME);
      most = Math.max(most, motes.activeCount);
      for (let i = 0; i < motes.capacity; i++) {
        if (motes.life[i] <= 0) continue;
        expect(motes.x[i]).toBeLessThan(0);
        expect(Math.abs(motes.z[i])).toBeLessThanOrEqual(h / 2);
      }
    }
    expect(most).toBeGreaterThan(0);
  });

  it('raises no wind over unseen ground, and neither wind nor fog at 64x and Max', () => {
    expect(at(1, 1, 0).streaks).toBe(0);
    expect(at(1, 64)).toEqual({ storm: 0, streaks: 0 });
    expect(at(1, 'max')).toEqual({ storm: 0, streaks: 0 });
  });
});

describe('CosmeticPhysics3D is read-only', () => {
  it.each(['shifting-ground', 'contested-ground', 'all-hands'])('leaves %s exactly as it plays out unwatched', (id) => {
    const watched = simOf(id);
    const alone = simOf(id);
    const mirror = new AgentMirror3D();
    const physics = new CosmeticPhysics3D();
    for (let t = 0; t < 600; t++) {
      step(watched);
      step(alone);
      const tick = JSON.stringify(watched.agents.map((a) => [a.x, a.y, a.rx, a.ry, a.heading, a.state, a.carry, a.load]));
      physics.update(watched, mirror.update(watched, PALETTE, FRAME), { ...FRAME, dtMs: 100 });
      expect(JSON.stringify(watched.agents.map((a) => [a.x, a.y, a.rx, a.ry, a.heading, a.state, a.carry, a.load]))).toBe(tick);
    }
    expect(watched.agents.map((a) => [a.id, a.x, a.y, a.state, a.carry, a.load]))
      .toEqual(alone.agents.map((a) => [a.id, a.x, a.y, a.state, a.carry, a.load]));
    for (const key of ['rock', 'rubble', 'handled', 'wear', 'shown'] as const) expect(watched[key]).toEqual(alone[key]);
    expect(watched.deposits.map((d) => [d.x, d.y, d.amt])).toEqual(alone.deposits.map((d) => [d.x, d.y, d.amt]));
    expect(watched.terrainV).toBe(alone.terrainV);
  });
});

describe('CosmeticPhysics3D forged scent', () => {
  const wispsOf = ({ motes }: CosmeticPhysicsFrame) => {
    return Array.from({ length: motes.capacity }, (_, i) => i).filter((i) => motes.life[i] > 0 && motes.kind[i] === SCENT_WISP);
  };
  const STILL = { ...FRAME, dtMs: 0 };

  it('puffs once where a false trail forks off, then with each cell laid, in the fooled fleet\'s colour', () => {
    const sim = simOf('lure');
    sim.shown.fill(1);
    const forger = sim.agents.find((a) => a.role === 'forger')!;
    const physics = new CosmeticPhysics3D();
    const frame = physics.update(sim, NOBODY, STILL);

    const fork = sim.grid.idx(40, 20);
    forger.state = 'recruit';
    forger.forge = { victim: 0, left: 50, fork };
    sim.tick++;
    physics.update(sim, NOBODY, STILL);
    const burst = wispsOf(frame);
    expect(burst).toHaveLength(FORK_WISPS);
    for (const i of burst) {
      expect(Math.hypot(frame.motes.x[i] - (40.5 - sim.grid.w / 2), frame.motes.z[i] - (20.5 - sim.grid.h / 2))).toBeLessThan(1);
      expect(frame.motes.fleet[i]).toBe(0);
    }

    // Standing still lays nothing; a step does.
    sim.tick++;
    physics.update(sim, NOBODY, STILL);
    expect(wispsOf(frame)).toHaveLength(FORK_WISPS);
    forger.x += forger.x > 10 ? -1 : 1;
    sim.tick++;
    physics.update(sim, NOBODY, STILL);
    const laid = wispsOf(frame).length - FORK_WISPS;
    expect(laid).toBeGreaterThan(0);
    expect(laid).toBeLessThan(FORK_WISPS);
  });

  it('shows none of it on unseen ground, on Pause or at 64x', () => {
    for (const { shown, frame } of [
      { shown: 0, frame: FRAME },
      { shown: 1, frame: { ...FRAME, speed: 64 as Speed } },
      { shown: 1, frame: { ...FRAME, running: false } },
    ]) {
      const sim = simOf('lure');
      sim.shown.fill(shown);
      const forger = sim.agents.find((a) => a.role === 'forger')!;
      const physics = new CosmeticPhysics3D();
      physics.update(sim, NOBODY, frame);
      forger.state = 'recruit';
      forger.forge = { victim: 0, left: 50, fork: sim.grid.idx(40, 20) };
      sim.tick++;
      expect(wispsOf(physics.update(sim, NOBODY, frame))).toHaveLength(0);
    }
  });

  it('scatters the scent round a hauler once as its forged trail ends, and not for a real one', () => {
    for (const fooled of [true, false]) {
      const sim = simOf('lure');
      sim.shown.fill(1);
      const hauler = sim.agents.find((a) => a.fleet === 0 && a.role === 'hauler')!;
      Object.assign(hauler, { onTrail: true, fooled, target: null, carry: 0 });
      const physics = new CosmeticPhysics3D();
      const frame = physics.update(sim, NOBODY, STILL);
      hauler.onTrail = false;
      for (let k = 0; k < 3; k++) {
        sim.tick++;
        physics.update(sim, NOBODY, STILL);
        expect(wispsOf(frame)).toHaveLength(fooled ? DEAD_END_WISPS : 0);
      }
    }
  });

  it('draws every dead end and doubting hauler of a real run, leaving the Sim as it was', () => {
    for (const doubt of [0, 20]) {
      const idx = LEVELS.findIndex((l) => l.id === 'lure');
      const config = { ...withDefaults(LEVELS[idx]), doubt };
      const [sim, control] = [0, 1].map(() => createSim(LEVELS[idx], config, levelSeed(idx)));
      const physics = new CosmeticPhysics3D();
      const mirror = new AgentMirror3D();
      const following = new Map<number, boolean>();
      let [ends, looks, doubters] = [0, 0, 0];
      for (let t = 0; t < 1200; t++) {
        step(sim);
        step(control);
        for (const a of sim.agents) {
          if (following.get(a.id) && !a.onTrail && misled(a) && a.fleet === 0) ends++;
          following.set(a.id, a.onTrail);
        }
        const snap = mirror.update(sim, PALETTE, { ...FRAME, dtMs: 100 });
        physics.update(sim, snap, { ...FRAME, dtMs: 100 });
        for (const p of snap.agents.slice(0, snap.count)) {
          if (p.fleet === 0 && p.deadEndAge < 0.101) looks++;
          if (p.doubting) doubters++;
        }
      }
      expect(ends).toBeGreaterThan(0);
      expect(looks).toBe(ends);
      if (doubt) expect(doubters).toBeGreaterThan(0);
      else expect(doubters).toBe(0);
      const state = (s: Sim) => s.agents.map((a) => [a.x, a.y, a.state, a.fooled, a.onTrail, a.doubtUntil]);
      expect(state(sim)).toEqual(state(control));
    }
  });
});
