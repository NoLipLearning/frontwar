import { useEffect, useRef, useState } from 'react';
import { HoverCardBox, type Tip } from '../HoverCard';
import { t } from '../lang/en';
import { titleFontReady } from '../fonts';
import { effectiveSkin, settings, skinFolder } from '../settings';
import type { Holding } from './holding';
import { buildLabels, loadWorld, type CountryLabel, type LoadedWorld } from './loadWorld';
import { MapRenderer, nightIn, type MapMode, type MapView } from './renderer';
import { timed } from '../perf';

interface Props {
  mode: MapMode;
  selected: number;
  /** A province number, or a sea zone as a negative number, or 0. */
  /** A left click on the map; `add` when Shift (or Ctrl) was held, to add to what is picked. */
  onSelect: (province: number, add?: boolean) => void;
  /** A double click on a province (selects a whole army's formations). */
  /** A double click on a province; `visible` says whether another province is inside the map window now. */
  onDouble?: (province: number, visible: (province: number) => boolean) => void;
  onLoaded: (world: LoadedWorld) => void;
  /** The map cannot be shown: a file did not arrive, or the browser cannot draw it. */
  onFailed: (error: unknown) => void;
  /** Filled with the map's zoom (a factor above 1 zooms in), for the app's zoom buttons. */
  zoom?: { current: ((factor: number) => void) | null };
  /** Workshops per state, in world order, for the industry map mode. */
  industry: number[];
  /** The name of every country that owns land today; a country without one gets no name on the map. */
  countryNames: Record<string, string>;
  /** A colour per state, in world order, for the people map mode. */
  people: [number, number, number][];
  /** A colour per state, in world order, for the supply map mode. */
  supply: [number, number, number][];
  /** Formations to draw, one entry per province that holds any. */
  units: MapUnit[];
  /** Provinces the selected formation will march through, starting with where it stands. */
  route: number[];
  /** Right-click (or long press) on a province: an order for the selected formation. */
  onOrder: (province: number) => void;
  /** Provinces being fought over this hour. */
  battles: number[];
  /** For each battle, how it goes for the player from 0 (lost) to 100 (won); -1 where the player is not in it. */
  battleOdds?: number[];
  /** Who holds and who owns each province now. A new object means it changed; undefined before the game has a map. */
  holding: Holding | undefined;
  /** Naval bases, with the ships lying at each. */
  bases: MapBase[];
  /** Fleets at sea, one entry per country per sea zone. */
  fleets: MapFleet[];
  /** Sea zones the selected fleet will sail through, starting with where it is. */
  seaRoute: number[];
  /** Sea zones being fought over. */
  seaBattles: number[];
  /** Convoy routes to draw, each a list of sea zones. */
  convoyRoutes: number[][];
  /** The player's Operations: fronts, defensive lines and offensive arrows. */
  plans: MapPlan[];
  /** Provinces to mark while a sector is being drawn. */
  marks: number[];
  /** A request to centre the map on a province; a new `n` moves the map again to the same place. */
  focus?: { province: number; n: number };
  /** The words of the hover card for what the pointer rests on ('' for no card). Lines as HoverCardBox reads them. */
  tipFor?: (target: MapHover) => string;
  /** A box was dragged over the map: the provinces whose counters lay inside it. `add` keeps what was already picked. */
  onBox?: (provinces: number[], add: boolean) => void;
  /** The weather over each state, in world order: '' for clear, or 'mud' or 'snow'. Marked beside the state's name. */
  skies?: string[];
  /** People in each state, in world order: the night map lights its towns by them. */
  lights?: number[];
}

/** What the pointer rests on: a state (by the province under it), the formations in a province, a sea zone, or the ships in one. */
export type MapHover = { kind: 'state'; province: number } | { kind: 'units'; province: number } | { kind: 'sea'; sea: number } | { kind: 'fleet'; sea: number };

export interface MapPlan {
  /** Where the front runs: each pair is our province and the enemy province across the border. */
  pairs: [number, number][];
  /** A defensive line, in the order painted. */
  line: number[];
  /** An offensive arrow: from the middle of these front provinces to the target (0 for none). */
  from: number[];
  to: number;
  selected: boolean;
  executing: boolean;
  /** One arm of a pincer: its army and the other's, so the two arrows curve apart and meet at the target. */
  pincer?: { id: string; partner: string };
  /** A voyage between ports of the country's own side, not an attack. */
  voyage?: boolean;
}

export interface MapFleet {
  sea: number;
  ships: number;
  colour: [number, number, number];
  selected: boolean;
  sailing: boolean;
  /** Foreign ships the player's intel cannot count: a question mark instead of the number. */
  hidden?: boolean;
}

export interface MapBase {
  province: number;
  /** Ships in port, or aircraft on the field. */
  ships: number;
  /** An airfield rather than a naval base: drawn above the province with an aircraft on it. */
  air?: boolean;
  colour: [number, number, number];
  /** Foreign ships or aircraft the player's intel cannot count. */
  hidden?: boolean;
}

export interface MapUnit {
  province: number;
  count: number;
  colour: [number, number, number];
  /** What kind of troops the top formation of the stack is (its design's terrain row), for the symbol on the counter. */
  formation: string;
  selected: boolean;
  marching: boolean;
  /** Foreign formations the player's intel cannot count or name: a question mark, no symbol. */
  hidden?: boolean;
  /** Average organisation and strength of the formations here, 0 to 1. Drawn as bars under the counter. */
  organisation?: number;
  strength?: number;
}

/** Closest zoom. The map grid gets blocky beyond this; a finer grid can raise it later. */
const MAX_ZOOM = 6;
/** State names (and the weather beside them) show from this zoom on. */
const STATE_NAMES_FROM = 2.6;
/** The face of country names (src/ui/fonts.ts), with stand-ins while it loads. */
const TITLE_FONT = "Oswald, 'Arial Narrow', 'Liberation Sans Narrow', sans-serif";
/** Unit symbols the skin has a picture for (public/art/ui/<skin>/ui-sym-<kind>.png). */
const SYMBOLS = ['infantry', 'mountain-infantry', 'cavalry', 'motorised', 'armour', 'engineers', 'marine'];

/** Where the map opens: central Europe. */
const START = { lon: 14, lat: 50, zoom: 1.5 };
/** Frames slower than this while the map moves lower its detail; faster than FAST_FRAME_MS raise it again. */
const SLOW_FRAME_MS = 24;
const FAST_FRAME_MS = 18;
/** The least detail the moving map is drawn with (a share of the screen's pixels across). */
const MIN_DETAIL = 0.5;
/** The map is drawn sharp again this long (milliseconds) after it stops moving, or three slow frames if longer. */
const SHARP_AFTER_MS = 180;

