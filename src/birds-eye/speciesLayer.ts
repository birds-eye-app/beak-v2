// Map side of "Find a species": eBird hotspots colored by how often outings there find the bird,
// faded by how much evidence stands behind the number. From far out, and on request ("Likely
// areas") at every zoom, squares colored the same way, which also count the outings away from any
// hotspot. See speciesMap.ts for the data.
import mapboxgl, { GeoJSONSource, Map } from 'mapbox-gl';
import { RootLayerIDs } from './constants';
import { escapeHtml, hotspotBirdsButton, hotspotUrl } from './map';
import {
  ALL_PINS_ZOOM,
  cellCenter,
  cellId,
  cellLabel,
  cellsToGeoJson,
  countryFlag,
  countryOf,
  FINE_ZOOM,
  formatPercent,
  FREQUENCY_STOPS,
  hotspotsToGeoJson,
  hotspotWarnings,
  MID_ZOOM,
  placeName,
  zoomInTarget,
  SpeciesCell,
  SpeciesCellsResponse,
  SpeciesHotspot,
  SUPPORT_LABEL,
  SUPPORT_OPACITY,
  supportReason,
} from './speciesMap';

const SOURCE = RootLayerIDs.FindSpecies;
const FILL = `${SOURCE}.fill`;
const ABSENT = `${SOURCE}.absent`;
const OUTLINE = `${SOURCE}.outline`;
const HIGHLIGHT = `${SOURCE}.highlight`;
const HOTSPOTS = `${SOURCE}.hotspots`;
const PINS = `${SOURCE}.pins`;
const PIN_LABELS = `${SOURCE}.pin-labels`;
const PIN_HIGHLIGHT = `${SOURCE}.pin-highlight`;
const AREA_LAYERS = [FILL, ABSENT, OUTLINE, HIGHLIGHT];
const PIN_LAYERS = [PINS, PIN_LABELS, PIN_HIGHLIGHT];
const LABEL_ZOOM = 11; // hotspot names appear from here in
// Once the pins carry names they say where to go, and the squares over them hide the
// streets and parks. So the squares fade to a wash between these zooms. They stay
// tappable: outings away from any hotspot are only counted in the square.
const FADE_FROM = 11;
const FADE_TO = 13;
const FADED = 0.3; // share of the usual opacity left once zoomed in

const supportOpacity = (factor: number): mapboxgl.Expression => [
  'match',
  ['get', 'support'],
  'strong',
  SUPPORT_OPACITY.strong * factor,
  'some',
  SUPPORT_OPACITY.some * factor,
  SUPPORT_OPACITY.thin * factor,
];
const pinRadius = (factor: number): mapboxgl.Expression => [
  'match',
  ['get', 'support'],
  'strong',
  7 * factor,
  'some',
  5.5 * factor,
  4 * factor,
];
const fading = (full: number): mapboxgl.Expression => [
  'interpolate',
  ['linear'],
  ['zoom'],
  FADE_FROM,
  full,
  FADE_TO,
  full * FADED,
];

/** Marks a move as going into a summed square, so the list and its count follow. */
export const INTO_SQUARE = { intoSquare: true };

// what the pins on each map currently stand for, so a tap can describe one
export type HotspotContext = {
  speciesName: string;
  period: string;
  month: number; // 0 = all year
  release: string; // eBird's data ends with it
  flags?: boolean; // more than one country is on the map: say which one a hotspot is in
};
type PinContext = {
  byId: Record<string, SpeciesHotspot>;
  about: HotspotContext;
};
const pinContext = new WeakMap<Map, PinContext>();

