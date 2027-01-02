// cspell:ignore moveend unproject
// State for the "Find a species" layer: which region / species / month is chosen, the data for
// it, and keeping the map, the side panel and the address bar in step with each other.
//
// Unlocked, the map is in charge: what it shows is what the list, the numbers and the menu of
// species are about, across regions (useSpeciesView). Locked, they stay with one region wherever
// the map goes. A backend that cannot answer for a piece of the map gets the region under it.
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
  setSpeciesVisibility,
  SpeciesLayerController,
} from './speciesLayer';
import {
  areaAsRegion,
  codeAtLevel,
  findRegion,
  Level,
  levelOf,
  parentCode,
  RegionIndex,
} from './regionIndex';
import {
  Bounds,
  boundsContain,
  buildSpeciesLink,
  cellId,
  cellsInView,
  countryOf,
  foundBounds,
  MapScale,
  hotspotsInView,
  MAX_HOTSPOTS,
  pinDrawn,
  pinZooms,
  scaleForZoom,
  fetchSpeciesAreas,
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
  SpeciesHotspotsResponse,
  SpeciesMapRegion,
  SpeciesOption,
  SpeciesArea,
  SpeciesPlace,
  squaresShown,
  regionFrame,
  wrapBounds,
} from './speciesMap';
import { useSpeciesView } from './useSpeciesView';
import type { MapPosition } from './viewLink';

const DEFAULT_REGION = 'PR';
const NO_SPECIES: SpeciesOption[] = [];
const NO_REGIONS: RegionIndex = { regions: [], countries: [] };
const VIEW_DELAY_MS = 150; // after the map stops: a flick or a few clicks on + is one move
const COUNTY_ZOOM = 8; // the place line names the county from here in
const RETRY_DELAYS_MS = [2000, 4000, 8000, 16000];
const UNAVAILABLE =
  'The species map is not available right now. Please try again in a little while.';

const VIEW_FAILED =
  'Could not load this part of the map. Move it a little to try again.';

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

