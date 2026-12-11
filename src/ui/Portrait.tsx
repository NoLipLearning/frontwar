import { useEffect, useState } from 'react';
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

/**
 * A real person's portrait from an archive photo, or a plain name card when there is none.
 * The tooltip names the photo's author and licence.
 */
export function Portrait({ name, small = false }: { name: string; small?: boolean }) {
  const all = usePortraits();
  const p = name ? all[name] : undefined;
  const cls = small ? 'portrait small' : 'portrait';
  if (!p) {
    const initials = name
      .split(/\s+/)
      .filter((w) => /^[A-ZÀ-Ž]/.test(w))
      .slice(0, 2)
      .map((w) => w[0])
      .join('');
    return (
      <span className={`${cls} blank`} aria-hidden="true">
        {initials}
      </span>
    );
  }
  const src = `${import.meta.env.BASE_URL}portraits/${small ? 'small/' : ''}${p.file}`;
  const credit = t('portrait.credit', { author: p.author || t('portrait.unknownAuthor'), licence: p.licence, year: p.year || '?' });
  return <img className={cls} src={src} alt={name} title={`${name}\n${credit}`} loading="lazy" />;
}
