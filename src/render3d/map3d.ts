import type { MutableRefObject } from 'react';
import {
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  DataTexture,
  DirectionalLight,
  DodecahedronGeometry,
  DoubleSide,
  Euler,
  Float32BufferAttribute,
  FogExp2,
  Group,
  HemisphereLight,
  InstancedBufferAttribute,
  InstancedMesh,
  LineBasicMaterial,
  LineDashedMaterial,
  LineSegments,
  MOUSE,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  NearestFilter,
  NoToneMapping,
  OctahedronGeometry,
  PCFShadowMap,
  PerspectiveCamera,
  Plane,
  PlaneGeometry,
  Quaternion,
  RGBAFormat,
  Raycaster,
  RingGeometry,
  SRGBColorSpace,
  Scene,
  Spherical,
  TOUCH,
  Timer,
  TorusGeometry,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three';
import type { Intersection, Texture } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { Role, Sim } from '../sim';
import type { Speed } from '../game/frame';
import type { Camera } from '../render/camera';
import { readPalette } from '../render/drawMap';
import type { Palette } from '../render/drawMap';
import { AgentMirror3D, DEFAULT_HAULER_RADIUS, FrameThrottle3D, isSnappedSpeed } from './agentMirror';
import type { AgentFrameSnapshot } from './agentMirror';
import { AgentAnimation3D, HOOK_GLOW, hookPitch } from './agentAnimation';
import type { AgentAnimationFrame } from './agentAnimation';
import { CosmeticPhysics3D, MOTE_CAPACITY, ORE_SPARK, SCENT_WISP, SOLID_CAPACITY, WIND_STREAK } from './cosmeticPhysics';
import type { CosmeticPhysicsFrame } from './cosmeticPhysics';
import { createMechGeometries, createMechMaterial, createTacticalForgerCore, createTacticalGeometries } from './roleGeometries';
import { GLOW_LUMINANCE, SelectiveBloom, createBloomPipelineFactory, fadingGlowGain, glowGain } from './bloomComposer';
import {
  BASE_CORNER,
  HOPPER_FILL_HEIGHT,
  HOPPER_FLOOR_Y,
  SCENT_RIBBON_SCALE,
  SCENT_TILE,
  STROBE_Y,
  createBasaltColumnGeometry,
  createBaseStationGeometries,
  createChunkGeometry,
  createContactShadowGeometry,
  createCrystalShardGeometry,
  createHeadlampConeGeometry,
  createHoverReticleGeometry,
  createMoteGeometry,
  createRubbleMoundGeometry,
  createScentMaterial,
  createSurfaceMaps,
} from './proceduralMaterials';
import type { SurfaceKind, SurfaceMaps } from './proceduralMaterials';
import {
  CRYSTAL_MAX_SHARDS,
  RADIO_PING_PEAK_OPACITY,
  SCENT_COLOR_DANGER,
  SCENT_COLOR_FLEET_B,
  DETAIL_CELL_PX,
  STRIPE_CELL_PX,
  WorldLayers3D,
  beaconArcPoint,
} from './worldLayers';
import type { WorldLayersSnapshot } from './worldLayers';
import { applyMinimapJump, hitTestMinimap } from './hudAndLabels';
import { BillboardLabelLayer3D, HudOverlay2D } from './hudOverlay';
import { CameraRig3D } from './cameraRig';
import {
  computeHoverReticle,
  computeSelectionOverlay,
  findProjectedAgent,
  isClickGesture,
  isPanDrag,
  pickAgentHybrid,
} from './interaction';
import type { FollowMode } from './interaction';
import { SlowFrameGuard } from './slowFrameGuard';
import {
  CAMERA_FOV_DEG,
  DisposalTracker,
  MAX_POLAR_ANGLE,
  MIN_POLAR_ANGLE,
  TerrainCache3D,
  camera2dTo3d,
  cellHash,
  camera3dTo2d,
  fitCamera3d,
  fitDistance3d,
  shouldPreserveCameraOnSimChange,
} from './sceneController';
import type { Camera3DPose, TerrainSnapshot } from './sceneController';

export type Map3DStyle = 'tactical' | 'diorama';

export interface Map3DOptions {
  container: HTMLElement;
  initialStyle: Map3DStyle;
  /** The player's Bloom chip; Selective Bloom only ever runs in Diorama 3D. */
  initialBloom: boolean;
  /** The player's Orbit | Chase chip; the Chase Cam only ever runs in Diorama 3D while Follow is on. */
  initialFollowMode: FollowMode;
  simRef: MutableRefObject<Sim | null>;
  viewFleetRef: MutableRefObject<number | null>;
  selectedIdRef: MutableRefObject<number | null>;
  followRef: MutableRefObject<boolean>;
  speedRef: MutableRefObject<Speed>;
  runningRef: MutableRefObject<boolean>;
  initialCamera2D: Camera;
  onResize: (w: number, h: number) => void;
  onZoomChange: (zoom: number, isFit: boolean) => void;
  onSelect: (id: number | null) => void;
  onCancelFollow: () => void;
  onSimReset: () => void;
  onFallback: (reason: string) => void;
  /** Selective Bloom could not run, or drew too slowly, and rendering went direct; the 3D view itself carries on. */
  onBloomFallback: (reason: string) => void;
  /** The 3D view draws slowly even without Selective Bloom: suggest a lighter view, changing nothing. */
  onSlow: (message: string) => void;
}

export interface Map3DHandle {
  setStyle: (style: Map3DStyle) => void;
  setBloom: (enabled: boolean) => void;
  setFollowMode: (mode: FollowMode) => void;
  zoomBy: (factor: number) => void;
  fit: () => void;
  getCamera2D: () => Camera;
  dispose: () => void;
}

/** One for the page session, so leaving and reopening the 3D view does not repeat what it already did. */
const slowFrames = new SlowFrameGuard();

const ROCK_HEIGHT = 0.85;
/** Ore crystal emissive intensity, before Selective Bloom lifts a cluster's core shard to HDR. */
const CRYSTAL_EMISSIVE = 0.55;
/** Emissive share of rock chunks and Ore sparks, before Selective Bloom lifts the sparks to HDR. */
const CHUNK_EMISSIVE = 0.4;
/** Camouflage ground and coats: gains that undo each preset's lighting, so lit sand reads as `--sand` does in 2D. */
const SHADE_GAIN: Record<Map3DStyle, [number, number, number]> = {
  tactical: [2.34, 1.95, 1.67],
  diorama: [2.1, 1.87, 1.36],
};
const WIND_COLOR = '#c79a68';
/** Storm amber, kept dark: in linear light a brighter fog washes out the mechs and the edge of seen ground. */
const STORM_COLOR = '#6b4726';
/** Storm fog at its height, as density times camera distance, so the tint is as subtle at every zoom. */
const STORM_FOG = 0.45;
const STORM_SKY = 0.22;
const WIND_WIDTH = 0.06;
const RUBBLE_HEIGHT = 0.65;
const FOG_Y = 0.02;
const WEAR_Y = 0.004;
const SCENT_Y = 0.008;
const FORGED_Y = 0.012;
const SURVEY_Y = 0.014;
const DEPOSIT_RING_Y = 0.03;
const LIVE_LINK_Y = 0.035;
const BASE_Y = 0.04;
const PING_RING_Y = 0.06;
/** World width of a radio ping ring's band, the same at every radius (2D strokes a constant 1.5 px). */
const PING_RING_WIDTH = 0.12;
const SELECTION_Y = 0.055;
const SELECTION_TARGET_Y = 0.12;
const BEACON_LINK_Y = 0.42;
const BEACON_ARC_SEGMENTS = 20;
const BEACON_PULSE_RADIUS = 0.13;
const COAT_RING_Y = 0.032;
const COVER_BLOWN_Y = 0.044;
const MISLED_Y = 0.046;
/** The search ring's ink edge, and the coat colour just above it. */
const SEARCH_RING_Y = 0.046;
const SEARCH_RING_COAT_Y = 0.049;
const SIGHT_LINE_Y = 0.35;
/** How much of a hauler shows while it matches the ground, as in 2D. */
const HIDDEN_OPACITY = 0.4;
/** A coated hauler's body is drawn this much smaller in Tactical 3D, inside its coat, as in 2D. */
const COATED_BODY = 0.8;
/** How far behind its middle Tactical 3D's forger hook bends. */
const HOOK_BEND = 0.45;
/** Seconds the ring lasts where a false trail forks off, in Tactical 3D. */
const FORK_RING_S = 0.7;
const HOVER_Y = 0.05;
/** While the pointer rests, the Agent under it is looked up again this often, as Agents walk beneath it. */
const HOVER_REPICK_MS = 100;
const CONTEXT_LOST_GRACE_MS = 1500;
const FIT_ANGLE_EPS = 0.03;
const BEACON_HALO_SPIN = 1.4;
const TAU = Math.PI * 2;
const ARC_SEGMENTS = 28;

/** Reusable dynamic LineSegments pool with cumulative dash distances and zero per-frame allocations. */
class DynamicLinePool {
  readonly line: LineSegments;
  readonly material: LineBasicMaterial | LineDashedMaterial;
  private readonly geo = new BufferGeometry();
  private readonly dashed: boolean;
  private readonly useVertexColors: boolean;
  private posBuf = new Float32Array(0);
  private colBuf = new Float32Array(0);
  private distBuf = new Float32Array(0);
  private vertexCount = 0;

  constructor(scene: Scene, material: LineBasicMaterial | LineDashedMaterial, dashed: boolean, useVertexColors: boolean) {
    this.material = material;
    // Signals, outlines and selection keep their palette colours through the storm.
    this.material.fog = false;
    this.dashed = dashed;
    this.useVertexColors = useVertexColors;
    this.line = new LineSegments(this.geo, this.material);
    this.line.frustumCulled = false;
    this.line.visible = false;
    scene.add(this.line);
  }

  private ensureVertices(neededVerts: number): void {
    const neededFloats = neededVerts * 3;
    if (neededFloats <= this.posBuf.length) return;
    const nextVerts = Math.max(neededVerts, (this.posBuf.length / 3) * 2, 64);
    const nextPos = new Float32Array(nextVerts * 3);
    nextPos.set(this.posBuf);
    this.posBuf = nextPos;
    this.geo.setAttribute('position', new BufferAttribute(this.posBuf, 3));
    if (this.useVertexColors) {
      const nextCol = new Float32Array(nextVerts * 3);
      nextCol.set(this.colBuf);
      this.colBuf = nextCol;
      this.geo.setAttribute('color', new BufferAttribute(this.colBuf, 3));
    }
    if (this.dashed) {
      const nextDist = new Float32Array(nextVerts);
      nextDist.set(this.distBuf);
      this.distBuf = nextDist;
      this.geo.setAttribute('lineDistance', new BufferAttribute(this.distBuf, 1));
    }
  }

  begin(): void {
    this.vertexCount = 0;
  }

  pushSegment(
    x1: number,
    y1: number,
    z1: number,
    x2: number,
    y2: number,
    z2: number,
    color?: Color,
    startDist = 0,
  ): number {
    this.ensureVertices(this.vertexCount + 2);
    const v0 = this.vertexCount;
    const o = v0 * 3;
    this.posBuf[o] = x1;
    this.posBuf[o + 1] = y1;
    this.posBuf[o + 2] = z1;
    this.posBuf[o + 3] = x2;
    this.posBuf[o + 4] = y2;
    this.posBuf[o + 5] = z2;
    if (this.useVertexColors && color) {
      this.colBuf[o] = color.r;
      this.colBuf[o + 1] = color.g;
      this.colBuf[o + 2] = color.b;
      this.colBuf[o + 3] = color.r;
      this.colBuf[o + 4] = color.g;
      this.colBuf[o + 5] = color.b;
    }
    const endDist = startDist + Math.hypot(x2 - x1, y2 - y1, z2 - z1);
    if (this.dashed) {
      this.distBuf[v0] = startDist;
      this.distBuf[v0 + 1] = endDist;
    }
    this.vertexCount += 2;
    return endDist;
  }

  pushRect(cx: number, y: number, cz: number, halfExtent: number, color?: Color): void {
    const x0 = cx - halfExtent;
    const x1 = cx + halfExtent;
    const z0 = cz - halfExtent;
    const z1 = cz + halfExtent;
    let d = 0;
    d = this.pushSegment(x0, y, z0, x1, y, z0, color, d);
    d = this.pushSegment(x1, y, z0, x1, y, z1, color, d);
    d = this.pushSegment(x1, y, z1, x0, y, z1, color, d);
    this.pushSegment(x0, y, z1, x0, y, z0, color, d);
  }

  pushCircle(cx: number, y: number, cz: number, radius: number, segments: number, color?: Color): void {
    let prevX = cx + radius;
    let prevZ = cz;
    let d = 0;
    for (let i = 1; i <= segments; i++) {
      const a = (i / segments) * TAU;
      const nx = cx + Math.cos(a) * radius;
      const nz = cz + Math.sin(a) * radius;
      d = this.pushSegment(prevX, y, prevZ, nx, y, nz, color, d);
      prevX = nx;
      prevZ = nz;
    }
  }

  commit(): void {
    this.line.visible = this.vertexCount > 0;
    this.geo.setDrawRange(0, this.vertexCount);
    if (this.vertexCount === 0) return;
    const posAttr = this.geo.getAttribute('position');
    if (posAttr) posAttr.needsUpdate = true;
    if (this.useVertexColors) {
      const colAttr = this.geo.getAttribute('color');
      if (colAttr) colAttr.needsUpdate = true;
    }
    if (this.dashed) {
      const distAttr = this.geo.getAttribute('lineDistance');
      if (distAttr) distAttr.needsUpdate = true;
    }
  }

  dispose(scene: Scene): void {
    scene.remove(this.line);
    this.geo.dispose();
    this.material.dispose();
  }
}

/** Reusable grow-on-demand InstancedMesh wrapper with clean disposal. */
class DynamicInstancedPool {
  mesh: InstancedMesh | null = null;
  private capacity = 0;
  private readonly scene: Scene | Group;
  private readonly geo: BufferGeometry;
  private readonly mat: MeshBasicMaterial | MeshStandardMaterial;
  private readonly minCap: number;
  private readonly castShadow: boolean;

  constructor(
    scene: Scene | Group,
    geo: BufferGeometry,
    mat: MeshBasicMaterial | MeshStandardMaterial,
    minCap: number,
    castShadow: boolean,
  ) {
    this.scene = scene;
    this.geo = geo;
    this.mat = mat;
    this.minCap = minCap;
    this.castShadow = castShadow;
  }

  ensure(needed: number): { mesh: InstancedMesh; recreated: boolean } {
    if (this.mesh && needed <= this.capacity) {
      return { mesh: this.mesh, recreated: false };
    }
    if (this.mesh) {
      this.scene.remove(this.mesh);
      this.mesh.dispose();
    }
    this.capacity = Math.max(this.minCap, Math.ceil(needed * 1.5));
    const mesh = new InstancedMesh(this.geo, this.mat, this.capacity);
    mesh.castShadow = this.castShadow;
    mesh.receiveShadow = this.castShadow;
    mesh.frustumCulled = false;
    mesh.count = 0;
    this.scene.add(mesh);
    this.mesh = mesh;
    return { mesh, recreated: true };
  }

  dispose(): void {
    if (!this.mesh) return;
    this.scene.remove(this.mesh);
    this.mesh.dispose();
    this.mesh = null;
    this.capacity = 0;
  }
}

/**
 * A radio ping ring: every vertex on the unit circle, with a `band` of -0.5 (inner edge) or +0.5 (outer edge).
 * `createPingRingMaterial` widens the band in world units after the instance's radius scale, so the stroke
 * keeps one width however far the ping has spread, rather than thickening into a band over the Agents.
 */
function createPingRingGeometry(segments = 64): BufferGeometry {
  const positions = new Float32Array((segments + 1) * 2 * 3);
  const bands = new Float32Array((segments + 1) * 2);
  const index: number[] = [];
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * TAU;
    for (let k = 0; k < 2; k++) {
      const v = i * 2 + k;
      positions[v * 3] = Math.cos(a);
      positions[v * 3 + 2] = Math.sin(a);
      bands[v] = k === 0 ? -0.5 : 0.5;
    }
    if (i < segments) {
      const v = i * 2;
      index.push(v, v + 2, v + 1, v + 1, v + 2, v + 3);
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(positions, 3));
  geo.setAttribute('band', new Float32BufferAttribute(bands, 1));
  geo.setIndex(index);
  return geo;
}

function createPingRingMaterial(): MeshBasicMaterial {
  const mat = new MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
    side: DoubleSide,
    fog: false,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.ringWidth = { value: PING_RING_WIDTH };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float band;\nuniform float ringWidth;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n#ifdef USE_INSTANCING\n'
          + 'transformed.xz *= 1.0 + band * ringWidth / max(length(instanceMatrix[0].xyz), 1e-3);\n#endif',
      );
  };
  mat.customProgramCacheKey = () => 'ping-ring-v1';
  return mat;
}

