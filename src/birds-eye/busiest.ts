// "Popular hotspots" and "Species diversity": the most birded hotspots in view for a month, with
// how many birds are commonly found at each. Two ways to look at one answer from the backend.
import type { Feature, GeoJsonProperties, Geometry } from 'geojson';
import type { ExpressionSpecification } from 'mapbox-gl';
import { getJson } from './api';
import { RootLayerIDs } from './constants';
import { FEW_OUTINGS } from './likely';
import type { Bounds } from './speciesMap';

export type BusyHotspot = {
  id: string;
  name: string;
  lat: number;
  lon: number;
  /** outings in the three months around the chosen one, over all years covered */
  outings: number;
  /** birds on at least `common_share` of those outings */
  species: number;
};

export type BusiestResponse = {
  month: number;
  common_share: number;
  hotspots: BusyHotspot[];
  /** there are more hotspots in view: these are the most birded */
  capped: boolean;
};

export type HotspotLayer =
  | RootLayerIDs.PopularHotspots
  | RootLayerIDs.LikelyCommonSpecies;

export const HOTSPOT_LAYERS: HotspotLayer[] = [
  RootLayerIDs.PopularHotspots,
  RootLayerIDs.LikelyCommonSpecies,
];

export const isHotspotLayer = (id: RootLayerIDs): id is HotspotLayer =>
  (HOTSPOT_LAYERS as RootLayerIDs[]).includes(id);

export const fetchBusiest = (bounds: Bounds, month: number) =>
  getJson<BusiestResponse>('v1/species_map/busiest', {
    bounds: bounds.join(','),
    month,
  });

/** On so few outings the number of birds says as much about luck as about the place. */
export const isRoughGuide = (hotspot: HotspotNumbers) =>
  hotspot.outings < FEW_OUTINGS;

export const busiestToGeoJson = (
  hotspots: BusyHotspot[]
): Feature<Geometry, GeoJsonProperties>[] =>
  hotspots.map((hotspot) => ({
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [hotspot.lon, hotspot.lat] },
    properties: {
      title: hotspot.name,
      location_id: hotspot.id,
      outings: hotspot.outings,
      species: hotspot.species,
      rough: isRoughGuide(hotspot),
    },
  }));

export type HotspotNumbers = Pick<BusyHotspot, 'outings' | 'species'>;

/** "63 common species · 152 outings", what the layer is about first. */
export function hotspotSummary(
  { outings, species }: HotspotNumbers,
  layer: HotspotLayer
): string {
  const count = (n: number, one: string, many: string) =>
    `${n.toLocaleString()} ${n === 1 ? one : many}`;
  const birded = count(outings, 'outing', 'outings');
  const birds = `${species.toLocaleString()} common species`;
  if (layer === RootLayerIDs.PopularHotspots) return `${birded} · ${birds}`;
  const rough = isRoughGuide({ outings, species })
    ? ' (few: a rough guide)'
    : '';
  return `${birds} · ${birded}${rough}`;
}

/**
 * The hotspots in the order of a layer's list. By species, those with few outings go last: a
 * place can look rich on ten lucky visits.
 */
export function rankHotspots(
  hotspots: BusyHotspot[],
  layer: HotspotLayer
): BusyHotspot[] {
  const byOutings = (a: BusyHotspot, b: BusyHotspot) => b.outings - a.outings;
  if (layer === RootLayerIDs.PopularHotspots) {
    return [...hotspots].sort(byOutings);
  }
  return [...hotspots].sort(
    (a, b) =>
      Number(isRoughGuide(a)) - Number(isRoughGuide(b)) ||
      b.species - a.species ||
      byOutings(a, b)
  );
}

/** How a layer draws its hotspots. Outings run from 5 to thousands, common birds up to 150. */
export const HOTSPOT_STYLES: Record<
  HotspotLayer,
  {
    value: 'outings' | 'species';
    radius: ExpressionSpecification;
    color: ExpressionSpecification;
    opacity: ExpressionSpecification | number;
  }
> = {
  [RootLayerIDs.PopularHotspots]: {
    value: 'outings',
    radius: [
      'interpolate',
      ['linear'],
      ['get', 'outings'],
      5,
      8,
      100,
      11,
      500,
      14,
      2500,
      20,
    ],
    color: [
      'interpolate',
      ['linear'],
      ['get', 'outings'],
      5,
      '#3F51B5', // blue: hardly birded
      300,
      '#FF9800',
      2000,
      '#F44336',
    ],
    opacity: 0.8,
  },
  [RootLayerIDs.LikelyCommonSpecies]: {
    value: 'species',
    radius: [
      'interpolate',
      ['linear'],
      ['get', 'species'],
      0,
      7,
      60,
      13,
      130,
      20,
    ],
    color: [
      'interpolate',
      ['linear'],
      ['get', 'species'],
      0,
      'hsl(60, 80%, 50%)',
      60,
      'hsl(30, 90%, 50%)',
      120,
      'hsl(0, 90%, 50%)',
    ],
    opacity: ['case', ['get', 'rough'], 0.3, 0.85],
  },
};
