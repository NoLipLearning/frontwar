import { useEffect, useState, type RefObject } from 'react';
import { t } from './lang/en';

/**
 * Arrows at the edges of a box that scrolls sideways, shown only while there is more that way, so a tree that
 * runs off the screen says so. The box's parent must be positioned.
 */
export function ScrollArrows({ box }: { box: RefObject<HTMLDivElement | null> }) {
  const [at, setAt] = useState({ left: false, right: false, x0: 0, x1: 0, y: 0 });
  const measure = () => {
    const el = box.current;
    if (!el) return;
    const next = {
      left: el.scrollLeft > 4,
      right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4,
      x0: el.offsetLeft,
      x1: el.offsetLeft + el.clientWidth,
      y: el.offsetTop + el.clientHeight / 2,
    };
    setAt((now) => (now.left === next.left && now.right === next.right && now.x0 === next.x0 && now.x1 === next.x1 && now.y === next.y ? now : next));
  };
  // After every redraw: what is in the box changes with the tab shown.
  useEffect(measure);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.addEventListener('scroll', measure);
    window.addEventListener('resize', measure);
    return () => {
      el.removeEventListener('scroll', measure);
      window.removeEventListener('resize', measure);
    };
  });
  const move = (way: number) => box.current?.scrollBy({ left: way * box.current.clientWidth * 0.7, behavior: 'smooth' });
  return (
    <>
      {at.left && <button className="scroll-arrow" style={{ left: at.x0 + 4, top: at.y }} title={t('scroll.left')} aria-label={t('scroll.left')} data-testid="scroll-left" onClick={() => move(-1)}>‹</button>}
      {at.right && <button className="scroll-arrow" style={{ left: at.x1 - 40, top: at.y }} title={t('scroll.right')} aria-label={t('scroll.right')} data-testid="scroll-right" onClick={() => move(1)}>›</button>}
    </>
  );
}
