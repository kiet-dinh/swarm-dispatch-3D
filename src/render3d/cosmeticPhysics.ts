import { DIG } from '../sim';
import type { Sim } from '../sim';
import { forgedTrailEnded, headingToYaw, isSnappedSpeed, wrapAngle } from './agentMirror';
import type { AgentFrameSnapshot, AgentMirrorUpdateOptions, ProjectedAgent } from './agentMirror';
import { resolveViewVisibility } from './hudAndLabels';

/** Solid particle kinds. */
export const ROCK_CHUNK = 0;
export const ORE_SPARK = 1;
/** Soft particle kinds. */
export const DUST_MOTE = 2;
export const WIND_STREAK = 3;
/** Vapour in a fleet's trail colour: forged scent as it is laid, and as a dead end is wiped (Lure). */
export const SCENT_WISP = 4;
export type ParticleKind =
  | typeof ROCK_CHUNK | typeof ORE_SPARK | typeof DUST_MOTE | typeof WIND_STREAK | typeof SCENT_WISP;

/** Downward pull on solid particles, in cells per second squared. */
const GRAVITY = 12;
export const SOLID_CAPACITY = 512;
export const MOTE_CAPACITY = 512;
/** Most rock chunks one cave-in cell drops. */
const ROCKFALL_CHUNKS = 8;
/** Most Ore sparks one Guard knock, or one mined load, throws. */
const KNOCK_SPARKS = 6;
const MINING_SPARKS = 4;
/** Rubble fragments for each unit a Digger takes, and most for a load it drops. */
const DIG_FRAGMENTS = 2;
const DUMP_CHUNKS = 4;
/** Scent wisps where a false trail forks off, for each cell laid, and where one is found to lead to nothing. */
export const FORK_WISPS = 12;
const LAY_WISPS = 2;
export const DEAD_END_WISPS = 18;
/** Cells either way of a dead end that its hauler clears of scent. */
const DEAD_END_REACH = 2.5;
/** Seconds and cells a mech covers between dust motes. */
const DUST_WAIT_S = 0.25;
const DUST_STRIDE = 0.7;
/** Share of the storm clock at which the storm starts to show. */
const STORM_FROM = 0.7;
/** Wind streaks a second at the height of the storm, and the tries each gets at finding seen ground. */
const WIND_RATE = 120;
const WIND_TRIES = 4;
/** More ticks than this between two frames is a jump, not play: take stock, and show none of it. */
const MAX_TICK_JUMP = 40;
/** Height of a full cell of Rubble, about where a chunk comes to rest on it. */
const RUBBLE_REST_Y = 0.5;
/** Share of its landing speed a solid particle keeps on its one bounce. */
const RESTITUTION = 0.35;

/**
 * A fixed-capacity ring of particles in flat typed arrays. A spawn into a full ring overwrites the oldest one, so
 * the pool never grows and never allocates after construction. A slot is live while `life` is above 0.
 */
export class ParticleRing {
  readonly capacity: number;
  readonly kind: Uint8Array;
  readonly x: Float32Array;
  readonly y: Float32Array;
  readonly z: Float32Array;
  readonly vx: Float32Array;
  readonly vy: Float32Array;
  readonly vz: Float32Array;
  readonly size: Float32Array;
  /** Tumble angle and rate, in radians. */
  readonly angle: Float32Array;
  readonly spin: Float32Array;
  /** Height a solid particle lands on. */
  readonly floor: Float32Array;
  readonly landed: Uint8Array;
  /** Fleet whose colour a scent wisp has. */
  readonly fleet: Uint8Array;
  /** Seconds left, and seconds it started with. */
  readonly life: Float32Array;
  readonly maxLife: Float32Array;
  private next = 0;

