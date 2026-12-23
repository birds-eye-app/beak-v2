/* global AbortController, AbortSignal */
// cspell:ignore Teotitlan Teotitlán oaxaca
// The "Search for a location" box: what to ask Mapbox, and how to order what comes back.
//
// Two services answer each search, because neither is enough alone. The Geocoding API knows
// cities, states and countries but answers "Oaxaca city" with a street in Texas and has no parks
// or landmarks; the Search Box API knows those, and other names a city goes by, but puts a taco
// shop round the corner ahead of the city it is named after.
import type { Map } from 'mapbox-gl';

export type LngLat = { lng: number; lat: number };

/** The parts of a search result the box and the map use (a Carmen GeoJSON feature). */
export type FoundPlace = {
  type: 'Feature';
  id: string;
  /** "Name, where it is": the box shows the part before the first comma as the title */
  place_name: string;
  text: string;
  place_type: string[];
  center: [number, number];
  bbox?: [number, number, number, number];
  geometry: { type: 'Point'; coordinates: [number, number] };
  properties: Record<string, unknown>;
};

/** A result from the Search Box API. */
export type Landmark = {
  geometry: { coordinates: [number, number] };
  properties: {
    mapbox_id?: string;
    name: string;
    place_formatted?: string;
    poi_category_ids?: string[];
  };
};

const PLACE_TYPES = 'country,region,district,place,locality,postcode';
const MAX_RESULTS = 6;
/** Somewhere to go birding, as opposed to a shop or restaurant named after a place. */
const OUTDOORS = new Set(
  'outdoors park nature_reserve forest mountain beach lake garden'.split(' ')
);
const NEARBY_KM = 150;

/** Lower case, without accents or punctuation, so "Teotitlan" finds "Teotitlán". */
const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** Every word typed starts a word of the label ("oaxaca mex" matches "Oaxaca, Mexico"). */
function matches(query: string, label: string): boolean {
  const words = fold(label).split(' ');
  return fold(query)
    .split(' ')
    .every((q) => words.some((w) => w.startsWith(q)));
}

