// "Find a species": where in a region a species is most reliably found.
//
// Served by cloaca (/v1/species_map/*) from tables derived from the eBird Basic Dataset. Every
// number is a share of standard birding outings (complete checklists of 20 minutes to 3 hours)
// in a ~2 km square that reported the species - never a count of records, which mostly shows
// where birders go. The backend ranks squares on the low end of a confidence interval and
// grades the evidence behind each one; this module only fetches and shapes that for the map.
import { Feature, GeoJsonProperties, Geometry } from 'geojson';
import { getJson } from './api';
import { MapPosition, positionParam } from './viewLink';

export type Period = 'day' | 'night';
export type Support = 'strong' | 'some' | 'thin';

export type SpeciesMapRegion = {
  code: string;
  name: string;
  release: string;
  first_year: number;
  last_year: number;
  cell_deg: number;
  min_minutes: number;
  max_minutes: number;
  max_km: number;
  checklists: number;
  observers: number | null; // not known for a country that is a sum of regions
  cells: number;
  species: number | null;
  bbox: Bounds;
  country?: string; // the code of the country it is in (itself, for a country)
  country_name?: string | null;
};

export type SpeciesMapMeta = {
  /** the backend can list the birds of a hotspot, and of the hotspots in view */
  birds?: boolean;
  /** the backend answers for a piece of the map, whatever regions are in it */
  views?: boolean;
  ready: boolean;
  regions?: SpeciesMapRegion[];
  /** the countries that are mapped as several regions, each the sum of them */
  countries?: SpeciesMapRegion[];
};

/** A state or county inside a country, region or state. */
export type SpeciesArea = Pick<
  SpeciesMapRegion,
  'code' | 'name' | 'checklists' | 'observers' | 'bbox'
>;

/**
 * How special a species is to the region, worked out from where in the world it is recorded.
 * Two separate things: `level` (are nearly all its records in this place?) and `range` (is its
 * whole range small, borders ignored?). A bird of one mountain range astride a state line has a
 * tiny range and is endemic to neither side.
 */
export type Endemism = {
  level: 'endemic' | 'near' | null;
  place: string | null; // region or country code the level refers to
  place_name?: string | null;
  range: 'tiny' | 'small' | null;
  range_cells: number; // ~27 km squares holding 95 % of its records worldwide
  country_share: number;
};

/**
 * A bird that experienced birders, or people out with one, find much more often than newcomers on
 * their own do. Only there when the gap is large and is not chance: the backend decides.
 */
export type Experience = {
  ratio: number; // how many times as often
  place: string; // the region or country that was measured in
  place_name?: string | null;
};

/** A bird recorded here in only a year or two of all those covered, however many people saw it. */
export type Rarity = {
  years: number[];
  of: number; // how many years are covered
  first_year: number;
  place: string;
  place_name?: string | null;
};

export type SpeciesOption = {
  code: string;
  name: string;
  scientific_name: string;
  family: string | null;
  period: Period; // when it is found: owls and nightjars are mapped from night outings
  frequency: number; // share of the region's outings (in that period) that report it
  checklists: number;
  cells: number;
  periods: Period[];
  endemic?: Endemism | null;
  experience?: Experience | null;
  rarity?: Rarity | null;
};

export type SpeciesCell = {
  lat: number; // south-west corner
  lon: number;
  checklists: number;
  found: number;
  frequency: number;
  low: number;
  high: number;
  observers: number;
  observers_effective: number;
  observers_found: number;
  support: Support;
  name: string | null; // most-birded eBird hotspot in the square, if any
  hotspot_id: string | null;
  hotspots: number;
  area: string | null; // municipality / county
  rank?: number; // only for squares with strong or some support where it was found
  squares?: number; // base squares summed into this one (1 unless zoomed out)
  squares_found?: number; // ... and in how many of them the species was found
};

export type SpeciesCellsResponse = {
  region: string;
  species: {
    code: string;
    name: string | null; // null for a view that none of its regions has it in
    scientific_name: string | null;
    family: string | null;
    period: Period;
    endemic?: Endemism | null;
    experience?: Experience | null;
    rarity?: Rarity | null;
  };
  period: Period;
  month: number; // 0 = all year
  months: number[];
  cell_deg: number;
  scale?: number; // base squares on a side per returned square
  totals: {
    checklists: number;
    found: number;
    frequency: number;
    cells_found: number;
    cells_ranked: number;
  };
  season: {
    month: number;
    label: string;
    checklists: number;
    frequency: number | null;
  }[];
  /** the part of the region the squares cover, when only a part was asked for */
  bounds?: Bounds | null;
  /**
   * The best 2 km squares, when there were too many to send them all. The backend then answers
   * with bigger squares than it was asked for: see `scale`.
   */
  top?: { cell_deg: number; ranked: number; cells: SpeciesCell[] } | null;
  cells: SpeciesCell[];
};