  constructor(capacity: number) {
    this.capacity = capacity;
    this.kind = new Uint8Array(capacity);
    this.x = new Float32Array(capacity);
    this.y = new Float32Array(capacity);
    this.z = new Float32Array(capacity);
    this.vx = new Float32Array(capacity);
    this.vy = new Float32Array(capacity);
    this.vz = new Float32Array(capacity);
    this.size = new Float32Array(capacity);
    this.angle = new Float32Array(capacity);
    this.spin = new Float32Array(capacity);
    this.floor = new Float32Array(capacity);
    this.landed = new Uint8Array(capacity);
    this.fleet = new Uint8Array(capacity);
    this.life = new Float32Array(capacity);
    this.maxLife = new Float32Array(capacity);
  }

  get activeCount(): number {
    let n = 0;
    for (let i = 0; i < this.capacity; i++) if (this.life[i] > 0) n++;
    return n;
  }

  /** Start a particle at rest and return its slot, for the caller to set the rest of its motion. */
  spawn(kind: ParticleKind, x: number, y: number, z: number, life: number): number {
    const i = this.next;
    this.next = (i + 1) % this.capacity;
    this.kind[i] = kind;
    this.x[i] = x;
    this.y[i] = y;
    this.z[i] = z;
    this.vx[i] = this.vy[i] = this.vz[i] = 0;
    this.size[i] = 1;
    this.angle[i] = this.spin[i] = 0;
    this.floor[i] = 0;
    this.landed[i] = 0;
    this.fleet[i] = 0;
    this.life[i] = this.maxLife[i] = life;
    return i;
  }

  clear(): void {
    this.life.fill(0);
    this.next = 0;
  }
}

/**
 * Advance a ring by `dt` seconds. Solid particles fall, bounce once and come to rest; soft ones drift and slow.
 * `onLand` hears of each solid particle's first landing.
 */
export function stepParticles(ring: ParticleRing, dt: number, onLand?: (i: number) => void): void {
  for (let i = 0; i < ring.capacity; i++) {
    if (ring.life[i] <= 0) continue;
    ring.life[i] = Math.max(0, ring.life[i] - dt);
    const kind = ring.kind[i];
    if (kind === ROCK_CHUNK || kind === ORE_SPARK) ring.vy[i] -= GRAVITY * dt;
    ring.x[i] += ring.vx[i] * dt;
    ring.y[i] += ring.vy[i] * dt;
    ring.z[i] += ring.vz[i] * dt;
    ring.angle[i] += ring.spin[i] * dt;
    if (kind === DUST_MOTE || kind === SCENT_WISP) {
      const drag = Math.exp(-2.5 * dt);
      ring.vx[i] *= drag;
      ring.vy[i] *= drag;
      ring.vz[i] *= drag;
      continue;
    }
    if (kind === WIND_STREAK || ring.y[i] > ring.floor[i]) continue;
    ring.y[i] = ring.floor[i];
    if (ring.landed[i]) {
      ring.vx[i] = ring.vy[i] = ring.vz[i] = ring.spin[i] = 0;
      continue;
    }
    ring.landed[i] = 1;
    ring.vy[i] *= -RESTITUTION;
    ring.vx[i] *= 0.6;
    ring.vz[i] *= 0.6;
    onLand?.(i);
  }
}

export interface Spring {
  x: number;
  v: number;
}

/**
 * Advance a critically damped spring toward `target`: the fastest settling with no overshoot. Solved exactly
 * rather than in small steps, so it stays stable at any frame length. `omega` is its stiffness, per second.
 */
export function stepSpring(spring: Spring, target: number, omega: number, dt: number): void {
  const d = spring.x - target;
  const k = spring.v + omega * d;
  const decay = Math.exp(-omega * dt);
  spring.x = target + (d + k * dt) * decay;
  spring.v = (spring.v - omega * k * dt) * decay;
}

const SUSPENSION_OMEGA = 12;
/**
 * An Agent crosses a cell in one tick and then rests out its stride. Only a rest longer than the slowest stride,
 * in seconds at 1x, is a stop; at fast speeds it is never less than a few frames.
 */
