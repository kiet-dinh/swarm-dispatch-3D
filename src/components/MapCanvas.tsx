import { useCallback, useEffect, useRef, useState } from 'react';
import type { MutableRefObject, PointerEvent, ReactNode } from 'react';
import type { Sim } from '../sim';
import type { Speed } from '../game/frame';
import { TerrainLayer, drawMap, readPalette } from '../render/drawMap';
import type { Palette } from '../render/drawMap';
import {
  centerOn, clampCamera, fitCamera, maxZoom, minimapRect, toView, toWorld, zoomAt,
} from '../render/camera';
import type { Camera } from '../render/camera';
import type { FollowMode } from '../render3d/interaction';
import type { Map3DHandle, Map3DOptions } from '../render3d/map3d';

type ViewMode = '2d' | '3d' | '3d+';
type Map3DModule = { mountMap3D: (options: Map3DOptions) => Map3DHandle };

interface Props {
  simRef: MutableRefObject<Sim | null>;
  selectedId: number | null;
  /** Whose sightings the map shows, on missions with several fleets: one fleet's, or null for all. */
  viewFleet?: number | null;
  onSelect: (id: number | null) => void;
  /** Redraw the map at most this often while nothing on it is moved by the player (0: every frame). */
  drawEveryMs?: number;
  /** Current simulation speed tier (used by the 3D view for interpolation/snapping and throttling). */
  speed?: Speed;
  /** Whether the simulation is actively running (paused freezes 3D ambient animations). */
  running?: boolean;
  children?: ReactNode;
}

/** A pointer that moves less than this many pixels between press and release is a click, not a drag. */
const DRAG_PX = 4;
/** Zoom applied by the + and − buttons. */
const STEP = 1.5;
/** Zoom that Follow jumps to when the whole map is showing. */
const FOLLOW_ZOOM = 2.5;
/**
 * The Bloom chip's setting for this page session: On on first entry into 3D+, kept across 2D, 3D and 3D+
 * switches and remounts, and back to On on a fresh page load (never written to storage).
 */
let sessionBloom = true;
/** The Orbit | Chase chip's setting, kept for the page session in the same way. */
let sessionFollowMode: FollowMode = 'orbit';
/** How long a non-blocking WebGL fallback notice stays visible. */
const NOTICE_MS = 5000;

/**
 * The field map. Draws every animation frame from the live sim, independent of React renders.
 * Wheel or pinch to zoom, drag to pan, click an agent to inspect it, click the minimap to jump.
 * Supports an opt-in lazy-loaded 3D terrain diorama via the top-right 2D | 3D toggle.
 */
