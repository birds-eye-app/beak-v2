// cspell:ignore Juárez Coev oaxaca jose José Rica
import { describe, expect, it } from 'vitest';
import {
  FoundPlace,
  Landmark,
  parseCoordinates,
  rankPlaces,
} from '../../src/birds-eye/placeSearch';

const place = (
  text: string,
  where: string,
  center: [number, number],
  type = 'place'
): FoundPlace => ({
  type: 'Feature',
  id: `${type}.${text}${where}`,
  text,
  place_name: `${text}, ${where}`,
  place_type: [type],
  center,
  geometry: { type: 'Point', coordinates: center },
  properties: {},
});
const landmark = (
  name: string,
  where: string,
  coordinates: [number, number],
  ...poi_category_ids: string[]
): Landmark => ({
  geometry: { coordinates },
  properties: { name, place_formatted: where, poi_category_ids },
});
const names = (found: FoundPlace[]) => found.map((f) => f.place_name);

const NEW_YORK = { lng: -74.02, lat: 40.69 };

describe('rankPlaces', () => {
  it('drops guesses that do not match when something does', () => {
    expect(
      names(
        rankPlaces(
          'Oaxaca city',
          NEW_YORK,
          [place('City of London', 'United Kingdom', [-0.1, 51.5])],
          [landmark('Oaxaca de Juárez', 'Oaxaca, Mexico', [-96.73, 17.06])]
        )
      )
    ).toEqual(['Oaxaca de Juárez, Oaxaca, Mexico']);
  });

  it('keeps the guesses when there is nothing else', () => {
    const guess = place('Refuge Cove', 'Canada', [-126, 49]);
    expect(rankPlaces('Refuge Coev', NEW_YORK, [guess], [])).toEqual([guess]);
  });

  it('puts the city ahead of a restaurant named after it, near or not', () => {
    expect(
      names(
        rankPlaces(
          'oaxaca',
          NEW_YORK,
          [place('Oaxaca', 'Mexico', [-96.73, 17.06])],
          [landmark('Oaxaca Tacos', 'Brooklyn', [-73.98, 40.68], 'food')]
        )
      )
    ).toEqual(['Oaxaca, Mexico', 'Oaxaca Tacos, Brooklyn']);
  });

  it('puts a park near the map first, once, and leaves bus stops out', () => {
    expect(
      names(
        rankPlaces(
          'Central Park',
          NEW_YORK,
          [place('Central Park', 'Alabama', [-86.9, 33.5], 'locality')],
          [
            landmark('Central Park', 'New York', [-73.96, 40.78], 'park'),
            landmark('Central Park', 'New York', [-73.97, 40.77], 'park'),
            landmark(
              'Central Park W',
              'New York',
              [-73.97, 40.78],
              'transportation'
            ),
          ]
        )
      )
    ).toEqual(['Central Park, New York', 'Central Park, Alabama']);
  });

  it('ignores accents and keeps two cities of one name', () => {
    expect(
      rankPlaces(
        'san jose',
        NEW_YORK,
        [
          place('San José', 'Costa Rica', [-84.08, 9.93]),
          place('San Jose', 'California', [-121.9, 37.3]),
        ],
        []
      )
    ).toHaveLength(2);
  });
});

describe('parseCoordinates', () => {
  it('reads latitude first', () => {
    expect(parseCoordinates('17.06, -96.72')?.center).toEqual([-96.72, 17.06]);
    expect(parseCoordinates('17.06 -96.72')?.center).toEqual([-96.72, 17.06]);
  });
  it('leaves everything else to the search', () => {
    for (const q of ['Oaxaca', '12 40', '95.1, 20', '100 Main St', '17.06']) {
      expect(parseCoordinates(q)).toBeNull();
    }
  });
});