const STRIDE_REST_S = 0.55;
const MIN_REST_S = 0.07;
/** How fast a mech gets up to its stride and out of it, per second. */
const DRIVE_OMEGA = 8;
/** How fast the measured turn rate follows the mirror's tick-by-tick steps, per second. */
const TURN_FOLLOW = 10;
const MAX_LEAN = 0.2;
const MAX_BANK = 0.24;
const MAX_SQUAT = 0.07;

/** What an Agent carried at the last tick looked at. */
interface LoadEntry {
  tick: number;
  carry: number;
  load: number;
  /** Lure: the cell it was in, whether it was laying a false trail, and whether it was following one. */
  cell: number;
  laying: boolean;
  onTrail: boolean;
}

/** What Cosmetic Physics remembers of one drawn mech between frames. */
interface MechEntry {
  /** Last update that drew it; a mech out of sight for a while starts level again where it reappears. */
  drawn: number;
  x: number;
  z: number;
  yaw: number;
  /** Seconds since it last moved, and which way it then went: 1 forward, -1 backward, 0 at rest. */
  rest: number;
  way: number;
  /** Share of its full stride it is moving at; the spring's rate is its acceleration. */
  drive: Spring;
  /** Smoothed turn rate, in radians per second. */
  turn: number;
  /** Ground covered and time passed since its last dust mote. */
  trod: number;
  dustWait: number;
  pitch: Spring;
  roll: Spring;
  heave: Spring;
}

export interface CosmeticPhysicsFrame {
  /** Packed [pitch, roll, heave, ...] per Agent, in the mirror snapshot's order. */
  suspension: Float32Array;
  /** Rock chunks and Ore sparks. */
  solids: ParticleRing;
  /** Dust motes and storm wind streaks. */
  motes: ParticleRing;
  /** How far the approaching storm has built: 0 up to 70% of the storm clock, 1 when it hits. */
  storm: number;
}

/** Longest particle step, so a chunk never falls far past its floor in one. */
const MAX_STEP_S = 1 / 60;
/** Longest frame the physics follows; after a longer gap it carries on from where it was. */
const MAX_FRAME_S = 0.1;

/** Height at which a chunk comes to rest on a cell's Rubble. */
const restHeight = (s: Sim, i: number) => RUBBLE_REST_Y * Math.min(1, s.rubble[i] / DIG.cellCap);

/** Whether any colony here breeds Guards. */
function breedsGuards(s: Sim): boolean {
  for (let k = 0; k < s.fleets.length; k++) if (s.fleets[k].cfg.breed) return true;
  return false;
}

const clamp = (v: number, most: number) => Math.max(-most, Math.min(most, v));

/**
 * Cosmetic Physics for Diorama 3D: secondary motion read from the Sim and the Read-Only Mirror, and never fed back.
 * It runs at 1x to 16x, holds still on Pause, and clears at 64x and Max.
 */
export class CosmeticPhysics3D {
  private sim: Sim | null = null;
  private frameNo = 0;
  private entries = new Map<number, MechEntry>();
  private suspension = new Float32Array(0);
  private readonly solids = new ParticleRing(SOLID_CAPACITY);
  private readonly motes = new ParticleRing(MOTE_CAPACITY);
  private readonly frame: CosmeticPhysicsFrame = {
    suspension: this.suspension,
    solids: this.solids,
    motes: this.motes,
    storm: 0,
  };
  private viewFleet: number | null = null;
  private tick = -1;
  private loads = new Map<number, LoadEntry>();
  private knocks = 0;
  /** Ore ever dropped on each loose pile, by deposit id. */
  private piles = new Map<number, number>();
  private windOwed = 0;
  private terrainV = -1;
  /** Rubble that fell in each cell, as of `terrainV`: what lies there less what diggers dropped there. */
  private fallen = new Int32Array(0);
  /** Dice of its own, so it never draws from the Sim's. */
  private seed = 1;

  reset(): void {
    this.sim = null;
    this.entries.clear();
    this.loads.clear();
    this.piles.clear();
    this.windOwed = 0;
    this.solids.clear();
    this.motes.clear();
  }

