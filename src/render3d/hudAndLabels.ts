import { fleetLetter, played, rivalFleet } from '../sim';
import type { Deposit, Sim } from '../sim';
import { minimapRect } from '../render/camera';
import { CAMERA_FOV_DEG, cellToWorld, clampWithCloseLimit, worldToCell } from './sceneController';
import type { Camera3DPose, GridSize } from './sceneController';
import { DETAIL_CELL_PX } from './worldLayers';

export const STORM_BAR_HEIGHT = 3;
export const STORM_DANGER_FRACTION = 0.2;
export const MINIMAP_ZOOM_THRESHOLD = 1.02;
/** Matches 2D drawMap's `c >= 10` threshold for Base labels. */
export const BASE_LABEL_CELL_PX = 10;
export const BASE_LABEL_Y = 0.95;
export const DEPOSIT_LABEL_Y = 0.85;

export interface MinimapHit {
  cellX: number;
  cellY: number;
  worldX: number;
  worldZ: number;
}

export interface CellPoint {
  x: number;
  y: number;
}

export type FrustumProjection =
  | {
      kind: 'quad';
      /** Ground-plane intersections of [top-left, top-right, bottom-right, bottom-left] rays in clamped cell coordinates. */
      corners: [CellPoint, CellPoint, CellPoint, CellPoint];
      center: CellPoint;
    }
  | {
      kind: 'crosshair';
      center: CellPoint;
    };

const CORNER_NDC: ReadonlyArray<readonly [number, number]> = [
  [-1, 1],
  [1, 1],
  [1, -1],
  [-1, -1],
];

const GROUND_RAY_EPS = -1e-5;

function clampCell(pt: CellPoint, grid: GridSize): CellPoint {
  return {
    x: Math.min(grid.w, Math.max(0, pt.x)),
    y: Math.min(grid.h, Math.max(0, pt.y)),
  };
}

/**
 * Intersect the 4 perspective viewport corner rays with the ground plane y = 0, returning a clamped
 * quad in fractional cell coordinates, or a center-crosshair fallback if any corner ray misses y = 0.
 */
export function projectFrustumToGround(
  pose: Camera3DPose,
  width: number,
  height: number,
  grid: GridSize,
  fovDeg = CAMERA_FOV_DEG,
): FrustumProjection {
  const center = clampCell(worldToCell(pose.targetX, pose.targetZ, grid), grid);

  const sinPhi = Math.sin(pose.polar);
  const cosPhi = Math.cos(pose.polar);
  const sinTheta = Math.sin(pose.azimuth);
  const cosTheta = Math.cos(pose.azimuth);

  const camX = pose.targetX + pose.distance * sinPhi * sinTheta;
  const camY = pose.distance * cosPhi;
  const camZ = pose.targetZ + pose.distance * sinPhi * cosTheta;

  if (camY <= 0 || !Number.isFinite(camY)) {
    return { kind: 'crosshair', center };
  }

  // Camera orthonormal basis matching Three.js PerspectiveCamera looking at (targetX, 0, targetZ) with world up +Y.
  const fx = -sinPhi * sinTheta;
  const fy = -cosPhi;
  const fz = -sinPhi * cosTheta;

  const rx = cosTheta;
  const rz = -sinTheta;

  const ux = -sinTheta * cosPhi;
  const uy = sinPhi;
  const uz = -cosTheta * cosPhi;

  const aspect = height > 0 ? width / height : grid.w / grid.h;
  const tanHalfV = Math.tan((fovDeg * Math.PI) / 360);
  const tanHalfH = tanHalfV * aspect;

  const corners: CellPoint[] = [];
  for (let i = 0; i < CORNER_NDC.length; i++) {
    const [nx, ny] = CORNER_NDC[i];
    const sx = nx * tanHalfH;
    const sy = ny * tanHalfV;
    const dx = fx + sx * rx + sy * ux;
    const dy = fy + sy * uy;
    const dz = fz + sx * rz + sy * uz;

    if (dy >= GROUND_RAY_EPS) {
      return { kind: 'crosshair', center };
    }
    const t = -camY / dy;
    if (!Number.isFinite(t) || t <= 0) {
      return { kind: 'crosshair', center };
    }
    const wx = camX + t * dx;
    const wz = camZ + t * dz;
    corners.push(clampCell(worldToCell(wx, wz, grid), grid));
  }

  return {
    kind: 'quad',
    corners: [corners[0], corners[1], corners[2], corners[3]],
    center,
  };
}

