// Which place the statistics are for: a country, a state or a county.
//
// The backend maps a big country as one region per state and a small one whole, so "United
// States" is a sum of regions, "New York" is a region, and "Kings, New York" is a part of one.
// The menu hides that difference: it is always country, then state, then county.
import {
  placeName,
  SpeciesArea,
  SpeciesMapMeta,
  SpeciesMapRegion,
  SpeciesPlace,
} from './speciesMap';

/**
 * What the user last chose to look at, which the map keeps to as it moves. `region` is the unit
 * the data is mapped in (a state of a big country, or a small country) and the default.
 */
export type Level = 'country' | 'region' | 'area';

export type RegionIndex = Required<
  Pick<SpeciesMapMeta, 'regions' | 'countries'>
>;

export type MenuOption = { code: string; name: string };

const byName = (a: MenuOption, b: MenuOption) => a.name.localeCompare(b.name);

/** "US-NY-061" -> "US-NY" -> "US" -> null */
export const parentCode = (code: string): string | null =>
  code.includes('-') ? code.slice(0, code.lastIndexOf('-')) : null;

const countryOf = (r: SpeciesMapRegion) => r.country ?? r.code.split('-')[0];

/** Every country with data, by name. */
export function countryOptions({
  regions,
  countries,
}: RegionIndex): MenuOption[] {
  const names = new Map<string, string>();
  for (const r of regions) {
    const code = countryOf(r);
    if (!names.has(code)) {
      names.set(
        code,
        r.country_name ?? placeName(code, regions).replace(/^the /, '')
      );
    }
  }
  for (const c of countries) names.set(c.code, c.name);
  return [...names].map(([code, name]) => ({ code, name })).sort(byName);
}

/** The states of a country that is mapped by state; empty for one mapped whole. */
export const stateOptions = (index: RegionIndex, country: string) =>
  index.regions
    .filter((r) => countryOf(r) === country && r.code !== country)
    .map(({ code, name }) => ({ code, name }))
    .sort(byName);

/** What picking a country selects: all of it, or its only mapped state. */
export function countrySelection(index: RegionIndex, country: string): string {
  const whole = [...index.countries, ...index.regions].some(
    (r) => r.code === country
  );
  return whole
    ? country
    : (stateOptions(index, country)[0]?.code ?? index.regions[0].code);
}

/** The region or country with this code, or null for a part of a region (or an unknown code). */
export const findRegion = (index: RegionIndex, code: string) =>
  [...index.regions, ...index.countries].find((r) => r.code === code) ?? null;

/** A state or county, in the shape of the region that it is a part of. */
export const areaAsRegion = (
  parent: SpeciesMapRegion,
  area: SpeciesArea
): SpeciesMapRegion => ({ ...parent, ...area });

export function levelOf(index: RegionIndex, code: string): Level {
  if (index.countries.some((c) => c.code === code)) return 'country';
  return index.regions.some((r) => r.code === code) ? 'region' : 'area';
}

/** The code to show for a point on the map, at the level the user is looking at. */
export function codeAtLevel(
  index: RegionIndex,
  place: SpeciesPlace,
  level: Level
): string | null {
  if (!place.region) return null;
  if (
    level === 'country' &&
    index.countries.some((c) => c.code === place.country)
  ) {
    return place.country!;
  }
  if (level === 'area') {
    // under a state region that is a county, under a whole country a state
    const area = place.region.includes('-') ? place.county : place.state;
    return area ?? place.region;
  }
  return place.region;
}
