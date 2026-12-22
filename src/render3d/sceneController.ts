import { DIG } from '../sim';
import type { Sim } from '../sim';
import { centerOn, clampCamera, maxZoom, toView } from '../render/camera';
import type { Camera } from '../render/camera';

export interface GridSize {
  w: number;
  h: number;
}

/** 3D camera spherical/target pose on the ground plane (y = 0). */
export interface Camera3DPose {
  targetX: number;
  targetZ: number;
  distance: number;
  /** Polar angle from +Y axis in radians (0 = straight down, PI/2 = horizon). */
  polar: number;
  /** Azimuth angle around +Y axis in radians (0 = South looking North). */
  azimuth: number;
}

export const CAMERA_FOV_DEG = 45;
export const MIN_POLAR_ANGLE = (15 * Math.PI) / 180;
export const MAX_POLAR_ANGLE = (70 * Math.PI) / 180;
export const DEFAULT_POLAR_ANGLE = (48 * Math.PI) / 180;
const FIT_MARGIN = 1.05;

/** Palette colors needed for the terrain diorama. */
export interface TerrainPalette {
  ground: string;
  fog: string;
  rock: string;
  rubble: string;
  /** Camouflage: the two shades of open ground. */
  sand: string;
  shade: string;
}

/** Packed 3D instance positions/scales for terrain geometry. */
export interface TerrainSnapshot {
  changed: boolean;
  /** Camouflage missions: one sRGB pixel per cell, in grid order, for the two shades of ground; null elsewhere. */
  groundRgba: Uint8Array | null;
  /** Packed [x, z, ...] pairs for unseen fog tiles. */
  fogCoords: Float32Array;
  fogCount: number;
  /** Packed [x, z, ...] pairs for seen solid rock blocks. */
  rockCoords: Float32Array;
  rockCount: number;
  /** Packed [x, z, scaleY, ...] triples for seen Rubble blocks. */
  rubbleData: Float32Array;
  rubbleCount: number;
  /** Diorama 3D: packed [heightScale, quarterTurns, luminance, ...] per rock, parallel to `rockCoords`. */
  rockVariants: Float32Array;
  /** Diorama 3D: packed [quarterTurns, luminance, ...] per Rubble mound, parallel to `rubbleData`. */
  rubbleVariants: Float32Array;
}

/**
 * A stable 0..1 hash of one grid cell and a salt. Diorama 3D varies each cell by its own position only, so the
 * same cell looks the same whatever else is seen, on every run and every rebuild.
 */
