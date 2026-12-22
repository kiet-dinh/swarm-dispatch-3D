import { describe, expect, it } from 'vitest';
import { LEVELS, createSim, levelSeed, withDefaults } from '../sim';
import { AgentMirror3D } from './agentMirror';
import type { AgentFrameSnapshot, AgentPalette, ProjectedAgent } from './agentMirror';
import type { Speed } from '../game/frame';
import { AgentAnimation3D } from './agentAnimation';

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
  coatPale: '#ede0c8',
  coatDark: '#3d3733',
};

function agentFrame(patch: Partial<ProjectedAgent> = {}, ambientTime = 0): AgentFrameSnapshot {
  return {
    agents: [{
      id: 1,
      role: 'scout',
      fleet: 0,
      opponent: false,
      wx: 0,
      wz: 0,
      yaw: 0,
      radiusScale: 0.34,
      color: '#fff',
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
      state: 'explore',
      blocked: 0,
      hurt: 0,
      worker: false,
      ...patch,
    }],
    count: 1,
    ambientTime,
    mirrorSize: 1,
  };
}

describe('AgentAnimation3D', () => {
  it('starts visible Agents in a neutral pose without mutating their Sim records', () => {
    const sim = createSim(LEVELS[0], withDefaults(LEVELS[0]), levelSeed(0));
    const before = sim.agents.map((agent) => ({ ...agent }));
    const mirror = new AgentMirror3D();
    const animator = new AgentAnimation3D();

    const mirrorFrame = mirror.update(sim, PALETTE, {
      dtMs: 16,
      speed: 1,
      running: true,
      viewFleet: null,
    });
    const frame = animator.update(mirrorFrame, { speed: 1, running: true });

    expect(frame.count).toBe(sim.agents.length);
    for (let i = 0; i < frame.count; i++) {
      expect(frame.poses[i]).toMatchObject({
        bodyLift: 0,
        bodyPitch: 0,
        bodyRoll: 0,
        rigPitch: 0,
        rigRoll: 0,
        rigYaw: 0,
        payloadLift: 0,
        flash: 0,
      });
    }
    expect(sim.agents.map((agent) => ({ ...agent }))).toEqual(before);
  });

  it('scans with the Scout head during explore, verify, and recruit states', () => {
    for (const state of ['explore', 'verify', 'recruit'] as const) {
      const animator = new AgentAnimation3D();
      animator.update(agentFrame(), { speed: 1, running: true });
      const scanning = animator.update(
        agentFrame({ state }, 0.3),
        { speed: 1, running: true },
      );
      expect(Math.abs(scanning.poses[0].rigYaw)).toBeGreaterThan(0);
      const pose = { ...scanning.poses[0] };
      const later = animator.update(
        agentFrame({ state }, 0.6),
        { speed: 1, running: true },
      );
      expect(later.poses[0].rigYaw).not.toBe(pose.rigYaw);
    }
  });

  it('vibrates a mining Hauler rig and lifts its Ore cradle', () => {
    const animator = new AgentAnimation3D();
    animator.update(agentFrame({ role: 'hauler', state: 'seek' }), { speed: 1, running: true });
    const mining = animator.update(
      agentFrame({ role: 'hauler', state: 'mining', carryingOre: true }, 0.25),
      { speed: 1, running: true },
    );

    expect(Math.abs(mining.poses[0].rigPitch)).toBeGreaterThan(0.05);
    expect(Math.abs(mining.poses[0].bodyLift)).toBeGreaterThan(0);
    expect(mining.poses[0].payloadLift).toBeGreaterThan(0.1);
  });

  it('alternates Digger drill strokes and hoists Rubble during a dump', () => {
    const animator = new AgentAnimation3D();
    animator.update(agentFrame({ role: 'digger', state: 'forage' }), { speed: 1, running: true });
    const dig = animator.update(
      agentFrame({ role: 'digger', state: 'dig', carryingRubble: true }, 0.25),
      { speed: 1, running: true },
    );
    const firstRoll = dig.poses[0].rigRoll;
    const firstPayloadLift = dig.poses[0].payloadLift;
    const returnStroke = animator.update(
      agentFrame({ role: 'digger', state: 'dig', carryingRubble: true }, 0.5),
      { speed: 1, running: true },
    );

    expect(firstRoll).toBeLessThan(0);
    expect(returnStroke.poses[0].rigRoll).toBeGreaterThan(0);
    expect(firstPayloadLift).toBeGreaterThan(0.1);

    const dump = animator.update(
      agentFrame({ role: 'digger', state: 'dump', carryingRubble: true }, 0.75),
      { speed: 1, running: true },
    );
    expect(dump.poses[0].rigPitch).toBeLessThan(-0.3);
    expect(dump.poses[0].payloadLift).toBeGreaterThan(0.1);
  });

  it('deploys a planted Beacon legs and spire and flares the Guard shield', () => {
    const beaconAnimator = new AgentAnimation3D();
    const mobile = beaconAnimator.update(agentFrame({ role: 'beacon', state: 'explore' }), { speed: 1, running: true });
    const mobileScaleXZ = mobile.poses[0].bodyScaleXZ;
    const planted = beaconAnimator.update(
      agentFrame({ role: 'beacon', state: 'planted', plantedBeacon: true }, 0.2),
      { speed: 1, running: true },
    );
    expect(mobileScaleXZ).toBeLessThan(1);
    expect(planted.poses[0].bodyScaleXZ).toBeGreaterThan(1.1);
    expect(planted.poses[0].rigLift).toBeGreaterThan(0.1);
    expect(planted.poses[0].rigScaleY).toBeGreaterThan(1.5);

    const guardAnimator = new AgentAnimation3D();
    guardAnimator.update(agentFrame({ role: 'guard', state: 'return' }), { speed: 1, running: true });
    const flare = guardAnimator.update(
      agentFrame({ role: 'guard', state: 'return' }, 0.25),
      { speed: 1, running: true },
    );
    expect(flare.poses[0].shieldFlare).toBeGreaterThan(0.5);
  });

  it('adds blocked jitter and a persistent hurt recoil modifier', () => {
    const blockedAnimator = new AgentAnimation3D();
    blockedAnimator.update(agentFrame({ state: 'seek' }), { speed: 1, running: true });
    const blocked = blockedAnimator.update(
      agentFrame({ state: 'seek', blocked: 5 }, 0.25),
      { speed: 1, running: true },
    );
    expect(Math.abs(blocked.poses[0].bodyPitch)).toBeGreaterThan(0);

    const hurtAnimator = new AgentAnimation3D();
    hurtAnimator.update(agentFrame({ role: 'hauler', state: 'return' }), { speed: 1, running: true });
    const hurt = hurtAnimator.update(
      agentFrame({ role: 'hauler', state: 'return', hurt: 3 }, 0.25),
      { speed: 1, running: true },
    );
    expect(hurt.poses[0].bodyPitch).toBeLessThan(-0.1);
  });

  it('flashes once when a Worker switches between Hauler and Digger roles', () => {
    const animator = new AgentAnimation3D();
    animator.update(
      agentFrame({ role: 'hauler', state: 'seek', worker: true }),
      { speed: 1, running: true },
    );
    const switched = animator.update(
      agentFrame({ role: 'digger', state: 'forage', worker: true }, 0.1),
      { speed: 1, running: true },
    );
    expect(switched.poses[0].flash).toBe(1);

    const settled = animator.update(
      agentFrame({ role: 'digger', state: 'forage', worker: true }, 0.3),
      { speed: 1, running: true },
    );
    expect(settled.poses[0].flash).toBeLessThan(1);
  });

  it('snaps to a neutral pose at 64x and Max instead of advancing walk cycles', () => {
    const speeds: Speed[] = [64, 'max'];
    for (const speed of speeds) {
      const animator = new AgentAnimation3D();
      animator.update(agentFrame(), { speed: 1, running: true });
      animator.update(agentFrame({ wx: 0.5 }, 0.1), { speed: 1, running: true });
      const fast = animator.update(
        agentFrame({ wx: 1 }, 0.2),
        { speed, running: true },
      );
      expect(fast.poses[0]).toEqual({
        bodyLift: 0,
        bodyPitch: 0,
        bodyRoll: 0,
        bodyScaleXZ: 1,
        rigPitch: 0,
        rigRoll: 0,
        rigYaw: 0,
        rigLift: 0,
        rigScaleY: 1,
        payloadLift: 0,
        shieldFlare: 0,
        flash: 0,
      });
    }
  });

  it('advances a walk cycle with travel at 1x-16x and freezes every pose channel on Pause', () => {
    for (const speed of [1, 2, 4, 8, 16] as const) {
      const animator = new AgentAnimation3D();
      animator.update(agentFrame(), { speed, running: true });
      const walking = animator.update(
        agentFrame({ wx: 0.5 }, 0.1),
        { speed, running: true },
      );

      expect(walking.poses[0].bodyLift).not.toBe(0);
      expect(walking.poses[0].bodyRoll).not.toBe(0);
      const pausedPose = { ...walking.poses[0] };
      const paused = animator.update(
        agentFrame({ wx: 0.5 }, 1),
        { speed, running: false },
      );
      expect(paused.poses[0]).toEqual(pausedPose);
    }
  });

  it('applies static state poses on first sight while paused and preserves frozen poses by Agent ID', () => {
    const animator = new AgentAnimation3D();
    // First sight while paused (e.g. toggling 3D -> 3D+ while paused): planted Beacon & loaded Hauler show deployed poses immediately.
    const firstPaused = animator.update(
      {
        agents: [
          agentFrame({ id: 10, role: 'beacon', state: 'planted', plantedBeacon: true }).agents[0],
          agentFrame({ id: 20, role: 'hauler', state: 'return', carryingOre: true }).agents[0],
        ],
        count: 2,
        ambientTime: 0,
        mirrorSize: 2,
      },
      { speed: 1, running: false },
    );
    expect(firstPaused.poses[0].bodyScaleXZ).toBeGreaterThan(1.1);
    expect(firstPaused.poses[0].rigScaleY).toBeGreaterThan(1.5);
    expect(firstPaused.poses[1].payloadLift).toBeGreaterThan(0.1);

    const haulerFrozenPose = { ...firstPaused.poses[1] };

    // Simulating a View Fleet switch while paused where agent 10 is hidden and agent 20 shifts to index 0:
    // agent 20 must keep its own frozen Hauler pose, not inherit agent 10's Beacon pose at index 0.
    const filteredPaused = animator.update(
      {
        agents: [agentFrame({ id: 20, role: 'hauler', state: 'return', carryingOre: true }).agents[0]],
        count: 1,
        ambientTime: 0,
        mirrorSize: 1,
      },
      { speed: 1, running: false },
    );
    expect(filteredPaused.poses[0]).toEqual(haulerFrozenPose);
  });
});