function distanceKm(a: LngLat, [lng, lat]: [number, number]): number {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) *
      Math.cos(lat * rad) *
      Math.sin(((lng - a.lng) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

/** "17.06, -96.72" (latitude first, the way eBird and phone maps give them), or null. */
export function parseCoordinates(query: string): FoundPlace | null {
  const m = query.trim().match(/^(-?\d+(?:\.\d+)?)[\s,]+(-?\d+(?:\.\d+)?)$/);
  if (!m) return null;
  const [lat, lng] = [Number(m[1]), Number(m[2])];
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  // a plain "12 40" is as likely a street number and a street
  if (!query.includes(',') && !query.includes('.')) return null;
  return {
    type: 'Feature',
    id: `coordinates.${lat},${lng}`,
    text: `${lat} ${lng}`,
    place_name: `${lat} ${lng}, Coordinates`,
    place_type: ['coordinate'],
    center: [lng, lat],
    geometry: { type: 'Point', coordinates: [lng, lat] },
    properties: {},
  };
}

function landmarkToPlace(l: Landmark): FoundPlace {
  const { name, place_formatted, mapbox_id } = l.properties;
  return {
    type: 'Feature',
    id: `poi.${mapbox_id ?? name}`,
    text: name,
    place_name: [name, place_formatted].filter(Boolean).join(', '),
    place_type: ['poi'],
    center: l.geometry.coordinates,
    geometry: { type: 'Point', coordinates: l.geometry.coordinates },
    properties: {},
  };
}

/**
 * One list out of both answers: parks and the like of that name near the map, then cities,
 * states and countries of that name, then every other landmark. Places whose name does not match
 * (the geocoder's guesses, "City of London" for "Oaxaca city") are only shown when there is
 * nothing better.
 */
export function rankPlaces(
  query: string,
  near: LngLat,
  places: FoundPlace[],
  landmarks: Landmark[]
): FoundPlace[] {
  const named = places.filter((p) => matches(query, p.place_name));
  const nearby: FoundPlace[] = [];
  const others: FoundPlace[] = [];
  for (const l of landmarks) {
    const categories = l.properties.poi_category_ids ?? [];
    if (categories.includes('transportation')) continue; // bus stops named after the place
    const local =
      categories.some((c) => OUTDOORS.has(c)) &&
      matches(query, l.properties.name) &&
      distanceKm(near, l.geometry.coordinates) < NEARBY_KM;
    (local ? nearby : others).push(landmarkToPlace(l));
  }
  const kept: FoundPlace[] = [];
  for (const p of [...nearby, ...named, ...others]) {
    // a big park is several entries a few km apart; a city is both a place and a landmark
    const again = kept.some(
      (k) =>
        fold(k.text) === fold(p.text) &&
        (p.place_type[0] === 'poi' || k.place_type[0] === 'poi') &&
        distanceKm({ lng: k.center[0], lat: k.center[1] }, p.center) < 15
    );
    if (!again) kept.push(p);
  }
  return (kept.length ? kept : places).slice(0, MAX_RESULTS);
}

async function getFeatures<T>(url: string, signal: AbortSignal): Promise<T[]> {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`place search: ${response.status}`);
  return (await response.json()).features ?? [];
}

/** A search function for the box; a search still running when the next one starts is dropped. */
export function createPlaceSearch(token: string, near: () => LngLat) {
  let running: AbortController | undefined;
  return async (query: string): Promise<FoundPlace[]> => {
    running?.abort();
    const mine = (running = new AbortController());
    const coordinates = parseCoordinates(query);
    if (coordinates) return [coordinates];

    const centre = near();
    const q = encodeURIComponent(query.trim().replace(/;/g, ' ').slice(0, 200));
    const common =
      `limit=5&language=en&access_token=${token}` +
      `&proximity=${centre.lng.toFixed(2)},${centre.lat.toFixed(2)}`;
    // street addresses only when a number is typed: they crowd out cities otherwise
    const types = /\d/.test(query) ? `${PLACE_TYPES},address` : PLACE_TYPES;
    const [places, landmarks] = await Promise.allSettled([
      getFeatures<FoundPlace>(
        `https://api.mapbox.com/geocoding/v5/mapbox.places/${q}.json?types=${types}&${common}`,
        mine.signal
      ),
      getFeatures<Landmark>(
        `https://api.mapbox.com/search/searchbox/v1/forward?q=${q}&types=poi&${common}`,
        mine.signal
      ),
    ]);
    // never settles: answering an old search would replace the newer one's results
    if (mine.signal.aborted) return new Promise(() => {});
    for (const r of [places, landmarks]) {
      if (r.status === 'rejected') console.warn('Place search:', r.reason);
    }
    return rankPlaces(
      query,
      centre,
      places.status === 'fulfilled' ? places.value : [],
      landmarks.status === 'fulfilled' ? landmarks.value : []
    );
  };
}

/** Marks a move as "the user asked to be taken here", which "Find a species" then follows. */
export const TO_PLACE = { toPlace: true };

/** Take the map to a search result: all of a state or country, close in on anything smaller. */
export function goToPlace(
  map: Map,
  place: Pick<FoundPlace, 'center' | 'bbox' | 'place_type'>
) {
  const wide = ['country', 'region'].includes(place.place_type[0]);
  if (wide && place.bbox) {
    const [west, south, east, north] = place.bbox;
    // countries with far-off islands, or on both sides of the date line, have no useful frame
    if (east - west < 70) {
      map.fitBounds(
        [
          [west, south],
          [east, north],
        ],
        { padding: 24, speed: 2.5, essential: true },
        TO_PLACE
      );
      return;
    }
  }
  map.flyTo(
    { center: place.center, zoom: wide ? 4 : 12, speed: 2.5, essential: true },
    TO_PLACE
  );
}
