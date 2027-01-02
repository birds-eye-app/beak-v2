// "Find a species" for whatever the map shows, across regions: the birds to choose from, how often
// the chosen one is found around here, and its hotspots and squares.
//
// What is drawn is asked for well past the edges of the screen, so most moves need nothing new, and
// the next part is fetched while the map is still inside the last one. What is on the map stays
// there until its replacement has arrived.
import { useEffect, useRef, useState } from 'react';
import {
  Bounds,
  boundsContain,
  fetchViewCells,
  fetchViewHotspots,
  fetchViewSpecies,
  growBounds,
  MapScale,
  MAX_HOTSPOTS,
  Period,
  SpeciesCellsResponse,
  SpeciesHotspotsResponse,
  SpeciesOption,
} from './speciesMap';

/** How much further than the screen to ask for on each side, in screens. */
const pastTheEdge = (zoom: number) => (zoom >= 9 ? 1.25 : 0.5);
/** Closer to the edge of what is loaded than this, the next part is fetched ahead of time. */
const nearTheEdge = (zoom: number) => (zoom >= 9 ? 0.5 : 0.2);
const KEPT_PARTS = 8;

type Part<T> = {
  of: string;
  bounds: Bounds;
  zoom: number;
  /** not everything in `bounds`: zoomed in from here there is more to get */
  capped: boolean;
  value: T;
};

/** The part that answers for `screen`, if one of those at hand does; the newest first. */
export function partFor<T>(
  parts: Part<T>[],
  of: string,
  screen: Bounds,
  zoom: number
): Part<T> | undefined {
  return parts.find(
    (p) =>
      p.of === of &&
      boundsContain(p.bounds, screen) &&
      (!p.capped || zoom <= p.zoom)
  );
}

/**
 * Something the backend answers per piece of the map. `of` says what is asked for (null: nothing);
 * the last answer stays while the next one loads, unless it was about another `subject`.
 */
function useParts<T extends { bounds?: Bounds | null }>({
  of,
  subject,
  screen,
  zoom,
  fetchPart,
  isCapped,
}: {
  of: string | null;
  subject: string | null;
  screen: Bounds | null;
  zoom: number;
  fetchPart: (bounds: Bounds) => Promise<T>;
  isCapped?: (value: T) => boolean;
}) {
  const partsRef = useRef<Part<T>[]>([]);
  const fetchRef = useRef({ fetchPart, isCapped });
  fetchRef.current = { fetchPart, isCapped };
  const [shown, setShown] = useState<{ subject: string; value: T } | null>(
    null
  );
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
    if (!of || !subject || !screen) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    const load = async () => {
      const asked = growBounds(screen, pastTheEdge(zoom));
      const value = await fetchRef.current.fetchPart(asked);
      const bounds = value.bounds ?? asked; // it is widened to whole blocks
      const capped = !!fetchRef.current.isCapped?.(value);
      const part = { of, bounds, zoom, capped, value };
      partsRef.current = [part, ...partsRef.current].slice(0, KEPT_PARTS);
      return value;
    };
    const have = partFor(partsRef.current, of, screen, zoom);
    if (have) {
      setLoading(false);
      setShown({ subject, value: have.value });
      const wider = growBounds(screen, nearTheEdge(zoom));
      if (!partFor(partsRef.current, of, wider, zoom)) {
        load().catch(() => undefined); // it is asked for again once it is needed
      }
      return;
    }
    setLoading(true);
    load()
      .then((value) => {
        if (!cancelled) setShown({ subject, value });
      })
      .catch((e) => {
        console.error('This part of the map failed:', e);
        if (!cancelled) setFailed(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [of, subject, screen, zoom]);
  return {
    value: of && shown?.subject === subject ? shown.value : null,
    loading,
    failed,
  };
}

/** The latest answer to a question about exactly what is on screen. */
function useAnswer<T>(
  ask: string | null,
  subject: string | null,
  fetchAnswer: () => Promise<T>
) {
  const fetchRef = useRef(fetchAnswer);
  fetchRef.current = fetchAnswer;
  const [shown, setShown] = useState<{
    ask: string;
    subject: string;
    value: T;
  } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
    if (!ask || !subject) return;
    let cancelled = false;
    fetchRef
      .current()
      .then((value) => {
        if (!cancelled) setShown({ ask, subject, value });
      })
      .catch((e) => {
        console.error('Nothing for this view:', e);
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [ask, subject]);
  return {
    value: shown && shown.subject === subject ? shown.value : null,
    /** the answer is about what is on screen now, not about the last place */
    current: !!shown && shown.ask === ask,
    failed,
  };
}

export function useSpeciesView({
  on,
  species,
  month,
  period,
  screen,
  view,
  zoom,
  scale,
  squares,
  pins,
}: {
  on: boolean;
  species: string | null;
  month: number;
  period: Period;
  /** everything on the map, also what is under the controls */
  screen: Bounds | null;
  /** the part of it that can be seen */
  view: Bounds | null;
  zoom: number;
  scale: MapScale;
  /** whether the map shows squares, and whether it has pins */
  squares: boolean;
  pins: boolean;
}) {
  const at = on && view ? view.map((v) => v.toFixed(2)).join(',') : null;
  const menu = useAnswer(at, 'menu', () => fetchViewSpecies(view!));

  const subject = on && species ? [species, month, period].join('/') : null;
  const totals = useAnswer(at && subject && `${subject}/${at}`, subject, () =>
    fetchViewCells(view!, species!, month, period, scale, false)
  );
  const drawn = useParts<SpeciesCellsResponse>({
    of: subject && squares ? `${subject}/${scale}` : null,
    subject,
    screen,
    zoom,
    fetchPart: (bounds) =>
      fetchViewCells(bounds, species!, month, period, scale),
    // asked for 2 km squares and got bigger ones
    isCapped: (r) => (r.scale ?? 1) > scale,
  });
  const hotspots = useParts<SpeciesHotspotsResponse>({
    of: subject && pins ? subject : null,
    subject,
    screen,
    zoom,
    fetchPart: (bounds) => fetchViewHotspots(bounds, species!, month, period),
    isCapped: (r) => r.hotspots.length >= MAX_HOTSPOTS,
  });

  return {
    /** the regions on the map and their birds; null until known */
    menu: menu.value as { regions: string[]; species: SpeciesOption[] } | null,
    menuCurrent: menu.current,
    /** how often it is found in what is on screen, and when */
    totals: totals.value,
    drawn: drawn.value,
    hotspots: hotspots.value,
    hotspotsFailed: hotspots.failed,
    loading: drawn.loading || hotspots.loading,
    failed: totals.failed || drawn.failed,
  };
}
