import {
  BoxGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Float32BufferAttribute,
  MeshStandardMaterial,
  OctahedronGeometry,
} from 'three';
import type { BufferGeometry } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Role } from '../sim';

export interface MechGeometrySet {
  chassis: BufferGeometry;
  rig: BufferGeometry;
  pivot: { x: number; y: number; z: number };
}

export type MechGeometryLibrary = Record<Role, MechGeometrySet>;

type PartKind = 'armor' | 'joint' | 'glow';

function preparePart(source: BufferGeometry, kind: PartKind): BufferGeometry {
  const geometry = source.index ? source.toNonIndexed() : source;
  if (geometry !== source) source.dispose();
  const count = geometry.getAttribute('position').count;
  const colors = new Float32Array(count * 3);
  const glow = new Float32Array(count);
  const shade = kind === 'joint' ? 0.12 : 1;
  for (let i = 0; i < count; i++) {
    colors[i * 3] = shade;
    colors[i * 3 + 1] = shade;
    colors[i * 3 + 2] = shade;
    if (kind === 'glow') glow[i] = 1;
  }
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  geometry.setAttribute('glow', new Float32BufferAttribute(glow, 1));
  return geometry;
}

function mergeParts(parts: BufferGeometry[]): BufferGeometry {
  try {
    const merged = mergeGeometries(parts, false);
    if (!merged) throw new Error('Could not assemble mech geometry.');
    merged.computeBoundingSphere();
    return merged;
  } finally {
    for (const part of parts) part.dispose();
  }
}

function part(parts: BufferGeometry[], geometry: BufferGeometry, kind: PartKind = 'armor'): void {
  parts.push(preparePart(geometry, kind));
}

function box(
  parts: BufferGeometry[],
  size: [number, number, number],
  position: [number, number, number],
  kind: PartKind = 'armor',
): void {
  const geometry = new BoxGeometry(...size);
  geometry.translate(...position);
  part(parts, geometry, kind);
}

function buildScout(): MechGeometrySet {
  const chassis: BufferGeometry[] = [];
  box(chassis, [0.48, 0.28, 0.4], [0, 0.42, 0]);
  box(chassis, [0.34, 0.16, 0.28], [0, 0.24, 0], 'joint');
  for (const z of [-0.2, 0.2]) {
    box(chassis, [0.26, 0.12, 0.14], [0.02, 0.08, z], 'joint');
    box(chassis, [0.1, 0.22, 0.1], [0, 0.2, z], 'joint');
  }
  const rig: BufferGeometry[] = [];
  box(rig, [0.34, 0.18, 0.4], [0.02, 0.1, 0]);
  box(rig, [0.035, 0.09, 0.28], [0.205, 0.11, 0], 'glow');
  const antenna = new CylinderGeometry(0.018, 0.025, 0.22, 6);
  antenna.translate(-0.06, 0.28, 0.13);
  part(rig, antenna, 'joint');
  return { chassis: mergeParts(chassis), rig: mergeParts(rig), pivot: { x: 0, y: 0.57, z: 0 } };
}

function buildHauler(): MechGeometrySet {
  const chassis: BufferGeometry[] = [];
  box(chassis, [0.62, 0.38, 0.64], [0, 0.43, 0]);
  box(chassis, [0.4, 0.16, 0.44], [0, 0.2, 0], 'joint');
  for (const z of [-0.24, 0.24]) {
    box(chassis, [0.38, 0.16, 0.18], [0, 0.09, z], 'joint');
  }
  box(chassis, [0.025, 0.08, 0.32], [0.322, 0.47, 0], 'glow');
  const rig: BufferGeometry[] = [];
  box(rig, [0.48, 0.08, 0.52], [-0.03, 0.06, 0], 'joint');
  for (const z of [-0.26, 0.26]) {
    box(rig, [0.52, 0.22, 0.06], [-0.03, 0.17, z]);
    box(rig, [0.12, 0.16, 0.1], [0.22, 0.12, z], 'joint');
  }
  return { chassis: mergeParts(chassis), rig: mergeParts(rig), pivot: { x: 0, y: 0.46, z: 0 } };
}

