// The birder's own eBird export, read in the browser and kept in the browser.
//
// Nothing here talks to a server. The export is parsed once, boiled down to the few fields the
// map needs, and saved in IndexedDB so the page opens with the lists already there. The targets
// map asks the backend what has been reported lately (a question with no birder in it) and
// compares the answer with these lists locally.
/* global indexedDB, IDBDatabase, IDBTransactionMode, IDBObjectStore, IDBRequest */
// cspell:ignore Setophaga coronata Dryobates Leuconotopicus
import Papa from 'papaparse';
import type {
  HomeLocationInfo,
  Lifer,
  LocationByLiferResponse,
  RecentObservation,
} from './api';

/** One species on one checklist, cut down to what the lists need. */
export type Sighting = {
  /** binomial: a subspecies or form counts as its species */
  species: string;
  /**
   * Common name without any subspecies part. eBird renames genera most years (Hairy Woodpecker
   * went from Dryobates to Leuconotopicus), so an export from before a rename is matched on
   * either name.
   */
  name: string;
  /** eBird state/province code, e.g. `US-NY`; its prefix is the country */
  state: string;
  /** county NAME as the export gives it (eBird's API gives codes; they are matched by name) */
  county: string;
  /** `yyyy-mm-dd` */
  date: string;
};

export type LifeData = {
  version: 2;
  loadedAt: string;
  sightings: Sighting[];
  /** the first sighting of each species, oldest first */
  lifers: Lifer[];
  home: HomeLocationInfo | null;
};

export type ListKind = 'life' | 'year' | 'month' | 'day';
export type ListScope = 'county' | 'state' | 'country' | 'world';

const COLUMNS = [
  'Submission ID',
  'Common Name',
  'Scientific Name',
  'Taxonomic Order',
  'Count',
  'State/Province',
  'County',
  'Location ID',
  'Location',
  'Latitude',
  'Longitude',
  'Date',
];

/**
 * The species a row counts as, or undefined for rows that are no species at all: "gull sp.",
 * "Long-billed/Short-billed Dowitcher", hybrids and domestic types. A subspecies group
 * ("Setophaga coronata coronata") counts as its species.
 */
export function speciesOf(
  scientificName: string,
  commonName: string
): string | undefined {
  const both = `${scientificName} ${commonName}`;
  if (/ sp\.|\/| x |\(Domestic type\)/.test(both)) return undefined;
  const words = scientificName.trim().split(/\s+/);
  if (words.length < 2) return undefined;
  return `${words[0]} ${words[1]}`;
}

/** `2025-11-20` as it is, or `11-29-25` (some exports) turned into it. */
export function isoDate(raw: string): string | undefined {
  const text = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const short = /^(\d{2})-(\d{2})-(\d{2})$/.exec(text);
  if (short) return `20${short[3]}-${short[1]}-${short[2]}`;
  return undefined;
}

export const plainName = (commonName: string) =>
  commonName.replace(/\s*\(.*\)\s*$/, '');

