import { DIRS, TPS, coverBlown, hidden, huntedCoat, misled } from '../sim';
import type { Agent, AgentState, Role, Sim } from '../sim';
import type { Speed } from '../game/frame';

export const MAX_DRAW_MS = 100;
const TAU = Math.PI * 2;
export const DEFAULT_HAULER_RADIUS = 0.34;
const BLOCKED_THRESHOLD = 8;
/** A guard's sighting this many ticks old still counts as this moment, as in 2D. */
const SIGHT_TICKS = 2;

/** What a forger is about (Lure): looking for a trail, closing on one it smelled, or laying a false branch. */
export type ForgePhase = 'prowl' | 'stalk' | 'lay';

function forgePhase(a: Agent): ForgePhase | null {
  if (a.role !== 'forger') return null;
  return a.state === 'recruit' ? 'lay' : a.state === 'seek' ? 'stalk' : 'prowl';
}

/** A hauler that was following a trail has just come to the end of a forged one (Lure). */
export const forgedTrailEnded = (a: Agent, wasOnTrail: boolean) => wasOnTrail && !a.onTrail && misled(a);

/** Palette tokens required to color 3D Agents, payloads, and ground status rings. */
export interface AgentPalette {
  scout: string;
  hauler: string;
  beacon: string;
  digger: string;
  guard: string;
  forger: string;
  ore: string;
  rubble: string;
  trail: string;
  danger: string;
  lead: string;
  fleetB: string;
  types: string[];
}

export interface AgentMirrorUpdateOptions {
  /** Frame delta time in milliseconds. */
  dtMs: number;
  speed: Speed;
  running: boolean;
  viewFleet: number | null;
}

/** Pooled per-Agent 3D pose & visual state record (mutated in place to avoid hot-loop allocations). */
export interface ProjectedAgent {
  id: number;
  role: Role;
  fleet: number;
  opponent: boolean;
  /** World X on the centered 3D ground plane. */
  wx: number;
  /** World Z on the centered 3D ground plane. */
  wz: number;
  /** Y-axis rotation in radians (+X east = 0, +Z south = -PI/2). */
  yaw: number;
  /** Radial scale factor for Haulers (gene-scaled or default 0.34). */
  radiusScale: number;
  /** Primary body color CSS hex string. */
  color: string;
  /** Optional secondary color for the role's rig/core (e.g., a forger's victim fleet trail color). */
  rigColor: string | null;
  carryingOre: boolean;
  carryingRubble: boolean;
  plantedBeacon: boolean;
  /** Lure: what a forger is about, or null for every other role. */
  forgePhase: ForgePhase | null;
  /** Seconds a forger has been about it, or a hauler has been misled. Infinity when it began unseen by the mirror. */
  phaseAge: number;
  /** Turn from a stalking forger's heading to the trail cell it has picked, in radians. */
  aim: number;
  /** Share of a false trail still to lay, 0..1. */
  trailLeft: number;
  /** World position of the fork a false trail branches from, while the forger lays it and the fork is on seen ground. */
  fork: { wx: number; wz: number; shown: boolean };
  misled: boolean;
  /** Seconds since this hauler came to the end of a forged trail, or Infinity. */
  deadEndAge: number;
  /** This hauler trusts no trail for now, after one led it to nothing (`Config.doubt`). */
  doubting: boolean;
  /** Camouflage: a hauler's coat (1 dark, 0 pale) or null when uncoated. */
  coat: 0 | 1 | null;
  /** Camouflage: true while a coated hauler matches the ground and no guard hunting its coat sees it. */
  hidden: boolean;
  /** Camouflage: true while a guard hunting this hauler's coat has it in sight. */
  coverBlown: boolean;
  /** Camouflage: the coat a Rival guard holds a search image of, or null. */
  huntedCoat: 0 | 1 | null;
  /** Share of that search image's time left, 0..1. */
  huntLeft: number;
  fleetRing: boolean;
  blockedRing: boolean;
  state: AgentState;
  blocked: number;
  hurt: number;
  worker: boolean;
}

export interface AgentFrameSnapshot {
  /** Reusable pool of visible projected agents (valid indices: 0 .. count - 1). */
  agents: readonly ProjectedAgent[];
  count: number;
  /**
   * Camouflage: packed [guard x, z, hauler x, z, ...] from each Rival guard in view to each player hauler it saw this
   * moment, between the poses drawn, so the lines glide with both ends.
   */
  sightLines: Float32Array;
  sightLineCount: number;
  /** Ambient animation clock in seconds (rotates planted Beacon halos; freezes when paused). */
  ambientTime: number;
  /** Number of live agent entries currently stored in the Read-Only Mirror. */
  mirrorSize: number;
}

