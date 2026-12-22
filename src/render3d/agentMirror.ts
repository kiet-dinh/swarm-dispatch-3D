import { DIRS, TPS, coverBlown, hidden, misled } from '../sim';
import type { Agent, AgentState, Role, Sim } from '../sim';
import type { Speed } from '../game/frame';

export const MAX_DRAW_MS = 100;
const TAU = Math.PI * 2;
export const DEFAULT_HAULER_RADIUS = 0.34;
const BLOCKED_THRESHOLD = 8;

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
  coatPale: string;
  coatDark: string;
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
  forging: boolean;
  misled: boolean;
  /** Camouflage: a hauler's coat (1 dark, 0 pale) or null when uncoated. */
  coat: 0 | 1 | null;
  /** Camouflage: true while a coated hauler matches the ground and no guard hunting its coat sees it. */
  hidden: boolean;
  /** Camouflage: true while a guard hunting this hauler's coat has it in sight. */
  coverBlown: boolean;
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

  reset(): void {
    this.sim = null;
    this.lastTick = -1;
    this.tickElapsedMs = 0;
    this.ambientTime = 0;
    this.entries.clear();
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
      } else {
        this.entries.set(a.id, {
          prevX: a.x,
          prevY: a.y,
          currX: a.x,
          currY: a.y,
          prevYaw: yaw,
          currYaw: yaw,
          seenTick: tick,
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
          forging: false,
          misled: false,
          coat: null,
          hidden: false,
          coverBlown: false,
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
      slot.forging = a.role === 'forger' && Boolean(a.forge && a.forge.left > 0);
      slot.misled = !opponent && misled(a);
      slot.coat = !opponent ? a.coat : null;
      const blown = !opponent && a.coat !== null && coverBlown(s, a);
      slot.coverBlown = blown;
      slot.hidden = !opponent && a.coat !== null && !blown && hidden(s, a);
      slot.fleetRing = !opponent && a.fleet > 0;
      slot.blockedRing = !opponent && a.blocked >= BLOCKED_THRESHOLD;
      slot.state = a.state;
      slot.blocked = a.blocked;
      slot.hurt = a.hurt;
      slot.worker = a.worker;
      count++;
    }

    return {
      agents: this.pool,
      count,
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