/** Parse a MyEBirdData.csv. Throws when it is not one. */
export function parseExport(text: string, now = new Date()): LifeData {
  const parsed = Papa.parse<string[]>(text, { skipEmptyLines: true });
  const rows = parsed.data;
  const header = rows[0] ?? [];
  if (!COLUMNS.every((name, i) => header[i]?.trim() === name)) {
    throw new Error('This is not an eBird data export (MyEBirdData.csv).');
  }

  type Row = Sighting & {
    time: string;
    common: string;
    order: number;
    locationId: string;
    location: string;
    latitude: number;
    longitude: number;
    checklist: string;
  };
  const kept: Row[] = [];
  const checklistsAt = new Map<
    string,
    { ids: Set<string>; name: string; latitude: number; longitude: number }
  >();
  for (const r of rows.slice(1)) {
    const date = isoDate(r[11] ?? '');
    if (!date) continue;
    const latitude = parseFloat(r[9]);
    const longitude = parseFloat(r[10]);
    const place = checklistsAt.get(r[7]) ?? {
      ids: new Set<string>(),
      name: r[8],
      latitude,
      longitude,
    };
    place.ids.add(r[0]);
    checklistsAt.set(r[7], place);

    const species = speciesOf(r[2], r[1]);
    if (!species) continue;
    kept.push({
      species,
      name: plainName(r[1]),
      state: r[5],
      county: r[6],
      date,
      time: r[12] ?? '',
      common: plainName(r[1]),
      order: parseFloat(r[3]) || 0,
      locationId: r[7],
      location: r[8],
      latitude,
      longitude,
      checklist: r[0],
    });
  }
  kept.sort(
    (a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time)
  );

  const firsts = new Map<string, Row>();
  const seen = new Set<string>();
  const sightings: Sighting[] = [];
  for (const row of kept) {
    if (!firsts.has(row.species)) firsts.set(row.species, row);
    // one line per species x place x day is all any list needs
    const key = `${row.species}|${row.state}|${row.county}|${row.date}`;
    if (seen.has(key)) continue;
    seen.add(key);
    sightings.push({
      species: row.species,
      name: row.common,
      state: row.state,
      county: row.county,
      date: row.date,
    });
  }

  let home: HomeLocationInfo | null = null;
  for (const [id, place] of checklistsAt) {
    if (!home || place.ids.size > home.checklist_count) {
      home = {
        location_id: id,
        location_name: place.name,
        latitude: place.latitude,
        longitude: place.longitude,
        checklist_count: place.ids.size,
      };
    }
  }

  return {
    version: 2,
    loadedAt: now.toISOString(),
    sightings,
    lifers: [...firsts.values()].map((row) => ({
      common_name: row.common,
      scientific_name: row.species,
      latitude: row.latitude,
      longitude: row.longitude,
      date: row.date,
      taxonomic_order: row.order,
      location: row.location,
      location_id: row.locationId,
      // the export has no species codes; within the life-list layer the name is the id
      species_code: row.species,
    })),
    home,
  };
}

/** The life list grouped by where each species was first seen (the "Historical lifers" map). */
export function lifersByLocation(data: LifeData): LocationByLiferResponse {
  const out: LocationByLiferResponse = {};
  for (const lifer of data.lifers) {
    out[lifer.location_id] ??= {
      location: {
        location_name: lifer.location,
        latitude: lifer.latitude,
        longitude: lifer.longitude,
        location_id: lifer.location_id,
      },
      lifers: [],
    };
    out[lifer.location_id].lifers.push(lifer);
  }
  return out;
}

/**
 * The species on the life list that eBird's current taxonomy no longer has under that
 * scientific name: renamed, split or lumped since the export was downloaded. Any at all means
 * the export predates a taxonomy update.
 */
export function outdatedSpecies(
  data: LifeData,
  currentScientificNames: string[]
): Lifer[] {
  const current = new Set(currentScientificNames);
  return data.lifers.filter(
    (lifer) => !current.has(lifer.scientific_name ?? '')
  );
}

// --- lists -----------------------------------------------------------------------------------

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * The day whose lists count when planning for `month` (1-12): today, or a day in that month. So
 * likely birds for May are compared with the May list and not with this month's.
 */
export function listDay(month: number, today = new Date()): Date {
  return !month || month === today.getMonth() + 1
    ? today
    : new Date(today.getFullYear(), month - 1, 1);
}

/** Does a sighting on `date` belong on this kind of list today? */
function onList(kind: ListKind, date: string, today: Date): boolean {
  switch (kind) {
    case 'life':
      return true;
    case 'year':
      return date.startsWith(`${today.getFullYear()}-`);
    case 'month': // this month, all years
      return date.slice(5, 7) === pad(today.getMonth() + 1);
    case 'day': // this day of the year, all years
      return (
        date.slice(5) === `${pad(today.getMonth() + 1)}-${pad(today.getDate())}`
      );
  }
}

export function listLabel(kind: ListKind, today = new Date()): string {
  const month = today.toLocaleString('en', { month: 'long' });
  switch (kind) {
    case 'life':
      return 'Life list';
    case 'year':
      return `Year list (${today.getFullYear()})`;
    case 'month':
      return `Month list (${month}, all years)`;
    case 'day':
      return `Day list (${today.getDate()} ${month}, all years)`;
  }
}

export const SCOPE_LABELS: Record<ListScope, string> = {
  county: 'County',
  state: 'State',
  country: 'Country',
  world: 'World',
};