export function MapCanvas({ lights, tipFor, onBox, skies, zoom, focus, mode, selected, onSelect, onDouble, onLoaded, onFailed, industry, countryNames, people, supply, units, route, onOrder, battles, battleOdds, holding, bases, fleets, seaRoute, seaBattles, convoyRoutes, plans, marks }: Props) {
  const orderRef = useRef(onOrder);
  orderRef.current = onOrder;
  // Read through a ref, because what a click does changes while drawing plans.
  const selectRef = useRef(onSelect);
  selectRef.current = onSelect;
  const doubleRef = useRef(onDouble);
  doubleRef.current = onDouble;
  const tipRef = useRef(tipFor);
  tipRef.current = tipFor;
  const boxRef = useRef(onBox);
  boxRef.current = onBox;
  const [tip, setTip] = useState<Tip | null>(null);
  const glCanvas = useRef<HTMLCanvasElement>(null);
  const labelCanvas = useRef<HTMLCanvasElement>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | string>('loading');
  /** Goes up when the graphics card gives the picture back after taking it away (sleep, a driver restart): the map is set up again where it was. */
  const [round, setRound] = useState(0);
  const kept = useRef<{ data: LoadedWorld; view: MapView } | null>(null);
  const api = useRef<{ setMode(m: MapMode): void; setSelected(id: number): void; zoomBy(f: number): void; setIndustry(v: number[]): void; setSupply(v: [number, number, number][]): void; setPeople(v: [number, number, number][]): void; setUnits(u: MapUnit[], r: number[], b: number[], o?: number[]): void; setHolding(h: Holding): void; setBases(b: MapBase[]): void; setNavy(f: MapFleet[], r: number[], b: number[], c: number[][]): void; setPlans(p: MapPlan[], m: number[]): void; centreOn(id: number): void; setSkies(s: string[]): void; setNames(n: Record<string, string>): void; setLights(v: number[]): void } | null>(null);

  useEffect(() => {
    let cancelled = false;
    let cleanup = () => {};
    const surface = glCanvas.current!;
    const onLost = (e: Event) => { e.preventDefault(); setStatus('loading'); };
    const onRestored = () => setRound((n) => n + 1);
    surface.addEventListener('webglcontextlost', onLost);
    surface.addEventListener('webglcontextrestored', onRestored);
    (kept.current ? Promise.resolve(kept.current.data) : loadWorld())
      .then((data) => {
        if (cancelled) return;
        const canvas = glCanvas.current!;
        const labels = labelCanvas.current!;
        const renderer = new MapRenderer(canvas, data);
        const { world, ids, seas } = data;
        const W = world.width, H = world.height;
        const again = kept.current;
        const view: MapView = again ? again.view : { cx: 0, cy: 0, zoom: START.zoom };
        kept.current = { data, view };
        // Two kinds of redraw. `dirty`: the ground itself (moved, zoomed, recoloured, hovered), which runs the
        // whole map shader on the graphics card. `counters`: only the layer drawn over it (formations, fleets,
        // arrows, the selection box), which is far cheaper. Most changes while the clock runs are counters only.
        let selectedId = 0, hoverId = 0, dirty = true, counters = false, frame = 0;
        void renderer.loadTextures().then((ok) => { if (ok && !cancelled) dirty = true; });
        let mapUnits: MapUnit[] = [], mapRoute: number[] = [], mapBattles: number[] = [], mapOdds: number[] = [];
        let mapBases: MapBase[] = [];
        let mapPlans: MapPlan[] = [], mapMarks: number[] = [];
        let mapFleets: MapFleet[] = [], mapSeaRoute: number[] = [], mapSeaBattles: number[] = [], mapConvoyRoutes: number[][] = [];

        // Miller projection, matching tools/build-map.mjs.
        const miller = (lat: number) => 1.25 * Math.log(Math.tan(Math.PI / 4 + 0.4 * (lat * Math.PI) / 180));
        const scale = W / (2 * Math.PI);
        if (!again) {
          view.cx = ((START.lon + 180) / 360) * W;
          view.cy = (miller(world.projection.latTop) - miller(START.lat)) * scale;
        }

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
          // Land is a province number; open water is its sea zone as a negative number.
          return ids[y * W + x] || -(seas[y * W + x] ?? 0);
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

        // One name per state, on the middle of its ground, shown once the map is close enough to read them.
        const stateLabels = world.states.map((s, index) => {
          let sx = 0, sy = 0, area = 0, minX = Infinity, maxX = -Infinity;
          // A state that straddles the edge of the map is measured from its first province.
          const first = world.provinces[s.provinces[0]! - 1]!;
          for (const id of s.provinces) {
            const p = world.provinces[id - 1]!;
            let px = p.x;
            if (px - first.x > W / 2) px -= W;
            else if (px - first.x < -W / 2) px += W;
            sx += px * p.area; sy += p.y * p.area; area += p.area;
            minX = Math.min(minX, px); maxX = Math.max(maxX, px);
          }
          const cx = sx / area, cy = sy / area;
          // On the province nearest the middle, so the name never sits in the sea.
          let near = first, best = Infinity;
          for (const id of s.provinces) {
            const p = world.provinces[id - 1]!;
            const d = (p.x - cx) ** 2 + (p.y - cy) ** 2;
            if (d < best) { best = d; near = p; }
          }
          return { index, name: s.name, x: near.x, y: near.y, span: Math.max(maxX - minX, Math.sqrt(area)), area };
        }).sort((a, b) => b.area - a.area || a.index - b.index);
        let mapSkies: string[] = [];
        // The night map (Settings): the renderer cools the colours, and towns glow on the label layer.
        let night = settings.get().nightMap;
        renderer.setNight(night);
        const unsubscribe = settings.subscribe(() => {
          if (settings.get().nightMap === night) return;
          night = settings.get().nightMap;
          renderer.setNight(night);
          if (nightIn(renderer.getMode())) dirty = true;
        });
        void titleFontReady.then(() => { counters = true; });
        // Pictures for the unit symbols and the counter plate from the interface skin, when one is on.
        const skin = effectiveSkin(settings.get());
        const symbols: Record<string, HTMLImageElement> = {};
        if (skin !== 'plain' && typeof Image !== 'undefined') {
          for (const kind of SYMBOLS) {
            const img = new Image();
            img.onload = () => { counters = true; };
            img.src = `${skinFolder(skin)}ui-sym-${kind}.png`;
            symbols[kind] = img;
          }
        }
        /** Town lights: per state a few points over its larger provinces, brighter and wider with more people. */
        const lightSpots = world.states.map((st) => {
          const provs = st.provinces.map((id) => world.provinces[id - 1]!).filter(Boolean).sort((a, b) => b.area - a.area || a.id - b.id);
          return provs.slice(0, 4).map((p, i) => ({ x: p.x, y: p.y, share: i === 0 ? 0.55 : 0.15 }));
        });
        let mapLights: number[] = [];
        const glow = (() => {
          const c = document.createElement('canvas');
          c.width = c.height = 64;
          const g = c.getContext('2d')!;
          const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
          grad.addColorStop(0, 'rgba(255, 236, 180, 0.95)');
          grad.addColorStop(0.18, 'rgba(255, 196, 110, 0.55)');
          grad.addColorStop(0.5, 'rgba(255, 160, 70, 0.14)');
          grad.addColorStop(1, 'rgba(255, 150, 60, 0)');
          g.fillStyle = grad;
          g.fillRect(0, 0, 64, 64);
          return c;
        })();
        const drawLights = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
          if (mapLights.length === 0 || view.zoom < 0.7) return;
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          const fade = Math.min(1, (view.zoom - 0.7) / 0.8);
          for (let i = 0; i < lightSpots.length; i++) {
            const people = mapLights[i] ?? 0;
            if (people < 150_000) continue;
            for (const spot of lightSpots[i]!) {
              const millions = (people * spot.share) / 1_000_000;
              if (millions < 0.08) continue;
              const r = Math.min(34, (5 + Math.sqrt(millions) * 9) * Math.min(1.8, view.zoom / 1.4));
              const sy = (spot.y - view.cy) * view.zoom + h / 2;
              if (sy < -r || sy > h + r) continue;
              let sx = (spot.x - view.cx) * view.zoom + w / 2;
              if (sx < -r) sx += W * view.zoom;
              if (sx > w + r) sx -= W * view.zoom;
              if (sx < -r || sx > w + r) continue;
              ctx.globalAlpha = fade * Math.min(1, 0.5 + millions * 0.3);
              ctx.drawImage(glow, sx - r, sy - r, r * 2, r * 2);
            }
          }
          ctx.restore();
        };
        /** A small mark for bad weather: a snow star or three strokes of mud. */
        const drawSky = (ctx: CanvasRenderingContext2D, sky: string, x: number, y: number, r: number) => {
          ctx.lineCap = 'round';
          for (const [colour, width] of [['rgba(12, 14, 17, 0.8)', 3.4], [sky === 'snow' ? '#eef6ff' : '#d9a95e', 1.6]] as [string, number][]) {
            ctx.strokeStyle = colour;
            ctx.lineWidth = width;
            ctx.beginPath();
            if (sky === 'snow') {
              for (let i = 0; i < 3; i++) {
                const a = (i / 3) * Math.PI;
                ctx.moveTo(x - Math.cos(a) * r, y - Math.sin(a) * r);
                ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
              }
            } else {
              for (let i = -1; i <= 1; i++) {
                ctx.moveTo(x - r, y + i * r * 0.7);
                ctx.quadraticCurveTo(x - r / 2, y + i * r * 0.7 - r * 0.5, x, y + i * r * 0.7);
                ctx.quadraticCurveTo(x + r / 2, y + i * r * 0.7 + r * 0.5, x + r, y + i * r * 0.7);
              }
            }
            ctx.stroke();
          }
          ctx.lineCap = 'butt';
        };
        /** Names of states, with the weather beside them, between the far view (countries) and the closest. */
        const drawStateNames = (ctx: CanvasRenderingContext2D, w: number, h: number, placed: { x: number; y: number; w: number; h: number }[]) => {
          if (view.zoom < STATE_NAMES_FROM) return;
          for (const label of stateLabels) {
            const sy = (label.y - view.cy) * view.zoom + h / 2;
            if (sy < -20 || sy > h + 20) continue;
            let dx = label.x - view.cx;
            dx -= Math.round(dx / W) * W;
            const sx = dx * view.zoom + w / 2;
            if (sx < -120 || sx > w + 120) continue;
            const size = Math.max(10, Math.min(15, (label.span * view.zoom * 1.5) / Math.max(5, label.name.length)));
            const sky = mapSkies[label.index] ?? '';
            // Under the counter of any formations standing on the same province.
            const box = { x: sx, y: sy + 24, w: label.name.length * size * 0.6 + (sky ? size * 2 : 0) + 10, h: size * 1.5 };
            // A name wider than its state would sit on its neighbours; larger states are placed first.
            if (box.w > label.span * view.zoom * 1.6 + 30) continue;
            // A name that would run off the edge of the screen slides back in.
            if (box.w < w) box.x = Math.min(Math.max(box.x, box.w / 2 + 4), w - box.w / 2 - 4);
            if (placed.some((o) => Math.abs(o.x - box.x) * 2 < o.w + box.w && Math.abs(o.y - box.y) * 2 < o.h + box.h)) continue;
            placed.push(box);
            ctx.font = `italic 500 ${size}px Georgia, 'Times New Roman', serif`;
            ctx.letterSpacing = '0.4px';
            const tx = sky ? box.x - size * 0.7 : box.x;
            ctx.strokeStyle = 'rgba(12, 14, 17, 0.7)';
            ctx.lineWidth = 3;
            ctx.strokeText(label.name, tx, box.y);
            ctx.fillStyle = 'rgba(244, 238, 222, 0.95)';
            ctx.fillText(label.name, tx, box.y);
            if (sky) drawSky(ctx, sky, tx + ctx.measureText(label.name).width / 2 + size * 0.9, box.y, size * 0.42);
          }
        };

        // Where the names go, largest country first; worked out again only when owners change (setHolding).
        let countryLabels: CountryLabel[] = [], labelled: readonly string[] | null = null;
        let names: Record<string, string> = {};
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
          const dark = night && nightIn(renderer.getMode());
          if (dark) drawLights(ctx, w, h);
          const placed: { x: number; y: number; w: number; h: number }[] = [];
          for (const label of countryLabels) {
            const shown = names[label.id];
            if (!shown) continue;
            const text = shown.toUpperCase();
            // As on a printed atlas: the name runs along the country's long axis, bends with it and fills
            // most of its length, in widely spaced capitals; names too small or too large to help are left out.
            const across = label.thick * view.zoom;
            const size = Math.min(150, across * 1.05, (label.length * view.zoom * 0.86) / Math.max(4, text.length * 0.86));
            if (size < 10 || label.span * view.zoom > w * 1.6) continue;
            const sy = (label.y - view.cy) * view.zoom + h / 2;
            if (sy < -size * 3 || sy > h + size * 3) continue;
            for (const shift of [-W, 0, W]) {
              const sx = (label.x + shift - view.cx) * view.zoom + w / 2;
              if (sx < -w || sx > 2 * w) continue;
              ctx.font = `600 ${size}px ${TITLE_FONT}`;
              ctx.letterSpacing = '0px';
              const gap = size * 0.22;
              const widths = [...text].map((c) => ctx.measureText(c).width);
              const total = widths.reduce((a, b) => a + b, 0) + gap * (text.length - 1);
              const cos = Math.cos(label.angle), sin = Math.sin(label.angle);
              const half = total / 2;
              const ext = { x: Math.abs(cos) * half + Math.abs(sin) * size * 0.7, y: Math.abs(sin) * half + Math.abs(cos) * size * 0.7 };
              // Larger countries are drawn first; a name that would overlap one already drawn is left out.
              const box = { x: sx, y: sy, w: ext.x * 2, h: ext.y * 2 };
              if (placed.some((o) => Math.abs(o.x - box.x) * 2 < o.w + box.w && Math.abs(o.y - box.y) * 2 < o.h + box.h)) continue;
              placed.push(box);
              // The bend, in screen pixels: y = k x^2 across the axis.
              const k = label.bend / view.zoom;
              const glyphs: { x: number; y: number; a: number; c: string }[] = [];
              let along = -half;
              [...text].forEach((c, i) => {
                const u = along + widths[i]! / 2;
                const v = k * u * u;
                glyphs.push({ x: sx + u * cos - v * sin, y: sy + u * sin + v * cos, a: label.angle + Math.atan(2 * k * u), c });
                along += widths[i]! + gap;
              });
              const fill = dark ? 'rgba(14, 22, 36, 0.62)' : 'rgba(20, 22, 26, 0.5)';
              const edge = dark ? 'rgba(206, 220, 236, 0.62)' : 'rgba(244, 238, 222, 0.7)';
              ctx.lineJoin = 'round';
              for (const pass of [0, 1]) {
                for (const g of glyphs) {
                  ctx.save();
                  ctx.translate(g.x, g.y);
                  ctx.rotate(g.a);
                  if (pass === 0) {
                    ctx.strokeStyle = edge;
                    ctx.lineWidth = Math.max(1.2, size * 0.055);
                    ctx.strokeText(g.c, 0, 0);
                  } else {
                    ctx.fillStyle = fill;
                    ctx.fillText(g.c, 0, 0);
                  }
                  ctx.restore();
                }
              }
            }
          }
          drawStateNames(ctx, w, h, placed);
          drawUnits(ctx, w, h);
          if (boxing && boxing.moved) {
            const x = Math.min(boxing.x0, boxing.x1), y = Math.min(boxing.y0, boxing.y1);
            ctx.fillStyle = 'rgba(242, 201, 76, 0.14)';
            ctx.fillRect(x, y, Math.abs(boxing.x1 - boxing.x0), Math.abs(boxing.y1 - boxing.y0));
            ctx.strokeStyle = '#f2c94c';
            ctx.lineWidth = 1.5;
            ctx.setLineDash([6, 4]);
            ctx.strokeRect(x + 0.5, y + 0.5, Math.abs(boxing.x1 - boxing.x0), Math.abs(boxing.y1 - boxing.y0));
            ctx.setLineDash([]);
          }
        };
        /** A box being dragged over the map to pick formations, in screen pixels; null when none. */
        let boxing: { x0: number; y0: number; x1: number; y1: number; moved: boolean; add: boolean } | null = null;
        /** The size of a formation counter at this zoom (as drawUnits draws it). */
        const counterSize = () => (view.zoom >= 1.7 ? { bw: 40, bh: 16 } : view.zoom >= 1.1 ? { bw: 11, bh: 7 } : { bw: 7, bh: 7 });
        /** What lies under a point of the screen: a counter first, then the ground or water. */
        const hoverAt = (sx: number, sy: number): MapHover | null => {
          const w = canvas.clientWidth, h = canvas.clientHeight;
          const { bw, bh } = counterSize();
          for (const unit of mapUnits) {
            const at = toScreen(unit.province, w, h);
            if (Math.abs(sx - at.x) <= bw / 2 + 2 && Math.abs(sy - at.y) <= bh / 2 + 3) return { kind: 'units', province: unit.province };
          }
          const slots = new Map<number, number>();
          for (const fleet of mapFleets) {
            const slot = slots.get(fleet.sea) ?? 0;
            slots.set(fleet.sea, slot + 1);
            const sea = world.seas[fleet.sea - 1];
            if (!sea) continue;
            let dx = sea.x - view.cx;
            dx -= Math.round(dx / W) * W;
            const fx = dx * view.zoom + w / 2, fy = (sea.y - view.cy) * view.zoom + h / 2 + slot * 16;
            if (Math.abs(sx - fx) <= 17 && Math.abs(sy - fy) <= 8) return { kind: 'fleet', sea: fleet.sea };
          }
          const id = provinceAt(sx, sy);
          return id > 0 ? { kind: 'state', province: id } : id < 0 ? { kind: 'sea', sea: -id } : null;
        };
        let tipTimer = 0, tipKey = '';
        const hideTip = () => { window.clearTimeout(tipTimer); tipKey = ''; setTip(null); };

        /** Screen position of a province centre in the copy of the world nearest the middle of the view. */
        const toScreen = (id: number, w: number, h: number) => {
          const p = world.provinces[id - 1]!;
          let dx = p.x - view.cx;
          if (dx > W / 2) dx -= W;
          else if (dx < -W / 2) dx += W;
          return { x: dx * view.zoom + w / 2, y: (p.y - view.cy) * view.zoom + h / 2 };
        };
        /** An offensive arrow: from the middle of the front provinces it starts from to its target. */
        const drawArrow = (ctx: CanvasRenderingContext2D, w: number, h: number, plan: MapPlan, size: number) => {
          if (plan.to <= 0 || plan.from.length === 0) return;
          let fx = 0, fy = 0;
          for (const id of plan.from) {
            const at = toScreen(id, w, h);
            fx += at.x;
            fy += at.y;
          }
          fx /= plan.from.length;
          fy /= plan.from.length;
          const to = toScreen(plan.to, w, h);
          const dx = to.x - fx, dy = to.y - fy, len = Math.hypot(dx, dy) || 1;
          const ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
          // A broad arrow with a slight bow, ending in a head at the target.
          let bend = Math.min(40, len * 0.12);
          // A pincer's arms swing out, each away from where the other starts, and close on the point.
          const other = plan.pincer && mapPlans.find((o) => o.pincer?.id === plan.pincer!.partner);
          if (other && other.from.length > 0) {
            const at = other.from.map((id) => toScreen(id, w, h));
            const side = nx * (at.reduce((s, p) => s + p.x, 0) / at.length - fx) + ny * (at.reduce((s, p) => s + p.y, 0) / at.length - fy);
            // Both starting in one place: the arms part by their army numbers.
            const away = Math.abs(side) > 8 ? -Math.sign(side) : plan.pincer!.id < plan.pincer!.partner ? 1 : -1;
            bend = away * Math.max(24, Math.min(110, len * 0.35));
          }
          const cx = fx + dx / 2 + nx * bend, cy = fy + dy / 2 + ny * bend;
          const head = Math.max(12, Math.min(26, size * 2.2));
          // The head points the way the curve arrives.
          const hl = Math.hypot(to.x - cx, to.y - cy) || 1;
          const hx = (to.x - cx) / hl, hy = (to.y - cy) / hl;
          const ex = to.x - hx * head, ey = to.y - hy * head;
          const fill = plan.voyage ? '#6fb3d9' : plan.executing ? '#e0483a' : plan.selected ? '#ff7a45' : 'rgba(244, 238, 222, 0.85)';
          ctx.beginPath();
          ctx.moveTo(fx, fy);
          ctx.quadraticCurveTo(cx, cy, ex, ey);
          ctx.strokeStyle = 'rgba(12, 14, 17, 0.75)';
          ctx.lineWidth = 11;
          ctx.stroke();
          ctx.strokeStyle = fill;
          ctx.lineWidth = 7;
          if (!plan.executing && !plan.voyage) ctx.setLineDash([14, 6]);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.beginPath();
          ctx.moveTo(to.x, to.y);
          ctx.lineTo(ex - hy * head * 0.6, ey + hx * head * 0.6);
          ctx.lineTo(ex + hy * head * 0.6, ey - hx * head * 0.6);
          ctx.closePath();
          ctx.fillStyle = fill;
          ctx.fill();
          ctx.strokeStyle = 'rgba(12, 14, 17, 0.85)';
          ctx.lineWidth = 1.5;
          ctx.stroke();
        };
        /** Operations: a toothed line along each front, a dashed line for each defensive line, and offensive arrows. */
        const drawPlans = (ctx: CanvasRenderingContext2D, w: number, h: number, arrows: boolean) => {
          const size = Math.max(5, Math.min(16, 7 * view.zoom));
          // Unselected plans first, so the selected army's is on top.
          for (const plan of [...mapPlans].sort((a, b) => Number(a.selected) - Number(b.selected))) {
            const colour = plan.selected ? '#ff7a45' : 'rgba(244, 238, 222, 0.85)';
            if (arrows) {
              drawArrow(ctx, w, h, plan, size);
              continue;
            }
            for (const [a, b] of plan.pairs) {
              const pa = toScreen(a, w, h), pb = toScreen(b, w, h);
              const dx = pb.x - pa.x, dy = pb.y - pa.y, len = Math.hypot(dx, dy) || 1;
              const mx = pa.x + dx * 0.45, my = pa.y + dy * 0.45;
              if (mx < -40 || mx > w + 40 || my < -40 || my > h + 40) continue;
              const half = Math.min(len * 0.4, size * 1.6), nx = -dy / len, ny = dx / len;
              ctx.beginPath();
              ctx.moveTo(mx + nx * half, my + ny * half);
              ctx.lineTo(mx - nx * half, my - ny * half);
              ctx.strokeStyle = 'rgba(12, 14, 17, 0.75)';
              ctx.lineWidth = 6;
              ctx.stroke();
              ctx.strokeStyle = colour;
              ctx.lineWidth = 3;
              ctx.stroke();
              // A tooth pointing at the enemy.
              ctx.beginPath();
              ctx.moveTo(mx + nx * size * 0.5, my + ny * size * 0.5);
              ctx.lineTo(mx + (dx / len) * size * 0.8, my + (dy / len) * size * 0.8);
              ctx.lineTo(mx - nx * size * 0.5, my - ny * size * 0.5);
              ctx.closePath();
              ctx.fillStyle = colour;
              ctx.fill();
            }
            if (plan.line.length > 0) {
              ctx.beginPath();
              plan.line.forEach((id, i) => {
                const at = toScreen(id, w, h);
                if (i === 0) ctx.moveTo(at.x, at.y);
                else ctx.lineTo(at.x, at.y);
              });
              ctx.strokeStyle = 'rgba(12, 14, 17, 0.7)';
              ctx.lineWidth = 6;
              ctx.stroke();
              ctx.strokeStyle = plan.selected ? '#6fb6ff' : 'rgba(170, 205, 240, 0.85)';
              ctx.lineWidth = 3;
              ctx.setLineDash([9, 5]);
              ctx.stroke();
              ctx.setLineDash([]);
              for (const id of plan.line) {
                const at = toScreen(id, w, h);
                ctx.beginPath();
                ctx.rect(at.x - 4, at.y - 4, 8, 8);
                ctx.fillStyle = plan.selected ? '#6fb6ff' : 'rgba(170, 205, 240, 0.85)';
                ctx.fill();
                ctx.strokeStyle = '#0c0e11';
                ctx.lineWidth = 1;
                ctx.stroke();
              }
            }
          }
          if (arrows) return;
          for (const id of mapMarks) {
            const at = toScreen(id, w, h);
            ctx.beginPath();
            ctx.moveTo(at.x, at.y - 9); ctx.lineTo(at.x + 7, at.y); ctx.lineTo(at.x, at.y + 9); ctx.lineTo(at.x - 7, at.y);
            ctx.closePath();
            ctx.fillStyle = '#ff7a45';
            ctx.fill();
            ctx.strokeStyle = '#0c0e11';
            ctx.lineWidth = 1.5;
            ctx.stroke();
          }
        };
        const drawUnits = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
          ctx.letterSpacing = '0px';
          // Bursts sit just above the counter of the province's defenders.
          const bhOffset = view.zoom >= 1.1 ? 17 : 6;
          drawPlans(ctx, w, h, false);
          if (mapRoute.length > 1) {
            ctx.beginPath();
            mapRoute.forEach((id, i) => {
              const at = toScreen(id, w, h);
              if (i === 0) ctx.moveTo(at.x, at.y);
              else ctx.lineTo(at.x, at.y);
            });
            ctx.strokeStyle = 'rgba(12, 14, 17, 0.7)';
            ctx.lineWidth = 5;
            ctx.stroke();
            ctx.strokeStyle = '#f2c94c';
            ctx.lineWidth = 2.5;
            ctx.setLineDash([7, 5]);
            ctx.stroke();
            ctx.setLineDash([]);
            const end = toScreen(mapRoute[mapRoute.length - 1]!, w, h);
            ctx.beginPath();
            ctx.arc(end.x, end.y, 5, 0, Math.PI * 2);
            ctx.fillStyle = '#f2c94c';
            ctx.fill();
          }
          // The sea: the selected fleet's route, battles, and a counter for each country's ships in a zone.
          const seaScreen = (id: number, slot = 0) => {
            const sea = world.seas[id - 1];
            if (!sea) return { x: -999, y: -999 };
            let dx = sea.x - view.cx;
            dx -= Math.round(dx / W) * W;
            return { x: dx * view.zoom + w / 2, y: (sea.y - view.cy) * view.zoom + h / 2 + slot * 16 };
          };
          // Convoy routes: a dotted line through the sea zones, with a ring on each.
          for (const route of mapConvoyRoutes) {
            ctx.beginPath();
            route.forEach((id, i) => {
              const at = seaScreen(id);
              if (i === 0) ctx.moveTo(at.x, at.y);
              else ctx.lineTo(at.x, at.y);
            });
            ctx.strokeStyle = '#e8f0f8';
            ctx.lineWidth = 2;
            ctx.setLineDash([2, 6]);
            ctx.stroke();
            ctx.setLineDash([]);
            for (const id of route) {
              const at = seaScreen(id);
              ctx.beginPath();
              ctx.arc(at.x, at.y, 6, 0, Math.PI * 2);
              ctx.strokeStyle = '#e8f0f8';
              ctx.lineWidth = 1.5;
              ctx.stroke();
            }
          }
          if (mapSeaRoute.length > 1) {
            ctx.beginPath();
            mapSeaRoute.forEach((id, i) => {
              const at = seaScreen(id);
              if (i === 0) ctx.moveTo(at.x, at.y);
              else ctx.lineTo(at.x, at.y);
            });
            ctx.strokeStyle = 'rgba(12, 14, 17, 0.7)';
            ctx.lineWidth = 5;
            ctx.stroke();
            ctx.strokeStyle = '#8fd0f0';
            ctx.lineWidth = 2.5;
            ctx.setLineDash([7, 5]);
            ctx.stroke();
            ctx.setLineDash([]);
          }
          for (const id of mapSeaBattles) {
            const at = seaScreen(id);
            if (at.x < -30 || at.x > w + 30 || at.y < -30 || at.y > h + 30) continue;
            const r = Math.max(9, Math.min(20, 9 * view.zoom));
            ctx.beginPath();
            for (let i = 0; i < 16; i++) {
              const angle = (i / 16) * Math.PI * 2, radius = i % 2 === 0 ? r : r * 0.55;
              ctx.lineTo(at.x - 26 + Math.cos(angle) * radius, at.y + Math.sin(angle) * radius);
            }
            ctx.closePath();
            ctx.fillStyle = 'rgba(214, 48, 38, 0.92)';
            ctx.fill();
            ctx.strokeStyle = '#1a0d0b';
            ctx.lineWidth = 1.2;
            ctx.stroke();
          }
          const slots = new Map<number, number>();
          for (const fleet of mapFleets) {
            const slot = slots.get(fleet.sea) ?? 0;
            slots.set(fleet.sea, slot + 1);
            const at = seaScreen(fleet.sea, slot);
            if (at.x < -30 || at.x > w + 30 || at.y < -30 || at.y > h + 30) continue;
            // A fleet counter is a hull shape: a box with a pointed bow.
            const fw = 30, fh = 13, x = Math.round(at.x - fw / 2), y = Math.round(at.y - fh / 2);
            ctx.beginPath();
            ctx.moveTo(x, y); ctx.lineTo(x + fw - 7, y); ctx.lineTo(x + fw, y + fh / 2); ctx.lineTo(x + fw - 7, y + fh); ctx.lineTo(x, y + fh);
            ctx.closePath();
            ctx.fillStyle = `rgb(${fleet.colour.join(',')})`;
            ctx.fill();
            ctx.lineWidth = fleet.selected ? 2.5 : 1.2;
            ctx.strokeStyle = fleet.selected ? '#f2c94c' : 'rgba(12, 14, 17, 0.95)';
            ctx.stroke();
            const light = fleet.colour[0] * 0.3 + fleet.colour[1] * 0.6 + fleet.colour[2] * 0.1 > 140;
            ctx.fillStyle = light ? '#12161b' : '#f4eede';
            ctx.font = '600 10px system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(fleet.hidden ? '?' : String(fleet.ships), x + (fw - 6) / 2, y + fh / 2 + 0.5);
            if (fleet.sailing) {
              ctx.fillStyle = '#8fd0f0';
              ctx.beginPath();
              ctx.moveTo(x + fw + 2, y + fh / 2 - 4); ctx.lineTo(x + fw + 7, y + fh / 2); ctx.lineTo(x + fw + 2, y + fh / 2 + 4);
              ctx.fill();
            }
          }
          // Naval bases: an anchor disc under the province's counter, with the number of ships in port.
          // Only from a middle zoom, so the far view stays a clean map of countries.
          if (view.zoom >= 1.6) {
            const r = 7;
            for (const base of mapBases) {
              const at = toScreen(base.province, w, h);
              if (at.x < -30 || at.x > w + 30 || at.y < -30 || at.y > h + 30) continue;
              const cy = at.y + (view.zoom >= 1.1 ? 19 : 9) * (base.air ? -1 : 1);
              ctx.beginPath();
              ctx.arc(at.x, cy, r, 0, Math.PI * 2);
              ctx.fillStyle = base.ships > 0 ? `rgb(${base.colour.join(',')})` : base.air ? '#4a4f45' : '#27425e';
              ctx.fill();
              ctx.lineWidth = 1.3;
              ctx.strokeStyle = '#e8f0f8';
              ctx.stroke();
              if (view.zoom < 1.1) continue;
              // The anchor: shank, stock and flukes.
              ctx.strokeStyle = '#f4f8fb';
              ctx.lineWidth = 1.3;
              ctx.beginPath();
              if (base.air) {
                // An aircraft seen from above: body, wings and tailplane.
                ctx.moveTo(at.x, cy - 5.5); ctx.lineTo(at.x, cy + 5);
                ctx.moveTo(at.x - 5.5, cy - 1); ctx.lineTo(at.x + 5.5, cy - 1);
                ctx.moveTo(at.x - 2.5, cy + 4); ctx.lineTo(at.x + 2.5, cy + 4);
              } else {
                ctx.moveTo(at.x, cy - 5); ctx.lineTo(at.x, cy + 5);
                ctx.moveTo(at.x - 3, cy - 2.5); ctx.lineTo(at.x + 3, cy - 2.5);
                ctx.moveTo(at.x - 4.5, cy + 1.5); ctx.quadraticCurveTo(at.x, cy + 7.5, at.x + 4.5, cy + 1.5);
              }
              ctx.stroke();
              if (base.ships > 0) {
                ctx.font = '600 10px system-ui, sans-serif';
                ctx.textAlign = 'left';
                ctx.lineWidth = 3;
                ctx.strokeStyle = 'rgba(12, 14, 17, 0.85)';
                const label = base.hidden ? '?' : String(base.ships);
                ctx.strokeText(label, at.x + r + 3, cy + 0.5);
                ctx.fillStyle = '#f4eede';
                ctx.fillText(label, at.x + r + 3, cy + 0.5);
                ctx.textAlign = 'center';
              }
            }
          }
          // Far out, formations are dots. Closer in, they are counters: a plate in the country's colour,
          // stacked one behind another for more formations (up to three plates), with a green organisation
          // gauge down its left edge, a dark well with the white military symbol, the number of formations,
          // and a pale strength line underneath. Full counters only once zoomed in enough not to bury the map.
          const big = view.zoom >= 1.7;
          const bw = big ? 40 : view.zoom >= 1.1 ? 11 : 7, bh = big ? 16 : 7;
          for (const unit of mapUnits) {
            const at = toScreen(unit.province, w, h);
            if (at.x < -40 || at.x > w + 40 || at.y < -40 || at.y > h + 40) continue;
            const x = Math.round(at.x - bw / 2), y = Math.round(at.y - bh / 2);
            const [r, g, b] = unit.colour;
            if (!big) {
              ctx.fillStyle = `rgb(${r},${g},${b})`;
              ctx.fillRect(x, y, bw, bh);
              ctx.lineWidth = unit.selected ? 2.5 : 1.2;
              ctx.strokeStyle = unit.selected ? '#f4f4f0' : 'rgba(8, 10, 14, 0.95)';
              ctx.strokeRect(x + 0.5, y + 0.5, bw - 1, bh - 1);
              continue;
            }
            // The plate: the country's colour over pale steel, lit from the top.
            const plate = (px: number, py: number, dim: number) => {
              const mix = (c: number, k: number) => Math.round((c * 0.7 + 200 * 0.3) * k * dim);
              const grad = ctx.createLinearGradient(0, py, 0, py + bh);
              grad.addColorStop(0, `rgb(${mix(r, 1.18)},${mix(g, 1.18)},${mix(b, 1.18)})`);
              grad.addColorStop(1, `rgb(${mix(r, 0.86)},${mix(g, 0.86)},${mix(b, 0.86)})`);
              ctx.fillStyle = 'rgba(6, 8, 12, 0.95)';
              ctx.fillRect(px - 1, py - 1, bw + 2, bh + 2);
              ctx.fillStyle = grad;
              ctx.fillRect(px, py, bw, bh);
            };
            const behind = unit.hidden ? 0 : Math.min(2, unit.count - 1);
            for (let k = behind; k >= 1; k--) plate(x + k * 2, y - k * 4, 0.72);
            if (unit.selected) {
              ctx.fillStyle = '#f4f4f0';
              ctx.fillRect(x - 2.5, y - 2.5, bw + 5, bh + 5);
            }
            plate(x, y, 1);
            // The well for the symbol.
            const sx = x + 6, sy = y + 2, sw = 19, sh = bh - 4;
            ctx.fillStyle = 'rgba(8, 12, 18, 0.72)';
            ctx.fillRect(sx, sy, sw, sh);
            if (unit.hidden) {
              // Too little intelligence to count or name them: a question mark, no symbol or gauges.
              ctx.fillStyle = '#f4f4f0';
              ctx.font = '700 11px system-ui, sans-serif';
              ctx.textAlign = 'center';
              ctx.fillText('?', sx + sw / 2, y + bh / 2 + 0.5);
              continue;
            }
            const kind = unit.formation.replace(/_/g, '-');
            const picture = symbols[SYMBOLS.includes(kind) ? kind : 'infantry'];
            if (picture && picture.complete && picture.naturalWidth > 0) {
              ctx.drawImage(picture, sx + 1, sy, sw - 2, sh);
            } else {
              ctx.strokeStyle = '#f4f4f0';
              ctx.lineWidth = 1.2;
              ctx.strokeRect(sx + 2.5, sy + 1.5, sw - 5, sh - 3);
              ctx.beginPath();
              if (kind === 'armour') ctx.ellipse(sx + sw / 2, sy + sh / 2, sw / 2 - 5, sh / 2 - 3.2, 0, 0, Math.PI * 2);
              else if (kind === 'cavalry') { ctx.moveTo(sx + 2.5, sy + sh - 1.5); ctx.lineTo(sx + sw - 2.5, sy + 1.5); }
              else {
                ctx.moveTo(sx + 2.5, sy + 1.5); ctx.lineTo(sx + sw - 2.5, sy + sh - 1.5);
                ctx.moveTo(sx + sw - 2.5, sy + 1.5); ctx.lineTo(sx + 2.5, sy + sh - 1.5);
              }
              ctx.stroke();
            }
            // Organisation: a gauge down the left edge, green on dark.
            ctx.fillStyle = 'rgba(6, 8, 12, 0.9)';
            ctx.fillRect(x + 1, y + 1, 3, bh - 2);
            const org = Math.max(0, Math.min(1, unit.organisation ?? 1));
            ctx.fillStyle = org > 0.4 ? '#7fd36b' : org > 0.2 ? '#e0b24a' : '#e0624a';
            const gh = Math.round((bh - 2) * org);
            ctx.fillRect(x + 1, y + bh - 1 - gh, 3, gh);
            // The number of formations, white with a dark edge so it reads on any colour.
            ctx.font = `700 12px ${TITLE_FONT}`;
            ctx.textAlign = 'center';
            ctx.lineWidth = 2.5;
            ctx.strokeStyle = 'rgba(6, 8, 12, 0.85)';
            const nx = sx + sw + (x + bw - sx - sw) / 2, ny = y + bh / 2 + 0.5;
            ctx.strokeText(String(unit.count), nx, ny);
            ctx.fillStyle = '#f7f5ee';
            ctx.fillText(String(unit.count), nx, ny);
            // Strength, a pale line under the plate.
            if (unit.strength !== undefined) {
              ctx.fillStyle = 'rgba(6, 8, 12, 0.9)';
              ctx.fillRect(x, y + bh + 1, bw, 3);
              ctx.fillStyle = '#d8d2c0';
              ctx.fillRect(x + 1, y + bh + 1.5, Math.max(0, Math.round((bw - 2) * Math.min(1, unit.strength))), 2);
            }
            if (unit.marching) {
              ctx.fillStyle = '#f2c94c';
              ctx.strokeStyle = 'rgba(12, 14, 17, 0.9)';
              ctx.lineWidth = 1;
              ctx.beginPath();
              ctx.moveTo(x + bw + 3, y + bh / 2 - 5); ctx.lineTo(x + bw + 9, y + bh / 2); ctx.lineTo(x + bw + 3, y + bh / 2 + 5);
              ctx.closePath();
              ctx.fill();
              ctx.stroke();
            }
          }
          // A battle is a red burst on the province being fought over, drawn over the counters so it is never buried.
          for (let k = 0; k < mapBattles.length; k++) {
            const id = mapBattles[k]!;
            const at = toScreen(id, w, h);
            if (at.x < -30 || at.x > w + 30 || at.y < -30 || at.y > h + 30) continue;
            const r = Math.max(9, Math.min(20, 9 * view.zoom));
            const odds = mapOdds[k] ?? -1;
            if (odds >= 0) {
              // The player's own battle: a round plate, green while it goes well and red while it does not, with the odds on it.
              const cy = at.y - bhOffset;
              ctx.beginPath();
              ctx.arc(at.x, cy, r + 2, 0, Math.PI * 2);
              ctx.fillStyle = odds >= 50 ? 'rgba(52, 140, 72, 0.95)' : 'rgba(198, 48, 38, 0.95)';
              ctx.fill();
              ctx.strokeStyle = '#f4eede';
              ctx.lineWidth = 1.6;
              ctx.stroke();
              ctx.fillStyle = '#fff';
              ctx.font = `700 ${Math.round(r * 1.05)}px sans-serif`;
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText(String(odds), at.x, cy + 0.5);
              continue;
            }
            ctx.beginPath();
            for (let i = 0; i < 16; i++) {
              const angle = (i / 16) * Math.PI * 2, radius = i % 2 === 0 ? r : r * 0.55;
              ctx.lineTo(at.x + Math.cos(angle) * radius, at.y - bhOffset + Math.sin(angle) * radius);
            }
            ctx.closePath();
            ctx.fillStyle = 'rgba(214, 48, 38, 0.92)';
            ctx.fill();
            ctx.strokeStyle = '#1a0d0b';
            ctx.lineWidth = 1.2;
            ctx.stroke();
          }
          // Offensive arrows over the counters, so they read clearly.
          drawPlans(ctx, w, h, true);
        };

        // Edge scrolling: the pointer rests within a few pixels of the map's edge and nothing is held down.
        let edge: { x: number; y: number } | null = null;
        const EDGE = 6;
        // Dragging or zooming redraws the whole ground every frame. When frames come slower than the screen
        // wants them (a weak graphics card, a large or sharp screen), the ground is drawn with fewer pixels
        // while the view moves, and sharp again a moment after it stops. The detail found is kept for the
        // next drag.
        let movingDetail = 1, detail = 1, lastMoveAt = -1e9, lastGroundAt = 0, slow = 16;
        const drawn = { cx: NaN, cy: NaN, zoom: NaN };
        const loop = () => {
          if (edge && settings.get().edgeScroll && pointers.size === 0 && !right && document.hasFocus()) {
            const w = canvas.clientWidth, h = canvas.clientHeight;
            const dx = edge.x < EDGE ? -1 : edge.x > w - EDGE ? 1 : 0;
            const dy = edge.y < EDGE ? -1 : edge.y > h - EDGE ? 1 : 0;
            if (dx || dy) { const step = 12 / view.zoom; view.cx += dx * step; view.cy += dy * step; dirty = true; }
          }
          const now = performance.now();
          if (!dirty && detail < 1 && now - lastMoveAt > Math.max(SHARP_AFTER_MS, 3 * slow)) {
            // The view has stopped: draw it sharp again.
            detail = 1;
            dirty = true;
          }
          if (dirty) {
            dirty = false;
            counters = false;
            clamp();
            if (view.cx !== drawn.cx || view.cy !== drawn.cy || view.zoom !== drawn.zoom) {
              if (now - lastMoveAt < 1000) {
                // A frame in the middle of a movement: how long since the last one? A very slow frame lowers
                // the detail at once; a few slow ones lower it step by step.
                const gap = now - lastGroundAt;
                slow = slow * 0.75 + gap * 0.25;
                if (gap > 3 * SLOW_FRAME_MS) movingDetail = MIN_DETAIL;
                else if (slow > SLOW_FRAME_MS && movingDetail > MIN_DETAIL) { movingDetail = Math.max(MIN_DETAIL, movingDetail * 0.8); slow = 16; }
                else if (slow < FAST_FRAME_MS && movingDetail < 1) movingDetail = Math.min(1, movingDetail * 1.05);
              } else slow = 16;
              lastMoveAt = now;
              detail = movingDetail;
              drawn.cx = view.cx; drawn.cy = view.cy; drawn.zoom = view.zoom;
            }
            lastGroundAt = now;
            timed('map ground', () => renderer.draw(view, selectedId, hoverId, detail));
            timed('map counters', drawLabels);
          } else if (counters) {
            counters = false;
            timed('map counters', drawLabels);
          }
          frame = requestAnimationFrame(loop);
        };

        // Mouse and touch: drag to move, click to select, wheel or pinch to zoom.
        const pointers = new Map<number, { x: number; y: number }>();
        let moved = 0, pinch = 0;
        // The right button: a click gives an order, a drag moves the map.
        let right: { x: number; y: number; moved: number } | null = null;
        const local = (e: PointerEvent | WheelEvent) => {
          const r = canvas.getBoundingClientRect();
          return { x: e.clientX - r.left, y: e.clientY - r.top };
        };
        const onDown = (e: PointerEvent) => {
          hideTip();
          // The right button gives orders on a click and moves the map on a drag; it never selects.
          if (e.button === 2) {
            canvas.setPointerCapture(e.pointerId);
            right = { ...local(e), moved: 0 };
            return;
          }
          canvas.setPointerCapture(e.pointerId);
          pointers.set(e.pointerId, local(e));
          moved = 0;
          pinch = 0;
          // A box to pick formations, as in the genre: a plain left drag when Settings says dragging selects (the
          // default; the right or middle button then moves the map, as do the arrow keys and the screen edge), with
          // Shift or Ctrl adding to what is picked. With that setting off, Shift and drag draws the box.
          const at = local(e);
          const boxes = settings.get().dragSelects || e.shiftKey || e.ctrlKey || e.metaKey;
          const adds = e.ctrlKey || e.metaKey || (settings.get().dragSelects && e.shiftKey);
          boxing = e.pointerType === 'mouse' && e.button === 0 && boxes && boxRef.current
            ? { x0: at.x, y0: at.y, x1: at.x, y1: at.y, moved: false, add: adds }
            : null;
        };
        const onMove = (e: PointerEvent) => {
          const now = local(e);
          edge = e.pointerType === 'mouse' ? now : null;
          if (right && (e.buttons & 2)) {
            view.cx -= (now.x - right.x) / view.zoom;
            view.cy -= (now.y - right.y) / view.zoom;
            right.moved += Math.abs(now.x - right.x) + Math.abs(now.y - right.y);
            right.x = now.x;
            right.y = now.y;
            dirty = true;
            return;
          }
          const before = pointers.get(e.pointerId);
          if (!before) {
            const id = provinceAt(now.x, now.y);
            if (id !== hoverId) { hoverId = id; dirty = true; }
            // A card for what the pointer rests on, once it has stayed there a moment.
            const target = tipRef.current ? hoverAt(now.x, now.y) : null;
            const key = !target ? '' : target.kind === 'units' || target.kind === 'state' ? `${target.kind}${target.kind === 'state' ? world.provinces[target.province - 1]!.state : target.province}` : `${target.kind}${target.sea}`;
            if (key !== tipKey) {
              hideTip();
              tipKey = key;
              const x = e.clientX, y = e.clientY;
              if (target) tipTimer = window.setTimeout(() => { const text = tipRef.current?.(target) ?? ''; if (text) setTip({ text, x, y }); }, 350);
            }
            return;
          }
          pointers.set(e.pointerId, now);
          if (boxing) {
            boxing.x1 = now.x;
            boxing.y1 = now.y;
            moved += Math.abs(now.x - before.x) + Math.abs(now.y - before.y);
            boxing.moved = moved >= 5;
            counters = true;
            return;
          }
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
          if (e.type === 'pointercancel') right = null;
          if (right && e.button === 2) {
            const was = right;
            right = null;
            if (e.type === 'pointerup' && was.moved < 6) {
              const at = local(e);
              const id = provinceAt(at.x, at.y);
              if (id !== 0) orderRef.current(id);
            }
            return;
          }
          const had = pointers.delete(e.pointerId);
          const box = boxing;
          boxing = null;
          if (had && box && box.moved) {
            counters = true;
            if (e.type !== 'pointerup') return;
            // Every counter whose middle lies in the box.
            const w = canvas.clientWidth, h = canvas.clientHeight;
            const x0 = Math.min(box.x0, box.x1), x1 = Math.max(box.x0, box.x1), y0 = Math.min(box.y0, box.y1), y1 = Math.max(box.y0, box.y1);
            const inside = mapUnits.filter((u) => { const at = toScreen(u.province, w, h); return at.x >= x0 && at.x <= x1 && at.y >= y0 && at.y <= y1; }).map((u) => u.province);
            boxRef.current?.(inside, box.add);
            return;
          }
          if (had && pointers.size === 0 && moved < 5 && e.type === 'pointerup') {
            const at = local(e);
            selectRef.current(provinceAt(at.x, at.y), e.shiftKey || e.ctrlKey || e.metaKey);
          }
        };
        // The order is given when the right button comes up without a drag (onUp); the browser's menu never shows.
        const onContext = (e: MouseEvent) => { e.preventDefault(); };
        const onDouble = (e: MouseEvent) => {
          const r = canvas.getBoundingClientRect();
          const id = provinceAt(e.clientX - r.left, e.clientY - r.top);
          if (id !== 0) doubleRef.current?.(id, (p) => { const at = toScreen(p, canvas.clientWidth, canvas.clientHeight); return at.x >= 0 && at.x <= canvas.clientWidth && at.y >= 0 && at.y <= canvas.clientHeight; });
        };
        const onLeave = () => { edge = null; hideTip(); if (hoverId !== 0) { hoverId = 0; dirty = true; } };
        const onWheel = (e: WheelEvent) => {
          hideTip();
          e.preventDefault();
          const at = local(e);
          zoomAt(at.x, at.y, Math.exp(-e.deltaY * 0.0015));
        };
        const onKey = (e: KeyboardEvent) => {
          if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement || e.ctrlKey || e.metaKey || e.altKey) return;
          const step = 80 / view.zoom;
          hideTip();
          // The arrow keys move the map; the letter keys belong to the screens (W is Research, A the Agenda).
          if (e.code === 'ArrowLeft') view.cx -= step;
          else if (e.code === 'ArrowRight') view.cx += step;
          else if (e.code === 'ArrowUp') view.cy -= step;
          else if (e.code === 'ArrowDown') view.cy += step;
          // + and - belong to the game speed; Page Up and Page Down zoom.
          else if (e.code === 'PageUp') view.zoom *= 1.25;
          else if (e.code === 'PageDown') view.zoom /= 1.25;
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
        canvas.addEventListener('contextmenu', onContext);
        canvas.addEventListener('dblclick', onDouble);
        canvas.addEventListener('wheel', onWheel, { passive: false });
        window.addEventListener('keydown', onKey);
        const observer = new ResizeObserver(onResize);
        observer.observe(canvas);

        api.current = {
          setMode: (m) => { renderer.setMode(m); dirty = true; },
          setSelected: (id) => { selectedId = id; dirty = true; },
          centreOn: (id) => {
            const p = world.provinces[id - 1];
            if (!p) return;
            view.cx = p.x;
            view.cy = p.y;
            clamp();
            dirty = true;
          },
          zoomBy: (f) => zoomAt(canvas.clientWidth / 2, canvas.clientHeight / 2, f),
          setIndustry: (v) => { renderer.setIndustry(v); if (renderer.getMode() === 'industry') dirty = true; },
          setNames: (v) => { names = v; counters = true; },
          setPeople: (v) => { renderer.setPeople(v); if (renderer.getMode() === 'people') dirty = true; },
          setSupply: (v) => { renderer.setSupply(v); dirty = true; },
          setUnits: (u, r, b, o) => { mapUnits = u; mapRoute = r; mapBattles = b; mapOdds = o ?? []; counters = true; },
          setBases: (b) => { mapBases = b; counters = true; },
          setPlans: (p, m) => { mapPlans = p; mapMarks = m; counters = true; },
          setSkies: (v) => { mapSkies = v; counters = true; },
          setLights: (v) => { mapLights = v; counters = true; },
          setNavy: (f, r, b, c) => { mapFleets = f; mapSeaRoute = r; mapSeaBattles = b; mapConvoyRoutes = c; counters = true; },
          setHolding: (h) => {
            renderer.setHolding(h);
            if (h.owners !== labelled) countryLabels = buildLabels(world, (labelled = h.owners));
            dirty = true;
          },
        };
        api.current.setMode(mode);
        api.current.setSelected(selected);
        frame = requestAnimationFrame(loop);
        setStatus('ready');
        if (zoom) zoom.current = (f) => api.current?.zoomBy(f);
        if (!again) onLoaded(data);

        cleanup = () => {
          cancelAnimationFrame(frame);
          unsubscribe();
          window.clearTimeout(tipTimer);
          observer.disconnect();
          window.removeEventListener('keydown', onKey);
          canvas.removeEventListener('pointerdown', onDown);
          canvas.removeEventListener('pointermove', onMove);
          canvas.removeEventListener('pointerup', onUp);
          canvas.removeEventListener('pointercancel', onUp);
          canvas.removeEventListener('pointerleave', onLeave);
          canvas.removeEventListener('contextmenu', onContext);
          canvas.removeEventListener('dblclick', onDouble);
          canvas.removeEventListener('wheel', onWheel);
          api.current = null;
        };
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setStatus(error instanceof Error ? error.message : String(error));
        onFailed(error);
      });
    return () => {
      cancelled = true;
      surface.removeEventListener('webglcontextlost', onLost);
      surface.removeEventListener('webglcontextrestored', onRestored);
      cleanup();
    };
    // The map is set up once (and again only when the graphics card lost it); later changes go through the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [round]);

  useEffect(() => api.current?.setMode(mode), [mode]);
  useEffect(() => api.current?.setSelected(selected), [selected]);
  useEffect(() => { if (focus && focus.province > 0) api.current?.centreOn(focus.province); }, [focus?.n]);
  const industryKey = industry.join(',');
  useEffect(() => api.current?.setIndustry(industry), [industryKey, status]);
  const namesKey = Object.entries(countryNames).map((e) => e.join(':')).join(',');
  useEffect(() => { if (namesKey) api.current?.setNames(countryNames); }, [namesKey, status]);
  const peopleKey = people.map((c) => c.join('.')).join(',');
  useEffect(() => api.current?.setPeople(people), [peopleKey, status]);
  const supplyKey = supply.map((c) => c.join('.')).join(',');
  useEffect(() => api.current?.setSupply(supply), [supplyKey, status]);
  const unitsKey = units.map((u) => `${u.province}:${u.count}:${u.formation}:${u.selected ? 1 : 0}${u.marching ? 1 : 0}${u.hidden ? 1 : 0}${u.colour.join('.')}`).join(',') + '|' + route.join(',') + '|' + battles.join(',') + '|' + (battleOdds ?? []).join(',');
  useEffect(() => api.current?.setUnits(units, route, battles, battleOdds), [unitsKey, status]);
  const basesKey = bases.map((b) => `${b.province}:${b.ships}:${b.colour.join('.')}:${b.air ? 1 : 0}${b.hidden ? 1 : 0}`).join(',');
  useEffect(() => api.current?.setBases(bases), [basesKey, status]);
  const navyKey = fleets.map((f) => `${f.sea}:${f.ships}:${f.colour.join('.')}:${f.selected ? 1 : 0}${f.sailing ? 1 : 0}${f.hidden ? 1 : 0}`).join(',') + '|' + seaRoute.join(',') + '|' + seaBattles.join(',') + '|' + convoyRoutes.map((r) => r.join('>')).join(',');
  useEffect(() => api.current?.setNavy(fleets, seaRoute, seaBattles, convoyRoutes), [navyKey, status]);
  const plansKey = plans.map((p) => `${p.pairs.map((x) => x.join('>')).join(',')}|${p.line.join(',')}|${p.from.join(',')}>${p.to}|${p.selected ? 1 : 0}${p.executing ? 1 : 0}${p.voyage ? 1 : 0}`).join(';') + '#' + marks.join(',');
  useEffect(() => api.current?.setPlans(plans, marks), [plansKey, status]);
  const skiesKey = (skies ?? []).join(',');
  useEffect(() => api.current?.setSkies(skies ?? []), [skiesKey, status]);
  const lightsKey = (lights ?? []).map((n) => Math.round(n / 50_000)).join(',');
  useEffect(() => api.current?.setLights(lights ?? []), [lightsKey, status]);
  useEffect(() => { if (holding) api.current?.setHolding(holding); }, [holding, status]);

  return (
    <div className="map">
      <span className="map-corner tl" aria-hidden="true" />
      <span className="map-corner tr" aria-hidden="true" />
      <span className="map-corner bl" aria-hidden="true" />
      <span className="map-corner br" aria-hidden="true" />
      <canvas ref={glCanvas} className="map-canvas" data-testid="map" />
      <canvas ref={labelCanvas} className="map-labels" />
      <div className="map-tip-holder"><HoverCardBox tip={tip} testid="map-tip" /></div>
      {status === 'loading' && <div className="map-status">{t('map.loading')}</div>}
      {status !== 'loading' && status !== 'ready' && (
        <div className="map-status error" role="alert">{t('map.failed', { reason: status })}</div>
      )}
    </div>
  );
}