/** Everything on the map, also under the controls. */
function mapBounds(map: Map): Bounds {
  const b = map.getBounds();
  if (!b) return [-180, -90, 180, 90];
  return wrapBounds([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]);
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
  const [index, setIndex] = useState<RegionIndex>(NO_REGIONS);
  // a link to a region is a link to all of it: it opens locked
  const [locked, setLocked] = useState(link.region !== null);
  const [hasViews, setHasViews] = useState(false);
  const byView = hasViews && !locked;
  // the country, state or county the user chose last: a map that moves keeps to that level
  const levelRef = useRef<Level>('region');
  // the species the user is after. It stays chosen across a region without it.
  const wantedRef = useRef<{ code: string; name: string } | null>(null);
  const [missing, setMissing] = useState<string | null>(null);
  const [options, setOptions] = useState<SpeciesOption[]>([]);
  const [selected, setSelected] = useState<SpeciesOption | null>(null);
  const [month, setMonth] = useState(link.month);
  const [period, setPeriod] = useState<Period | 'auto'>(link.period);
  const [regionData, setData] = useState<SpeciesCellsResponse | null>(null);
  const [regionLoading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // the "Likely areas" squares at every zoom, instead of hotspots once zoomed in
  const [areas, setAreas] = useState(link.areas);
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  // the map's hover / click handlers look squares up here, whatever data is current
  const lookupRef = useRef<Record<string, SpeciesCell>>({});
  const dataRef = useRef<SpeciesCellsResponse | null>(null);
  const getCell: CellLookup = useCallback((id) => {
    const cell = lookupRef.current[id];
    return cell && dataRef.current
      ? { cell, response: dataRef.current }
      : undefined;
  }, []);

  // The states and counties inside each place, as asked for.
  const areasRef = useRef<Record<string, Promise<SpeciesArea[]>>>({});
  const areasOf = useCallback((code: string) => {
    areasRef.current[code] ??= fetchSpeciesAreas(code).catch((e) => {
      delete areasRef.current[code]; // ask again next time
      throw e;
    });
    return areasRef.current[code];
  }, []);
  /** A country, region, state or county by its code; null when there is no such place. */
  const findPlace = useCallback(
    async (from: RegionIndex, code: string) => {
      const whole = findRegion(from, code);
      if (whole) return whole;
      // a part: of the nearest place above it that is mapped
      let above = parentCode(code);
      while (above && !findRegion(from, above)) above = parentCode(above);
      const within = above ? findRegion(from, above) : null;
      if (!within) return null;
      const area = (await areasOf(parentCode(code)!)).find(
        (a) => a.code === code
      );
      return area ? areaAsRegion(within, area) : null;
    },
    [areasOf]
  );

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
        const all = {
          regions: meta.regions ?? [],
          countries: meta.countries ?? [],
        };
        let linked: SpeciesMapRegion | null = null;
        // a link to a county that is not mapped (any more) opens on its state or country
        for (let c = link.region; c && !linked; c = parentCode(c)) {
          linked = await findPlace(all, c).catch(() => null);
        }
        const found =
          linked ?? findRegion(all, DEFAULT_REGION) ?? all.regions[0];
        if (!meta.ready || !found) throw new Error('no species map regions');
        const species = await fetchSpeciesOptions(found.code);
        if (cancelled) return;
        const opened = species.find((s) => s.code === link.species) ?? null;
        setIndex(all);
        setHasViews(!!meta.views);
        if (!linked) setLocked(false);
        levelRef.current = levelOf(all, found.code);
        wantedRef.current = opened;
        setOptions(species);
        setSelected(opened);
        setError(null);
        setRegion(found);
      }
    }
    return () => {
      cancelled = true;
    };
  }, [wanted, link, findPlace]);

  // The squares for the current selection.
  useEffect(() => {
    if (byView || !region || !selected) {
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
  }, [byView, region, selected, month, period]);

  // How far out the map is decides how big its squares are.
  const [scale, setScale] = useState<MapScale>(1);
  // everything on the map: what to ask for when only a part of a big country is wanted
  const [onScreen, setOnScreen] = useState<Bounds | null>(null);
  const [clearScreen, setClearScreen] = useState<Bounds | null>(null); // ... and not covered
  const [position, setPosition] = useState<MapPosition | undefined>(undefined);
  const [zoomLevel, setZoomLevel] = useState(0); // whole zooms: what the pins are thinned by
  useEffect(() => {
    const map = mapRef.current;
    if (!mapLoaded || !map) return;
    const update = () => {
      setScale(scaleForZoom(map.getZoom()));
      setZoomLevel(Math.floor(map.getZoom()));
      setOnScreen(mapBounds(map));
      setClearScreen(clearBounds(map));
      const centre = map.getCenter().wrap();
      setPosition({ lat: centre.lat, lng: centre.lng, zoom: map.getZoom() });
    };
    let timer: number | undefined;
    const onMove = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(update, VIEW_DELAY_MS);
    };
    update();
    map.on('moveend', onMove); // also fires at the end of a zoom
    return () => {
      window.clearTimeout(timer);
      map.off('moveend', onMove);
    };
  }, [mapLoaded, mapRef]);

  // What the map draws: `data` itself when zoomed in, else the same selection in bigger squares.
  // A common bird in a big country has too many 2 km squares to send, and `data` then has bigger
  // ones than were asked for: zoomed in past those, the map asks for the part it shows.
  // The totals always come from `data`. With hotspots on the map, squares show from far out only.
  const [regionSquares, setMapData] = useState<SpeciesCellsResponse | null>(
    null
  );
  const widerRef = useRef(
    new WeakMap<object, Record<number, SpeciesCellsResponse>>()
  );
  const partRef = useRef<{
    of: SpeciesCellsResponse;
    asked: MapScale;
    part: SpeciesCellsResponse;
  } | null>(null);
  const squares = squaresShown(areas, scale);
  const partial = !!regionData && scale < (regionData.scale ?? 1);
  useEffect(() => {
    if (!squares || !regionData || !partial || !onScreen) return;
    const have = partRef.current;
    if (
      have?.of === regionData &&
      have.asked === scale &&
      have.part.bounds &&
      boundsContain(have.part.bounds, onScreen)
    ) {
      setMapData(have.part);
      return;
    }
    // what is drawn stays until the new part is here, if it is of the same selection
    if (have?.of !== regionData) setMapData(regionData);
    let cancelled = false;
    fetchSpeciesCells(
      regionData.region,
      regionData.species.code,
      regionData.month,
      regionData.period,
      scale,
      onScreen
    )
      .then((part) => {
        if (cancelled) return;
        partRef.current = { of: regionData, asked: scale, part };
        setMapData(part);
      })
      .catch((e) => {
        console.error('Squares for this part failed:', e);
        if (!cancelled) setMapData(regionData);
      });
    return () => {
      cancelled = true;
    };
  }, [squares, regionData, partial, scale, onScreen]);
  useEffect(() => {
    if (!squares) {
      setMapData(null); // nothing to fetch for them
      return;
    }
    if (partial) return;
    if (!regionData || scale === (regionData.scale ?? 1)) {
      setMapData(regionData);
      return;
    }
    const cache = widerRef.current.get(regionData) ?? {};
    widerRef.current.set(regionData, cache);
    if (cache[scale]) {
      setMapData(cache[scale]);
      return;
    }
    let cancelled = false;
    fetchSpeciesCells(
      regionData.region,
      regionData.species.code,
      regionData.month,
      regionData.period,
      scale
    )
      .then((wider) => {
        cache[scale] = wider;
        if (!cancelled) setMapData(wider);
      })
      .catch((e) => {
        // the 2 km squares are still a correct map, only a hard one to read from here
        console.error('Wider squares failed:', e);
        if (!cancelled) setMapData(regionData);
      });
    return () => {
      cancelled = true;
    };
  }, [squares, regionData, scale, partial]);

  // Unlocked: the same for what is on the map, across regions.
  const viewPeriod = period === 'auto' ? (selected?.period ?? 'day') : period;
  const inView = useSpeciesView({
    on: active && byView && !!region,
    species: selected?.code ?? null,
    month,
    period: viewPeriod,
    screen: onScreen,
    view: clearScreen,
    zoom: zoomLevel,
    scale,
    squares,
    pins: scale < 25 && (!areas || scale === 1),
  });
  const viewData = useMemo(
    () =>
      inView.totals && {
        ...inView.totals,
        cells: inView.drawn?.cells ?? [],
        cell_deg: inView.drawn?.cell_deg ?? inView.totals.cell_deg,
        scale: inView.drawn?.scale ?? 1,
      },
    [inView.totals, inView.drawn]
  );
  const data = byView ? viewData : regionData;
  const mapData = byView ? inView.drawn : regionSquares;
  const selection = byView
    ? [selected?.code, month, viewPeriod].join('/')
    : regionData;

  // Data -> map. Also runs when the map is (re)created, so a new map gets the current data.
  // Cards are closed when the selection changes, not when only the size of the squares does:
  // picking a place from the list zooms in, and its card has to survive that.
  const shownSelectionRef = useRef<SpeciesCellsResponse | string | null>(null);
  useEffect(() => {
    dataRef.current = mapData;
    lookupRef.current = Object.fromEntries(
      (mapData?.cells ?? []).map((cell) => [cellId(cell), cell])
    );
    if (!mapLoaded || !mapRef.current) return;
    if (shownSelectionRef.current !== selection) controllerRef.current?.clear();
    shownSelectionRef.current = selection;
    setSpeciesData(mapRef.current, mapData);
  }, [mapData, selection, mapLoaded, mapRef, controllerRef]);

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
    const onMove = (e: {
      originalEvent?: unknown;
      toPlace?: boolean;
      intoSquare?: boolean;
    }) => {
      if (e.originalEvent || e.toPlace) place();
      else if (e.intoSquare) setView(clearBounds(map));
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
    const [west, south, east, north] = regionFrame(region);
    map.fitBounds(
      [
        [west, south],
        [east, north],
      ],
      { padding: framePadding(), duration: 0 }
    );
  }, [active, mapLoaded, region, mapRef, mapStartRef, link]);

  // The hotspots for the current selection, asked for alongside its squares. With the squares on
  // they wait for the zoom where they get pins. A country can have more than the backend sends:
  // zoomed in, the map then asks for the part it shows.
  const [regionHotspots, setHotspots] =
    useState<SpeciesHotspotsResponse | null>(null);
  const [hotspotsPart, setHotspotsPart] =
    useState<SpeciesHotspotsResponse | null>(null);
  const [regionFailed, setHotspotsFailed] = useState(false);
  const hotspotsKey =
    !byView && region && selected
      ? [region.code, selected.code, month, period].join('/')
      : null;
  const wantsHotspots = !areas || scale === 1;
  const hotspotsFor = useRef<string | null>(null);
  useEffect(() => {
    if (!region || !selected || !hotspotsKey) {
      hotspotsFor.current = null;
      setHotspots(null);
      setHotspotsPart(null);
      return;
    }
    if (!wantsHotspots || hotspotsFor.current === hotspotsKey) return;
    hotspotsFor.current = hotspotsKey;
    setHotspots(null);
    setHotspotsPart(null);
    setHotspotsFailed(false);
    fetchSpeciesHotspots(region.code, selected.code, month, period)
      .then((response) => {
        if (hotspotsFor.current === hotspotsKey) setHotspots(response);
      })
      .catch((e) => {
        console.warn('No hotspots:', e);
        if (hotspotsFor.current !== hotspotsKey) return;
        hotspotsFor.current = null; // ask again when something changes
        setHotspotsFailed(true);
      });
  }, [region, selected, month, period, hotspotsKey, wantsHotspots]);
  const hotspotsCapped = (regionHotspots?.hotspots.length ?? 0) >= MAX_HOTSPOTS;
  useEffect(() => {
    if (!regionHotspots || !hotspotsCapped || !onScreen) return;
    if (scale > 5) {
      setHotspotsPart(null); // most of the country: the best of all of it
      return;
    }
    if (hotspotsPart?.bounds && boundsContain(hotspotsPart.bounds, onScreen)) {
      return;
    }
    let cancelled = false;
    fetchSpeciesHotspots(
      regionHotspots.region,
      regionHotspots.species,
      regionHotspots.month,
      regionHotspots.period,
      onScreen
    )
      .then((part) => {
        if (!cancelled) setHotspotsPart(part);
      })
      .catch((e) => console.warn('No hotspots for this part:', e));
    return () => {
      cancelled = true;
    };
  }, [regionHotspots, hotspotsCapped, hotspotsPart, scale, onScreen]);
  const hotspots = byView ? inView.hotspots : regionHotspots;
  const hotspotsFailed = byView ? inView.hotspotsFailed : regionFailed;
  const drawnHotspots = byView ? inView.hotspots : (hotspotsPart ?? hotspots);
  // what the lists are about: unlocked, always what is on the map
  const listed = byView ? clearScreen : view;
  // which countries are on the map: with more than one, a hotspot says which it is in
  const flags =
    byView && new Set((inView.menu?.regions ?? []).map(countryOf)).size > 1;
  const drawnZooms = useMemo(
    () => pinZooms(drawnHotspots?.hotspots ?? []),
    [drawnHotspots]
  );
  // whether a gap or a lone pin on the map may only be a better hotspot close by
  const hotspotsHidden = useMemo(() => {
    if (areas || squares || !drawnHotspots) return false;
    const hidden = drawnHotspots.hotspots.filter(
      (_, i) => !pinDrawn(drawnZooms[i], zoomLevel)
    );
    return hotspotsInView(hidden, listed).length > 0;
  }, [areas, squares, drawnHotspots, drawnZooms, zoomLevel, listed]);
  const speciesName = selected?.name;
  const release = region?.release;
  useEffect(() => {
    if (!mapLoaded || !mapRef.current) return;
    setSpeciesHotspots(
      mapRef.current,
      drawnHotspots?.hotspots ?? [],
      drawnZooms,
      {
        speciesName: speciesName ?? '',
        period: drawnHotspots?.period ?? 'day',
        month: drawnHotspots?.month ?? 0,
        release: release ?? '',
        flags,
      }
    );
  }, [
    drawnHotspots,
    drawnZooms,
    speciesName,
    release,
    flags,
    mapLoaded,
    mapRef,
  ]);

  // Which of the two the map shows, where the zoom leaves a choice. Switching closes the card of
  // the one that goes away.
  useEffect(() => {
    if (!mapLoaded || !mapRef.current) return;
    controllerRef.current?.clear();
    setSpeciesVisibility(mapRef.current, active, areas);
  }, [active, areas, mapLoaded, mapRef, controllerRef]);

  // Locked: frame where the species is found, once per species, unless it is found in the place the
  // user is looking at: a coastal bird in a whole state is a few specks otherwise. Changing the
  // month or the time of day keeps the view the user has. Unlocked, only the user moves the map.
  const framedSpeciesRef = useRef<string | undefined>(undefined);
  const regionBoxRef = useRef<Bounds | undefined>(undefined);
  regionBoxRef.current = region ? regionFrame(region) : undefined;
  useEffect(() => {
    const map = mapRef.current;
    if (!active || !mapLoaded || !map || !regionData) return;
    const key = `${regionData.region}/${regionData.species.code}`;
    if (framedSpeciesRef.current === key) return;
    framedSpeciesRef.current = key;
    // Someone looking at Oaxaca wants the bird around Oaxaca: stay when it is found there.
    if (
      placedRef.current &&
      map.getZoom() >= COUNTY_ZOOM &&
      cellsInView(regionData, clearBounds(map)).some((cell) => cell.found > 0)
    ) {
      return;
    }
    const bounds = foundBounds(regionData, regionBoxRef.current);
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
  }, [active, mapLoaded, regionData, mapRef]);

  useEffect(() => {
    if (mapLoaded && mapRef.current) {
      setSpeciesHighlight(mapRef.current, hoveredId);
    }
  }, [hoveredId, mapLoaded, mapRef]);

  // Keep the address bar a shareable link to what is on screen.
  useEffect(() => {
    if (region === undefined) return; // not loaded yet: leave an incoming link alone
    if (!active) return; // another layer is showing: its link is not ours to overwrite
    const search = buildSpeciesLink({
      region: byView ? null : (region?.code ?? null),
      at: position,
      species: selected?.code ?? null,
      month,
      period,
      areas,
    });
    if (search !== window.location.search) {
      window.history.replaceState(
        null,
        '',
        `${window.location.pathname}${search}${window.location.hash}`
      );
    }
  }, [active, byView, region, position, selected, month, period, areas]);

  // Another region: its own species list. The chosen species carries over when it occurs there.
  // `frame` is false when the region changed because the user moved the map into it: the map is
  // already where they want it, so nothing may move it.
  const changesRef = useRef(0);
  const changeRegion = useCallback(
    async (code: string, frame = true, again = false) => {
      if (code === region?.code && !again) return;
      const change = ++changesRef.current; // a later choice wins, whichever answers first
      try {
        const next = await findPlace(index, code);
        if (!next) throw new Error(`no such region: ${code}`);
        const species = await fetchSpeciesOptions(next.code);
        if (change !== changesRef.current) return;
        const wantedSpecies = wantedRef.current;
        const kept =
          species.find((s) => s.code === wantedSpecies?.code) ?? null;
        if (!frame) {
          framedRegionRef.current = next.code;
          if (kept) framedSpeciesRef.current = `${next.code}/${kept.code}`;
        }
        setOptions(species);
        setSelected(kept);
        setMissing(wantedSpecies && !kept ? wantedSpecies.name : null);
        setPeriod('auto');
        setRegion(next);
      } catch (e) {
        if (change !== changesRef.current) return;
        console.error('Species list failed:', e);
        setError('Could not load that region. Please try again.');
      }
    },
    [index, region, findPlace]
  );

  const [place, setPlace] = useState<SpeciesPlace | null>(null);
  // A link to a bird on a piece of the map: only the view's own menu knows the bird.
  const linkedRef = useRef(link.region ? null : link.species);
  const menuSpecies = inView.menu?.species;
  useEffect(() => {
    const linked = menuSpecies?.find((s) => s.code === linkedRef.current);
    if (!linked) return;
    linkedRef.current = null;
    wantedRef.current = linked;
    setSelected((now) => now ?? linked);
  }, [menuSpecies]);

  // The lock: the list and the numbers stay with one region, or go wherever the map goes.
  const lockTo = useCallback(
    (code: string, frame: boolean) => {
      levelRef.current = levelOf(index, code);
      // the menu of species was the view's until now
      changeRegion(code, frame, byView).then(() => setLocked(true));
    },
    [index, byView, changeRegion]
  );
  const unlock = useCallback(() => {
    levelRef.current = 'region';
    setLocked(false);
    setMissing(null);
    setPeriod('auto');
    followRef.current = true; // the region under the map takes over
  }, []);

  // The region follows the map, unless it is locked. Where the map is centred is looked up after every move, for the
  // "Kings · New York · United States" line; when the USER moved it into another mapped region,
  // or asked for a place in one, that region takes over. Moves the page makes itself (framing a
  // region or a species) never switch region: the centre of a frame can lie outside an oddly shaped region.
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
          const code = codeAtLevel(index, found, levelRef.current);
          if (!follow || locked || !code || code === region.code) return;
          const under = findRegion(index, code);
          if (byView && under) {
            // only the name on the lock: the lists are about the map, not about the region
            framedRegionRef.current = code;
            setRegion(under);
          } else {
            changeRegion(code, false);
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
  }, [active, mapLoaded, region, index, locked, byView, mapRef, changeRegion]);

  // The chosen bird stays chosen where the map shows none: moving on may bring it back. What is
  // said about it is what holds for the regions on the map.
  const here =
    byView && selected
      ? inView.menu?.species.find((s) => s.code === selected.code)
      : undefined;
  const shownSelected = here ?? selected;
  const missingHere =
    selected && inView.menu && inView.menuCurrent && !here
      ? selected.name
      : null;

  const panelProps: SpeciesPanelProps = {
    region,
    index,
    areasOf,
    place,
    onRegion: (code) => lockTo(code, true),
    locked,
    onLock: () => (locked ? unlock() : region && lockTo(region.code, false)),
    everywhere: byView,
    flags,
    onRetry: () => {
      setError(null);
      setRegion(undefined); // back to loading: the fetch effect runs again
    },
    options: byView ? (inView.menu?.species ?? NO_SPECIES) : options,
    selected: shownSelected,
    missing: byView ? missingHere : missing,
    onSelect: (species) => {
      linkedRef.current = null;
      wantedRef.current = species;
      setMissing(null);
      setSelected(species);
      // a new species starts from its own default time of day
      setPeriod('auto');
    },
    month,
    onMonth: setMonth,
    period,
    onPeriod: setPeriod,
    data,
    view: listed,
    loading: byView ? inView.loading : regionLoading,
    error: byView && inView.failed ? VIEW_FAILED : error,
    areas,
    squares,
    onAreas: setAreas,
    hotspots,
    drawnHotspots,
    hotspotsHidden,
    hotspotsFailed,
    hoveredId,
    onHover: setHoveredId,
    drawn: mapData,
    onClickCell: (cell, response) =>
      controllerRef.current?.open(cell, response),
    onClickHotspot: (hotspot) => controllerRef.current?.openHotspot(hotspot),
  };

  return { panelProps, getCell, isPlaced, hasLink: link.species !== null };
}