type Place = {
  country?: string | null;
  state?: string | null;
  county_name?: string | null;
};

/** Where a sighting counts for a scope; undefined when the place is not known that finely. */
function scopeKey(scope: ListScope, place: Place): string | undefined {
  const country = place.country ?? place.state?.split('-')[0];
  switch (scope) {
    case 'world':
      return 'world';
    case 'country':
      return country || undefined;
    case 'state':
      return place.state || undefined;
    case 'county':
      // Many states and countries have no counties in eBird: there the export's county is
      // blank and so is the sighting's, and the "county list" is the state list.
      return place.state
        ? `${place.state}|${(place.county_name ?? '').toLowerCase()}`
        : undefined;
  }
}

/**
 * A list as a lookup: "is this species already on my <kind> list for the place this sighting
 * is in?". Built once per (kind, scope); a year of birding is a few thousand lines.
 */
export function buildList(
  data: LifeData,
  kind: ListKind,
  scope: ListScope,
  today = new Date()
): (species: string, place: Place, name?: string) => boolean | undefined {
  const have = new Map<string, Set<string>>();
  for (const s of data.sightings) {
    if (!onList(kind, s.date, today)) continue;
    const key = scopeKey(scope, { state: s.state, county_name: s.county });
    if (!key) continue;
    let set = have.get(key);
    if (!set) have.set(key, (set = new Set()));
    set.add(s.species);
    set.add(`name:${s.name}`);
  }
  return (species, place, name) => {
    const key = scopeKey(scope, place);
    if (!key) return undefined; // cannot tell which list this place belongs to
    const list = have.get(key);
    if (!list) return false;
    return list.has(species) || (!!name && list.has(`name:${name}`));
  };
}

/**
 * The recent sightings that would be new for the chosen list, grouped by location. A sighting
 * that could not be placed at all (a personal location with no hotspot near it) is left out of
 * county, state and country lists rather than guessed at.
 */
export function targetsFrom(
  observations: RecentObservation[],
  data: LifeData,
  kind: ListKind,
  scope: ListScope,
  today = new Date()
): LocationByLiferResponse {
  const has = buildList(data, kind, scope, today);
  const out: LocationByLiferResponse = {};
  const seen = new Set<string>();
  for (const o of observations) {
    const species = speciesOf(o.scientific_name, o.common_name);
    if (!species || has(species, o, plainName(o.common_name)) !== false)
      continue;
    const key = `${o.species_code}|${o.location_id}|${o.date}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out[o.location_id] ??= {
      location: {
        location_name: o.location,
        latitude: o.latitude,
        longitude: o.longitude,
        location_id: o.location_id,
      },
      lifers: [],
    };
    out[o.location_id].lifers.push({
      common_name: o.common_name,
      scientific_name: o.scientific_name,
      latitude: o.latitude,
      longitude: o.longitude,
      date: o.date,
      taxonomic_order: o.taxonomic_order,
      location: o.location,
      location_id: o.location_id,
      species_code: o.species_code,
    });
  }
  return out;
}

/** Species codes among `observations` that are targets: the ones worth asking more about. */
export function targetCodes(targets: LocationByLiferResponse): string[] {
  const codes = new Set<string>();
  for (const place of Object.values(targets)) {
    for (const lifer of place.lifers) codes.add(lifer.species_code);
  }
  return [...codes].sort();
}

// --- storage ---------------------------------------------------------------------------------

const DB = 'birds-eye';
const STORE = 'life-data';
const KEY = 'export';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function withStore<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const request = run(db.transaction(STORE, mode).objectStore(STORE));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}

/** The saved export, or null: none saved, an older format, or storage is unavailable. */
export async function loadLifeData(): Promise<LifeData | null> {
  try {
    const saved = await withStore<LifeData | undefined>('readonly', (s) =>
      s.get(KEY)
    );
    return saved?.version === 2 ? saved : null;
  } catch (error) {
    console.warn('Could not read the saved eBird export:', error);
    return null;
  }
}

/** Save for next time. Failing (private browsing) only costs the convenience. */
export async function saveLifeData(data: LifeData): Promise<void> {
  try {
    await withStore('readwrite', (s) => s.put(data, KEY));
  } catch (error) {
    console.warn('Could not save the eBird export in this browser:', error);
  }
}
