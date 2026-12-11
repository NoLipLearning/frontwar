import type { ReactNode } from 'react';
import { effectiveSkin, skinFolder, useSettings } from './settings';

/**
 * Icons the layout asks for that the skin packs do not draw yet, each shown with the nearest picture
 * a pack already has. Delete a line here once tools/art/ui-spec.json lists that icon.
 */
const STAND_INS: Record<string, string> = {
  'screen-politics': 'mode-political', 'screen-diplomacy': 'mode-diplomacy', 'screen-trade': 'mode-resources',
  'screen-construction': 'mode-infrastructure', 'screen-production': 'mode-industry', 'screen-recruit': 'mode-people',
  'screen-command': 'war-room', 'screen-navy': 'mode-naval', 'screen-air': 'mode-air', 'screen-intel': 'mode-intel', menu: 'load',
};

/** The icon file names of a skin pack are `icon-<name>.png`; the names are listed in tools/art/ui-spec.json. */
export function SkinIcon({ name }: { name: string }) {
  const skin = effectiveSkin(useSettings());
  if (skin === 'plain') return null;
  return <img className="skin-icon" src={`${skinFolder(skin)}icon-${STAND_INS[name] ?? name}.png`} alt="" aria-hidden="true" draggable={false} />;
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
