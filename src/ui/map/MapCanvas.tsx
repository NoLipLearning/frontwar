import { useEffect, useRef, useState } from 'react';
import { t } from '../lang/en';
import { loadWorld, type LoadedWorld } from './loadWorld';
import { MapRenderer, type MapMode, type MapView } from './renderer';

interface Props {
  mode: MapMode;
  selected: number;
  onSelect: (province: number) => void;
  onLoaded: (world: LoadedWorld) => void;
  /** Workshops per state, in world order, for the industry map mode. */
  industry: number[];
}

/** Closest zoom. The map grid gets blocky beyond this; a finer grid can raise it later. */
const MAX_ZOOM = 6;
/** Where the map opens: central Europe. */
const START = { lon: 14, lat: 50, zoom: 1.5 };

export function MapCanvas({ mode, selected, onSelect, onLoaded, industry }: Props) {
  const glCanvas = useRef<HTMLCanvasElement>(null);
  const labelCanvas = useRef<HTMLCanvasElement>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | string>('loading');
  const api = useRef<{ setMode(m: MapMode): void; setSelected(id: number): void; zoomBy(f: number): void; setIndustry(v: number[]): void } | null>(null);

  useEffect(() => {
    let cancelled = false;
    let cleanup = () => {};
    loadWorld()
      .then((data) => {
        if (cancelled) return;
        const canvas = glCanvas.current!;
        const labels = labelCanvas.current!;
        const renderer = new MapRenderer(canvas, data);
        const { world, ids } = data;
        const W = world.width, H = world.height;
        const view: MapView = { cx: 0, cy: 0, zoom: START.zoom };
        let selectedId = 0, hoverId = 0, dirty = true, frame = 0;

        // Miller projection, matching tools/build-map.mjs.
        const miller = (lat: number) => 1.25 * Math.log(Math.tan(Math.PI / 4 + 0.4 * (lat * Math.PI) / 180));
        const scale = W / (2 * Math.PI);
        view.cx = ((START.lon + 180) / 360) * W;
        view.cy = (miller(world.projection.latTop) - miller(START.lat)) * scale;

        const clamp = () => {
          const h = canvas.clientHeight || 1;
          const minZoom = h / H;
          view.zoom = Math.min(MAX_ZOOM, Math.max(minZoom, view.zoom));
          const half = h / 2 / view.zoom;
          view.cy = Math.min(H - half, Math.max(half, view.cy));
          view.cx = ((view.cx % W) + W) % W;
        };
        const toMap = (sx: number, sy: number) => ({
          x: view.cx + (sx - canvas.clientWidth / 2) / view.zoom,
          y: view.cy + (sy - canvas.clientHeight / 2) / view.zoom,
        });
        const provinceAt = (sx: number, sy: number): number => {
          const m = toMap(sx, sy);
          const y = Math.floor(m.y);
          if (y < 0 || y >= H) return 0;
          const x = ((Math.floor(m.x) % W) + W) % W;
          return ids[y * W + x] ?? 0;
        };
        const zoomAt = (sx: number, sy: number, factor: number) => {
          const before = toMap(sx, sy);
          view.zoom *= factor;
          clamp();
          const after = toMap(sx, sy);
          view.cx += before.x - after.x;
          view.cy += before.y - after.y;
          clamp();
          dirty = true;
        };

        const bySize = [...data.labels].sort((a, b) => b.span - a.span || (a.name < b.name ? -1 : 1));
        const drawLabels = () => {
          const dpr = Math.min(window.devicePixelRatio || 1, 2);
          const w = canvas.clientWidth, h = canvas.clientHeight;
          if (labels.width !== Math.round(w * dpr) || labels.height !== Math.round(h * dpr)) {
            labels.width = Math.round(w * dpr);
            labels.height = Math.round(h * dpr);
          }
          const ctx = labels.getContext('2d')!;
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.clearRect(0, 0, w, h);
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.lineJoin = 'round';
          const placed: { x: number; y: number; w: number; h: number }[] = [];
          for (const label of bySize) {
            const text = label.name.toUpperCase();
            // Fit the name to the country's width on screen; hide names too small or too large to help.
            const size = Math.min(34, (label.span * view.zoom * 1.25) / Math.max(4, text.length));
            if (size < 9 || label.span * view.zoom > w * 1.6) continue;
            const sy = (label.y - view.cy) * view.zoom + h / 2;
            if (sy < -20 || sy > h + 20) continue;
            for (const shift of [-W, 0, W]) {
              const sx = (label.x + shift - view.cx) * view.zoom + w / 2;
              if (sx < -200 || sx > w + 200) continue;
              // Larger countries are drawn first; a name that would overlap one already drawn is left out.
              const box = { x: sx, y: sy, w: text.length * size * 0.82 + 8, h: size * 1.3 };
              if (placed.some((o) => Math.abs(o.x - box.x) * 2 < o.w + box.w && Math.abs(o.y - box.y) * 2 < o.h + box.h)) continue;
              placed.push(box);
              ctx.font = `600 ${size}px Georgia, 'Times New Roman', serif`;
              ctx.letterSpacing = `${size * 0.12}px`;
              ctx.strokeStyle = 'rgba(12, 14, 17, 0.55)';
              ctx.lineWidth = Math.max(2, size * 0.18);
              ctx.strokeText(text, sx, sy);
              ctx.fillStyle = 'rgba(244, 238, 222, 0.92)';
              ctx.fillText(text, sx, sy);
            }
          }
        };

        const loop = () => {
          if (dirty) {
            dirty = false;
            clamp();
            renderer.draw(view, selectedId, hoverId);
            drawLabels();
          }
          frame = requestAnimationFrame(loop);
        };

        // Mouse and touch: drag to move, click to select, wheel or pinch to zoom.
        const pointers = new Map<number, { x: number; y: number }>();
        let moved = 0, pinch = 0;
        const local = (e: PointerEvent | WheelEvent) => {
          const r = canvas.getBoundingClientRect();
          return { x: e.clientX - r.left, y: e.clientY - r.top };
        };
        const onDown = (e: PointerEvent) => {
          canvas.setPointerCapture(e.pointerId);
          pointers.set(e.pointerId, local(e));
          moved = 0;
          pinch = 0;
        };
        const onMove = (e: PointerEvent) => {
          const now = local(e);
          const before = pointers.get(e.pointerId);
          if (!before) {
            const id = provinceAt(now.x, now.y);
            if (id !== hoverId) { hoverId = id; dirty = true; }
            return;
          }
          pointers.set(e.pointerId, now);
          if (pointers.size === 1) {
            view.cx -= (now.x - before.x) / view.zoom;
            view.cy -= (now.y - before.y) / view.zoom;
            moved += Math.abs(now.x - before.x) + Math.abs(now.y - before.y);
            dirty = true;
          } else if (pointers.size === 2) {
            const [a, b] = [...pointers.values()] as [{ x: number; y: number }, { x: number; y: number }];
            const dist = Math.hypot(a.x - b.x, a.y - b.y);
            if (pinch > 0 && dist > 0) zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, dist / pinch);
            pinch = dist;
            moved += 10;
          }
        };
        const onUp = (e: PointerEvent) => {
          const had = pointers.delete(e.pointerId);
          if (had && pointers.size === 0 && moved < 5 && e.type === 'pointerup') {
            const at = local(e);
            onSelect(provinceAt(at.x, at.y));
          }
        };
        const onLeave = () => { if (hoverId !== 0) { hoverId = 0; dirty = true; } };
        const onWheel = (e: WheelEvent) => {
          e.preventDefault();
          const at = local(e);
          zoomAt(at.x, at.y, Math.exp(-e.deltaY * 0.0015));
        };
        const onKey = (e: KeyboardEvent) => {
          if (e.target instanceof HTMLInputElement) return;
          const step = 80 / view.zoom;
          if (e.code === 'ArrowLeft' || e.code === 'KeyA') view.cx -= step;
          else if (e.code === 'ArrowRight' || e.code === 'KeyD') view.cx += step;
          else if (e.code === 'ArrowUp' || e.code === 'KeyW') view.cy -= step;
          else if (e.code === 'ArrowDown' || e.code === 'KeyS') view.cy += step;
          else if (e.code === 'Equal' || e.code === 'NumpadAdd') view.zoom *= 1.25;
          else if (e.code === 'Minus' || e.code === 'NumpadSubtract') view.zoom /= 1.25;
          else return;
          e.preventDefault();
          dirty = true;
        };
        const onResize = () => { dirty = true; };

        canvas.addEventListener('pointerdown', onDown);
        canvas.addEventListener('pointermove', onMove);
        canvas.addEventListener('pointerup', onUp);
        canvas.addEventListener('pointercancel', onUp);
        canvas.addEventListener('pointerleave', onLeave);
        canvas.addEventListener('wheel', onWheel, { passive: false });
        window.addEventListener('keydown', onKey);
        const observer = new ResizeObserver(onResize);
        observer.observe(canvas);

        api.current = {
          setMode: (m) => { renderer.setMode(m); dirty = true; },
          setSelected: (id) => { selectedId = id; dirty = true; },
          zoomBy: (f) => zoomAt(canvas.clientWidth / 2, canvas.clientHeight / 2, f),
          setIndustry: (v) => { renderer.setIndustry(v); dirty = true; },
        };
        api.current.setMode(mode);
        api.current.setSelected(selected);
        frame = requestAnimationFrame(loop);
        setStatus('ready');
        onLoaded(data);

        cleanup = () => {
          cancelAnimationFrame(frame);
          observer.disconnect();
          window.removeEventListener('keydown', onKey);
          canvas.removeEventListener('pointerdown', onDown);
          canvas.removeEventListener('pointermove', onMove);
          canvas.removeEventListener('pointerup', onUp);
          canvas.removeEventListener('pointercancel', onUp);
          canvas.removeEventListener('pointerleave', onLeave);
          canvas.removeEventListener('wheel', onWheel);
          api.current = null;
        };
      })
      .catch((error: unknown) => {
        if (!cancelled) setStatus(error instanceof Error ? error.message : String(error));
      });
    return () => {
      cancelled = true;
      cleanup();
    };
    // The map is set up once; later changes go through the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => api.current?.setMode(mode), [mode]);
  useEffect(() => api.current?.setSelected(selected), [selected]);
  const industryKey = industry.join(',');
  useEffect(() => api.current?.setIndustry(industry), [industryKey, status]);

  return (
    <div className="map">
      <canvas ref={glCanvas} className="map-canvas" data-testid="map" />
      <canvas ref={labelCanvas} className="map-labels" />
      {status === 'ready' && (
        <div className="map-zoom">
          <button onClick={() => api.current?.zoomBy(1.5)} aria-label={t('map.zoomIn')} title={t('map.zoomIn')}>+</button>
          <button onClick={() => api.current?.zoomBy(1 / 1.5)} aria-label={t('map.zoomOut')} title={t('map.zoomOut')}>−</button>
        </div>
      )}
      {status === 'loading' && <div className="map-status">{t('map.loading')}</div>}
      {status !== 'loading' && status !== 'ready' && (
        <div className="map-status error" role="alert">{t('map.failed', { reason: status })}</div>
      )}
    </div>
  );
}
