// Map side of "Find a species": squares colored by how often outings there find the bird,
// faded by how much evidence stands behind the number. See speciesMap.ts for the data.
import mapboxgl, { GeoJSONSource, Map } from 'mapbox-gl';
import { RootLayerIDs } from './constants';
import { escapeHtml, hotspotUrl } from './map';
import {
  cellCenter,
  cellId,
  cellLabel,
  cellsToGeoJson,
  FINE_ZOOM,
  formatPercent,
  FREQUENCY_STOPS,
  hotspotsToGeoJson,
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
export const speciesLayerIds = [
  FILL,
  ABSENT,
  OUTLINE,
  HIGHLIGHT,
  PINS,
  PIN_LABELS,
];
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
const fading = (full: number): mapboxgl.Expression => [
  'interpolate',
  ['linear'],
  ['zoom'],
  FADE_FROM,
  full,
  FADE_TO,
  full * FADED,
];

// what the pins on each map currently stand for, so a tap can describe one
type PinContext = {
  byId: Record<string, SpeciesHotspot>;
  speciesName: string;
  period: string;
};
const pinContext = new WeakMap<Map, PinContext>();

/** What the card says about one hotspot. Pure, so it can be tested. */
export function hotspotPopupHtml(
  h: SpeciesHotspot,
  speciesName: string,
  period: string
): string {
  const outings = `${h.found.toLocaleString()} of ${h.checklists.toLocaleString()} ${
    period === 'night' ? 'after-dark ' : ''
  }outings`;
  const observers = `${h.observers.toLocaleString()} observer${h.observers === 1 ? '' : 's'}`;
  return [
    '<div class="species-popup">',
    `<h4>${escapeHtml(h.name)}</h4>`,
    '<p class="species-popup-area">eBird hotspot</p>',
    `<p><strong>${formatPercent(h.frequency)}</strong> of outings here found ${escapeHtml(speciesName)} (${outings}).</p>`,
    `<p>Likely range ${formatPercent(h.low)}–${formatPercent(h.high)}.</p>`,
    `<p class="species-popup-support"><strong>${SUPPORT_LABEL[h.support]}.</strong> ${h.checklists.toLocaleString()} outings by ${observers}.</p>`,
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
      `<p><strong>${formatPercent(cell.frequency)}</strong> of outings found ${escapeHtml(response.species.name)} (${outings}).</p>`,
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
      `<p><strong>${formatPercent(cell.frequency)}</strong> of outings found ${escapeHtml(response.species.name)} (${outings}).</p>`,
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
  visibility: 'visible' | 'none',
  getCell: (
    id: string
  ) => { cell: SpeciesCell; response: SpeciesCellsResponse } | undefined
) {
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
  // Hotspot pins, from the zoom where the 2 km squares take over: which places in a square.
  map.addSource(HOTSPOTS, {
    type: 'geojson',
    data: { type: 'FeatureCollection', features: [] },
  });
  map.addLayer({
    id: PINS,
    type: 'circle',
    source: HOTSPOTS,
    minzoom: FINE_ZOOM,
    layout: { visibility, 'circle-sort-key': ['-', 0, ['get', 'sort']] },
    paint: {
      'circle-color': [
        'interpolate',
        ['linear'],
        ['get', 'frequency'],
        ...FREQUENCY_STOPS.flat(),
      ],
      'circle-radius': [
        'match',
        ['get', 'support'],
        'strong',
        7,
        'some',
        5.5,
        4,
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

  // Hover shows the card; a click (or a tap, where there is no hover) pins it.
  const hover = new mapboxgl.Popup({
    closeButton: false,
    closeOnClick: false,
    maxWidth: '280px',
  });
  let pinned: mapboxgl.Popup | null = null;
  let hoveredId = '';

  const cardFor = (e: mapboxgl.MapMouseEvent) => {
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
    if (!map.getLayer(FILL)) return;
    if (map.getLayoutProperty(FILL, 'visibility') !== 'visible') return;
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
        .setHTML(cellPopupHtml(hit.cell, hit.response))
        .addTo(map);
      setSpeciesHighlight(map, hit.id);
    }
  });
  // a pin sits on top of its square: a tap near one is about the hotspot
  const pinAt = (e: mapboxgl.MapMouseEvent) => {
    const context = pinContext.get(map);
    if (!context || map.getZoom() < FINE_ZOOM) return undefined;
    const feature = map.queryRenderedFeatures(
      [
        [e.point.x - 9, e.point.y - 9],
        [e.point.x + 9, e.point.y + 9],
      ],
      { layers: [PINS] }
    )[0];
    const hotspot = context.byId[feature?.properties?.id as string];
    return hotspot ? { hotspot, context } : undefined;
  };

  map.on('click', (e) => {
    if (!map.getLayer(FILL)) return;
    if (map.getLayoutProperty(FILL, 'visibility') !== 'visible') return;
    const onPin = pinAt(e);
    if (onPin) {
      hover.remove();
      pinned?.remove();
      setSpeciesHighlight(map, null);
      const popup = new mapboxgl.Popup({ maxWidth: '280px', offset: 10 })
        .setLngLat([onPin.hotspot.lon, onPin.hotspot.lat])
        .setHTML(
          hotspotPopupHtml(
            onPin.hotspot,
            onPin.context.speciesName,
            onPin.context.period
          )
        )
        .addTo(map);
      popup.on('close', () => {
        if (pinned === popup) pinned = null;
      });
      pinned = popup;
      return;
    }
    const hit = cardFor(e);
    if (!hit) return;
    const scale = hit.response.scale ?? 1;
    if (scale > 1) {
      // a summed square is a way in, not a place: go to what it is made of
      hover.remove();
      map.flyTo({
        center: cellCenter(hit.cell, hit.response.cell_deg),
        zoom: zoomInTarget(scale),
        essential: true,
      });
      return;
    }
    pin(hit.cell, hit.response);
  });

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
        map.flyTo({
          center: cellCenter(cell, response.cell_deg),
          zoom: Math.max(map.getZoom(), zoomInTarget(scale)),
          essential: true,
        });
        return;
      }
      map.flyTo({
        center: cellCenter(cell, response.cell_deg),
        zoom: Math.max(map.getZoom(), 12),
        essential: true,
      });
      pin(cell, response);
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
  speciesName = '',
  period = 'day'
) {
  pinContext.set(map, {
    byId: Object.fromEntries(hotspots.map((h) => [h.id, h])),
    speciesName,
    period,
  });
  const source = map.getSource(HOTSPOTS) as GeoJSONSource | undefined;
  source?.setData({
    type: 'FeatureCollection',
    features: hotspotsToGeoJson(hotspots),
  });
}

export function setSpeciesHighlight(map: Map, id: string | null) {
  if (map.getLayer(HIGHLIGHT)) {
    map.setFilter(HIGHLIGHT, ['==', ['get', 'id'], id ?? '']);
  }
}