export const fetchSpeciesMapMeta = () =>
  getJson<SpeciesMapMeta>('v1/species_map/meta', {});

export const fetchSpeciesOptions = async (region: string) =>
  (
    await getJson<{ species: SpeciesOption[] }>('v1/species_map/species', {
      region,
    })
  ).species;

/** The states or counties directly inside a country, region or state. */
export const fetchSpeciesAreas = async (region: string) =>
  (await getJson<{ areas: SpeciesArea[] }>('v1/species_map/areas', { region }))
    .areas;

const boundsParam = (bounds?: Bounds) =>
  bounds ? { bounds: bounds.map((v) => v.toFixed(2)).join(',') } : {};

export const fetchSpeciesCells = (
  region: string,
  species: string,
  month: number,
  period: Period | 'auto',
  scale: MapScale = 1,
  bounds?: Bounds
) =>
  getJson<SpeciesCellsResponse>('v1/species_map/cells', {
    region,
    species,
    month,
    period,
    ...(scale > 1 ? { scale } : {}),
    ...boundsParam(bounds),
  });

// The same three for a piece of the map, whatever regions are in it.

const viewParam = (bounds: Bounds) => ({
  bounds: bounds.map((v) => v.toFixed(3)).join(','),
});

export const fetchViewSpecies = (bounds: Bounds) =>
  getJson<{ regions: string[]; species: SpeciesOption[] }>(
    'v1/species_map/species',
    viewParam(bounds)
  );

/** `squares`: false for the totals and the season alone. */
export const fetchViewCells = (
  bounds: Bounds,
  species: string,
  month: number,
  period: Period,
  scale: MapScale,
  squares = true
) =>
  getJson<SpeciesCellsResponse>('v1/species_map/cells', {
    species,
    month,
    period,
    ...(scale > 1 ? { scale } : {}),
    ...(squares ? {} : { squares: 'false' }),
    ...viewParam(bounds),
  });

export const fetchViewHotspots = (
  bounds: Bounds,
  species: string,
  month: number,
  period: Period
) =>
  getJson<SpeciesHotspotsResponse>('v1/species_map/hotspots', {
    species,
    month,
    period,
    ...viewParam(bounds),
  });

/**
 * A 2 km square is a pixel or two on a map of a whole state, so from further out the map asks
 * for the same numbers summed into bigger squares: 5 x 5 (about 10 km) and 25 x 25 (about 50 km).
 */
export type MapScale = 1 | 5 | 25;
export const FINE_ZOOM = 9.5; // from here in, the 2 km squares themselves
export const MID_ZOOM = 6.5; // below this, the biggest squares
export function scaleForZoom(zoom: number): MapScale {
  if (zoom >= FINE_ZOOM) return 1;
  return zoom >= MID_ZOOM ? 5 : 25;
}
/**
 * From far out the map shows the biggest squares whether or not "Likely areas" is on: whole
 * states of pins are a crowd to read, and a country can have more hotspots than can be sent.
 */
export const squaresShown = (areas: boolean, scale: MapScale) =>
  areas || scale === 25;
/** The zoom at which a square of this scale gives way to the next finer one. */
export const zoomInTarget = (scale: number) =>
  scale > 5 ? MID_ZOOM + 0.5 : FINE_ZOOM + 0.5;

/** "MX" -> "Mexico"; a mapped region's own code ("US-NY") -> its name. */
export function placeName(
  code: string,
  regions: Pick<SpeciesMapRegion, 'code' | 'name'>[] = []
): string {
  const region = regions.find((r) => r.code === code);
  if (region) return region.name;
  try {
    const name = new Intl.DisplayNames(['en'], { type: 'region' }).of(
      code.split('-')[0]
    );
    return !name || name === code ? code : code === 'US' ? 'the US' : name;
  } catch {
    return code;
  }
}

/**
 * What is worth knowing about a bird before going to look for it, in the few words shown beside it
 * in the list: "★ Oaxaca endemic · 💎 tiny range · 🔭 takes experience".
 */
