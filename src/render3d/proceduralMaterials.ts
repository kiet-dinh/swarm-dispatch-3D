import {
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  CircleGeometry,
  ConeGeometry,
  CustomBlending,
  CylinderGeometry,
  DodecahedronGeometry,
  Float32BufferAttribute,
  MaxEquation,
  MeshBasicMaterial,
  NoColorSpace,
  OctahedronGeometry,
  RepeatWrapping,
  RingGeometry,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { cellHash } from './sceneController';
import { SCENT_SHIMMER_MAX, SCENT_SHIMMER_MIN } from './worldLayers';

/**
 * Diorama 3D procedural assets, made locally at runtime with zero network fetches: tileable roughness/normal
 * `CanvasTexture` maps and vertex-AO geometries for basalt cliffs, Rubble mounds, Ore crystals and Base stations.
 * Every texture and geometry returned here is owned by the caller, who must register it with `DisposalTracker`.
 */

export type SurfaceKind = 'regolith' | 'strata' | 'armor';

export interface SurfaceMaps {
  roughnessMap: CanvasTexture;
  normalMap: CanvasTexture;
}

const TEXTURE_SIZE = 128;

/**
 * Lattice value noise that wraps every `periodX` cells across and `periodY` cells down, so the texture tiles
 * seamlessly. Each period must equal the lattice frequency along its axis.
 */
function valueNoise(x: number, y: number, periodX: number, periodY: number, salt: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const wrapX = (v: number) => ((v % periodX) + periodX) % periodX;
  const wrapY = (v: number) => ((v % periodY) + periodY) % periodY;
  const a = cellHash(wrapX(x0), wrapY(y0), salt);
  const b = cellHash(wrapX(x0 + 1), wrapY(y0), salt);
  const c = cellHash(wrapX(x0), wrapY(y0 + 1), salt);
  const d = cellHash(wrapX(x0 + 1), wrapY(y0 + 1), salt);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

function fbm(u: number, v: number, basePeriod: number, octaves: number, salt: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let period = basePeriod;
  for (let o = 0; o < octaves; o++) {
    sum += amp * valueNoise(u * period, v * period, period, period, salt + o * 17);
    norm += amp;
    amp *= 0.5;
    period *= 2;
  }
  return sum / norm;
}

/** A tileable 0..1 height field for one surface kind (row-major, `size * size`). */
function surfaceHeight(kind: SurfaceKind, size: number): Float32Array {
  const h = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      let value: number;
      if (kind === 'regolith') {
        // Fine dusty grain with scattered pebbles.
        const grain = fbm(u, v, 8, 4, 11);
        const pebble = valueNoise(u * 32, v * 32, 32, 32, 29);
        value = grain * 0.75 + (pebble > 0.82 ? (pebble - 0.82) * 2.5 : 0);
      } else if (kind === 'strata') {
        // Horizontal basalt bands, warped by noise, with chisel grain.
        const warp = fbm(u, v, 4, 3, 41);
        const bands = 0.5 + 0.5 * Math.sin((v * 9 + warp * 1.6) * Math.PI * 2);
        value = bands * 0.6 + fbm(u, v, 16, 3, 53) * 0.4;
      } else {
        // Brushed metal: streaks along u, with panel seams every quarter tile.
        const streak = valueNoise(u * 4, v * 96, 4, 96, 67) * 0.6 + valueNoise(u * 8, v * 192, 8, 192, 71) * 0.4;
        const seamU = Math.abs((u * 4) % 1 - 0.5) > 0.47 ? -0.35 : 0;
        const seamV = Math.abs((v * 4) % 1 - 0.5) > 0.47 ? -0.35 : 0;
        value = 0.55 + streak * 0.3 + seamU + seamV;
      }
      h[y * size + x] = Math.min(1, Math.max(0, value));
    }
  }
  return h;
}

function makeCanvasTexture(rgba: Uint8ClampedArray<ArrayBuffer>, size: number): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable for procedural textures.');
  ctx.putImageData(new ImageData(rgba, size, size), 0, 0);
  const texture = new CanvasTexture(canvas);
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.colorSpace = NoColorSpace;
  texture.anisotropy = 4;
  return texture;
}

const SURFACE_TUNING: Record<SurfaceKind, { roughBase: number; roughAmp: number; bump: number }> = {
  regolith: { roughBase: 0.9, roughAmp: 0.18, bump: 2.2 },
  strata: { roughBase: 0.82, roughAmp: 0.3, bump: 3.4 },
  armor: { roughBase: 0.42, roughAmp: 0.28, bump: 1.6 },
};

