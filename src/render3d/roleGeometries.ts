import {
  BoxGeometry,
  CatmullRomCurve3,
  Color,
  ConeGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  Float32BufferAttribute,
  MeshStandardMaterial,
  OctahedronGeometry,
  Shape,
  TubeGeometry,
  Vector3,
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

/** `tank` glows as `glow` does, for as much of it as is left. */
type PartKind = 'armor' | 'joint' | 'glow' | 'tank';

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
    if (kind === 'tank') glow[i] = 2;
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

/** A bent rod through points in the mech's own upright plane. */
function tube(parts: BufferGeometry[], points: [number, number][], radius: number, kind: PartKind): void {
  const path = new CatmullRomCurve3(points.map(([x, y]) => new Vector3(x, y, 0)));
  part(parts, new TubeGeometry(path, 14, radius, 6), kind);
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

/** Half the length of a forger's scent tank, across its body: the mech material drains it from one end. */
const TANK_HALF = 0.17;

/**
 * An angler: a low, quick stalker in the rival's red, under a long rod whose barbed hook carries a lure in the trail
 * colour of the fleet it fools. The rod turns about a drum of that scent, which runs down as a false trail is laid.
 */
function buildForger(): MechGeometrySet {
  const chassis: BufferGeometry[] = [];
  box(chassis, [0.5, 0.16, 0.38], [-0.02, 0.3, 0]);
  box(chassis, [0.22, 0.1, 0.28], [0.3, 0.28, 0]);
  box(chassis, [0.4, 0.05, 0.14], [0.02, 0.395, 0], 'joint');
  box(chassis, [0.03, 0.05, 0.24], [0.415, 0.29, 0], 'glow');
  for (const x of [-0.2, 0.2]) {
    for (const z of [-0.25, 0.25]) {
      box(chassis, [0.09, 0.28, 0.07], [x, 0.14, z], 'joint');
      box(chassis, [0.16, 0.06, 0.1], [x + 0.03, 0.03, z], 'joint');
    }
  }

  const rig: BufferGeometry[] = [];
  const tank = new CylinderGeometry(0.1, 0.1, TANK_HALF * 2, 10);
  tank.rotateX(Math.PI / 2);
  part(rig, tank, 'tank');
  tube(rig, [[0, 0], [-0.02, 0.42], [-0.2, 0.7], [-0.46, 0.66], [-0.56, 0.42]], 0.032, 'joint');
  tube(rig, [[-0.56, 0.44], [-0.57, 0.12], [-0.48, -0.03], [-0.34, -0.03], [-0.26, 0.12]], 0.055, 'armor');
  const barb = new ConeGeometry(0.1, 0.2, 6);
  barb.rotateZ(-0.35);
  barb.translate(-0.24, 0.2, 0);
  part(rig, barb);
  const lure = new OctahedronGeometry(0.11, 0);
  lure.translate(-0.41, 0.2, 0);
  part(rig, lure, 'glow');
  return { chassis: mergeParts(chassis), rig: mergeParts(rig), pivot: { x: -0.08, y: 0.44, z: 0 } };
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
 *
 * A pool whose geometry has a per-instance `mark` also shows [lights turned down, misled stripe wiped across, scent
 * tank run down], each 0..1. Without one the attribute reads as zeros, which is a mech as built.
 */
export function createMechMaterial(glowLuminance: { value: number }, stripeColor: { value: Color }): MeshStandardMaterial {
  const material = new MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.42,
    metalness: 0.38,
    vertexColors: true,
    emissive: new Color().setRGB(1.6, 1.6, 1.6),
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.glowLuminance = glowLuminance;
    shader.uniforms.stripeColor = stripeColor;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute float glow;\nattribute vec3 mark;\nvarying float vGlow;\nvarying vec3 vMark;\nvarying vec3 vPart;',
      )
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = glow;\nvMark = mark;\nvPart = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying float vGlow;\nvarying vec3 vMark;\nvarying vec3 vPart;\nuniform float glowLuminance;\nuniform vec3 stripeColor;',
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
float glowing = min(vGlow, 1.0);
if (vGlow > 1.5 && vPart.z / ${(TANK_HALF * 2).toFixed(2)} + 0.5 > 1.0 - vMark.z) {
  glowing = 0.0;
  diffuseColor.rgb *= 0.15;
}
float stripe = step(0.001, vMark.y) * step(abs(vPart.x + vPart.z), 0.12) * step((vPart.x - vPart.z) / 1.4 + 0.5, vMark.y);
diffuseColor.rgb = mix(diffuseColor.rgb, stripeColor, stripe);`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
#ifdef USE_COLOR
totalEmissiveRadiance *= vColor.rgb;
#endif
totalEmissiveRadiance *= glowing;
if (glowing > 0.0) totalEmissiveRadiance *= max(1.0, glowLuminance / max(luminance(totalEmissiveRadiance), 1e-3));
totalEmissiveRadiance = mix(totalEmissiveRadiance * (1.0 - vMark.x), stripeColor * 0.45, stripe);`,
      );
  };
  material.customProgramCacheKey = () => 'diorama-mech-v3';
  return material;
}

