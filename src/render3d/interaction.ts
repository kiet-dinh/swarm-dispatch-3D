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

export interface SelectionPalette {
  ink: string;
  radio: string;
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
  target: { x: number; z: number } | null;
  ringColor: string;
  visionColor: string;
  radioColor: string;
  targetColor: string;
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
  palette: SelectionPalette,
  cellPx: number,
): SelectionOverlayState | null {
  if (selectedId == null) return null;
  const sel = s.byId.get(selectedId);
  if (!sel) return null;
  const projected = findProjectedAgent(snapshot, selectedId);
  if (!projected) return null;

  const radioRadius = cfgOf(s, sel).comm === 'radio' ? reach(s, sel) : null;
  const target = sel.target ? cellToWorld(sel.target.x + 0.5, sel.target.y + 0.5, s.grid) : null;

  return {
    agentId: sel.id,
    wx: projected.wx,
    wz: projected.wz,
    ringRadius: Math.max(0.7, 6 / Math.max(cellPx, 1e-6)),
    visionRadius: vision(sel),
    radioRadius,
    target,
    ringColor: palette.ink,
    visionColor: palette.ink,
    radioColor: palette.radio,
    targetColor: palette.ink,
  };
}

export interface FollowStepOptions {
  dtSec: number;
  width: number;
  height: number;
  grid: GridSize;
  /** When true, also ease orbit distance down toward the tactical follow distance if currently further out. */
  zoomIn?: boolean;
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
  const { dtSec, width, height, grid, zoomIn = false, fovDeg = CAMERA_FOV_DEG } = options;
  if (dtSec <= 0) return pose;

  const alpha = 1 - Math.exp(-FOLLOW_SMOOTH_RATE * dtSec);
  const targetX = pose.targetX + (target.wx - pose.targetX) * alpha;
  const targetZ = pose.targetZ + (target.wz - pose.targetZ) * alpha;

  let distance = pose.distance;
  if (zoomIn) {
    const followDist = followDistance3d(width, height, grid, fovDeg);
    if (distance > followDist) {
      distance += (followDist - distance) * alpha;
    }
  }

  return clampCamera3d(
    { targetX, targetZ, distance, polar: pose.polar, azimuth: pose.azimuth },
    width,
    height,
    grid,
    fovDeg,
  );
}
