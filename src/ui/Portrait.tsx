import { useEffect, useState } from 'react';
import { genericFaces } from './brief3';
import { t } from './lang/en';

/** One portrait as listed in public/portraits/index.json (made by tools/art/portraits.py). */
export interface PortraitEntry {
  file: string;
  country: string;
  role: string;
  source: string;
  licence: string;
  author: string;
  year: string;
}

let index: Record<string, PortraitEntry> | null = null;
let loading: Promise<Record<string, PortraitEntry>> | null = null;

function loadIndex(): Promise<Record<string, PortraitEntry>> {
  if (index) return Promise.resolve(index);
  loading ??= fetch(`${import.meta.env.BASE_URL}portraits/index.json`)
    .then((r) => (r.ok ? r.json() : {}))
    .catch(() => ({}))
    .then((j: Record<string, PortraitEntry>) => (index = j));
  return loading;
}

/** All portraits, for the credits. */
export function usePortraits(): Record<string, PortraitEntry> {
  const [all, setAll] = useState<Record<string, PortraitEntry>>(index ?? {});
  useEffect(() => {
    let live = true;
    void loadIndex().then((j) => live && setAll(j));
    return () => {
      live = false;
    };
  }, []);
  return all;
}

/** Who a portrait shows, for the stand-in picture when there is no archive photo. */
export type PortraitRole = 'politician' | 'general' | 'admiral' | 'air';

/** Fictional stand-in faces (public/portraits/generic), how many of each role before art brief 3 (`genericFaces` counts the ones added since). */
const GENERIC: Record<PortraitRole, number> = { politician: 4, general: 4, admiral: 2, air: 2 };

/** The stand-in picture for a person without a photo: always the same one for the same name. */
export function genericPortrait(name: string, role: PortraitRole): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return `generic/${role}-${(h % genericFaces(role, GENERIC[role])) + 1}.webp`;
}

/**
 * A person's portrait from an archive photo. Without one, a plain name card. `role` is only for made-up
 * people (advisors' offices, generals with nobody on record): they get a made-up face of that kind, and the
 * tooltip says it is a stand-in. A real person is never given an invented face.
 * The tooltip names the photo's author and licence; `noTip` leaves it out, where the card around the picture has a tooltip of its own.
 */
export function Portrait({ name, small = false, role, noTip = false }: { name: string; small?: boolean; role?: PortraitRole; noTip?: boolean }) {
  const all = usePortraits();
  const p = name ? all[name] : undefined;
  const cls = small ? 'portrait small' : 'portrait';
  if (!p) {
    if (name && role) {
      return <img className={`${cls} stand-in`} src={`${import.meta.env.BASE_URL}portraits/${genericPortrait(name, role)}`} alt={name} title={noTip ? undefined : `${name}\n${t('portrait.standIn')}`} loading="lazy" />;
    }
    const initials = name
      .split(/\s+/)
      .filter((w) => /^[A-ZÀ-Ž]/.test(w))
      .slice(0, 2)
      .map((w) => w[0])
      .join('');
    return (
      <span className={`${cls} blank`} aria-hidden="true" title={noTip ? undefined : name}>
        {initials}
      </span>
    );
  }
  const src = `${import.meta.env.BASE_URL}portraits/${small ? 'small/' : ''}${p.file}`;
  const credit = t('portrait.credit', { author: p.author || t('portrait.unknownAuthor'), licence: p.licence, year: p.year || '?' });
  return <img className={cls} src={src} alt={name} title={noTip ? undefined : `${name}\n${credit}`} loading="lazy" />;
}