/** Soft particles: unlit discs whose opacity follows a per-instance `fade`, which instance colours cannot carry. */
function createMoteMaterial(): MeshBasicMaterial {
  const mat = new MeshBasicMaterial({
    color: 0xffffff,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    fog: false,
  });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float fade;')
      .replace('#include <color_vertex>', '#include <color_vertex>\nvColor.a *= fade;');
  };
  mat.customProgramCacheKey = () => 'diorama-mote-v1';
  return mat;
}

/** Tactical 3D's mark for a misled hauler (Lure): a red ring round its foot, and the false trail's stripe across its top. */
function createMisledMarkGeometry(): BufferGeometry {
  const ring = new RingGeometry(0.4, 0.48, 20);
  ring.rotateX(-Math.PI / 2);
  const stripe = new PlaneGeometry(0.16, 0.8);
  stripe.rotateZ(-Math.PI / 4);
  stripe.rotateX(-Math.PI / 2);
  stripe.translate(0, 0.4, 0);
  const merged = mergeGeometries([ring, stripe], false);
  ring.dispose();
  stripe.dispose();
  if (!merged) throw new Error('Could not build the misled mark.');
  return merged;
}

/** Flat ring arcs in world units, one draw call however many: the search images Rival guards hold. */
class ArcRingPool {
  readonly mesh: Mesh;
  private readonly geo = new BufferGeometry();
  private readonly mat = new MeshBasicMaterial({ vertexColors: true, side: DoubleSide, fog: false });
  private positions = new Float32Array(0);
  private colors = new Float32Array(0);
  private vertexCount = 0;

