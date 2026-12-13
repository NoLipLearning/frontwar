/**
 * The pictures of art brief 3 (docs/art-brief-3.md), one per ID, cut from the artist's sheets by
 * tools/art/sheet_slice.py. That tool also writes public/art/brief3.json, the list of the pictures
 * that exist, so a place that wants one asks here first and keeps its older picture when there is none
 * (never a missing-file request).
 */
import manifest from '../../public/art/brief3.json';

const BASE = import.meta.env.BASE_URL;

/** Picture ID to its file under public/. */
export type Brief3Files = Record<string, string>;

/** The address of a picture of the brief, or undefined while it has not been made. */
export function brief3Url(id: string, files: Brief3Files = manifest.files): string | undefined {
  const file = files[id];
  return file === undefined ? undefined : `${BASE}${file}`;
}

/** The first of these pictures that exists, else the fallback. */
export function brief3Or(ids: string[], fallback: string, files: Brief3Files = manifest.files): string {
  for (const id of ids) {
    const url = brief3Url(id, files);
    if (url) return url;
  }
  return fallback;
}

/** How many made-up faces of one role exist in public/portraits/generic: the first `base` plus the brief's, numbered on without gaps. */
export function genericFaces(role: string, base: number, files: Brief3Files = manifest.files): number {
  let n = base;
  while (files[`${role}-${n + 1}`] !== undefined) n++;
  return n;
}