export function cellHash(x: number, y: number, salt: number): number {
  let h = Math.imul(x + 1, 0x27d4eb2d) ^ Math.imul(y + 1, 0x165667b1) ^ Math.imul(salt + 1, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Minimum vertical scale factor for partial Rubble so shallow piles stay visible. */
const MIN_RUBBLE_SCALE_Y = 0.18;

/** Map fractional 2D cell coordinates into centered 3D ground-plane coordinates (Y-up, +X east, +Z south). */
export function cellToWorld(cx: number, cy: number, grid: GridSize): { x: number; z: number } {
  return { x: cx - grid.w / 2, z: cy - grid.h / 2 };
}

/** Map centered 3D ground-plane coordinates back into fractional 2D cell coordinates. */
export function worldToCell(wx: number, wz: number, grid: GridSize): { x: number; y: number } {
  return { x: wx + grid.w / 2, y: wz + grid.h / 2 };
}

/** A `#rrggbb` palette token as sRGB bytes, or mid grey for anything else, as 2D's terrain layer reads it. */
function hexToRgb(hex: string): [number, number, number] {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  const n = m ? parseInt(m[1], 16) : 0x808080;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Paint the two shades of ground, one pixel per cell. Unseen cells get the fog color, so no shade leaks. */
function fillGroundRgba(shade: Uint8Array, seen: Uint8Array, palette: TerrainPalette, out: Uint8Array): void {
  const sand = hexToRgb(palette.sand);
  const dark = hexToRgb(palette.shade);
  const fog = hexToRgb(palette.fog);
  for (let i = 0; i < shade.length; i++) {
    const c = !seen[i] ? fog : shade[i] ? dark : sand;
    const o = i * 4;
    out[o] = c[0];
    out[o + 1] = c[1];
    out[o + 2] = c[2];
    out[o + 3] = 255;
  }
}

/**
 * Pure-TS terrain/Visibility cache for the 3D diorama.
 * Rebuilds packed instance buffers only when Sim identity, View Fleet Visibility, Terrain Version, or palette changes.
 * Unseen cells (!seen[i]) emit fog tiles only and zero rock or Rubble instances.
 */
export class TerrainCache3D {
  private sim: Sim | null = null;
  private key = '';
  private capacity = 0;
  private fogCoords = new Float32Array(0);
  private rockCoords = new Float32Array(0);
  private rubbleData = new Float32Array(0);
  private rockVariants = new Float32Array(0);
  private rubbleVariants = new Float32Array(0);
  private groundRgba: Uint8Array | null = null;
  private fogCount = 0;
  private rockCount = 0;
  private rubbleCount = 0;
  private _rebuildCount = 0;

  get rebuildCount(): number {
    return this._rebuildCount;
  }

  reset(): void {
    this.sim = null;
    this.key = '';
  }

  update(s: Sim, palette: TerrainPalette, viewFleet: number | null = null): TerrainSnapshot {
    const vf = viewFleet != null && viewFleet >= 0 && viewFleet < s.fleets.length ? viewFleet : null;
    const seen = vf == null ? s.shown : s.fleets[vf].seen;
    const seenKey = vf == null ? `all:${s.shownCount}` : `${vf}:${s.fleets[vf].seenCount}`;
    const key = `${seenKey}:${s.terrainV}:${palette.fog}:${palette.rock}:${palette.ground}:${palette.rubble}:${palette.sand}:${palette.shade}`;

    if (s === this.sim && key === this.key) {
      return {
        changed: false,
        groundRgba: this.groundRgba,
        fogCoords: this.fogCoords,
        fogCount: this.fogCount,
        rockCoords: this.rockCoords,
        rockCount: this.rockCount,
        rubbleData: this.rubbleData,
        rubbleCount: this.rubbleCount,
        rockVariants: this.rockVariants,
        rubbleVariants: this.rubbleVariants,
      };
    }

    this.sim = s;
    this.key = key;
    this._rebuildCount++;

    const { w, h, size } = s.grid;
    if (size > this.capacity) {
      this.capacity = size;
      this.fogCoords = new Float32Array(size * 2);
      this.rockCoords = new Float32Array(size * 2);
      this.rubbleData = new Float32Array(size * 3);
      this.rockVariants = new Float32Array(size * 3);
      this.rubbleVariants = new Float32Array(size * 2);
    }

    if (!s.shade) this.groundRgba = null;
    else {
      if (this.groundRgba?.length !== size * 4) this.groundRgba = new Uint8Array(size * 4);
      fillGroundRgba(s.shade, seen, palette, this.groundRgba);
    }

    const halfW = w / 2;
    const halfH = h / 2;
    let fi = 0;
    let ri = 0;
    let bi = 0;

    for (let y = 0; y < h; y++) {
      const wz = y + 0.5 - halfH;
      const row = y * w;
      for (let x = 0; x < w; x++) {
        const i = row + x;
        const wx = x + 0.5 - halfW;
        if (!seen[i]) {
          this.fogCoords[fi++] = wx;
          this.fogCoords[fi++] = wz;
          continue;
        }
        const cellRock = s.rock[i];
        if (cellRock === 1) {
          const v = (ri / 2) * 3;
          this.rockVariants[v] = 0.8 + 0.5 * cellHash(x, y, 1);
          this.rockVariants[v + 1] = Math.floor(cellHash(x, y, 2) * 4);
          this.rockVariants[v + 2] = 0.86 + 0.2 * cellHash(x, y, 3);
          this.rockCoords[ri++] = wx;
          this.rockCoords[ri++] = wz;
        } else if (cellRock === 2) {
          const left = s.rubble[i];
          const scaleY = left >= DIG.cellCap
            ? 1
            : Math.max(MIN_RUBBLE_SCALE_Y, Math.min(1, left / DIG.cellCap));
          const v = (bi / 3) * 2;
          this.rubbleVariants[v] = Math.floor(cellHash(x, y, 4) * 4);
          this.rubbleVariants[v + 1] = 0.86 + 0.2 * cellHash(x, y, 5);
          this.rubbleData[bi++] = wx;
          this.rubbleData[bi++] = wz;
          this.rubbleData[bi++] = scaleY;
        }
      }
    }

    this.fogCount = fi / 2;
    this.rockCount = ri / 2;
    this.rubbleCount = bi / 3;

    return {
      changed: true,
      groundRgba: this.groundRgba,
      fogCoords: this.fogCoords,
      fogCount: this.fogCount,
      rockCoords: this.rockCoords,
      rockCount: this.rockCount,
      rubbleData: this.rubbleData,
      rubbleCount: this.rubbleCount,
      rockVariants: this.rockVariants,
      rubbleVariants: this.rubbleVariants,
    };
  }
}

/** Orbit distance at zoom = 1 so the entire map fits comfortably inside the perspective frustum. */
export function fitDistance3d(width: number, height: number, grid: GridSize, fovDeg = CAMERA_FOV_DEG): number {
  const aspect = height > 0 ? width / height : grid.w / grid.h;
  const tanHalfV = Math.tan((fovDeg * Math.PI) / 360);
  const tanHalfH = tanHalfV * aspect;
  const dH = (grid.w / 2) / tanHalfH;
  const dV = (grid.h / 2) / tanHalfV;
  return Math.max(dH, dV) * FIT_MARGIN;
}

/** Minimum and maximum orbit distances corresponding to 2D zoom bounds [1, maxZoom]. */
export function distanceBounds3d(width: number, height: number, grid: GridSize, fovDeg = CAMERA_FOV_DEG) {
  const maxDistance = fitDistance3d(width, height, grid, fovDeg);
  const minDistance = maxDistance / maxZoom(width, grid);
  return { minDistance, maxDistance };
}

/**
 * Distance bounds for a camera at `distance`. One already closer than the map's zoom limit, as after a Chase Cam
 * ride, may stay there but come no closer.
 */
export function distanceBoundsFrom3d(
  distance: number,
  width: number,
  height: number,
  grid: GridSize,
  fovDeg = CAMERA_FOV_DEG,
) {
  const { minDistance, maxDistance } = distanceBounds3d(width, height, grid, fovDeg);
  return { minDistance: Math.min(minDistance, distance), maxDistance };
}

/** Default 3D camera pose framing the entire map at the default tactical tilt. */
export function fitCamera3d(width: number, height: number, grid: GridSize, fovDeg = CAMERA_FOV_DEG): Camera3DPose {
  return {
    targetX: 0,
    targetZ: 0,
    distance: fitDistance3d(width, height, grid, fovDeg),
    polar: DEFAULT_POLAR_ANGLE,
    azimuth: 0,
  };
}

/** Clamp a 3D camera pose to valid polar angle, zoom distance, and ground-plane map bounds. */
export function clampCamera3d(
  pose: Camera3DPose,
  width: number,
  height: number,
  grid: GridSize,
  fovDeg = CAMERA_FOV_DEG,
): Camera3DPose {
  const { minDistance, maxDistance } = distanceBounds3d(width, height, grid, fovDeg);
  const halfW = grid.w / 2;
  const halfH = grid.h / 2;
  return {
    targetX: Math.min(halfW, Math.max(-halfW, pose.targetX)),
    targetZ: Math.min(halfH, Math.max(-halfH, pose.targetZ)),
    distance: Math.min(maxDistance, Math.max(minDistance, pose.distance)),
    polar: Math.min(MAX_POLAR_ANGLE, Math.max(MIN_POLAR_ANGLE, pose.polar)),
    azimuth: pose.azimuth,
  };
}

/** `clampCamera3d`, but keeping a camera that is already close where it is (`distanceBoundsFrom3d`). */
export function clampWithCloseLimit(
  pose: Camera3DPose,
  width: number,
  height: number,
  grid: GridSize,
  fovDeg = CAMERA_FOV_DEG,
): Camera3DPose {
  const { minDistance, maxDistance } = distanceBoundsFrom3d(pose.distance, width, height, grid, fovDeg);
  const distance = Math.min(maxDistance, Math.max(minDistance, pose.distance));
  return { ...clampCamera3d(pose, width, height, grid, fovDeg), distance };
}

/** Convert a 2D camera into a matching 3D camera pose preserving center and zoom. */
export function camera2dTo3d(
  cam: Camera,
  width: number,
  height: number,
  grid: GridSize,
  polar = DEFAULT_POLAR_ANGLE,
  azimuth = 0,
  fovDeg = CAMERA_FOV_DEG,
): Camera3DPose {
  const clamped = clampCamera(cam, width, height, grid);
  const view = toView(clamped, width, height, grid);
  const cx = view.x + (width / view.cell) / 2;
  const cy = view.y + (height / view.cell) / 2;
  const target = cellToWorld(cx, cy, grid);
  const distance = fitDistance3d(width, height, grid, fovDeg) / clamped.zoom;
  return clampCamera3d({ targetX: target.x, targetZ: target.z, distance, polar, azimuth }, width, height, grid, fovDeg);
}

/** Convert a 3D camera pose back into a matching 2D camera preserving center and approximate zoom. */
export function camera3dTo2d(
  pose: Camera3DPose,
  width: number,
  height: number,
  grid: GridSize,
  fovDeg = CAMERA_FOV_DEG,
): Camera {
  const fitDist = fitDistance3d(width, height, grid, fovDeg);
  const zoom = pose.distance > 0 ? fitDist / pose.distance : 1;
  const cell = worldToCell(pose.targetX, pose.targetZ, grid);
  return centerOn({ zoom, x: 0, y: 0 }, cell.x, cell.y, width, height, grid);
}

/**
 * Mirror 2D's `sameStart` rule: rule edits before the mission starts (tick 0 on the same level and seed)
 * preserve camera framing; mission switches, resets after ticks, or new maps (new seed) reset to Fit.
 */
export function shouldPreserveCameraOnSimChange(prev: Sim | null, next: Sim): boolean {
  return Boolean(prev && prev.level === next.level && prev.seed === next.seed && prev.tick === 0 && next.tick === 0);
}

/** Tracks GPU allocations, controls, observers, and DOM listeners for clean LIFO disposal. */
export class DisposalTracker {
  private items: Array<() => void> = [];
  private _disposedCount = 0;

  get activeCount(): number {
    return this.items.length;
  }

  get disposedCount(): number {
    return this._disposedCount;
  }

  add(dispose: () => void): void {
    this.items.push(dispose);
  }

  disposeAll(): void {
    while (this.items.length > 0) {
      const dispose = this.items.pop()!;
      this._disposedCount++;
      try {
        dispose();
      } catch {
        // Keep cleaning up remaining GPU/DOM resources even if one throws.
      }
    }
  }
}