function tacticalScout(): ExtrudeGeometry {
  const shape = new Shape();
  shape.moveTo(0.48, 0);
  shape.lineTo(-0.36, 0.34);
  shape.lineTo(-0.36, -0.34);
  shape.closePath();
  const geo = new ExtrudeGeometry(shape, { depth: 0.34, bevelEnabled: false });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, 0.04, 0);
  return geo;
}

function tacticalGuard(): ExtrudeGeometry {
  const shape = new Shape();
  shape.moveTo(-0.34, 0.34);
  shape.lineTo(0.34, 0.34);
  shape.lineTo(0.34, -0.05);
  shape.lineTo(0, -0.44);
  shape.lineTo(-0.34, -0.05);
  shape.closePath();
  const geo = new ExtrudeGeometry(shape, {
    depth: 0.32,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.04,
    bevelSegments: 1,
  });
  geo.rotateX(-Math.PI / 2);
  // Orient the shield tip along +X so yaw = 0 matches headingToYaw and the Scout.
  geo.rotateY(Math.PI / 2);
  geo.translate(0, 0.08, 0);
  return geo;
}

/**
 * A fish hook in plan, eye forward along +X: shank, bend and point, `half` a stroke either side of its line. The barb
 * is left off for the thin core.
 */
function hookShape(half: number, barbed: boolean): Shape {
  const [midX, midY, bend] = [-0.14, -0.06, 0.26];
  const [top, foot] = [midY + bend, midY - bend];
  const shape = new Shape();
  shape.moveTo(0.52, top + half);
  shape.lineTo(midX, top + half);
  shape.absarc(midX, midY, bend + half, Math.PI / 2, (3 * Math.PI) / 2, false);
  if (barbed) {
    shape.lineTo(0.16, foot - half);
    shape.lineTo(0.42, foot + 0.12);
    shape.lineTo(0.08, foot + 0.24);
    shape.lineTo(0.12, foot + half);
  } else {
    shape.lineTo(0.18, foot - half);
    shape.lineTo(0.18, foot + half);
  }
  shape.lineTo(midX, foot + half);
  shape.absarc(midX, midY, bend - half, (3 * Math.PI) / 2, Math.PI / 2, true);
  shape.lineTo(0.52, top - half);
  shape.closePath();
  return shape;
}

function raisedHook(half: number, barbed: boolean, bottom: number, depth: number): ExtrudeGeometry {
  const geo = new ExtrudeGeometry(hookShape(half, barbed), { depth, bevelEnabled: false, curveSegments: 10 });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, bottom, 0);
  return geo;
}

/** The forger's hook, in the rival's red. */
const tacticalForger = () => raisedHook(0.1, true, 0.06, 0.24);

/** The line down the middle of the hook, in the trail colour of the fleet it fools. */
export const createTacticalForgerCore = () => raisedHook(0.04, false, 0.28, 0.05);

export type TacticalGeometryLibrary = Record<Role, BufferGeometry>;

/** Tactical 3D's shape for each role: 2D's silhouettes, raised. A hauler's is a unit cylinder, scaled to its radius. */
export function createTacticalGeometries(): TacticalGeometryLibrary {
  const hauler = new CylinderGeometry(1, 1, 0.42, 12);
  hauler.translate(0, 0.21, 0);
  const digger = new BoxGeometry(0.62, 0.44, 0.62);
  digger.translate(0, 0.22, 0);
  const beacon = new OctahedronGeometry(0.38, 0);
  beacon.translate(0, 0.4, 0);
  return { scout: tacticalScout(), hauler, digger, beacon, guard: tacticalGuard(), forger: tacticalForger() };
}
