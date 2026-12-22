import type { LoadedWorld } from './loadWorld';
import { PATCHES, countryColour, patchNumbers, type Holding } from './holding';

import { TERRAINS, type Terrain } from '../../sim';
import { settings } from '../settings';

export type MapMode = 'political' | 'ideology' | 'diplomacy' | 'terrain' | 'industry' | 'people' | 'supply' | 'states' | 'provinces' | 'resources' | 'infrastructure' | 'air' | 'naval' | 'occupation' | 'factions' | 'intel' | 'weather' | 'build';
/** Map modes coloured state by state from a list supplied by the interface. */
const LISTED: ReadonlyArray<MapMode> = ['supply', 'ideology', 'diplomacy', 'resources', 'infrastructure', 'air', 'naval', 'occupation', 'factions', 'intel', 'weather', 'build'];

/** The night look is for the plain map of countries only: a map mode with a legend keeps its colours as the legend shows them. */
export const nightIn = (mode: MapMode): boolean => mode === 'political';

/** Map colours for each kind of ground. */
export const TERRAIN_COLOURS: Record<Terrain, [number, number, number]> = {
  plains: [142, 163, 104],
  hills: [163, 150, 104],
  mountain: [122, 108, 96],
  desert: [214, 190, 132],
  tundra: [150, 160, 150],
  marsh: [92, 128, 116],
  ice: [226, 232, 236],
  urban: [176, 120, 110],
  forest: [88, 128, 84],
  jungle: [60, 118, 76],
};

/**
 * The natural look of each kind of ground under the map mode's colour, and how rugged it is
 * (0 to 255): the shader raises shaded hills and ridges in proportion. Our own palette.
 */
const GROUND: Record<Terrain, { colour: [number, number, number]; rugged: number }> = {
  plains: { colour: [150, 160, 112], rugged: 14 },
  hills: { colour: [146, 142, 104], rugged: 120 },
  mountain: { colour: [128, 116, 100], rugged: 255 },
  desert: { colour: [212, 190, 142], rugged: 40 },
  tundra: { colour: [146, 152, 140], rugged: 46 },
  marsh: { colour: [104, 128, 106], rugged: 6 },
  ice: { colour: [232, 236, 240], rugged: 70 },
  urban: { colour: [168, 150, 136], rugged: 10 },
  forest: { colour: [104, 136, 92], rugged: 30 },
  jungle: { colour: [78, 124, 84], rugged: 40 },
};

/** How much the map mode's colour covers the ground: countries let the land show through. */
const BLEND: Record<MapMode, number> = { political: 0.7, states: 0.72, provinces: 0.72, terrain: 0.45, industry: 0.86, people: 0.86, supply: 0.86, ideology: 0.86, diplomacy: 0.86, resources: 0.86, infrastructure: 0.86, air: 0.86, naval: 0.86, occupation: 0.86, factions: 0.86, intel: 0.86, weather: 0.6, build: 0.86 };

export interface MapView {
  /** Map grid position at the centre of the screen. */
  cx: number;
  cy: number;
  /** Screen pixels (CSS) per map grid cell. */
  zoom: number;
}

const PALETTE_WIDTH = 4096;
const PALETTE_ROWS = 5;

const VERTEX = `#version 300 es
in vec2 a_pos;
void main() { gl_Position = vec4(a_pos, 0.0, 1.0); }`;

