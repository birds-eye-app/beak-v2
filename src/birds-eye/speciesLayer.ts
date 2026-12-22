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
  formatPercent,
  FREQUENCY_STOPS,
  zoomInTarget,
  SpeciesCell,
  SpeciesCellsResponse,
  SUPPORT_LABEL,
  SUPPORT_OPACITY,
  supportReason,
} from './speciesMap';

const SOURCE = RootLayerIDs.FindSpecies;
const FILL = `${SOURCE}.fill`;
const ABSENT = `${SOURCE}.absent`;
const OUTLINE = `${SOURCE}.outline`;
const HIGHLIGHT = `${SOURCE}.highlight`;
export const speciesLayerIds = [FILL, ABSENT, OUTLINE, HIGHLIGHT];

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
    '<p class="species-popup-support">Zoom in for the places.</p>',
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
          'match',
          ['get', 'support'],
          'strong',
          SUPPORT_OPACITY.strong,
          'some',
          SUPPORT_OPACITY.some,
          SUPPORT_OPACITY.thin,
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
      paint: { 'line-color': '#ffffff', 'line-width': 1, 'line-opacity': 0.7 },
    },
    firstSymbol
  );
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
  map.on('click', (e) => {
    if (!map.getLayer(FILL)) return;
    if (map.getLayoutProperty(FILL, 'visibility') !== 'visible') return;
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

export function setSpeciesHighlight(map: Map, id: string | null) {
  if (map.getLayer(HIGHLIGHT)) {
    map.setFilter(HIGHLIGHT, ['==', ['get', 'id'], id ?? '']);
  }
}
