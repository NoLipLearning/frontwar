import { FLAG_FILES } from './flags1936';

/** The address of a country's real 1936 flag (public/flags/, made by tools/art/flags.py), or undefined. */
export function realFlag(id: string): string | undefined {
  const file = FLAG_FILES[id];
  return file ? `${import.meta.env.BASE_URL}flags/${file}.svg` : undefined;
}

/**
 * Every country of the 1936 start shows its real flag of that year (`realFlag`). A country without one (a
 * civil war's rebels other than Spain's, a country made in play) gets a drawn flag of our own design. Each is
 * a field in the country's map colour with one band shape and one small charge, picked from the
 * country's ID so it never changes, or set by hand in `FLAG_DESIGNS`. Plain equal stripes, centred
 * crosses and lone discs are left out on purpose: in the wrong colours they are somebody's flag.
 */

export const FLAG_BANDS = ['pale', 'fess', 'bend', 'bendSinister', 'hoist', 'pile', 'border', 'canton', 'base'] as const;
export const FLAG_CHARGES = ['none', 'diamond', 'ring', 'star', 'bars', 'chevrons'] as const;
export type FlagBand = (typeof FLAG_BANDS)[number];
export type FlagCharge = (typeof FLAG_CHARGES)[number];
export interface FlagDesign {
  band: FlagBand;
  charge: FlagCharge;
}

/** Designs set by hand, so the countries a player meets most are easy to tell apart at a glance. */
export const FLAG_DESIGNS: Record<string, FlagDesign> = {
  DEU: { band: 'fess', charge: 'ring' },
  GBR: { band: 'canton', charge: 'bars' },
  FRA: { band: 'hoist', charge: 'star' },
  SUN: { band: 'base', charge: 'star' },
  USA: { band: 'canton', charge: 'star' },
  ITA: { band: 'pale', charge: 'diamond' },
  JPN: { band: 'border', charge: 'ring' },
  CHN: { band: 'pile', charge: 'star' },
  POL: { band: 'bend', charge: 'diamond' },
  ESP: { band: 'fess', charge: 'chevrons' },
  ESP_R: { band: 'bendSinister', charge: 'chevrons' },
  TUR: { band: 'hoist', charge: 'ring' },
  YUG: { band: 'pile', charge: 'bars' },
  ROU: { band: 'pale', charge: 'ring' },
  BGR: { band: 'base', charge: 'diamond' },
  GRC: { band: 'canton', charge: 'diamond' },
  HUN: { band: 'bend', charge: 'bars' },
  CAN: { band: 'border', charge: 'diamond' },
  AUS: { band: 'bendSinister', charge: 'star' },
  NZL: { band: 'hoist', charge: 'bars' },
  ZAF: { band: 'fess', charge: 'diamond' },
};

function hashOf(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}

/** The design of a country's flag: by hand if it has one, else from its ID. A rebel side (`X_R`) gets its own. */
export function flagDesign(id: string): FlagDesign {
  const set = FLAG_DESIGNS[id];
  if (set) return set;
  const h = hashOf(id);
  return { band: FLAG_BANDS[h % FLAG_BANDS.length]!, charge: FLAG_CHARGES[(h >>> 8) % FLAG_CHARGES.length]! };
}

type Rgb = readonly [number, number, number];
const css = (c: Rgb) => `rgb(${c.map((v) => Math.max(0, Math.min(255, Math.round(v)))).join(',')})`;
const brightness = (c: Rgb) => c[0] * 0.3 + c[1] * 0.6 + c[2] * 0.1;

const W = 60;
const H = 40;

/** A five-pointed star around a centre, as SVG points. The numbers are fixed, so no trigonometry is worked out while drawing. */
const STAR = [[0, -1], [0.2245, -0.309], [0.9511, -0.309], [0.3633, 0.118], [0.5878, 0.809], [0, 0.382], [-0.5878, 0.809], [-0.3633, 0.118], [-0.9511, -0.309], [-0.2245, -0.309]];

