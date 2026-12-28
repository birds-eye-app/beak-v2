// The "Likely" targets on the map: a circle per hotspot, with its number inside.
import { Feature, GeoJsonProperties, Geometry } from 'geojson';
import { GeoJSONSource, Map } from 'mapbox-gl';

const SOURCE = 'likely_targets';
const CIRCLES = `${SOURCE}.circles`;
const LABELS = `${SOURCE}.labels`;

export function addLikelyLayer(map: Map, onOpen: (id: string) => void) {
  map.addSource(SOURCE, {
    type: 'geojson',
    data: { type: 'FeatureCollection', features: [] },
  });
  map.addLayer({
    id: CIRCLES,
    type: 'circle',
    source: SOURCE,
    layout: { visibility: 'none', 'circle-sort-key': ['get', 'weight'] },
    paint: {
      'circle-radius': [
        'interpolate',
        ['linear'],
        ['get', 'weight'],
        0,
        9,
        1,
        17,
      ],
      // the same purples as "Find a species", where darker is likelier too
      'circle-color': [
        'interpolate',
        ['linear'],
        ['get', 'weight'],
        0,
        '#f3e8ff',
        0.5,
        '#c084fc',
        1,
        '#7e22ce',
      ],
      'circle-stroke-color': '#111827',
      'circle-stroke-width': 1.5,
    },
  });
  map.addLayer({
    id: LABELS,
    type: 'symbol',
    source: SOURCE,
    layout: {
      visibility: 'none',
      'text-field': ['get', 'text'],
      'text-font': ['DIN Offc Pro Medium', 'Arial Unicode MS Bold'],
      'text-size': 11,
      // the best hotspots' numbers win where circles overlap
      'symbol-sort-key': ['-', 0, ['get', 'weight']],
    },
    paint: {
      'text-color': ['case', ['>', ['get', 'weight'], 0.7], '#fff', '#111827'],
    },
  });
  map.on('click', CIRCLES, (e) => {
    const id = e.features?.[0]?.properties?.id;
    if (id) onOpen(String(id));
  });
  map.on('mouseenter', CIRCLES, () => {
    map.getCanvas().style.cursor = 'pointer';
  });
  map.on('mouseleave', CIRCLES, () => {
    map.getCanvas().style.cursor = '';
  });
}

export function showLikelyLayer(map: Map, visible: boolean) {
  for (const layer of [CIRCLES, LABELS]) {
    if (map.getLayer(layer)) {
      map.setLayoutProperty(layer, 'visibility', visible ? 'visible' : 'none');
    }
  }
}

export function setLikelyData(
  map: Map,
  features: Feature<Geometry, GeoJsonProperties>[]
) {
  const source = map.getSource(SOURCE) as GeoJSONSource | undefined;
  source?.setData({ type: 'FeatureCollection', features });
}
