import type { ReactNode } from 'react';
import { effectiveSkin, skinFolder, useSettings } from './settings';

/** The icon file names of a skin pack are `icon-<name>.png`; the names are listed in tools/art/ui-spec.json. */
export function SkinIcon({ name }: { name: string }) {
  const skin = effectiveSkin(useSettings());
  if (skin === 'plain') return null;
  return <img className="skin-icon" src={`${skinFolder(skin)}icon-${name}.png`} alt="" aria-hidden="true" draggable={false} />;
}

/**
 * A button's contents: with a skin on, the icon (the words stay in the page, visually hidden, as the
 * button's name); with the plain look, the words alone. `keep` is shown beside the icon in both
 * (a count or a badge).
 */
export function IconLabel({ icon, children, keep }: { icon: string; children: ReactNode; keep?: ReactNode }) {
  const skinned = effectiveSkin(useSettings()) !== 'plain';
  return (
    <>
      <SkinIcon name={icon} />
      <span className={skinned ? 'skin-text' : undefined}>{children}</span>
      {keep}
    </>
  );
}
