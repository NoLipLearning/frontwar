import type { LoadedWorld } from './loadWorld';

import type { Terrain } from '../../sim';

export type MapMode = 'political' | 'terrain' | 'industry' | 'people' | 'supply' | 'states' | 'provinces';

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
};

export interface MapView {
  /** Map grid position at the centre of the screen. */
  cx: number;
  cy: number;
  /** Screen pixels (CSS) per map grid cell. */
  zoom: number;
}

const PALETTE_WIDTH = 4096;

const VERTEX = `#version 300 es
in vec2 a_pos;
void main() { gl_Position = vec4(a_pos, 0.0, 1.0); }`;

// The whole map is one rectangle. For every screen pixel the shader looks up which
// province is there, colours it from the palette, and draws borders where the province,
// state or country changes between neighbouring samples.
const FRAGMENT = `#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;
uniform usampler2D u_ids;
uniform sampler2D u_rivers;
uniform sampler2D u_palette;
uniform sampler2D u_seas;
uniform int u_selSea;
uniform int u_hoverSea;
uniform vec2 u_res;
uniform vec2 u_centre;
uniform float u_scale;   // device pixels per map cell
uniform float u_dpr;
uniform ivec2 u_size;
uniform int u_selected;
uniform int u_hover;
out vec4 outColour;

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
  return ivec2(int(m.r) + int(m.g) * 256, int(m.b));
}

void main() {
  vec2 screen = vec2(gl_FragCoord.x, u_res.y - gl_FragCoord.y) - u_res * 0.5;
  vec2 p = u_centre + screen / u_scale;
  int id = idAt(p);

  float px = 1.0 / u_scale;                 // one device pixel, in map cells
  float thin = max(0.5, 0.8 * u_dpr * px);
  float thick = max(0.5, 1.5 * u_dpr * px);
  float shore = max(1.0, 5.0 * u_dpr * px);
  float zoom = u_scale / u_dpr;

  ivec2 meta = metaOf(id);
  bool provEdge = false, stateEdge = false, countryEdge = false, coast = false, selEdge = false;
  vec2 dirs[4] = vec2[4](vec2(1.0, 0.0), vec2(-1.0, 0.0), vec2(0.0, 1.0), vec2(0.0, -1.0));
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
    float lat = clamp(p.y / float(u_size.y), 0.0, 1.0);
    colour = mix(vec3(0.105, 0.180, 0.240), vec3(0.085, 0.150, 0.215), abs(lat - 0.55) * 1.6);
    bool nearLand = false;
    for (int i = 0; i < 4; i++) if (idAt(p + dirs[i] * shore) != 0) nearLand = true;
    if (nearLand) colour = mix(colour, vec3(0.170, 0.270, 0.330), 0.55);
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
      if (seaEdge) colour = mix(colour, vec3(0.42, 0.56, 0.68), 0.38 * smoothstep(0.25, 0.6, zoom));
      if (seaSel) colour = vec3(0.98, 0.80, 0.36);
    }
  } else {
    colour = texelFetch(u_palette, ivec2(id, 0), 0).rgb;
    if (provEdge) colour = mix(colour, colour * 0.72, smoothstep(1.3, 2.6, zoom));
    if (stateEdge) colour = mix(colour, colour * 0.52, smoothstep(0.30, 0.75, zoom));
    if (countryEdge) colour = vec3(0.075, 0.070, 0.065);
    if (id == u_hover) colour = mix(colour, vec3(1.0), 0.14);
    if (id == u_selected) colour = mix(colour, vec3(1.0, 0.93, 0.70), 0.32);
  }
  if (id != 0) {
    ivec2 q = ivec2(floor(p));
    q.x = ((q.x % u_size.x) + u_size.x) % u_size.x;
    float river = (q.y >= 0 && q.y < u_size.y) ? texelFetch(u_rivers, q, 0).r : 0.0;
    // Great rivers are drawn three cells wide and in a stronger blue, so the Rhine or the
    // Volga reads at a glance as a bigger obstacle than a stream. Small rivers stay one cell wide.
    float great = river > 0.9 ? 1.0 : 0.0;
    for (int dy = -1; dy <= 1 && great < 0.5; dy++) {
      for (int dx = -1; dx <= 1; dx++) {
        ivec2 n = q + ivec2(dx, dy);
        n.x = ((n.x % u_size.x) + u_size.x) % u_size.x;
        if (n.y >= 0 && n.y < u_size.y && texelFetch(u_rivers, n, 0).r > 0.9) great = 1.0;
      }
    }
    if (great > 0.5) {
      // The middle of a great river is lighter than its banks.
      vec3 water = river > 0.9 ? vec3(0.22, 0.42, 0.60) : vec3(0.11, 0.24, 0.38);
      colour = mix(colour, water, smoothstep(0.30, 0.60, zoom) * 0.95);
    } else if (river > 0.3) {
      colour = mix(colour, vec3(0.20, 0.33, 0.44), smoothstep(0.9, 1.6, zoom) * 0.6);
    }
  }
  if (coast) colour = mix(colour, vec3(0.05, 0.07, 0.09), 0.75);
  if (selEdge) colour = vec3(0.98, 0.80, 0.36);
  outColour = vec4(colour, 1.0);
}`;

