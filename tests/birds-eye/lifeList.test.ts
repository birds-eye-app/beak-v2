// cspell:ignore Setophaga coronata Cyanocitta cristata Cyanolyca nanus Larinae platyrhynchos rubripes
// cspell:ignore aestiva Limnodromus griseus scolopaceus Baeolophus Baeolo Juárez
import { describe, expect, it } from 'vitest';
import type { RecentObservation } from '../../src/birds-eye/api';
import {
  buildList,
  isoDate,
  lifersByLocation,
  outdatedSpecies,
  listDay,
  listLabel,
  parseExport,
  speciesOf,
  targetCodes,
  targetsFrom,
} from '../../src/birds-eye/lifeList';

const HEADER =
  'Submission ID,Common Name,Scientific Name,Taxonomic Order,Count,State/Province,County,Location ID,Location,Latitude,Longitude,Date,Time,Protocol,Duration (Min),All Obs Reported,Distance Traveled (km),Area Covered (ha),Number of Observers,Breeding Code,Observation Details,Checklist Comments,ML Catalog Numbers';

const row = (
  id: string,
  common: string,
  sci: string,
  state: string,
  county: string,
  loc: string,
  date: string,
  time = '07:00 AM'
) =>
  `${id},${common},${sci},100,1,${state},${county},${loc},"Place ${loc}",40.6,-73.9,${date},${time},Traveling,60,1,1,,1,,,,`;

const CSV = [
  HEADER,
  row(
    'S1',
    'Blue Jay',
    'Cyanocitta cristata',
    'US-NY',
    'Kings',
    'L1',
    '2020-05-01'
  ),
  row(
    'S2',
    'Blue Jay',
    'Cyanocitta cristata',
    'US-NJ',
    'Bergen',
    'L2',
    '2026-12-22'
  ),
  row(
    'S3',
    'Yellow-rumped Warbler (Myrtle)',
    'Setophaga coronata coronata',
    'US-NY',
    'Kings',
    'L1',
    '2021-10-10'
  ),
  row('S3', 'gull sp.', 'Larinae sp.', 'US-NY', 'Kings', 'L1', '2021-10-10'),
  row(
    'S3',
    'Mallard (Domestic type)',
    'Anas platyrhynchos (Domestic type)',
    'US-NY',
    'Kings',
    'L1',
    '2021-10-10'
  ),
  row(
    'S4',
    'Dwarf Jay',
    'Cyanolyca nanus',
    'MX-OAX',
    'Oaxaca de Juárez',
    'L3',
    '12-20-26'
  ),
  row(
    'S0',
    'Yellow-rumped Warbler',
    'Setophaga coronata',
    'US-NY',
    'Queens',
    'L4',
    '2019-01-01'
  ),
].join('\n');

const TODAY = new Date(2026, 11, 22);
const data = parseExport(CSV, TODAY);

const recent = (
  over: Partial<RecentObservation> & { scientific_name: string }
): RecentObservation => ({
  species_code: over.scientific_name.slice(0, 6),
  common_name: over.scientific_name,
  taxonomic_order: 1,
  location: 'Somewhere',
  location_id: 'L9',
  latitude: 40,
  longitude: -74,
  date: '2026-12-21 08:00',
  country: 'US',
  state: 'US-NY',
  county: 'US-NY-047',
  county_name: 'Kings',
  nearby: true,
  ...over,
});

describe('reading an eBird export in the browser', () => {
  it('rejects a file that is not an export', () => {
    expect(() => parseExport('a,b,c\n1,2,3')).toThrow(/not an eBird/);
  });

  it('counts subspecies as their species and drops what is not a species', () => {
    expect(speciesOf('Setophaga coronata coronata', 'x')).toBe(
      'Setophaga coronata'
    );
    expect(speciesOf('Larinae sp.', 'gull sp.')).toBeUndefined();
    expect(speciesOf('Anas platyrhynchos x rubripes', 'x')).toBeUndefined();
    expect(speciesOf('Limnodromus griseus/scolopaceus', 'x')).toBeUndefined();
    expect(data.lifers.map((l) => l.scientific_name)).toEqual([
      'Setophaga coronata',
      'Cyanocitta cristata',
      'Cyanolyca nanus',
    ]);
  });

  it('reads both date formats', () => {
    expect(isoDate('2025-11-20')).toBe('2025-11-20');
    expect(isoDate('11-29-25')).toBe('2025-11-29');
    expect(isoDate('yesterday')).toBeUndefined();
  });

  it('maps each lifer where it was first seen, under its plain name', () => {
    const byPlace = lifersByLocation(data);
    expect(byPlace.L4.lifers[0].common_name).toBe('Yellow-rumped Warbler');
    expect(byPlace.L1.lifers.map((l) => l.common_name)).toEqual(['Blue Jay']);
    expect(byPlace.L2).toBeUndefined(); // a later Blue Jay is not a lifer
  });

  it('takes the place with the most checklists as home', () => {
    expect(data.home?.location_id).toBe('L1');
    expect(data.home?.checklist_count).toBe(2);
  });
});

