import { cfgOf, reach, vision } from '../sim';
import type { Sim } from '../sim';
import type { AgentFrameSnapshot, ProjectedAgent } from './agentMirror';
import {
  CAMERA_FOV_DEG,
  cellToWorld,
  clampCamera3d,
  distanceBounds3d,
  fitDistance3d,
} from './sceneController';
import type { Camera3DPose, GridSize } from './sceneController';

/** Maximum pointer travel in CSS pixels between pointerdown and pointerup that still counts as a click. */
export const CLICK_DRAG_PX = 4;
/** Tactical zoom multiplier matching 2D Follow mode. */
export const FOLLOW_ZOOM = 2.5;
/** Exponential smoothing rate (per second) for 3D Follow camera tracking. */
const FOLLOW_SMOOTH_RATE = 10;

/** Chase Cam orbit distance in cells: at its tilt, about 6.5 cells behind the Agent along the ground. */
export const CHASE_DISTANCE = 8;
const CHASE_POLAR = (55 * Math.PI) / 180;
/** Critically damped turn rate (per second): slow enough that 90 degree grid turns stay comfortable. */
const CHASE_TURN_RATE = 2;
/** Exponential smoothing rate (per second) for the Chase Cam's position, tilt and distance. */
const CHASE_SMOOTH_RATE = 4;
/** The furthest the Chase Cam may trail the Agent's own position once it has caught up, in cells. */
const CHASE_MAX_LAG = 1.5;

/** Exponential smoothing rate (per second) for one-off camera moves: Fit and minimap jumps. */
const TRANSITION_RATE = 6;
/** How close, in cells and in radians, a one-off move gets before it lands on its goal. */
const TRANSITION_EPS = 0.05;
const TRANSITION_EPS_RAD = 0.002;

/** How Follow frames the Agent in Diorama 3D; Tactical 3D always orbits. */
export type FollowMode = 'orbit' | 'chase';

/** Ground-plane world coordinates (y = 0, centered on the map grid). */
export interface WorldPoint2D {
  wx: number;
  wz: number;
}

export interface HybridPickParams {
  /** Agent ID from a direct 3D Agent mesh raycast hit, or null if no mesh was hit. */
  directHitAgentId: number | null;
  /** Pointer ray intersection with the ground plane (y = 0), or null if the ray missed the plane. */
  groundHit: WorldPoint2D | null;
  /** Visible Read-Only Mirror snapshot (already filtered by active View Fleet Visibility). */
  snapshot: Pick<AgentFrameSnapshot, 'agents' | 'count'>;
  /** Approximate CSS pixels per grid cell at the current 3D zoom level. */
  cellPx: number;
}

export interface SelectionOverlayState {
  agentId: number;
  wx: number;
  wz: number;
  ringRadius: number;
  visionRadius: number;
  /** Radio-reach radius in cells when the Agent's Fleet has radio enabled, otherwise null. */
  radioRadius: number | null;
  /** Centered 3D world position of the Agent's active Ore deposit target, or null. */
  target: WorldPoint2D | null;
}

/** Selection and hover ring radius in cells, never under 6 px on screen. */
function ringRadius(cellPx: number): number {
  return Math.max(0.7, 6 / Math.max(cellPx, 1e-6));
}

/** Look up a visible Agent in the Read-Only Mirror snapshot by ID. */
export function findProjectedAgent(
  snapshot: Pick<AgentFrameSnapshot, 'agents' | 'count'>,
  agentId: number | null,
): ProjectedAgent | null {
  if (agentId == null) return null;
  for (let i = 0; i < snapshot.count; i++) {
    if (snapshot.agents[i].id === agentId) return snapshot.agents[i];
  }
  return null;
}

/** Returns true when pointer travel (dx, dy) is under the click-vs-drag threshold. */
export function isClickGesture(dx: number, dy: number): boolean {
  return Math.hypot(dx, dy) < CLICK_DRAG_PX;
}

/** 2D-parity generous cell hit radius for ground-plane fallback picking. */
export function pickRadiusCells(cellPx: number): number {
  return Math.max(1.6, 10 / Math.max(cellPx, 1e-6));
}

/**
 * Hybrid 3D click-to-select picking:
 * 1. Prefer a direct 3D Agent mesh hit if that Agent is visible in the Read-Only Mirror snapshot.
 * 2. Otherwise fall back to the ground-plane (y = 0) hit using 2D's generous cell hit radius.
 * 3. Return null on miss so the caller clears selection and disables Follow.
 */
export function pickAgentHybrid(params: HybridPickParams): number | null {
  const { directHitAgentId, groundHit, snapshot, cellPx } = params;

  if (findProjectedAgent(snapshot, directHitAgentId)) {
    return directHitAgentId;
  }

  if (!groundHit) return null;

  let bestId: number | null = null;
  let bestDist = pickRadiusCells(cellPx);
  for (let i = 0; i < snapshot.count; i++) {
    const a = snapshot.agents[i];
    const d = Math.hypot(a.wx - groundHit.wx, a.wz - groundHit.wz);
    if (d < bestDist) {
      bestDist = d;
      bestId = a.id;
    }
  }
  return bestId;
}

