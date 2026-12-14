import type { Speed } from '../game/frame';
import type { Role } from '../sim';
import { isSnappedSpeed } from './agentMirror';
import type { AgentFrameSnapshot } from './agentMirror';

export interface AgentAnimationOptions {
  speed: Speed;
  running: boolean;
}

export interface AgentAnimationPose {
  bodyLift: number;
  bodyPitch: number;
  bodyRoll: number;
  rigPitch: number;
  rigRoll: number;
  rigYaw: number;
  rigLift: number;
  rigScaleY: number;
  payloadLift: number;
  shieldFlare: number;
  flash: number;
}

export interface AgentAnimationFrame {
  poses: readonly AgentAnimationPose[];
  count: number;
}

function neutralPose(): AgentAnimationPose {
  return {
    bodyLift: 0,
    bodyPitch: 0,
    bodyRoll: 0,
    rigPitch: 0,
    rigRoll: 0,
    rigYaw: 0,
    rigLift: 0,
    rigScaleY: 1,
    payloadLift: 0,
    shieldFlare: 0,
    flash: 0,
  };
}

function resetPose(pose: AgentAnimationPose): void {
  pose.bodyLift = 0;
  pose.bodyPitch = 0;
  pose.bodyRoll = 0;
  pose.rigPitch = 0;
  pose.rigRoll = 0;
  pose.rigYaw = 0;
  pose.rigLift = 0;
  pose.rigScaleY = 1;
  pose.payloadLift = 0;
  pose.shieldFlare = 0;
  pose.flash = 0;
}

interface AnimationEntry {
  x: number;
  z: number;
  gait: number;
  role: Role;
  ambientTime: number;
  flash: number;
}

/** Read-only procedural pose projection for Diorama 3D mechs. */
export class AgentAnimation3D {
  private pool: AgentAnimationPose[] = [];
  private entries = new Map<number, AnimationEntry>();
  private activeIds = new Set<number>();

  reset(): void {
    this.entries.clear();
    this.activeIds.clear();
  }

  update(snapshot: AgentFrameSnapshot, options: AgentAnimationOptions): AgentAnimationFrame {
    for (let i = this.pool.length; i < snapshot.count; i++) {
      this.pool.push(neutralPose());
    }
    this.activeIds.clear();
    for (let i = 0; i < snapshot.count; i++) {
      const agent = snapshot.agents[i];
      const pose = this.pool[i];
      this.activeIds.add(agent.id);
      const entry = this.entries.get(agent.id);
      if (!entry) {
        resetPose(pose);
        this.entries.set(agent.id, {
          x: agent.wx,
          z: agent.wz,
          gait: 0,
          role: agent.role,
          ambientTime: snapshot.ambientTime,
          flash: 0,
        });
        continue;
      }
      if (!options.running) continue;
      if (isSnappedSpeed(options.speed)) {
        entry.x = agent.wx;
        entry.z = agent.wz;
        entry.gait = 0;
        entry.role = agent.role;
        entry.ambientTime = snapshot.ambientTime;
        entry.flash = 0;
        resetPose(pose);
        continue;
      }
      const elapsed = Math.max(0, snapshot.ambientTime - entry.ambientTime);
      entry.flash = Math.max(0, entry.flash - elapsed * 2.5);
      if (agent.worker && entry.role !== agent.role) entry.flash = 1;
      resetPose(pose);
      const distance = Math.hypot(agent.wx - entry.x, agent.wz - entry.z);
      entry.x = agent.wx;
      entry.z = agent.wz;
      entry.gait += distance * 7.5;
      pose.bodyLift = Math.sin(entry.gait) * 0.055;
      pose.bodyRoll = Math.cos(entry.gait) * 0.075;
      if (
        agent.role === 'scout' &&
        (agent.state === 'explore' || agent.state === 'verify' || agent.state === 'recruit')
      ) {
        pose.rigYaw = Math.sin(snapshot.ambientTime * 2.8 + agent.id) * 0.65;
      }
      if (agent.role === 'hauler') {
        if (agent.carryingOre) {
          pose.payloadLift = 0.22 + Math.sin(snapshot.ambientTime * 3.5 + agent.id) * 0.03;
        }
        if (agent.state === 'mining') {
          pose.rigPitch = Math.sin(snapshot.ambientTime * 18 + agent.id) * 0.18;
          pose.bodyLift += Math.sin(snapshot.ambientTime * 42 + agent.id) * 0.018;
        }
      }
      if (agent.role === 'digger') {
        if (agent.carryingRubble) {
          pose.payloadLift = 0.2 + Math.sin(snapshot.ambientTime * 4 + agent.id) * 0.025;
        }
        if (agent.state === 'dig') {
          const stroke = Math.sin(snapshot.ambientTime * Math.PI * 4 + agent.id);
          pose.rigRoll = stroke * 0.45;
          pose.rigPitch = -Math.abs(stroke) * 0.22;
        } else if (agent.state === 'dump') {
          pose.rigPitch = -0.48;
        }
      }
      if (agent.role === 'beacon' && agent.plantedBeacon) {
        pose.rigLift = 0.18;
        pose.rigScaleY = 1.8;
      }
      if (agent.role === 'guard') {
        pose.shieldFlare = Math.abs(Math.sin(snapshot.ambientTime * Math.PI * 4 + agent.id));
        pose.rigRoll = pose.shieldFlare * 0.16;
      }
      if (agent.blocked > 0) {
        pose.bodyPitch += Math.sin(snapshot.ambientTime * 36 + agent.id) * 0.04 * Math.min(1, agent.blocked / 4);
      }
      if (agent.hurt > 0) {
        pose.bodyPitch -= 0.16;
      }
      pose.flash = entry.flash;
      entry.role = agent.role;
      entry.ambientTime = snapshot.ambientTime;
    }
    for (const id of this.entries.keys()) {
      if (!this.activeIds.has(id)) this.entries.delete(id);
    }
    return { poses: this.pool, count: snapshot.count };
  }
}