function buildDigger(): MechGeometrySet {
  const chassis: BufferGeometry[] = [];
  box(chassis, [0.58, 0.32, 0.58], [-0.04, 0.38, 0]);
  for (const z of [-0.27, 0.27]) {
    box(chassis, [0.68, 0.16, 0.16], [0, 0.1, z], 'joint');
  }
  box(chassis, [0.025, 0.07, 0.3], [0.265, 0.43, 0], 'glow');
  const rig: BufferGeometry[] = [];
  for (const z of [-0.2, 0.2]) {
    box(rig, [0.4, 0.1, 0.11], [0.18, 0, z]);
    const joint = new CylinderGeometry(0.09, 0.09, 0.14, 8);
    joint.rotateX(Math.PI / 2);
    joint.translate(0.02, 0, z);
    part(rig, joint, 'joint');
    const drill = new ConeGeometry(0.115, 0.36, 8);
    drill.rotateZ(-Math.PI / 2);
    drill.translate(0.5, 0, z);
    part(rig, drill, 'joint');
  }
  return { chassis: mergeParts(chassis), rig: mergeParts(rig), pivot: { x: 0.2, y: 0.38, z: 0 } };
}

function buildBeacon(): MechGeometrySet {
  const chassis: BufferGeometry[] = [];
  const core = new OctahedronGeometry(0.27, 0);
  core.scale(1, 0.75, 1);
  core.translate(0, 0.4, 0);
  part(chassis, core);
  for (let i = 0; i < 3; i++) {
    const angle = (i / 3) * Math.PI * 2;
    const leg = new BoxGeometry(0.09, 0.38, 0.1);
    leg.rotateZ(-0.35);
    leg.rotateY(angle);
    leg.translate(Math.cos(angle) * 0.2, 0.17, Math.sin(angle) * 0.2);
    part(chassis, leg, 'joint');
  }
  box(chassis, [0.31, 0.045, 0.31], [0, 0.43, 0], 'glow');
  const rig: BufferGeometry[] = [];
  const spire = new CylinderGeometry(0.035, 0.06, 0.52, 6);
  spire.translate(0, 0.26, 0);
  part(rig, spire, 'joint');
  const crown = new OctahedronGeometry(0.15, 0);
  crown.translate(0, 0.56, 0);
  part(rig, crown);
  const light = new OctahedronGeometry(0.075, 0);
  light.translate(0, 0.69, 0);
  part(rig, light, 'glow');
  return { chassis: mergeParts(chassis), rig: mergeParts(rig), pivot: { x: 0, y: 0.52, z: 0 } };
}

function buildGuard(): MechGeometrySet {
  const chassis: BufferGeometry[] = [];
  box(chassis, [0.54, 0.46, 0.58], [-0.04, 0.42, 0]);
  box(chassis, [0.38, 0.16, 0.4], [-0.06, 0.18, 0], 'joint');
  for (const z of [-0.23, 0.23]) {
    box(chassis, [0.32, 0.15, 0.18], [0, 0.08, z], 'joint');
  }
  box(chassis, [0.025, 0.075, 0.28], [0.24, 0.49, 0], 'glow');
  const rig: BufferGeometry[] = [];
  const rim = new CylinderGeometry(0.44, 0.44, 0.09, 6);
  rim.rotateZ(Math.PI / 2);
  rim.translate(0.18, 0, 0);
  part(rig, rim, 'joint');
  const shield = new CylinderGeometry(0.35, 0.35, 0.115, 6);
  shield.rotateZ(Math.PI / 2);
  shield.translate(0.22, 0, 0);
  part(rig, shield);
  box(rig, [0.04, 0.16, 0.19], [0.285, 0, 0], 'glow');
  return { chassis: mergeParts(chassis), rig: mergeParts(rig), pivot: { x: 0.24, y: 0.42, z: 0 } };
}