/** Where the charge sits for each band, so it lies on the band or in the clear part of the field. */
const CHARGE_AT: Record<FlagBand, [number, number]> = { pale: [30, 20], fess: [30, 20], bend: [30, 20], bendSinister: [30, 20], hoist: [10, 20], pile: [30, 12], border: [30, 20], canton: [13, 9], base: [30, 31] };

export function Flag({ id, colour, className = '', title }: { id: string; colour: Rgb | undefined; className?: string; title?: string }) {
  const real = realFlag(id);
  if (real) return <img className={`flag-art flag-real ${className}`} src={real} alt={title ?? ''} aria-hidden={title ? undefined : true} draggable={false} />;
  return <DrawnFlag id={id} colour={colour} className={className} title={title} />;
}

/** Our own drawn flag for a country without a real one: a field in its map colour, one band and one charge. */
export function DrawnFlag({ id, colour, className = '', title }: { id: string; colour: Rgb | undefined; className?: string; title?: string }) {
  const field: Rgb = colour ?? [120, 128, 136];
  const design = flagDesign(id);
  const dark = brightness(field) < 125;
  // The band is a shade of the field; the charge is cream on dark fields and ink on light ones.
  const band = css(dark ? field.map((v) => v * 0.55) as unknown as Rgb : field.map((v) => v * 0.68) as unknown as Rgb);
  const ink = dark ? '#efe8d6' : '#1c2026';
  const [cx, cy] = CHARGE_AT[design.band];
  const r = design.band === 'canton' || design.band === 'hoist' || design.band === 'base' ? 6 : 8;
  return (
    <svg className={`flag-art ${className}`} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={title ?? ''} aria-hidden={title ? undefined : true} data-band={design.band} data-charge={design.charge}>
      <rect width={W} height={H} fill={css(field)} />
      {design.band === 'pale' && <rect x={20} width={20} height={H} fill={band} />}
      {design.band === 'fess' && <rect y={12} width={W} height={16} fill={band} />}
      {design.band === 'bend' && <polygon points={`0,0 16,0 ${W},${H - 10} ${W},${H} ${W - 16},${H} 0,10`} fill={band} />}
      {design.band === 'bendSinister' && <polygon points={`${W},0 ${W - 16},0 0,${H - 10} 0,${H} 16,${H} ${W},10`} fill={band} />}
      {design.band === 'hoist' && <rect width={20} height={H} fill={band} />}
      {design.band === 'pile' && <polygon points={`6,0 ${W - 6},0 30,26`} fill={band} />}
      {design.band === 'border' && <path d={`M0,0H${W}V${H}H0Z M6,6V${H - 6}H${W - 6}V6Z`} fillRule="evenodd" fill={band} />}
      {design.band === 'canton' && <rect width={26} height={18} fill={band} />}
      {design.band === 'base' && <rect y={22} width={W} height={18} fill={band} />}
      {design.charge === 'diamond' && <polygon points={`${cx},${cy - r} ${cx + r},${cy} ${cx},${cy + r} ${cx - r},${cy}`} fill={ink} />}
      {design.charge === 'ring' && <circle cx={cx} cy={cy} r={r - 1.5} fill="none" stroke={ink} strokeWidth={3} />}
      {design.charge === 'star' && <polygon points={STAR.map(([x, y]) => `${cx + x! * r},${cy + y! * r}`).join(' ')} fill={ink} />}
      {design.charge === 'bars' && (<><rect x={cx - r} y={cy - r * 0.6} width={r * 2} height={r * 0.4} fill={ink} /><rect x={cx - r} y={cy + r * 0.2} width={r * 2} height={r * 0.4} fill={ink} /></>)}
      {design.charge === 'chevrons' && (<><polyline points={`${cx - r},${cy} ${cx},${cy - r * 0.7} ${cx + r},${cy}`} fill="none" stroke={ink} strokeWidth={2.4} /><polyline points={`${cx - r},${cy + r * 0.7} ${cx},${cy} ${cx + r},${cy + r * 0.7}`} fill="none" stroke={ink} strokeWidth={2.4} /></>)}
    </svg>
  );
}