interface MirrorEntry {
  prevX: number;
  prevY: number;
  currX: number;
  currY: number;
  prevYaw: number;
  currYaw: number;
  seenTick: number;
  /** Lure: what the Agent was about at the last tick, and when on the ambient clock that, and its last dead end, began. */
  phase: ForgePhase | 'misled' | null;
  phaseAt: number;
  onTrail: boolean;
  deadEndAt: number;
}

/** Returns true for fast speeds (64x, Max) that snap Agent poses and throttle redraws. */
export function isSnappedSpeed(speed: Speed): speed is 64 | 'max' {
  return speed === 64 || speed === 'max';
}

/** Convert a Sim 8-way heading index into a Three.js Y-rotation angle (+X east = 0, +Z south = -PI/2). */
export function headingToYaw(heading: number): number {
  const dir = DIRS[heading];
  if (!dir) return 0;
  return Math.atan2(-dir[1], dir[0]);
}

/** The same angle in -PI..PI: for a difference of two angles, the shortest signed turn. */
export function wrapAngle(rad: number): number {
  const a = rad % TAU;
  return a > Math.PI ? a - TAU : a < -Math.PI ? a + TAU : a;
}

/** Shortest-arc angular interpolation from angle `a` to angle `b` by factor `t` in [0, 1]. */
export function lerpAngle(a: number, b: number, t: number): number {
  return a + wrapAngle(b - a) * t;
}

function haulerColor(a: Agent, p: AgentPalette): string {
  if (a.gene !== null && p.types[a.gene]) return p.types[a.gene];
  return a.lead && !a.carry ? p.lead : p.hauler;
}

function bodyColor(a: Agent, opponent: boolean, p: AgentPalette): string {
  if (opponent) return p.danger;
  if (a.role === 'hauler') return haulerColor(a, p);
  return p[a.role];
}

function forgerMimicColor(s: Sim, a: Agent, p: AgentPalette): string | null {
  if (a.role !== 'forger') return null;
  const victim = a.forge?.victim ?? 0;
  return s.fleets[victim]?.opponent ? p.danger : victim > 0 ? p.fleetB : p.trail;
}

function haulerRadiusScale(a: Agent): number {
  return a.role === 'hauler' && a.gene !== null ? 0.26 + 0.05 * a.gene : DEFAULT_HAULER_RADIUS;
}

/**
 * Strictly Read-Only Mirror of Sim Agents for 3D rendering.
 * Never mutates `Sim` or any `Agent` field (including `a.rx` / `a.ry`).
 */
export class AgentMirror3D {
  private sim: Sim | null = null;
  private lastTick = -1;
  private tickElapsedMs = 0;
  private ambientTime = 0;
  private entries = new Map<number, MirrorEntry>();
  private pool: ProjectedAgent[] = [];
  private sightLines = new Float32Array(0);
  /** Pool index of each Agent projected this frame, on camouflage missions. */
  private slots = new Map<number, number>();

  reset(): void {
    this.sim = null;
    this.lastTick = -1;
    this.tickElapsedMs = 0;
    this.ambientTime = 0;
    this.entries.clear();
  }

  /** Rival guards' sight lines, once every Agent has its pose. Returns how many. */
  private projectSightLines(s: Sim, count: number): number {
    if (!s.level.camo) return 0;
    this.slots.clear();
    for (let i = 0; i < count; i++) this.slots.set(this.pool[i].id, i);
    let o = 0;
    for (let i = 0; i < count; i++) {
      const guard = this.pool[i];
      if (guard.role !== 'guard' || !guard.opponent) continue;
      for (const [id, rep] of s.byId.get(guard.id)?.mind.intruders ?? []) {
        if (rep.hop || s.tick - rep.t > SIGHT_TICKS || s.byId.get(id)?.fleet !== 0) continue;
        const at = this.slots.get(id);
        if (o + 4 > this.sightLines.length) {
          const next = new Float32Array(Math.max(64, this.sightLines.length * 2));
          next.set(this.sightLines);
          this.sightLines = next;
        }
        this.sightLines[o++] = guard.wx;
        this.sightLines[o++] = guard.wz;
        // A hauler this view does not draw is marked where the guard reported it.
        this.sightLines[o++] = at === undefined ? rep.x + 0.5 - s.grid.w / 2 : this.pool[at].wx;
        this.sightLines[o++] = at === undefined ? rep.y + 0.5 - s.grid.h / 2 : this.pool[at].wz;
      }
    }
    return o / 4;
  }