/** Generate tileable roughness and tangent-space normal maps for one surface kind. */
export function createSurfaceMaps(kind: SurfaceKind): SurfaceMaps {
  const size = TEXTURE_SIZE;
  const h = surfaceHeight(kind, size);
  const { roughBase, roughAmp, bump } = SURFACE_TUNING[kind];
  const rough = new Uint8ClampedArray(size * size * 4);
  const normal = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++) {
    const yu = ((y - 1 + size) % size) * size;
    const yd = ((y + 1) % size) * size;
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const xl = (x - 1 + size) % size;
      const xr = (x + 1) % size;
      const dx = (h[y * size + xr] - h[y * size + xl]) * bump;
      const dy = (h[yd + x] - h[yu + x]) * bump;
      const len = Math.hypot(dx, dy, 1);
      const o = i * 4;
      normal[o] = ((-dx / len) * 0.5 + 0.5) * 255;
      normal[o + 1] = ((dy / len) * 0.5 + 0.5) * 255;
      normal[o + 2] = ((1 / len) * 0.5 + 0.5) * 255;
      normal[o + 3] = 255;
      const r = Math.min(1, Math.max(0, roughBase + roughAmp * (0.5 - h[i]))) * 255;
      rough[o] = r;
      rough[o + 1] = r;
      rough[o + 2] = r;
      rough[o + 3] = 255;
    }
  }
  return { roughnessMap: makeCanvasTexture(rough, size), normalMap: makeCanvasTexture(normal, size) };
}

// ---------------------------------------------------------------------------------------------------------------
// Geometries. All are non-indexed with a `color` attribute carrying baked ambient occlusion, so they can share
// vertex-coloured materials and be merged freely.

/** Darken toward the ground: `floor` at y = 0, full brightness from `reach` up. */
function bakeHeightAo(geometry: BufferGeometry, top: number, floor: number, reach: number, shade = 1): BufferGeometry {
  const pos = geometry.getAttribute('position');
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const t = Math.min(1, Math.max(0, pos.getY(i) / Math.max(1e-6, top * reach)));
    const ao = (floor + (1 - floor) * t * t * (3 - 2 * t)) * shade;
    colors[i * 3] = ao;
    colors[i * 3 + 1] = ao;
    colors[i * 3 + 2] = ao;
  }
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  return geometry;
}

function nonIndexed(geometry: BufferGeometry): BufferGeometry {
  const out = geometry.index ? geometry.toNonIndexed() : geometry;
  if (out !== geometry) geometry.dispose();
  return out;
}

function merge(parts: BufferGeometry[]): BufferGeometry {
  try {
    const merged = mergeGeometries(parts, false);
    if (!merged) throw new Error('Could not assemble diorama geometry.');
    merged.computeVertexNormals();
    merged.computeBoundingSphere();
    return merged;
  } finally {
    for (const part of parts) part.dispose();
  }
}

/** Tilt a prism's top cap so its crown reads as a chiselled facet rather than a flat lid. */
function chiselTop(geometry: BufferGeometry, top: number, slopeX: number, slopeZ: number): void {
  const pos = geometry.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    if (pos.getY(i) > top - 1e-4) pos.setY(i, top + pos.getX(i) * slopeX + pos.getZ(i) * slopeZ);
  }
  pos.needsUpdate = true;
}

/**
 * A one-cell cluster of hexagonal basalt columns, unit height (bottom at y = 0), chiselled crowns and baked base AO.
 * Instances vary it per cell by height, a quarter turn and luminance (`TerrainSnapshot.rockVariants`).
 */
export function createBasaltColumnGeometry(): BufferGeometry {
  const columns: Array<[number, number, number, number]> = [
    // [x, z, radius, height]
    [0, 0, 0.33, 1],
    [-0.24, -0.22, 0.29, 0.9],
    [0.25, -0.2, 0.28, 0.97],
    [-0.22, 0.25, 0.28, 0.84],
    [0.24, 0.24, 0.3, 0.93],
  ];
  const parts: BufferGeometry[] = [];
  columns.forEach(([x, z, r, h], k) => {
    const column = nonIndexed(new CylinderGeometry(r * 0.94, r * 1.04, h, 6, 1));
    column.rotateY(k * 0.5);
    column.translate(0, h / 2, 0);
    chiselTop(column, h, 0.14 * (k % 2 ? 1 : -1), 0.1 * (k % 3 ? -1 : 1));
    column.translate(x, 0, z);
    parts.push(bakeHeightAo(column, 1, 0.38, 0.55));
  });
  return merge(parts);
}