export function speciesTag(
  o: Pick<SpeciesOption, 'period' | 'endemic' | 'experience' | 'rarity'>
): string {
  const parts: string[] = [];
  // endemic to what: a stray in New York can be endemic to the US
  const where = o.endemic?.place
    ? `${o.endemic.place_name ?? placeName(o.endemic.place)} `
    : '';
  if (o.endemic?.level === 'endemic') parts.push(`★ ${where}endemic`);
  if (o.endemic?.level === 'near') parts.push(`☆ ${where}near-endemic`);
  if (o.endemic?.range) parts.push(`💎 ${o.endemic.range} range`);
  if (o.experience) parts.push('🔭 takes experience or a guide');
  if (o.period === 'night') parts.push('🌙 after dark');
  // measured in one region, and often not so in the next: say which
  if (o.rarity) {
    parts.push(
      `🦄 hardly ever reported in ${o.rarity.place_name ?? placeName(o.rarity.place)}`
    );
  }
  return parts.join(' · ');
}

export const MONTH_NAMES =
  'January February March April May June July August September October November December'.split(
    ' '
  );

/** "July 2026" from "relJul-2026": eBird's data ends there, months before anyone reads this. */
export function dataEnd(release: string): string {
  const [, month, year] = /^rel([A-Z][a-z]{2})-(\d{4})$/.exec(release) ?? [];
  const i = MONTH_NAMES.findIndex((m) => m.startsWith(month));
  return month && i >= 0 ? `${MONTH_NAMES[i]} ${year}` : release;
}

export function experienceSentence(e: Experience | null | undefined): string {
  if (!e) return '';
  return `🔭 Takes experience or a guide: in ${e.place_name ?? placeName(e.place)}, birders who have either find it about ${e.ratio.toFixed(1)} times as often as newcomers on their own.`;
}

export function raritySentence(
  r: Rarity | null | undefined,
  release: string
): string {
  if (!r) return '';
  return `🦄 Hardly ever reported in ${r.place_name ?? placeName(r.place)}: only in ${r.years.join(' and ')} (eBird data from ${r.first_year} to ${dataEnd(release)}).`;
}

/** The same, as sentences for the panel. */
export function endemicSentence(
  e: Endemism | null | undefined,
  regions: Pick<SpeciesMapRegion, 'code' | 'name'>[] = []
): string {
  if (!e) return '';
  const place = e.place ? (e.place_name ?? placeName(e.place, regions)) : '';
  const parts: string[] = [];
  if (e.level === 'endemic') parts.push(`★ Found only in ${place}.`);
  if (e.level === 'near') {
    parts.push(
      `☆ Almost only in ${place}: ${formatPercent(e.country_share)} of its records worldwide.`
    );
  }
  if (e.range) {
    const areas = `${e.range_cells} area${e.range_cells === 1 ? '' : 's'}`;
    parts.push(
      `💎 ${e.range === 'tiny' ? 'Tiny' : 'Small'} range: nearly all its records anywhere are in ${areas} about 27 km across.`
    );
  }
  return parts.join(' ');
}

/**
 * One eBird hotspot where the species was found, with its own share of outings: the same numbers
 * and the same support rule as a square, over the outings filed at that hotspot. A square says
 * whereabouts; these say which of the places in it.
 */
export type SpeciesHotspot = {
  id: string; // eBird locality id
  name: string;
  region?: string; // the mapped region it is in, for a view that can hold several
  lat: number;
  lon: number;
  checklists: number;
  found: number;
  frequency: number;
  low: number;
  high: number;
  observers: number;
  observers_effective: number;
  observers_found: number;
  support: Support;
  rank?: number;
  // Reasons to read the percentage with care; most hotspots have none.
  /** all its reports are from before: the last season with one, and the outings after that */
  old?: { last: string; checklists_since: number; seasons_since: number };
  /** how many of the reports the same birder made, when that is most of them */
  one_birder?: number;
  /** about how often a newcomer alone, and an experienced or guided birder, find it here */
  by_experience?: { new: number; experienced: number };
};

/** "US-NY" -> "US" */
export const countryOf = (region: string) => region.split('-')[0];

/** "CA" -> 🇨🇦 (Windows has no flags and shows the two letters). '' for what is no country. */
export function countryFlag(country: string): string {
  if (!/^[A-Z]{2}$/.test(country) || (country[0] === 'X' && country !== 'XK')) {
    return '';
  }
  return String.fromCodePoint(
    ...[...country].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65)
  );
}

