import { describe, expect, it } from 'vitest';
import {
  areaAsRegion,
  codeAtLevel,
  countryOptions,
  countrySelection,
  findRegion,
  levelOf,
  parentCode,
  RegionIndex,
  stateOptions,
} from '../../src/birds-eye/regionIndex';
import { SpeciesMapRegion, SpeciesPlace } from '../../src/birds-eye/speciesMap';

const region = (
  code: string,
  name: string,
  country?: string,
  country_name?: string
): SpeciesMapRegion => ({
  code,
  name,
  release: 'relJul-2026',
  first_year: 2019,
  last_year: 2026,
  cell_deg: 0.02,
  min_minutes: 20,
  max_minutes: 180,
  max_km: 5,
  checklists: 10,
  observers: 3,
  cells: 2,
  species: 5,
  bbox: [0, 0, 1, 1],
  country,
  country_name,
});

const world: RegionIndex = {
  regions: [
    region('CO-AMA', 'Amazonas', 'CO', 'Colombia'),
    region('PE-AMA', 'Amazonas', 'PE', 'Peru'),
    region('PE-LIM', 'Lima', 'PE', 'Peru'),
    region('PR', 'Puerto Rico', 'PR', 'Puerto Rico'),
  ],
  countries: [region('PE', 'Peru', 'PE', 'Peru')],
};

const peru: SpeciesPlace = {
  region: 'PE-LIM',
  name: 'Lima',
  area: 'Barranca',
  country: 'PE',
  country_name: 'Peru',
  state: 'PE-LIM',
  state_name: 'Lima',
  county: 'PE-LIM-BA',
};
const lares: SpeciesPlace = {
  region: 'PR',
  name: 'Puerto Rico',
  area: 'Lares',
  country: 'PR',
  state: 'PR-LR',
  state_name: 'Lares',
  county: null,
};

describe('the country and state menus', () => {
  it('lists each country once, by name', () => {
    expect(countryOptions(world).map((c) => c.name)).toEqual([
      'Colombia',
      'Peru',
      'Puerto Rico',
    ]);
  });

  it('lists the states of a country mapped by state, and none for one mapped whole', () => {
    expect(stateOptions(world, 'PE').map((s) => s.code)).toEqual([
      'PE-AMA',
      'PE-LIM',
    ]);
    expect(stateOptions(world, 'PR')).toEqual([]);
  });

  it('picks the whole country, or its only state when that is all there is', () => {
    expect(countrySelection(world, 'PE')).toBe('PE');
    expect(countrySelection(world, 'PR')).toBe('PR');
    expect(countrySelection(world, 'CO')).toBe('CO-AMA');
  });

  it('works with a backend that does not name countries', () => {
    const old = {
      regions: [region('US-NY', 'New York'), region('MX', 'Mexico')],
      countries: [],
    };
    expect(countryOptions(old).map((c) => c.code)).toEqual(['MX', 'US']);
    expect(stateOptions(old, 'MX')).toEqual([]);
    expect(countrySelection(old, 'US')).toBe('US-NY');
  });
});

describe('levels', () => {
  it('knows the level of a code', () => {
    expect(levelOf(world, 'PE')).toBe('country');
    expect(levelOf(world, 'PE-LIM')).toBe('region');
    expect(levelOf(world, 'PR')).toBe('region');
    expect(levelOf(world, 'PR-LR')).toBe('area');
    expect(parentCode('PE-LIM-BA')).toBe('PE-LIM');
    expect(parentCode('PE')).toBeNull();
  });

  it('keeps to the level the user is looking at as the map moves', () => {
    expect(codeAtLevel(world, peru, 'country')).toBe('PE');
    expect(codeAtLevel(world, peru, 'region')).toBe('PE-LIM');
    expect(codeAtLevel(world, peru, 'area')).toBe('PE-LIM-BA');
    // a country mapped whole is one region; its parts are its states
    expect(codeAtLevel(world, lares, 'country')).toBe('PR');
    expect(codeAtLevel(world, lares, 'area')).toBe('PR-LR');
    // no county there: the region it is in
    expect(codeAtLevel(world, { ...peru, county: null }, 'area')).toBe(
      'PE-LIM'
    );
    expect(
      codeAtLevel(world, { region: null, name: null, area: null }, 'country')
    ).toBeNull();
  });

  it('gives a county its own numbers and the rest of its region', () => {
    const county = areaAsRegion(findRegion(world, 'PE-LIM')!, {
      code: 'PE-LIM-BA',
      name: 'Barranca',
      checklists: 4,
      observers: 2,
      bbox: [0, 0, 0.5, 0.5],
    });
    expect(county).toMatchObject({
      code: 'PE-LIM-BA',
      name: 'Barranca',
      checklists: 4,
      cell_deg: 0.02,
      country: 'PE',
    });
  });
});