// The whole map is one rectangle. For every screen pixel the shader looks up which
// province is there, paints its ground (colour and shaded relief from the province's
// terrain), lays the map mode's colour over it, and draws borders, rivers and coasts.
const FRAGMENT = `#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;
uniform usampler2D u_ids;
uniform sampler2D u_rivers;
uniform sampler2D u_palette;
uniform sampler2D u_seas;
uniform sampler2D u_relief;  // real elevation, 0 sea level to 1 high mountains (square-root scale)
uniform float u_hasRelief;
uniform int u_selSea;
uniform int u_hoverSea;
uniform vec2 u_res;
uniform vec2 u_centre;
uniform float u_scale;   // device pixels per map cell
uniform float u_dpr;
uniform ivec2 u_size;
uniform int u_selected;
uniform int u_hover;
uniform float u_blend;   // how strongly the map mode's colour covers the ground (1 = not at all visible)
precision highp sampler2DArray;
uniform sampler2DArray u_tex;  // painted ground, one layer per kind of terrain, then the sea
uniform float u_hasTex;
uniform float u_seaLayer;
uniform float u_night;   // 1 for the night look: cooler, darker colours (city lights are drawn on the label layer)
out vec4 outColour;

// ---- Noise. Only for looks: nothing here feeds the simulation. ----
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x), mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x), u.y);
}
// Layered noise that leaves out layers too fine to show at this zoom, so the map does not shimmer.
float fbm(vec2 p, float zoom, bool ridged) {
  float sum = 0.0, amp = 0.5, freq = 1.0, norm = 0.0;
  for (int i = 0; i < 5; i++) {
    float period = zoom / freq;           // screen pixels per noise cell
    float fade = smoothstep(1.5, 4.0, period);
    // Each layer is finer than the last, so once one is too fine to show, so are the rest.
    if (fade <= 0.0) break;
    float n = vnoise(p * freq + float(i) * 19.7);
    if (ridged) n = 1.0 - abs(2.0 * n - 1.0);
    sum += n * amp * fade;
    norm += amp * fade;
    freq *= 2.03;
    amp *= 0.5;
  }
  return norm > 0.0 ? sum / norm : 0.5;
}

int idAt(vec2 p) {
  ivec2 q = ivec2(floor(p));
  if (q.y < 0 || q.y >= u_size.y) return 0;
  q.x = ((q.x % u_size.x) + u_size.x) % u_size.x;
  return int(texelFetch(u_ids, q, 0).r);
}
int seaAt(vec2 p) {
  ivec2 q = ivec2(floor(p));
  if (q.y < 0 || q.y >= u_size.y) return 0;
  q.x = ((q.x % u_size.x) + u_size.x) % u_size.x;
  return int(texelFetch(u_seas, q, 0).r * 255.0 + 0.5);
}
ivec2 metaOf(int id) {
  vec4 m = texelFetch(u_palette, ivec2(id, 1), 0) * 255.0 + 0.5;
  return ivec2(int(m.r) + int(m.g) * 256, int(m.b) + int(m.a) * 256);
}
// Row 2 of the palette: the province's ground colour, and in alpha how rugged it is.
vec4 groundOf(int id) { return texelFetch(u_palette, ivec2(id, 2), 0); }
// Row 3: which layer of the painted ground the province uses.
float layerOf(int id) { return floor(texelFetch(u_palette, ivec2(id, 3), 0).r * 255.0 + 0.5); }
// Row 4: on occupied ground the owner's colour, with alpha 1; elsewhere alpha 0.
vec4 ownedOf(int id) { return texelFetch(u_palette, ivec2(id, 4), 0); }
// The painted ground repeats every TEX_CELLS map cells.
const float TEX_CELLS = 128.0;
vec3 paintedGround(vec2 raw, float layer) { return texture(u_tex, vec3(raw / TEX_CELLS, layer)).rgb; }
float riverAt(vec2 p) {
  ivec2 q = ivec2(floor(p));
  if (q.y < 0 || q.y >= u_size.y) return 0.0;
  q.x = ((q.x % u_size.x) + u_size.x) % u_size.x;
  return texelFetch(u_rivers, q, 0).r;
}

// Height of the ground. With the relief image: the real shape of the land, with a little
// invented detail on top so it does not look smooth close up. Without it: rolling everywhere,
// sharp ridges where the land is rugged.
float realHeight(vec2 p) {
  vec2 uv = vec2(fract(p.x / float(u_size.x)), clamp(p.y / float(u_size.y), 0.0, 1.0));
  return texture(u_relief, uv).r;
}
float heightAt(vec2 p, float rugged, float zoom) {
  float base = fbm(p * 0.045, zoom * 22.0, false);
  float ridges = fbm(p * 0.11 + 7.0, zoom * 9.0, true);
  float invented = base * 0.55 + rugged * ridges;
  if (u_hasRelief < 0.5) return invented;
  return realHeight(p) * 3.2 + invented * 0.35;
}

void main() {
  vec2 screen = vec2(gl_FragCoord.x, u_res.y - gl_FragCoord.y) - u_res * 0.5;
  vec2 raw = u_centre + screen / u_scale;
  float zoom = u_scale / u_dpr;           // CSS pixels per map cell
  // The map grid is square cells. Bending the lookups a little turns the cell steps of
  // coasts, borders and rivers into natural wiggles when zoomed in.
  float wob = smoothstep(1.2, 3.0, zoom);
  vec2 p = raw + (vec2(vnoise(raw * 0.23), vnoise(raw * 0.23 + 31.7)) - 0.5) * wob * 0.9
               + (vec2(vnoise(raw * 0.61 + 5.1), vnoise(raw * 0.61 + 47.3)) - 0.5) * wob * 0.55;
  int id = idAt(p);

  float px = 1.0 / u_scale;               // one device pixel, in map cells
  float thin = max(0.5, 0.8 * u_dpr * px);
  float thick = max(0.5, 1.6 * u_dpr * px);
  float band = max(1.0, 5.0 * u_dpr * px);

  ivec2 meta = metaOf(id);
  bool provEdge = false, stateEdge = false, countryEdge = false, coast = false, selEdge = false, nearBorder = false;
  vec2 dirs[8] = vec2[8](vec2(1.0, 0.0), vec2(-1.0, 0.0), vec2(0.0, 1.0), vec2(0.0, -1.0), vec2(0.7, 0.7), vec2(-0.7, 0.7), vec2(0.7, -0.7), vec2(-0.7, -0.7));
  for (int i = 0; i < 4; i++) {
    int a = idAt(p + dirs[i] * thin);
    if (a != id && a != 0 && id != 0) {
      provEdge = true;
      if (metaOf(a).x != meta.x) stateEdge = true;
    }
    int b = idAt(p + dirs[i] * thick);
    if (b != id) {
      if ((b == 0) != (id == 0)) coast = true;
      else if (id != 0 && metaOf(b).y != meta.y) countryEdge = true;
      if (u_selected != 0 && (b == u_selected || id == u_selected)) selEdge = true;
    }
  }

  vec3 colour;
  if (id == 0) {
    // Sea: deep blue offshore, lighter over the shelf near land, with a faint swell.
    float lat = clamp(p.y / float(u_size.y), 0.0, 1.0);
    vec3 deep = mix(vec3(0.090, 0.165, 0.225), vec3(0.070, 0.130, 0.190), abs(lat - 0.55) * 1.6);
    float shelf = 0.0;
    for (int i = 0; i < 8; i++) {
      if (idAt(p + dirs[i] * 3.0) != 0) shelf += 0.09;
      if (idAt(p + dirs[i] * 9.0) != 0) shelf += 0.035;
    }
    for (int i = 0; i < 4; i++) if (idAt(p + dirs[i] * band) != 0) shelf += 0.12;
    shelf = clamp(shelf, 0.0, 1.0);
    colour = mix(deep, vec3(0.175, 0.300, 0.350), shelf * 0.8);
    float swell = fbm(raw * 0.06, zoom * 16.0, false);
    colour *= 0.93 + 0.12 * swell;
    if (u_hasTex > 0.5) {
      // The painted sea lends its waves and its tone, while the depth shading above stays.
      vec3 sea = paintedGround(raw, u_seaLayer);
      colour = mix(colour, colour * sea / vec3(0.19, 0.26, 0.32), 0.55);
    }
    // Sea zones: a faint line where one zone meets the next, and a tint on the one picked.
    int sea = seaAt(p);
    if (sea != 0) {
      bool seaEdge = false, seaSel = false;
      for (int i = 0; i < 4; i++) {
        int s = seaAt(p + dirs[i] * thin);
        if (s != 0 && s != sea) { seaEdge = true; if (s == u_selSea || sea == u_selSea) seaSel = true; }
      }
      if (sea == u_hoverSea) colour = mix(colour, vec3(0.45, 0.62, 0.78), 0.12);
      if (sea == u_selSea) colour = mix(colour, vec3(0.50, 0.70, 0.86), 0.22);
      if (seaEdge) colour = mix(colour, vec3(0.42, 0.56, 0.68), 0.30 * smoothstep(0.25, 0.6, zoom));
      if (seaSel) colour = vec3(0.98, 0.80, 0.36);
    }
  } else {
    // Land: the ground first (its colour and relief), then the map mode's colour over it.
    vec4 ground = groundOf(id);
    // Ruggedness is averaged with the ground around, so mountains rise instead of starting at a cliff.
    float rugged = ground.a;
    for (int i = 0; i < 4; i++) {
      int n = idAt(p + dirs[i] * 4.0);
      rugged += n != 0 ? groundOf(n).a : 0.0;
    }
    rugged /= 5.0;
    float e = 0.9;
    float h0 = heightAt(raw, rugged, zoom);
    float hx = heightAt(raw + vec2(e, 0.0), rugged, zoom);
    float hy = heightAt(raw + vec2(0.0, e), rugged, zoom);
    vec3 normal = normalize(vec3((h0 - hx) * 7.0, (h0 - hy) * 7.0, 1.0));
    float light = clamp(dot(normal, normalize(vec3(-0.55, -0.65, 0.75))), 0.0, 1.0);
    float relief = 0.72 + 0.42 * light;
    vec3 groundColour = ground.rgb * mix(0.92, 1.06, fbm(raw * 0.19, zoom * 5.0, false));
    if (u_hasTex > 0.5) groundColour = mix(groundColour, paintedGround(raw, layerOf(id)), 0.8);
    // High ground pales towards bare rock and snow.
    if (u_hasRelief > 0.5) {
      float real = realHeight(raw);   // 0.58 is about 2,000 m, 0.82 about 4,000 m
      groundColour = mix(groundColour, vec3(0.80, 0.78, 0.74), smoothstep(0.50, 0.85, real) * 0.75);
    } else {
      groundColour = mix(groundColour, vec3(0.80, 0.78, 0.74), smoothstep(0.55, 0.95, h0) * rugged * 0.6);
    }
    vec3 paint = texelFetch(u_palette, ivec2(id, 0), 0).rgb;
    // Occupied ground: the holder's colour, striped with the owner's.
    vec4 owned = ownedOf(id);
    if (owned.a > 0.5) {
      float across = abs(fract((raw.x + raw.y) * zoom / 13.0) - 0.5) * 2.0;
      paint = mix(paint, owned.rgb, smoothstep(0.58, 0.72, across));
    }
    colour = mix(groundColour, paint, u_blend) * relief;

    if (provEdge) colour = mix(colour, colour * 0.74, smoothstep(1.3, 2.6, zoom));
    if (stateEdge) colour = mix(colour, colour * 0.55, smoothstep(0.30, 0.75, zoom));
    // A band of stronger colour inside each country's border, as on a printed atlas.
    for (int i = 0; i < 4; i++) {
      int b = idAt(p + dirs[i] * band);
      if (b != 0 && metaOf(b).y != meta.y) nearBorder = true;
    }
    if (nearBorder) colour = mix(colour, paint * 0.78, 0.38 * u_blend);
    if (countryEdge) colour = vec3(0.070, 0.064, 0.058);
    if (id == u_hover) colour = mix(colour, vec3(1.0), 0.14);
    if (id == u_selected) colour = mix(colour, vec3(1.0, 0.93, 0.70), 0.30);

    // Rivers. The distance to the nearest river cell gives a smooth line instead of cell
    // steps. Great rivers are wider and a stronger blue, so the Rhine or the Volga reads at
    // a glance as a bigger obstacle than a stream.
    float dGreat = 9.0, dSmall = 9.0;
    vec2 cell = floor(p);
    // Too far out for any river to show (see greatInk below): skip the search.
    if (zoom >= 0.30) {
    float rv[25];
    for (int i = 0; i < 25; i++) rv[i] = riverAt(cell + vec2(float(i % 5 - 2), float(i / 5 - 2)));
    // Each river cell joins its river neighbours with a straight stroke.
    ivec2 links[4] = ivec2[4](ivec2(1, 0), ivec2(0, 1), ivec2(1, 1), ivec2(-1, 1));
    for (int i = 0; i < 25; i++) {
      float r = rv[i];
      if (r < 0.3) continue;
      ivec2 g = ivec2(i % 5, i / 5);
      vec2 a = cell + vec2(g - 2) + 0.5;
      float d = length(p - a);
      float dg = r > 0.9 ? d : 9.0;
      float ds = r > 0.9 ? 9.0 : d;
      for (int k = 0; k < 4; k++) {
        ivec2 h = g + links[k];
        if (h.x < 0 || h.x > 4 || h.y > 4) continue;
        float r2 = rv[h.y * 5 + h.x];
        if (r2 < 0.3) continue;
        vec2 b = cell + vec2(h - 2) + 0.5;
        vec2 ab = b - a;
        float t = clamp(dot(p - a, ab) / dot(ab, ab), 0.0, 1.0);
        float dd = length(p - a - ab * t);
        if (r > 0.9 && r2 > 0.9) dg = min(dg, dd); else ds = min(ds, dd);
      }
      dGreat = min(dGreat, dg);
      dSmall = min(dSmall, ds);
    }
    }
    float aa = 1.2 * px * u_dpr;
    float wGreat = max(1.1, 1.3 * px * u_dpr);
    float wSmall = max(0.28, 0.65 * px * u_dpr);
    float greatInk = (1.0 - smoothstep(wGreat - aa, wGreat + aa, dGreat)) * smoothstep(0.30, 0.60, zoom);
    float smallInk = (1.0 - smoothstep(wSmall - aa, wSmall + aa, dSmall)) * smoothstep(0.9, 1.6, zoom) * 0.75;
    if (greatInk > 0.0) {
      // A darker bank and a lighter middle.
      vec3 water = mix(vec3(0.27, 0.48, 0.64), vec3(0.15, 0.30, 0.44), smoothstep(wGreat * 0.4, wGreat, dGreat));
      colour = mix(colour, water, greatInk * 0.95);
    }
    colour = mix(colour, vec3(0.22, 0.38, 0.52), smallInk * (1.0 - greatInk));
  }
  if (coast) colour = mix(colour, vec3(0.05, 0.07, 0.09), 0.72);
  if (selEdge) colour = vec3(0.98, 0.80, 0.36);
  // The night look: a light moonlit cooling, so country colours are still told apart.
  if (u_night > 0.5) {
    float l = dot(colour, vec3(0.299, 0.587, 0.114));
    vec3 cool = colour * vec3(0.78, 0.84, 0.98);
    colour = mix(cool, vec3(l) * vec3(0.60, 0.72, 0.95), 0.06) * 0.94 + vec3(0.004, 0.010, 0.026);
  }
  // Paper grain and a soft darkening towards the screen edges.
  colour *= 0.975 + 0.05 * hash12(floor(gl_FragCoord.xy / max(1.0, u_dpr)));
  vec2 v = (gl_FragCoord.xy / u_res) - 0.5;
  colour *= 1.0 - 0.28 * dot(v, v);
  outColour = vec4(colour, 1.0);
}`;