/** A faceted mound of fallen rock, unit height (bottom at y = 0), with baked base AO. Scaled per cell by Rubble left. */
export function createRubbleMoundGeometry(): BufferGeometry {
  const boulders: Array<[number, number, number, number, number]> = [
    // [x, y, z, radius, squash]
    [0, 0.42, 0, 0.42, 1.25],
    [-0.24, 0.24, 0.18, 0.28, 0.9],
    [0.26, 0.2, -0.16, 0.26, 0.8],
    [0.12, 0.18, 0.28, 0.22, 0.8],
    [-0.2, 0.16, -0.26, 0.22, 0.75],
  ];
  const parts: BufferGeometry[] = [];
  boulders.forEach(([x, y, z, r, squash], k) => {
    const boulder = nonIndexed(new DodecahedronGeometry(r, 0));
    boulder.rotateX(k * 0.9);
    boulder.rotateY(k * 1.3);
    boulder.scale(1, squash * 0.8, 1);
    boulder.translate(x, y, z);
    // Sit on the ground: nothing below y = 0.
    const pos = boulder.getAttribute('position');
    for (let i = 0; i < pos.count; i++) if (pos.getY(i) < 0) pos.setY(i, 0);
    parts.push(bakeHeightAo(boulder, 0.8, 0.45, 0.7));
  });
  const merged = merge(parts);
  merged.computeBoundingBox();
  const top = merged.boundingBox!.max.y;
  merged.scale(1, 1 / top, 1);
  merged.computeVertexNormals();
  merged.computeBoundingSphere();
  return merged;
}

/** One Ore crystal shard: a five-sided spike, base at y = 0, tip at y = 1, darker at its root. */
export function createCrystalShardGeometry(): BufferGeometry {
  const spike = nonIndexed(new ConeGeometry(0.12, 0.72, 5, 1));
  spike.translate(0, 0.64, 0);
  const root = nonIndexed(new ConeGeometry(0.12, 0.28, 5, 1));
  root.rotateX(Math.PI);
  root.translate(0, 0.14, 0);
  return merge([bakeHeightAo(spike, 1, 0.35, 0.6), bakeHeightAo(root, 1, 0.35, 0.6)]);
}

/** Tallest point of a Base station, in cells. Kept low so it never hides Agents at Base. */
const BASE_STATION_HEIGHT = 1.15;
/**
 * Base station prop offset from the base cell's centre: the outermost north corners of the 3 x 3 pad, beyond
 * the body of a mech standing on a corner pad cell (Agents unload anywhere on the pad and the ring around it).
 */
export const BASE_CORNER = 1.41;
/** Half the width of a corner prop: everything at a corner stays within BASE_CORNER +- this. */
const PROP_HALF = 0.075;
/** Hopper fill column: inner size and greatest height (a unit-height box scaled by fill). */
const HOPPER_INNER = 0.1;
export const HOPPER_FILL_HEIGHT = 0.5;
export const HOPPER_FLOOR_Y = 0.06;
/** Alarm strobe position on top of the comms tower. */
export const STROBE_Y = BASE_STATION_HEIGHT - 0.06;

export interface BaseStationGeometries {
  /** Landing-pad frame, comms tower and hopper shell, in base-local coordinates (base cell centre at the origin). */
  frame: BufferGeometry;
  /** Unit-height Ore fill column, bottom at y = 0; place at the hopper and scale y by fill. */
  fill: BufferGeometry;
  /** Alarm strobe lamp, centred at the origin. */
  strobe: BufferGeometry;
}

function shadedBox(size: [number, number, number], at: [number, number, number], shade: number, floor = 0.55): BufferGeometry {
  const geometry = nonIndexed(new BoxGeometry(...size));
  geometry.translate(at[0], at[1] + size[1] / 2, at[2]);
  return bakeHeightAo(geometry, BASE_STATION_HEIGHT, floor, 0.35, shade);
}

/**
 * A low-profile Base station: a flat landing-pad frame around the edge of the 3 x 3 footprint (the pad stays
 * open ground, so Agents and Signals at Base stay visible), and two slender props in its outermost north corners,
 * clear of any mech on a pad cell: a comms tower and an open Ore hopper. Nothing rises above BASE_STATION_HEIGHT
 * or leaves the footprint.
 */
