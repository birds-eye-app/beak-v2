import { Feature, GeoJsonProperties, Geometry } from 'geojson';
// Hardcoded: process.env is not available in the browser build.
const isDevelopment = false; // true -> a local cloaca on :8000
const apiBaseUrl = isDevelopment
  ? 'http://localhost:8000/'
  : 'https://cloaca.dtmeadows.me/';

export type Lifer = {
  common_name: string;
  scientific_name?: string;
  latitude: number;
  longitude: number;
  date: string;
  taxonomic_order: number;
  location: string;
  location_id: string;
  species_code: string;
};

export type Species = {
  species_code: string;
  common_name: string;
  taxonomic_order: number;
};

type Location = {
  location_name: string;
  latitude: number;
  longitude: number;
  location_id: string;
};

export type LocationToLifers = {
  location: Location;
  lifers: Lifer[];
};

export type LocationByLiferResponse = {
  [key: string]: LocationToLifers;
};

export type HomeLocationInfo = {
  location_id: string;
  location_name: string;
  latitude: number;
  longitude: number;
  checklist_count: number;
};

export function lifersToGeoJson(
  response: LocationByLiferResponse
): Feature<Geometry, GeoJsonProperties>[] {
  return Object.values(response).map((l) => {
    return {
      type: 'Feature',
      geometry: {
        type: 'Point',
        coordinates: [l.location.longitude, l.location.latitude],
      },
      properties: {
        title: l.location.location_name,
        lifers: l.lifers,
        liferCount: l.lifers.length,
        speciesCodes: l.lifers.map((lifer) => lifer.species_code).join(','),
      },
    } as Feature<Geometry, GeoJsonProperties>;
  });
}

export const nearbyObservationsToGeoJson = (
  lifers: LocationByLiferResponse | undefined
) => (lifers ? lifersToGeoJson(lifers) : []);

/** A recent sighting as the backend reports it: it knows nothing about who is asking. */
export type RecentObservation = {
  species_code: string;
  common_name: string;
  scientific_name: string;
  taxonomic_order: number;
  location: string;
  location_id: string;
  latitude: number;
  longitude: number;
  date: string;
  /**
   * Where the sighting is. A hotspot's own place is exact; a personal location takes the
   * nearest hotspot's (place_exact false), or stays null when no hotspot is close.
   */
  country: string | null;
  state: string | null;
  county: string | null;
  county_name: string | null;
  place_exact?: boolean | null;
  /** within the search radius (false: elsewhere in the same state) */
  nearby: boolean;
};

export type RecentResponse = {
  observations: RecentObservation[];
  state?: string | null;
  radius_km?: number;
  back_days?: number;
};

/** GET a JSON endpoint; throws on a network error or a non-2xx status. */
export async function getJson<T>(
  path: string,
  params: Record<string, string | number>
): Promise<T> {
  const query = new URLSearchParams(
    Object.entries(params).map(([k, v]) => [k, String(v)])
  );
  const response = await fetch(`${apiBaseUrl}${path}?${query}`);
  if (!response.ok) {
    throw new Error(`${path}: HTTP ${response.status}`);
  }
  return (await response.json()) as T;
}

/** As getJson, but a failure is logged and becomes `undefined` (the layer just stays empty). */
async function getJsonOrUndefined<T>(
  path: string,
  params: Record<string, string | number>
): Promise<T | undefined> {
  try {
    return await getJson<T>(path, params);
  } catch (error) {
    console.error('Fetch error:', error);
    return undefined;
  }
}

export const checkHealthy = async () => {
  try {
    const response = await fetch(`${apiBaseUrl}v1/health`);
    return response.ok;
  } catch (error) {
    console.error('Health check error:', error);
    return false;
  }
};

/** The latest sighting of every species near a point, plus one per species from its state. */
export const fetchRecentNearby = (latitude: number, longitude: number) =>
  getJsonOrUndefined<RecentResponse>('v1/recent/nearby', {
    latitude,
    longitude,
  });

/** Scientific names of every species in eBird's current taxonomy. */
export const fetchCurrentSpecies = async () =>
  (
    await getJsonOrUndefined<{ scientific_names: string[] }>(
      'v1/taxonomy/species',
      {}
    )
  )?.scientific_names;

/** Every recent place near a point for a few species (the backend takes 40 at a time). */
export const fetchRecentSpecies = (
  latitude: number,
  longitude: number,
  species: string[]
) =>
  getJsonOrUndefined<RecentResponse>('v1/recent/species', {
    latitude,
    longitude,
    species: species.join(','),
  });
