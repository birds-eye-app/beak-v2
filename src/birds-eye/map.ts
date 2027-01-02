import { Feature, GeoJsonProperties, Geometry } from 'geojson';
import mapboxgl from 'mapbox-gl';
import { GeoJSONSource, Map } from 'mapbox-gl';

import {
  HOTSPOT_STYLES,
  HotspotNumbers,
  hotspotSummary,
  isHotspotLayer,
} from './busiest';
import { RootLayerIDs, SubLayerIDs } from './constants';
import { Lifer } from './api';

/** Location and species names come from eBird and from the uploaded CSV: never trust them as HTML. */
export function escapeHtml(text: unknown): string {
  return String(text ?? '').replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ]!
  );
}

/**
 * "2024-03-03" (an export) or "2026-12-16 07:45" (eBird's recent sightings) as "Mar 03, 2024".
 * Only the day is read: a bare date is midnight UTC to `new Date`, the day before in the Americas.
 */
export function localDay(date: string): string {
  const [year, month, day] = date.slice(0, 10).split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
  });
}

export const hotspotUrl = (locationId: unknown) =>
  `https://ebird.org/hotspot/${encodeURIComponent(String(locationId ?? ''))}/`;

/**
 * A button for a hotspot's card that opens the list of its birds. Cards are plain HTML, so the page
 * listens for clicks on these (see BirdMap); it is only shown when the backend has such lists.
 */
export const hotspotBirdsButton = (
  hotspot: { id: string; name: string; lat: number; lon: number },
  month?: number
) =>
  `<button type="button" class="hotspot-birds-button" data-hotspot="${escapeHtml(
    JSON.stringify({ ...pickPlace(hotspot), month })
  )}">Birds here</button>`;
const pickPlace = ({
  id,
  name,
  lat,
  lon,
}: {
  id: string;
  name: string;
  lat: number;
  lon: number;
}) => ({ id, name, lat, lon });