export function createBaseStationGeometries(): BaseStationGeometries {
  const parts: BufferGeometry[] = [];
  const edge = 1.48;
  const band = 0.12;
  const padH = 0.025;
  // Landing-pad frame: four flat edge strips.
  parts.push(shadedBox([edge * 2, padH, band], [0, 0, -edge + band / 2], 0.55, 1));
  parts.push(shadedBox([edge * 2, padH, band], [0, 0, edge - band / 2], 0.55, 1));
  parts.push(shadedBox([band, padH, edge * 2 - band * 2], [-edge + band / 2, 0, 0], 0.55, 1));
  parts.push(shadedBox([band, padH, edge * 2 - band * 2], [edge - band / 2, 0, 0], 0.55, 1));
  // Marker studs in the south corners.
  for (const x of [-1, 1]) parts.push(shadedBox([0.1, 0.05, 0.1], [x * BASE_CORNER, 0, BASE_CORNER], 0.7));

  // Comms tower in the north-east corner.
  const tx = BASE_CORNER;
  const tz = -BASE_CORNER;
  const w = PROP_HALF * 2;
  parts.push(shadedBox([w, 0.06, w], [tx, 0, tz], 0.6));
  parts.push(shadedBox([0.05, 0.9, 0.05], [tx, 0.06, tz], 0.85));
  for (const y of [0.34, 0.62]) parts.push(shadedBox([w, 0.025, w], [tx, y, tz], 0.5));
  const dish = nonIndexed(new ConeGeometry(PROP_HALF, 0.06, 8, 1, true));
  dish.rotateZ(Math.PI * 0.7);
  dish.translate(tx, 0.9, tz);
  parts.push(bakeHeightAo(dish, BASE_STATION_HEIGHT, 1, 1));
  const mast = nonIndexed(new CylinderGeometry(0.014, 0.018, 0.12, 5, 1));
  mast.translate(tx, 1.02, tz);
  parts.push(bakeHeightAo(mast, BASE_STATION_HEIGHT, 1, 1, 0.4));

  // Open Ore hopper in the north-west corner: four thin walls around the fill column.
  const hx = -BASE_CORNER;
  const hz = -BASE_CORNER;
  const wall = (w - HOPPER_INNER) / 2;
  const wallH = HOPPER_FLOOR_Y + HOPPER_FILL_HEIGHT;
  parts.push(shadedBox([w, HOPPER_FLOOR_Y, w], [hx, 0, hz], 0.5));
  parts.push(shadedBox([w, wallH, wall], [hx, 0, hz - PROP_HALF + wall / 2], 0.9));
  parts.push(shadedBox([w, wallH * 0.55, wall], [hx, 0, hz + PROP_HALF - wall / 2], 0.9));
  parts.push(shadedBox([wall, wallH, HOPPER_INNER], [hx - PROP_HALF + wall / 2, 0, hz], 0.9));
  parts.push(shadedBox([wall, wallH, HOPPER_INNER], [hx + PROP_HALF - wall / 2, 0, hz], 0.9));

  const fill = nonIndexed(new BoxGeometry(HOPPER_INNER, 1, HOPPER_INNER));
  fill.translate(0, 0.5, 0);
  bakeHeightAo(fill, 1, 0.6, 0.6);

  const strobe = nonIndexed(new OctahedronGeometry(0.07, 0));
  bakeHeightAo(strobe, 1, 1, 1);

  return { frame: merge(parts), fill, strobe };
}

/** A soft round contact shadow: black, opaque-ish in the middle and fading to nothing (RGBA vertex colours). */
export function createContactShadowGeometry(): BufferGeometry {
  const radius = 0.46;
  const disc = nonIndexed(new CircleGeometry(radius, 20));
  disc.rotateX(-Math.PI / 2);
  const pos = disc.getAttribute('position');
  const colors = new Float32Array(pos.count * 4);
  for (let i = 0; i < pos.count; i++) {
    const t = Math.min(1, Math.hypot(pos.getX(i), pos.getZ(i)) / radius);
    colors[i * 4 + 3] = 0.5 * (1 - t) * (1 - t);
  }
  disc.setAttribute('color', new Float32BufferAttribute(colors, 4));
  return disc;
}

/** One tumbling rock chunk or Ore spark of unit radius: a squashed faceted stone, darker underneath. */
export function createChunkGeometry(): BufferGeometry {
  const stone = nonIndexed(new DodecahedronGeometry(1, 0));
  stone.scale(1.1, 0.8, 0.95);
  stone.translate(0, 0.8, 0);
  bakeHeightAo(stone, 1.6, 0.55, 0.8);
  stone.translate(0, -0.8, 0);
  return stone;
}