/**
 * Compute the 3D selection overlay around the selected Agent's Read-Only Mirror position.
 * Returns null if no Agent is selected, the Agent despawned, or it is hidden outside active View Fleet Visibility.
 */
export function computeSelectionOverlay(
  s: Sim,
  snapshot: Pick<AgentFrameSnapshot, 'agents' | 'count'>,
  selectedId: number | null,
  cellPx: number,
): SelectionOverlayState | null {
  if (selectedId == null) return null;
  const sel = s.byId.get(selectedId);
  if (!sel) return null;
  const projected = findProjectedAgent(snapshot, selectedId);
  if (!projected) return null;

  const radioRadius = cfgOf(s, sel).comm === 'radio' ? reach(s, sel) : null;
  const targetWorld = sel.target ? cellToWorld(sel.target.x + 0.5, sel.target.y + 0.5, s.grid) : null;
  const target: WorldPoint2D | null = targetWorld ? { wx: targetWorld.x, wz: targetWorld.z } : null;

  return {
    agentId: sel.id,
    wx: projected.wx,
    wz: projected.wz,
    ringRadius: ringRadius(cellPx),
    visionRadius: vision(sel),
    radioRadius,
    target,
  };
}

export interface HoverReticle extends WorldPoint2D {
  radius: number;
}

/** The ring under the Agent a click would pick. None for the selected Agent, which already has its own. */
export function computeHoverReticle(
  snapshot: Pick<AgentFrameSnapshot, 'agents' | 'count'>,
  hoveredId: number | null,
  selectedId: number | null,
  cellPx: number,
): HoverReticle | null {
  if (hoveredId === selectedId) return null;
  const a = findProjectedAgent(snapshot, hoveredId);
  return a && { wx: a.wx, wz: a.wz, radius: ringRadius(cellPx) };
}

/**
 * What moves the camera right now. Chase needs Follow, Diorama 3D and an Agent in view; without the last two it
 * falls back to Orbit Follow, keeping the player's Chase choice for when they return.
 */
export function resolveCameraMode(state: {
  diorama: boolean;
  follow: boolean;
  followMode: FollowMode;
  hasTarget: boolean;
}): 'free' | FollowMode {
  if (!state.follow) return 'free';
  return state.followMode === 'chase' && state.diorama && state.hasTarget ? 'chase' : 'orbit';
}

export interface FollowStepOptions {
  dtSec: number;
  width: number;
  height: number;
  grid: GridSize;
  /** When true, also ease orbit distance down toward the tactical follow distance if currently further out. */
  zoomIn?: boolean;
  /** When true, also ease back out to the tactical follow distance if closer, as after a Chase Cam ride. */
  zoomOut?: boolean;
  fovDeg?: number;
}

/** Closer tactical orbit distance corresponding to 2D's FOLLOW_ZOOM, clamped to valid 3D zoom bounds. */
export function followDistance3d(
  width: number,
  height: number,
  grid: GridSize,
  fovDeg = CAMERA_FOV_DEG,
): number {
  const { minDistance, maxDistance } = distanceBounds3d(width, height, grid, fovDeg);
  const desired = fitDistance3d(width, height, grid, fovDeg) / FOLLOW_ZOOM;
  return Math.min(maxDistance, Math.max(minDistance, desired));
}

/**
 * Smoothly advance a 3D camera pose toward a followed Agent's interpolated Read-Only Mirror position.
 * Preserves polar/azimuth orbit angles so the player can freely orbit around the followed Agent.
 */
export function stepFollowCamera3d(
  pose: Camera3DPose,
  target: WorldPoint2D,
  options: FollowStepOptions,
): Camera3DPose {
  const { dtSec, width, height, grid, zoomIn = false, zoomOut = false, fovDeg = CAMERA_FOV_DEG } = options;
  if (dtSec <= 0) return pose;

  const alpha = 1 - Math.exp(-FOLLOW_SMOOTH_RATE * dtSec);
  const targetX = pose.targetX + (target.wx - pose.targetX) * alpha;
  const targetZ = pose.targetZ + (target.wz - pose.targetZ) * alpha;

  let distance = pose.distance;
  if (zoomIn || zoomOut) {
    const followDist = followDistance3d(width, height, grid, fovDeg);
    if (distance > followDist ? zoomIn : zoomOut) {
      distance += (followDist - distance) * alpha;
    }
  }

  return clampAbove(
    { targetX, targetZ, distance, polar: pose.polar, azimuth: pose.azimuth },
    distance,
    width,
    height,
    grid,
    fovDeg,
  );
}

