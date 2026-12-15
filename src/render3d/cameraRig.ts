import type { ProjectedAgent } from './agentMirror';
import {
  CHASE_DISTANCE,
  ChaseCamera3D,
  followDistance3d,
  resolveCameraMode,
  stepCameraTransition,
  stepFollowCamera3d,
} from './interaction';
import type { FollowMode } from './interaction';
import { clampWithCloseLimit, distanceBounds3d } from './sceneController';
import type { Camera3DPose, GridSize } from './sceneController';

/** How near a followed distance gets to its resting one before it counts as settled, in cells. */
const SETTLED_EPS = 0.05;

export interface RigView {
  width: number;
  height: number;
  grid: GridSize;
}

export interface RigFollowState {
  diorama: boolean;
  follow: boolean;
  followMode: FollowMode;
  /** The followed Agent in the Read-Only Mirror, or null if it despawned or is out of the View Fleet's sight. */
  target: Pick<ProjectedAgent, 'id' | 'wx' | 'wz' | 'yaw'> | null;
  /** False while the player holds the view with a pointer, which leaves its angles to them. */
  steer: boolean;
}

/**
 * Decides what moves the 3D camera: the player, a damped one-off glide, Orbit Follow or the Chase Cam. Pure state,
 * stepped once a frame; the WebGL shell applies the poses it returns.
 */
export class CameraRig3D {
  private mode: 'free' | FollowMode = 'free';
  private following = false;
  /** Follow easing the orbit distance to its own: only inward when Follow starts, either way after a Chase ride. */
  private settling: 'in' | 'both' | null;
  private glide: Camera3DPose | null = null;
  private readonly chase = new ChaseCamera3D();

  constructor(startFollowing: boolean) {
    this.following = startFollowing;
    this.settling = startFollowing ? 'in' : null;
  }

  /** True while the rig itself is changing the zoom, rather than the player. */
  get moving(): boolean {
    return this.settling != null || this.glide != null;
  }

  /** Where the camera will come to rest: the end of a glide, or where it already is. */
  destination(pose: Camera3DPose): Camera3DPose {
    return this.glide ?? pose;
  }

  /** The player moved the camera by hand: stop easing and leave it to them. */
  takeOver(): void {
    this.settling = null;
    this.glide = null;
  }

  glideTo(goal: Camera3DPose): void {
    this.settling = null;
    this.glide = goal;
  }

  /** End a glide now, returning its goal, or null if there was none. */
  land(): Camera3DPose | null {
    const goal = this.glide;
    this.glide = null;
    return goal;
  }

  resize(view: RigView): void {
    if (this.glide) this.glide = clampWithCloseLimit(this.glide, view.width, view.height, view.grid);
  }

  /**
   * How close the player may zoom. The Chase Cam rides closer than the map's limit; once it ends, the player keeps
   * the distance they are at and can only move out from there, so the view never jumps.
   */
  closestDistance(distance: number, view: RigView): number {
    const { minDistance } = distanceBounds3d(view.width, view.height, view.grid);
    return Math.min(minDistance, this.mode === 'chase' ? CHASE_DISTANCE : distance);
  }

  /** A zoom button. Returns the new pose, or null when it only changed where a glide is heading. */
  zoomBy(pose: Camera3DPose, factor: number, view: RigView): Camera3DPose | null {
    this.settling = null;
    const from = this.destination(pose);
    const { minDistance, maxDistance } = distanceBounds3d(view.width, view.height, view.grid);
    const distance = Math.min(maxDistance, Math.max(Math.min(minDistance, from.distance), from.distance / factor));
    const next = { ...from, distance };
    if (!this.glide) return next;
    this.glide = next;
    return null;
  }

  /** Note whether Follow is on, every frame. Returns true when it has just started, which calls for a redraw. */
  syncFollow(follow: boolean): boolean {
    if (follow === this.following) return false;
    this.following = follow;
    this.settling = follow ? 'in' : null;
    if (follow) this.glide = null;
    return follow;
  }

  /** One frame of a glide, or null when there is none to make. */
  stepGlide(pose: Camera3DPose, dtSec: number): Camera3DPose | null {
    if (!this.glide || this.following) return null;
    const next = stepCameraTransition(pose, this.glide, dtSec);
    if (next === this.glide) this.glide = null;
    return next;
  }

  /** One frame of Follow, in whichever mode applies, or null when the camera is free or has no Agent to follow. */
  stepFollow(pose: Camera3DPose, state: RigFollowState, view: RigView, dtSec: number): Camera3DPose | null {
    const { target } = state;
    const mode = resolveCameraMode({ ...state, hasTarget: target != null });
    if (mode !== this.mode) {
      if (mode === 'chase' || (this.mode === 'chase' && mode === 'orbit')) this.settling = 'both';
      this.mode = mode;
      this.chase.reset();
    }
    if (mode === 'free') return null;
    if (!target) {
      this.settling = null;
      return null;
    }

    let next: Camera3DPose;
    let restDistance: number;
    if (mode === 'chase') {
      next = this.chase.step(pose, target, { ...view, dtSec, steer: state.steer, zoom: this.settling != null });
      restDistance = CHASE_DISTANCE;
    } else {
      next = stepFollowCamera3d(pose, target, {
        ...view,
        dtSec,
        zoomIn: this.settling != null,
        zoomOut: this.settling === 'both',
      });
      restDistance = followDistance3d(view.width, view.height, view.grid);
    }
    const short = this.settling === 'in' && next.distance < restDistance;
    if (short || Math.abs(next.distance - restDistance) <= SETTLED_EPS) this.settling = null;
    return next;
  }
}