  private syncTick(s: Sim, resetAll: boolean, snapPrevToCurr: boolean): void {
    if (resetAll) {
      this.entries.clear();
      this.tickElapsedMs = 0;
      this.ambientTime = 0;
    } else {
      this.tickElapsedMs = 0;
    }
    this.sim = s;
    this.lastTick = s.tick;

    const tick = s.tick;
    for (let i = 0; i < s.agents.length; i++) {
      const a = s.agents[i];
      const yaw = headingToYaw(a.heading);
      const existing = this.entries.get(a.id);
      if (existing) {
        if (snapPrevToCurr) {
          existing.prevX = a.x;
          existing.prevY = a.y;
          existing.prevYaw = yaw;
        } else {
          existing.prevX = existing.currX;
          existing.prevY = existing.currY;
          existing.prevYaw = existing.currYaw;
        }
        existing.currX = a.x;
        existing.currY = a.y;
        existing.currYaw = yaw;
        existing.seenTick = tick;
        const phase = forgePhase(a) ?? (misled(a) ? 'misled' : null);
        if (phase !== existing.phase) {
          existing.phase = phase;
          existing.phaseAt = snapPrevToCurr ? -Infinity : this.ambientTime;
        }
        if (!snapPrevToCurr && forgedTrailEnded(a, existing.onTrail)) existing.deadEndAt = this.ambientTime;
        existing.onTrail = a.onTrail;
      } else {
        this.entries.set(a.id, {
          prevX: a.x,
          prevY: a.y,
          currX: a.x,
          currY: a.y,
          prevYaw: yaw,
          currYaw: yaw,
          seenTick: tick,
          phase: forgePhase(a) ?? (misled(a) ? 'misled' : null),
          phaseAt: -Infinity,
          onTrail: a.onTrail,
          deadEndAt: -Infinity,
        });
      }
    }

    if (!resetAll && this.entries.size > s.agents.length) {
      for (const [id, entry] of this.entries) {
        if (entry.seenTick !== tick) {
          this.entries.delete(id);
        }
      }
    }
  }