export class MapRenderer {
  private gl: WebGL2RenderingContext;
  private program: WebGLProgram;
  private paletteTexture: WebGLTexture;
  private palette = new Uint8Array(PALETTE_WIDTH * 2 * 4);
  private uniforms: Record<string, WebGLUniformLocation | null> = {};
  private mode: MapMode = 'political';
  /** Workshops per state, in the order of the world's state list. Used by the industry map mode. */
  private industry: number[] = [];
  /** A colour per state, in the order of the world's state list. Used by the supply map mode. */
  private supply: [number, number, number][] = [];
  /** A colour per state, in the order of the world's state list. Used by the people map mode. */
  private people: [number, number, number][] = [];
  /** Country index of the occupier, for provinces held by someone other than their owner. */
  private control: Record<number, number> = {};

  constructor(private canvas: HTMLCanvasElement, private data: LoadedWorld) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false });
    if (!gl) throw new Error('This browser does not support WebGL2, which the map needs.');
    this.gl = gl;
    const { world, ids } = data;
    if (world.provinces.length >= PALETTE_WIDTH) throw new Error('Too many provinces for the palette');
    if (Math.max(world.width, world.height) > gl.getParameter(gl.MAX_TEXTURE_SIZE)) {
      throw new Error('This graphics card cannot hold the map image.');
    }

    this.program = link(gl, VERTEX, FRAGMENT);
    gl.useProgram(this.program);
    for (const name of ['u_ids', 'u_rivers', 'u_palette', 'u_res', 'u_centre', 'u_scale', 'u_dpr', 'u_size', 'u_selected', 'u_hover', 'u_seas', 'u_selSea', 'u_hoverSea']) {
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
    const { world, stateIndexOf, countryIndexOf } = this.data;
    const pal = this.palette;
    for (const province of world.provinces) {
      const id = province.id;
      const s = stateIndexOf[id]!;
      const c = this.control[id] ?? countryIndexOf[id]!;
      const [r, g, b] =
        mode === 'terrain' ? TERRAIN_COLOURS[province.terrain] : mode === 'industry' ? industryColour(this.industry[s] ?? 0) : mode === 'supply' ? this.supply[s] ?? SUPPLY_NONE : mode === 'people' ? this.people[s] ?? SUPPLY_NONE : world.countries[c]!.colour;
      // Vary the country's colour a little per state or province so they can be told apart.
      let shade = 1;
      if (mode === 'states') shade = 0.78 + (hash(s + 1) % 1000) / 1000 * 0.44;
      if (mode === 'provinces') shade = 0.74 + (hash(id * 7919) % 1000) / 1000 * 0.52;
      const o = id * 4;
      const tone = mode === 'terrain' || mode === 'industry' || mode === 'supply' || mode === 'people' ? (v: number) => v : soften;
      pal[o] = tone(r * shade);
      pal[o + 1] = tone(g * shade);
      pal[o + 2] = tone(b * shade);
      pal[o + 3] = 255;
      const m = (PALETTE_WIDTH + id) * 4;
      pal[m] = s & 255;
      pal[m + 1] = s >> 8;
      pal[m + 2] = c;
      pal[m + 3] = 255;
    }
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.paletteTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, PALETTE_WIDTH, 2, 0, gl.RGBA, gl.UNSIGNED_BYTE, pal);
  }

  /** Shows occupied provinces in the occupier's colour. */
  setControl(control: Record<number, number>): void {
    this.control = control;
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
    if (this.mode === 'supply') this.setMode('supply');
  }

  getMode(): MapMode {
    return this.mode;
  }

  draw(view: MapView, selected: number, hover: number): void {
    const gl = this.gl;
    const canvas = this.canvas;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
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
export const SUPPLY_COLOURS = { full: [78, 150, 86], short: [205, 165, 62], starving: [190, 72, 60] } as const satisfies Record<string, [number, number, number]>;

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
  return supplyMilli >= 1000 ? SUPPLY_COLOURS.full : supplyMilli >= lowMilli ? SUPPLY_COLOURS.short : SUPPLY_COLOURS.starving;
}

/** Mutes raw colours towards a printed-map look. */
function soften(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value * 0.66 + 52)));
}

function hash(n: number): number {
  let x = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  return (x ^ (x >>> 16)) >>> 0;
}
