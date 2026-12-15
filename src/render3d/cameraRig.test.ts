import { describe, expect, it } from 'vitest';
import { CameraRig3D } from './cameraRig';
import type { RigFollowState } from './cameraRig';
import { applyMinimapJump } from './hudAndLabels';
import { followDistance3d } from './interaction';
import { distanceBounds3d, fitCamera3d } from './sceneController';
import type { Camera3DPose } from './sceneController';

const view = { width: 1000, height: 636, grid: { w: 132, h: 84 } };
const fit = fitCamera3d(view.width, view.height, view.grid);
const followDistance = followDistance3d(view.width, view.height, view.grid);
const agent = { id: 1, wx: 3, wz: -2, yaw: 0 };
const chasing: RigFollowState = { diorama: true, follow: true, followMode: 'chase', target: agent, steer: true };

/** Run the rig's frames, as the render loop does, for `seconds`. */
function run(rig: CameraRig3D, from: Camera3DPose, state: RigFollowState, seconds: number): Camera3DPose {
  let pose = from;
  for (let i = 0; i < Math.round(seconds * 60); i++) {
    rig.syncFollow(state.follow);
    pose = rig.stepGlide(pose, 1 / 60) ?? pose;
    pose = rig.stepFollow(pose, state, view, 1 / 60) ?? pose;
  }
  return pose;
}

describe('CameraRig3D', () => {
  it('rides in Chase, then settles back to the Orbit Follow distance once the player switches', () => {
    const rig = new CameraRig3D(false);
    const ride = run(rig, fit, chasing, 6);
    expect(ride.distance).toBeCloseTo(8, 0);
    expect(rig.moving).toBe(false);
    const orbit = run(rig, ride, { ...chasing, followMode: 'orbit' }, 3);
    expect(orbit.distance).toBeCloseTo(followDistance, 0);
    expect(rig.moving).toBe(false);
  });

  it('still settles when Chase is left early, from further out than Orbit Follow rests', () => {
    const rig = new CameraRig3D(false);
    const early = run(rig, fit, chasing, 0.1);
    expect(early.distance).toBeGreaterThan(followDistance);
    const tactical = run(rig, early, { ...chasing, diorama: false }, 3);
    expect(tactical.distance).toBeCloseTo(followDistance, 0);
    expect(rig.moving).toBe(false);
  });

  it('stays put when the Agent is gone, and rides again when one is back in view', () => {
    const rig = new CameraRig3D(false);
    const ride = run(rig, fit, chasing, 6);
    expect(run(rig, ride, { ...chasing, target: null }, 1)).toEqual(ride);
    expect(rig.moving).toBe(false);
    const other = run(rig, ride, { ...chasing, target: { ...agent, id: 2, wx: 20 } }, 6);
    expect(other.targetX).toBeCloseTo(20, 0);
    expect(other.distance).toBeCloseTo(8, 0);
  });

  it('keeps the camera where a pan left it, with no jump to the zoom limit', () => {
    const rig = new CameraRig3D(false);
    const ride = run(rig, fit, chasing, 6);
    rig.takeOver();
    expect(run(rig, ride, { ...chasing, follow: false }, 1)).toEqual(ride);
    expect(rig.closestDistance(ride.distance, view)).toBeLessThanOrEqual(ride.distance);
    // Back beyond the map's limit, that limit holds again.
    const { minDistance } = distanceBounds3d(view.width, view.height, view.grid);
    expect(rig.closestDistance(60, view)).toBe(minDistance);
  });

  it('zooms out of a Chase ride by one step, not all the way to the zoom limit', () => {
    const rig = new CameraRig3D(false);
    const ride = { ...run(rig, fit, chasing, 6), distance: 8 };
    expect(rig.zoomBy(ride, 1 / 1.5, view)?.distance).toBeCloseTo(12, 6);
    expect(rig.zoomBy(ride, 1.5, view)?.distance).toBe(8);
  });

  it('glides to Fit, retargets it on a zoom button, and lets go when the player takes over', () => {
    const rig = new CameraRig3D(false);
    const free: RigFollowState = { ...chasing, follow: false, target: null };
    const near = { ...fit, targetX: 20, distance: 40 };
    rig.glideTo(fit);
    expect(rig.moving).toBe(true);
    expect(rig.destination(near)).toEqual(fit);
    expect(run(rig, near, free, 3)).toEqual(fit);
    expect(rig.moving).toBe(false);

    rig.glideTo(fit);
    expect(rig.zoomBy(near, 2, view)).toBeNull();
    expect(run(rig, near, free, 3).distance).toBeCloseTo(fit.distance / 2, 6);

    rig.glideTo(fit);
    rig.takeOver();
    expect(run(rig, near, free, 1)).toEqual(near);
  });

  it('lands a glide at once when asked, as on a switch to Tactical 3D', () => {
    const rig = new CameraRig3D(false);
    expect(rig.land()).toBeNull();
    rig.glideTo(fit);
    expect(rig.land()).toEqual(fit);
    expect(rig.moving).toBe(false);
  });

  it('drops a glide when Follow starts', () => {
    const rig = new CameraRig3D(false);
    rig.glideTo({ ...fit, targetX: -50 });
    expect(run(rig, fit, { ...chasing, followMode: 'orbit' }, 3).targetX).toBeCloseTo(3, 1);
  });

  it('keeps a Chase ride distance through a minimap jump', () => {
    const close = { ...fit, distance: 8 };
    const jump = applyMinimapJump(close, { worldX: 10, worldZ: 5 }, view.width, view.height, view.grid);
    expect(jump).toEqual({ ...close, targetX: 10, targetZ: 5 });
  });
});