/** What the card says about one hotspot. Pure, so it can be tested. */
export function hotspotPopupHtml(
  h: SpeciesHotspot,
  { speciesName, period, month, release, flags }: HotspotContext
): string {
  const country = flags && h.region ? countryOf(h.region) : null;
  const outings = `${h.found.toLocaleString()} of ${h.checklists.toLocaleString()} ${
    period === 'night' ? 'after-dark ' : ''
  }outings`;
  const observers = `${h.observers.toLocaleString()} observer${h.observers === 1 ? '' : 's'}`;
  return [
    '<div class="species-popup">',
    `<h4>${escapeHtml(h.name)}</h4>`,
    `<p class="species-popup-area">eBird hotspot${country ? ` · ${countryFlag(country)} ${escapeHtml(placeName(country))}` : ''}</p>`,
    `<p><strong>${formatPercent(h.frequency)}</strong> of outings here found ${escapeHtml(speciesName)} (${outings}).</p>`,
    ...hotspotWarnings(h, month, release).map(
      (text) => `<p class="species-popup-warning">⚠ ${escapeHtml(text)}</p>`
    ),
    ...(h.by_experience
      ? [
          '<dl class="species-popup-split">',
          `<dt>New here, on your own</dt><dd>about ${formatPercent(h.by_experience.new)}</dd>`,
          `<dt>🔭 Experienced here, or with a guide</dt><dd>about ${formatPercent(h.by_experience.experienced)}</dd>`,
          '</dl>',
        ]
      : []),
    // not next to old reports, where it would read as today's odds
    ...(h.by_experience || h.old
      ? []
      : [
          `<p>Likely range ${formatPercent(h.low)}–${formatPercent(h.high)}.</p>`,
        ]),
    `<p class="species-popup-support"><strong>${SUPPORT_LABEL[h.support]}.</strong> ${h.checklists.toLocaleString()} outings by ${observers}.</p>`,
    hotspotBirdsButton(h, month),
    `<a class="ebird-hotspot-link" href="${hotspotUrl(h.id)}" target="_blank" rel="noreferrer">Open on eBird ↗</a>`,
    '</div>',
  ].join('\n');
}

const FOUND: mapboxgl.FilterSpecification = ['>', ['get', 'found'], 0];
const NOT_FOUND: mapboxgl.FilterSpecification = ['==', ['get', 'found'], 0];

/** What the hover / tap card says about one square. Pure, so it can be tested. */
export function cellPopupHtml(
  cell: SpeciesCell,
  response: Pick<SpeciesCellsResponse, 'species' | 'period'> &
    Partial<Pick<SpeciesCellsResponse, 'scale' | 'cell_deg'>>
): string {
  const outings = `${cell.found.toLocaleString()} of ${cell.checklists.toLocaleString()} ${
    response.period === 'night' ? 'after-dark ' : ''
  }outings`;
  if ((response.scale ?? 1) > 1) return blockPopupHtml(cell, response, outings);
  const lines = [
    '<div class="species-popup">',
    `<h4>${escapeHtml(cellLabel(cell))}</h4>`,
  ];
  if (cell.name && cell.area) {
    lines.push(`<p class="species-popup-area">${escapeHtml(cell.area)}</p>`);
  }
  if (cell.found === 0) {
    lines.push(
      `<p><strong>Not found</strong> on any of ${cell.checklists.toLocaleString()} outings by ${cell.observers.toLocaleString()} observers.</p>`
    );
  } else {
    lines.push(
      `<p><strong>${formatPercent(cell.frequency)}</strong> of outings found ${escapeHtml(response.species.name ?? '')} (${outings}).</p>`,
      `<p>Likely range ${formatPercent(cell.low)}–${formatPercent(cell.high)}.</p>`
    );
  }
  lines.push(
    `<p class="species-popup-support"><strong>${SUPPORT_LABEL[cell.support]}.</strong> ${escapeHtml(supportReason(cell))}</p>`
  );
  if (cell.hotspot_id) {
    lines.push(
      `<a class="ebird-hotspot-link" href="${hotspotUrl(cell.hotspot_id)}" target="_blank" rel="noreferrer">${
        cell.hotspots > 1
          ? `Busiest of ${cell.hotspots} eBird hotspots here ↗`
          : 'eBird hotspot ↗'
      }</a>`
    );
  }
  lines.push('</div>');
  return lines.join('\n');
}

/** The card for a bigger, summed square: what it adds up, and that there is more underneath. */
function blockPopupHtml(
  cell: SpeciesCell,
  response: Pick<SpeciesCellsResponse, 'species'> &
    Partial<Pick<SpeciesCellsResponse, 'cell_deg'>>,
  outings: string
): string {
  const km = Math.round(((response.cell_deg ?? 0) * 111) / 10) * 10;
  const squares = cell.squares ?? 1;
  const lines = [
    '<div class="species-popup">',
    `<h4>Around ${escapeHtml(cellLabel(cell).replace(/^Near /, ''))}</h4>`,
    `<p class="species-popup-area">An area about ${km} km across</p>`,
  ];
  if (cell.found === 0) {
    lines.push(
      `<p><strong>Not found</strong> on any of ${cell.checklists.toLocaleString()} outings here.</p>`
    );
  } else {
    lines.push(
      `<p><strong>${formatPercent(cell.frequency)}</strong> of outings found ${escapeHtml(response.species.name ?? '')} (${outings}).</p>`,
      `<p>Found in ${(cell.squares_found ?? 0).toLocaleString()} of the ${squares.toLocaleString()} places birded here.</p>`
    );
  }
  lines.push(
    `<p class="species-popup-support">${
      cell.support === 'thin' ? `<strong>${SUPPORT_LABEL.thin}.</strong> ` : ''
    }Zoom in for the places.</p>`,
    '</div>'
  );
  return lines.join('\n');
}