/** "Nov–Jan", or '' for the whole year. */
export const monthWindow = (month: number) => {
  if (!month) return '';
  const name = (m: number) => MONTH_NAMES[(m + 12) % 12].slice(0, 3);
  return `${name(month - 2)}–${name(month)}`;
};

const sentence = (text: string) => text[0].toUpperCase() + text.slice(1);

/**
 * What the outings after an old report's last season showed. There may be none at all: people
 * stop visiting once a stray bird has left.
 */
export function outingsSince(outings: number, when = ''): string {
  const window = when ? ` ${when}` : '';
  if (!outings) return `no${window} outings here in later years`;
  return `none on the next ${outings.toLocaleString()}${window} ${outings === 1 ? 'outing' : 'outings'}`;
}

/**
 * What to warn about at a hotspot, in words. The data ends months ago, so an old report is always
 * given with that date: it says what happened up to then and never that the bird is gone.
 */
export function hotspotWarnings(
  h: Pick<SpeciesHotspot, 'old' | 'one_birder' | 'found'>,
  month: number,
  release: string
): string[] {
  const out: string[] = [];
  if (h.old) {
    const when = monthWindow(month);
    out.push(
      `Last reported here in ${when ? `${when} ` : ''}${h.old.last}. ${sentence(outingsSince(h.old.checklists_since, when))}, in data up to ${dataEnd(release)}.`
    );
  }
  if (h.one_birder) {
    out.push(
      h.one_birder === h.found
        ? `One birder made all ${h.found.toLocaleString()} reports.`
        : `One birder made ${h.one_birder.toLocaleString()} of the ${h.found.toLocaleString()} reports.`
    );
  }
  return out;
}

export type SpeciesHotspotsResponse = {
  region: string;
  species: string;
  period: Period;
  month: number;
  bounds?: Bounds | null; // the part of the region they are from, if only a part
  available: boolean; // false when the backend has no hotspot tables
  hotspots: SpeciesHotspot[];
};

/** The most hotspots the backend sends for one request; past that, only the most reliable. */
export const MAX_HOTSPOTS = 20_000;

export const fetchSpeciesHotspots = (
  region: string,
  species: string,
  month: number,
  period: Period | 'auto',
  bounds?: Bounds
) =>
  getJson<SpeciesHotspotsResponse>('v1/species_map/hotspots', {
    region,
    species,
    month,
    period,
    ...boundsParam(bounds),
  });

/** Where a point is: the mapped region it falls in (none where nothing is mapped). */
export type SpeciesPlace = {
  region: string | null;
  name: string | null;
  /** the county (or its local equivalent) there */
  area: string | null;
  // the codes to ask for each level by; absent or null where the data does not say
  country?: string | null;
  country_name?: string | null;
  state?: string | null;
  state_name?: string | null;
  county?: string | null;
};

// asked per 0.005 degree (about 500 m), the grid the backend knows borders by: coarser puts
// towns on a border river on the wrong side, finer would only defeat the caches on the way
const onPlaceGrid = (degrees: number) =>
  (Math.round(degrees * 200) / 200).toFixed(3);

export const fetchSpeciesPlace = (
  latitude: number,
  longitude: number,
  reachKm = 0
) =>
  getJson<SpeciesPlace>('v1/species_map/locate', {
    latitude: onPlaceGrid(latitude),
    longitude: onPlaceGrid(longitude),
    reach_km: reachKm,
  });

/**
 * How far from the map's centre still counts as "here": about 80 px of map at this zoom, in
 * the steps the backend keeps answers for. Zoomed in it is the backend's own default (0); a map
 * showing a whole country may look 160 km away, or thinly birded country reads as unmapped.
 */
export function placeReachKm(zoom: number, latitude: number): number {
  const kmPerPixel =
    (40075 * Math.cos((latitude * Math.PI) / 180)) / (512 * 2 ** zoom);
  const km = 80 * kmPerPixel;
  if (km <= 11) return 0;
  return km <= 33 ? 33 : km <= 88 ? 88 : 160;
}

