/* global MouseEvent, Element */
import InfoIcon from '@mui/icons-material/Info';
import Dialog from '@mui/material/Dialog';
import DialogContent from '@mui/material/DialogContent';
import Tooltip from '@mui/material/Tooltip';
import MapboxGeocoder from '@mapbox/mapbox-gl-geocoder';
import mapboxgl, { GeoJSONSource, Map, Marker } from 'mapbox-gl';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import '@mapbox/mapbox-gl-geocoder/dist/mapbox-gl-geocoder.css';
import 'mapbox-gl/dist/mapbox-gl.css';
import './App.css';

import { BarLoader } from 'react-spinners';
import { useDebounce } from 'use-debounce';
import { SpeciesPanel, SpeciesPicker } from './SpeciesPanel';
import { SpeciesSelectionList } from './SpeciesSelectionList';
import { addSpeciesLayers, SpeciesLayerController } from './speciesLayer';
import {
  Bounds,
  fetchSpeciesMapMeta,
  fetchSpeciesOptions,
  fetchSpeciesPlace,
  parseSpeciesLink,
  speciesTag,
} from './speciesMap';
import {
  createPlaceSearch,
  FoundPlace,
  goToPlace,
  TO_PLACE,
} from './placeSearch';
import { MapStart, useSpeciesLayer } from './useSpeciesLayer';
import { WaitAndUploadModal } from './WaitAndUploadModal';
import {
  fetchCurrentSpecies,
  fetchPopularHotspots,
  hotspotsToGeoJson,
  Lifer,
  lifersToGeoJson,
  LocationByLiferResponse,
  nearbyObservationsToGeoJson,
  PopularHotspot,
  Species,
} from './api';
import {
  allLayerIdRoots,
  allSubLayerIds,
  INITIAL_CENTER,
  INITIAL_ZOOM,
  RootLayerIDs,
  SubLayerIDs,
} from './constants';
import { addSourceAndLayer } from './map';
import {
  fetchLikely,
  LikelyResponse,
  likelyTargets,
  likelyToGeoJson,
  needs,
} from './likely';
import { addLikelyLayer, setLikelyData, showLikelyLayer } from './likelyLayer';
import { LikelyPanel } from './LikelyPanel';
import { HotspotBirdsDialog, HotspotRef } from './HotspotBirdsDialog';
import { useMapboxToken } from '../mapboxToken';
import {
  LifeData,
  lifersByLocation,
  ListKind,
  listDay,
  listLabel,
  ListScope,
  loadLifeData,
  outdatedSpecies,
  SCOPE_LABELS,
} from './lifeList';
import { fetchTargets } from './targets';
import { buildViewLink, parseViewLink } from './viewLink';

const MODE: 'development' | 'production' = 'production'; // 'development' or 'production' - hardcoded for Docusaurus

// The export itself lives in IndexedDB (see lifeList.ts), which can only be read
// asynchronously. This flag says, before that read finishes, that there is one, so a returning
// birder opens on their life list.
const HAS_EXPORT_KEY = 'birds-eye-has-export';
const LEGACY_UPLOAD_KEY = 'birds-eye-csv-data'; // an id for a server-side upload; no longer used

const hasSavedExport = () => {
  try {
    return localStorage.getItem(HAS_EXPORT_KEY) === '1';
  } catch {
    return false;
  }
};

// which export (by the time it was loaded) the "outdated export" notice was dismissed for
const OUTDATED_DISMISSED_KEY = 'birds-eye-outdated-dismissed';

const LIST_KINDS: ListKind[] = ['life', 'year', 'month', 'day'];
const LIST_SCOPES: ListScope[] = ['world', 'country', 'state', 'county'];

const LayerToggle = ({
  id,
  label,
  checked,
  onClick,
  helpText,
}: {
  id: RootLayerIDs;
  label: string;
  checked: boolean;
  onClick: (e: { target: { id: string } }) => void;
  helpText?: string;
}) => {
  const [showHelp, setShowHelp] = useState(false);

  return (
    <div style={{ display: 'flex', alignItems: 'center', margin: '5px 0' }}>
      <label className="form-control" htmlFor={id} style={{ margin: 0 }}>
        <input type="radio" id={id} checked={checked} onChange={onClick} />
        {label}
      </label>
      {helpText && (
        <>
          <Tooltip
            title={helpText}
            arrow
            slotProps={{
              popper: { style: { zIndex: 9999 } },
            }}
          >
            <span
              role="button"
              tabIndex={0}
              onClick={() => setShowHelp(true)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                marginLeft: 4,
                cursor: 'pointer',
                opacity: 0.7,
              }}
            >
              <InfoIcon sx={{ fontSize: 14 }} />
            </span>
          </Tooltip>
          <Dialog
            open={showHelp}
            onClose={() => setShowHelp(false)}
            sx={{ zIndex: 10000 }}
          >
            <DialogContent>{helpText}</DialogContent>
          </Dialog>
        </>
      )}
    </div>
  );
};