/**
 * Hit-test a canvas CSS pixel against the bottom-right minimap (visible only when zoom > 1.02).
 * Returns the target map cell and centered 3D world coordinates, or null if outside/hidden.
 */
export function hitTestMinimap(
  px: number,
  py: number,
  width: number,
  height: number,
  zoom: number,
  grid: GridSize,
): MinimapHit | null {
  if (zoom <= MINIMAP_ZOOM_THRESHOLD) return null;
  const m = minimapRect({ width, height }, grid);
  if (m.w <= 0 || m.h <= 0) return null;
  if (px < m.x || px > m.x + m.w || py < m.y || py > m.y + m.h) return null;

  const cellX = Math.min(grid.w, Math.max(0, ((px - m.x) / m.w) * grid.w));
  const cellY = Math.min(grid.h, Math.max(0, ((py - m.y) / m.h) * grid.h));
  const world = cellToWorld(cellX, cellY, grid);
  return { cellX, cellY, worldX: world.x, worldZ: world.z };
}

/** Jump the 3D orbit target to a minimap hit while keeping distance, polar, and azimuth intact. */
export function applyMinimapJump(
  pose: Camera3DPose,
  target: Pick<MinimapHit, 'worldX' | 'worldZ'>,
  width: number,
  height: number,
  grid: GridSize,
  fovDeg = CAMERA_FOV_DEG,
): Camera3DPose {
  return clampWithCloseLimit(
    { ...pose, targetX: target.worldX, targetZ: target.worldZ },
    width,
    height,
    grid,
    fovDeg,
  );
}

export interface LabelPalette {
  ink: string;
  mute: string;
  danger: string;
  fleetB: string;
}

export interface BillboardLabelEntry {
  key: string;
  kind: 'base' | 'deposit';
  text: string;
  color: string;
  wx: number;
  wy: number;
  wz: number;
  /** True only when the label is new or its text/color changed (triggers CanvasTexture regeneration). */
  dirty: boolean;
}

export interface BillboardLabelSnapshot {
  labels: readonly BillboardLabelEntry[];
  removedKeys: readonly string[];
}

interface CachedLabelState {
  text: string;
  color: string;
}

export interface ResolvedViewVisibility {
  viewFleet: number | null;
  seen: Uint8Array;
  seenKey: string;
  rivalView: boolean;
}

/** Resolve the active View Fleet perspective into its Visibility mask and cache key. */
export function resolveViewVisibility(s: Sim, viewFleet: number | null): ResolvedViewVisibility {
  const vf = viewFleet != null && viewFleet >= 0 && viewFleet < s.fleets.length ? viewFleet : null;
  const seen = vf == null ? s.shown : s.fleets[vf].seen;
  const seenKey = vf == null ? `all:${s.shownCount}` : `${vf}:${s.fleets[vf].seenCount}`;
  const rivalView = vf != null && s.fleets[vf].opponent;
  return { viewFleet: vf, seen, seenKey, rivalView };
}

/** True when an Ore deposit is visible under the resolved View Fleet Visibility mask. */
export function isDepositVisible(s: Sim, d: Deposit, vis: ResolvedViewVisibility): boolean {
  if (vis.viewFleet == null) return d.seen || d.rivalSeen;
  if (vis.rivalView) return d.rivalSeen;
  return d.seen && Boolean(vis.seen[s.grid.idx(d.x, d.y)]);
}

/**
 * Pure-TS cache for zoomed-in 3D Base and Ore deposit billboard labels.
 * Enforces 2D detail thresholds, View Fleet Visibility honesty, and text/color-change-only texture rebuilds.
 */
export class BillboardLabelCache3D {
  private readonly entries = new Map<string, CachedLabelState>();
  private readonly activeKeys = new Set<string>();
  private readonly outLabels: BillboardLabelEntry[] = [];
  private readonly outRemoved: string[] = [];
  private _textureBuildCount = 0;