/** "Kings · New York · United States": smallest place first, the way eBird names regions. */
export function placeTrail(place: SpeciesPlace): string {
  const parts = [place.area, place.state_name, place.name];
  // a state or province: name its country too ("US-NY" -> United States)
  if (place.region?.includes('-')) {
    const country = place.region.split('-')[0];
    let name = place.country_name;
    try {
      name ??= new Intl.DisplayNames(['en'], { type: 'region' }).of(country);
    } catch {
      // the code is better than nothing
    }
    parts.push(name ?? country);
  }
  // a county without a name of its own carries its state's
  return parts.filter((part, i) => part && part !== parts[i - 1]).join(' · ');
}

/** From this zoom in, every hotspot has its pin. */
export const ALL_PINS_ZOOM = 10;
const PIN_SPACING_PX = 14;

/**
 * The zooms at which each hotspot is drawn, as digits: "689" is at 6, 8 and 9. From
 * ALL_PINS_ZOOM in, all of them are. A common bird's hotspots would merge into one blob on a map
 * of a whole state, so from further out a pin gives way to a better one closer than about its own
 * width. `hotspots` come best first, and every zoom starts afresh: were a pin to keep its place
 * from further out, a weak hotspot would hide a better one that only fits once zoomed in.
 */
export function pinZooms(hotspots: SpeciesHotspot[]): string[] {
  const zooms = hotspots.map(() => '');
  // Web Mercator, as a share of the world's width
  const points = hotspots.map((h) => {
    const sin = Math.sin((h.lat * Math.PI) / 180);
    return [
      (h.lon + 180) / 360,
      0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI),
    ];
  });
  for (let zoom = 0; zoom < ALL_PINS_ZOOM; zoom++) {
    const perPin = (512 * 2 ** zoom) / PIN_SPACING_PX;
    const taken = new Map<string, [number, number][]>();
    const isTaken = (x: number, y: number) => {
      const [col, row] = [Math.floor(x), Math.floor(y)];
      for (let c = col - 1; c <= col + 1; c++) {
        for (let r = row - 1; r <= row + 1; r++) {
          const near = taken.get(`${c},${r}`) ?? [];
          if (near.some(([a, b]) => Math.hypot(a - x, b - y) < 1)) return true;
        }
      }
      return false;
    };
    points.forEach(([px, py], i) => {
      const [x, y] = [px * perPin, py * perPin];
      if (isTaken(x, y)) return;
      const key = `${Math.floor(x)},${Math.floor(y)}`;
      taken.set(key, [...(taken.get(key) ?? []), [x, y]]);
      zooms[i] += zoom;
    });
  }
  return zooms;
}

/** Whether a pin with these `pinZooms` is on a map at this zoom. */
export const pinDrawn = (zooms: string, zoom: number) =>
  zoom >= ALL_PINS_ZOOM || zooms.includes(String(Math.floor(zoom)));

/** Hotspots as points; the label is the name with the share of outings under it. */
export function hotspotsToGeoJson(
  hotspots: SpeciesHotspot[],
  zooms: string[] = pinZooms(hotspots)
): Feature<Geometry, GeoJsonProperties>[] {
  return hotspots.map((h, i) => ({
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [h.lon, h.lat] },
    properties: {
      id: h.id,
      name: h.name,
      // an old percentage next to a name would read as today's odds
      label: `${h.name}\n${h.old ? 'older reports' : formatPercent(h.frequency)}`,
      frequency: h.frequency,
      support: h.support,
      old: !!h.old,
      zooms: zooms[i],
      // labels and dots of the most reliable hotspots win where they collide
      sort: (h.old ? 1 : 0) - h.low,
    },
  }));
}

/** A stable id for a square, used to link the list, the map and the hover outline. */
export const cellId = (cell: Pick<SpeciesCell, 'lat' | 'lon'>) =>
  `${cell.lat.toFixed(4)},${cell.lon.toFixed(4)}`;

export const cellCenter = (
  cell: Pick<SpeciesCell, 'lat' | 'lon'>,
  cellDeg: number
): [number, number] => [cell.lon + cellDeg / 2, cell.lat + cellDeg / 2];

/** What to call a square: its hotspot if it has one, else "near <municipality>". */
export function cellLabel(cell: Pick<SpeciesCell, 'name' | 'area'>): string {
  if (cell.name) return cell.name;
  if (cell.area) return `Near ${cell.area}`;
  return 'Unnamed area';
}

/** 0.8452 -> "85%", 0.004 -> "<1%", 0 -> "0%". Never rounds a real detection down to 0%. */
export function formatPercent(share: number): string {
  if (share <= 0) return '0%';
  if (share < 0.01) return '<1%';
  if (share > 0.99 && share < 1) return '>99%';
  return `${Math.round(share * 100)}%`;
}