describe('an export from before a taxonomy update', () => {
  it('names the species eBird no longer has under that name', () => {
    const current = [
      'Cyanocitta cristata',
      'Cyanolyca nanus',
      'Setophaga aestiva',
    ];
    expect(outdatedSpecies(data, current).map((l) => l.common_name)).toEqual([
      'Yellow-rumped Warbler',
    ]);
    expect(outdatedSpecies(data, [...current, 'Setophaga coronata'])).toEqual(
      []
    );
  });
});

describe('lists', () => {
  it('scopes a life list to county, state, country or world', () => {
    const jay = 'Cyanocitta cristata';
    const inKings = { state: 'US-NY', county_name: 'Kings', country: 'US' };
    const inQueens = { state: 'US-NY', county_name: 'Queens', country: 'US' };
    const inTexas = { state: 'US-TX', county_name: 'Harris', country: 'US' };
    expect(buildList(data, 'life', 'county', TODAY)(jay, inKings)).toBe(true);
    expect(buildList(data, 'life', 'county', TODAY)(jay, inQueens)).toBe(false);
    expect(buildList(data, 'life', 'state', TODAY)(jay, inQueens)).toBe(true);
    expect(buildList(data, 'life', 'state', TODAY)(jay, inTexas)).toBe(false);
    expect(buildList(data, 'life', 'country', TODAY)(jay, inTexas)).toBe(true);
    expect(buildList(data, 'life', 'world', TODAY)('Cyanolyca nanus', {})).toBe(
      true
    );
  });

  it('treats a state without counties as one county', () => {
    const has = buildList(data, 'life', 'county', TODAY);
    // the export's Mexican row has a county; a sighting in a county-less state does not
    expect(has('Cyanolyca nanus', { state: 'MX-DIF' })).toBe(false);
    expect(has('Cyanocitta cristata', {})).toBeUndefined(); // not placed at all
  });

  it('keeps year, month and day lists apart', () => {
    const jay = 'Cyanocitta cristata';
    const nj = { state: 'US-NJ', country: 'US' };
    const ny = { state: 'US-NY', country: 'US' };
    expect(buildList(data, 'year', 'state', TODAY)(jay, nj)).toBe(true);
    expect(buildList(data, 'year', 'state', TODAY)(jay, ny)).toBe(false);
    expect(buildList(data, 'month', 'world', TODAY)(jay, {})).toBe(true);
    expect(
      buildList(data, 'month', 'world', TODAY)('Setophaga coronata', {})
    ).toBe(false);
    expect(buildList(data, 'day', 'world', TODAY)(jay, {})).toBe(true);
    expect(buildList(data, 'day', 'world', TODAY)('Cyanolyca nanus', {})).toBe(
      false
    );
    expect(listLabel('day', TODAY)).toBe('Day list (22 December, all years)');
  });
});

describe('targets', () => {
  const seen = recent({ scientific_name: 'Cyanocitta cristata' });
  const needed = recent({ scientific_name: 'Baeolophus bicolor' });
  const personal = recent({
    scientific_name: 'Baeolophus bicolor',
    location_id: 'L10',
    state: null,
    county: null,
    county_name: null,
    country: null,
  });

  it('keeps only sightings that are new for the chosen list', () => {
    const targets = targetsFrom(
      [seen, needed, needed],
      data,
      'life',
      'world',
      TODAY
    );
    expect(Object.keys(targets)).toEqual(['L9']);
    expect(targets.L9.lifers.map((l) => l.scientific_name)).toEqual([
      'Baeolophus bicolor',
    ]);
    expect(targetCodes(targets)).toEqual(['Baeolo']);
  });

  it('a bird on the life list can still be a county or year target', () => {
    const queens = { ...seen, county_name: 'Queens' };
    expect(
      Object.keys(targetsFrom([queens], data, 'life', 'county', TODAY))
    ).toEqual(['L9']);
    expect(
      Object.keys(targetsFrom([seen], data, 'year', 'state', TODAY))
    ).toEqual(['L9']);
  });

  it('knows a bird whose scientific name changed since the export', () => {
    const renamed = recent({
      scientific_name: 'Cyanocitta nova',
      common_name: 'Blue Jay',
    });
    expect(targetsFrom([renamed], data, 'life', 'world', TODAY)).toEqual({});
  });

  it('leaves out sightings it cannot place rather than guessing', () => {
    expect(targetsFrom([personal], data, 'life', 'state', TODAY)).toEqual({});
    expect(
      Object.keys(targetsFrom([personal], data, 'life', 'world', TODAY))
    ).toEqual(['L10']);
  });
});

describe('listDay', () => {
  const today = new Date(2026, 11, 29);
  it('is today for this month, or for no month', () => {
    expect(listDay(12, today)).toBe(today);
    expect(listDay(0, today)).toBe(today);
  });
  it('is in the month being planned for otherwise', () => {
    expect(listDay(5, today).getMonth()).toBe(4);
    expect(listLabel('month', listDay(5, today))).toBe(
      'Month list (May, all years)'
    );
  });
});