  get textureBuildCount(): number {
    return this._textureBuildCount;
  }

  private upsert(
    key: string,
    kind: 'base' | 'deposit',
    text: string,
    color: string,
    wx: number,
    wy: number,
    wz: number,
  ): void {
    this.activeKeys.add(key);
    const prev = this.entries.get(key);
    const dirty = !prev || prev.text !== text || prev.color !== color;
    if (dirty) {
      this.entries.set(key, { text, color });
      this._textureBuildCount++;
    }
    this.outLabels.push({ key, kind, text, color, wx, wy, wz, dirty });
  }

  update(
    s: Sim,
    palette: LabelPalette,
    options: { viewFleet: number | null; cellPx: number },
  ): BillboardLabelSnapshot {
    this.activeKeys.clear();
    this.outLabels.length = 0;
    this.outRemoved.length = 0;

    const { viewFleet, cellPx } = options;
    const vis = resolveViewVisibility(s, viewFleet);
    const { viewFleet: vf, seen } = vis;
    const halfW = s.grid.w / 2;
    const halfH = s.grid.h / 2;

    if (cellPx >= BASE_LABEL_CELL_PX) {
      const lettered = played(s).length > 1;
      for (let fi = 0; fi < s.fleets.length; fi++) {
        const f = s.fleets[fi];
        const b = f.base;
        if (f.opponent || ((f.id || vf != null) && !seen[s.grid.idx(b.x, b.y)])) continue;
        const text = lettered ? `BASE ${fleetLetter(f.id)}` : 'BASE';
        const color = f.id > 0 ? palette.fleetB : palette.ink;
        this.upsert(
          `base:${f.id}`,
          'base',
          text,
          color,
          b.x + 0.5 - halfW,
          BASE_LABEL_Y,
          b.y + 0.5 - halfH,
        );
      }

      const rival = rivalFleet(s);
      if (rival && seen[s.grid.idx(rival.base.x, rival.base.y)]) {
        this.upsert(
          `base:${rival.id}`,
          'base',
          'RIVAL',
          palette.danger,
          rival.base.x + 0.5 - halfW,
          BASE_LABEL_Y,
          rival.base.y + 0.5 - halfH,
        );
      }
    }

    if (cellPx >= DETAIL_CELL_PX) {
      for (let di = 0; di < s.deposits.length; di++) {
        const d = s.deposits[di];
        if (d.dropped || !isDepositVisible(s, d, vis)) continue;

        const text = d.amt > 0 ? String(d.amt) : 'empty';
        const color = d.amt > 0 ? palette.ink : palette.mute;
        this.upsert(
          `deposit:${d.id}`,
          'deposit',
          text,
          color,
          d.x + 0.5 - halfW,
          DEPOSIT_LABEL_Y,
          d.y + 0.5 - halfH,
        );
      }
    }

    for (const key of this.entries.keys()) {
      if (!this.activeKeys.has(key)) {
        this.outRemoved.push(key);
      }
    }
    for (let i = 0; i < this.outRemoved.length; i++) {
      this.entries.delete(this.outRemoved[i]);
    }

    return {
      labels: this.outLabels,
      removedKeys: this.outRemoved,
    };
  }

  /** Clear all cached entries and return their keys so GPU textures/materials can be disposed. */
  clear(): string[] {
    const keys = [...this.entries.keys()];
    this.entries.clear();
    this.activeKeys.clear();
    return keys;
  }
}

export interface StormBarLayout {
  fraction: number;
  width: number;
  height: number;
  danger: boolean;
  color: string;
}

export function computeStormBar(
  sim: Pick<Sim, 'tick' | 'limit'>,
  canvasWidth: number,
  palette: { danger: string; line: string },
): StormBarLayout {
  const raw = sim.limit > 0 ? (sim.limit - sim.tick) / sim.limit : 0;
  const fraction = Math.max(0, Math.min(1, raw));
  const danger = fraction < STORM_DANGER_FRACTION;
  return {
    fraction,
    width: canvasWidth * fraction,
    height: STORM_BAR_HEIGHT,
    danger,
    color: danger ? palette.danger : palette.line,
  };
}
