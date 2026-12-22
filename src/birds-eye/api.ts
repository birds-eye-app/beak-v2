import { Feature, GeoJsonProperties, Geometry } from 'geojson';
// Hardcoded: process.env is not available in the browser build.
const isDevelopment = false; // true -> a local cloaca on :8000
const apiBaseUrl = isDevelopment
  ? 'http://localhost:8000/'
  : 'https://cloaca.dtmeadows.me/';

export type Lifer = {
  common_name: string;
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

export type PopularHotspot = {
  locality_id: string;
  locality_name: string;
  latitude: number;
  longitude: number;
  avg_weekly_checklists: number;
  likely_common_species_count?: number;
  likely_common_species_std_error?: number;
  likely_uncommon_species_count?: number;
  likely_common_and_uncommon_species_count?: number;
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

export async function fetchRegionalAndNearbyLifers(
  latitude: number,
  longitude: number,
  fileId: string
) {
  const [regionalLifers, nearbyObservations] = await Promise.all([
    fetchRegionalLifers(latitude, longitude, fileId),
    fetchNearbyObservations(latitude, longitude, fileId),
  ]);

  if (!regionalLifers || !nearbyObservations) {
    return;
  }

  console.debug(
    `[fetchRegionalAndNearbyLifers] regionalLifers: ${regionalLifers?.length}, nearbyObservations: ${Object.keys(nearbyObservations).length}`
  );

  regionalLifers.forEach((lifer) => {
    const existingLocation = nearbyObservations[lifer.location_id];
    if (existingLocation) {
      // only add it if we don't already have it
      const existingObservation = existingLocation.lifers.find(
        // todo: maybe use a unique id?
        (l) => l.species_code === lifer.species_code && l.date === lifer.date
      );
      if (!existingObservation) {
        existingLocation.lifers.push(lifer);
      }
    } else {
      nearbyObservations[lifer.location_id] = {
        location: {
          location_name: lifer.location,
          latitude: lifer.latitude,
          longitude: lifer.longitude,
          location_id: lifer.location_id,
        },
        lifers: [lifer],
      };
    }
  });

  return nearbyObservations;
}

export function hotspotsToGeoJson(hotspots: PopularHotspot[]) {
  return hotspots.map((hotspot) => {
    return {
      type: 'Feature',
      geometry: {
        type: 'Point',
        coordinates: [hotspot.longitude, hotspot.latitude],
      },
      properties: {
        title: hotspot.locality_name,
        location_id: hotspot.locality_id,
        checklist_count: Math.round(hotspot.avg_weekly_checklists), // Round for display
        avg_weekly_checklists: hotspot.avg_weekly_checklists,
        likely_common_species_count: hotspot.likely_common_species_count || 0,
        likely_common_species_std_error:
          hotspot.likely_common_species_std_error || 0,
        likely_uncommon_species_count:
          hotspot.likely_uncommon_species_count || 0,
        likely_common_and_uncommon_species_count:
          hotspot.likely_common_and_uncommon_species_count || 0,
      },
    } as Feature<Geometry, GeoJsonProperties>;
  });
}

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

export const uploadCsv = async (file: File) => {
  const formData = new FormData();
  formData.append('file', file);

  const response = await fetch(`${apiBaseUrl}v1/upload_lifers_csv`, {
    method: 'POST',
    body: formData,
  });
  if (!response.ok) {
    throw new Error(`upload failed: HTTP ${response.status}`);
  }
  return (await response.json()) as {
    key: string;
    home_location?: HomeLocationInfo;
  };
};

export const checkHealthy = async () => {
  try {
    const response = await fetch(`${apiBaseUrl}v1/health`);
    return response.ok;
  } catch (error) {
    console.error('Health check error:', error);
    return false;
  }
};

/**
 * The uploaded life list, grouped by location. Throws when the backend no longer has the
 * upload: it keeps uploads in memory, so a saved fileId stops working after a restart.
 */
export const fetchLifers = (
  latitude: number,
  longitude: number,
  fileId: string
) =>
  getJson<LocationByLiferResponse>('v1/lifers_by_location', {
    latitude,
    longitude,
    file_id: fileId,
  });

export const fetchNearbyObservations = (
  latitude: number,
  longitude: number,
  fileId: string
) =>
  getJsonOrUndefined<LocationByLiferResponse>('v1/nearby_observations', {
    latitude,
    longitude,
    file_id: fileId,
  });

export const fetchRegionalLifers = (
  latitude: number,
  longitude: number,
  fileId: string
) =>
  getJsonOrUndefined<Lifer[]>('v1/regional_new_potential_lifers', {
    latitude,
    longitude,
    file_id: fileId,
  });

export const fetchPopularHotspots = async (
  latitude: number,
  longitude: number,
  radiusKm: number,
  month: number
): Promise<PopularHotspot[]> =>
  (await getJsonOrUndefined<PopularHotspot[]>('v1/popular_hotspots', {
    latitude,
    longitude,
    radius_km: radiusKm,
    month,
  })) ?? [];
