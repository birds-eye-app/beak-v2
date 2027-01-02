import React, { ReactNode, useEffect, useRef } from 'react';

/**
 * The panel of a list: on the right of a wide screen, where it is always open, and along the
 * bottom of a phone, where it folds down to one line so that the map has the screen.
 */
export function PhoneSheet({
  summary,
  open,
  onToggle,
  className = '',
  children,
}: {
  /** the one line a folded sheet shows */
  summary: ReactNode;
  open: boolean;
  onToggle: () => void;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // Phones: Mapbox's logo and info button sit in the bottom corners, over the sheet, and take the
  // taps meant for it. The styles lift them (and the loading bar) by this much.
  useEffect(() => {
    const sheet = ref.current;
    const root = sheet?.parentElement;
    if (!sheet || !root) return;
    const observer = new window.ResizeObserver(() =>
      root.style.setProperty('--sheet-height', `${sheet.offsetHeight}px`)
    );
    observer.observe(sheet);
    return () => {
      observer.disconnect();
      root.style.removeProperty('--sheet-height');
    };
  }, []);
  return (
    <div
      ref={ref}
      className={`right-species-bar phone-sheet ${className}${open ? '' : ' folded'}`}
    >
      <button
        type="button"
        className="phone-sheet-toggle mobile-only"
        aria-expanded={open}
        onClick={onToggle}
      >
        <span className="phone-sheet-summary">{summary}</span>
        <span aria-hidden="true">{open ? '▾ Map' : '▴ List'}</span>
      </button>
      <div className="phone-sheet-body">{children}</div>
    </div>
  );
}