  private rand(): number {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  private spread(most: number): number {
    return (this.rand() * 2 - 1) * most;
  }

  update(s: Sim, snapshot: AgentFrameSnapshot, options: AgentMirrorUpdateOptions): CosmeticPhysicsFrame {
    const { speed } = options;
    if (this.suspension.length < snapshot.count * 3) {
      this.suspension = new Float32Array(Math.ceil(snapshot.count * 1.5) * 3);
      this.frame.suspension = this.suspension;
    }
    if (isSnappedSpeed(speed)) {
      this.reset();
      this.suspension.fill(0);
      this.frame.storm = 0;
      return this.frame;
    }
    if (s !== this.sim) {
      this.reset();
      this.sim = s;
      this.syncTerrain(s, null);
      this.syncWork(s, null);
    }
    // Particles belong to the view they were seen in: another fleet may not have seen that ground.
    if (options.viewFleet !== this.viewFleet) {
      this.viewFleet = options.viewFleet;
      this.solids.clear();
      this.motes.clear();
    }
    const { seen } = resolveViewVisibility(s, options.viewFleet);
    // Pause holds everything in mid-air; the end of a run lets it land.
    const active = options.running || Boolean(s.over);
    const dt = active ? Math.min(MAX_FRAME_S, Math.max(0, options.dtMs / 1000)) : 0;
    this.frameNo++;
    for (let i = 0; i < snapshot.count; i++) this.stepMech(snapshot.agents[i], i * 3, dt, speed, s, seen);
    if (dt > 0) {
      const steps = Math.ceil(dt / MAX_STEP_S);
      for (let k = 0; k < steps; k++) {
        stepParticles(this.solids, dt / steps, this.onLand);
        stepParticles(this.motes, dt / steps);
      }
      this.keepToSeen(this.solids, s, seen);
      this.keepToSeen(this.motes, s, seen);
    }
    this.frame.storm = s.limit > 0 ? Math.min(1, Math.max(0, (s.tick / s.limit - STORM_FROM) / (1 - STORM_FROM))) : 0;
    if (dt > 0 && !s.over) this.blow(s, seen, dt);
    const shown = active && s.tick - this.tick <= MAX_TICK_JUMP ? seen : null;
    if (s.terrainV !== this.terrainV) this.syncTerrain(s, shown);
    if (s.tick !== this.tick) this.syncWork(s, shown);
    return this.frame;
  }

  private readonly onLand = (i: number): void => {
    if (this.solids.kind[i] !== ROCK_CHUNK) return;
    this.puff(this.solids.x[i], this.solids.y[i], this.solids.z[i], 2.6 * this.solids.size[i]);
  };

  /** Drop particles that have drifted over ground not in `seen`, or off the map. */
  private keepToSeen(ring: ParticleRing, s: Sim, seen: Uint8Array): void {
    const { w, h } = s.grid;
    for (let i = 0; i < ring.capacity; i++) {
      if (ring.life[i] <= 0) continue;
      const x = Math.floor(ring.x[i] + w / 2);
      const y = Math.floor(ring.z[i] + h / 2);
      if (!s.grid.inBounds(x, y) || !seen[s.grid.idx(x, y)]) ring.life[i] = 0;
    }
  }

  private puff(x: number, y: number, z: number, size: number): void {
    const i = this.motes.spawn(DUST_MOTE, x, y + 0.08, z, 0.6 + 0.5 * this.rand());
    this.motes.vx[i] = this.spread(0.9);
    this.motes.vy[i] = 0.3 + 0.5 * this.rand();
    this.motes.vz[i] = this.spread(0.9);
    this.motes.size[i] = size * (0.8 + 0.5 * this.rand());
  }

  /**
   * Compare the Rubble with what lay there at the last Terrain Version, and drop rocks where more fell on ground in
   * `seen`. Unseen ground is only noted, so seeing it later shows no fall. With `seen` null nothing drops.
   */
  private syncTerrain(s: Sim, seen: Uint8Array | null): void {
    const { w, h, size } = s.grid;
    if (this.fallen.length !== size) this.fallen = new Int32Array(size);
    this.terrainV = s.terrainV;
    for (let i = 0; i < size; i++) {
      const now = s.rubble[i] - s.handled[i];
      const units = now - this.fallen[i];
      this.fallen[i] = now;
      if (units <= 0 || !seen?.[i]) continue;
      const wx = (i % w) + 0.5 - w / 2;
      const wz = Math.floor(i / w) + 0.5 - h / 2;
      const rest = restHeight(s, i);
      for (let k = Math.min(ROCKFALL_CHUNKS, units); k > 0; k--) {
        this.chunk(wx + this.spread(0.36), 2 + 1.8 * this.rand(), wz + this.spread(0.36), rest, 0.1 + 0.1 * this.rand());
      }
    }
  }

  /**
   * Compare what each Agent carries, and the loose Ore, with the last tick looked at, and throw particles for work
   * done on ground in `seen`. With `seen` null it only takes stock.
   */
  private syncWork(s: Sim, seen: Uint8Array | null): void {
    const { w, h } = s.grid;
    const tick = s.tick;
    this.tick = tick;
    for (let k = 0; k < s.agents.length; k++) {
      const a = s.agents[k];
      const was = this.loads.get(a.id);
      if (!was) {
        this.loads.set(a.id, {
          tick, carry: a.carry, load: a.load, cell: s.grid.idx(a.x, a.y), laying: a.role === 'forger' && a.state === 'recruit',
          onTrail: a.onTrail,
        });
        continue;
      }
      if (seen?.[s.grid.idx(a.x, a.y)]) {
        const wx = a.x + 0.5 - w / 2;
        const wz = a.y + 0.5 - h / 2;
        if (a.carry > was.carry) this.sparks(wx, wz, MINING_SPARKS);
        if (a.load > was.load) {
          // Toward the Rubble it took; a Digger does not always turn to face it.
          const gx = a.from >= 0 ? (a.from % w) - a.x : 0;
          const gy = a.from >= 0 ? Math.floor(a.from / w) - a.y : 0;
          this.fragments(wx, wz, gx || gy ? Math.atan2(-gy, gx) : headingToYaw(a.heading), DIG_FRAGMENTS);
        }
      }
      const cell = s.grid.idx(a.x, a.y);
      const laying = a.role === 'forger' && a.state === 'recruit';
      if (laying && a.forge) {
        const { fork, victim } = a.forge;
        if (!was.laying && seen?.[fork]) {
          this.wisps((fork % w) + 0.5 - w / 2, Math.floor(fork / w) + 0.5 - h / 2, 0.3, FORK_WISPS, 1.1, victim);
        } else if (cell !== was.cell && seen?.[cell]) {
          // Off the hook it drags behind.
          const yaw = headingToYaw(a.heading);
          this.wisps(a.x + 0.5 - w / 2 - Math.cos(yaw) * 0.45, a.y + 0.5 - h / 2 + Math.sin(yaw) * 0.45, 0.1, LAY_WISPS, 0.25, victim);
        }
      }
      if (forgedTrailEnded(a, was.onTrail) && seen?.[cell]) {
        this.wisps(a.x + 0.5 - w / 2, a.y + 0.5 - h / 2, DEAD_END_REACH, DEAD_END_WISPS, 0.4, a.fleet);
      }
      was.cell = cell;
      was.laying = laying;
      was.onTrail = a.onTrail;
      if (!a.load && was.load && a.dropped >= 0 && seen?.[a.dropped]) {
        const x = (a.dropped % w) + 0.5 - w / 2;
        const z = Math.floor(a.dropped / w) + 0.5 - h / 2;
        const rest = restHeight(s, a.dropped);
        for (let n = Math.min(DUMP_CHUNKS, was.load); n > 0; n--) {
          this.chunk(x + this.spread(0.25), 0.8 + 0.3 * this.rand(), z + this.spread(0.25), rest, 0.07 + 0.06 * this.rand());
        }
      }
      was.tick = tick;
      was.carry = a.carry;
      was.load = a.load;
    }
    if (this.loads.size > s.agents.length) {
      for (const [id, l] of this.loads) if (l.tick !== tick) this.loads.delete(id);
      for (const id of this.entries.keys()) if (!this.loads.has(id)) this.entries.delete(id);
    }

    const knocked = s.knocks > this.knocks;
    this.knocks = s.knocks;
    for (let k = 0; k < s.deposits.length; k++) {
      const d = s.deposits[k];
      if (!d.dropped) continue;
      const was = this.piles.get(d.id) ?? 0;
      if (d.amt0 === was) continue;
      this.piles.set(d.id, d.amt0);
      // Ore also lands loose when a worker sets it down or an Agent dies. `knockedBy` marks a Guard's pile only on
      // missions whose colonies breed Guards; on the others the only Ore to land loose while knocks rise is knocked.
      if (!knocked || !seen?.[s.grid.idx(d.x, d.y)] || (d.knockedBy === undefined && breedsGuards(s))) continue;
      this.sparks(d.x + 0.5 - w / 2, d.y + 0.5 - h / 2, KNOCK_SPARKS);
    }
  }

  private sparks(x: number, z: number, count: number): void {
    for (let n = 0; n < count; n++) {
      const i = this.solids.spawn(ORE_SPARK, x, 0.4, z, 0.5 + 0.3 * this.rand());
      const angle = this.rand() * Math.PI * 2;
      const out = 0.8 + 1.2 * this.rand();
      this.solids.vx[i] = Math.cos(angle) * out;
      this.solids.vy[i] = 2.4 + 1.6 * this.rand();
      this.solids.vz[i] = Math.sin(angle) * out;
      this.solids.spin[i] = this.spread(14);
      this.solids.size[i] = 0.045 + 0.03 * this.rand();
    }
  }

  /** Scent in `fleet`'s colour, lifting off the ground within `reach` of a point and drifting out at up to `pace`. */
  private wisps(x: number, z: number, reach: number, count: number, pace: number, fleet: number): void {
    for (let n = 0; n < count; n++) {
      const i = this.motes.spawn(SCENT_WISP, x + this.spread(reach), 0.1, z + this.spread(reach), 0.7 + 0.5 * this.rand());
      const angle = this.rand() * Math.PI * 2;
      this.motes.vx[i] = Math.cos(angle) * pace;
      this.motes.vy[i] = 0.7 + 0.7 * this.rand();
      this.motes.vz[i] = Math.sin(angle) * pace;
      this.motes.size[i] = 0.16 + 0.12 * this.rand();
      this.motes.fleet[i] = fleet;
    }
  }

  /** Rubble fragments thrown back from a Digger working toward `yaw`. */
  private fragments(x: number, z: number, yaw: number, count: number): void {
    const bx = -Math.cos(yaw);
    const bz = Math.sin(yaw);
    for (let n = 0; n < count; n++) {
      const i = this.chunk(x + bx * 0.25, 0.4, z + bz * 0.25, 0, 0.045 + 0.04 * this.rand());
      const out = 0.8 + 0.8 * this.rand();
      this.solids.vx[i] = bx * out + this.spread(0.5);
      this.solids.vy[i] = 2 + 1.2 * this.rand();
      this.solids.vz[i] = bz * out + this.spread(0.5);
    }
  }

  /** Storm wind: streaks swept diagonally across the map, each starting over ground in `seen`. */
  private blow(s: Sim, seen: Uint8Array, dt: number): void {
    const { storm } = this.frame;
    if (storm <= 0) return;
    const { w, h } = s.grid;
    this.windOwed += WIND_RATE * storm * dt;
    for (; this.windOwed >= 1; this.windOwed--) {
      for (let n = 0; n < WIND_TRIES; n++) {
        const x = this.rand() * w;
        const y = this.rand() * h;
        if (!seen[s.grid.idx(Math.floor(x), Math.floor(y))]) continue;
        const i = this.motes.spawn(WIND_STREAK, x - w / 2, 0.5 + 2.2 * this.rand(), y - h / 2, 0.9 + 0.7 * this.rand());
        const pace = (5 + 4 * this.rand()) * (0.6 + 0.4 * storm);
        this.motes.vx[i] = pace * 0.83;
        this.motes.vy[i] = -0.15;
        this.motes.vz[i] = pace * 0.55;
        this.motes.size[i] = 0.9 + 0.9 * this.rand();
        break;
      }
    }
  }

  private chunk(x: number, y: number, z: number, floor: number, size: number): number {
    const i = this.solids.spawn(ROCK_CHUNK, x, y, z, 1.3 + 0.7 * this.rand());
    this.solids.vx[i] = this.spread(0.3);
    this.solids.vz[i] = this.spread(0.3);
    this.solids.spin[i] = this.spread(9);
    this.solids.angle[i] = this.rand() * Math.PI * 2;
    this.solids.floor[i] = floor;
    this.solids.size[i] = size;
    return i;
  }

  private stepMech(agent: ProjectedAgent, at: number, dt: number, speed: number, s: Sim, seen: Uint8Array): void {
    let m = this.entries.get(agent.id);
    if (!m) {
      m = {
        drawn: -1, x: 0, z: 0, yaw: 0, rest: 0, way: 0, turn: 0, trod: 0, dustWait: 0, drive: { x: 0, v: 0 },
        pitch: { x: 0, v: 0 }, roll: { x: 0, v: 0 }, heave: { x: 0, v: 0 },
      };
      this.entries.set(agent.id, m);
    }
    if (m.drawn !== this.frameNo - 1) {
      m.rest = m.way = m.turn = m.trod = m.dustWait = m.drive.x = m.drive.v = 0;
      m.pitch.x = m.pitch.v = m.roll.x = m.roll.v = m.heave.x = m.heave.v = 0;
    } else if (dt > 0) {
      const dx = agent.wx - m.x;
      const dz = agent.wz - m.z;
      if (dx || dz) {
        m.rest = 0;
        m.way = dx * Math.cos(agent.yaw) - dz * Math.sin(agent.yaw) >= 0 ? 1 : -1;
      } else {
        m.rest += dt;
        if (m.rest > Math.max(MIN_REST_S, STRIDE_REST_S / speed)) m.way = 0;
      }
      stepSpring(m.drive, m.way, DRIVE_OMEGA, dt);
      // Not scaled by run speed: a turn then leans a mech by its angle, however few frames it takes.
      m.turn += (wrapAngle(agent.yaw - m.yaw) / dt - m.turn) * (1 - Math.exp(-TURN_FOLLOW * dt));
      stepSpring(m.pitch, -clamp(m.drive.x * 0.05 + m.drive.v * 0.03, MAX_LEAN), SUSPENSION_OMEGA, dt);
      stepSpring(m.roll, -clamp(m.turn * 0.05, MAX_BANK), SUSPENSION_OMEGA, dt);
      stepSpring(m.heave, -Math.min(MAX_SQUAT, Math.max(0, -m.drive.v * Math.sign(m.drive.x)) * 0.03), SUSPENSION_OMEGA, dt);
      if (agent.role === 'hauler' || agent.role === 'digger') {
        m.trod += Math.hypot(dx, dz);
        m.dustWait += dt;
        if (m.trod >= DUST_STRIDE && m.dustWait >= DUST_WAIT_S) {
          m.trod = m.dustWait = 0;
          const cell = s.grid.idx(Math.floor(agent.wx + s.grid.w / 2), Math.floor(agent.wz + s.grid.h / 2));
          if (seen[cell]) this.puff(agent.wx - Math.cos(agent.yaw) * 0.3, 0, agent.wz + Math.sin(agent.yaw) * 0.3, 0.2);
        }
      }
    }
    m.drawn = this.frameNo;
    m.x = agent.wx;
    m.z = agent.wz;
    m.yaw = agent.yaw;
    this.suspension[at] = m.pitch.x;
    this.suspension[at + 1] = m.roll.x;
    this.suspension[at + 2] = m.heave.x;
  }
}