/** `clampCamera3d`, but letting the camera stand as close as `minDistance` where the map's zoom limit is further. */
function clampAbove(
  pose: Camera3DPose,
  minDistance: number,
  width: number,
  height: number,
  grid: GridSize,
  fovDeg = CAMERA_FOV_DEG,
): Camera3DPose {
  const bounded = clampCamera3d(pose, width, height, grid, fovDeg);
  return { ...bounded, distance: Math.min(bounded.distance, Math.max(minDistance, pose.distance)) };
}

/** Ease one frame toward `goal`, turning the short way round. Returns `goal` itself on arrival. */
export function stepCameraTransition(pose: Camera3DPose, goal: Camera3DPose, dtSec: number): Camera3DPose {
  if (dtSec <= 0) return pose;
  const left = Math.exp(-TRANSITION_RATE * dtSec);
  const turn = turnBetween(pose.azimuth, goal.azimuth);
  const next = {
    targetX: goal.targetX + (pose.targetX - goal.targetX) * left,
    targetZ: goal.targetZ + (pose.targetZ - goal.targetZ) * left,
    distance: goal.distance + (pose.distance - goal.distance) * left,
    polar: goal.polar + (pose.polar - goal.polar) * left,
    azimuth: pose.azimuth + turn * (1 - left),
  };
  const arrived =
    Math.hypot(next.targetX - goal.targetX, next.targetZ - goal.targetZ) < TRANSITION_EPS &&
    Math.abs(next.distance - goal.distance) < TRANSITION_EPS &&
    Math.abs(next.polar - goal.polar) < TRANSITION_EPS_RAD &&
    Math.abs(turn * left) < TRANSITION_EPS_RAD;
  return arrived ? goal : next;
}

export interface ChaseStepOptions {
  dtSec: number;
  width: number;
  height: number;
  grid: GridSize;
  /** False while the player is turning the view by hand: the camera keeps its angles and only tracks. */
  steer?: boolean;
  /** False once the player has picked a distance with the wheel or zoom buttons, which is then kept. */
  zoom?: boolean;
}

/** The shortest signed turn from angle `a` to angle `b`, in -PI..PI. */
function turnBetween(a: number, b: number): number {
  const d = b - a;
  return Math.atan2(Math.sin(d), Math.cos(d));
}

/**
 * Ride-along Chase Cam: trails behind the followed Agent's heading at a low tilt. Turns are critically damped, so
 * the view eases into and out of them, and position lag is capped, so a fast Agent at 16x never leaves the frame.
 * Holds only its own damping state; reset it whenever the chase ends.
 */
export class ChaseCamera3D {
  private agentId: number | null = null;
  private turnVelocity = 0;
  /** How far behind the Agent the camera may be right now: the gap when the chase began, closing to CHASE_MAX_LAG. */
  private maxLag = 0;

  reset(): void {
    this.agentId = null;
    this.turnVelocity = 0;
  }

  step(
    pose: Camera3DPose,
    target: Pick<ProjectedAgent, 'id' | 'wx' | 'wz' | 'yaw'>,
    options: ChaseStepOptions,
  ): Camera3DPose {
    const { dtSec, width, height, grid, steer = true, zoom = true } = options;
    if (dtSec <= 0) return pose;

    const gapX = target.wx - pose.targetX;
    const gapZ = target.wz - pose.targetZ;
    const gap = Math.hypot(gapX, gapZ);
    if (target.id !== this.agentId) {
      this.agentId = target.id;
      this.maxLag = gap;
    }
    const decay = Math.exp(-CHASE_SMOOTH_RATE * dtSec);
    this.maxLag = CHASE_MAX_LAG + Math.max(0, this.maxLag - CHASE_MAX_LAG) * decay;
    const left = gap > 0 ? Math.min(decay, this.maxLag / gap) : 0;

    let { polar, azimuth, distance } = pose;
    if (steer) {
      // Yaw 0 faces +X and azimuth 0 stands to the south (+Z), so directly behind is a quarter turn back.
      const offset = -turnBetween(azimuth, target.yaw - Math.PI / 2);
      const pull = (this.turnVelocity + CHASE_TURN_RATE * offset) * dtSec;
      const turnDecay = Math.exp(-CHASE_TURN_RATE * dtSec);
      this.turnVelocity = (this.turnVelocity - CHASE_TURN_RATE * pull) * turnDecay;
      azimuth += (offset + pull) * turnDecay - offset;
      polar = CHASE_POLAR + (polar - CHASE_POLAR) * decay;
    } else {
      this.turnVelocity = 0;
    }
    if (zoom) distance = CHASE_DISTANCE + (distance - CHASE_DISTANCE) * decay;

    // The map's own zoom limit stands further out than the chase distance, so only the other bounds apply.
    return clampAbove(
      { targetX: target.wx - gapX * left, targetZ: target.wz - gapZ * left, distance, polar, azimuth },
      CHASE_DISTANCE,
      width,
      height,
      grid,
    );
  }
}