export class MapRenderer {
  private gl: WebGL2RenderingContext;
  private program: WebGLProgram;
  private paletteTexture: WebGLTexture;
  private palette = new Uint8Array(PALETTE_WIDTH * PALETTE_ROWS * 4);
  private uniforms: Record<string, WebGLUniformLocation | null> = {};
  private mode: MapMode = 'political';
  /** Workshops per state, in the order of the world's state list. Used by the industry map mode. */
  private industry: number[] = [];
  /** A colour per state, in the order of the world's state list. Used by the supply map mode. */
  private supply: [number, number, number][] = [];
  /** A colour per state, in the order of the world's state list. Used by the people map mode. */
  private people: [number, number, number][] = [];
  /** Who holds and who owns each province today; the map file's 1936 owners until the game says. */
  private holding: Holding;
  /** A number for each country met so far, for the shader to tell one from the next at a border. */
  private countryNumbers = new Map<string, number>();
  /** Patch colours of the States and Provinces maps, worked out when first shown. */
  private patches: { states: number[]; provinces: number[] } | null = null;
  private night = false;

  constructor(private canvas: HTMLCanvasElement, private data: LoadedWorld) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false });
    if (!gl) throw new Error('This browser does not support WebGL2, which the map needs.');
    this.gl = gl;
    const { world, ids } = data;
    const first = ['', ...world.provinces.map((p) => world.states[data.stateIndexOf[p.id]!]!.country)];
    this.holding = { holders: first, owners: first };
    if (world.provinces.length >= PALETTE_WIDTH) throw new Error('Too many provinces for the palette');
    if (Math.max(world.width, world.height) > gl.getParameter(gl.MAX_TEXTURE_SIZE)) {
      throw new Error('This graphics card cannot hold the map image.');
    }

    this.program = link(gl, VERTEX, FRAGMENT);
    gl.useProgram(this.program);
    for (const name of ['u_ids', 'u_rivers', 'u_palette', 'u_res', 'u_centre', 'u_scale', 'u_dpr', 'u_size', 'u_selected', 'u_hover', 'u_seas', 'u_relief', 'u_hasRelief', 'u_selSea', 'u_hoverSea', 'u_blend', 'u_tex', 'u_hasTex', 'u_seaLayer', 'u_night']) {
      this.uniforms[name] = gl.getUniformLocation(this.program, name);
    }

    const quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(this.program, 'a_pos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16UI, world.width, world.height, 0, gl.RED_INTEGER, gl.UNSIGNED_SHORT, ids);
    nearest(gl);

    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, world.width, world.height, 0, gl.RED, gl.UNSIGNED_BYTE, data.rivers);
    nearest(gl);
    gl.uniform1i(this.uniforms.u_rivers!, 2);

    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, world.width, world.height, 0, gl.RED, gl.UNSIGNED_BYTE, data.seas);
    nearest(gl);
    gl.uniform1i(this.uniforms.u_seas!, 3);

    // Real elevation, smoothed between its cells. A one-cell blank stands in when the image is missing.
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    const relief = data.relief;
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, relief?.width ?? 1, relief?.height ?? 1, 0, gl.RED, gl.UNSIGNED_BYTE, relief?.data ?? new Uint8Array(1));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.uniform1i(this.uniforms.u_relief!, 4);
    gl.uniform1f(this.uniforms.u_hasRelief!, relief ? 1 : 0);

    // A blank stands in for the painted ground until loadTextures brings it.
    gl.activeTexture(gl.TEXTURE5);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, gl.createTexture());
    gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.RGBA8, 1, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.uniform1i(this.uniforms.u_tex!, 5);
    gl.uniform1f(this.uniforms.u_hasTex!, 0);

    gl.activeTexture(gl.TEXTURE1);
    this.paletteTexture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.paletteTexture);
    nearest(gl);

    gl.uniform1i(this.uniforms.u_ids!, 0);
    gl.uniform1i(this.uniforms.u_palette!, 1);
    gl.uniform2i(this.uniforms.u_size!, world.width, world.height);
    this.setMode('political');
  }

  setMode(mode: MapMode): void {
    this.mode = mode;
    const { world, stateIndexOf } = this.data;
    const { holders, owners } = this.holding;
    const pal = this.palette;
    const patches = mode === 'states' || mode === 'provinces' ? this.patchColours()[mode] : null;
    for (const province of world.provinces) {
      const id = province.id;
      const s = stateIndexOf[id]!;
      const holder = holders[id] ?? '', owner = owners[id] ?? '';
      const c = this.countryNumber(holder);
      const [r, g, b] =
        patches ? PATCHES[patches[mode === 'states' ? s : id]!]!
        : mode === 'terrain' ? TERRAIN_COLOURS[province.terrain]
        : mode === 'industry' ? industryColour(this.industry[s] ?? 0)
        : mode === 'people' ? this.people[s] ?? SUPPLY_NONE
        : LISTED.includes(mode) ? this.supply[s] ?? SUPPLY_NONE
        : countryColour(world, holder);
      const o = id * 4;
      const tone = mode === 'political' ? soften : (v: number) => v;
      pal[o] = tone(r);
      pal[o + 1] = tone(g);
      pal[o + 2] = tone(b);
      pal[o + 3] = 255;
      const m = (PALETTE_WIDTH + id) * 4;
      pal[m] = s & 255;
      pal[m + 1] = s >> 8;
      pal[m + 2] = c & 255;
      pal[m + 3] = c >> 8;
      const gi = (PALETTE_WIDTH * 2 + id) * 4;
      const ground = GROUND[province.terrain] ?? GROUND.plains;
      pal[gi] = ground.colour[0];
      pal[gi + 1] = ground.colour[1];
      pal[gi + 2] = ground.colour[2];
      pal[gi + 3] = ground.rugged;
      const li = (PALETTE_WIDTH * 3 + id) * 4;
      pal[li] = Math.max(0, TERRAINS.indexOf(province.terrain));
      pal[li + 3] = 255;
      const oi = (PALETTE_WIDTH * 4 + id) * 4;
      const occupied = mode === 'political' && owner !== '' && owner !== holder;
      const [or, og, ob] = occupied ? countryColour(world, owner) : SUPPLY_NONE;
      pal[oi] = soften(or);
      pal[oi + 1] = soften(og);
      pal[oi + 2] = soften(ob);
      pal[oi + 3] = occupied ? 255 : 0;
    }
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.paletteTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, PALETTE_WIDTH, PALETTE_ROWS, 0, gl.RGBA, gl.UNSIGNED_BYTE, pal);
    gl.useProgram(this.program);
    gl.uniform1f(this.uniforms.u_blend!, BLEND[mode]);
    gl.uniform1f(this.uniforms.u_night!, this.night && nightIn(mode) ? 1 : 0);
  }

  private countryNumber(id: string): number {
    let n = this.countryNumbers.get(id);
    if (n === undefined) this.countryNumbers.set(id, (n = this.countryNumbers.size));
    return n;
  }

  private patchColours(): { states: number[]; provinces: number[] } {
    if (this.patches) return this.patches;
    const { world, stateIndexOf } = this.data;
    const around = world.states.map(() => new Set<number>());
    for (const p of world.provinces) for (const n of p.neighbours) around[stateIndexOf[p.id]!]!.add(stateIndexOf[n]!);
    return (this.patches = { states: patchNumbers(around.map((x) => [...x])), provinces: patchNumbers([[], ...world.provinces.map((p) => p.neighbours)]) });
  }

  /** The night look (Settings, Night map): cooler, darker colours on the map of countries. */
  setNight(on: boolean): void {
    this.night = on;
    this.gl.useProgram(this.program);
    this.gl.uniform1f(this.uniforms.u_night!, on && nightIn(this.mode) ? 1 : 0);
  }

  /** Who holds and owns each province today: colours, borders and the stripes of occupied ground. */
  setHolding(holding: Holding): void {
    this.holding = holding;
    this.setMode(this.mode);
  }

  /** Updates the figures behind the industry map mode. */
  setIndustry(workshopsByState: number[]): void {
    this.industry = workshopsByState;
    if (this.mode === 'industry') this.setMode('industry');
  }

  /** Updates the colours behind the people map mode. */
  setPeople(colours: [number, number, number][]): void {
    this.people = colours;
    if (this.mode === 'people') this.setMode('people');
  }

  /** Updates the colours behind the supply map mode. */
  setSupply(colours: [number, number, number][]): void {
    this.supply = colours;
    if (LISTED.includes(this.mode)) this.setMode(this.mode);
  }

  getMode(): MapMode {
    return this.mode;
  }

  /**
   * Loads the painted ground (public/art/textures): one picture per kind of terrain and one for
   * the sea. Until it arrives, or if it cannot be loaded, the map paints plain colours.
   */
  async loadTextures(base: string): Promise<boolean> {
    const names = [...TERRAINS.map((t) => `terrain-${t}`), 'sea'];
    const size = 512;
    try {
      const layers = await Promise.all(names.map(async (name) => {
        const response = await fetch(`${base}art/textures/${name}.webp`);
        if (!response.ok) throw new Error(`${name}: ${response.status}`);
        const bitmap = await createImageBitmap(await response.blob(), { resizeWidth: size, resizeHeight: size, resizeQuality: 'high' });
        const canvas = new OffscreenCanvas(size, size);
        const ctx = canvas.getContext('2d')!;
        ctx.drawImage(bitmap, 0, 0);
        bitmap.close();
        return ctx.getImageData(0, 0, size, size).data;
      }));
      const gl = this.gl;
      gl.activeTexture(gl.TEXTURE5);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, gl.createTexture());
      gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 10, gl.RGBA8, size, size, names.length);
      layers.forEach((data, i) => gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, size, size, 1, gl.RGBA, gl.UNSIGNED_BYTE, data));
      gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.REPEAT);
      gl.useProgram(this.program);
      gl.uniform1i(this.uniforms.u_tex!, 5);
      gl.uniform1f(this.uniforms.u_seaLayer!, names.length - 1);
      gl.uniform1f(this.uniforms.u_hasTex!, 1);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Draws the ground. `detail` (0.5 to 1) draws it with fewer pixels, stretched to fill the screen: the
   * map uses it while being dragged or zoomed on a machine whose graphics card cannot keep up, and draws
   * it sharp again once the view stops.
   */
  draw(view: MapView, selected: number, hover: number, detail = 1): void {
    const gl = this.gl;
    const canvas = this.canvas;
    const dpr = Math.max(0.5, Math.min(window.devicePixelRatio || 1, 2) * detail);
    const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    gl.viewport(0, 0, w, h);
    gl.uniform2f(this.uniforms.u_res!, w, h);
    gl.uniform2f(this.uniforms.u_centre!, view.cx, view.cy);
    gl.uniform1f(this.uniforms.u_scale!, view.zoom * dpr);
    gl.uniform1f(this.uniforms.u_dpr!, dpr);
    // Negative numbers stand for sea zones.
    gl.uniform1i(this.uniforms.u_selected!, Math.max(0, selected));
    gl.uniform1i(this.uniforms.u_hover!, Math.max(0, hover));
    gl.uniform1i(this.uniforms.u_selSea!, Math.max(0, -selected));
    gl.uniform1i(this.uniforms.u_hoverSea!, Math.max(0, -hover));
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}

