import type { Speed } from '../game/frame';
import type { Role } from '../sim';
import { isSnappedSpeed } from './agentMirror';
import type { AgentFrameSnapshot, ForgePhase, ProjectedAgent } from './agentMirror';

export interface AgentAnimationOptions {
  speed: Speed;
  running: boolean;
}

export interface AgentAnimationPose {
  bodyLift: number;
  bodyPitch: number;
  bodyRoll: number;
  /** Turn of the body away from its heading, to look about. */
  bodyYaw: number;
  bodyScaleXZ: number;
  rigPitch: number;
  rigRoll: number;
  rigYaw: number;
  rigLift: number;
  rigScaleY: number;
  payloadLift: number;
  shieldFlare: number;
  flash: number;
  /** How far a mech's lights are turned down, 0..1. */
  dim: number;
  /** How much of the misled stripe has wiped across a hauler, 0..1. */
  stripe: number;
  /** How far a forger's scent tank has run down, 0..1. */
  drained: number;
}

export interface AgentAnimationFrame {
  poses: readonly AgentAnimationPose[];
  count: number;
}

const NEUTRAL_POSE: Readonly<AgentAnimationPose> = {
  bodyLift: 0,
  bodyPitch: 0,
  bodyRoll: 0,
  bodyYaw: 0,
  bodyScaleXZ: 1,
  rigPitch: 0,
  rigRoll: 0,
  rigYaw: 0,
  rigLift: 0,
  rigScaleY: 1,
  payloadLift: 0,
  shieldFlare: 0,
  flash: 0,
  dim: 0,
  stripe: 0,
  drained: 0,
};

function resetPose(pose: AgentAnimationPose): void {
  copyPose(pose, NEUTRAL_POSE);
}

function copyPose(dst: AgentAnimationPose, src: Readonly<AgentAnimationPose>): void {
  dst.bodyLift = src.bodyLift;
  dst.bodyPitch = src.bodyPitch;
  dst.bodyRoll = src.bodyRoll;
  dst.bodyYaw = src.bodyYaw;
  dst.bodyScaleXZ = src.bodyScaleXZ;
  dst.rigPitch = src.rigPitch;
  dst.rigRoll = src.rigRoll;
  dst.rigYaw = src.rigYaw;
  dst.rigLift = src.rigLift;
  dst.rigScaleY = src.rigScaleY;
  dst.payloadLift = src.payloadLift;
  dst.shieldFlare = src.shieldFlare;
  dst.flash = src.flash;
  dst.dim = src.dim;
  dst.stripe = src.stripe;
  dst.drained = src.drained;
}

function neutralPose(): AgentAnimationPose {
  return { ...NEUTRAL_POSE };
}

interface AnimationEntry {
  x: number;
  z: number;
  gait: number;
  role: Role;
  ambientTime: number;
  flash: number;
  pose: AgentAnimationPose;
}

/** A forger's rod: folded over its back on the prowl, cocked on the stalk, and dragging its hook behind as it lays. */
const ROD_PITCH: Record<ForgePhase, number> = { prowl: -0.45, stalk: -0.95, lay: 0.72 };
const LURE_DIM: Record<ForgePhase, number> = { prowl: 0.85, stalk: 0.35, lay: 0 };
/** How fast the rod and the lure follow a change of phase, per second. */
const ROD_FOLLOW = 11;
/** Seconds for the stripe to wipe across a hauler, for its dip to the trail, and for its look round at a dead end. */
const STRIPE_S = 0.35;
const DIP_S = 0.6;
const LOOK_S = 1.3;

/** Tactical 3D's hook: raised on the prowl, reared on the stalk, flat on the ground as it lays. */
const HOOK_PITCH: Record<ForgePhase, number> = { prowl: 0.6, stalk: 0.95, lay: 0 };
const PHASE_BEFORE: Record<ForgePhase, ForgePhase> = { prowl: 'lay', stalk: 'prowl', lay: 'stalk' };
const HOOK_S = 0.18;

export function hookPitch(phase: ForgePhase, age: number): number {
  const from = HOOK_PITCH[PHASE_BEFORE[phase]];
  return from + (HOOK_PITCH[phase] - from) * Math.min(1, Math.max(0, age) / HOOK_S);
}

/** How bright the stolen colour burns in Tactical 3D, by phase. */
export const HOOK_GLOW: Record<ForgePhase, number> = { prowl: 0.4, stalk: 0.7, lay: 1 };

/** What a mech's lights and paint say, at any speed. */
function applyMarks(pose: AgentAnimationPose, agent: ProjectedAgent): void {
  if (agent.forgePhase) {
    pose.dim = LURE_DIM[agent.forgePhase];
    pose.drained = agent.forgePhase === 'lay' ? 1 - agent.trailLeft : 0;
  }
  if (agent.misled) pose.stripe = Math.min(1, agent.phaseAge / STRIPE_S);
  if (agent.doubting) pose.dim = 0.9;
}