const MonthSelector = ({
  selectedMonth,
  onMonthChange,
}: {
  selectedMonth: number;
  onMonthChange: (month: number) => void;
}) => {
  const [isNarrow, setIsNarrow] = useState(
    typeof window !== 'undefined' && window.innerWidth < 768
  );

  useEffect(() => {
    const handleResize = () => {
      setIsNarrow(window.innerWidth < 768);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const months = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];

  return (
    <div
      style={{
        display: 'flex',
        width: 'fit-content',
        gap: isNarrow ? '2px' : '8px',
        alignItems: 'center',
        backgroundColor: 'rgba(255,255,255,0.9)',
        padding: '8px',
        borderRadius: '4px',
        border: '1px solid #ccc',
      }}
    >
      {months.map((month, index) => {
        const monthNumber = index + 1;
        return (
          <label
            key={monthNumber}
            style={{
              display: 'flex',
              alignItems: 'center',
              cursor: 'pointer',
              fontSize: '11px',
              padding: isNarrow ? '4px 4px' : '4px 6px',
              borderRadius: '3px',
              backgroundColor:
                selectedMonth === monthNumber ? '#4CAF50' : 'transparent',
              color: selectedMonth === monthNumber ? 'white' : 'black',
              transition: 'all 0.2s ease',
            }}
            title={month}
          >
            <input
              type="radio"
              name="month"
              value={monthNumber}
              checked={selectedMonth === monthNumber}
              onChange={() => onMonthChange(monthNumber)}
              style={{ display: 'none' }}
            />
            {isNarrow ? month[0] : month}
          </label>
        );
      })}
    </div>
  );
};

const HotspotsList = ({
  visibleHotspots,
  activeLayerId,
  onHotspotClick,
  onHotspotHover,
  hoveredHotspotId,
}: {
  visibleHotspots: PopularHotspot[];
  activeLayerId: RootLayerIDs;
  onHotspotClick?: (hotspot: PopularHotspot) => void;
  onHotspotHover?: (hotspot: PopularHotspot | null) => void;
  hoveredHotspotId?: string | null;
}) => {
  const topHotspots = [...visibleHotspots]
    .sort((a, b) =>
      activeLayerId === RootLayerIDs.LikelyCommonSpecies
        ? (b.likely_common_and_uncommon_species_count || 0) -
          (a.likely_common_and_uncommon_species_count || 0)
        : b.avg_weekly_checklists - a.avg_weekly_checklists
    )
    .slice(0, 20);

  if (topHotspots.length === 0) {
    return null;
  }

  const isLikelySpeciesLayer =
    activeLayerId === RootLayerIDs.LikelyCommonSpecies;

  return (
    <div className="right-species-bar">
      <h3>
        {isLikelySpeciesLayer ? 'Top Species Diversity' : 'Top Hotspots'} (
        {topHotspots.length})
      </h3>
      <div className="checkbox-scroll-list">
        {topHotspots.map((hotspot, index) => {
          const isHovered = hoveredHotspotId === hotspot.locality_id;
          return (
            <div
              key={hotspot.locality_id}
              onClick={() => onHotspotClick?.(hotspot)}
              onMouseEnter={() => onHotspotHover?.(hotspot)}
              onMouseLeave={() => onHotspotHover?.(null)}
              style={{
                display: 'flex',
                flexDirection: 'row',
                alignItems: 'center',
                gap: 10,
                padding: '4px 8px',
                marginLeft: -8,
                marginRight: -8,
                borderBottom: '1px solid rgba(255,255,255,0.1)',
                cursor: onHotspotClick ? 'pointer' : 'default',
                backgroundColor: isHovered
                  ? 'rgba(255,255,255,0.1)'
                  : 'transparent',
                transition: 'background-color 0.15s ease',
              }}
            >
              <span
                style={{
                  fontSize: '12px',
                  fontWeight: 'bold',
                  minWidth: '25px',
                }}
              >
                #{index + 1}
              </span>
              <div
                style={{
                  flex: 1,
                  display: 'flex',
                  flexDirection: 'column',
                  minWidth: 0,
                }}
              >
                <div
                  style={{
                    fontSize: '13px',
                    fontWeight: 'bold',
                  }}
                >
                  {hotspot.locality_name}
                </div>
                <div style={{ fontSize: '11px', opacity: 0.8 }}>
                  {isLikelySpeciesLayer
                    ? `${hotspot.likely_common_and_uncommon_species_count || 0} likely species (±${(hotspot.likely_common_species_std_error || 0).toFixed(1)})`
                    : `${Math.round(hotspot.avg_weekly_checklists)} weekly checklists`}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

function filterResponseToSpecies(
  response: LocationByLiferResponse,
  speciesFilter: SpeciesFilter
) {
  if (speciesFilter === 'all') return response;
  if (speciesFilter === 'none') return {};
  const filteredData: LocationByLiferResponse = {};
  Object.entries(response).forEach(([key, value]) => {
    const matchingLifers = value.lifers.filter((lifer) => {
      return speciesFilter.includes(lifer.species_code);
    });

    if (matchingLifers.length > 0) {
      filteredData[key] = {
        location: value.location,
        lifers: matchingLifers,
      };
    }
  });

  return filteredData;
}

export type SpeciesFilter = 'all' | 'none' | string[];

const COULD_NOT_LOAD =
  'Could not load the birds here. Move the map to try again.';

/** Further out than this, the busiest hotspots in view say little about any one place. */
const LIKELY_MIN_ZOOM = 7;

/** How far out to ask for hotspots: roughly what the viewport shows at this zoom. */
const hotspotRadiusKm = (zoom: number) =>
  Math.max(10, Math.min(1000, 200 / Math.pow(2, zoom - 8)));

export function BirdMap() {
  const mapRef = useRef<Map | undefined>(undefined);
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const geocoderContainerRef = useRef<HTMLDivElement>(null);

  const [center, setCenter] = useState(INITIAL_CENTER);
  const [zoom, setZoom] = useState(INITIAL_ZOOM);
  const [debouncedCenter] = useDebounce(center, 500);
  const [debouncedZoom] = useDebounce(zoom, 500);

  const [mapLoaded, setMapLoaded] = useState(false);

  // undefined while the saved export is being read from this browser's storage; null for none
  const [lifeData, setLifeData] = useState<LifeData | null | undefined>(
    undefined
  );
  useEffect(() => {
    loadLifeData().then(setLifeData);
    try {
      localStorage.removeItem(LEGACY_UPLOAD_KEY);
    } catch {
      // storage unavailable: nothing to clean up
    }
  }, []);
  // Species on the life list that eBird has renamed or split since the export was downloaded.
  // They can show up as false targets, so say so once per export.
  const [outdated, setOutdated] = useState<Lifer[]>([]);
  const [outdatedDismissed, setOutdatedDismissed] = useState(false);
  useEffect(() => {
    setOutdated([]);
    if (!lifeData) return;
    let stale = false;
    try {
      setOutdatedDismissed(
        localStorage.getItem(OUTDATED_DISMISSED_KEY) === lifeData.loadedAt
      );
    } catch {
      setOutdatedDismissed(false);
    }
    fetchCurrentSpecies().then((names) => {
      if (names && !stale) setOutdated(outdatedSpecies(lifeData, names));
    });
    return () => {
      stale = true;
    };
  }, [lifeData]);
  // a link can open on a particular view: layer, map position and that layer's settings
  const viewLink = useMemo(() => parseViewLink(window.location.search), []);
  // where the current map opened; undefined until there has been one
  const mapStartRef = useRef<MapStart | undefined>(undefined);
  const [listKind, setListKind] = useState<ListKind>(viewLink.list);
  const [listScope, setListScope] = useState<ListScope>(viewLink.scope);
  // the targets around the map, as fetched; the list beside the map is the part in view
  const [targets, setTargets] = useState<LocationByLiferResponse>({});
  // Targets come two ways: what was reported lately, or what is usually found in a month
  const [likelyMode, setLikelyMode] = useState(Boolean(viewLink.likely));
  const [likely, setLikely] = useState<LikelyResponse | null>(null);
  // the last request for targets, of either kind, got no answer
  const [targetsFailed, setTargetsFailed] = useState(false);
  const [chosenBird, setChosenBird] = useState<string | undefined>();
  const [openHotspot, setOpenHotspot] = useState<
    { hotspot: HotspotRef; month: number } | undefined
  >();
  // an older backend has no bird lists: then nothing offers them
  const [hasBirdLists, setHasBirdLists] = useState(false);
  useEffect(() => {
    fetchSpeciesMapMeta()
      .then((meta) => setHasBirdLists(Boolean(meta.birds)))
      .catch(() => undefined);
  }, []);
  // No export is needed to use the map. A shared species link opens on that species; a
  // returning birder opens on their life list; everyone else starts on "Find a species".
  const [activeLayerId, setActiveLayerId] = useState(() => {
    if (parseSpeciesLink(window.location.search).species) {
      return RootLayerIDs.FindSpecies;
    }
    if (viewLink.view) return viewLink.view;
    return hasSavedExport()
      ? RootLayerIDs.HistoricalLifers
      : RootLayerIDs.FindSpecies;
  });
  const [showLoading, setShowLoading] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [speciesFilter, setSpeciesFilter] = useState<SpeciesFilter>('all');
  const [visibleSpecies, setVisibleSpecies] = useState<Lifer[]>([]);
  // debouncing this since it seems to flicker a lot due to rendering?
  const [debouncedVisibleSpecies] = useDebounce(visibleSpecies, 50);
  const homeLocation = lifeData?.home ?? null;
  const [selectedMonth, setSelectedMonth] = useState(
    viewLink.month || new Date().getMonth() + 1
  );
  const [visibleHotspots, setVisibleHotspots] = useState<PopularHotspot[]>([]);
  const [debouncedVisibleHotspots] = useDebounce(visibleHotspots, 50);
  const [hoveredHotspotId, setHoveredHotspotId] = useState<string | null>(null);
  const mapboxToken = useMapboxToken();
  const speciesControllerRef = useRef<SpeciesLayerController | undefined>(
    undefined
  );
  const {
    panelProps: speciesPanelProps,
    getCell,
    isPlaced,
  } = useSpeciesLayer({
    mapRef,
    controllerRef: speciesControllerRef,
    mapLoaded,
    active: activeLayerId === RootLayerIDs.FindSpecies,
    mapStartRef,
  });
  const showsLikely =
    activeLayerId === RootLayerIDs.NewLifers && likelyMode && hasBirdLists;
  const needed = useMemo(
    () =>
      lifeData
        ? needs(
            lifeData,
            listKind,
            listScope,
            // only the month list belongs to a month: today and this year stay what they are
            listKind === 'month' && showsLikely
              ? listDay(selectedMonth)
              : new Date()
          )
        : undefined,
    [lifeData, listKind, listScope, showsLikely, selectedMonth]
  );
  const likelyHere = useMemo(
    () =>
      likely && needed
        ? likelyTargets(likely, needed)
        : { birds: [], stops: [] },
    [likely, needed]
  );
  // a bird chosen in another place or month may not be among the ones here: then all are shown,
  // on the map as in the list
  const shownBird = likelyHere.birds.some((b) => b.species.code === chosenBird)
    ? chosenBird
    : undefined;
  const kindLabel = (kind: ListKind) =>
    listLabel(
      kind,
      kind === 'month' && showsLikely ? listDay(selectedMonth) : new Date()
    );
  const openHotspotRef = useRef<(id: string) => void>(() => undefined);
  openHotspotRef.current = (id) => {
    const hotspot = likely?.hotspots.find((h) => h.id === id);
    if (hotspot) setOpenHotspot({ hotspot, month: selectedMonth });
  };
  const needsUpload =
    lifeData === null &&
    (activeLayerId === RootLayerIDs.HistoricalLifers ||
      activeLayerId === RootLayerIDs.NewLifers);

  useEffect(() => {
    if (!mapboxToken) {
      console.warn(
        'MAPBOX_TOKEN was not set at build time; the map cannot load'
      );
      return;
    }
    // wait for the saved export: the map opens on the birder's home location
    if (lifeData === undefined) return;
    mapboxgl.accessToken = mapboxToken;

    if (!homeLocation) {
      console.warn('No home location set, using default initial center');
    } else {
      console.debug(
        `Using home location: ${homeLocation.location_name} (${homeLocation.checklist_count} checklists)`
      );
    }
    // Opened from a link to a place: start there. When the map has to be rebuilt (adding an
    // export), stay where it is instead of jumping to the export's home location, if the user
    // chose the place or is looking for a species. The list layers have nothing to stay for
    // until there is an export, so they open on home.
    const stays =
      mapStartRef.current !== undefined &&
      (Boolean(viewLink.at) ||
        activeLayerId === RootLayerIDs.FindSpecies ||
        isPlaced());
    const linked = stays
      ? { lat: center.lat, lng: center.lng, zoom }
      : viewLink.at;
    mapStartRef.current = stays
      ? 'kept'
      : linked || homeLocation
        ? 'place'
        : 'default';
    const initialCenter = linked
      ? { lng: linked.lng, lat: linked.lat }
      : homeLocation
        ? { lng: homeLocation.longitude, lat: homeLocation.latitude }
        : INITIAL_CENTER;
    const initialZoom = linked?.zoom ?? INITIAL_ZOOM;

    const map = new mapboxgl.Map({
      container: mapContainerRef.current!,
      center: initialCenter,
      zoom: initialZoom,
    });
    mapRef.current = map;
    // the state must match the new map, which may have opened somewhere else than the last one
    setCenter(initialCenter);
    setZoom(initialZoom);
    // set by the cleanup below: fetches that resolve after the map is gone must not touch it
    let removed = false;

    // Add location search control to custom container
    const geocoder = new MapboxGeocoder({
      accessToken: mapboxgl.accessToken,
      mapboxgl: mapboxgl,
      placeholder: 'Search for a location',
      marker: false,
      // our own search in place of the built-in one, which misses parks and many cities
      localGeocoderOnly: true,
      localGeocoder: () => [], // the control insists on one in this mode
      externalGeocoder: createPlaceSearch(mapboxToken, () =>
        map.getCenter().wrap()
      ),
    });
    if (geocoderContainerRef.current) {
      geocoderContainerRef.current.innerHTML = ''; // Clear any existing content
      geocoder.addTo(geocoderContainerRef.current);
    }
    // Manually handle result since geocoder is in custom container
    geocoder.on('result', (e: { result: FoundPlace }) => {
      goToPlace(map, e.result);
      setShowMore(false); // phones: the search box folds away again, off the map
    });

    map.on('load', () => {
      speciesControllerRef.current = addSpeciesLayers(map, getCell);

      addLikelyLayer(map, (id) => openHotspotRef.current(id));

      // the two list layers need the birder's eBird export; everything else does not
      if (lifeData) {
        addSourceAndLayer(
          map,
          RootLayerIDs.HistoricalLifers,
          lifersToGeoJson(lifersByLocation(lifeData)),
          activeLayerId === RootLayerIDs.HistoricalLifers ? 'visible' : 'none'
        );
        // starts empty; filled for wherever the map is once the layer is being looked at
        addSourceAndLayer(
          map,
          RootLayerIDs.NewLifers,
          [],
          activeLayerId === RootLayerIDs.NewLifers ? 'visible' : 'none'
        );
      }

      fetchPopularHotspots(
        initialCenter.lat,
        initialCenter.lng,
        hotspotRadiusKm(map.getZoom()),
        selectedMonth
      ).then((data) => {
        if (removed) return;
        const features = hotspotsToGeoJson(data);
        // the two hotspot layers are different views of the same data
        for (const layerId of [
          RootLayerIDs.PopularHotspots,
          RootLayerIDs.LikelyCommonSpecies,
        ]) {
          addSourceAndLayer(
            map,
            layerId,
            features,
            activeLayerId === layerId ? 'visible' : 'none'
          );
        }
      });

      setMapLoaded(true);
    });

    // update map state on move so that we can use the lat/long values elsewhere (fetching data, etc)
    map.on('move', () => {
      const mapCenter = map.getCenter();
      setCenter({ lng: mapCenter.lng, lat: mapCenter.lat });
      setZoom(map.getZoom());
    });

    return () => {
      removed = true;
      setMapLoaded(false);
      mapRef.current = undefined;
      speciesControllerRef.current = undefined;
      map.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lifeData, mapboxToken]);

  useEffect(() => {
    if (!mapLoaded || !mapRef.current) return;
    const map = mapRef.current;
    const markers: { [key: string]: Marker } = {};
    const markersOnScreen: { [key: string]: { [key: string]: Marker } } = {};

    const updateVisibleHotspots = () => {
      // Update visible hotspots for both PopularHotspots and LikelyCommonSpecies layers
      if (
        activeLayerId !== RootLayerIDs.PopularHotspots &&
        activeLayerId !== RootLayerIDs.LikelyCommonSpecies
      )
        return;

      const source = mapRef.current?.getSource(activeLayerId) as GeoJSONSource;
      if (!source) return;

      const renderedFeatures =
        mapRef.current!.querySourceFeatures(activeLayerId);

      const hotspotMap: { [key: string]: PopularHotspot } = {};
      renderedFeatures?.forEach((feature) => {
        if (!feature.properties) return;

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const coords = (feature.geometry as any)?.coordinates;
        const locationId = feature.properties.location_id || '';

        // Skip if we already have this hotspot (deduplicate)
        if (hotspotMap[locationId]) return;

        const hotspot: PopularHotspot = {
          locality_id: locationId,
          locality_name: feature.properties.title || 'Unknown Hotspot',
          latitude: coords?.[1] || 0,
          longitude: coords?.[0] || 0,
          avg_weekly_checklists:
            feature.properties.avg_weekly_checklists ||
            feature.properties.checklist_count ||
            0,
          likely_common_and_uncommon_species_count:
            feature.properties.likely_common_and_uncommon_species_count || 0,
          likely_common_species_std_error:
            feature.properties.likely_common_species_std_error || 0,
        };

        hotspotMap[locationId] = hotspot;
      });

      setVisibleHotspots(Object.values(hotspotMap));
    };

    const updateMarkers = () => {
      if (activeLayerId !== RootLayerIDs.NewLifers || showsLikely) return;
      // reset markers on screen for other layers
      for (const rootLayer in markersOnScreen) {
        if (rootLayer !== activeLayerId) {
          console.debug(`removing markers for ${rootLayer}`);
          for (const id in markersOnScreen[rootLayer]) {
            markersOnScreen[rootLayer][id].remove();
          }
        }
      }

      const newMarkers: { [key: string]: Marker } = {};
      const features = mapRef.current!.querySourceFeatures(activeLayerId);

      // Handle clustered lifers markers
      for (const feature of features) {
        // @ts-expect-error untyped feature
        const coords = feature.geometry.coordinates;
        const properties = feature.properties;
        if (!properties?.cluster) continue;
        const id = properties.cluster_id;

        let marker = markers[id];
        if (!marker) {
          // @ts-expect-error untyped properties
          const el = createCustomHTMLMarker(properties);
          marker = markers[id] = new mapboxgl.Marker({
            // @ts-expect-error mismatched types
            element: el,
          }).setLngLat(coords);
        }
        newMarkers[id] = marker;

        if (!markersOnScreen[activeLayerId]?.[id])
          marker.addTo(mapRef.current!);
      }

      // for every marker we've added previously, remove those that are no longer visible
      if (markersOnScreen[activeLayerId]) {
        for (const id in markersOnScreen[activeLayerId]) {
          if (!newMarkers[id]) {
            markersOnScreen[activeLayerId][id].remove();
          }
        }
      }

      markersOnScreen[activeLayerId] = newMarkers;
    };

    // after the GeoJSON data is loaded, update markers on the screen on every frame
    const onRender = () => {
      if (!map.getSource(activeLayerId) || !map.isSourceLoaded(activeLayerId))
        return;
      updateVisibleHotspots();
      updateMarkers();
    };
    map.on('render', onRender);

    // Without this every layer switch left another render handler running for the old layer,
    // and the old layer's cluster markers stayed on the map.
    return () => {
      map.off('render', onRender);
      Object.values(markers).forEach((marker) => marker.remove());
    };
  }, [activeLayerId, mapLoaded, showsLikely]);

  // The species list is the targets inside the current view, straight from the data. (It used
  // to be read back from the drawn map, which missed clustered points and counted a place once
  // per map tile.)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded || activeLayerId !== RootLayerIDs.NewLifers) return;
    const bounds = map.getBounds();
    if (!bounds) return;
    const inView = Object.values(
      filterResponseToSpecies(targets, speciesFilter)
    )
      .filter((place) =>
        bounds.contains([place.location.longitude, place.location.latitude])
      )
      .flatMap((place) => place.lifers);
    setVisibleSpecies(inView);
  }, [
    targets,
    speciesFilter,
    debouncedCenter,
    debouncedZoom,
    mapLoaded,
    activeLayerId,
  ]);

  const visibleSpeciesWithLocation = useMemo(() => {
    return groupVisibleSpeciesByLocation(debouncedVisibleSpecies);
  }, [debouncedVisibleSpecies]);

  useEffect(() => {
    if (!mapLoaded) return;

    allLayerIdRoots.forEach((rootLayerId) => {
      const layerIds = allSubLayerIds.map(
        (subLayerId) => `${rootLayerId}.${subLayerId}`
      );
      layerIds.forEach((layerId) => {
        if (mapRef.current!.getLayer(layerId)) {
          const visibility =
            activeLayerId === rootLayerId && !showsLikely ? 'visible' : 'none';
          console.debug(`Setting visibility for ${layerId} to ${visibility}`);
          mapRef.current!.setLayoutProperty(layerId, 'visibility', visibility);
        }
      });
    });
    showLikelyLayer(mapRef.current!, showsLikely);
  }, [activeLayerId, mapLoaded, showsLikely]);

  // Likely targets: every bird at the busiest hotspots in view; the list is applied here
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded || !lifeData || !showsLikely) return;
    if (debouncedZoom < LIKELY_MIN_ZOOM) {
      setLikely(null);
      return;
    }
    const view = map.getBounds();
    if (!view) return;
    let stale = false;
    setShowLoading(true);
    const wrap = (lng: number) => ((((lng + 180) % 360) + 360) % 360) - 180;
    const bounds: Bounds = [
      wrap(view.getWest()),
      Math.max(-90, view.getSouth()),
      wrap(view.getEast()),
      Math.min(90, view.getNorth()),
    ];
    fetchLikely(bounds, selectedMonth)
      .then((data) => {
        if (stale) return;
        setLikely(data);
        setTargetsFailed(false);
      })
      .catch((error) => {
        console.error('Fetch error:', error);
        if (stale) return;
        setLikely(null);
        setTargetsFailed(true);
      })
      .finally(() => {
        if (!stale) setShowLoading(false);
      });
    return () => {
      stale = true;
      setShowLoading(false);
    };
  }, [
    mapLoaded,
    lifeData,
    showsLikely,
    selectedMonth,
    debouncedCenter,
    debouncedZoom,
  ]);
  useEffect(() => {
    if (!mapLoaded || !mapRef.current) return;
    setLikelyData(mapRef.current, likelyToGeoJson(likelyHere, shownBird));
  }, [mapLoaded, likelyHere, shownBird]);

  // The same marks for the realtime targets, as birds are where the map is looking
  const [speciesTags, setSpeciesTags] = useState<Record<string, string>>({});
  const [tagsRegion, setTagsRegion] = useState<string | null>(null);
  const showsRealtime =
    activeLayerId === RootLayerIDs.NewLifers && !showsLikely && !!lifeData;
  useEffect(() => {
    if (!mapLoaded || !showsRealtime) return;
    let stale = false;
    fetchSpeciesPlace(debouncedCenter.lat, debouncedCenter.lng, 33)
      .then((place) => !stale && setTagsRegion(place.region))
      .catch(() => undefined); // the list does without them
    return () => {
      stale = true;
    };
  }, [mapLoaded, showsRealtime, debouncedCenter]);
  useEffect(() => {
    if (!tagsRegion) return;
    let stale = false;
    fetchSpeciesOptions(tagsRegion)
      .then((options) => {
        if (stale) return;
        setSpeciesTags(
          Object.fromEntries(options.map((o) => [o.code, speciesTag(o)]))
        );
      })
      .catch(() => undefined);
    return () => {
      stale = true;
    };
  }, [tagsRegion]);

  // "Birds here" on a hotspot's card, which is plain HTML inside the map
  useEffect(() => {
    const container = mapContainerRef.current;
    const onClick = (e: MouseEvent) => {
      const button = (e.target as Element | null)?.closest?.(
        '.hotspot-birds-button'
      );
      const raw = button?.getAttribute('data-hotspot');
      if (!raw) return;
      const { month, ...hotspot } = JSON.parse(raw);
      setOpenHotspot({ hotspot, month: month ?? selectedMonth });
    };
    container?.addEventListener('click', onClick);
    return () => container?.removeEventListener('click', onClick);
  }, [selectedMonth]);

  // Highlight hovered hotspot marker on the map
  useEffect(() => {
    if (!mapLoaded || !mapRef.current) return;

    // Only applies to hotspot layers
    const hotspotLayers = [
      RootLayerIDs.PopularHotspots,
      RootLayerIDs.LikelyCommonSpecies,
    ];

    hotspotLayers.forEach((layerId) => {
      const circleLayerId = `${layerId}.${SubLayerIDs.UnclusteredPointsCircle}`;
      const labelLayerId = `${layerId}.${SubLayerIDs.UnclusteredPointsLabel}`;

      if (mapRef.current!.getLayer(circleLayerId)) {
        // Update stroke width - thicker for hovered marker
        mapRef.current!.setPaintProperty(
          circleLayerId,
          'circle-stroke-width',
          hoveredHotspotId
            ? [
                'case',
                ['==', ['get', 'location_id'], hoveredHotspotId],
                5, // Hovered: thicker stroke
                2, // Default stroke
              ]
            : 2
        );

        // Update stroke color - highlight color for hovered marker
        mapRef.current!.setPaintProperty(
          circleLayerId,
          'circle-stroke-color',
          hoveredHotspotId
            ? [
                'case',
                ['==', ['get', 'location_id'], hoveredHotspotId],
                '#FFD700', // Gold highlight for hovered
                'white', // Default white
              ]
            : 'white'
        );

        // Scale up the circle radius for hovered marker
        const baseRadius =
          layerId === RootLayerIDs.PopularHotspots
            ? [
                'interpolate',
                ['linear'],
                ['get', 'checklist_count'],
                0,
                8,
                200,
                12,
                1000,
                18,
              ]
            : [
                'interpolate',
                ['linear'],
                ['get', 'likely_common_and_uncommon_species_count'],
                0,
                6,
                100,
                12,
                200,
                20,
              ];

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const radiusExpression: any = hoveredHotspotId
          ? [
              'case',
              ['==', ['get', 'location_id'], hoveredHotspotId],
              ['*', baseRadius, 1.5], // 50% bigger when hovered
              baseRadius,
            ]
          : baseRadius;

        mapRef.current!.setPaintProperty(
          circleLayerId,
          'circle-radius',
          radiusExpression
        );

        // Bring hovered marker to front by setting high sort key
        // Default: biggest value drawn first (negative for descending)
        const defaultSortKey = [
          '-',
          [
            'get',
            layerId === RootLayerIDs.PopularHotspots
              ? 'checklist_count'
              : 'likely_common_and_uncommon_species_count',
          ],
        ];
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const sortKeyExpression: any = hoveredHotspotId
          ? [
              'case',
              ['==', ['get', 'location_id'], hoveredHotspotId],
              10000, // Very high value to render on top
              defaultSortKey,
            ]
          : defaultSortKey;

        mapRef.current!.setLayoutProperty(
          circleLayerId,
          'circle-sort-key',
          sortKeyExpression
        );
      }

      // Update label size for hovered marker
      if (mapRef.current!.getLayer(labelLayerId)) {
        mapRef.current!.setLayoutProperty(
          labelLayerId,
          'text-size',
          hoveredHotspotId
            ? [
                'case',
                ['==', ['get', 'location_id'], hoveredHotspotId],
                14, // Larger text when hovered
                11, // Default size
              ]
            : 11
        );
      }
    });
  }, [hoveredHotspotId, mapLoaded]);

  useEffect(() => {
    if (!mapLoaded || !lifeData) return;
    if (activeLayerId !== RootLayerIDs.NewLifers || showsLikely) return;

    // too far out to see sightings from a 50 km search
    if (zoom < 6) {
      return;
    }

    let stale = false;
    setShowLoading(true);
    fetchTargets(
      debouncedCenter.lat,
      debouncedCenter.lng,
      lifeData,
      listKind,
      listScope
    )
      .then((data) => {
        if (stale) return;
        setTargetsFailed(!data);
        if (!data) return;
        setTargets(data);
        const lifersSource = mapRef.current?.getSource(
          RootLayerIDs.NewLifers
        ) as GeoJSONSource | undefined;
        if (!lifersSource) return;
        lifersSource.setData({
          type: 'FeatureCollection',
          features: nearbyObservationsToGeoJson(
            filterResponseToSpecies(data, speciesFilter)
          ),
        });
      })
      .finally(() => {
        if (!stale) setShowLoading(false);
      });
    return () => {
      stale = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    debouncedCenter.lat,
    debouncedCenter,
    mapLoaded,
    lifeData,
    activeLayerId,
    showsLikely,
    speciesFilter,
    listKind,
    listScope,
  ]);

  // Effect to update hotspots when map moves or zooms
  useEffect(() => {
    if (!mapLoaded) return;
    if (
      activeLayerId !== RootLayerIDs.PopularHotspots &&
      activeLayerId !== RootLayerIDs.LikelyCommonSpecies
    )
      return;

    let stale = false; // a slow answer for another month or place must not replace this one
    setShowLoading(true);
    const radiusKm = hotspotRadiusKm(debouncedZoom);

    fetchPopularHotspots(
      debouncedCenter.lat,
      debouncedCenter.lng,
      radiusKm,
      selectedMonth
    )
      .then((data) => {
        if (stale) return;
        const features = hotspotsToGeoJson(data);
        // the two hotspot layers are different views of the same data
        for (const layerId of [
          RootLayerIDs.PopularHotspots,
          RootLayerIDs.LikelyCommonSpecies,
        ]) {
          const source = mapRef.current?.getSource(layerId) as
            | GeoJSONSource
            | undefined;
          source?.setData({ type: 'FeatureCollection', features });
        }
      })
      .finally(() => {
        if (!stale) setShowLoading(false);
      });
    return () => {
      stale = true;
    };
  }, [
    debouncedCenter.lat,
    debouncedCenter.lng,
    debouncedZoom,
    mapLoaded,
    activeLayerId,
    selectedMonth,
  ]);

  // Keep the address bar a link to what is on screen. ("Find a species" writes its own.)
  useEffect(() => {
    if (!mapLoaded) return;
    if (activeLayerId === RootLayerIDs.FindSpecies) {
      // drop the previous layer's link; the species layer adds its own once a species is chosen
      if (parseViewLink(window.location.search).view) {
        window.history.replaceState(
          null,
          '',
          `${window.location.pathname}${window.location.hash}`
        );
      }
      return;
    }
    const search = buildViewLink({
      view: activeLayerId,
      list: listKind,
      scope: listScope,
      likely: likelyMode,
      month: selectedMonth,
      at: {
        lat: debouncedCenter.lat,
        lng: debouncedCenter.lng,
        zoom: debouncedZoom,
      },
    });
    if (search !== window.location.search) {
      window.history.replaceState(
        null,
        '',
        `${window.location.pathname}${search}${window.location.hash}`
      );
    }
  }, [
    mapLoaded,
    activeLayerId,
    listKind,
    listScope,
    likelyMode,
    selectedMonth,
    debouncedCenter,
    debouncedZoom,
  ]);

  const handleClick = useCallback(
    (e: { target: { id: string } }) => {
      const layerId = e.target.id as RootLayerIDs;
      setActiveLayerId(layerId);
      // the list layers are empty without an export: ask for it when they are picked
      if (
        !lifeData &&
        (layerId === RootLayerIDs.HistoricalLifers ||
          layerId === RootLayerIDs.NewLifers)
      ) {
        setShowUploadModal(true);
      }
    },
    [lifeData]
  );

  const getCurrentLocation = useCallback(() => {
    if (navigator.geolocation && mapRef.current) {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          const { latitude, longitude } = position.coords;
          mapRef.current!.flyTo(
            { center: [longitude, latitude], zoom: 12, essential: true },
            TO_PLACE
          );
        },
        (error) => {
          console.error('Error getting current location:', error);
          // eslint-disable-next-line no-undef
          alert(
            'Unable to get your current location. Please make sure location permissions are enabled.'
          );
        }
      );
    } else {
      // eslint-disable-next-line no-undef
      alert('Geolocation is not supported by this browser.');
    }
  }, []);

  const flyToHomeLocation = useCallback(() => {
    if (homeLocation && mapRef.current) {
      mapRef.current.flyTo(
        {
          center: [homeLocation.longitude, homeLocation.latitude],
          zoom: 12,
          essential: true,
        },
        TO_PLACE
      );
    }
  }, [homeLocation]);

  const handleUploadComplete = useCallback((data: LifeData) => {
    setLifeData(data);
    setShowUploadModal(false);
    try {
      localStorage.setItem(HAS_EXPORT_KEY, '1');
    } catch (e) {
      console.warn('Failed to remember that an export is saved:', e);
    }
  }, []);

  const handleHotspotClick = useCallback((hotspot: PopularHotspot) => {
    mapRef.current?.flyTo({
      center: [hotspot.longitude, hotspot.latitude],
      zoom: 14,
      essential: true,
    });
  }, []);

  const handleHotspotHover = useCallback((hotspot: PopularHotspot | null) => {
    setHoveredHotspotId(hotspot?.locality_id ?? null);
  }, []);

  return (
    <div className={`root-container${hasBirdLists ? ' has-bird-lists' : ''}`}>
      <WaitAndUploadModal
        showModal={showUploadModal}
        onClose={() => {
          setShowUploadModal(false);
        }}
        onUploadComplete={handleUploadComplete}
      />
      <div className={`topBar${showMore ? ' more-open' : ''}`}>
        {/* Phones: one row to pick the layer; search and the buttons fold away under "More". */}
        <div className="layer-row mobile-only">
          <select
            aria-label="Map layer"
            value={activeLayerId}
            onChange={(e) => handleClick({ target: { id: e.target.value } })}
          >
            {LAYER_CHOICES.map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
          <button
            type="button"
            aria-expanded={showMore}
            onClick={() => setShowMore((v) => !v)}
          >
            {showMore ? 'Less' : 'More'}
          </button>
        </div>
        <div className="top-bar-more">
          <div ref={geocoderContainerRef} className="geocoder-container" />
          <div style={{ marginBottom: '8px' }}>
            <button
              onClick={() => setShowUploadModal(true)}
              title="Use your eBird data export to map your life list and the species you still need. It is read in this browser and not uploaded."
            >
              {lifeData ? 'Change CSV' : 'Add eBird CSV'}
            </button>
            {homeLocation && (
              <button
                onClick={flyToHomeLocation}
                title={`Home location: ${homeLocation.location_name} (${homeLocation.checklist_count} checklists) - Your home location is calculated as the hotspot where you've submitted the most checklists`}
              >
                🏠 Home
              </button>
            )}
            <button onClick={getCurrentLocation} title="Go to current location">
              📍 Current Location
            </button>
          </div>
        </div>
        <div className="desktop-only">
          <LayerToggle
            id={RootLayerIDs.FindSpecies}
            label="Find a species"
            helpText="Where a species is most reliably found: the share of birding outings at each hotspot that report it, from eBird checklists. No upload needed."
            checked={activeLayerId === RootLayerIDs.FindSpecies}
            onClick={handleClick}
          />
          <LayerToggle
            id={RootLayerIDs.HistoricalLifers}
            label="Historical lifers"
            helpText="Displays on the map where you saw each of your lifers for the first time. Needs your eBird CSV, which stays in this browser."
            checked={activeLayerId === RootLayerIDs.HistoricalLifers}
            onClick={handleClick}
          />
          <LayerToggle
            id={RootLayerIDs.NewLifers}
            label="Targets"
            helpText="Species that are not yet on one of your lists, reported lately or likely this month: life, year, month or day, for the county, state, country or world. Needs your eBird CSV, which stays in this browser."
            checked={activeLayerId === RootLayerIDs.NewLifers}
            onClick={handleClick}
          />
          <LayerToggle
            id={RootLayerIDs.PopularHotspots}
            label="Popular hotspots"
            helpText="Shows hotspots by the average number of checklists submitted per week."
            checked={activeLayerId === RootLayerIDs.PopularHotspots}
            onClick={handleClick}
          />
          <LayerToggle
            id={RootLayerIDs.LikelyCommonSpecies}
            label="Species diversity"
            helpText="Shows hotspots by the average number of species seen there each month."
            checked={activeLayerId === RootLayerIDs.LikelyCommonSpecies}
            onClick={handleClick}
          />
        </div>
        {/* Phones: the species panel is a sheet at the bottom, so say here, next to where the
            search box will appear, that it is loading or could not load. */}
        {activeLayerId === RootLayerIDs.FindSpecies &&
          !speciesPanelProps.region && (
            <p className="species-status mobile-only">
              {speciesPanelProps.region === undefined ? (
                'Loading species…'
              ) : (
                <>
                  Species map unavailable.
                  <button type="button" onClick={speciesPanelProps.onRetry}>
                    Try again
                  </button>
                </>
              )}
            </p>
          )}
        {activeLayerId === RootLayerIDs.FindSpecies &&
          speciesPanelProps.region && (
            <div className="mobile-only">
              <SpeciesPicker
                options={speciesPanelProps.options}
                selected={speciesPanelProps.selected}
                onSelect={speciesPanelProps.onSelect}
                region={speciesPanelProps.region}
                index={speciesPanelProps.index}
                areasOf={speciesPanelProps.areasOf}
                missing={speciesPanelProps.missing}
                place={speciesPanelProps.place}
                onRegion={speciesPanelProps.onRegion}
              />
            </div>
          )}
        {needsUpload && (
          <p className="upload-hint">
            This layer maps your own lists.{' '}
            <button onClick={() => setShowUploadModal(true)}>
              Add your eBird CSV
            </button>
          </p>
        )}
        {lifeData &&
          outdated.length > 0 &&
          !outdatedDismissed &&
          (activeLayerId === RootLayerIDs.HistoricalLifers ||
            activeLayerId === RootLayerIDs.NewLifers) && (
            <div className="outdated-export" role="status">
              <p>
                <strong>Your eBird export is out of date.</strong> eBird has
                renamed or split {outdated.length} of your species since you
                downloaded it (
                {outdated
                  .slice(0, 3)
                  .map((l) => l.common_name)
                  .join(', ')}
                {outdated.length > 3 ? '…' : ''}), so some targets may be birds
                you already have.
              </p>
              <a
                href="https://ebird.org/downloadMyData"
                target="_blank"
                rel="noreferrer"
              >
                Get a fresh export ↗
              </a>
              <button
                type="button"
                onClick={() => {
                  setOutdatedDismissed(true);
                  try {
                    localStorage.setItem(
                      OUTDATED_DISMISSED_KEY,
                      lifeData.loadedAt
                    );
                  } catch {
                    // not remembered: it will show again next visit
                  }
                }}
              >
                Dismiss
              </button>
            </div>
          )}
        {activeLayerId === RootLayerIDs.NewLifers && lifeData && (
          <div className="targets-controls">
            <label>
              Needed for my
              <select
                aria-label="List"
                value={listKind}
                onChange={(e) => setListKind(e.target.value as ListKind)}
              >
                {LIST_KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {kindLabel(kind)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              in the
              <select
                aria-label="Region"
                value={listScope}
                onChange={(e) => setListScope(e.target.value as ListScope)}
              >
                {LIST_SCOPES.map((scope) => (
                  <option key={scope} value={scope}>
                    {SCOPE_LABELS[scope]}
                  </option>
                ))}
              </select>
            </label>
            {hasBirdLists && (
              <div className="targets-when" role="group" aria-label="Targets">
                <button
                  type="button"
                  className={likelyMode ? '' : 'selected'}
                  aria-pressed={!likelyMode}
                  onClick={() => setLikelyMode(false)}
                >
                  Realtime
                </button>
                <button
                  type="button"
                  className={likelyMode ? 'selected' : ''}
                  aria-pressed={likelyMode}
                  onClick={() => setLikelyMode(true)}
                >
                  Likely
                </button>
              </div>
            )}
            <span className="targets-note">
              {showsLikely
                ? zoom < LIKELY_MIN_ZOOM
                  ? 'Zoom in to see which birds are likely.'
                  : targetsFailed
                    ? COULD_NOT_LOAD
                    : 'Circles: new birds to expect on an average outing.'
                : zoom < 6
                  ? 'Zoom in to see recent sightings.'
                  : targetsFailed
                    ? COULD_NOT_LOAD
                    : 'Last 2 weeks within 50 km, or 30 days elsewhere in the state.'}
            </span>
          </div>
        )}
        {(activeLayerId === RootLayerIDs.PopularHotspots ||
          activeLayerId === RootLayerIDs.LikelyCommonSpecies ||
          (showsLikely && lifeData)) && (
          <MonthSelector
            selectedMonth={selectedMonth}
            onMonthChange={setSelectedMonth}
          />
        )}
      </div>
      <div id="map-container" ref={mapContainerRef} />
      {showLoading && <BarLoader className="loadingBar" width={200} />}
      {MODE === 'development' && (
        <div className="sidebar">
          Longitude: {center.lng.toFixed(4)} | Latitude: {center.lat.toFixed(4)}{' '}
          | Zoom: {zoom.toFixed(2)} | Mode: {MODE}
        </div>
      )}
      {showsLikely && likely && (
        <LikelyPanel
          targets={likelyHere}
          month={likely.month}
          capped={likely.capped}
          chosen={shownBird}
          onChoose={setChosenBird}
          onOpen={(hotspot) =>
            setOpenHotspot({ hotspot, month: selectedMonth })
          }
        />
      )}
      {openHotspot && (
        <HotspotBirdsDialog
          key={`${openHotspot.hotspot.id}-${openHotspot.month}`}
          hotspot={openHotspot.hotspot}
          month={openHotspot.month}
          needed={needed}
          needLabel={`${kindLabel(listKind).toLowerCase()}, ${SCOPE_LABELS[listScope].toLowerCase()}`}
          onClose={() => setOpenHotspot(undefined)}
        />
      )}
      {activeLayerId === RootLayerIDs.NewLifers &&
        !showsLikely &&
        // a filter that leaves nothing in view still needs its Reset button
        (Object.keys(visibleSpeciesWithLocation).length > 0 ||
          speciesFilter !== 'all') && (
          <SpeciesSelectionList
            filter={speciesFilter}
            tags={speciesTags}
            visibleSpeciesWithLocation={visibleSpeciesWithLocation}
            onUpdateToCheckedCodes={(checkedCodes) => {
              console.debug(`updating species filter to ${checkedCodes}`);
              setSpeciesFilter(checkedCodes);
            }}
          />
        )}
      {activeLayerId === RootLayerIDs.FindSpecies && (
        <SpeciesPanel {...speciesPanelProps} />
      )}
      {(activeLayerId === RootLayerIDs.PopularHotspots ||
        activeLayerId === RootLayerIDs.LikelyCommonSpecies) && (
        <HotspotsList
          visibleHotspots={debouncedVisibleHotspots}
          activeLayerId={activeLayerId}
          onHotspotClick={handleHotspotClick}
          onHotspotHover={handleHotspotHover}
          hoveredHotspotId={hoveredHotspotId}
        />
      )}
    </div>
  );
}

const LAYER_CHOICES: [RootLayerIDs, string][] = [
  [RootLayerIDs.FindSpecies, 'Find a species'],
  [RootLayerIDs.HistoricalLifers, 'Historical lifers'],
  [RootLayerIDs.NewLifers, 'Targets'],
  [RootLayerIDs.PopularHotspots, 'Popular hotspots'],
  [RootLayerIDs.LikelyCommonSpecies, 'Species diversity'],
];

export type VisibleSpeciesWithLocation = {
  [key: string]: { species: Species; lifers: Lifer[] };
};

function groupVisibleSpeciesByLocation(
  visibleSpecies: Lifer[]
): VisibleSpeciesWithLocation {
  const visibleSpeciesWithLocation: VisibleSpeciesWithLocation = {};
  visibleSpecies.forEach((lifer) => {
    if (!visibleSpeciesWithLocation[lifer.species_code]) {
      visibleSpeciesWithLocation[lifer.species_code] = {
        species: {
          common_name: lifer.common_name,
          species_code: lifer.species_code,
          taxonomic_order: lifer.taxonomic_order,
        },
        lifers: [],
      };
    }

    visibleSpeciesWithLocation[lifer.species_code].lifers.push(lifer);
  });

  return visibleSpeciesWithLocation;
}

function parseSpeciesCodeStringToSet(speciesCodes: string) {
  return [...new Set(speciesCodes.split(','))].filter(
    (code) => code.trim().length > 1
  );
}

function createCustomHTMLMarker(props: {
  [x: string]: unknown;
  species_codes: string;
}) {
  const speciesCodes = parseSpeciesCodeStringToSet(
    props.species_codes as string
  );

  let classification = '';
  if (speciesCodes.length <= 10) {
    classification = 'small';
  } else if (speciesCodes.length <= 50) {
    classification = 'medium';
  } else {
    classification = 'large';
  }
  let radius = 30;
  let backgroundColor = '#fadd00';
  switch (classification) {
    case 'small':
      break;
    case 'medium':
      radius = 30;
      backgroundColor = '#F2C74D';
      break;
    case 'large':
      radius = 50;
      backgroundColor = '#ff70ba';
      break;
  }
  const width = radius;
  const height = radius;

  const html = `<div>
        <circle class="cluster-classification" class="cluster-classification-${classification}" style="width: ${width}px; height: ${height}px; background-color: ${backgroundColor};">
          <text dominant-baseline="central">
            ${speciesCodes.length}
          </text>
        </circle>
      </div>`;

  const el = document.createElement('div');
  el.innerHTML = html;
  return el.firstChild!;
}
