import type { ReactNode } from 'react';
import { brief3Url } from './brief3';

/** An icon of art brief 3 by ID, or the fallback (nothing, by default) while it has not been made. */
export function Brief3Icon({ id, big = false, fallback = null }: { id: string; big?: boolean; fallback?: ReactNode }) {
  const url = brief3Url(id);
  if (!url) return <>{fallback}</>;
  return <img className={`art-icon${big ? ' big' : ''}`} src={url} alt="" aria-hidden="true" loading="lazy" />;
}