export function addSourceAndLayer(
  mapRef: Map,
  sourceId: RootLayerIDs,
  features: Feature<Geometry, GeoJsonProperties>[],
  visibility: 'visible' | 'none'
) {
  console.debug(
    `Adding source and layer for ${sourceId}, visibility: ${visibility}`
  );

  const style = isHotspotLayer(sourceId) ? HOTSPOT_STYLES[sourceId] : undefined;

  // Popular hotspots and likely common species don't need clustering
  const sourceConfig = isHotspotLayer(sourceId)
    ? {
        type: 'geojson' as const,
        data: {
          type: 'FeatureCollection' as const,
          features: features,
        },
      }
    : {
        type: 'geojson' as const,
        data: {
          type: 'FeatureCollection' as const,
          features: features,
        },
        cluster: true,
        clusterMaxZoom: 14,
        clusterRadius: 50,
        clusterProperties: {
          sum: ['+', ['get', 'liferCount', ['properties']]],
          species_codes: [
            'concat',
            ['concat', ['get', 'speciesCodes', ['properties']], ','],
          ],
        },
      };

  mapRef.addSource(sourceId, sourceConfig);

  // we're leaving the cluster circles here even for the ones with the opacity set to 0
  // this is so we want the cluster click mechanics still.
  // the downside is that this will render too much and also cause unnecessary collisions

  // Only add cluster layers for sources that support clustering
  if (!isHotspotLayer(sourceId)) {
    mapRef.addLayer({
      id: `${sourceId}.${SubLayerIDs.ClusterCircles}`,
      type: 'circle',
      source: sourceId,
      filter: ['has', 'point_count'],
      paint: {
        'circle-stroke-color': 'black',
        'circle-stroke-width': 2,
        'circle-stroke-opacity':
          sourceId === RootLayerIDs.HistoricalLifers ? 1 : 0,
        'circle-color': [
          'interpolate',
          ['linear', 0.5],
          ['get', 'sum'],
          15,
          '#fadd00',
          250,
          '#ff70ba',
        ],
        'circle-radius': [
          'interpolate',
          ['linear'],
          ['get', 'sum'],
          10,
          15,
          250,
          40,
        ],
        'circle-opacity': sourceId === RootLayerIDs.HistoricalLifers ? 1 : 0,
      },
      layout: {
        visibility: visibility,
      },
    });
  }

  if (!isHotspotLayer(sourceId)) {
    mapRef.addLayer({
      id: `${sourceId}.${SubLayerIDs.ClusterCount}`,
      type: 'symbol',
      source: sourceId,
      filter: ['has', 'point_count'],
      layout: {
        'text-field': ['get', 'sum'],
        'text-font': ['DIN Offc Pro Medium', 'Arial Unicode MS Bold'],
        'text-size': 12,
        visibility: sourceId === RootLayerIDs.NewLifers ? 'none' : visibility,
      },
    });
  }

  mapRef.addLayer({
    id: `${sourceId}.${SubLayerIDs.UnclusteredPointsCircle}`,
    type: 'circle',
    source: sourceId,
    filter: ['!', ['has', 'point_count']],
    layout: {
      visibility: visibility,
      'circle-sort-key': ['-', ['get', style?.value ?? 'liferCount']],
    },
    paint: {
      'circle-stroke-color': 'white',
      'circle-stroke-width': 2,
      'circle-color': style?.color ?? [
        'interpolate',
        ['linear', 0.5],
        ['get', 'liferCount'],
        15,
        '#fadd00',
        250,
        '#ff70ba',
      ],
      'circle-radius': style?.radius ?? [
        'interpolate',
        ['linear'],
        ['get', 'liferCount'],
        10,
        10,
        250,
        40,
      ],
      'circle-opacity': style?.opacity ?? 1,
    },
  });

  mapRef.addLayer({
    id: `${sourceId}.${SubLayerIDs.UnclusteredPointsCount}`,
    type: 'symbol',
    source: sourceId,
    filter: ['!', ['has', 'point_count']],
    layout: {
      'text-field': ['get', style?.value ?? 'liferCount'],
      'text-font': ['DIN Offc Pro Medium', 'Arial Unicode MS Bold'],
      'text-size': isHotspotLayer(sourceId) ? 10 : 12,
      'symbol-sort-key': ['-', ['get', style?.value ?? 'liferCount']],
      'text-allow-overlap': false, // Prevent text overlap
      'text-ignore-placement': false, // Respect collision detection
      visibility: visibility,
    },
    paint: {
      'text-color': isHotspotLayer(sourceId) ? 'white' : 'black',
      'text-halo-color': isHotspotLayer(sourceId) ? 'rgba(0,0,0,0.7)' : 'white',
      'text-halo-width': 1,
    },
  });

  mapRef.addLayer(
    {
      id: `${sourceId}.${SubLayerIDs.UnclusteredPointsLabel}`,
      type: 'symbol',
      filter: ['!', ['has', 'point_count']],
      source: sourceId,
      layout: {
        'text-field': ['get', 'title'],
        'text-font': ['Open Sans Semibold', 'Arial Unicode MS Bold'],
        'text-offset': [0, isHotspotLayer(sourceId) ? 1.5 : 1.25],
        'text-size': isHotspotLayer(sourceId) ? 12 : 15,
        'text-anchor': 'top',
        'icon-size': 0.5,
        'symbol-sort-key': ['-', ['get', style?.value ?? 'liferCount']],
        'text-optional': true, // Allow text to be hidden when there's collision
        'text-allow-overlap': false, // Prevent label overlap
        'text-ignore-placement': false, // Respect collision detection
        visibility: visibility,
      },
      paint: {
        'text-color': isHotspotLayer(sourceId) ? '#333' : 'black',
        'text-halo-color': 'white',
        'text-halo-width': 1.5,
      },
    },
    // under the numbers, which then win where a name and a number want the same spot
    isHotspotLayer(sourceId)
      ? `${sourceId}.${SubLayerIDs.UnclusteredPointsCount}`
      : undefined
  );

  // inspect a cluster on click (only for clustered layers)
  if (!isHotspotLayer(sourceId)) {
    mapRef.on('click', `${sourceId}.${SubLayerIDs.ClusterCircles}`, (e) => {
      const features = mapRef.queryRenderedFeatures(e.point, {
        layers: [`${sourceId}.${SubLayerIDs.ClusterCircles}`],
      });
      const clusterId = features[0].properties?.cluster_id;
      mapRef
        .getSource<GeoJSONSource>(sourceId)!
        .getClusterExpansionZoom(clusterId, (err, zoom) => {
          if (err) return;

          mapRef.easeTo({
            // @ts-expect-error untyped event
            center: features[0].geometry.coordinates,
            zoom: zoom! + 1,
          });
        });
    });
  }

  // Add click handlers for unclustered points
  mapRef.on(
    'click',
    `${sourceId}.${SubLayerIDs.UnclusteredPointsCircle}`,
    (e) => {
      // @ts-expect-error untyped event
      const coordinates = e.features[0].geometry.coordinates.slice();
      const properties = e.features![0].properties!;

      // Ensure that if the map is zoomed out such that
      // multiple copies of the feature are visible, the
      // popup appears over the copy being pointed to.
      while (Math.abs(e.lngLat.lng - coordinates[0]) > 180) {
        coordinates[0] += e.lngLat.lng > coordinates[0] ? 360 : -360;
      }

      if (isHotspotLayer(sourceId)) {
        const id = String(properties.location_id);
        const name = String(properties.title || 'Unknown Hotspot');
        const html = [
          '<div class=hotspot-popup-container>',
          `<h4>${escapeHtml(name)}</h4>`,
          `<p>${hotspotSummary(properties as HotspotNumbers, sourceId)}</p>`,
          hotspotBirdsButton({
            id,
            name,
            lat: coordinates[1],
            lon: coordinates[0],
          }),
          `<a class=ebird-hotspot-link href="${hotspotUrl(id)}" target="_blank" rel="noreferrer">View on eBird ↗</a>`,
          '</div>',
        ].join('\n');

        new mapboxgl.Popup().setLngLat(coordinates).setHTML(html).addTo(mapRef);
      } else {
        // Handle lifer popup
        const lifers = JSON.parse(properties.lifers) as Lifer[];

        const html: string[] = [
          '<div class=hotspot-popup-container >',
          `<a class=ebird-hotspot-link href="${hotspotUrl(lifers[0].location_id)}" target="_blank" rel="noreferrer">eBird↗</a>`,
        ];
        lifers
          // sort by most recent
          .sort((a: Lifer, b: Lifer) => {
            return new Date(b.date).getTime() - new Date(a.date).getTime();
          })
          .forEach((lifer: Lifer) => {
            const localeDate = localDay(lifer.date);

            html.push(
              `<div>${localeDate} - ${escapeHtml(lifer.common_name)} </div>`
            );
          });
        html.push('</div>');

        new mapboxgl.Popup()
          .setLngLat(coordinates)
          .setHTML(html.join('\n'))
          .addTo(mapRef);
      }
    }
  );
}
