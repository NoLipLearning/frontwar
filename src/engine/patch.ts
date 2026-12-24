/**
 * What changed between two copies of the same plain data. The game runs on a background thread and the
 * screens read a copy of it; sending the whole game across several times a second would itself make the map
 * stutter, so only the differences are sent.
 *
 * Objects are changed in place, so whatever holds on to the game's state keeps seeing the game. A list that
 * changed is replaced by a new list: look-ups kept by the simulation belong to a list (see warlist.ts), and must
 * not outlive its contents. The entries of the tables in `WHOLE` are replaced whole for the same reason.
 */

export interface ObjectPatch {
  /** Keys that are new or replaced. */
  s?: Record<string, unknown>;
  /** Keys that are gone. */
  d?: string[];
  /** Keys whose contents changed in part. */
  c?: Record<string, Patch>;
}
export interface ListPatch {
  /** The new length. */
  n: number;
  /** Places replaced, and by what. */
  i: number[];
  v: unknown[];
  /** Places whose contents changed in part. */
  j: number[];
  c: Patch[];
}
export type Patch = ObjectPatch | ListPatch;

/** Tables whose entries are look-up keys by identity (formation designs, in formations.ts). */
const WHOLE: ReadonlySet<string> = new Set(['templates']);

type Obj = Record<string, unknown>;
const isBranch = (v: unknown): v is object => typeof v === 'object' && v !== null;

/** A deep copy of plain data. */
export function clonePlain<T>(value: T): T {
  if (!isBranch(value)) return value;
  if (Array.isArray(value)) {
    const out = new Array<unknown>(value.length);
    for (let i = 0; i < value.length; i++) out[i] = clonePlain(value[i]);
    return out as T;
  }
  const out: Obj = {};
  for (const key of Object.keys(value)) out[key] = clonePlain((value as Obj)[key]);
  return out as T;
}

/** The patch that turns `a` into `b`, or undefined when they are equal. Changes neither; it may share parts of `b`. */
export function diff(a: object, b: object): Patch | undefined {
  return Array.isArray(b) ? diffList(a as unknown[], b) : diffObject(a as Obj, b as Obj, false);
}

/** Two branches of the same kind can be patched into each other. */
const alike = (a: unknown, b: unknown): boolean => isBranch(a) && isBranch(b) && Array.isArray(a) === Array.isArray(b);

function diffObject(a: Obj, b: Obj, whole: boolean): ObjectPatch | undefined {
  let s: Obj | undefined, c: Record<string, Patch> | undefined, d: string[] | undefined;
  const keys = Object.keys(b);
  let shared = 0;
  for (const key of keys) {
    const x = a[key], y = b[key];
    const had = x !== undefined || Object.hasOwn(a, key);
    if (had) shared++;
    if (had && Object.is(x, y)) continue;
    if (had && alike(x, y)) {
      const inside = Array.isArray(y) ? diffList(x as unknown[], y) : diffObject(x as Obj, y as Obj, WHOLE.has(key));
      if (!inside) continue;
      if (!whole) { (c ??= {})[key] = inside; continue; }
    }
    (s ??= {})[key] = y;
  }
  const before = Object.keys(a);
  if (before.length !== shared) d = before.filter((key) => !Object.hasOwn(b, key));
  if (!s && !c && !d) return undefined;
  const patch: ObjectPatch = {};
  if (s) patch.s = s;
  if (d) patch.d = d;
  if (c) patch.c = c;
  return patch;
}

function diffList(a: unknown[], b: unknown[]): ListPatch | undefined {
  let patch: ListPatch | undefined;
  if (a.length !== b.length) patch = { n: b.length, i: [], v: [], j: [], c: [] };
  for (let k = 0; k < b.length; k++) {
    const x = a[k], y = b[k];
    if (k < a.length) {
      if (Object.is(x, y)) continue;
      if (alike(x, y)) {
        const inside = diff(x as object, y as object);
        if (inside) { patch ??= { n: b.length, i: [], v: [], j: [], c: [] }; patch.j.push(k); patch.c.push(inside); }
        continue;
      }
    }
    patch ??= { n: b.length, i: [], v: [], j: [], c: [] };
    patch.i.push(k);
    patch.v.push(y);
  }
  return patch;
}

/** Puts a patch into `target` and returns it (a list comes back as a new list). Copies what it puts in, so nothing is shared with the patch. */
export function applyPatch<T extends object>(target: T, patch: Patch): T {
  if (Array.isArray(target)) {
    const p = patch as ListPatch;
    const out = target.slice(0, p.n) as unknown[];
    for (let k = 0; k < p.i.length; k++) out[p.i[k]!] = clonePlain(p.v[k]);
    for (let k = 0; k < p.j.length; k++) out[p.j[k]!] = applyPatch(out[p.j[k]!] as object, p.c[k]!);
    return out as T;
  }
  const p = patch as ObjectPatch, obj = target as Obj;
  if (p.d) for (const key of p.d) delete obj[key];
  if (p.c) for (const key of Object.keys(p.c)) {
    const now = obj[key] as object;
    const next = applyPatch(now, p.c[key]!);
    if (next !== now) obj[key] = next;
  }
  if (p.s) for (const key of Object.keys(p.s)) obj[key] = clonePlain(p.s[key]);
  return target;
}
