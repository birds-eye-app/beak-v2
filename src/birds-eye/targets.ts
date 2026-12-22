// The targets map: recent sightings of birds that are not yet on one of your lists.
//
// The backend is asked two questions that have no birder in them ("what was reported near
// here?", "where else were these species reported?"); which sightings are targets is decided
// here, against lists that never leave the browser.
import {
  fetchRecentNearby,
  fetchRecentSpecies,
  LocationByLiferResponse,
  RecentObservation,
} from './api';
import {
  LifeData,
  ListKind,
  ListScope,
  targetCodes,
  targetsFrom,
} from './lifeList';

const BATCH = 40; // species per request, the backend's limit
// One batch: eBird rate-limits the backend when asked about more species than this at once.
// Every target still shows its latest sighting; only the "other places" are capped.
const MAX_BATCHES = 1;

export async function fetchTargets(
  latitude: number,
  longitude: number,
  data: LifeData,
  kind: ListKind,
  scope: ListScope,
  today = new Date()
): Promise<LocationByLiferResponse | undefined> {
  const near = await fetchRecentNearby(latitude, longitude);
  if (!near) return undefined;

  // The first answer has one sighting per species. For the targets among the nearby ones, ask
  // for every recent place, so the map shows all the spots and not just the latest.
  const nearbyTargets = targetsFrom(
    near.observations.filter((o) => o.nearby),
    data,
    kind,
    scope,
    today
  );
  const codes = targetCodes(nearbyTargets).slice(0, BATCH * MAX_BATCHES);
  const batches: string[][] = [];
  for (let i = 0; i < codes.length; i += BATCH) {
    batches.push(codes.slice(i, i + BATCH));
  }
  const more = await Promise.all(
    batches.map((batch) => fetchRecentSpecies(latitude, longitude, batch))
  );
  const all: RecentObservation[] = [
    ...near.observations,
    ...more.flatMap((response) => response?.observations ?? []),
  ];
  return targetsFrom(all, data, kind, scope, today);
}