export function MapCanvas({
  simRef,
  selectedId,
  viewFleet = null,
  onSelect,
  drawEveryMs = 0,
  speed = 1,
  running = false,
  children,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const host3dRef = useRef<HTMLDivElement>(null);
  const sizeRef = useRef({ w: 800, h: 509 });
  const camRef = useRef<Camera>(fitCamera());
  const lastSimRef = useRef<Sim | null>(null);
  const selRef = useRef(selectedId);
  selRef.current = selectedId;
  const viewRef = useRef(viewFleet);
  viewRef.current = viewFleet;
  const drawEveryRef = useRef(drawEveryMs);
  drawEveryRef.current = drawEveryMs;
  const speedRef = useRef<Speed>(speed);
  speedRef.current = speed;
  const runningRef = useRef(running);
  runningRef.current = running;
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const [follow, setFollow] = useState(false);
  const followRef = useRef(follow);
  followRef.current = follow;
  const [zoom, setZoom] = useState(1);
  const [isFit3d, setIsFit3d] = useState(true);
  const [mode, setMode] = useState<ViewMode>('2d');
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const is3D = mode !== '2d';
  /** The 3D view being fetched, so the button that was pressed shows it. */
  const [loadingMode, setLoadingMode] = useState<ViewMode | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [bloom, setBloomState] = useState(sessionBloom);
  const bloomRef = useRef(bloom);
  bloomRef.current = bloom;
  const setBloom = useCallback((on: boolean) => {
    sessionBloom = on;
    setBloomState(on);
  }, []);
  const [followMode, setFollowModeState] = useState(sessionFollowMode);
  const followModeRef = useRef(followMode);
  followModeRef.current = followMode;
  const setFollowMode = (next: FollowMode) => {
    sessionFollowMode = next;
    setFollowModeState(next);
  };

  const mod3dRef = useRef<Map3DModule | null>(null);
  const map3dRef = useRef<Map3DHandle | null>(null);
  const loadTokenRef = useRef(0);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const grid = () => simRef.current!.grid;

  const showNotice = useCallback((msg: string) => {
    setNotice(msg);
    if (noticeTimerRef.current != null) clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = setTimeout(() => {
      setNotice(null);
      noticeTimerRef.current = null;
    }, NOTICE_MS);
  }, []);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current != null) clearTimeout(noticeTimerRef.current);
    };
  }, []);

  /** Every 2D camera change goes through here, so clamping, touch behavior and the zoom readout stay in step. */
  const setCam = useCallback((cam: Camera) => {
    const { w, h } = sizeRef.current;
    const next = clampCamera(cam, w, h, simRef.current!.grid);
    camRef.current = next;
    // At full view, let a one-finger swipe scroll the page; once zoomed in, the map owns the gesture.
    if (canvasRef.current) canvasRef.current.style.touchAction = next.zoom > 1.01 ? 'none' : 'pan-y';
    setZoom((z) => (Math.abs(z - next.zoom) > 0.01 ? next.zoom : z));
  }, [simRef]);

  const switchMode = useCallback((next: ViewMode) => {
    if (next === '2d') {
      loadTokenRef.current++;
      setLoadingMode(null);
      setMode('2d');
      return;
    }
    if (mode === next || loadingMode) return;
    setNotice(null);
    if (mod3dRef.current) {
      setMode(next);
      return;
    }
    const token = ++loadTokenRef.current;
    setLoadingMode(next);
    import('../render3d/map3d')
      .then((mod) => {
        if (loadTokenRef.current !== token) return;
        mod3dRef.current = mod;
        setLoadingMode(null);
        setMode(next);
      })
      .catch(() => {
        if (loadTokenRef.current !== token) return;
        setLoadingMode(null);
        setMode('2d');
        showNotice('3D view could not be loaded — staying in 2D.');
      });
  }, [mode, loadingMode, showNotice]);

  // ---- 2D canvas render loop (active only in 2D mode)

  useEffect(() => {
    if (mode !== '2d') return;
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext('2d')!;
    const terrain = new TerrainLayer();
    let palette: Palette = readPalette(canvas);

    const resize = () => {
      // Opening 3D removes the canvas a moment before this effect is cleaned up, and the observer can fire between.
      const wrap = canvas.parentElement;
      if (!wrap) return;
      const g = simRef.current!.grid;
      const w = wrap.clientWidth || 800;
      const h = (w * g.h) / g.w;
      const dpr = window.devicePixelRatio || 1;
      sizeRef.current = { w, h };
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      palette = readPalette(canvas);
      setCam(camRef.current);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas.parentElement!);

    let raf = 0;
    /** What the map last showed, and when. */
    let drawn: { at: number; cam: Camera | null; sel: number | null; view: number | null } = { at: -Infinity, cam: null, sel: null, view: null };
    const frame = () => {
      const s = simRef.current!;
      if (s !== lastSimRef.current) {
        // A new mission or a reset shows the whole map again. A rules change before the start
        // also rebuilds the run, but the view stays where the player left it.
        const prev = lastSimRef.current;
        const sameStart = prev && prev.level === s.level && prev.tick === 0 && s.tick === 0;
        lastSimRef.current = s;
        if (!sameStart) {
          camRef.current = fitCamera();
          setFollow(false);
        }
        resize();
      }
      // At Max, the map redraws only every so often, unless the player pans, zooms, picks an agent or a view.
      const now = performance.now();
      const v = viewRef.current;
      const moved = camRef.current !== drawn.cam || selRef.current !== drawn.sel || v !== drawn.view;
      if (drawEveryRef.current > 0 && !moved && now - drawn.at < drawEveryRef.current) {
        raf = requestAnimationFrame(frame);
        return;
      }
      const { w, h } = sizeRef.current;
      const sel = selRef.current != null ? s.byId.get(selRef.current) : undefined;
      if (followRef.current && sel) {
        camRef.current = centerOn(camRef.current, sel.rx + 0.5, sel.ry + 0.5, w, h, s.grid);
      }
      const vf = v != null && v >= 0 && v < s.fleets.length ? v : null;
      drawMap(ctx, s, toView(camRef.current, w, h, s.grid), selRef.current, palette, terrain, vf);
      drawn = { at: now, cam: camRef.current, sel: selRef.current, view: v };
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    // Wheel zoom needs a non-passive listener so the page does not scroll at the same time.
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = canvas.getBoundingClientRect();
      const { w, h } = sizeRef.current;
      const factor = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0015));
      setCam(zoomAt(camRef.current, factor, e.clientX - r.left, e.clientY - r.top, w, h, simRef.current!.grid));
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      canvas.removeEventListener('wheel', onWheel);
    };
  }, [mode, simRef, setCam]);

  // ---- 3D WebGL lifecycle (shared by Tactical 3D and Diorama 3D, lazy-loaded)

  useEffect(() => {
    if (!is3D) return;
    const mod = mod3dRef.current;
    const host = host3dRef.current;
    if (!mod || !host) return;

    let handle: Map3DHandle;
    try {
      handle = mod.mountMap3D({
        container: host,
        initialStyle: modeRef.current === '3d+' ? 'diorama' : 'tactical',
        initialBloom: bloomRef.current,
        initialFollowMode: followModeRef.current,
        simRef,
        viewFleetRef: viewRef,
        selectedIdRef: selRef,
        followRef,
        speedRef,
        runningRef,
        initialCamera2D: camRef.current,
        onResize: (w, h) => {
          sizeRef.current = { w, h };
        },
        onZoomChange: (nextZoom, isFit) => {
          setZoom((z) => (Math.abs(z - nextZoom) > 0.01 ? nextZoom : z));
          setIsFit3d(isFit);
        },
        onSelect: (id) => {
          onSelectRef.current(id);
        },
        onCancelFollow: () => {
          setFollow(false);
        },
        onSimReset: () => {
          setFollow(false);
        },
        onFallback: (reason) => {
          showNotice(reason);
          setMode('2d');
        },
        onBloomFallback: (reason) => {
          showNotice(reason);
          setBloom(false);
        },
        onSlow: showNotice,
      });
    } catch {
      showNotice('WebGL is unavailable — switched back to 2D.');
      setMode('2d');
      return;
    }

    map3dRef.current = handle;

    return () => {
      // Sync 3D center and approximate zoom back to 2D before disposing WebGL resources.
      try {
        const synced = handle.getCamera2D();
        const s = simRef.current;
        if (s) {
          lastSimRef.current = s;
          const { w, h } = sizeRef.current;
          camRef.current = clampCamera(synced, w, h, s.grid);
        }
      } catch {
        // Ignore if context was already lost.
      }
      handle.dispose();
      map3dRef.current = null;
    };
  }, [is3D, simRef, showNotice, setBloom]);

  useEffect(() => {
    if (!is3D) return;
    map3dRef.current?.setStyle(mode === '3d+' ? 'diorama' : 'tactical');
  }, [is3D, mode]);

  useEffect(() => {
    map3dRef.current?.setBloom(bloom);
  }, [bloom]);

  useEffect(() => {
    map3dRef.current?.setFollowMode(followMode);
  }, [followMode]);

  // ---- pointer gestures (2D mode): drag to pan, pinch to zoom, click to select

  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef({ startX: 0, startY: 0, dragged: false, pinchDist: 0 });

  const local = (e: PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const onPointerDown = (e: PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = local(e);
    pointers.current.set(e.pointerId, p);
    if (pointers.current.size === 1) gesture.current = { startX: p.x, startY: p.y, dragged: false, pinchDist: 0 };
    else gesture.current.dragged = true;
  };

  const onPointerMove = (e: PointerEvent<HTMLCanvasElement>) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    const p = local(e);
    pointers.current.set(e.pointerId, p);
    const { w, h } = sizeRef.current;
    const g = grid();
    const cam = camRef.current;
    const cell = toView(cam, w, h, g).cell;

    if (pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const g0 = gesture.current;
      if (g0.pinchDist > 0) setCam(zoomAt(cam, dist / g0.pinchDist, (a.x + b.x) / 2, (a.y + b.y) / 2, w, h, g));
      g0.pinchDist = dist;
      return;
    }
    const g0 = gesture.current;
    if (!g0.dragged && Math.hypot(p.x - g0.startX, p.y - g0.startY) < DRAG_PX) return;
    g0.dragged = true;
    if (cam.zoom <= 1.01) return;
    setFollow(false);
    setCam({ ...cam, x: cam.x - (p.x - prev.x) / cell, y: cam.y - (p.y - prev.y) / cell });
  };

  const onPointerUp = (e: PointerEvent<HTMLCanvasElement>) => {
    const p = local(e);
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) gesture.current.pinchDist = 0;
    if (pointers.current.size > 0 || gesture.current.dragged) return;
    handleClick(p.x, p.y);
  };

  const handleClick = (px: number, py: number) => {
    const s = simRef.current!;
    const { w, h } = sizeRef.current;
    const view = toView(camRef.current, w, h, s.grid);
    // A click on the minimap jumps the view there.
    if (view.zoom > 1.02) {
      const m = minimapRect(view, s.grid);
      if (px >= m.x && px <= m.x + m.w && py >= m.y && py <= m.y + m.h) {
        setFollow(false);
        const k = s.grid.w / m.w;
        setCam(centerOn(camRef.current, (px - m.x) * k, (py - m.y) * k, w, h, s.grid));
        return;
      }
    }
    const pt = toWorld(view, px, py);
    let best: number | null = null;
    let bd = Math.max(1.6, 10 / view.cell);
    for (const a of s.agents) {
      const d = Math.hypot(a.rx + 0.5 - pt.x, a.ry + 0.5 - pt.y);
      if (d < bd) {
        bd = d;
        best = a.id;
      }
    }
    if (best == null) setFollow(false);
    onSelect(best);
  };

  // ---- buttons

  const zoomBy = (factor: number) => {
    if (is3D) {
      map3dRef.current?.zoomBy(factor);
      return;
    }
    const { w, h } = sizeRef.current;
    setCam(zoomAt(camRef.current, factor, w / 2, h / 2, w, h, grid()));
  };

  const handleFit = () => {
    setFollow(false);
    if (is3D) {
      map3dRef.current?.fit();
      return;
    }
    setCam(fitCamera());
  };

  const toggleFollow = () => {
    const next = !follow;
    setFollow(next);
    if (next && mode === '2d' && camRef.current.zoom < FOLLOW_ZOOM) {
      const { w } = sizeRef.current;
      setCam({ ...camRef.current, zoom: Math.min(FOLLOW_ZOOM, maxZoom(w, grid())) });
    }
  };

  const atMax = zoom >= maxZoom(sizeRef.current.w, grid()) - 0.01;
  const fitDisabled = is3D ? isFit3d : zoom <= 1.01;

  return (
    <div className="canvas-wrap">
      {mode === '2d' ? (
        <canvas
          ref={canvasRef}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          aria-label="Simulation map. Click an agent to inspect it. Scroll or pinch to zoom, drag to pan."
        />
      ) : (
        <div ref={host3dRef} className="map3d-host" />
      )}
      {notice && (
        <div className="map-notice" role="status" aria-live="polite">
          {notice}
        </div>
      )}
      <div className="camctl-bar">
        <div className="camctl" role="group" aria-label="View dimension">
          <button
            type="button"
            aria-pressed={mode === '2d'}
            onClick={() => switchMode('2d')}
          >
            2D
          </button>
          <button
            type="button"
            aria-pressed={mode === '3d'}
            aria-busy={loadingMode === '3d'}
            disabled={loadingMode != null}
            className={loadingMode === '3d' ? 'loading' : undefined}
            onClick={() => switchMode('3d')}
          >
            {loadingMode === '3d' ? '3D…' : '3D'}
          </button>
          <button
            type="button"
            aria-pressed={mode === '3d+'}
            aria-busy={loadingMode === '3d+'}
            disabled={loadingMode != null}
            className={loadingMode === '3d+' ? 'loading' : undefined}
            onClick={() => switchMode('3d+')}
          >
            {loadingMode === '3d+' ? '3D+…' : '3D+'}
          </button>
        </div>
        {mode === '3d+' && (
          <div className="camctl" role="group" aria-label="Diorama effects">
            <button
              type="button"
              aria-pressed={bloom}
              title="Selective Bloom: soft glow on ore cores, visors, beacons, radio and alarms"
              onClick={() => setBloom(!bloom)}
            >
              Bloom
            </button>
          </div>
        )}
        {mode === '3d+' && follow && selectedId != null && (
          <div className="camctl" role="group" aria-label="Follow camera">
            <button
              type="button"
              aria-pressed={followMode === 'orbit'}
              title="Orbit: keep your own angle on the agent"
              onClick={() => setFollowMode('orbit')}
            >
              Orbit
            </button>
            <button
              type="button"
              aria-pressed={followMode === 'chase'}
              title="Chase: ride along behind the agent"
              onClick={() => setFollowMode('chase')}
            >
              Chase
            </button>
          </div>
        )}
        <div className="camctl" role="group" aria-label="Map view">
          <button type="button" onClick={() => zoomBy(STEP)} disabled={atMax} aria-label="Zoom in">+</button>
          <button type="button" onClick={() => zoomBy(1 / STEP)} disabled={zoom <= 1.01} aria-label="Zoom out">−</button>
          <button type="button" onClick={handleFit} disabled={fitDisabled}>
            Fit
          </button>
          {selectedId != null && (
            <button type="button" onClick={toggleFollow} aria-pressed={follow}>
              Follow
            </button>
          )}
        </div>
      </div>
      {children}
    </div>
  );
}
