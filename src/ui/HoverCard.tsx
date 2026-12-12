import { useEffect, useLayoutEffect, useRef, useState } from 'react';

export interface Tip { text: string; x: number; y: number }

/** Sentences of an explanation, one per line, so a long cause list reads as a list. */
export function tipLines(text: string): string[] {
  return text.split(/\n|(?<=[.!?]) +(?=[A-Z0-9+−-])/).map((s) => s.trim()).filter(Boolean);
}

/** A line of a card. "Cause: +2%" lines get the figure on the right, green when it adds and red when it takes away. */
function Line({ text }: { text: string }) {
  // "Name<tab>value": a row with its value on the right, whatever the value is.
  if (text.includes('\t')) {
    const [name, value = ''] = text.split('\t');
    return <p className="hover-cause"><span>{name}</span><b className={/^\+\d/.test(value) ? 'good' : /^[\u2212-]\d/.test(value) ? 'bad' : 'plain'}>{value}</b></p>;
  }
  const cause = /^(.{1,60}): ([+\u2212-]?\d[\d.,]*\s?[%a-z]{0,6})$/.exec(text);
  if (cause) {
    const value = cause[2]!;
    return <p className="hover-cause"><span>{cause[1]}</span><b className={value.startsWith('+') ? 'good' : /^[\u2212-]/.test(value) ? 'bad' : ''}>{value}</b></p>;
  }
  const parts = text.split(/([+\u2212-]?\d[\d.,]*\s?%?)/);
  return <p>{parts.map((part, i) => (i % 2 === 1 ? <b key={i}>{part}</b> : part))}</p>;
}

/**
 * The game's own hover cards, for the whole interface. Any element with a `title` gets a card in
 * the game's look in place of the browser's grey hint: the title is moved to `data-tip` the first
 * time the pointer or the keyboard reaches it, so panels go on writing plain `title`s.
 * Mounted once, in App.
 */
export function HoverCards() {
  const [tip, setTip] = useState<Tip | null>(null);

  useEffect(() => {
    let timer = 0;
    let current: Element | null = null;
    const hide = () => { window.clearTimeout(timer); current = null; setTip(null); };
    const textOf = (el: Element) => {
      const title = el.getAttribute('title');
      if (title !== null) {
        el.removeAttribute('title');
        if (title) {
          el.setAttribute('data-tip', title);
          // The title was the element's only name for a screen reader where it has no words of its own.
          if (!el.hasAttribute('aria-label') && !el.textContent?.trim()) el.setAttribute('aria-label', title);
        } else el.removeAttribute('data-tip');
      }
      return el.getAttribute('data-tip') ?? '';
    };
    const reach = (target: EventTarget | null, x: number, y: number, wait: number) => {
      const el = target instanceof Element ? target.closest('[title], [data-tip]') : null;
      if (!el) { if (current) hide(); return; }
      const text = textOf(el);
      if (el === current) return;
      window.clearTimeout(timer);
      current = el;
      setTip(null);
      if (!text) return;
      timer = window.setTimeout(() => setTip({ text, x, y }), wait);
    };
    const over = (e: MouseEvent) => reach(e.target, e.clientX, e.clientY, 250);
    const focus = (e: FocusEvent) => {
      if (!(e.target instanceof Element) || !e.target.matches(':focus-visible')) return;
      const r = e.target.getBoundingClientRect();
      reach(e.target, r.left, r.bottom - 12, 400);
    };
    document.addEventListener('mouseover', over);
    document.addEventListener('focusin', focus);
    document.addEventListener('focusout', hide);
    document.addEventListener('mousedown', hide);
    document.addEventListener('keydown', hide);
    document.addEventListener('scroll', hide, true);
    document.addEventListener('mouseleave', hide);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('mouseover', over);
      document.removeEventListener('focusin', focus);
      document.removeEventListener('focusout', hide);
      document.removeEventListener('mousedown', hide);
      document.removeEventListener('keydown', hide);
      document.removeEventListener('scroll', hide, true);
      document.removeEventListener('mouseleave', hide);
    };
  }, []);

  return <HoverCardBox tip={tip} />;
}

/**
 * One hover card at a place on the screen. A line "# Name" is a heading, and a line "Name<tab>value"
 * a row with its value on the right.
 * The map uses this directly for the state, formations or fleet under the pointer.
 */
export function HoverCardBox({ tip, testid = 'hover-card' }: { tip: Tip | null; testid?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  // Keep the card on the screen: below and right of the pointer, flipped where there is no room.
  useLayoutEffect(() => {
    if (!tip || !box.current) { setPlace(null); return; }
    const r = box.current.getBoundingClientRect();
    const left = tip.x + 16 + r.width > window.innerWidth - 8 ? Math.max(8, tip.x - 12 - r.width) : tip.x + 16;
    const top = tip.y + 20 + r.height > window.innerHeight - 8 ? Math.max(8, tip.y - 12 - r.height) : tip.y + 20;
    setPlace({ left, top });
  }, [tip]);

  if (!tip) return null;
  const lines = tip.text.split('\n').map((s) => s.trim()).filter(Boolean).flatMap((row) => (row.startsWith('# ') || row.includes('\t') ? [row] : tipLines(row)));
  // A long card (a busy state, a crowded province) reads in two columns rather than running off the screen.
  return (
    <div ref={box} className={lines.length > 16 ? 'hover-card two-col' : 'hover-card'} role="tooltip" data-testid={testid} style={place ? { left: place.left, top: place.top } : { left: 0, top: 0, visibility: 'hidden' }}>
      {lines.map((line, i) => (
        line.startsWith('# ') ? <p key={i} className="hover-head">{line.slice(2)}</p> : <Line key={i} text={line} />
      ))}
    </div>
  );
}
