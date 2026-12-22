// State for the "Find a species" layer: which region / species / month is chosen, the data for
// it, and keeping the map, the side panel and the address bar in step with each other.
import { Map } from 'mapbox-gl';
import {
  MutableRefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { SpeciesPanelProps } from './SpeciesPanel';
import {
  setSpeciesData,
  setSpeciesHighlight,
  SpeciesLayerController,
} from './speciesLayer';
import {
  buildSpeciesLink,
  cellId,
  fetchSpeciesCells,
  fetchSpeciesMapMeta,
  fetchSpeciesOptions,
  parseSpeciesLink,
  Period,
  SpeciesCell,
  SpeciesCellsResponse,
  SpeciesMapRegion,
  SpeciesOption,
} from './speciesMap';

const DEFAULT_REGION = 'PR';
const RETRY_DELAYS_MS = [2000, 4000, 8000, 16000];
const UNAVAILABLE =
  'The species map is not available right now. Please try again in a little while.';

export type CellLookup = (
  id: string
) => { cell: SpeciesCell; response: SpeciesCellsResponse } | undefined;

// Keep the region clear of the controls drawn over the map: the species panel sits on the right
// on a wide screen and along the bottom on a phone, where the layer picker also covers the top.
function framePadding() {
  const edge = 24;
  const height = (selector: string) =>
    document.querySelector<HTMLElement>(selector)?.offsetHeight ?? 0;
  if (window.innerWidth < 768) {
    const usable = window.innerHeight - 2 * edge - 80;
    const top = Math.min(height('.topBar'), usable / 2);
    const bottom = Math.min(height('.species-panel'), usable - top);
    return { top: top + edge, bottom: bottom + edge, left: edge, right: edge };
  }
  return { top: edge, bottom: edge, left: edge, right: 300 + 2 * edge };
}

export function useSpeciesLayer({
  mapRef,
  controllerRef,
  mapLoaded,
  active,
}: {
  mapRef: MutableRefObject<Map | undefined>;
  controllerRef: MutableRefObject<SpeciesLayerController | undefined>;
  mapLoaded: boolean;
  active: boolean;
}) {
  // what the address bar asked for when the page opened (a shared link)
  const link = useMemo(() => parseSpeciesLink(window.location.search), []);
  const [region, setRegion] = useState<SpeciesMapRegion | null | undefined>(
    undefined
  );
  const [regions, setRegions] = useState<SpeciesMapRegion[]>([]);
  const [options, setOptions] = useState<SpeciesOption[]>([]);
  const [selected, setSelected] = useState<SpeciesOption | null>(null);
  const [month, setMonth] = useState(link.month);
  const [period, setPeriod] = useState<Period | 'auto'>(link.period);
  const [data, setData] = useState<SpeciesCellsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hoveredCellId, setHoveredCellId] = useState<string | null>(null);

  // the map's hover / click handlers look squares up here, whatever data is current
  const lookupRef = useRef<Record<string, SpeciesCell>>({});
  const dataRef = useRef<SpeciesCellsResponse | null>(null);
  const getCell: CellLookup = useCallback((id) => {
    const cell = lookupRef.current[id];
    return cell && dataRef.current
      ? { cell, response: dataRef.current }
      : undefined;
  }, []);

  // Region + species list: fetched the first time the layer is shown.
  const wanted = active && region === undefined;
  useEffect(() => {
    if (!wanted) return;
    let cancelled = false;
    (async () => {
      // The backend restarts on every deploy and takes a minute to come back: keep trying for
      // about half a minute before saying the map is unavailable.
      for (let attempt = 0; ; attempt++) {
        try {
          await load();
          return;
        } catch (e) {
          if (cancelled) return;
          if (attempt < RETRY_DELAYS_MS.length) {
            await new Promise((r) => setTimeout(r, RETRY_DELAYS_MS[attempt]));
            if (cancelled) return;
            continue;
          }
          console.error('Species map unavailable:', e);
          setError(UNAVAILABLE);
          setRegion(null);
          return;
        }
      }
    })();
    async function load() {
      {
        const meta = await fetchSpeciesMapMeta();
        const all = meta.regions ?? [];
        const found =
          all.find((r) => r.code === (link.region ?? DEFAULT_REGION)) ?? all[0];
        if (!meta.ready || !found) throw new Error('no species map regions');
        const species = await fetchSpeciesOptions(found.code);
        if (cancelled) return;
        setRegions(all);
        setOptions(species);
        setSelected(species.find((s) => s.code === link.species) ?? null);
        setError(null);
        setRegion(found);
      }
    }
    return () => {
      cancelled = true;
    };
  }, [wanted, link]);

  // The squares for the current selection.
  useEffect(() => {
    if (!region || !selected) {
      setData(null);
      setError(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchSpeciesCells(region.code, selected.code, month, period)
      .then((response) => {
        if (!cancelled) setData(response);
      })
      .catch((e) => {
        console.error('Species cells failed:', e);
        if (cancelled) return;
        setData(null);
        setError('Could not load this species. Please try again.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [region, selected, month, period]);

  // Data -> map. Also runs when the map is (re)created, so a new map gets the current data.
  useEffect(() => {
    dataRef.current = data;
    lookupRef.current = Object.fromEntries(
      (data?.cells ?? []).map((cell) => [cellId(cell), cell])
    );
    if (!mapLoaded || !mapRef.current) return;
    controllerRef.current?.clear();
    setSpeciesData(mapRef.current, data);
  }, [data, mapLoaded, mapRef, controllerRef]);

  // Frame the region once per map (and again when the region changes) while the layer is shown.
  const framedRef = useRef<Map | undefined>(undefined);
  const framedRegionRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    const map = mapRef.current;
    if (!active || !mapLoaded || !map || !region) return;
    if (framedRef.current === map && framedRegionRef.current === region.code)
      return;
    framedRef.current = map;
    framedRegionRef.current = region.code;
    const [west, south, east, north] = region.bbox;
    map.fitBounds(
      [
        [west, south],
        [east, north],
      ],
      { padding: framePadding(), duration: 0 }
    );
  }, [active, mapLoaded, region, mapRef]);

  useEffect(() => {
    if (mapLoaded && mapRef.current) {
      setSpeciesHighlight(mapRef.current, hoveredCellId);
    }
  }, [hoveredCellId, mapLoaded, mapRef]);

  // Leaving the layer closes its cards.
  useEffect(() => {
    if (!active) controllerRef.current?.clear();
  }, [active, controllerRef]);

  // Keep the address bar a shareable link to what is on screen.
  useEffect(() => {
    if (region === undefined) return; // not loaded yet: leave an incoming link alone
    const search = active
      ? buildSpeciesLink({
          region: region?.code ?? null,
          species: selected?.code ?? null,
          month,
          period,
        })
      : '';
    if (search !== window.location.search) {
      window.history.replaceState(
        null,
        '',
        `${window.location.pathname}${search}${window.location.hash}`
      );
    }
  }, [active, region, selected, month, period]);

  // Another region: its own species list. The chosen species carries over when it occurs there.
  const changeRegion = useCallback(
    async (code: string) => {
      const next = regions.find((r) => r.code === code);
      if (!next || next.code === region?.code) return;
      try {
        const species = await fetchSpeciesOptions(next.code);
        setOptions(species);
        setSelected(
          (current) => species.find((s) => s.code === current?.code) ?? null
        );
        setPeriod('auto');
        setRegion(next);
      } catch (e) {
        console.error('Species list failed:', e);
        setError('Could not load that region. Please try again.');
      }
    },
    [regions, region]
  );

  const panelProps: SpeciesPanelProps = {
    region,
    regions,
    onRegion: changeRegion,
    onRetry: () => {
      setError(null);
      setRegion(undefined); // back to loading: the fetch effect runs again
    },
    options,
    selected,
    onSelect: (species) => {
      setSelected(species);
      // a new species starts from its own default time of day
      setPeriod('auto');
    },
    month,
    onMonth: setMonth,
    period,
    onPeriod: setPeriod,
    data,
    loading,
    error,
    hoveredCellId,
    onHoverCell: (cell) => setHoveredCellId(cell ? cellId(cell) : null),
    onClickCell: (cell) => {
      if (data) controllerRef.current?.open(cell, data);
    },
  };

  return { panelProps, getCell, hasLink: link.species !== null };
}