/**
 * Add the (empty) source and its layers. `getCell` resolves a square id to the current
 * response's cell, so the handlers registered here keep working as the data changes.
 */
export function addSpeciesLayers(
  map: Map,
  getCell: (
    id: string
  ) => { cell: SpeciesCell; response: SpeciesCellsResponse } | undefined
) {
  const visibility = 'none'; // until setSpeciesVisibility says what to show
  map.addSource(SOURCE, {
    type: 'geojson',
    data: { type: 'FeatureCollection', features: [] },
  });

  // under the basemap's labels, so place names stay readable through the squares
  const firstSymbol = map
    .getStyle()
    ?.layers?.find((layer) => layer.type === 'symbol')?.id;

  map.addLayer(
    {
      id: FILL,
      type: 'fill',
      source: SOURCE,
      filter: FOUND,
      layout: { visibility, 'fill-sort-key': ['get', 'sort'] },
      paint: {
        'fill-color': [
          'interpolate',
          ['linear'],
          ['get', 'shade'],
          ...FREQUENCY_STOPS.flat(),
        ],
        'fill-opacity': [
          'interpolate',
          ['linear'],
          ['zoom'],
          FADE_FROM,
          supportOpacity(1),
          FADE_TO,
          supportOpacity(FADED),
        ],
      },
    },
    firstSymbol
  );
  // well surveyed, never found: an empty dashed square, clearly not a pale purple one
  map.addLayer(
    {
      id: ABSENT,
      type: 'line',
      source: SOURCE,
      filter: NOT_FOUND,
      layout: { visibility },
      paint: {
        'line-color': '#6b7280',
        'line-width': 1,
        // fainter from far out, where there are a great many of them
        'line-opacity': [
          'interpolate',
          ['linear'],
          ['zoom'],
          6,
          0.25,
          10,
          0.55,
          FADE_FROM,
          0.55,
          FADE_TO,
          0.55 * FADED,
        ],
        'line-dasharray': [2, 2],
      },
    },
    firstSymbol
  );
  // a hairline in the surface color separates neighboring squares of similar shade
  map.addLayer(
    {
      id: OUTLINE,
      type: 'line',
      source: SOURCE,
      filter: FOUND,
      layout: { visibility },
      paint: {
        'line-color': '#ffffff',
        'line-width': 1,
        'line-opacity': fading(0.7),
      },
    },
    firstSymbol
  );
  // Hotspot pins. From far out only the best of each crowd: see pinZooms.
  map.addSource(HOTSPOTS, {
    type: 'geojson',
    data: { type: 'FeatureCollection', features: [] },
  });
  map.addLayer({
    id: PINS,
    type: 'circle',
    source: HOTSPOTS,
    // the same rule as pinDrawn
    filter: [
      'any',
      ['>=', ['zoom'], ALL_PINS_ZOOM],
      ['in', ['to-string', ['floor', ['zoom']]], ['get', 'zooms']],
    ],
    layout: { visibility, 'circle-sort-key': ['-', 0, ['get', 'sort']] },
    paint: {
      // hollow: the share is of outings long ago
      'circle-color': [
        'case',
        ['get', 'old'],
        '#ffffff',
        [
          'interpolate',
          ['linear'],
          ['get', 'frequency'],
          ...FREQUENCY_STOPS.flat(),
        ],
      ],
      'circle-radius': [
        'interpolate',
        ['linear'],
        ['zoom'],
        5,
        pinRadius(0.7),
        FINE_ZOOM,
        pinRadius(1),
      ],
      'circle-opacity': ['match', ['get', 'support'], 'thin', 0.6, 1],
      'circle-stroke-color': '#111827',
      'circle-stroke-width': ['match', ['get', 'support'], 'thin', 0.75, 1.5],
    },
  });
  map.addLayer({
    id: PIN_LABELS,
    type: 'symbol',
    source: HOTSPOTS,
    minzoom: LABEL_ZOOM,
    layout: {
      visibility,
      'text-field': ['get', 'label'],
      'text-size': 11,
      'text-anchor': 'top',
      'text-offset': [0, 0.8],
      'text-max-width': 9,
      'symbol-sort-key': ['get', 'sort'],
    },
    paint: {
      'text-color': '#111827',
      'text-halo-color': '#ffffff',
      'text-halo-width': 1.5,
    },
  });
  map.addLayer({
    id: HIGHLIGHT,
    type: 'line',
    source: SOURCE,
    filter: ['==', ['get', 'id'], ''],
    layout: { visibility },
    paint: { 'line-color': '#111827', 'line-width': 3 },
  });
  // a ring round the hotspot pointed at in the list, also where its pin has given way
  map.addLayer({
    id: PIN_HIGHLIGHT,
    type: 'circle',
    source: HOTSPOTS,
    filter: ['==', ['get', 'id'], ''],
    layout: { visibility },
    paint: {
      'circle-radius': 10,
      'circle-opacity': 0,
      'circle-stroke-color': '#111827',
      'circle-stroke-width': 3,
    },
  });

  // Hover shows the card; a click (or a tap, where there is no hover) pins it.
  const hover = new mapboxgl.Popup({
    closeButton: false,
    closeOnClick: false,
    maxWidth: '280px',
  });
  let pinned: mapboxgl.Popup | null = null;
  let hoveredId = '';

  const shows = (layer: string) =>
    !!map.getLayer(layer) &&
    map.getLayoutProperty(layer, 'visibility') === 'visible';

  const cardFor = (e: mapboxgl.MapMouseEvent) => {
    if (!shows(FILL)) return undefined;
    // a hit-test at the pointer: the fill layer (found) wins over the dashed outline
    const feature = map
      .queryRenderedFeatures(e.point, { layers: [FILL] })
      .concat(
        map.queryRenderedFeatures(
          [
            [e.point.x - 4, e.point.y - 4],
            [e.point.x + 4, e.point.y + 4],
          ],
          { layers: [ABSENT] }
        )
      )[0];
    const id = feature?.properties?.id as string | undefined;
    const hit = id ? getCell(id) : undefined;
    return hit ? { id: id!, ...hit } : undefined;
  };

  map.on('mousemove', (e) => {
    if (!shows(PINS)) return;
    const onPin = pinAt(e, 2);
    if (onPin) {
      map.getCanvas().style.cursor = 'pointer';
      const { hotspot, context } = onPin;
      if (pinned || hotspot.id === hoveredId) return;
      hoveredId = hotspot.id;
      setSpeciesHighlight(map, null);
      hover
        .setLngLat([hotspot.lon, hotspot.lat])
        .setOffset(10)
        .setHTML(hotspotPopupHtml(hotspot, context.about))
        .addTo(map);
      return;
    }
    const hit = cardFor(e);
    map.getCanvas().style.cursor = hit ? 'pointer' : '';
    if (!hit) {
      hoveredId = '';
      hover.remove();
      if (!pinned) setSpeciesHighlight(map, null);
      return;
    }
    if (pinned) return;
    if (hit.id !== hoveredId) {
      hoveredId = hit.id;
      hover
        .setLngLat(cellCenter(hit.cell, hit.response.cell_deg))
        .setOffset(0)
        .setHTML(cellPopupHtml(hit.cell, hit.response))
        .addTo(map);
      setSpeciesHighlight(map, hit.id);
    }
  });
  // a pin sits on top of its square: a tap near one is about the hotspot
  const pinAt = (e: mapboxgl.MapMouseEvent, reach: number) => {
    const context = pinContext.get(map);
    if (!context) return undefined;
    const feature = map.queryRenderedFeatures(
      [
        [e.point.x - reach, e.point.y - reach],
        [e.point.x + reach, e.point.y + reach],
      ],
      { layers: [PINS] }
    )[0];
    const hotspot = context.byId[feature?.properties?.id as string];
    return hotspot ? { hotspot, context } : undefined;
  };

  map.on('click', (e) => {
    if (!shows(PINS)) return;
    const onPin = pinAt(e, 9);
    if (onPin) {
      pinHotspot(onPin.hotspot, onPin.context);
      return;
    }
    const hit = cardFor(e);
    if (!hit) return;
    const scale = hit.response.scale ?? 1;
    if (scale > 1) {
      // a summed square is a way in, not a place: go to what it is made of
      hover.remove();
      map.flyTo(
        {
          center: cellCenter(hit.cell, hit.response.cell_deg),
          zoom: zoomInTarget(scale),
          essential: true,
        },
        INTO_SQUARE
      );
      return;
    }
    pin(hit.cell, hit.response);
  });

  const pinHotspot = (hotspot: SpeciesHotspot, context: PinContext) => {
    hover.remove();
    pinned?.remove();
    setSpeciesHighlight(map, null);
    const popup = new mapboxgl.Popup({ maxWidth: '280px', offset: 10 })
      .setLngLat([hotspot.lon, hotspot.lat])
      .setHTML(hotspotPopupHtml(hotspot, context.about))
      .addTo(map);
    popup.on('close', () => {
      if (pinned === popup) pinned = null;
    });
    pinned = popup;
  };
  const pin = (cell: SpeciesCell, response: SpeciesCellsResponse) => {
    hover.remove();
    pinned?.remove();
    const popup = new mapboxgl.Popup({ maxWidth: '280px' })
      .setLngLat(cellCenter(cell, response.cell_deg))
      .setHTML(cellPopupHtml(cell, response))
      .addTo(map);
    popup.on('close', () => {
      if (pinned === popup) {
        pinned = null;
        setSpeciesHighlight(map, null);
      }
    });
    pinned = popup;
    setSpeciesHighlight(map, cellId(cell));
  };
  const clear = () => {
    hover.remove();
    pinned?.remove();
    hoveredId = '';
  };
  return {
    /** Fly to a square and pin its card, as if it had been clicked. */
    open(cell: SpeciesCell, response: SpeciesCellsResponse) {
      const scale = response.scale ?? 1;
      if (scale > 1) {
        // a summed square is a way in, not a place: go to what it is made of
        clear();
        map.flyTo(
          {
            center: cellCenter(cell, response.cell_deg),
            zoom: Math.max(map.getZoom(), zoomInTarget(scale)),
            essential: true,
          },
          INTO_SQUARE
        );
        return;
      }
      map.flyTo({
        center: cellCenter(cell, response.cell_deg),
        zoom: Math.max(map.getZoom(), 12),
        essential: true,
      });
      pin(cell, response);
    },
    /** Fly to a hotspot and pin its card, as if it had been clicked. */
    openHotspot(hotspot: SpeciesHotspot) {
      map.flyTo({
        center: [hotspot.lon, hotspot.lat],
        zoom: Math.max(map.getZoom(), 12),
        essential: true,
      });
      const context = pinContext.get(map);
      if (context) pinHotspot(hotspot, context);
    },
    /** Close any card: the data under it changed, or the layer was hidden. */
    clear,
  };
}