/** One dust mote or wind streak: a unit-wide disc facing +Z, fading to nothing at its rim. */
export function createMoteGeometry(): BufferGeometry {
  const disc = nonIndexed(new CircleGeometry(0.5, 12));
  const pos = disc.getAttribute('position');
  const colors = new Float32Array(pos.count * 4).fill(1);
  for (let i = 0; i < pos.count; i++) {
    colors[i * 4 + 3] = Math.hypot(pos.getX(i), pos.getY(i)) < 0.01 ? 1 : 0;
  }
  disc.setAttribute('color', new Float32BufferAttribute(colors, 4));
  return disc;
}

/**
 * A Scout headlamp pool on the ground: a narrow fan reaching forward along +X from the Agent, bright at the lamp
 * and fading to black at its far edge (drawn additively, so black adds nothing).
 */
export function createHeadlampConeGeometry(): BufferGeometry {
  const length = 2.4;
  const halfAngle = 0.32;
  const segments = 10;
  const positions: number[] = [];
  const colors: number[] = [];
  const start = 0.28;
  for (let k = 0; k < segments; k++) {
    const a0 = -halfAngle + (2 * halfAngle * k) / segments;
    const a1 = -halfAngle + (2 * halfAngle * (k + 1)) / segments;
    positions.push(start, 0, 0, Math.cos(a1) * length, 0, Math.sin(a1) * length, Math.cos(a0) * length, 0, Math.sin(a0) * length);
    colors.push(1, 1, 1, 0, 0, 0, 0, 0, 0);
  }
  const fan = new BufferGeometry();
  fan.setAttribute('position', new Float32BufferAttribute(positions, 3));
  fan.setAttribute('color', new Float32BufferAttribute(colors, 3));
  fan.computeVertexNormals();
  fan.computeBoundingSphere();
  return fan;
}

/** The hover reticle: a flat ring of four arcs at unit radius, lighter than the closed ring of a selection. */
export function createHoverReticleGeometry(): BufferGeometry {
  const quarter = Math.PI / 2;
  const gap = 0.36;
  const arcs = [0, 1, 2, 3].map((k) => new RingGeometry(0.94, 1.01, 10, 1, k * quarter + gap / 2, quarter - gap));
  const ring = mergeGeometries(arcs);
  for (const arc of arcs) arc.dispose();
  ring.rotateX(-quarter);
  return ring;
}

/** Side of one scent tile in Tactical 3D, in cells. */
export const SCENT_TILE = 0.86;
/** Diorama 3D scales scent tiles up by this, so neighbouring soft spots run together into a ribbon. */
export const SCENT_RIBBON_SCALE = 2.4;

/** Per-frame inputs of the scent material. */
export interface ScentUniforms {
  /** 0 draws flat Tactical 3D tiles, 1 draws soft, shimmering Diorama 3D ribbons. */
  ribbon: { value: number };
  /** Seconds of unpaused animation. */
  time: { value: number };
}

/**
 * Fleet scent trail Signals, for both 3D presets. Max, not additive: a trail brightens the ground to its own colour
 * but never sums past it, so trails stay faithful to the palette and can never cross the Selective Bloom threshold
 * in the half-float target. The ribbon shimmer drifts without a direction, since scent itself carries none.
 */
export function createScentMaterial(uniforms: ScentUniforms): MeshBasicMaterial {
  const mat = new MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    blending: CustomBlending,
    blendEquation: MaxEquation,
    depthWrite: false,
    fog: false,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.scentRibbon = uniforms.ribbon;
    shader.uniforms.scentTime = uniforms.time;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vScentTile;\nvarying vec2 vScentGround;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vScentTile = position.xz / ${(SCENT_TILE / 2).toFixed(4)};
#ifdef USE_INSTANCING
vScentGround = (instanceMatrix * vec4(position, 1.0)).xz;
#endif`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec2 vScentTile;\nvarying vec2 vScentGround;\nuniform float scentRibbon;\nuniform float scentTime;',
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
float scentEdge = 1.0 - smoothstep(0.42, 1.0, length(vScentTile));
float scentWave = 0.5 + 0.25 * (sin(vScentGround.x * 1.9 + scentTime * 1.7) + sin(vScentGround.y * 2.3 - scentTime * 1.3));
float scentShimmer = mix(${SCENT_SHIMMER_MIN.toFixed(2)}, ${SCENT_SHIMMER_MAX.toFixed(2)}, scentWave);
diffuseColor.rgb *= mix(1.0, scentEdge * scentShimmer, scentRibbon);`,
      );
  };
  mat.customProgramCacheKey = () => 'scent-v1';
  return mat;
}
