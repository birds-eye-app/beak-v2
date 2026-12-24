// cspell:ignore moveend unproject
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
  setSpeciesHotspots,
  setSpeciesHighlight,
  SpeciesLayerController,
} from './speciesLayer';
import {
  Bounds,
  buildSpeciesLink,
  cellId,
  cellsInView,
  darkestShare,
  foundBounds,
  MapScale,
  scaleForZoom,
  fetchSpeciesCells,
  fetchSpeciesHotspots,
  fetchSpeciesMapMeta,
  fetchSpeciesOptions,
  fetchSpeciesPlace,
  parseSpeciesLink,
  Period,
  placeReachKm,
  SpeciesCell,
  SpeciesCellsResponse,
  SpeciesHotspot,
  SpeciesMapRegion,
  SpeciesOption,
  SpeciesPlace,
} from './speciesMap';

const DEFAULT_REGION = 'PR';
const COUNTY_ZOOM = 8; // the place line names the county from here in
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

/** What the map shows, without the strips the controls cover. */
function clearBounds(map: Map): Bounds {
  const { clientWidth: width, clientHeight: height } = map.getContainer();
  const pad = framePadding();
  const nw = map.unproject([pad.left, pad.top]);
  const se = map.unproject([width - pad.right, height - pad.bottom]);
  return [nw.lng, se.lat, se.lng, nw.lat];
}

/**
 * Where a new map opened: at a place that means something to the user (home, a linked position),
 * where the map it replaces was (adding an export rebuilds the map), or neither.
 */
export type MapStart = 'place' | 'kept' | 'default';

