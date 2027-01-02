import React, {
  ReactNode,
  RefObject,
  useEffect,
  useRef,
  useState,
} from 'react';

/**
 * Phones: Mapbox's logo and info button sit in the bottom corners, over a sheet, and take the taps
 * meant for it. The styles lift them (and the loading bar) by the height this keeps.
 */
export function useSheetHeight(ref: RefObject<HTMLDivElement | null>) {
  const [sheet, setSheet] = useState<HTMLDivElement | null>(null);
  // a panel can have nothing to show at first: look again after every render
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setSheet(ref.current));
  useEffect(() => {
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
  }, [sheet]);
}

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
  useSheetHeight(ref);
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