export const SUPPORT_LABEL: Record<Support, string> = {
  strong: 'Well surveyed',
  some: 'Lightly surveyed',
  thin: 'Too little data to rank',
};

/** One sentence on why a square has the support it has. */
/**
 * Enough outings, but not enough different people behind them. The tier is the test, not the
 * displayed observer figure: that one is rounded, so 2.96 reads as 3.0 and still falls short.
 */
function fewPeople(cell: Pick<SpeciesCell, 'support' | 'checklists'>): boolean {
  return cell.support !== 'strong' && cell.checklists >= 20;
}

/** The few words that follow a ranked square in the list when it is not fully trusted. */
export function supportNote(
  cell: Pick<SpeciesCell, 'support' | 'checklists'>
): string {
  if (cell.support === 'strong') return '';
  return fewPeople(cell) ? 'mostly the same few people' : 'few outings';
}

export function supportReason(cell: SpeciesCell): string {
  const lists = `${cell.checklists.toLocaleString()} outing${cell.checklists === 1 ? '' : 's'}`;
  const people = `${cell.observers.toLocaleString()} observer${cell.observers === 1 ? '' : 's'}`;
  if (cell.support === 'strong') return `${lists} by ${people}.`;
  // many lists, few effective observers: the number is mostly one person's birding
  if (fewPeople(cell)) {
    return `${lists}, but almost all by the same ${cell.observers_effective < 2 ? 'person' : 'few people'} - this says as much about them as about the place.`;
  }
  if (cell.support === 'some') return `Only ${lists} by ${people}.`;
  return `Only ${lists} by ${people} - too few to say how reliable it is.`;
}

/** west, south, east, north */
export type Bounds = [number, number, number, number];

/** Bounds with this many times their own width and height added on each side. */
export function growBounds(bounds: Bounds, by: number): Bounds {
  const [west, south, east, north] = bounds;
  const width = east >= west ? east - west : east - west + 360;
  const height = north - south;
  return wrapBounds([
    west - by * width,
    south - by * height,
    west + width + by * width,
    north + by * height,
  ]);
}

/** Splits a view into bounds within -180..180; west above east means across the date line. */
export function wrapBounds([west, south, east, north]: Bounds): Bounds {
  const lat = (v: number) => Math.max(-90, Math.min(90, v));
  if (east - west >= 360) return [-180, lat(south), 180, lat(north)];
  const wrap = (v: number) => ((((v + 180) % 360) + 360) % 360) - 180;
  return [wrap(west), lat(south), wrap(east), lat(north)];
}

/**
 * Regions on both sides of the date line that the tables frame as nearly the whole globe, west
 * of one side to east of the other: where they really are. East is above 180, as map libraries
 * take it.
 */
const ACROSS_DATE_LINE: Record<string, Bounds> = {
  FJ: [176.8, -19.3, 181.9, -15.9],
  'FJ-N': [178.4, -17.1, 180.3, -16.0],
  'FJ-E': [177.0, -19.3, 181.9, -12.4],
  KI: [172.5, -11.6, 210.0, 4.9],
  UM: [166.4, 5.7, 200.2, 28.4],
  'US-AK-016': [172.3, 51.2, 195.0, 57.4],
};

/** The frame to open a region on. */
export function regionFrame(region: { code: string; bbox: Bounds }): Bounds {
  const [west, , east] = region.bbox;
  return (east - west > 180 && ACROSS_DATE_LINE[region.code]) || region.bbox;
}

/** Whether `inner` lies within `outer`; both may cross the date line. */
export function boundsContain(outer: Bounds, inner: Bounds): boolean {
  if (inner[1] < outer[1] || inner[3] > outer[3]) return false;
  const width = (b: Bounds) => (b[2] >= b[0] ? b[2] - b[0] : b[2] - b[0] + 360);
  const from = (((inner[0] - outer[0]) % 360) + 360) % 360;
  return width(outer) >= 360 || from + width(inner) <= width(outer);
}

/** The hotspots inside `view`; all of them when there is no view. */
export function hotspotsInView(
  hotspots: SpeciesHotspot[],
  view: Bounds | null
): SpeciesHotspot[] {
  if (!view) return hotspots;
  const [west, south, east, north] = view;
  return hotspots.filter(
    ({ lat, lon }) =>
      lat >= south &&
      lat <= north &&
      // the map can be scrolled past the date line, where its longitudes pass 180
      [lon, lon + 360, lon - 360].some((x) => x >= west && x <= east)
  );
}