export type SpeciesLayerController = ReturnType<typeof addSpeciesLayers>;

export function setSpeciesData(
  map: Map,
  response: SpeciesCellsResponse | null
) {
  const source = map.getSource(SOURCE) as GeoJSONSource | undefined;
  source?.setData({
    type: 'FeatureCollection',
    features: response ? cellsToGeoJson(response) : [],
  });
}

/** The hotspot pins for the current selection (none: an empty list). */
export function setSpeciesHotspots(
  map: Map,
  hotspots: SpeciesHotspot[],
  zooms?: string[],
  about: HotspotContext = {
    speciesName: '',
    period: 'day',
    month: 0,
    release: '',
  }
) {
  pinContext.set(map, {
    byId: Object.fromEntries(hotspots.map((h) => [h.id, h])),
    about,
  });
  const source = map.getSource(HOTSPOTS) as GeoJSONSource | undefined;
  source?.setData({
    type: 'FeatureCollection',
    features: hotspotsToGeoJson(hotspots, zooms),
  });
}

/**
 * What of this layer to show: nothing; the hotspots, giving way to the biggest squares from far
 * out; or squares at every zoom (`areas`). Pins never share the map with squares bigger than the
 * 2 km ones: those are shaded relative to the best of them, so the same purple would mean two
 * things at once.
 */
export function setSpeciesVisibility(
  map: Map,
  active: boolean,
  areas: boolean
) {
  const set = (layers: string[], visible: boolean) =>
    layers
      .filter((id) => map.getLayer(id))
      .forEach((id) =>
        map.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none')
      );
  set(AREA_LAYERS, active);
  set(PIN_LAYERS, active);
  AREA_LAYERS.filter((id) => map.getLayer(id)).forEach((id) =>
    map.setLayerZoomRange(id, 0, areas ? 24 : MID_ZOOM)
  );
  if (map.getLayer(PINS)) {
    map.setLayerZoomRange(PINS, areas ? FINE_ZOOM : MID_ZOOM, 24);
  }
}

/** Outline the square, or ring the hotspot, with this id. */
export function setSpeciesHighlight(map: Map, id: string | null) {
  if (map.getLayer(PIN_HIGHLIGHT)) {
    map.setFilter(PIN_HIGHLIGHT, ['==', ['get', 'id'], id ?? '']);
  }
  if (map.getLayer(HIGHLIGHT)) {
    map.setFilter(HIGHLIGHT, ['==', ['get', 'id'], id ?? '']);
  }
}