function applyStaticStatePose(pose: AgentAnimationPose, agent: AgentFrameSnapshot['agents'][number]): void {
  if (agent.role === 'hauler' && agent.carryingOre) {
    pose.payloadLift = 0.22;
  }
  if (agent.role === 'digger') {
    if (agent.carryingRubble) pose.payloadLift = 0.2;
    if (agent.state === 'dump') pose.rigPitch = -0.48;
  }
  if (agent.role === 'beacon') {
    if (agent.plantedBeacon) {
      pose.bodyScaleXZ = 1.24;
      pose.bodyLift -= 0.05;
      pose.rigLift = 0.18;
      pose.rigScaleY = 1.8;
    } else {
      pose.bodyScaleXZ = 0.86;
    }
  }
  if (agent.hurt > 0) {
    pose.bodyPitch -= 0.16;
  }
  if (agent.forgePhase) pose.rigPitch = ROD_PITCH[agent.forgePhase];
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

  /** A forger at work, eased from the pose it last held so the rod swings between phases. */
  private forge(pose: AgentAnimationPose, was: AgentAnimationPose, agent: ProjectedAgent, time: number, elapsed: number): void {
    const phase = agent.forgePhase!;
    const k = 1 - Math.exp(-ROD_FOLLOW * elapsed);
    const aim = Math.max(-0.9, Math.min(0.9, agent.aim));
    // Sniffing from side to side on the prowl; held on the trail it picked on the stalk; weaving a little as it lays.
    const look = phase === 'prowl' ? Math.sin(time * 2.6 + agent.id) * 0.4 : phase === 'stalk' ? aim : 0;
    const sway = phase === 'lay' ? Math.sin(time * 9 + agent.id) * 0.16 : phase === 'prowl' ? -look * 0.6 : 0;
    pose.bodyYaw = was.bodyYaw + (look - was.bodyYaw) * k;
    pose.rigYaw = was.rigYaw + (sway - was.rigYaw) * k;
    pose.rigPitch = was.rigPitch + (ROD_PITCH[phase] - was.rigPitch) * k;
    pose.dim = was.dim + (pose.dim - was.dim) * k;
    // Crouched to stalk, and always a low, even gait.
    pose.bodyLift = pose.bodyLift * 0.4 - (phase === 'stalk' ? 0.05 : 0);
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
        const initial = neutralPose();
        if (!isSnappedSpeed(options.speed)) {
          applyStaticStatePose(initial, agent);
        }
        applyMarks(initial, agent);
        this.entries.set(agent.id, {
          x: agent.wx,
          z: agent.wz,
          gait: 0,
          role: agent.role,
          ambientTime: snapshot.ambientTime,
          flash: 0,
          pose: initial,
        });
        copyPose(pose, initial);
        continue;
      }
      if (!options.running) {
        copyPose(pose, entry.pose);
        continue;
      }
      if (isSnappedSpeed(options.speed)) {
        entry.x = agent.wx;
        entry.z = agent.wz;
        entry.gait = 0;
        entry.role = agent.role;
        entry.ambientTime = snapshot.ambientTime;
        entry.flash = 0;
        resetPose(entry.pose);
        applyMarks(entry.pose, agent);
        copyPose(pose, entry.pose);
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
      if (agent.role === 'beacon') {
        if (agent.plantedBeacon) {
          pose.bodyScaleXZ = 1.24;
          pose.bodyLift -= 0.05;
          pose.rigLift = 0.18;
          pose.rigScaleY = 1.8;
        } else {
          pose.bodyScaleXZ = 0.86;
        }
      }
      if (agent.role === 'guard') {
        pose.shieldFlare = Math.abs(Math.sin(snapshot.ambientTime * Math.PI * 4 + agent.id));
        pose.rigRoll = pose.shieldFlare * 0.16;
      }
      applyMarks(pose, agent);
      if (agent.forgePhase) this.forge(pose, entry.pose, agent, snapshot.ambientTime, elapsed);
      if (agent.misled && agent.phaseAge < DIP_S) pose.bodyPitch -= Math.sin((agent.phaseAge / DIP_S) * Math.PI) * 0.3;
      if (agent.deadEndAge < LOOK_S) {
        // Nothing here: it looks one way, then the other.
        const t = agent.deadEndAge / LOOK_S;
        pose.bodyYaw = Math.sin(t * Math.PI * 2) * 0.75 * (1 - t * 0.4);
      }
      if (agent.doubting) pose.bodyPitch += 0.12;
      if (agent.blocked > 0) {
        pose.bodyPitch += Math.sin(snapshot.ambientTime * 36 + agent.id) * 0.04 * Math.min(1, agent.blocked / 4);
      }
      if (agent.hurt > 0) {
        pose.bodyPitch -= 0.16;
      }
      pose.flash = entry.flash;
      copyPose(entry.pose, pose);
      entry.role = agent.role;
      entry.ambientTime = snapshot.ambientTime;
    }
    for (const id of this.entries.keys()) {
      if (!this.activeIds.has(id)) this.entries.delete(id);
    }
    return { poses: this.pool, count: snapshot.count };
  }
}