/** The squares with their middle inside `view`; all of them when there is no view. */
export function cellsInView(
  response: SpeciesCellsResponse,
  view: Bounds | null
): SpeciesCell[] {
  if (!view) return response.cells;
  // a summed square can be bigger than the view: count one that is partly in it
  const reach = (response.scale ?? 1) > 1 ? response.cell_deg / 2 : 0;
  const west = view[0] - reach;
  const south = view[1] - reach;
  const east = view[2] + reach;
  const north = view[3] + reach;
  return response.cells.filter((cell) => {
    const [lon, lat] = cellCenter(cell, response.cell_deg);
    // the map can be scrolled past the date line, where its longitudes pass 180
    const inside = [lon, lon + 360, lon - 360].some(
      (x) => x >= west && x <= east
    );
    return inside && lat >= south && lat <= north;
  });
}

/**
 * [west, south, east, north] around the squares where the species was found: the ranked ones
 * when there are any (a single stray record far away should not set the frame), else all of them.
 * `home` is the region's own frame, which leaves out its far corners: a bird found mostly inside
 * it is framed inside it, so that a robin in Alaska does not center the United States on Canada.
 */
export function foundBounds(
  response: SpeciesCellsResponse,
  home?: Bounds
): Bounds | null {
  const found = response.cells.filter((cell) => cell.found > 0);
  const ranked = found.filter((cell) => cell.support !== 'thin');
  let cells = ranked.length ? ranked : found;
  if (home) {
    const inside = cellsInView({ ...response, cells }, home);
    if (inside.length > cells.length / 2) cells = inside;
  }
  if (!cells.length) return null;
  const d = response.cell_deg;
  const latitudes = cells.map((c) => c.lat);
  // The narrowest frame round the globe is the one that leaves out the widest gap: a bird of
  // Fiji or the Aleutians is found on both sides of the date line, a few degrees apart.
  const longitudes = cells.map((c) => c.lon).sort((a, b) => a - b);
  let west = longitudes[0];
  let east = longitudes[longitudes.length - 1];
  let widest = west + 360 - east;
  for (let i = 1; i < longitudes.length; i++) {
    if (longitudes[i] - longitudes[i - 1] > widest) {
      widest = longitudes[i] - longitudes[i - 1];
      west = longitudes[i];
      east = longitudes[i - 1] + 360;
    }
  }
  return [
    west,
    latitudes.reduce((a, b) => Math.min(a, b)),
    east + d,
    latitudes.reduce((a, b) => Math.max(a, b)) + d,
  ];
}

/**
 * The share of outings that gets the darkest color. The 2 km squares keep the plain share, so
 * it is 1. Summed squares answer "whereabouts", and a bird of a few mountain tops is under 1 %
 * of the outings in any 50 km square: shaded by that share they would all be nearly white. So
 * from far out it is the best square on the map. Squares with too little data do not set it,
 * unless there are no others: one lucky outing of three would make every real place look pale.
 */
export function darkestShare(
  response: Pick<SpeciesCellsResponse, 'scale' | 'cells'>
): number {
  if ((response.scale ?? 1) === 1) return 1;
  const best = (cells: SpeciesCell[]) =>
    cells.reduce((top, c) => Math.max(top, c.frequency), 0);
  return (
    best(response.cells.filter((c) => c.support !== 'thin')) ||
    best(response.cells) ||
    1
  );
}

/** A share on the color key, where 0.4 % and 0.8 % have to read differently: "0.4%", "15%". */
export const keyPercent = (share: number): string =>
  `${Number((share * 100).toPrecision(2))}%`;

/** Squares to list, best first, with the response each belongs to (it knows their size). */
export type PlaceList = {
  cells: SpeciesCell[];
  total: number; // how many there are, when `cells` is only the best of them
  response: SpeciesCellsResponse;
};

const ranked = (cells: SpeciesCell[]) =>
  cells.filter((c) => c.rank !== undefined);

/** The places to list for the whole region: its 2 km squares, however few of them were sent. */
export function regionPlaces(data: SpeciesCellsResponse): PlaceList {
  if (!data.top) {
    const cells = ranked(data.cells);
    return { cells, total: cells.length, response: data };
  }
  const { cells, cell_deg, ranked: total } = data.top;
  return { cells, total, response: { ...data, cells, cell_deg, scale: 1 } };
}