export function useSpeciesLayer({
  mapRef,
  controllerRef,
  mapLoaded,
  active,
  mapStartRef,
}: {
  mapRef: MutableRefObject<Map | undefined>;
  controllerRef: MutableRefObject<SpeciesLayerController | undefined>;
  mapLoaded: boolean;
  active: boolean;
  /** set whenever a map is created */
  mapStartRef: MutableRefObject<MapStart | undefined>;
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

  // How far out the map is decides how big its squares are.
  const [scale, setScale] = useState<MapScale>(1);
  useEffect(() => {
    const map = mapRef.current;
    if (!mapLoaded || !map) return;
    const update = () => setScale(scaleForZoom(map.getZoom()));
    update();
    map.on('zoomend', update);
    return () => {
      map.off('zoomend', update);
    };
  }, [mapLoaded, mapRef]);

  // What the map draws: `data` itself when zoomed in, else the same selection in bigger squares.
  // The list and the totals always come from `data`.
  const [mapData, setMapData] = useState<SpeciesCellsResponse | null>(null);
  const widerRef = useRef(
    new WeakMap<object, Record<number, SpeciesCellsResponse>>()
  );
  useEffect(() => {
    if (!data || scale === 1) {
      setMapData(data);
      return;
    }
    const cache = widerRef.current.get(data) ?? {};
    widerRef.current.set(data, cache);
    if (cache[scale]) {
      setMapData(cache[scale]);
      return;
    }
    let cancelled = false;
    fetchSpeciesCells(
      data.region,
      data.species.code,
      data.month,
      data.period,
      scale
    )
      .then((wider) => {
        cache[scale] = wider;
        if (!cancelled) setMapData(wider);
      })
      .catch((e) => {
        // the 2 km squares are still a correct map, only a hard one to read from here
        console.error('Wider squares failed:', e);
        if (!cancelled) setMapData(data);
      });
    return () => {
      cancelled = true;
    };
  }, [data, scale]);

  const darkest = useMemo(
    () => (mapData ? darkestShare(mapData) : 1),
    [mapData]
  );

  // Data -> map. Also runs when the map is (re)created, so a new map gets the current data.
  // Cards are closed when the selection changes, not when only the size of the squares does:
  // picking a place from the list zooms in, and its card has to survive that.
  const shownSelectionRef = useRef<SpeciesCellsResponse | null>(null);
  useEffect(() => {
    dataRef.current = mapData;
    lookupRef.current = Object.fromEntries(
      (mapData?.cells ?? []).map((cell) => [cellId(cell), cell])
    );
    if (!mapLoaded || !mapRef.current) return;
    if (shownSelectionRef.current !== data) controllerRef.current?.clear();
    shownSelectionRef.current = data;
    setSpeciesData(mapRef.current, mapData);
  }, [mapData, data, mapLoaded, mapRef, controllerRef]);

  const framedRef = useRef<Map | undefined>(undefined);
  const framedRegionRef = useRef<string | undefined>(undefined);

  // Whether the map is where the user put it: by dragging or zooming, or by asking for a place
  // (search, home, current location). Moves the page makes itself, to frame a region or a
  // species or to open a square from the list, are not that. Tracked on every layer, so a place
  // searched for on another layer is still the place when this one is opened.
  const placedRef = useRef(false);
  const followRef = useRef(false); // a move by the user that the region has not caught up with
  // the part of the map the user is looking at; null while it is a frame the page chose
  const [view, setView] = useState<Bounds | null>(null);
  useEffect(() => {
    const map = mapRef.current;
    if (!mapLoaded || !map) return;
    const place = () => {
      placedRef.current = true;
      followRef.current = true;
      setView(clearBounds(map));
    };
    if (mapStartRef.current === 'place') place();
    const onMove = (e: { originalEvent?: unknown; toPlace?: boolean }) => {
      if (e.originalEvent || e.toPlace) place();
    };
    map.on('moveend', onMove);
    return () => {
      map.off('moveend', onMove);
    };
  }, [mapLoaded, mapRef, mapStartRef]);
  const isPlaced = useCallback(() => placedRef.current, []);
  const pageFramed = () => {
    placedRef.current = false;
    followRef.current = false;
    setView(null);
  };

  // Frame the region once per map (and again when the region changes) while the layer is shown.
  useEffect(() => {
    const map = mapRef.current;
    if (!active || !mapLoaded || !map || !region) return;
    if (framedRef.current === map && framedRegionRef.current === region.code)
      return;
    const opening = framedRegionRef.current === undefined;
    const rebuilt = !opening && framedRef.current !== map;
    const sameRegion = framedRegionRef.current === region.code;
    framedRef.current = map;
    framedRegionRef.current = region.code;
    // already somewhere the user chose: stay, and let the region follow the map instead
    if (opening && followRef.current && !link.region) return;
    // a rebuilt map is where the last one was, or at home: neither is a reason to zoom out
    if (
      rebuilt &&
      sameRegion &&
      (mapStartRef.current === 'kept' || placedRef.current)
    )
      return;
    pageFramed();
    const [west, south, east, north] = region.bbox;
    map.fitBounds(
      [
        [west, south],
        [east, north],
      ],
      { padding: framePadding(), duration: 0 }
    );
  }, [active, mapLoaded, region, mapRef, mapStartRef, link]);

  // Hotspot pins for the selection: asked for the first time the map is zoomed in far enough to
  // show them, kept for as long as the selection is. No pins is a fine answer (a backend without
  // hotspot tables, or a failed request): the squares are the whole picture on their own.
  const [hotspots, setHotspots] = useState<SpeciesHotspot[]>([]);
  const pinsFor = useRef<SpeciesCellsResponse | null>(null);
  useEffect(() => {
    if (!data) {
      pinsFor.current = null;
      setHotspots([]);
      return;
    }
    if (scale !== 1 || pinsFor.current === data) return;
    pinsFor.current = data;
    setHotspots([]);
    fetchSpeciesHotspots(
      data.region,
      data.species.code,
      data.month,
      data.period
    )
      .then((response) => {
        if (pinsFor.current === data) setHotspots(response.hotspots ?? []);
      })
      .catch((e) => console.warn('No hotspot pins:', e));
  }, [data, scale]);
  useEffect(() => {
    if (!mapLoaded || !mapRef.current) return;
    setSpeciesHotspots(
      mapRef.current,
      hotspots,
      data?.species.name,
      data?.period
    );
  }, [hotspots, data, mapLoaded, mapRef]);

  // Frame where the species is found, once per species, unless it is found in the place the user
  // is looking at: a coastal bird in a whole state is a few specks otherwise. Changing the month or the time of day keeps the view the user has.
  const framedSpeciesRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    const map = mapRef.current;
    if (!active || !mapLoaded || !map || !data) return;
    const key = `${data.region}/${data.species.code}`;
    if (framedSpeciesRef.current === key) return;
    framedSpeciesRef.current = key;
    // Someone looking at Oaxaca wants the bird around Oaxaca: stay when it is found there.
    if (
      placedRef.current &&
      map.getZoom() >= COUNTY_ZOOM &&
      cellsInView(data, clearBounds(map)).some((cell) => cell.found > 0)
    ) {
      return;
    }
    const bounds = foundBounds(data);
    if (!bounds) return;
    pageFramed();
    const [west, south, east, north] = bounds;
    map.fitBounds(
      [
        [west, south],
        [east, north],
      ],
      { padding: framePadding(), maxZoom: 11, duration: 600 }
    );
  }, [active, mapLoaded, data, mapRef]);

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
    if (!active) return; // another layer is showing: its link is not ours to overwrite
    const search = buildSpeciesLink({
      region: region?.code ?? null,
      species: selected?.code ?? null,
      month,
      period,
    });
    if (search !== window.location.search) {
      window.history.replaceState(
        null,
        '',
        `${window.location.pathname}${search}${window.location.hash}`
      );
    }
  }, [active, region, selected, month, period]);

  // Another region: its own species list. The chosen species carries over when it occurs there.
  // `frame` is false when the region changed because the user moved the map into it: the map is
  // already where they want it, so nothing may move it.
  const changeRegion = useCallback(
    async (code: string, frame = true) => {
      const next = regions.find((r) => r.code === code);
      if (!next || next.code === region?.code) return;
      try {
        const species = await fetchSpeciesOptions(next.code);
        const kept = species.find((s) => s.code === selected?.code) ?? null;
        if (!frame) {
          framedRegionRef.current = next.code;
          if (kept) framedSpeciesRef.current = `${next.code}/${kept.code}`;
        }
        setOptions(species);
        setSelected(kept);
        setPeriod('auto');
        setRegion(next);
      } catch (e) {
        console.error('Species list failed:', e);
        setError('Could not load that region. Please try again.');
      }
    },
    [regions, region, selected]
  );

  // The region follows the map. Where the map is centred is looked up after every move, for the
  // "Kings · New York · United States" line; when the USER moved it into another mapped region,
  // or asked for a place in one, that region takes over. Moves the page makes itself (framing a
  // region or a species) never switch region: the centre of a frame can lie outside an oddly shaped region.
  const [place, setPlace] = useState<SpeciesPlace | null>(null);
  useEffect(() => {
    const map = mapRef.current;
    if (!active || !mapLoaded || !map || !region) return;
    let cancelled = false;
    let timer: number | undefined;
    let latest = 0;
    const look = () => {
      const follow = followRef.current;
      followRef.current = false;
      const id = ++latest;
      // wrapped: a map dragged round the world reports longitudes past 180
      const centre = map.getCenter().wrap();
      fetchSpeciesPlace(
        centre.lat,
        centre.lng,
        placeReachKm(map.getZoom(), centre.lat)
      )
        .then((found) => {
          if (cancelled || id !== latest) return;
          // from far out the county under the exact centre is noise: name the region only
          setPlace(
            map.getZoom() < COUNTY_ZOOM ? { ...found, area: null } : found
          );
          if (follow && found.region && found.region !== region.code) {
            changeRegion(found.region, false);
          }
        })
        .catch((e) => {
          // an older backend, or offline: the map works as before, without the line
          console.warn('No place lookup:', e);
          if (!cancelled && id === latest) setPlace(null);
        });
    };
    const onMove = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(look, 350);
    };
    look();
    map.on('moveend', onMove);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      map.off('moveend', onMove);
    };
  }, [active, mapLoaded, region, mapRef, changeRegion]);

  const panelProps: SpeciesPanelProps = {
    region,
    regions,
    place,
    onRegion: (code) => changeRegion(code),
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
    darkest,
    view,
    loading,
    error,
    hoveredCellId,
    onHoverCell: (cell) => setHoveredCellId(cell ? cellId(cell) : null),
    onClickCell: (cell) => {
      if (data) controllerRef.current?.open(cell, data);
    },
  };

  return { panelProps, getCell, isPlaced, hasLink: link.species !== null };
}