function nearest(gl: WebGL2RenderingContext): void {
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
}

function link(gl: WebGL2RenderingContext, vertex: string, fragment: string): WebGLProgram {
  const program = gl.createProgram()!;
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(`Map shader failed: ${gl.getShaderInfoLog(shader)}`);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(`Map shader failed: ${gl.getProgramInfoLog(program)}`);
  return program;
}

/** From slate (no Workshops) through amber to bright yellow (15 or more). */
export function industryColour(workshops: number): [number, number, number] {
  if (workshops <= 0) return [70, 78, 88];
  const k = Math.min(1, workshops / 15);
  return [Math.round(120 + 125 * k), Math.round(96 + 110 * k), Math.round(70 - 10 * k)];
}

/** People map colours: slate for empty land through teal to pale cyan for 8 million or more. */
export function peopleColour(people: number): [number, number, number] {
  if (people <= 0) return [70, 78, 88];
  const k = Math.min(1, people / 8_000_000);
  return [Math.round(60 + 110 * k), Math.round(92 + 140 * k), Math.round(100 + 130 * k)];
}

const SUPPLY_NONE: [number, number, number] = [70, 78, 88];
type SupplyPalette = Record<'full' | 'short' | 'starving', [number, number, number]>;
const SUPPLY_STANDARD: SupplyPalette = { full: [78, 150, 86], short: [205, 165, 62], starving: [190, 72, 60] };
/** For the colour-blind setting: blue, pale yellow and dark orange, which stay apart without red against green. */
const SUPPLY_SAFE: SupplyPalette = { full: [70, 130, 200], short: [225, 205, 120], starving: [200, 95, 20] };
/** The supply map's colours as the settings ask for them. */
export const supplyColours = (): SupplyPalette => (settings.get().colourBlind ? SUPPLY_SAFE : SUPPLY_STANDARD);

/**
 * Supply map colours. Where the country has formations: green when fully fed, amber when
 * short, red when under the level at which formations waste away. Elsewhere: slate, lighter
 * the more formations the region could feed.
 */
export function supplyColour(supplyMilli: number | undefined, lowMilli: number, capacity: number): [number, number, number] {
  if (supplyMilli === undefined) {
    const k = Math.min(1, capacity / 30);
    return [Math.round(58 + 70 * k), Math.round(66 + 78 * k), Math.round(78 + 88 * k)];
  }
  const colours = supplyColours();
  return supplyMilli >= 1000 ? colours.full : supplyMilli >= lowMilli ? colours.short : colours.starving;
}

/** Mutes raw colours towards a printed-map look. */
function soften(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value * 0.66 + 52)));
}