  update(s: Sim, palette: AgentPalette, options: AgentMirrorUpdateOptions): AgentFrameSnapshot {
    const { dtMs, speed, running, viewFleet } = options;
    const snapped = isSnappedSpeed(speed);
    const simChanged = s !== this.sim;
    if (simChanged) {
      this.syncTick(s, true, true);
    } else if (s.tick !== this.lastTick) {
      this.syncTick(s, false, snapped);
    }

    const active = running && !s.over;
    const safeDtMs = Math.max(0, dtMs);

    let alpha = 1;
    if (snapped) {
      alpha = 1;
      // Keep tickElapsedMs saturated so switching down to 1x-16x before the next tick never rewinds.
      this.tickElapsedMs = Number.POSITIVE_INFINITY;
      if (active) {
        this.ambientTime += safeDtMs / 1000;
      }
    } else {
      const tickDurationMs = 1000 / (TPS * speed);
      if (active) {
        this.tickElapsedMs = Math.min(tickDurationMs, this.tickElapsedMs + safeDtMs);
        this.ambientTime += safeDtMs / 1000;
      }
      alpha = tickDurationMs > 0 ? Math.min(1, this.tickElapsedMs / tickDurationMs) : 1;
    }

    const vf = viewFleet != null && viewFleet >= 0 && viewFleet < s.fleets.length ? viewFleet : null;
    const seen = vf == null ? s.shown : s.fleets[vf].seen;
    const halfW = s.grid.w / 2;
    const halfH = s.grid.h / 2;
    const w = s.grid.w;

    let count = 0;
    for (let i = 0; i < s.agents.length; i++) {
      const a = s.agents[i];
      const opponent = Boolean(s.fleets[a.fleet]?.opponent);
      const cellIdx = a.y * w + a.x;

      if (opponent) {
        if (!seen[cellIdx]) continue;
      } else if (vf != null && a.fleet !== vf && !seen[cellIdx]) {
        continue;
      }

      const entry = this.entries.get(a.id);
      const gx = entry ? entry.prevX + (entry.currX - entry.prevX) * alpha : a.x;
      const gy = entry ? entry.prevY + (entry.currY - entry.prevY) * alpha : a.y;
      const yaw = entry ? lerpAngle(entry.prevYaw, entry.currYaw, alpha) : headingToYaw(a.heading);

      let slot = this.pool[count];
      if (!slot) {
        slot = {
          id: 0,
          role: 'hauler',
          fleet: 0,
          opponent: false,
          wx: 0,
          wz: 0,
          yaw: 0,
          radiusScale: DEFAULT_HAULER_RADIUS,
          color: palette.hauler,
          rigColor: null,
          carryingOre: false,
          carryingRubble: false,
          plantedBeacon: false,
          forgePhase: null,
          phaseAge: Infinity,
          aim: 0,
          trailLeft: 0,
          fork: { wx: 0, wz: 0, shown: false },
          misled: false,
          deadEndAge: Infinity,
          doubting: false,
          coat: null,
          hidden: false,
          coverBlown: false,
          huntedCoat: null,
          huntLeft: 0,
          fleetRing: false,
          blockedRing: false,
          state: 'seek',
          blocked: 0,
          hurt: 0,
          worker: false,
        };
        this.pool.push(slot);
      }

      slot.id = a.id;
      slot.role = a.role;
      slot.fleet = a.fleet;
      slot.opponent = opponent;
      slot.wx = gx + 0.5 - halfW;
      slot.wz = gy + 0.5 - halfH;
      slot.yaw = yaw;
      slot.radiusScale = haulerRadiusScale(a);
      slot.color = bodyColor(a, opponent, palette);
      slot.rigColor = forgerMimicColor(s, a, palette);
      slot.carryingOre = a.carry > 0;
      slot.carryingRubble = a.load > 0;
      slot.plantedBeacon = a.role === 'beacon' && a.state === 'planted';
      const phase = forgePhase(a);
      slot.forgePhase = phase;
      slot.phaseAge = entry ? this.ambientTime - entry.phaseAt : Infinity;
      slot.aim = phase === 'stalk' && a.goal >= 0
        ? wrapAngle(Math.atan2(a.y - Math.floor(a.goal / w), (a.goal % w) - a.x) - yaw)
        : 0;
      slot.trailLeft = phase === 'lay' && a.forge && s.level.lure ? Math.min(1, a.forge.left / s.level.lure.length[1]) : 0;
      const fork = phase === 'lay' && a.forge ? a.forge.fork : -1;
      slot.fork.shown = fork >= 0 && Boolean(seen[fork]);
      if (slot.fork.shown) {
        slot.fork.wx = (fork % w) + 0.5 - halfW;
        slot.fork.wz = Math.floor(fork / w) + 0.5 - halfH;
      }
      slot.deadEndAge = entry ? this.ambientTime - entry.deadEndAt : Infinity;
      slot.doubting = a.role === 'hauler' && !opponent && !a.carry && !a.target && s.tick < a.doubtUntil;
      slot.misled = !opponent && misled(a);
      slot.coat = !opponent ? a.coat : null;
      const blown = !opponent && a.coat !== null && coverBlown(s, a);
      slot.coverBlown = blown;
      slot.hidden = !opponent && a.coat !== null && !blown && hidden(s, a);
      const hunted = opponent && s.level.camo && a.role === 'guard' ? huntedCoat(s, a) : null;
      slot.huntedCoat = hunted;
      slot.huntLeft = hunted !== null && a.image && s.level.camo
        ? Math.min(1, (a.image.until - s.tick) / (s.level.camo.image * TPS))
        : 0;
      slot.fleetRing = !opponent && a.fleet > 0;
      slot.blockedRing = !opponent && a.blocked >= BLOCKED_THRESHOLD;
      slot.state = a.state;
      slot.blocked = a.blocked;
      slot.hurt = a.hurt;
      slot.worker = a.worker;
      count++;
    }

    const sightLineCount = this.projectSightLines(s, count);
    return {
      agents: this.pool,
      count,
      sightLines: this.sightLines,
      sightLineCount,
      ambientTime: this.ambientTime,
      mirrorSize: this.entries.size,
    };
  }
}

export interface FrameThrottleState {
  nowMs: number;
  speed: Speed;
  sim: Sim;
  viewFleet: number | null;
  selectedId: number | null;
}

export interface FrameThrottleCheck extends FrameThrottleState {
  running: boolean;
  cameraDirty: boolean;
}

/**
 * Redraw throttle for the 3D loop: at 64x and Max (while running), limits redraws to MAX_DRAW_MS
 * unless the camera, selection, View Fleet, or Sim identity changed, or the last draw was at 1x-16x.
 */
export class FrameThrottle3D {
  private lastDrawAt = -Infinity;
  private lastSnapped = false;
  private lastSim: Sim | null = null;
  private lastViewFleet: number | null = null;
  private lastSelectedId: number | null = null;

  shouldDraw(check: FrameThrottleCheck): boolean {
    if (!check.running || !isSnappedSpeed(check.speed)) return true;
    if (check.cameraDirty || !this.lastSnapped) return true;
    if (
      check.sim !== this.lastSim ||
      check.viewFleet !== this.lastViewFleet ||
      check.selectedId !== this.lastSelectedId
    ) {
      return true;
    }
    return check.nowMs - this.lastDrawAt >= MAX_DRAW_MS;
  }

  markDrawn(state: FrameThrottleState): void {
    this.lastDrawAt = state.nowMs;
    this.lastSnapped = isSnappedSpeed(state.speed);
    this.lastSim = state.sim;
    this.lastViewFleet = state.viewFleet;
    this.lastSelectedId = state.selectedId;
  }

  reset(): void {
    this.lastDrawAt = -Infinity;
    this.lastSim = null;
  }
}