  constructor(scene: Scene) {
    this.mesh = new Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  begin(): void {
    this.vertexCount = 0;
  }

  /** The last `fraction` of a clockwise turn from north (-Z), so a ring that runs down empties from the top, as in 2D. */
  pushArc(cx: number, y: number, cz: number, inner: number, outer: number, fraction: number, color: Color): void {
    const share = Math.min(1, Math.max(0, fraction));
    const steps = Math.ceil(share * ARC_SEGMENTS);
    this.ensureVertices(this.vertexCount + steps * 6);
    const from = TAU * (1 - share) - Math.PI / 2;
    for (let i = 0; i < steps; i++) {
      const a = from + (TAU * share * i) / steps;
      const b = from + (TAU * share * (i + 1)) / steps;
      this.vertex(cx, y, cz, inner, a, color);
      this.vertex(cx, y, cz, outer, a, color);
      this.vertex(cx, y, cz, outer, b, color);
      this.vertex(cx, y, cz, inner, a, color);
      this.vertex(cx, y, cz, outer, b, color);
      this.vertex(cx, y, cz, inner, b, color);
    }
  }

  private vertex(cx: number, y: number, cz: number, radius: number, angle: number, color: Color): void {
    const o = this.vertexCount++ * 3;
    this.positions[o] = cx + Math.cos(angle) * radius;
    this.positions[o + 1] = y;
    this.positions[o + 2] = cz + Math.sin(angle) * radius;
    this.colors[o] = color.r;
    this.colors[o + 1] = color.g;
    this.colors[o + 2] = color.b;
  }

  private ensureVertices(needed: number): void {
    if (needed * 3 <= this.positions.length) return;
    const floats = Math.max(needed * 3, this.positions.length * 2);
    const positions = new Float32Array(floats);
    const colors = new Float32Array(floats);
    positions.set(this.positions);
    colors.set(this.colors);
    this.positions = positions;
    this.colors = colors;
    this.geo.setAttribute('position', new BufferAttribute(positions, 3));
    this.geo.setAttribute('color', new BufferAttribute(colors, 3));
  }

  commit(): void {
    this.mesh.visible = this.vertexCount > 0;
    this.geo.setDrawRange(0, this.vertexCount);
    if (this.vertexCount === 0) return;
    this.geo.getAttribute('position').needsUpdate = true;
    this.geo.getAttribute('color').needsUpdate = true;
  }

  dispose(scene: Scene): void {
    scene.remove(this.mesh);
    this.geo.dispose();
    this.mat.dispose();
  }
}

interface AgentPools {
  scout: InstancedMesh;
  hauler: InstancedMesh;
  haulerHidden: InstancedMesh;
  digger: InstancedMesh;
  beacon: InstancedMesh;
  guard: InstancedMesh;
  forger: InstancedMesh;
  forgerCore: InstancedMesh;
  orePayload: InstancedMesh;
  orePayloadHidden: InstancedMesh;
  rubblePayload: InstancedMesh;
  beaconHalo: InstancedMesh;
  fleetRing: InstancedMesh;
  blockedRing: InstancedMesh;
  misledMark: InstancedMesh;
  coatRing: InstancedMesh;
  coatRingHidden: InstancedMesh;
}

interface DioramaRolePool {
  chassis: InstancedMesh;
  rig: InstancedMesh;
  /** The mech material's per-instance `mark`, on the roles Lure marks. The pool then owns copies of its geometries. */
  marks: InstancedBufferAttribute | null;
}

/** Diorama 3D grounding under every mech, and Scout headlamp pools. */
interface DioramaAgentExtras {
  contactShadow: InstancedMesh;
  headlamp: InstancedMesh;
}

type DioramaPools = Record<Role, DioramaRolePool>;

function finalizeInstancedMesh(mesh: InstancedMesh, count: number, hasInstanceColor: boolean): void {
  mesh.count = count;
  if (count > 0) {
    mesh.instanceMatrix.needsUpdate = true;
    if (hasInstanceColor && mesh.instanceColor) {
      mesh.instanceColor.needsUpdate = true;
    }
  }
}

/**
 * Mount the lazy-loaded Three.js terrain diorama and OrbitControls inside `container`.
 * Strictly read-only with respect to `Sim`. Disposes all GPU resources and listeners on `dispose()`.
 */
export function mountMap3D(options: Map3DOptions): Map3DHandle {
  const tracker = new DisposalTracker();
  try {
    return buildMap3D(options, tracker);
  } catch (err) {
    // Setup failed part-way: free whatever it had made, canvas included, before the caller falls back to 2D.
    tracker.disposeAll();
    throw err;
  }
}

/** Builds the scene and its loop, registering everything it makes with `tracker`. */
function buildMap3D(options: Map3DOptions, tracker: DisposalTracker): Map3DHandle {
  const {
    container,
    initialStyle,
    initialBloom,
    initialFollowMode,
    simRef,
    viewFleetRef,
    selectedIdRef,
    followRef,
    speedRef,
    runningRef,
    initialCamera2D,
    onResize,
    onZoomChange,
    onSelect,
    onCancelFollow,
    onSimReset,
    onFallback,
    onBloomFallback,
    onSlow,
  } = options;
  const sim0 = simRef.current!;
  let currentStyle: Map3DStyle = initialStyle;

  let renderer: WebGLRenderer;
  try {
    renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  } catch {
    throw new Error('WebGL could not be initialized.');
  }

  // Neutral: lit colours reach the screen as the live 2D CSS palette has them, with or without Selective Bloom.
  renderer.toneMapping = NoToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

  const dom = renderer.domElement;
  dom.className = 'map3d-canvas';
  dom.setAttribute('aria-label', '3D simulation map. Click an agent to inspect it. Left-drag to pan, right-drag or Shift-drag to orbit and tilt, scroll or pinch to zoom.');
  container.appendChild(dom);
  tracker.add(() => {
    if (dom.parentElement === container) container.removeChild(dom);
  });
  tracker.add(() => {
    renderer.dispose();
  });

  const scene = new Scene();
  const tacticalAgents = new Group();
  const dioramaAgents = new Group();
  tacticalAgents.visible = currentStyle === 'tactical';
  dioramaAgents.visible = currentStyle === 'diorama';
  scene.add(tacticalAgents, dioramaAgents);
  let palette: Palette = readPalette(container);
  const bgBase = new Color(palette.bg);
  const bgColor = new Color(palette.bg);
  scene.background = bgColor;
  const stormColor = new Color(STORM_COLOR);
  const windColor = new Color(WIND_COLOR);
  // On in Diorama 3D from the start, at no density, so the storm's arrival never recompiles a shader mid-run.
  const stormFog = new FogExp2(STORM_COLOR, 0);

  const hudOverlay = new HudOverlay2D(container);
  tracker.add(() => hudOverlay.dispose());

  const billboardLabels = new BillboardLabelLayer3D(scene);
  tracker.add(() => billboardLabels.dispose());

  const camera = new PerspectiveCamera(CAMERA_FOV_DEG, 1, 0.5, 600);
  const controls = new OrbitControls(camera, dom);
  controls.enableDamping = true;
  controls.dampingFactor = 0.12;
  controls.screenSpacePanning = false;
  controls.minPolarAngle = MIN_POLAR_ANGLE;
  controls.maxPolarAngle = MAX_POLAR_ANGLE;
  controls.mouseButtons = { LEFT: MOUSE.PAN, MIDDLE: MOUSE.DOLLY, RIGHT: MOUSE.ROTATE };
  controls.touches = { ONE: TOUCH.PAN, TWO: TOUCH.DOLLY_ROTATE };
  tracker.add(() => controls.dispose());

  // Selective Bloom: one scene pass through EffectComposer, or straight to the screen. Disposed before the renderer.
  const bloom = new SelectiveBloom({
    create: createBloomPipelineFactory(renderer, scene, camera),
    renderDirect: () => renderer.render(scene, camera),
    onFallback: onBloomFallback,
  });
  bloom.setStyle(currentStyle);
  bloom.setEnabled(initialBloom);
  tracker.add(() => bloom.dispose());
  /** HDR target the mech visors and spire tips are lifted to; 0 leaves them as drawn without bloom. */
  const mechGlow = { value: 0 };
  /** Whether glow accents are lifted to HDR this frame: only while bloom actually runs. */
  let glowOn = false;
  const scratchGlow = new Color();
  /** Lift a glow accent's colour to HDR, in place, while bloom runs; otherwise leave it as drawn. */
  const liftGlow = (c: Color): Color => (glowOn ? c.multiplyScalar(glowGain(c)) : c);

  // Lighting: directional key light with PCF shadows + hemisphere night-survey fill.
  const hemiLight = new HemisphereLight('#9ab8c9', palette.bg, 0.9);
  scene.add(hemiLight);
  tracker.add(() => hemiLight.dispose());

  const keyLight = new DirectionalLight('#e6f0f5', 1.45);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(2048, 2048);
  keyLight.shadow.bias = -0.0005;
  keyLight.shadow.normalBias = 0.02;
  scene.add(keyLight);
  scene.add(keyLight.target);
  tracker.add(() => keyLight.dispose());

  // Diorama 3D counter-rim: warm amber-slate from behind, no shadows. Off in Tactical 3D.
  const rimLight = new DirectionalLight('#c99b72', 0.6);
  rimLight.visible = false;
  scene.add(rimLight);
  scene.add(rimLight.target);
  tracker.add(() => rimLight.dispose());

  // Tactical 3D keeps its crisp neutral rig; Diorama 3D switches to a 3-point night survey (moonlit key,
  // night-slate hemisphere fill, warm counter-rim). Both stay untone-mapped so live 2D CSS palette hues hold.
  const LIGHTING: Record<Map3DStyle, {
    sky: string;
    /** Hemisphere ground colour; null follows the live palette background. */
    ground: string | null;
    fill: number;
    key: string;
    keyIntensity: number;
    shadowRadius: number;
    rim: boolean;
  }> = {
    tactical: { sky: '#9ab8c9', ground: null, fill: 0.9, key: '#e6f0f5', keyIntensity: 1.45, shadowRadius: 1, rim: false },
    diorama: { sky: '#7088ab', ground: '#151c27', fill: 0.8, key: '#c9d9f4', keyIntensity: 1.6, shadowRadius: 3, rim: true },
  };
  const applyLighting = () => {
    const rig = LIGHTING[currentStyle];
    hemiLight.color.set(rig.sky);
    hemiLight.groundColor.set(rig.ground ?? palette.bg);
    hemiLight.intensity = rig.fill;
    keyLight.color.set(rig.key);
    keyLight.intensity = rig.keyIntensity;
    keyLight.shadow.radius = rig.shadowRadius;
    rimLight.visible = rig.rim;
  };

  // Each preset's own terrain. Fog tiles and every Signal layer are shared.
  const tacticalWorld = new Group();
  const dioramaWorld = new Group();
  scene.add(tacticalWorld, dioramaWorld);

  // Ground plane (resized per map grid).
  const groundGeo = new PlaneGeometry(1, 1);
  groundGeo.rotateX(-Math.PI / 2);
  const groundMat = new MeshStandardMaterial({ color: palette.ground, roughness: 0.92, metalness: 0.05 });
  const groundMesh = new Mesh(groundGeo, groundMat);
  groundMesh.receiveShadow = true;
  tacticalWorld.add(groundMesh);
  tracker.add(() => groundGeo.dispose());
  tracker.add(() => groundMat.dispose());

  // Camouflage: the two shades of ground as a texture, one texel per cell; null on every other mission.
  let shadeTex: DataTexture | null = null;
  tracker.add(() => shadeTex?.dispose());

  /** Colour a ground material: its palette colour, or the shade texture, lifted so the lit sand keeps its 2D hue. */
  const applyGround = (mat: MeshStandardMaterial, style: Map3DStyle) => {
    if (mat.map !== shadeTex) {
      mat.map = shadeTex;
      mat.needsUpdate = true;
    }
    if (shadeTex) mat.color.setRGB(...SHADE_GAIN[style]);
    else mat.color.set(palette.ground);
  };
  const applyGrounds = () => {
    applyGround(groundMat, 'tactical');
    if (dio) applyGround(dio.groundMat, 'diorama');
  };

  /** Upload a terrain snapshot's shades, or go back to plain ground. */
  const updateShadeTexture = (rgba: Uint8Array | null, w: number, h: number) => {
    if (!rgba && !shadeTex) return;
    if (!rgba || !shadeTex || shadeTex.image.data !== rgba || shadeTex.image.width !== w) {
      shadeTex?.dispose();
      shadeTex = null;
      if (rgba) {
        shadeTex = new DataTexture(rgba, w, h, RGBAFormat);
        shadeTex.colorSpace = SRGBColorSpace;
        shadeTex.magFilter = NearestFilter;
        shadeTex.minFilter = NearestFilter;
        // Row 0 is north, at the top of the ground plane's UVs.
        shadeTex.flipY = true;
      }
    }
    if (shadeTex) shadeTex.needsUpdate = true;
    applyGrounds();
  };

  // Shared terrain geometries & materials (reused across map resizes).
  const rockGeo = new BoxGeometry(1, ROCK_HEIGHT, 1);
  const rockMat = new MeshStandardMaterial({ color: palette.rock, roughness: 0.88, metalness: 0.08 });
  const rubbleGeo = new BoxGeometry(0.92, RUBBLE_HEIGHT, 0.92);
  const rubbleMat = new MeshStandardMaterial({ color: palette.rubble, roughness: 0.95, metalness: 0.02 });
  const fogGeo = new PlaneGeometry(1, 1);
  fogGeo.rotateX(-Math.PI / 2);
  const fogMat = new MeshBasicMaterial({ color: palette.fog });
  tracker.add(() => rockGeo.dispose());
  tracker.add(() => rockMat.dispose());
  tracker.add(() => rubbleGeo.dispose());
  tracker.add(() => rubbleMat.dispose());
  tracker.add(() => fogGeo.dispose());
  tracker.add(() => fogMat.dispose());

  let poolCapacity = 0;
  let rockMesh: InstancedMesh | null = null;
  let rubbleMesh: InstancedMesh | null = null;
  let fogMesh: InstancedMesh | null = null;

  const disposePools = () => {
    for (const mesh of [rockMesh, rubbleMesh, fogMesh]) {
      if (!mesh) continue;
      mesh.removeFromParent();
      mesh.dispose();
    }
    rockMesh = null;
    rubbleMesh = null;
    fogMesh = null;
    poolCapacity = 0;
  };
  tracker.add(disposePools);

  const ensurePools = (capacity: number) => {
    if (capacity <= poolCapacity && rockMesh && rubbleMesh && fogMesh) return;
    disposePools();
    poolCapacity = capacity;

    rockMesh = new InstancedMesh(rockGeo, rockMat, capacity);
    rockMesh.castShadow = true;
    rockMesh.receiveShadow = true;
    rockMesh.frustumCulled = false;
    rockMesh.count = 0;
    tacticalWorld.add(rockMesh);

    rubbleMesh = new InstancedMesh(rubbleGeo, rubbleMat, capacity);
    rubbleMesh.castShadow = true;
    rubbleMesh.receiveShadow = true;
    rubbleMesh.frustumCulled = false;
    rubbleMesh.count = 0;
    tacticalWorld.add(rubbleMesh);

    fogMesh = new InstancedMesh(fogGeo, fogMat, capacity);
    fogMesh.castShadow = false;
    fogMesh.receiveShadow = false;
    fogMesh.frustumCulled = false;
    fogMesh.count = 0;
    scene.add(fogMesh);
  };

  // Diorama 3D assets: procedural PBR maps, vertex-AO terrain, crystals and Base stations. Built on first use,
  // so Tactical 3D never pays for them; every texture, geometry, material and pool is tracked for disposal.
  interface DioramaAssets {
    ground: Mesh;
    groundMat: MeshStandardMaterial;
    groundMaps: Texture[];
    rockMat: MeshStandardMaterial;
    rubbleMat: MeshStandardMaterial;
    crystalMat: MeshStandardMaterial;
    rockGeo: BufferGeometry;
    rubbleGeo: BufferGeometry;
    crystals: DynamicInstancedPool;
    frames: DynamicInstancedPool;
    fills: DynamicInstancedPool;
    strobes: DynamicInstancedPool;
    solids: InstancedMesh;
    motes: InstancedMesh;
    moteFade: InstancedBufferAttribute;
  }
  let dio: DioramaAssets | null = null;
  let dioRockMesh: InstancedMesh | null = null;
  let dioRubbleMesh: InstancedMesh | null = null;
  let dioPoolCapacity = 0;

  const surfaceMaps = (kind: SurfaceKind): SurfaceMaps | null => {
    try {
      const maps = createSurfaceMaps(kind);
      tracker.add(() => maps.roughnessMap.dispose());
      tracker.add(() => maps.normalMap.dispose());
      return maps;
    } catch {
      return null; // No 2D canvas: shade without maps rather than fail the view.
    }
  };

  /** Patch a material so its emissive glow follows vertex AO and per-instance colour (dimming, shimmer). */
  const emissiveFollowsColor = (mat: MeshStandardMaterial, key: string) => {
    mat.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\n#ifdef USE_COLOR\ntotalEmissiveRadiance *= vColor.rgb;\n#endif',
      );
    };
    mat.customProgramCacheKey = () => key;
  };

  const ensureDiorama = (): DioramaAssets => {
    if (dio) return dio;
    const regolith = surfaceMaps('regolith');
    const strata = surfaceMaps('strata');
    const armor = surfaceMaps('armor');

    const groundMaps: Texture[] = [];
    const groundRoughness = regolith?.roughnessMap.clone() ?? null;
    const groundNormal = regolith?.normalMap.clone() ?? null;
    for (const t of [groundRoughness, groundNormal]) {
      if (!t) continue;
      groundMaps.push(t);
      tracker.add(() => t.dispose());
    }
    const dioGroundMat = new MeshStandardMaterial({
      color: palette.ground,
      roughness: 1,
      metalness: 0.03,
      roughnessMap: groundRoughness,
      normalMap: groundNormal,
    });
    dioGroundMat.normalScale.set(0.6, 0.6);
    const ground = new Mesh(groundGeo, dioGroundMat);
    ground.receiveShadow = true;
    ground.scale.copy(groundMesh.scale);
    dioramaWorld.add(ground);
    tracker.add(() => dioGroundMat.dispose());

    const rockMat = new MeshStandardMaterial({
      color: palette.rock,
      vertexColors: true,
      roughness: 1,
      metalness: 0.05,
      flatShading: true,
      roughnessMap: strata?.roughnessMap ?? null,
      normalMap: strata?.normalMap ?? null,
    });
    const rubbleMat = new MeshStandardMaterial({
      color: palette.rubble,
      vertexColors: true,
      roughness: 1,
      metalness: 0.03,
      flatShading: true,
      roughnessMap: regolith?.roughnessMap ?? null,
      normalMap: regolith?.normalMap ?? null,
    });
    const crystalMat = new MeshStandardMaterial({
      color: palette.ore,
      vertexColors: true,
      roughness: 0.22,
      metalness: 0.12,
      flatShading: true,
      emissive: palette.ore,
      emissiveIntensity: CRYSTAL_EMISSIVE,
    });
    emissiveFollowsColor(crystalMat, 'diorama-crystal-v1');
    const frameMat = new MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 1,
      metalness: 0.4,
      roughnessMap: armor?.roughnessMap ?? null,
      normalMap: armor?.normalMap ?? null,
    });
    const strobeMat = new MeshBasicMaterial({ color: 0xffffff });
    for (const mat of [rockMat, rubbleMat, crystalMat, frameMat, strobeMat]) tracker.add(() => mat.dispose());

    // Brushed armour plates on the mechs too.
    if (armor) {
      // three.js multiplies roughness by the map's green channel, and the armour map already carries the 0.42 base.
      mechMat.roughness = 1;
      mechMat.roughnessMap = armor.roughnessMap;
      mechMat.normalMap = armor.normalMap;
      mechMat.normalScale.set(0.45, 0.45);
      mechMat.needsUpdate = true;
    }

    const rockGeo = createBasaltColumnGeometry();
    const rubbleGeo = createRubbleMoundGeometry();
    const shardGeo = createCrystalShardGeometry();
    const station = createBaseStationGeometries();
    for (const geo of [rockGeo, rubbleGeo, shardGeo, station.frame, station.fill, station.strobe]) {
      tracker.add(() => geo.dispose());
    }

    const crystals = new DynamicInstancedPool(dioramaWorld, shardGeo, crystalMat, 64, true);
    const frames = new DynamicInstancedPool(dioramaWorld, station.frame, frameMat, 4, true);
    const fills = new DynamicInstancedPool(dioramaWorld, station.fill, crystalMat, 4, false);
    const strobes = new DynamicInstancedPool(dioramaWorld, station.strobe, strobeMat, 4, false);
    for (const pool of [crystals, frames, fills, strobes]) tracker.add(() => pool.dispose());

    // Cosmetic Physics particles: two fixed pools, two draw calls.
    const chunkMat = new MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.9,
      metalness: 0.03,
      flatShading: true,
      emissive: 0xffffff,
      emissiveIntensity: CHUNK_EMISSIVE,
    });
    emissiveFollowsColor(chunkMat, 'diorama-chunk-v1');
    const moteMat = createMoteMaterial();
    const chunkGeo = createChunkGeometry();
    const moteGeo = createMoteGeometry();
    const moteFade = new InstancedBufferAttribute(new Float32Array(MOTE_CAPACITY), 1);
    moteGeo.setAttribute('fade', moteFade);
    const solids = createInstancedMesh(chunkGeo, chunkMat, SOLID_CAPACITY, false, dioramaWorld);
    const motes = createInstancedMesh(moteGeo, moteMat, MOTE_CAPACITY, false, dioramaWorld);
    for (const item of [chunkGeo, moteGeo, chunkMat, moteMat, solids, motes]) tracker.add(() => item.dispose());

    dio = {
      ground, groundMat: dioGroundMat, groundMaps, rockMat, rubbleMat, crystalMat, rockGeo, rubbleGeo,
      crystals, frames, fills, strobes, solids, motes, moteFade,
    };
    return dio;
  };

  const disposeDioramaTerrainPools = () => {
    for (const mesh of [dioRockMesh, dioRubbleMesh]) {
      if (!mesh) continue;
      mesh.removeFromParent();
      mesh.dispose();
    }
    dioRockMesh = null;
    dioRubbleMesh = null;
    dioPoolCapacity = 0;
  };
  tracker.add(disposeDioramaTerrainPools);

  const ensureDioramaTerrainPools = (assets: DioramaAssets, capacity: number) => {
    if (capacity <= dioPoolCapacity && dioRockMesh && dioRubbleMesh) return;
    disposeDioramaTerrainPools();
    dioPoolCapacity = capacity;
    dioRockMesh = new InstancedMesh(assets.rockGeo, assets.rockMat, capacity);
    dioRubbleMesh = new InstancedMesh(assets.rubbleGeo, assets.rubbleMat, capacity);
    for (const mesh of [dioRockMesh, dioRubbleMesh]) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.count = 0;
      dioramaWorld.add(mesh);
    }
  };

  /** Tint the sky and the distance toward storm amber. Tactical 3D always passes 0. */
  const applyStorm = (storm: number, cameraDistance: number) => {
    stormFog.density = (storm * STORM_FOG) / cameraDistance;
    bgColor.copy(bgBase).lerp(stormColor, storm * STORM_SKY);
  };

  const refreshWorldStyle = () => {
    tacticalWorld.visible = currentStyle === 'tactical';
    dioramaWorld.visible = currentStyle === 'diorama';
    scene.fog = currentStyle === 'diorama' ? stormFog : null;
    applyStorm(0, 1);
    applyLighting();
  };

  // Shared Agent, payload, halo, and ground-ring geometries & materials.
  const tacticalGeos = createTacticalGeometries();
  const forgerCoreGeo = createTacticalForgerCore();
  const orePayloadGeo = new BoxGeometry(0.28, 0.28, 0.28);
  const rubblePayloadGeo = new BoxGeometry(0.32, 0.26, 0.32);
  const beaconHaloGeo = new TorusGeometry(0.66, 0.045, 6, 8);
  beaconHaloGeo.rotateX(Math.PI / 2);
  const fleetRingGeo = new RingGeometry(0.46, 0.56, 20);
  fleetRingGeo.rotateX(-Math.PI / 2);
  const blockedRingGeo = new RingGeometry(0.56, 0.68, 20);
  blockedRingGeo.rotateX(-Math.PI / 2);
  const misledMarkGeo = createMisledMarkGeometry();
  const coatRingGeo = new RingGeometry(DEFAULT_HAULER_RADIUS * COATED_BODY, 0.5, 24);
  coatRingGeo.rotateX(-Math.PI / 2);

  // Per-instance colored materials use white base color so setColorAt applies exact palette hues.
  const agentMat = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.52, metalness: 0.18 });
  /** Unlit, so the stolen colour on a forger's hook matches the trail it lays. */
  const forgerCoreMat = new MeshBasicMaterial({ color: 0xffffff });
  const agentHiddenMat = new MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.52,
    metalness: 0.18,
    transparent: true,
    opacity: HIDDEN_OPACITY,
  });
  const mechGeometries = createMechGeometries();
  const stripeColor = { value: new Color(palette.danger) };
  const mechMat = createMechMaterial(mechGlow, stripeColor);
  const mechHiddenMat = createMechMaterial(mechGlow, stripeColor);
  mechHiddenMat.transparent = true;
  mechHiddenMat.opacity = HIDDEN_OPACITY;
  const contactShadowGeo = createContactShadowGeometry();
  const contactShadowMat = new MeshBasicMaterial({
    color: 0x000000,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    fog: false,
  });
  const headlampGeo = createHeadlampConeGeometry();
  const headlampMat = new MeshBasicMaterial({
    color: '#ffe4bd',
    vertexColors: true,
    transparent: true,
    opacity: 0.3,
    blending: AdditiveBlending,
    depthWrite: false,
    side: DoubleSide,
    fog: false,
  });
  tracker.add(() => contactShadowGeo.dispose());
  tracker.add(() => contactShadowMat.dispose());
  tracker.add(() => headlampGeo.dispose());
  tracker.add(() => headlampMat.dispose());
  const beaconHaloMat = new MeshBasicMaterial({ color: 0xffffff, fog: false });
  const orePayloadMat = new MeshStandardMaterial({ color: palette.ore, roughness: 0.35, metalness: 0.25 });
  const orePayloadHiddenMat = orePayloadMat.clone();
  orePayloadHiddenMat.transparent = true;
  orePayloadHiddenMat.opacity = HIDDEN_OPACITY;
  const rubblePayloadMat = new MeshStandardMaterial({ color: palette.rubble, roughness: 0.92, metalness: 0.04 });
  const fleetRingMat = new MeshBasicMaterial({ color: palette.fleetB, side: DoubleSide, fog: false });
  const blockedRingMat = new MeshBasicMaterial({ color: palette.danger, side: DoubleSide, fog: false });
  const misledMarkMat = new MeshBasicMaterial({ color: palette.danger, side: DoubleSide, fog: false });
  const coatRingMat = new MeshBasicMaterial({ color: 0xffffff, side: DoubleSide, fog: false });
  const coatRingHiddenMat = new MeshBasicMaterial({
    color: 0xffffff,
    side: DoubleSide,
    transparent: true,
    opacity: HIDDEN_OPACITY,
    depthWrite: false,
    fog: false,
  });

  for (const geo of [
    ...Object.values(tacticalGeos), forgerCoreGeo,
    orePayloadGeo, rubblePayloadGeo, beaconHaloGeo, fleetRingGeo, blockedRingGeo, misledMarkGeo, coatRingGeo,
  ]) {
    tracker.add(() => geo.dispose());
  }
  for (const mat of [
    agentMat, forgerCoreMat, agentHiddenMat, mechMat, mechHiddenMat, beaconHaloMat, orePayloadMat, orePayloadHiddenMat, rubblePayloadMat,
    fleetRingMat, blockedRingMat, misledMarkMat, coatRingMat, coatRingHiddenMat,
  ]) {
    tracker.add(() => mat.dispose());
  }
  for (const geometry of Object.values(mechGeometries)) {
    tracker.add(() => geometry.chassis.dispose());
    tracker.add(() => geometry.rig.dispose());
  }

  let agentPoolCapacity = 0;
  let agentPools: AgentPools | null = null;
  let dioramaPools: DioramaPools | null = null;
  let dioramaHaulerHidden: DioramaRolePool | null = null;
  let dioramaExtras: DioramaAgentExtras | null = null;
  let pickTargets: InstancedMesh[] = [];
  let scoutIds = new Int32Array(0);
  let haulerIds = new Int32Array(0);
  let haulerHiddenIds = new Int32Array(0);
  let diggerIds = new Int32Array(0);
  let beaconIds = new Int32Array(0);
  let guardIds = new Int32Array(0);
  let forgerIds = new Int32Array(0);
  const pickIdMap = new Map<InstancedMesh, Int32Array>();

  const refreshAgentStyle = () => {
    tacticalAgents.visible = currentStyle === 'tactical';
    dioramaAgents.visible = currentStyle === 'diorama';
    pickTargets = [];
    pickIdMap.clear();
    if (currentStyle === 'tactical' && agentPools) {
      pickTargets = [
        agentPools.scout,
        agentPools.hauler,
        agentPools.haulerHidden,
        agentPools.digger,
        agentPools.beacon,
        agentPools.guard,
        agentPools.forger,
      ];
      pickIdMap.set(agentPools.scout, scoutIds);
      pickIdMap.set(agentPools.hauler, haulerIds);
      pickIdMap.set(agentPools.haulerHidden, haulerHiddenIds);
      pickIdMap.set(agentPools.digger, diggerIds);
      pickIdMap.set(agentPools.beacon, beaconIds);
      pickIdMap.set(agentPools.guard, guardIds);
      pickIdMap.set(agentPools.forger, forgerIds);
    } else if (currentStyle === 'diorama' && dioramaPools) {
      for (const [role, ids] of [
        ['scout', scoutIds],
        ['hauler', haulerIds],
        ['digger', diggerIds],
        ['beacon', beaconIds],
        ['guard', guardIds],
        ['forger', forgerIds],
      ] as const) {
        const pool = dioramaPools[role];
        pickTargets.push(pool.chassis, pool.rig);
        pickIdMap.set(pool.chassis, ids);
        pickIdMap.set(pool.rig, ids);
      }
      if (dioramaHaulerHidden) {
        pickTargets.push(dioramaHaulerHidden.chassis, dioramaHaulerHidden.rig);
        pickIdMap.set(dioramaHaulerHidden.chassis, haulerHiddenIds);
        pickIdMap.set(dioramaHaulerHidden.rig, haulerHiddenIds);
      }
    }
  };

  const disposeAgentPools = () => {
    if (agentPools) {
      for (const mesh of Object.values(agentPools)) {
        mesh.removeFromParent();
        mesh.dispose();
      }
    }
    if (dioramaPools) {
      for (const pool of Object.values(dioramaPools)) {
        pool.chassis.removeFromParent();
        pool.chassis.dispose();
        if (pool.marks) {
          pool.chassis.geometry.dispose();
          pool.rig.geometry.dispose();
        }
        pool.rig.removeFromParent();
        pool.rig.dispose();
      }
    }
    if (dioramaHaulerHidden) {
      dioramaHaulerHidden.chassis.removeFromParent();
      dioramaHaulerHidden.chassis.dispose();
      dioramaHaulerHidden.rig.removeFromParent();
      dioramaHaulerHidden.rig.dispose();
    }
    if (dioramaExtras) {
      for (const mesh of Object.values(dioramaExtras)) {
        mesh.removeFromParent();
        mesh.dispose();
      }
    }
    agentPools = null;
    dioramaPools = null;
    dioramaHaulerHidden = null;
    dioramaExtras = null;
    pickTargets = [];
    pickIdMap.clear();
    agentPoolCapacity = 0;
  };
  tracker.add(disposeAgentPools);

  const createInstancedMesh = (
    geo: BufferGeometry,
    mat: MeshStandardMaterial | MeshBasicMaterial,
    capacity: number,
    castShadow: boolean,
    parent: Scene | Group = scene,
  ): InstancedMesh => {
    const mesh = new InstancedMesh(geo, mat, capacity);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = castShadow;
    mesh.frustumCulled = false;
    mesh.count = 0;
    parent.add(mesh);
    return mesh;
  };

  const ensureAgentPools = (needed: number): AgentPools => {
    if (needed <= agentPoolCapacity && agentPools && dioramaPools && dioramaHaulerHidden && dioramaExtras) {
      return agentPools;
    }
    disposeAgentPools();
    agentPoolCapacity = Math.max(128, Math.ceil(needed * 1.5));

    agentPools = {
      scout: createInstancedMesh(tacticalGeos.scout, agentMat, agentPoolCapacity, true, tacticalAgents),
      hauler: createInstancedMesh(tacticalGeos.hauler, agentMat, agentPoolCapacity, true, tacticalAgents),
      haulerHidden: createInstancedMesh(tacticalGeos.hauler, agentHiddenMat, agentPoolCapacity, false, tacticalAgents),
      digger: createInstancedMesh(tacticalGeos.digger, agentMat, agentPoolCapacity, true, tacticalAgents),
      beacon: createInstancedMesh(tacticalGeos.beacon, agentMat, agentPoolCapacity, true, tacticalAgents),
      guard: createInstancedMesh(tacticalGeos.guard, agentMat, agentPoolCapacity, true, tacticalAgents),
      forger: createInstancedMesh(tacticalGeos.forger, agentMat, agentPoolCapacity, true, tacticalAgents),
      forgerCore: createInstancedMesh(forgerCoreGeo, forgerCoreMat, agentPoolCapacity, false, tacticalAgents),
      orePayload: createInstancedMesh(orePayloadGeo, orePayloadMat, agentPoolCapacity, true),
      orePayloadHidden: createInstancedMesh(orePayloadGeo, orePayloadHiddenMat, agentPoolCapacity, false),
      rubblePayload: createInstancedMesh(rubblePayloadGeo, rubblePayloadMat, agentPoolCapacity, true),
      beaconHalo: createInstancedMesh(beaconHaloGeo, beaconHaloMat, agentPoolCapacity, false),
      fleetRing: createInstancedMesh(fleetRingGeo, fleetRingMat, agentPoolCapacity, false),
      blockedRing: createInstancedMesh(blockedRingGeo, blockedRingMat, agentPoolCapacity, false),
      misledMark: createInstancedMesh(misledMarkGeo, misledMarkMat, agentPoolCapacity, false),
      coatRing: createInstancedMesh(coatRingGeo, coatRingMat, agentPoolCapacity, false),
      coatRingHidden: createInstancedMesh(coatRingGeo, coatRingHiddenMat, agentPoolCapacity, false),
    };
    const mechPool = (role: Role): DioramaRolePool => {
      const { chassis, rig } = mechGeometries[role];
      const marks = role === 'hauler' || role === 'forger'
        ? new InstancedBufferAttribute(new Float32Array(agentPoolCapacity * 3), 3)
        : null;
      const own = (geo: BufferGeometry) => (marks ? geo.clone().setAttribute('mark', marks) : geo);
      return {
        chassis: createInstancedMesh(own(chassis), mechMat, agentPoolCapacity, true, dioramaAgents),
        rig: createInstancedMesh(own(rig), mechMat, agentPoolCapacity, true, dioramaAgents),
        marks,
      };
    };
    dioramaPools = {
      scout: mechPool('scout'),
      hauler: mechPool('hauler'),
      digger: mechPool('digger'),
      beacon: mechPool('beacon'),
      guard: mechPool('guard'),
      forger: mechPool('forger'),
    };
    dioramaHaulerHidden = {
      chassis: createInstancedMesh(mechGeometries.hauler.chassis, mechHiddenMat, agentPoolCapacity, false, dioramaAgents),
      rig: createInstancedMesh(mechGeometries.hauler.rig, mechHiddenMat, agentPoolCapacity, false, dioramaAgents),
      marks: null,
    };
    dioramaExtras = {
      contactShadow: createInstancedMesh(contactShadowGeo, contactShadowMat, agentPoolCapacity, false, dioramaAgents),
      headlamp: createInstancedMesh(headlampGeo, headlampMat, agentPoolCapacity, false, dioramaAgents),
    };
    scoutIds = new Int32Array(agentPoolCapacity);
    haulerIds = new Int32Array(agentPoolCapacity);
    haulerHiddenIds = new Int32Array(agentPoolCapacity);
    diggerIds = new Int32Array(agentPoolCapacity);
    beaconIds = new Int32Array(agentPoolCapacity);
    guardIds = new Int32Array(agentPoolCapacity);
    forgerIds = new Int32Array(agentPoolCapacity);
    refreshAgentStyle();
    return agentPools;
  };

  // Shared world-layer geometries & materials (Signals, Stigmergy, Ore deposits, survey grid).
  const scentGeo = new PlaneGeometry(SCENT_TILE, SCENT_TILE);
  scentGeo.rotateX(-Math.PI / 2);
  const scentUniforms = { ribbon: { value: 0 }, time: { value: 0 } };
  const scentMat = createScentMaterial(scentUniforms);
  // Forged scent's tell (Lure), for the observer only: a red stripe corner to corner, or a speck when zoomed out.
  const forgedStripeGeo = new PlaneGeometry(0.18, 1.15);
  forgedStripeGeo.rotateX(-Math.PI / 2);
  forgedStripeGeo.rotateY(-Math.PI / 4);
  const forgedSpeckGeo = new PlaneGeometry(0.4, 0.4);
  forgedSpeckGeo.rotateX(-Math.PI / 2);
  // Transparent only to be drawn after the scent under it, whose Max blending would wash the red out.
  const forgedMat = new MeshBasicMaterial({ color: palette.danger, transparent: true, depthWrite: false, fog: false });
  const wearGeo = new PlaneGeometry(1, 1);
  wearGeo.rotateX(-Math.PI / 2);
  const wearMat = new MeshBasicMaterial({ color: 0xffffff });
  const surveyGeo = new PlaneGeometry(0.12, 0.12);
  surveyGeo.rotateX(-Math.PI / 2);
  const surveyMat = new MeshBasicMaterial({ color: palette.line });
  const oreChunkGeo = new DodecahedronGeometry(0.16, 0);
  const oreChunkMat = new MeshStandardMaterial({ color: palette.ore, roughness: 0.35, metalness: 0.25 });
  // Radio pings are thin rings only, as in 2D: no fill over the Agents inside them.
  const pingRingGeo = createPingRingGeometry();
  const pingRingMat = createPingRingMaterial();
  // Diorama 3D: data pulses travelling along Beacon arcs, and the ring under the Agent the pointer is over.
  const beaconPulseGeo = new OctahedronGeometry(BEACON_PULSE_RADIUS, 1);
  const beaconPulseMat = new MeshBasicMaterial({ color: 0xffffff, fog: false });
  const hoverGeo = createHoverReticleGeometry();
  const hoverMat = new MeshBasicMaterial({
    color: palette.ink,
    transparent: true,
    opacity: 0.6,
    depthWrite: false,
    fog: false,
  });
  const hoverMesh = new Mesh(hoverGeo, hoverMat);
  hoverMesh.visible = false;
  scene.add(hoverMesh);

  for (const geo of [scentGeo, forgedStripeGeo, forgedSpeckGeo, wearGeo, surveyGeo, oreChunkGeo, pingRingGeo, beaconPulseGeo, hoverGeo]) {
    tracker.add(() => geo.dispose());
  }
  for (const mat of [scentMat, forgedMat, wearMat, surveyMat, oreChunkMat, pingRingMat, beaconPulseMat, hoverMat]) {
    tracker.add(() => mat.dispose());
  }

  const scentPool = new DynamicInstancedPool(scene, scentGeo, scentMat, 256, false);
  const forgedPool = new DynamicInstancedPool(scene, forgedStripeGeo, forgedMat, 128, false);
  const wearPool = new DynamicInstancedPool(scene, wearGeo, wearMat, 256, false);
  const surveyPool = new DynamicInstancedPool(scene, surveyGeo, surveyMat, 256, false);
  const oreChunkPool = new DynamicInstancedPool(scene, oreChunkGeo, oreChunkMat, 128, true);
  const pingRingPool = new DynamicInstancedPool(scene, pingRingGeo, pingRingMat, 32, false);
  const forkRingPool = new DynamicInstancedPool(scene, pingRingGeo, pingRingMat, 8, false);
  const beaconPulsePool = new DynamicInstancedPool(scene, beaconPulseGeo, beaconPulseMat, 32, false);
  let lastSurveyCount = -1;
  let lastSurveyRef: Float32Array | null = null;

  for (const pool of [scentPool, forgedPool, wearPool, surveyPool, oreChunkPool, pingRingPool, forkRingPool, beaconPulsePool]) {
    tracker.add(() => pool.dispose());
  }

  // Batched dynamic line pools for Base footprints, Common Picture live-links, deposit perimeters, and Beacon links.
  const baseSolidLines = new DynamicLinePool(scene, new LineBasicMaterial({ vertexColors: true }), false, true);
  const baseRivalLines = new DynamicLinePool(
    scene,
    new LineDashedMaterial({ color: palette.danger, dashSize: 0.4, gapSize: 0.3 }),
    true,
    false,
  );
  const liveLinkLines = new DynamicLinePool(
    scene,
    new LineDashedMaterial({
      vertexColors: true,
      dashSize: 0.45,
      gapSize: 0.45,
      transparent: true,
      opacity: HIDDEN_OPACITY,
      depthWrite: false,
    }),
    true,
    true,
  );
  const depositActiveLines = new DynamicLinePool(
    scene,
    new LineDashedMaterial({
      color: palette.ore,
      dashSize: 0.35,
      gapSize: 0.45,
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
    }),
    true,
    false,
  );
  const depositDepletedLines = new DynamicLinePool(
    scene,
    new LineDashedMaterial({
      color: palette.ore,
      dashSize: 0.35,
      gapSize: 0.45,
      transparent: true,
      opacity: 0.15,
      depthWrite: false,
    }),
    true,
    false,
  );
  const beaconActiveLines = new DynamicLinePool(
    scene,
    new LineDashedMaterial({
      color: palette.beacon,
      dashSize: 0.28,
      gapSize: 0.32,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    }),
    true,
    false,
  );
  const beaconDimLines = new DynamicLinePool(
    scene,
    new LineDashedMaterial({
      color: palette.beacon,
      dashSize: 0.28,
      gapSize: 0.32,
      transparent: true,
      opacity: 0.15,
      depthWrite: false,
    }),
    true,
    false,
  );
  const selectionRingLines = new DynamicLinePool(
    scene,
    new LineBasicMaterial({ color: palette.ink }),
    false,
    false,
  );
  const selectionVisionLines = new DynamicLinePool(
    scene,
    new LineDashedMaterial({
      color: palette.ink,
      dashSize: 0.45,
      gapSize: 0.45,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
    }),
    true,
    false,
  );
  const selectionRadioLines = new DynamicLinePool(
    scene,
    new LineDashedMaterial({
      color: palette.radio,
      dashSize: 0.25,
      gapSize: 0.55,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
    }),
    true,
    false,
  );
  const selectionTargetLines = new DynamicLinePool(
    scene,
    new LineBasicMaterial({
      color: palette.ink,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
    }),
    false,
    false,
  );
  // Camouflage, for the observer only: a dashed ring round a hauler whose cover is blown, and guards' lines of sight.
  const coverBlownLines = new DynamicLinePool(
    scene,
    new LineDashedMaterial({
      color: palette.danger,
      dashSize: 0.24,
      gapSize: 0.16,
      fog: false,
    }),
    true,
    false,
  );
  const guardSightLines = new DynamicLinePool(
    scene,
    new LineBasicMaterial({
      color: palette.danger,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      fog: false,
    }),
    false,
    false,
  );
  const searchRings = new ArcRingPool(scene);

  for (const pool of [
    baseSolidLines,
    baseRivalLines,
    liveLinkLines,
    depositActiveLines,
    depositDepletedLines,
    beaconActiveLines,
    beaconDimLines,
    selectionRingLines,
    selectionVisionLines,
    selectionRadioLines,
    selectionTargetLines,
    coverBlownLines,
    guardSightLines,
  ]) {
    tracker.add(() => pool.dispose(scene));
  }
  tracker.add(() => searchRings.dispose(scene));

  // Scratch math objects reused across frames (zero hot-loop allocations).
  const scratchMat = new Matrix4();
  const scratchPos = new Vector3();
  const scratchQuat = new Quaternion();
  const scratchIdentityQuat = new Quaternion();
  const scratchScale = new Vector3(1, 1, 1);
  const scratchOffset = new Vector3();
  const scratchSpherical = new Spherical();
  const scratchUp = new Vector3(0, 1, 0);
  const scratchColor = new Color();
  const raycaster = new Raycaster();
  const scratchNdc = new Vector2();
  const groundPlane = new Plane(new Vector3(0, 1, 0), 0);
  const scratchGroundHit = new Vector3();
  const pickHits: Intersection[] = [];
  const groundColor = new Color(palette.ground);
  const lineColor = new Color(palette.line);
  const trailColor = new Color(palette.trail);
  const fleetBColor = new Color(palette.fleetB);
  const dangerColor = new Color(palette.danger);
  const inkColor = new Color(palette.ink);
  const litShadeGain = new Color().setRGB(...SHADE_GAIN.diorama);
  const coatPaleColor = new Color(palette.coatPale);
  const coatDarkColor = new Color(palette.coatDark);
  const rigScratchColor = new Color();
  const flashColor = new Color(0xffffff);
  const goldColor = new Color('#ffd76a');
  const sparkColor = new Color();
  const setSparkColor = (ore: string) => sparkColor.set(ore).lerp(goldColor, 0.45);
  const scratchAlong = new Vector3();
  const scratchAcross = new Vector3();
  const scratchEuler = new Euler(0, 0, 0, 'YXZ');
  const scratchRigPos = new Vector3();
  const scratchRigQuat = new Quaternion();
  const scratchRigScale = new Vector3();
  const scratchRigMat = new Matrix4();
  const scratchChassisMat = new Matrix4();

  const writeOrientedAgent = (mesh: InstancedMesh, idx: number, wx: number, wz: number, yaw: number) => {
    scratchPos.set(wx, 0, wz);
    scratchQuat.setFromAxisAngle(scratchUp, yaw);
    scratchScale.set(1, 1, 1);
    scratchMat.compose(scratchPos, scratchQuat, scratchScale);
    mesh.setMatrixAt(idx, scratchMat);
    mesh.setColorAt(idx, scratchColor);
  };

  /** Camouflage: what Rival guards see and look for, for the observer only, and left out when zoomed far out. */
  const applyGuardMarks = (snap: AgentFrameSnapshot, cellPx: number) => {
    const detailed = cellPx >= DETAIL_CELL_PX;
    guardSightLines.begin();
    searchRings.begin();
    if (detailed) {
      for (let i = 0; i < snap.sightLineCount; i++) {
        const o = i * 4;
        const l = snap.sightLines;
        guardSightLines.pushSegment(l[o], SIGHT_LINE_Y, l[o + 1], l[o + 2], SIGHT_LINE_Y, l[o + 3]);
      }
      for (let i = 0; i < snap.count; i++) {
        const p = snap.agents[i];
        if (p.huntedCoat === null) continue;
        // Edged in ink, or a dark coat's ring would be lost on dark ground.
        searchRings.pushArc(p.wx, SEARCH_RING_Y, p.wz, 0.67, 0.93, p.huntLeft, inkColor);
        searchRings.pushArc(p.wx, SEARCH_RING_COAT_Y, p.wz, 0.71, 0.89, p.huntLeft, p.huntedCoat ? coatDarkColor : coatPaleColor);
      }
    }
    guardSightLines.commit();
    searchRings.commit();
  };

  const applyAgentSnapshot = (
    snap: AgentFrameSnapshot,
    animFrame: AgentAnimationFrame | null,
    physics: CosmeticPhysicsFrame | null,
    cellPx: number,
  ) => {
    applyGuardMarks(snap, cellPx);
    const pools = ensureAgentPools(snap.count);

    let scoutCount = 0;
    let haulerCount = 0;
    let haulerHiddenCount = 0;
    let diggerCount = 0;
    let beaconCount = 0;
    let guardCount = 0;
    let forgerCount = 0;
    let forkRingCount = 0;
    let oreCount = 0;
    let oreHiddenCount = 0;
    let rubbleCount = 0;
    let haloCount = 0;
    let fleetRingCount = 0;
    let blockedRingCount = 0;
    let misledCount = 0;
    let coatRingCount = 0;
    let coatRingHiddenCount = 0;
    let shadowCount = 0;
    let headlampCount = 0;

    coverBlownLines.begin();

    const haloYaw = snap.ambientTime * BEACON_HALO_SPIN;
    const isDiorama = currentStyle === 'diorama' && dioramaPools != null && animFrame != null;

    for (let i = 0; i < snap.count; i++) {
      const p = snap.agents[i];
      scratchColor.set(p.color);
      if (p.rigColor) rigScratchColor.set(p.rigColor);
      else rigScratchColor.copy(scratchColor);

      if (isDiorama && dioramaPools && animFrame) {
        const pose = animFrame.poses[i];
        // Camouflage: the body wears the coat, and the cradle keeps the colour of what the hauler is doing.
        if (p.coat !== null) {
          scratchColor.copy(p.coat ? coatDarkColor : coatPaleColor);
          scratchColor.multiply(litShadeGain);
        }
        if (pose.flash > 0) {
          scratchColor.lerp(flashColor, pose.flash * 0.55);
          rigScratchColor.lerp(flashColor, pose.flash * 0.55);
        }
        const xzScale = (p.role === 'hauler' ? p.radiusScale / DEFAULT_HAULER_RADIUS : 1) * pose.bodyScaleXZ;
        // +X is forward in roleGeometries: yaw around Y, roll around X, pitch around Z.
        const lean = physics?.suspension;
        const bodyLift = pose.bodyLift + (lean ? lean[i * 3 + 2] : 0);
        scratchPos.set(p.wx, bodyLift, p.wz);
        scratchEuler.set(
          pose.bodyRoll + (lean ? lean[i * 3 + 1] : 0),
          p.yaw + pose.bodyYaw,
          pose.bodyPitch + (lean ? lean[i * 3] : 0),
          'YXZ',
        );
        scratchQuat.setFromEuler(scratchEuler);
        scratchScale.set(xzScale, 1, xzScale);
        scratchChassisMat.compose(scratchPos, scratchQuat, scratchScale);

        const pivot = mechGeometries[p.role].pivot;
        scratchRigPos.set(pivot.x, pivot.y + pose.rigLift, pivot.z);
        scratchEuler.set(pose.rigRoll, pose.rigYaw, pose.rigPitch, 'YXZ');
        scratchRigQuat.setFromEuler(scratchEuler);
        const flareScale = 1 + pose.shieldFlare * 0.08;
        scratchRigScale.set(flareScale, pose.rigScaleY, flareScale);
        scratchRigMat.compose(scratchRigPos, scratchRigQuat, scratchRigScale);
        scratchMat.multiplyMatrices(scratchChassisMat, scratchRigMat);

        if (p.role === 'hauler' && p.hidden && dioramaHaulerHidden) {
          const roleIdx = haulerHiddenCount++;
          haulerHiddenIds[roleIdx] = p.id;
          dioramaHaulerHidden.chassis.setMatrixAt(roleIdx, scratchChassisMat);
          dioramaHaulerHidden.chassis.setColorAt(roleIdx, scratchColor);
          dioramaHaulerHidden.rig.setMatrixAt(roleIdx, scratchMat);
          dioramaHaulerHidden.rig.setColorAt(roleIdx, rigScratchColor);
        } else {
          const rolePool = dioramaPools[p.role];
          let roleIdx = 0;
          switch (p.role) {
            case 'scout':
              roleIdx = scoutCount++;
              scoutIds[roleIdx] = p.id;
              break;
            case 'hauler':
              roleIdx = haulerCount++;
              haulerIds[roleIdx] = p.id;
              break;
            case 'digger':
              roleIdx = diggerCount++;
              diggerIds[roleIdx] = p.id;
              break;
            case 'beacon':
              roleIdx = beaconCount++;
              beaconIds[roleIdx] = p.id;
              if (p.plantedBeacon) {
                scratchPos.set(p.wx, 0.78 + pose.rigLift, p.wz);
                scratchQuat.setFromAxisAngle(scratchUp, haloYaw);
                scratchScale.set(1, 1, 1);
                scratchRigMat.compose(scratchPos, scratchQuat, scratchScale);
                pools.beaconHalo.setMatrixAt(haloCount, scratchRigMat);
                pools.beaconHalo.setColorAt(haloCount, liftGlow(scratchGlow.copy(scratchColor)));
                haloCount++;
              }
              break;
            case 'guard':
              roleIdx = guardCount++;
              guardIds[roleIdx] = p.id;
              break;
            case 'forger':
              roleIdx = forgerCount++;
              forgerIds[roleIdx] = p.id;
              break;
          }
          rolePool.chassis.setMatrixAt(roleIdx, scratchChassisMat);
          rolePool.chassis.setColorAt(roleIdx, scratchColor);
          rolePool.rig.setMatrixAt(roleIdx, scratchMat);
          rolePool.rig.setColorAt(roleIdx, rigScratchColor);
          rolePool.marks?.setXYZ(roleIdx, pose.dim, pose.stripe, pose.drained);
        }
        if (dioramaExtras && !p.hidden) {
          // Contact shadow: a soft disc grounding the mech, sized to its body.
          scratchPos.set(p.wx, 0.012, p.wz);
          scratchScale.set(xzScale, 1, xzScale);
          scratchMat.compose(scratchPos, scratchIdentityQuat, scratchScale);
          dioramaExtras.contactShadow.setMatrixAt(shadowCount++, scratchMat);
          if (p.role === 'scout') {
            // Headlamp pool cast forward along the Scout's heading.
            scratchPos.set(p.wx, 0.016, p.wz);
            scratchQuat.setFromAxisAngle(scratchUp, p.yaw);
            scratchScale.set(1, 1, 1);
            scratchMat.compose(scratchPos, scratchQuat, scratchScale);
            dioramaExtras.headlamp.setMatrixAt(headlampCount++, scratchMat);
          }
        }

        if (p.carryingOre) {
          scratchPos.set(p.wx, 0.66 + pose.payloadLift + bodyLift, p.wz);
          scratchScale.set(1, 1, 1);
          scratchMat.compose(scratchPos, scratchIdentityQuat, scratchScale);
          if (p.hidden) pools.orePayloadHidden.setMatrixAt(oreHiddenCount++, scratchMat);
          else pools.orePayload.setMatrixAt(oreCount++, scratchMat);
        }

        if (p.carryingRubble) {
          scratchPos.set(p.wx, 0.62 + pose.payloadLift + bodyLift, p.wz);
          scratchQuat.setFromAxisAngle(scratchUp, p.yaw);
          scratchScale.set(1, 1, 1);
          scratchMat.compose(scratchPos, scratchQuat, scratchScale);
          pools.rubblePayload.setMatrixAt(rubbleCount++, scratchMat);
        }
      } else {
        switch (p.role) {
          case 'scout':
            scoutIds[scoutCount] = p.id;
            writeOrientedAgent(pools.scout, scoutCount++, p.wx, p.wz, p.yaw);
            break;
          case 'hauler': {
            const rad = p.coat !== null ? p.radiusScale * COATED_BODY : p.radiusScale;
            scratchPos.set(p.wx, 0, p.wz);
            scratchScale.set(rad, 1, rad);
            scratchMat.compose(scratchPos, scratchIdentityQuat, scratchScale);
            if (p.hidden) {
              haulerHiddenIds[haulerHiddenCount] = p.id;
              pools.haulerHidden.setMatrixAt(haulerHiddenCount, scratchMat);
              pools.haulerHidden.setColorAt(haulerHiddenCount, scratchColor);
              haulerHiddenCount++;
            } else {
              haulerIds[haulerCount] = p.id;
              pools.hauler.setMatrixAt(haulerCount, scratchMat);
              pools.hauler.setColorAt(haulerCount, scratchColor);
              haulerCount++;
            }
            break;
          }
          case 'digger':
            diggerIds[diggerCount] = p.id;
            writeOrientedAgent(pools.digger, diggerCount++, p.wx, p.wz, p.yaw);
            break;
          case 'beacon':
            beaconIds[beaconCount] = p.id;
            scratchPos.set(p.wx, 0, p.wz);
            scratchScale.set(1, 1, 1);
            scratchMat.compose(scratchPos, scratchIdentityQuat, scratchScale);
            pools.beacon.setMatrixAt(beaconCount, scratchMat);
            pools.beacon.setColorAt(beaconCount, scratchColor);
            beaconCount++;

            if (p.plantedBeacon) {
              scratchPos.set(p.wx, 0.38, p.wz);
              scratchQuat.setFromAxisAngle(scratchUp, haloYaw);
              scratchMat.compose(scratchPos, scratchQuat, scratchScale);
              pools.beaconHalo.setMatrixAt(haloCount, scratchMat);
              pools.beaconHalo.setColorAt(haloCount, scratchColor);
              haloCount++;
            }
            break;
          case 'guard':
            guardIds[guardCount] = p.id;
            writeOrientedAgent(pools.guard, guardCount++, p.wx, p.wz, p.yaw);
            break;
          case 'forger':
            forgerIds[forgerCount] = p.id;
            if (p.forgePhase) {
              const pitch = hookPitch(p.forgePhase, p.phaseAge);
              // Raised about its bend, which stays on the ground.
              scratchPos.set(p.wx, Math.sin(pitch) * HOOK_BEND, p.wz);
              scratchEuler.set(0, p.yaw + p.aim, pitch, 'YXZ');
              scratchQuat.setFromEuler(scratchEuler);
              scratchMat.compose(scratchPos, scratchQuat, scratchScale.set(1, 1, 1));
              pools.forger.setMatrixAt(forgerCount, scratchMat);
              pools.forger.setColorAt(forgerCount, scratchColor);
              pools.forgerCore.setMatrixAt(forgerCount, scratchMat);
              pools.forgerCore.setColorAt(forgerCount, rigScratchColor.multiplyScalar(HOOK_GLOW[p.forgePhase]));
              if (p.fork.shown && p.phaseAge < FORK_RING_S) {
                const age = p.phaseAge / FORK_RING_S;
                const radius = 0.4 + 1.2 * age;
                scratchPos.set(p.fork.wx, PING_RING_Y, p.fork.wz);
                scratchMat.compose(scratchPos, scratchIdentityQuat, scratchScale.set(radius, 1, radius));
                const { mesh } = forkRingPool.ensure(snap.count);
                mesh.setMatrixAt(forkRingCount, scratchMat);
                mesh.setColorAt(forkRingCount++, scratchColor.set(p.rigColor ?? palette.trail).multiplyScalar(1 - age));
              }
              forgerCount++;
            }
            break;
        }

        if (p.carryingOre) {
          const bob = Math.sin(snap.ambientTime * 3.5 + p.id) * 0.03;
          scratchPos.set(p.wx, 0.58 + bob, p.wz);
          scratchScale.set(1, 1, 1);
          scratchMat.compose(scratchPos, scratchIdentityQuat, scratchScale);
          if (p.hidden) pools.orePayloadHidden.setMatrixAt(oreHiddenCount++, scratchMat);
          else pools.orePayload.setMatrixAt(oreCount++, scratchMat);
        }

        if (p.carryingRubble) {
          scratchPos.set(p.wx, 0.59, p.wz);
          scratchQuat.setFromAxisAngle(scratchUp, p.yaw);
          scratchScale.set(1, 1, 1);
          scratchMat.compose(scratchPos, scratchQuat, scratchScale);
          pools.rubblePayload.setMatrixAt(rubbleCount++, scratchMat);
        }
      }

      if (p.coat !== null && !isDiorama) {
        scratchPos.set(p.wx, COAT_RING_Y, p.wz);
        scratchScale.set(1, 1, 1);
        scratchMat.compose(scratchPos, scratchIdentityQuat, scratchScale);
        const coatColor = p.coat ? coatDarkColor : coatPaleColor;
        if (p.hidden) {
          pools.coatRingHidden.setMatrixAt(coatRingHiddenCount, scratchMat);
          pools.coatRingHidden.setColorAt(coatRingHiddenCount, coatColor);
          coatRingHiddenCount++;
        } else {
          pools.coatRing.setMatrixAt(coatRingCount, scratchMat);
          pools.coatRing.setColorAt(coatRingCount, coatColor);
          coatRingCount++;
        }
      }

      if (p.coverBlown) {
        coverBlownLines.pushCircle(p.wx, COVER_BLOWN_Y, p.wz, 0.6, 24);
      }

      if (p.misled && !isDiorama) {
        scratchPos.set(p.wx, MISLED_Y, p.wz);
        scratchScale.set(1, 1, 1);
        scratchMat.compose(scratchPos, scratchIdentityQuat, scratchScale);
        pools.misledMark.setMatrixAt(misledCount++, scratchMat);
      }

      if (p.fleetRing) {
        scratchPos.set(p.wx, 0.03, p.wz);
        scratchScale.set(1, 1, 1);
        scratchMat.compose(scratchPos, scratchIdentityQuat, scratchScale);
        pools.fleetRing.setMatrixAt(fleetRingCount++, scratchMat);
      }

      if (p.blockedRing) {
        scratchPos.set(p.wx, 0.035, p.wz);
        scratchScale.set(1, 1, 1);
        scratchMat.compose(scratchPos, scratchIdentityQuat, scratchScale);
        pools.blockedRing.setMatrixAt(blockedRingCount++, scratchMat);
      }
    }

    if (isDiorama && dioramaPools) {
      finalizeInstancedMesh(dioramaPools.scout.chassis, scoutCount, true);
      finalizeInstancedMesh(dioramaPools.scout.rig, scoutCount, true);
      finalizeInstancedMesh(dioramaPools.hauler.chassis, haulerCount, true);
      finalizeInstancedMesh(dioramaPools.hauler.rig, haulerCount, true);
      if (dioramaHaulerHidden) {
        finalizeInstancedMesh(dioramaHaulerHidden.chassis, haulerHiddenCount, true);
        finalizeInstancedMesh(dioramaHaulerHidden.rig, haulerHiddenCount, true);
      }
      finalizeInstancedMesh(dioramaPools.digger.chassis, diggerCount, true);
      finalizeInstancedMesh(dioramaPools.digger.rig, diggerCount, true);
      finalizeInstancedMesh(dioramaPools.beacon.chassis, beaconCount, true);
      finalizeInstancedMesh(dioramaPools.beacon.rig, beaconCount, true);
      finalizeInstancedMesh(dioramaPools.guard.chassis, guardCount, true);
      finalizeInstancedMesh(dioramaPools.guard.rig, guardCount, true);
      finalizeInstancedMesh(dioramaPools.forger.chassis, forgerCount, true);
      finalizeInstancedMesh(dioramaPools.forger.rig, forgerCount, true);
      for (const { marks } of [dioramaPools.hauler, dioramaPools.forger]) if (marks) marks.needsUpdate = true;
      if (dioramaExtras) {
        finalizeInstancedMesh(dioramaExtras.contactShadow, shadowCount, false);
        finalizeInstancedMesh(dioramaExtras.headlamp, headlampCount, false);
      }
    } else {
      finalizeInstancedMesh(pools.scout, scoutCount, true);
      finalizeInstancedMesh(pools.hauler, haulerCount, true);
      finalizeInstancedMesh(pools.haulerHidden, haulerHiddenCount, true);
      finalizeInstancedMesh(pools.digger, diggerCount, true);
      finalizeInstancedMesh(pools.beacon, beaconCount, true);
      finalizeInstancedMesh(pools.guard, guardCount, true);
      finalizeInstancedMesh(pools.forger, forgerCount, true);
      finalizeInstancedMesh(pools.forgerCore, forgerCount, true);
    }
    finalizeInstancedMesh(pools.beaconHalo, haloCount, true);
    finalizeInstancedMesh(pools.orePayload, oreCount, false);
    finalizeInstancedMesh(pools.orePayloadHidden, oreHiddenCount, false);
    finalizeInstancedMesh(pools.rubblePayload, rubbleCount, false);
    finalizeInstancedMesh(pools.fleetRing, fleetRingCount, false);
    finalizeInstancedMesh(pools.blockedRing, blockedRingCount, false);
    finalizeInstancedMesh(pools.misledMark, misledCount, false);
    finalizeInstancedMesh(pools.coatRing, coatRingCount, true);
    finalizeInstancedMesh(pools.coatRingHidden, coatRingHiddenCount, true);
    if (forkRingPool.mesh) finalizeInstancedMesh(forkRingPool.mesh, forkRingCount, true);
    coverBlownLines.commit();
  };

  const applyTerrainSnapshot = (snap: TerrainSnapshot, grid: Sim['grid']) => {
    const gridSize = grid.size;
    updateShadeTexture(snap.groundRgba, grid.w, grid.h);
    ensurePools(gridSize);
    if (!rockMesh || !rubbleMesh || !fogMesh) return;

    scratchScale.set(1, 1, 1);
    for (let i = 0; i < snap.rockCount; i++) {
      scratchPos.set(snap.rockCoords[i * 2], ROCK_HEIGHT / 2, snap.rockCoords[i * 2 + 1]);
      scratchMat.compose(scratchPos, scratchIdentityQuat, scratchScale);
      rockMesh.setMatrixAt(i, scratchMat);
    }
    rockMesh.count = snap.rockCount;
    rockMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < snap.rubbleCount; i++) {
      const o = i * 3;
      const sy = snap.rubbleData[o + 2];
      scratchPos.set(snap.rubbleData[o], (RUBBLE_HEIGHT * sy) / 2, snap.rubbleData[o + 1]);
      scratchScale.set(1, sy, 1);
      scratchMat.compose(scratchPos, scratchIdentityQuat, scratchScale);
      rubbleMesh.setMatrixAt(i, scratchMat);
    }
    rubbleMesh.count = snap.rubbleCount;
    rubbleMesh.instanceMatrix.needsUpdate = true;

    scratchScale.set(1, 1, 1);
    for (let i = 0; i < snap.fogCount; i++) {
      scratchPos.set(snap.fogCoords[i * 2], FOG_Y, snap.fogCoords[i * 2 + 1]);
      scratchMat.compose(scratchPos, scratchIdentityQuat, scratchScale);
      fogMesh.setMatrixAt(i, scratchMat);
    }
    fogMesh.count = snap.fogCount;
    fogMesh.instanceMatrix.needsUpdate = true;

    // Hidden in Tactical 3D: switching to 3D+ resets the terrain cache, which rebuilds it then.
    if (dio && currentStyle === 'diorama') applyDioramaTerrain(dio, snap, gridSize);
  };

  /** Basalt columns and Rubble mounds, varied per cell; unseen cells are already absent from the snapshot. */
  const applyDioramaTerrain = (assets: DioramaAssets, snap: TerrainSnapshot, gridSize: number) => {
    ensureDioramaTerrainPools(assets, gridSize);
    if (!dioRockMesh || !dioRubbleMesh) return;
    for (let i = 0; i < snap.rockCount; i++) {
      const v = i * 3;
      scratchPos.set(snap.rockCoords[i * 2], 0, snap.rockCoords[i * 2 + 1]);
      scratchQuat.setFromAxisAngle(scratchUp, snap.rockVariants[v + 1] * (Math.PI / 2));
      scratchScale.set(1, ROCK_HEIGHT * snap.rockVariants[v], 1);
      scratchMat.compose(scratchPos, scratchQuat, scratchScale);
      dioRockMesh.setMatrixAt(i, scratchMat);
      dioRockMesh.setColorAt(i, scratchColor.setScalar(snap.rockVariants[v + 2]));
    }
    finalizeInstancedMesh(dioRockMesh, snap.rockCount, true);

    for (let i = 0; i < snap.rubbleCount; i++) {
      const o = i * 3;
      const v = i * 2;
      scratchPos.set(snap.rubbleData[o], 0, snap.rubbleData[o + 1]);
      scratchQuat.setFromAxisAngle(scratchUp, snap.rubbleVariants[v] * (Math.PI / 2));
      scratchScale.set(0.98, RUBBLE_HEIGHT * snap.rubbleData[o + 2] * 1.1, 0.98);
      scratchMat.compose(scratchPos, scratchQuat, scratchScale);
      dioRubbleMesh.setMatrixAt(i, scratchMat);
      dioRubbleMesh.setColorAt(i, scratchColor.setScalar(snap.rubbleVariants[v + 1]));
    }
    finalizeInstancedMesh(dioRubbleMesh, snap.rubbleCount, true);
  };

  const applyWorldLayersSnapshot = (snap: WorldLayersSnapshot, cellPx: number) => {
    const diorama = currentStyle === 'diorama';

    // 1. Fleet scent trails (Signals): flat tiles, or in Diorama 3D soft shimmering ribbons.
    scentUniforms.ribbon.value = diorama ? 1 : 0;
    scentUniforms.time.value = snap.signalSec;
    if (snap.scentCount > 0 || scentPool.mesh) {
      if (snap.scentCount > 0) {
        const { mesh } = scentPool.ensure(snap.scentCount);
        const tile = diorama ? SCENT_RIBBON_SCALE : 1;
        scratchScale.set(tile, 1, tile);
        for (let i = 0; i < snap.scentCount; i++) {
          const o = i * 4;
          scratchPos.set(snap.scentData[o], SCENT_Y, snap.scentData[o + 1]);
          scratchMat.compose(scratchPos, scratchIdentityQuat, scratchScale);
          mesh.setMatrixAt(i, scratchMat);
          const alpha = snap.scentData[o + 2];
          const slot = snap.scentData[o + 3];
          const base = slot === SCENT_COLOR_DANGER ? dangerColor : slot === SCENT_COLOR_FLEET_B ? fleetBColor : trailColor;
          scratchColor.copy(base).multiplyScalar(alpha);
          mesh.setColorAt(i, scratchColor);
        }
      }
      if (scentPool.mesh) finalizeInstancedMesh(scentPool.mesh, snap.scentCount, true);
    }

    // 1b. Forged scent's tell (Lure).
    if (snap.forgedScentCount > 0) {
      const { mesh } = forgedPool.ensure(snap.forgedScentCount);
      mesh.geometry = cellPx >= STRIPE_CELL_PX ? forgedStripeGeo : forgedSpeckGeo;
      mesh.renderOrder = 1;
      scratchScale.set(1, 1, 1);
      for (let i = 0; i < snap.forgedScentCount; i++) {
        scratchPos.set(snap.forgedScentData[i * 2], FORGED_Y, snap.forgedScentData[i * 2 + 1]);
        mesh.setMatrixAt(i, scratchMat.compose(scratchPos, scratchIdentityQuat, scratchScale));
      }
    }
    if (forgedPool.mesh) finalizeInstancedMesh(forgedPool.mesh, snap.forgedScentCount, false);

    // 2. Worn paths (Stigmergy).
    if (snap.wearCount > 0 || wearPool.mesh) {
      if (snap.wearCount > 0) {
        const { mesh } = wearPool.ensure(snap.wearCount);
        scratchScale.set(1, 1, 1);
        for (let i = 0; i < snap.wearCount; i++) {
          const o = i * 3;
          scratchPos.set(snap.wearData[o], WEAR_Y, snap.wearData[o + 1]);
          scratchMat.compose(scratchPos, scratchIdentityQuat, scratchScale);
          mesh.setMatrixAt(i, scratchMat);
          scratchColor.copy(groundColor).lerp(lineColor, snap.wearData[o + 2]);
          mesh.setColorAt(i, scratchColor);
        }
      }
      if (wearPool.mesh) finalizeInstancedMesh(wearPool.mesh, snap.wearCount, true);
    }

    // 3. Survey grid markers (rebuilt only when grid dimensions change).
    if (snap.showSurveyGrid && snap.surveyCount > 0) {
      const { mesh, recreated } = surveyPool.ensure(snap.surveyCount);
      if (recreated || snap.surveyCount !== lastSurveyCount || snap.surveyCoords !== lastSurveyRef) {
        scratchScale.set(1, 1, 1);
        for (let i = 0; i < snap.surveyCount; i++) {
          scratchPos.set(snap.surveyCoords[i * 2], SURVEY_Y, snap.surveyCoords[i * 2 + 1]);
          scratchMat.compose(scratchPos, scratchIdentityQuat, scratchScale);
          mesh.setMatrixAt(i, scratchMat);
        }
        finalizeInstancedMesh(mesh, snap.surveyCount, false);
        lastSurveyCount = snap.surveyCount;
        lastSurveyRef = snap.surveyCoords;
      }
      mesh.visible = true;
    } else if (surveyPool.mesh) {
      surveyPool.mesh.visible = false;
    }

    // 4. Base footprints (solid player/allied, dashed Rival).
    baseSolidLines.begin();
    baseRivalLines.begin();
    for (let i = 0; i < snap.baseCount; i++) {
      const b = snap.bases[i];
      if (b.dashed) {
        baseRivalLines.pushRect(b.wx, BASE_Y, b.wz, 1.5);
      } else {
        scratchColor.set(b.color);
        baseSolidLines.pushRect(b.wx, BASE_Y, b.wz, 1.5, scratchColor);
      }
    }
    baseSolidLines.commit();
    baseRivalLines.commit();

    // 5. Common Picture live-link radii (Signals).
    liveLinkLines.begin();
    for (let i = 0; i < snap.liveLinkCount; i++) {
      const l = snap.liveLinks[i];
      scratchColor.set(l.color);
      liveLinkLines.pushCircle(l.wx, LIVE_LINK_Y, l.wz, l.radius, 48, scratchColor);
    }
    liveLinkLines.commit();

    // 6. Ore deposits (dashed perimeters) & remaining/dropped Ore clusters.
    depositActiveLines.begin();
    depositDepletedLines.begin();
    for (let i = 0; i < snap.depositPerimeterCount; i++) {
      const d = snap.depositPerimeters[i];
      if (d.depleted) {
        depositDepletedLines.pushCircle(d.wx, DEPOSIT_RING_Y, d.wz, d.radius, 32);
      } else {
        depositActiveLines.pushCircle(d.wx, DEPOSIT_RING_Y, d.wz, d.radius, 32);
      }
    }
    depositActiveLines.commit();
    depositDepletedLines.commit();

    // Diorama 3D draws deposits as crystals, so only loose (dropped) Ore stays as chunks there.
    const chunkCount = currentStyle === 'diorama' ? snap.droppedChunkCount : snap.oreChunkCount;
    if (chunkCount > 0 || oreChunkPool.mesh) {
      if (chunkCount > 0) {
        const { mesh } = oreChunkPool.ensure(chunkCount);
        for (let i = 0; i < chunkCount; i++) {
          const o = i * 4;
          const s = snap.oreChunkData[o + 2];
          scratchPos.set(snap.oreChunkData[o], 0.13 * s, snap.oreChunkData[o + 1]);
          scratchQuat.setFromAxisAngle(scratchUp, snap.oreChunkData[o + 3]);
          scratchScale.set(s, s, s);
          scratchMat.compose(scratchPos, scratchQuat, scratchScale);
          mesh.setMatrixAt(i, scratchMat);
        }
      }
      if (oreChunkPool.mesh) finalizeInstancedMesh(oreChunkPool.mesh, chunkCount, false);
    }

    if (currentStyle === 'diorama' && dio) applyDioramaWorld(dio, snap);

    // 7. Radio ping Signals (expanding thin rings).
    if (snap.radioPingCount > 0 || pingRingPool.mesh) {
      if (snap.radioPingCount > 0) {
        const { mesh: ringMesh } = pingRingPool.ensure(snap.radioPingCount);

        for (let i = 0; i < snap.radioPingCount; i++) {
          const p = snap.radioPings[i];
          scratchPos.set(p.wx, PING_RING_Y, p.wz);
          scratchScale.set(p.radius, 1, p.radius);
          scratchMat.compose(scratchPos, scratchIdentityQuat, scratchScale);
          ringMesh.setMatrixAt(i, scratchMat);
          scratchColor.set(p.color);
          // While bloom runs, a lone fresh ring blooms and fades out of the glow as it ages.
          if (glowOn) scratchColor.multiplyScalar(fadingGlowGain(scratchColor, RADIO_PING_PEAK_OPACITY));
          ringMesh.setColorAt(i, scratchColor.multiplyScalar(p.opacity));
        }
      }
      if (pingRingPool.mesh) finalizeInstancedMesh(pingRingPool.mesh, snap.radioPingCount, true);
    }

    // 8. Planted Beacon network links (Signals): straight, or in Diorama 3D parabolic arcs with travelling pulses.
    beaconActiveLines.begin();
    beaconDimLines.begin();
    for (let i = 0; i < snap.beaconLinkCount; i++) {
      const l = snap.beaconLinks[i];
      const lines = l.radioActive ? beaconActiveLines : beaconDimLines;
      if (!diorama) {
        lines.pushSegment(l.x1, BEACON_LINK_Y, l.z1, l.x2, BEACON_LINK_Y, l.z2);
        continue;
      }
      let dash = 0;
      beaconArcPoint(l, 0, scratchPos);
      for (let k = 1; k <= BEACON_ARC_SEGMENTS; k++) {
        beaconArcPoint(l, k / BEACON_ARC_SEGMENTS, scratchOffset);
        dash = lines.pushSegment(
          scratchPos.x, scratchPos.y, scratchPos.z, scratchOffset.x, scratchOffset.y, scratchOffset.z, undefined, dash,
        );
        scratchPos.copy(scratchOffset);
      }
    }
    beaconActiveLines.commit();
    beaconDimLines.commit();

    let pulseCount = 0;
    if (diorama && snap.beaconLinkCount > 0) {
      const { mesh } = beaconPulsePool.ensure(snap.beaconLinkCount * 2);
      scratchScale.set(1, 1, 1);
      for (let i = 0; i < snap.beaconLinkCount; i++) {
        const l = snap.beaconLinks[i];
        if (l.pulse == null) continue;
        liftGlow(scratchColor.set(l.color));
        // One each way: either Beacon can relay to the other.
        for (let way = 0; way < 2; way++) {
          beaconArcPoint(l, way === 0 ? l.pulse : 1 - l.pulse, scratchPos);
          scratchMat.compose(scratchPos, scratchIdentityQuat, scratchScale);
          mesh.setMatrixAt(pulseCount, scratchMat);
          mesh.setColorAt(pulseCount, scratchColor);
          pulseCount++;
        }
      }
    }
    if (beaconPulsePool.mesh) finalizeInstancedMesh(beaconPulsePool.mesh, pulseCount, true);
  };

  /** Ore crystal clusters and Base stations: drawn from the Visibility-gated world snapshot only. */
  const applyDioramaWorld = (assets: DioramaAssets, snap: WorldLayersSnapshot) => {
    // The core shard of each cluster is lifted to HDR while bloom runs, scaled by its brightness so fading
    // deposits dim out of the glow.
    let coreGain = 1;
    if (glowOn) {
      scratchGlow.copy(assets.crystalMat.emissive).multiplyScalar(CRYSTAL_EMISSIVE);
      coreGain = glowGain(scratchGlow);
    }
    let shardTotal = 0;
    for (let i = 0; i < snap.crystalCount; i++) shardTotal += snap.crystals[i].shards;
    if (shardTotal > 0 || assets.crystals.mesh) {
      if (shardTotal > 0) {
        const { mesh } = assets.crystals.ensure(shardTotal);
        let n = 0;
        for (let i = 0; i < snap.crystalCount; i++) {
          const c = snap.crystals[i];
          const spread = Math.min(1.3, 0.45 + 0.25 * c.radius);
          // Shards beyond the first spiral outward, so a depleting deposit sheds its outer shards first.
          const glow = c.brightness * (1 + 0.6 * c.shimmer);
          for (let k = 0; k < c.shards; k++) {
            const h1 = cellHash(c.seed, k, 7);
            const h2 = cellHash(c.seed, k, 8);
            const angle = c.seed * 1.618 + k * 2.39996;
            const rr = k === 0 ? 0 : spread * (0.28 + 0.72 * Math.sqrt(k / CRYSTAL_MAX_SHARDS));
            const ca = Math.cos(angle);
            const sa = Math.sin(angle);
            const tilt = k === 0 ? 0.06 : 0.22 + 0.28 * h2;
            scratchPos.set(c.wx + ca * rr, 0, c.wz + sa * rr);
            scratchOffset.set(sa, 0, -ca);
            scratchQuat.setFromAxisAngle(scratchOffset, tilt);
            const height = k === 0 ? 1.1 : 0.6 + 0.4 * h1;
            const width = 1 + 0.5 * h2;
            scratchScale.set(width, height, width);
            scratchMat.compose(scratchPos, scratchQuat, scratchScale);
            mesh.setMatrixAt(n, scratchMat);
            mesh.setColorAt(n, scratchColor.setScalar(k === 0 ? glow * coreGain : glow));
            n++;
          }
        }
      }
      if (assets.crystals.mesh) finalizeInstancedMesh(assets.crystals.mesh, shardTotal, true);
    }

    let fillCount = 0;
    let strobeCount = 0;
    if (snap.baseCount > 0 || assets.frames.mesh) {
      if (snap.baseCount > 0) {
        const frames = assets.frames.ensure(snap.baseCount).mesh;
        const fills = assets.fills.ensure(snap.baseCount).mesh;
        const strobes = assets.strobes.ensure(snap.baseCount).mesh;
        for (let i = 0; i < snap.baseCount; i++) {
          const b = snap.bases[i];
          scratchPos.set(b.wx, 0, b.wz);
          scratchScale.set(1, 1, 1);
          scratchMat.compose(scratchPos, scratchIdentityQuat, scratchScale);
          frames.setMatrixAt(i, scratchMat);
          frames.setColorAt(i, scratchColor.set(b.color));

          if (b.fill > 0.001) {
            scratchPos.set(b.wx - BASE_CORNER, HOPPER_FLOOR_Y, b.wz - BASE_CORNER);
            scratchScale.set(1, b.fill * HOPPER_FILL_HEIGHT, 1);
            scratchMat.compose(scratchPos, scratchIdentityQuat, scratchScale);
            fills.setMatrixAt(fillCount, scratchMat);
            fills.setColorAt(fillCount, scratchColor.setScalar(1.15));
            fillCount++;
          }

          if (b.alarm > 0) {
            scratchPos.set(b.wx + BASE_CORNER, STROBE_Y, b.wz - BASE_CORNER);
            const pulse = 1 + 0.45 * b.alarm;
            scratchScale.set(pulse, pulse, pulse);
            scratchMat.compose(scratchPos, scratchIdentityQuat, scratchScale);
            strobes.setMatrixAt(strobeCount, scratchMat);
            strobes.setColorAt(strobeCount, liftGlow(scratchColor.copy(dangerColor)).multiplyScalar(0.35 + 0.65 * b.alarm));
            strobeCount++;
          }
        }
      }
      if (assets.frames.mesh) finalizeInstancedMesh(assets.frames.mesh, snap.baseCount, true);
      if (assets.fills.mesh) finalizeInstancedMesh(assets.fills.mesh, fillCount, true);
      if (assets.strobes.mesh) finalizeInstancedMesh(assets.strobes.mesh, strobeCount, true);
    }
  };

  /** Cosmetic Physics particles: one instance for each live one. Frozen particles are redrawn where they hang. */
  const applyParticles = (assets: DioramaAssets, { solids, motes }: CosmeticPhysicsFrame) => {
    scratchGlow.copy(sparkColor).multiplyScalar(CHUNK_EMISSIVE);
    const sparkGain = glowOn ? glowGain(scratchGlow) : 1;
    let n = 0;
    for (let i = 0; i < solids.capacity; i++) {
      if (solids.life[i] <= 0) continue;
      // Shrinks away over the last third of its life.
      const size = solids.size[i] * Math.min(1, (3 * solids.life[i]) / solids.maxLife[i]);
      scratchPos.set(solids.x[i], solids.y[i] + size * 0.5, solids.z[i]);
      scratchEuler.set(solids.angle[i], i, solids.angle[i] * 0.6, 'YXZ');
      scratchQuat.setFromEuler(scratchEuler);
      scratchScale.set(size, size, size);
      scratchMat.compose(scratchPos, scratchQuat, scratchScale);
      assets.solids.setMatrixAt(n, scratchMat);
      if (solids.kind[i] === ORE_SPARK) scratchColor.copy(sparkColor).multiplyScalar(sparkGain);
      else scratchColor.copy(assets.rubbleMat.color);
      assets.solids.setColorAt(n, scratchColor);
      n++;
    }
    finalizeInstancedMesh(assets.solids, n, true);

    n = 0;
    for (let i = 0; i < motes.capacity; i++) {
      if (motes.life[i] <= 0) continue;
      const left = motes.life[i] / motes.maxLife[i];
      scratchPos.set(motes.x[i], motes.y[i], motes.z[i]);
      if (motes.kind[i] === WIND_STREAK) {
        // Long axis down the wind, face turned to the camera.
        scratchAlong.set(motes.vx[i], motes.vy[i], motes.vz[i]).normalize();
        scratchOffset.subVectors(camera.position, scratchPos);
        scratchAcross.crossVectors(scratchOffset, scratchAlong).normalize();
        scratchOffset.crossVectors(scratchAlong, scratchAcross);
        scratchMat.makeBasis(scratchAlong, scratchAcross, scratchOffset);
        scratchMat.scale(scratchScale.set(motes.size[i], WIND_WIDTH, 1)).setPosition(scratchPos);
        scratchColor.copy(windColor);
        assets.moteFade.setX(n, 0.55 * Math.min(1, 4 * left, 4 * (1 - left)));
      } else {
        const size = motes.size[i] * (1.6 - 0.6 * left);
        scratchMat.compose(scratchPos, camera.quaternion, scratchScale.set(size, size, size));
        const wisp = motes.kind[i] === SCENT_WISP;
        if (wisp) scratchColor.copy(motes.fleet[i] ? fleetBColor : trailColor);
        else scratchColor.copy(assets.rubbleMat.color).lerp(flashColor, 0.2);
        assets.moteFade.setX(n, (wisp ? 0.7 : 0.5) * left);
      }
      assets.motes.setMatrixAt(n, scratchMat);
      assets.motes.setColorAt(n, scratchColor);
      n++;
    }
    finalizeInstancedMesh(assets.motes, n, true);
    if (n > 0) assets.moteFade.needsUpdate = true;
  };

  const applyPaletteColors = (p: Palette) => {
    bgBase.set(p.bg);
    bgColor.set(p.bg);
    hemiLight.groundColor.set(p.bg);
    applyGrounds();
    rockMat.color.set(p.rock);
    rubbleMat.color.set(p.rubble);
    fogMat.color.set(p.fog);
    orePayloadMat.color.set(p.ore);
    orePayloadHiddenMat.color.set(p.ore);
    rubblePayloadMat.color.set(p.rubble);
    fleetRingMat.color.set(p.fleetB);
    blockedRingMat.color.set(p.danger);
    misledMarkMat.color.set(p.danger);
    stripeColor.value.set(p.danger);
    surveyMat.color.set(p.line);
    oreChunkMat.color.set(p.ore);
    baseRivalLines.material.color.set(p.danger);
    depositActiveLines.material.color.set(p.ore);
    depositDepletedLines.material.color.set(p.ore);
    beaconActiveLines.material.color.set(p.beacon);
    beaconDimLines.material.color.set(p.beacon);
    selectionRingLines.material.color.set(p.ink);
    hoverMat.color.set(p.ink);
    selectionVisionLines.material.color.set(p.ink);
    selectionRadioLines.material.color.set(p.radio);
    selectionTargetLines.material.color.set(p.ink);
    coverBlownLines.material.color.set(p.danger);
    guardSightLines.material.color.set(p.danger);
    inkColor.set(p.ink);
    forgedMat.color.set(p.danger);
    groundColor.set(p.ground);
    lineColor.set(p.line);
    trailColor.set(p.trail);
    fleetBColor.set(p.fleetB);
    dangerColor.set(p.danger);
    coatPaleColor.set(p.coatPale);
    coatDarkColor.set(p.coatDark);
    setSparkColor(p.ore);
    if (dio) {
      dio.rockMat.color.set(p.rock);
      dio.rubbleMat.color.set(p.rubble);
      dio.crystalMat.color.set(p.ore);
      dio.crystalMat.emissive.set(p.ore);
    }
    applyLighting();
  };

  const configureMapExtents = (w: number, h: number) => {
    groundMesh.scale.set(w, 1, h);
    if (dio) {
      dio.ground.scale.set(w, 1, h);
      for (const t of dio.groundMaps) t.repeat.set(w / 5, h / 5);
    }
    rimLight.position.set(-w * 0.45, Math.max(w, h) * 0.4, -h * 0.55);
    rimLight.target.position.set(0, 0, 0);
    const halfW = w / 2;
    const halfH = h / 2;
    const extent = Math.max(halfW, halfH) + 8;
    keyLight.position.set(w * 0.35, Math.max(w, h) * 0.75, h * 0.45);
    keyLight.target.position.set(0, 0, 0);
    keyLight.shadow.camera.left = -extent;
    keyLight.shadow.camera.right = extent;
    keyLight.shadow.camera.top = extent;
    keyLight.shadow.camera.bottom = -extent;
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = Math.max(w, h) * 2.5;
    keyLight.shadow.camera.updateProjectionMatrix();
  };

  let size = { w: 800, h: 509 };
  let lastReportedZoom = -1;
  let lastReportedFit = false;
  let cameraDirty = true;

  const getCurrentPose = (): Camera3DPose => {
    scratchOffset.subVectors(camera.position, controls.target);
    scratchSpherical.setFromVector3(scratchOffset);
    return {
      targetX: controls.target.x,
      targetZ: controls.target.z,
      distance: scratchSpherical.radius,
      polar: scratchSpherical.phi,
      azimuth: scratchSpherical.theta,
    };
  };

  const applyPose = (pose: Camera3DPose) => {
    controls.target.set(pose.targetX, 0, pose.targetZ);
    scratchSpherical.set(pose.distance, pose.polar, pose.azimuth);
    scratchOffset.setFromSpherical(scratchSpherical);
    camera.position.copy(controls.target).add(scratchOffset);
    controls.update();
    cameraDirty = true;
  };

  const rig = new CameraRig3D(followRef.current);
  let followMode: FollowMode = initialFollowMode;

  /** A one-off camera move: damped in Diorama 3D, at once in Tactical 3D. */
  const moveCamera = (goal: Camera3DPose) => {
    if (currentStyle === 'diorama') {
      rig.glideTo(goal);
      cameraDirty = true;
      return;
    }
    rig.takeOver();
    applyPose(goal);
    reportZoomState();
  };

  const cameraMetrics = (s: Sim) => {
    const pose = getCurrentPose();
    const fitDist = fitDistance3d(size.w, size.h, s.grid);
    const zoom = pose.distance > 0 ? fitDist / pose.distance : 1;
    const cellPx = (size.w / s.grid.w) * zoom;
    return { pose, zoom, cellPx };
  };

  /** Tell React the zoom. While the rig itself eases, only whether Fit applies, so React never renders every frame. */
  const reportZoomState = (easing = false) => {
    const s = simRef.current;
    if (!s) return;
    const fit = fitCamera3d(size.w, size.h, s.grid);
    const pose = getCurrentPose();
    const zoom = pose.distance > 0 ? fit.distance / pose.distance : 1;
    const isFit =
      zoom <= 1.02 &&
      Math.abs(pose.targetX) < 0.5 &&
      Math.abs(pose.targetZ) < 0.5 &&
      Math.abs(pose.polar - fit.polar) < FIT_ANGLE_EPS &&
      Math.abs(pose.azimuth) < FIT_ANGLE_EPS;
    if ((!easing && Math.abs(zoom - lastReportedZoom) > 0.01) || isFit !== lastReportedFit) {
      lastReportedZoom = zoom;
      lastReportedFit = isFit;
      onZoomChange(zoom, isFit);
    }
  };

  const clampControlsTarget = () => {
    const s = simRef.current;
    if (!s) return;
    const halfW = s.grid.w / 2;
    const halfH = s.grid.h / 2;
    const prevX = controls.target.x;
    const prevZ = controls.target.z;
    const clampedX = Math.min(halfW, Math.max(-halfW, prevX));
    const clampedZ = Math.min(halfH, Math.max(-halfH, prevZ));
    if (clampedX !== prevX || clampedZ !== prevZ || controls.target.y !== 0) {
      const dx = clampedX - prevX;
      const dy = -controls.target.y;
      const dz = clampedZ - prevZ;
      controls.target.set(clampedX, 0, clampedZ);
      camera.position.x += dx;
      camera.position.y += dy;
      camera.position.z += dz;
    }
  };

  const onControlsChange = () => {
    cameraDirty = true;
  };
  controls.addEventListener('change', onControlsChange);
  tracker.add(() => controls.removeEventListener('change', onControlsChange));

  const onContextMenu = (e: MouseEvent) => e.preventDefault();
  dom.addEventListener('contextmenu', onContextMenu);
  tracker.add(() => dom.removeEventListener('contextmenu', onContextMenu));

  const applySelectionOverlay = (
    s: Sim,
    agentSnap: AgentFrameSnapshot,
    selectedId: number | null,
    cellPx: number,
  ) => {
    selectionRingLines.begin();
    selectionVisionLines.begin();
    selectionRadioLines.begin();
    selectionTargetLines.begin();

    const overlay = computeSelectionOverlay(s, agentSnap, selectedId, cellPx);
    if (overlay) {
      selectionRingLines.pushCircle(overlay.wx, SELECTION_Y, overlay.wz, overlay.ringRadius, 36);
      selectionVisionLines.pushCircle(overlay.wx, SELECTION_Y, overlay.wz, overlay.visionRadius, 64);
      if (overlay.radioRadius != null) {
        selectionRadioLines.pushCircle(overlay.wx, SELECTION_Y, overlay.wz, overlay.radioRadius, 72);
      }
      if (overlay.target) {
        selectionTargetLines.pushSegment(
          overlay.wx,
          SELECTION_TARGET_Y,
          overlay.wz,
          overlay.target.wx,
          SELECTION_TARGET_Y,
          overlay.target.wz,
        );
      }
    }

    selectionRingLines.commit();
    selectionVisionLines.commit();
    selectionRadioLines.commit();
    selectionTargetLines.commit();
  };

  let lastAgentSnap: AgentFrameSnapshot | null = null;

  const applyDistanceBounds = (s: Sim) => {
    const view = { width: size.w, height: size.h, grid: s.grid };
    controls.minDistance = rig.closestDistance(camera.position.distanceTo(controls.target), view);
    controls.maxDistance = fitDistance3d(size.w, size.h, s.grid);
  };

  const activePointers = new Set<number>();
  /** The press under way, from the first pointer down until it lifts. Only a left press that never drags can pick. */
  let press: {
    pointerId: number;
    x: number;
    y: number;
    canPick: boolean;
    isPan: boolean;
    dragged: boolean;
  } | null = null;

  let hovering = false;
  let hoverX = 0;
  let hoverY = 0;
  let hoverMoved = false;
  let hoverPickedAt = 0;
  let hoveredId: number | null = null;

  /** The Agent at a point on the canvas, by the same rule for hovering and clicking. */
  const agentAt = (s: Sim, agentSnap: AgentFrameSnapshot, px: number, py: number, rect: DOMRect): number | null => {
    scratchNdc.set((px / rect.width) * 2 - 1, -(py / rect.height) * 2 + 1);
    camera.updateMatrixWorld();
    raycaster.setFromCamera(scratchNdc, camera);

    // 1. Direct 3D Agent mesh raycast hit against visible InstancedMesh pools.
    let directHitAgentId: number | null = null;
    if (pickTargets.length > 0) {
      for (let i = 0; i < pickTargets.length; i++) {
        // Invalidate cached boundingSphere so moved or newly spawned instances are never culled by stale bounds.
        pickTargets[i].boundingSphere = null;
      }
      pickHits.length = 0;
      raycaster.intersectObjects(pickTargets, false, pickHits);
      for (let i = 0; i < pickHits.length; i++) {
        const hit = pickHits[i];
        if (hit.instanceId == null || !(hit.object instanceof InstancedMesh)) continue;
        const ids = pickIdMap.get(hit.object);
        if (ids && hit.instanceId < ids.length) {
          directHitAgentId = ids[hit.instanceId];
          break;
        }
      }
    }

    // 2. Ground-plane (y = 0) fallback intersection.
    const groundHit = raycaster.ray.intersectPlane(groundPlane, scratchGroundHit)
      ? { wx: scratchGroundHit.x, wz: scratchGroundHit.z }
      : null;

    const { cellPx } = cameraMetrics(s);
    return pickAgentHybrid({ directHitAgentId, groundHit, snapshot: agentSnap, cellPx });
  };

  const pickAtClientPoint = (clientX: number, clientY: number) => {
    const s = simRef.current;
    if (!s || !lastAgentSnap) return;
    const rect = dom.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const picked = agentAt(s, lastAgentSnap, clientX - rect.left, clientY - rect.top, rect);
    if (picked == null) {
      onCancelFollow();
    }
    onSelect(picked);
    cameraDirty = true;
  };

  /** Diorama 3D: ring the Agent a click would pick, following it as it walks. */
  const updateHover = (s: Sim, agentSnap: AgentFrameSnapshot, selectedId: number | null, zoom: number, cellPx: number, now: number) => {
    if (!hovering || activePointers.size > 0 || currentStyle !== 'diorama') {
      hoveredId = null;
    } else if (hoverMoved || now - hoverPickedAt >= HOVER_REPICK_MS) {
      hoverMoved = false;
      hoverPickedAt = now;
      const rect = dom.getBoundingClientRect();
      const px = hoverX - rect.left;
      const py = hoverY - rect.top;
      const onMap = rect.width > 0 && rect.height > 0 && !hitTestMinimap(px, py, size.w, size.h, zoom, s.grid);
      hoveredId = onMap ? agentAt(s, agentSnap, px, py, rect) : null;
    }
    const reticle = computeHoverReticle(agentSnap, hoveredId, selectedId, cellPx);
    hoverMesh.visible = reticle != null;
    if (reticle) {
      hoverMesh.position.set(reticle.wx, HOVER_Y, reticle.wz);
      hoverMesh.scale.set(reticle.radius, 1, reticle.radius);
    }
  };

  // Intercept minimap clicks in capture phase before OrbitControls starts a pan/orbit gesture,
  // and track click-vs-drag / manual-pan gestures for hybrid picking and Follow cancellation.
  const onPointerDownCapture = (e: PointerEvent) => {
    activePointers.add(e.pointerId);
    const s = simRef.current;
    const isFirst = activePointers.size === 1;
    const isPrimary = isFirst && e.button === 0;
    if (isPrimary && s) {
      const rect = dom.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      const { pose, zoom } = cameraMetrics(s);
      const hit = hitTestMinimap(px, py, size.w, size.h, zoom, s.grid);
      if (hit) {
        e.stopPropagation();
        e.preventDefault();
        activePointers.delete(e.pointerId);
        press = null;
        moveCamera(applyMinimapJump(pose, hit, size.w, size.h, s.grid));
        onCancelFollow();
        return;
      }
    }
    if (isFirst) {
      press = {
        pointerId: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        canPick: isPrimary,
        isPan: isPanDrag(e),
        dragged: false,
      };
    } else if (press) {
      press.dragged = true;
    }
    if (!isPrimary) rig.takeOver();
  };

  const onPointerMove = (e: PointerEvent) => {
    if (e.pointerType !== 'touch') {
      hovering = true;
      hoverMoved = true;
      hoverX = e.clientX;
      hoverY = e.clientY;
    }
    if (!press || e.pointerId !== press.pointerId || press.dragged) return;
    if (!isClickGesture(e.clientX - press.x, e.clientY - press.y)) {
      press.dragged = true;
      rig.takeOver();
      if (press.isPan && followRef.current) {
        onCancelFollow();
      }
    }
  };

  const onPointerEnd = (e: PointerEvent) => {
    activePointers.delete(e.pointerId);
    if (!press || e.pointerId !== press.pointerId) return;
    const wasClick = e.type === 'pointerup' && press.canPick && !press.dragged && activePointers.size === 0;
    press = null;
    if (wasClick) {
      pickAtClientPoint(e.clientX, e.clientY);
    }
  };

  const onPointerLeave = () => {
    hovering = false;
  };

  const onWheel = () => {
    rig.takeOver();
  };

  dom.addEventListener('pointerdown', onPointerDownCapture, { capture: true });
  dom.addEventListener('pointermove', onPointerMove);
  dom.addEventListener('pointerup', onPointerEnd);
  dom.addEventListener('pointercancel', onPointerEnd);
  dom.addEventListener('pointerleave', onPointerLeave);
  dom.addEventListener('wheel', onWheel, { passive: true });
  tracker.add(() => {
    dom.removeEventListener('pointerdown', onPointerDownCapture, { capture: true });
    dom.removeEventListener('pointermove', onPointerMove);
    dom.removeEventListener('pointerup', onPointerEnd);
    dom.removeEventListener('pointercancel', onPointerEnd);
    dom.removeEventListener('pointerleave', onPointerLeave);
    dom.removeEventListener('wheel', onWheel);
  });

  const resize = () => {
    const s = simRef.current;
    if (!s) return;
    const g = s.grid;
    const w = container.clientWidth || 800;
    const h = (w * g.h) / g.w;
    size = { w, h };
    onResize(w, h);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    bloom.setSize(w, h, renderer.getPixelRatio());
    dom.style.width = '100%';
    dom.style.height = `${h}px`;
    hudOverlay.resize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();

    applyDistanceBounds(s);
    rig.resize({ width: w, height: h, grid: g });

    palette = readPalette(container);
    applyPaletteColors(palette);
    cameraDirty = true;
  };

  if (currentStyle === 'diorama') ensureDiorama();
  refreshWorldStyle();
  configureMapExtents(sim0.grid.w, sim0.grid.h);
  resize();
  applyPose(camera2dTo3d(initialCamera2D, size.w, size.h, sim0.grid));
  reportZoomState();

  const ro = new ResizeObserver(resize);
  ro.observe(container);
  tracker.add(() => ro.disconnect());

  // WebGL context loss handling: attempt brief recovery, otherwise fall back cleanly to 2D.
  let contextLost = false;
  let contextLostTimer: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;

  const clearContextTimer = () => {
    if (contextLostTimer != null) {
      clearTimeout(contextLostTimer);
      contextLostTimer = null;
    }
  };
  tracker.add(clearContextTimer);

  const onContextLost = (e: Event) => {
    e.preventDefault();
    contextLost = true;
    bloom.contextLost();
    clearContextTimer();
    contextLostTimer = setTimeout(() => {
      if (!disposed && contextLost) {
        onFallback('WebGL context lost — switched back to 2D.');
      }
    }, CONTEXT_LOST_GRACE_MS);
  };

  const onContextRestored = () => {
    contextLost = false;
    clearContextTimer();
    terrainCache.reset();
    worldLayers.reset();
    billboardLabels.dispose();
    throttle.reset();
    accumulatedDtMs = 0;
    slowFrames.restart();
    cameraDirty = true;
  };

  dom.addEventListener('webglcontextlost', onContextLost);
  dom.addEventListener('webglcontextrestored', onContextRestored);
  tracker.add(() => {
    dom.removeEventListener('webglcontextlost', onContextLost);
    dom.removeEventListener('webglcontextrestored', onContextRestored);
  });

  const timer = new Timer();
  timer.connect(document);
  tracker.add(() => timer.dispose());

  const terrainCache = new TerrainCache3D();
  const agentMirror = new AgentMirror3D();
  const agentAnimation = new AgentAnimation3D();
  const cosmeticPhysics = new CosmeticPhysics3D();
  const worldLayers = new WorldLayers3D();
  const throttle = new FrameThrottle3D();
  let lastSim: Sim | null = sim0;
  let accumulatedDtMs = 0;
  let raf = 0;

  /** Glow accents follow whether bloom will run this frame, so with Bloom off they look exactly as before. */
  const setGlow = () => {
    glowOn = bloom.active;
    mechGlow.value = glowOn ? GLOW_LUMINANCE : 0;
  };

  /** Lighten the view, or suggest a lighter one, if it is drawing slowly. */
  const checkFrameTime = (timestamp: number) => {
    const action = slowFrames.drawn(timestamp, bloom.active);
    if (action === 'bloom-off') onBloomFallback('3D+ is running slowly — Bloom turned off.');
    else if (action === 'suggest-2d') {
      onSlow(`${currentStyle === 'diorama' ? '3D+' : '3D'} is running slowly on this device — 2D will be smoother.`);
    }
  };

  const frame = (timestamp: number) => {
    if (disposed) return;
    raf = requestAnimationFrame(frame);
    if (contextLost) return;

    timer.update(timestamp);
    const dt = timer.getDelta();
    const s = simRef.current;
    if (!s) return;

    if (s !== lastSim) {
      const preserve = shouldPreserveCameraOnSimChange(lastSim, s);
      lastSim = s;
      configureMapExtents(s.grid.w, s.grid.h);
      resize();
      terrainCache.reset();
      agentAnimation.reset();
      worldLayers.reset();
      throttle.reset();
      slowFrames.restart();
      accumulatedDtMs = 0;
      if (!preserve) {
        rig.takeOver();
        onSimReset();
        applyPose(fitCamera3d(size.w, size.h, s.grid));
      }
      cameraDirty = true;
    }

    applyDistanceBounds(s);
    controls.update(dt);
    if (rig.syncFollow(followRef.current)) cameraDirty = true;
    const glided = rig.stepGlide(getCurrentPose(), Math.min(0.1, dt));
    if (glided) applyPose(glided);
    clampControlsTarget();
    if (cameraDirty) reportZoomState(rig.moving);

    accumulatedDtMs += dt * 1000;

    const vf = viewFleetRef.current;
    const selId = selectedIdRef.current;
    const follow = followRef.current;
    const speed = speedRef.current;
    const running = runningRef.current;
    const now = performance.now();

    if (!throttle.shouldDraw({ nowMs: now, speed, running, sim: s, viewFleet: vf, selectedId: selId, cameraDirty })) {
      slowFrames.skipped();
      return;
    }

    const snap = terrainCache.update(s, palette, vf);
    if (snap.changed) {
      applyTerrainSnapshot(snap, s.grid);
    }

    const frameDtMs = accumulatedDtMs;
    const agentSnap = agentMirror.update(s, palette, {
      dtMs: frameDtMs,
      speed,
      running,
      viewFleet: vf,
    });
    lastAgentSnap = agentSnap;

    const wasMoving = rig.moving;
    const followed = rig.stepFollow(
      getCurrentPose(),
      {
        diorama: currentStyle === 'diorama',
        follow,
        followMode,
        target: follow ? findProjectedAgent(agentSnap, selId) : null,
        steer: activePointers.size === 0,
      },
      { width: size.w, height: size.h, grid: s.grid },
      Math.min(0.1, frameDtMs / 1000),
    );
    applyDistanceBounds(s);
    if (followed) applyPose(followed);
    if (followed || wasMoving) reportZoomState(rig.moving);

    const { pose: currentPose, zoom: currentZoom, cellPx } = cameraMetrics(s);

    const worldSnap = worldLayers.update(s, palette, {
      dtMs: frameDtMs,
      speed,
      running,
      viewFleet: vf,
      cellPx,
    });
    accumulatedDtMs = 0;
    setGlow();
    const animFrame = currentStyle === 'diorama' ? agentAnimation.update(agentSnap, { speed, running }) : null;
    const physics = currentStyle === 'diorama'
      ? cosmeticPhysics.update(s, agentSnap, { dtMs: frameDtMs, speed, running, viewFleet: vf })
      : null;
    applyAgentSnapshot(agentSnap, animFrame, physics, cellPx);
    if (physics && dio) {
      applyStorm(physics.storm, currentPose.distance);
      applyParticles(dio, physics);
    }
    applyWorldLayersSnapshot(worldSnap, cellPx);
    applySelectionOverlay(s, agentSnap, selId, cellPx);
    updateHover(s, agentSnap, selId, currentZoom, cellPx, now);
    billboardLabels.update(s, palette, vf, cellPx);

    bloom.render();
    hudOverlay.render(s, currentPose, currentZoom, vf, palette, size.w, size.h);
    throttle.markDrawn({ nowMs: now, speed, sim: s, viewFleet: vf, selectedId: selId });
    cameraDirty = false;
    // At 64x and Max only long gaps are drawn back to back, so measuring there would count hitches alone.
    if (running && isSnappedSpeed(speed)) slowFrames.skipped();
    else checkFrameTime(timestamp);
  };

  // Render the initial frame immediately so switching from 2D never flashes blank.
  const { pose: initialPose, zoom: initialZoom, cellPx: initialCellPx } = cameraMetrics(sim0);
  const initialSnap = terrainCache.update(sim0, palette, viewFleetRef.current);
  if (initialSnap.changed) {
    applyTerrainSnapshot(initialSnap, sim0.grid);
  }
  const initialAgents = agentMirror.update(sim0, palette, {
    dtMs: 0,
    speed: speedRef.current,
    running: runningRef.current,
    viewFleet: viewFleetRef.current,
  });
  lastAgentSnap = initialAgents;
  const initialWorld = worldLayers.update(sim0, palette, {
    dtMs: 0,
    speed: speedRef.current,
    running: runningRef.current,
    viewFleet: viewFleetRef.current,
    cellPx: initialCellPx,
  });
  setGlow();
  const initialAnim = currentStyle === 'diorama'
    ? agentAnimation.update(initialAgents, { speed: speedRef.current, running: runningRef.current })
    : null;
  // Cosmetic Physics starts with the first animated frame.
  applyAgentSnapshot(initialAgents, initialAnim, null, initialCellPx);
  applyWorldLayersSnapshot(initialWorld, initialCellPx);
  applySelectionOverlay(sim0, initialAgents, selectedIdRef.current, initialCellPx);
  billboardLabels.update(sim0, palette, viewFleetRef.current, initialCellPx);
  bloom.render();
  hudOverlay.render(sim0, initialPose, initialZoom, viewFleetRef.current, palette, size.w, size.h);
  throttle.markDrawn({ nowMs: performance.now(), speed: speedRef.current, sim: sim0, viewFleet: viewFleetRef.current, selectedId: selectedIdRef.current });
  slowFrames.restart();
  raf = requestAnimationFrame(frame);
  tracker.add(() => cancelAnimationFrame(raf));

  return {
    setStyle(style: Map3DStyle) {
      if (currentStyle === style) return;
      currentStyle = style;
      // Tactical 3D moves its camera at once, so a glide under way lands there.
      const landed = style === 'tactical' ? rig.land() : null;
      if (landed) applyPose(landed);
      if (style === 'diorama' && !dio) {
        ensureDiorama();
        const s = simRef.current ?? sim0;
        configureMapExtents(s.grid.w, s.grid.h);
        applyPaletteColors(palette);
      }
      refreshAgentStyle();
      refreshWorldStyle();
      bloom.setStyle(style);
      slowFrames.restart();
      cosmeticPhysics.reset();
      // Diorama terrain is only kept current while shown: rebuild it on the next frame.
      if (style === 'diorama') terrainCache.reset();
      cameraDirty = true;
    },
    setBloom(enabled: boolean) {
      bloom.setEnabled(enabled);
      slowFrames.restart();
      cameraDirty = true;
    },
    setFollowMode(mode: FollowMode) {
      followMode = mode;
      cameraDirty = true;
    },
    zoomBy(factor: number) {
      const s = simRef.current;
      if (!s || factor <= 0) return;
      const next = rig.zoomBy(getCurrentPose(), factor, { width: size.w, height: size.h, grid: s.grid });
      if (!next) return;
      applyPose(next);
      reportZoomState();
    },
    fit() {
      const s = simRef.current;
      if (!s) return;
      moveCamera(fitCamera3d(size.w, size.h, s.grid));
    },
    getCamera2D(): Camera {
      const s = simRef.current ?? sim0;
      const pose = rig.destination(getCurrentPose());
      const fitDist = fitDistance3d(size.w, size.h, s.grid);
      return camera3dTo2d(
        { ...pose, distance: Math.min(fitDist, pose.distance) },
        size.w,
        size.h,
        s.grid,
      );
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      tracker.disposeAll();
    },
  };
}
