// "Likely" targets, and the birds of one hotspot: what past Decembers say about a December outing.
//
// The realtime targets map asks what was reported lately; this one asks how often each bird is
// found at each hotspot in a month. The backend sends every bird at the busiest hotspots in view,
// and which of them you still need is worked out here, so your list stays in the browser.
import { Feature, GeoJsonProperties, Geometry } from 'geojson';
import { getJson } from './api';
import {
  buildList,
  LifeData,
  ListKind,
  ListScope,
  plainName,
  speciesOf,
} from './lifeList';
import {
  Bounds,
  formatPercent,
  Period,
  SpeciesHotspot,
  SpeciesOption,
  Support,
} from './speciesMap';

export type LikelySpecies = Pick<
  SpeciesOption,
  | 'code'
  | 'name'
  | 'scientific_name'
  | 'period'
  | 'endemic'
  | 'experience'
  | 'rarity'
>;

/** A hotspot, and where it is for a county, state or country list. */
export type LikelyPlace = {
  id: string;
  name: string;
  lat: number;
  lon: number;
  country: string;
  state: string | null;
  county_name: string | null;
  /** outings in the month, by day and after dark */
  day: number | null;
  night: number | null;
};

export type LikelyResponse = {
  month: number;
  species: LikelySpecies[];
  /** birds: [index into `species`, outings that found it] */
  hotspots: (LikelyPlace & { birds: [number, number][] })[];
  /** there are more hotspots in view: these are the busiest */
  capped: boolean;
};

export const fetchLikely = (bounds: Bounds, month: number) =>
  getJson<LikelyResponse>('v1/species_map/likely', {
    bounds: bounds.map((v) => v.toFixed(2)).join(','),
    month,
  });

export type HotspotBird = LikelySpecies &
  Pick<
    SpeciesHotspot,
    'found' | 'checklists' | 'frequency' | 'old' | 'one_birder'
  > & { support: Support };

export type HotspotBirds = LikelyPlace & {
  month: number;
  release: string;
  birds: HotspotBird[]; // likeliest first, then those with only old reports
};

export const fetchHotspotBirds = (
  hotspot: Pick<LikelyPlace, 'id' | 'lat' | 'lon'>,
  month: number
) =>
  getJson<HotspotBirds>('v1/species_map/hotspot', {
    id: hotspot.id,
    latitude: hotspot.lat.toFixed(3),
    longitude: hotspot.lon.toFixed(3),
    month,
  });

/** Under this many outings a share is a rough guide. */
export const FEW_OUTINGS = 20;

/**
 * The low end of the 95 % interval of k in n (Wilson): what the "best" place for a bird is chosen
 * by, so that 3 of 3 does not beat 60 of 80.
 */
export function lowShare(k: number, n: number): number {
  if (!n) return 0;
  const z = 1.96;
  const p = k / n;
  const spread = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return Math.max(0, (p + (z * z) / (2 * n) - spread) / (1 + (z * z) / n));
}

export type Chance = {
  place: LikelyPlace;
  found: number;
  outings: number;
  share: number;
};
export type LikelyBird = {
  species: LikelySpecies;
  /** where in view it is found, the most reliable first */
  chances: Chance[];
};
export type LikelyStop = {
  place: LikelyPlace;
  /** birds you need that an average daytime outing there finds: the sum of their shares */
  expected: number;
  birds: { species: LikelySpecies; period: Period; share: number }[];
};
export type LikelyTargets = { birds: LikelyBird[]; stops: LikelyStop[] };

/** Is this species missing from the list, for this place? */
export type Needs = (
  species: Pick<LikelySpecies, 'name' | 'scientific_name'>,
  place: LikelyPlace
) => boolean;

export function needs(
  data: LifeData,
  kind: ListKind,
  scope: ListScope,
  today = new Date()
): Needs {
  const has = buildList(data, kind, scope, today);
  return ({ name, scientific_name }, place) => {
    const species = speciesOf(scientific_name, name);
    return !!species && has(species, place, plainName(name)) === false;
  };
}

/** The birds you need in view and the stops that have them, the best of each first. */
export function likelyTargets(
  response: Pick<LikelyResponse, 'species' | 'hotspots'>,
  needed: Needs
): LikelyTargets {
  const byBird = new Map<string, LikelyBird>();
  const stops: (LikelyStop & { rank: number })[] = [];
  for (const { birds, ...place } of response.hotspots) {
    const stop: LikelyStop = { place, expected: 0, birds: [] };
    for (const [i, found] of birds) {
      const species = response.species[i];
      const outings = place[species.period] ?? 0;
      if (!outings || !needed(species, place)) continue;
      const share = found / outings;
      let bird = byBird.get(species.code);
      if (!bird) byBird.set(species.code, (bird = { species, chances: [] }));
      bird.chances.push({ place, found, outings, share });
      stop.birds.push({ species, period: species.period, share });
      // an owl's share is of outings after dark: not something a morning's visit adds up to
      if (species.period === 'day') stop.expected += share;
    }
    if (!stop.birds.length) continue;
    stop.birds.sort((a, b) => b.share - a.share);
    const outings = place.day ?? 0;
    // a handful of outings can look rich by luck: they count for less in the order
    stops.push({ ...stop, rank: (stop.expected * outings) / (outings + 5) });
  }
  const best = (bird: LikelyBird) =>
    lowShare(bird.chances[0].found, bird.chances[0].outings);
  const birds = [...byBird.values()];
  for (const bird of birds) {
    bird.chances.sort(
      (a, b) => lowShare(b.found, b.outings) - lowShare(a.found, a.outings)
    );
  }
  birds.sort((a, b) => best(b) - best(a));
  stops.sort((a, b) => b.rank - a.rank);
  return { birds, stops: stops.map(({ rank: _, ...stop }) => stop) };
}

/** "about 6", or "under 1": it is an average, so no decimals. */
export const expectedLabel = (expected: number) =>
  expected < 1 ? 'under 1' : `about ${Math.round(expected)}`;

/**
 * The stops as points: how many needed birds each can be expected to give, or, with one bird
 * chosen, the share of outings that find it.
 */
export function likelyToGeoJson(
  targets: LikelyTargets,
  chosen?: string
): Feature<Geometry, GeoJsonProperties>[] {
  const most = Math.max(1, ...targets.stops.map((s) => s.expected));
  const point = (
    place: LikelyPlace,
    text: string,
    weight: number
  ): Feature<Geometry, GeoJsonProperties> => ({
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [place.lon, place.lat] },
    properties: { id: place.id, name: place.name, text, weight },
  });
  if (chosen) {
    const bird = targets.birds.find((b) => b.species.code === chosen);
    return (bird?.chances ?? []).map((c) =>
      point(c.place, formatPercent(c.share), c.share)
    );
  }
  return targets.stops.map((s) =>
    point(
      s.place,
      s.expected < 1 ? '<1' : String(Math.round(s.expected)),
      s.expected / most
    )
  );
}