function buildForger(): MechGeometrySet {
  // Sleek, low-slung saboteur chassis on crouched fast bipedal legs, with a slanted nose visor.
  const chassis: BufferGeometry[] = [];
  box(chassis, [0.54, 0.18, 0.34], [0.02, 0.34, 0]);
  box(chassis, [0.28, 0.12, 0.24], [0.24, 0.31, 0]);
  box(chassis, [0.3, 0.12, 0.24], [-0.04, 0.22, 0], 'joint');
  for (const z of [-0.19, 0.19]) {
    box(chassis, [0.26, 0.1, 0.11], [0.06, 0.06, z], 'joint');
    box(chassis, [0.09, 0.2, 0.09], [-0.02, 0.17, z], 'joint');
  }
  box(chassis, [0.03, 0.06, 0.2], [0.39, 0.33, 0], 'glow');

  // Dorsal scent-canister pack feeding an arching fish-hook sprayer arm with a glowing barb nozzle.
  const rig: BufferGeometry[] = [];
  for (const z of [-0.11, 0.11]) {
    const canister = new CylinderGeometry(0.065, 0.065, 0.26, 8);
    canister.rotateZ(Math.PI / 2);
    canister.translate(-0.1, 0.06, z);
    part(rig, canister);
  }
  // Hook shank rising from the canister pack, bending forward, then curving down into a barbed nozzle.
  const shank = new CylinderGeometry(0.032, 0.042, 0.3, 6);
  shank.translate(-0.12, 0.2, 0);
  part(rig, shank, 'joint');
  const bend = new BoxGeometry(0.32, 0.075, 0.085);
  bend.translate(0.02, 0.34, 0);
  part(rig, bend);
  const hookTip = new BoxGeometry(0.075, 0.16, 0.085);
  hookTip.translate(0.16, 0.26, 0);
  part(rig, hookTip);
  const barb = new ConeGeometry(0.06, 0.15, 6);
  barb.rotateZ(Math.PI * 0.72);
  barb.translate(0.11, 0.18, 0);
  part(rig, barb, 'glow');
  return { chassis: mergeParts(chassis), rig: mergeParts(rig), pivot: { x: -0.02, y: 0.43, z: 0 } };
}

export function createMechGeometries(): MechGeometryLibrary {
  return {
    scout: buildScout(),
    hauler: buildHauler(),
    digger: buildDigger(),
    beacon: buildBeacon(),
    guard: buildGuard(),
    forger: buildForger(),
  };
}

/**
 * The mech material. Its glow parts (visors, spire tips) emit at 1.6 x the role tint; while `glowLuminance.value`
 * is above 0 (Selective Bloom running) they are lifted to at least that HDR luminance, as `glowGain` does,
 * so every role's visor clears the bloom threshold whatever its hue. Armour and joints never emit.
 */
export function createMechMaterial(glowLuminance: { value: number }): MeshStandardMaterial {
  const material = new MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.42,
    metalness: 0.38,
    vertexColors: true,
    emissive: new Color().setRGB(1.6, 1.6, 1.6),
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.glowLuminance = glowLuminance;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float glow;\nvarying float vGlow;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = glow;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vGlow;\nuniform float glowLuminance;')
      .replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\n#ifdef USE_COLOR\ntotalEmissiveRadiance *= vColor.rgb * vGlow;\n#else\ntotalEmissiveRadiance *= vGlow;\n#endif\n'
          + 'if (vGlow > 0.0) totalEmissiveRadiance *= max(1.0, glowLuminance / max(luminance(totalEmissiveRadiance), 1e-3));',
      );
  };
  material.customProgramCacheKey = () => 'diorama-mech-v2';
  return material;
}