/**
 * The places to list for the part of the map in view. `drawn` is what the map shows, which has
 * smaller squares than `data` once a big country is zoomed in.
 */
export function placesInView(
  data: SpeciesCellsResponse,
  drawn: SpeciesCellsResponse | null,
  view: Bounds
): PlaceList {
  const finer = drawn && (drawn.scale ?? 1) < (data.scale ?? 1);
  const response = finer ? drawn : data;
  const cells = ranked(cellsInView(response, view));
  return { cells, total: cells.length, response };
}

/** Squares as GeoJSON polygons, drawn in rank order with the best on top. */
export function cellsToGeoJson(
  response: SpeciesCellsResponse
): Feature<Geometry, GeoJsonProperties>[] {
  const d = response.cell_deg;
  // from far out, a floor keeps every square with the bird visibly purple
  const wide = (response.scale ?? 1) > 1;
  const darkest = darkestShare(response);
  const shade = (frequency: number) =>
    wide ? Math.max(0.12, Math.min(1, frequency / darkest)) : frequency;
  return response.cells.map((cell) => {
    const { lat, lon } = cell;
    return {
      type: 'Feature',
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [lon, lat],
            [lon + d, lat],
            [lon + d, lat + d],
            [lon, lat + d],
            [lon, lat],
          ],
        ],
      },
      properties: {
        id: cellId(cell),
        found: cell.found,
        frequency: cell.frequency,
        shade: shade(cell.frequency),
        support: cell.support,
        // best squares last = drawn on top where outlines meet
        sort: cell.found ? cell.low : -1,
      },
    } as Feature<Geometry, GeoJsonProperties>;
  });
}

// --- shareable links ----------------------------------------------------------------------

export type SpeciesLink = {
  region: string | null;
  species: string | null;
  month: number;
  period: Period | 'auto';
  /** the "Likely areas" squares are shown instead of just the hotspots */
  areas: boolean;
  /** where the map is; only without a region. Read by viewLink.ts, as for the other layers. */
  at?: MapPosition;
};

/** Read ?species=purtod1&month=3&period=night&region=PR; anything malformed is ignored. */
export function parseSpeciesLink(
  search: string,
  today: Date = new Date()
): SpeciesLink {
  const q = new URLSearchParams(search);
  const period = q.get('period');
  const region = q.get('region');
  const species = q.get('species');
  return {
    region:
      region && /^[A-Z]{2}(-[A-Z0-9]{1,3}){0,2}$/.test(region) ? region : null,
    species: species && /^[a-z0-9]{3,12}$/.test(species) ? species : null,
    month: monthInLink(q.get('month'), today),
    period: period === 'day' || period === 'night' ? period : 'auto',
    areas: q.get('areas') === '1',
  };
}

/**
 * The map opens on the current month: over a whole year, a winter gull looks as scarce in January
 * as in July. All year is a choice, and says so in the link ("month=all").
 */
function monthInLink(raw: string | null, today: Date): number {
  if (raw === 'all') return 0;
  const month = Number(raw);
  return raw && Number.isInteger(month) && month >= 1 && month <= 12
    ? month
    : today.getMonth() + 1;
}

/**
 * The query string for a selection; defaults are left out so links stay short. The month is always
 * there: "this month" would be another month for whoever opens the link later.
 */
export function buildSpeciesLink(link: SpeciesLink): string {
  const q = new URLSearchParams();
  if (link.species) {
    if (link.region) q.set('region', link.region);
    q.set('species', link.species);
    q.set('month', link.month ? String(link.month) : 'all');
    if (link.period !== 'auto') q.set('period', link.period);
    if (link.areas) q.set('areas', '1');
    if (!link.region && link.at) q.set('at', positionParam(link.at));
  }
  const s = q.toString().replace(/%2C/g, ',');
  return s ? `?${s}` : '';
}

// Sequential, one hue, light -> dark: frequency is a magnitude. Purple because the basemap
// already spends blue on water and green on parks. Stops are share-of-outings.
export const FREQUENCY_STOPS: [number, string][] = [
  [0, '#f3e8fb'],
  [0.1, '#dcc0f2'],
  [0.3, '#b785e0'],
  [0.6, '#8544bd'],
  [1, '#4a1a80'],
];

export const SUPPORT_OPACITY: Record<Support, number> = {
  strong: 0.85,
  some: 0.6,
  thin: 0.28,
};
