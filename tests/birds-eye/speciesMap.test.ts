import { describe, expect, it } from 'vitest';
import {
  buildSpeciesLink,
  cellCenter,
  cellId,
  cellLabel,
  cellsToGeoJson,
  darkestShare,
  Endemism,
  endemicSentence,
  endemicTag,
  formatPercent,
  hotspotsToGeoJson,
  keyPercent,
  foundBounds,
  parseSpeciesLink,
  placeName,
  placeReachKm,
  placeTrail,
  scaleForZoom,
  SpeciesCell,
  SpeciesCellsResponse,
  SpeciesHotspot,
  supportNote,
  supportReason,
} from '../../src/birds-eye/speciesMap';
import {
  cellPopupHtml,
  hotspotPopupHtml,
} from '../../src/birds-eye/speciesLayer';

const cell = (over: Partial<SpeciesCell> = {}): SpeciesCell => ({
  lat: 17.96,
  lon: -66.88,
  checklists: 310,
  found: 262,
  frequency: 0.8452,
  low: 0.8007,
  high: 0.8812,
  observers: 266,
  observers_effective: 208.9,
  observers_found: 230,
  support: 'strong',
  name: 'Bosque Estatal de Guánica',
  hotspot_id: 'L123',
  hotspots: 3,
  area: 'Guánica',
  rank: 1,
  ...over,
});

const response = (cells: SpeciesCell[]): SpeciesCellsResponse => ({
  region: 'PR',
  species: {
    code: 'purtod1',
    name: 'Puerto Rican Tody',
    scientific_name: 'Todus mexicanus',
    family: 'Todies',
    period: 'day',
  },
  period: 'day',
  month: 0,
  months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
  cell_deg: 0.02,
  totals: {
    checklists: 1000,
    found: 300,
    frequency: 0.3,
    cells_found: 2,
    cells_ranked: 1,
  },
  season: [],
  cells,
});

describe('formatPercent', () => {
  it('never rounds a real detection down to 0% or up to 100%', () => {
    expect(formatPercent(0)).toBe('0%');
    expect(formatPercent(0.004)).toBe('<1%');
    expect(formatPercent(0.0149)).toBe('1%');
    expect(formatPercent(0.8452)).toBe('85%');
    expect(formatPercent(0.996)).toBe('>99%');
    expect(formatPercent(1)).toBe('100%');
  });
});

describe('cell helpers', () => {
  it('labels a square by its hotspot, else its municipality', () => {
    expect(cellLabel(cell())).toBe('Bosque Estatal de Guánica');
    expect(cellLabel(cell({ name: null }))).toBe('Near Guánica');
    expect(cellLabel(cell({ name: null, area: null }))).toBe('Unnamed area');
  });

  it('gives a stable id and the center of the square', () => {
    expect(cellId(cell())).toBe('17.9600,-66.8800');
    const [lon, lat] = cellCenter(cell(), 0.02);
    expect(lon).toBeCloseTo(-66.87);
    expect(lat).toBeCloseTo(17.97);
  });

  it('explains thin support that comes from one person, not from few lists', () => {
    const patch = cell({
      checklists: 642,
      observers: 9,
      observers_effective: 1.3,
      support: 'thin',
    });
    expect(supportReason(patch)).toContain('almost all by the same person');
    expect(supportReason(cell())).toBe('310 outings by 266 observers.');
    expect(
      supportReason(cell({ checklists: 1, observers: 1, support: 'thin' }))
    ).toBe('Only 1 outing by 1 observer - too few to say how reliable it is.');
  });

  it('says why a ranked square is not fully trusted', () => {
    // 42 outings, but the observer spread rounds to 3.0 while falling just short of it
    const samePeople = cell({
      checklists: 42,
      observers: 6,
      observers_effective: 3.0,
      support: 'some',
    });
    expect(supportNote(samePeople)).toBe('mostly the same few people');
    expect(supportReason(samePeople)).toContain(
      '42 outings, but almost all by the same few people'
    );
    const fewOutings = cell({
      checklists: 8,
      observers: 5,
      observers_effective: 4.2,
      support: 'some',
    });
    expect(supportNote(fewOutings)).toBe('few outings');
    expect(supportReason(fewOutings)).toBe('Only 8 outings by 5 observers.');
    expect(supportNote(cell())).toBe('');
  });
});

describe('the far-out view', () => {
  const response = {
    cell_deg: 0.02,
    cells: [
      cell({ lat: 18.0, lon: -67.0 }),
      cell({ lat: 18.2, lon: -66.5, support: 'some' }),
      cell({ lat: 40.0, lon: -60.0, support: 'thin' }),
      cell({ lat: 18.4, lon: -66.0, found: 0 }),
    ],
  } as SpeciesCellsResponse;

  it('frames the ranked squares, not a stray thin one or the misses', () => {
    const [west, south, east, north] = foundBounds(response)!;
    expect([west, south]).toEqual([-67.0, 18.0]);
    expect(east).toBeCloseTo(-66.48);
    expect(north).toBeCloseTo(18.22);
    expect(
      foundBounds({ ...response, cells: [cell({ found: 0 })] })
    ).toBeNull();
  });
});

describe('bigger squares from further out', () => {
  it('picks the size of square from the zoom', () => {
    expect(scaleForZoom(12)).toBe(1);
    expect(scaleForZoom(9.5)).toBe(1);
    expect(scaleForZoom(8)).toBe(5);
    expect(scaleForZoom(5)).toBe(25);
  });

  it('shades summed squares relative to the best one, plain squares by their share', () => {
    const cells = [
      cell({ frequency: 0.04 }),
      cell({ lat: 18.5, frequency: 0.001 }),
    ];
    const shades = (scale?: number) =>
      cellsToGeoJson({
        cell_deg: 0.1,
        scale,
        cells,
      } as SpeciesCellsResponse).map((f) => f.properties?.shade);
    expect(shades(5)).toEqual([1, 0.12]);
    expect(shades()).toEqual([0.04, 0.001]);
  });

  it('draws a summed square with too little data faint, and does not let it set the scale', () => {
    // Oaxaca Sparrow, December 2026: 1 outing of 3 was the darkest square in Mexico
    const lucky = cell({ frequency: 0.3333, support: 'thin' });
    const good = cell({ lat: 18.5, frequency: 0.2969, support: 'strong' });
    const half = cell({ lat: 18.6, frequency: 0.14845, support: 'some' });
    const response = {
      cell_deg: 0.1,
      scale: 5,
      cells: [lucky, good, half],
    } as SpeciesCellsResponse;
    expect(darkestShare(response)).toBe(0.2969);
    expect(
      cellsToGeoJson(response).map((f) => [
        f.properties?.shade,
        f.properties?.support,
      ])
    ).toEqual([
      [1, 'thin'],
      [1, 'strong'],
      [0.5, 'some'],
    ]);
    // nothing better to go by: still shaded against each other
    expect(darkestShare({ scale: 5, cells: [lucky] })).toBe(0.3333);
    // plain squares, and a map with nothing on it, keep the plain key
    expect(darkestShare({ scale: 1, cells: [lucky, good] })).toBe(1);
    expect(darkestShare({ scale: 5, cells: [] })).toBe(1);
  });

  it('writes small shares on the color key so they can be told apart', () => {
    expect([1, 0.5, 0.2969, 0.14845, 0.008, 0.004].map(keyPercent)).toEqual([
      '100%',
      '50%',
      '30%',
      '15%',
      '0.8%',
      '0.4%',
    ]);
  });

  it('says so on the card when a summed square has too little data', () => {
    const card = (support: SpeciesCell['support']) =>
      cellPopupHtml(cell({ checklists: 3, found: 1, support }), {
        species: { name: 'Oaxaca Sparrow' },
        period: 'day',
        scale: 5,
        cell_deg: 0.1,
      } as SpeciesCellsResponse);
    expect(card('thin')).toContain('Too little data to rank.');
    expect(card('strong')).not.toContain('Too little data');
  });

  it('describes a summed square as an area, not a place', () => {
    const html = cellPopupHtml(
      cell({ checklists: 700, found: 193, squares: 9, squares_found: 2 }),
      {
        species: { name: 'Puerto Rican Tody' },
        period: 'day',
        scale: 5,
        cell_deg: 0.1,
      } as SpeciesCellsResponse
    );
    expect(html).toContain('An area about 10 km across');
    expect(html).toContain('Found in 2 of the 9 places birded here.');
    expect(html).toContain('Zoom in for the places.');
    expect(html).not.toContain('eBird hotspot');
  });
});

describe('endemic markers', () => {
  const e = (over: Partial<Endemism>): Endemism => ({
    level: null,
    place: null,
    range: null,
    range_cells: 300,
    country_share: 0.5,
    ...over,
  });

  it('tags a species in the list', () => {
    expect(
      endemicTag(e({ level: 'endemic', place: 'MX', range: 'tiny' }))
    ).toBe('★ endemic · tiny range');
    expect(endemicTag(e({ level: 'near', place: 'MX' }))).toBe(
      '☆ near-endemic'
    );
    expect(endemicTag(e({ range: 'small' }))).toBe('small range');
    expect(endemicTag(null)).toBe('');
  });

  it('names the place and says what the range means', () => {
    expect(placeName('MX')).toBe('Mexico');
    expect(placeName('US')).toBe('the US');
    expect(placeName('US-NY', [{ code: 'US-NY', name: 'New York' }])).toBe(
      'New York'
    );
    expect(
      endemicSentence(
        e({ level: 'endemic', place: 'MX', range: 'tiny', range_cells: 2 })
      )
    ).toBe(
      '★ Found only in Mexico. Tiny range: nearly all its records anywhere are in 2 areas about 27 km across.'
    );
    expect(
      endemicSentence(e({ level: 'near', place: 'MX', country_share: 0.942 }))
    ).toBe('☆ Almost only in Mexico: 94% of its records worldwide.');
    // astride a border: a tiny range, endemic to neither side
    expect(endemicSentence(e({ range: 'tiny', range_cells: 5 }))).toBe(
      'Tiny range: nearly all its records anywhere are in 5 areas about 27 km across.'
    );
  });
});

describe('hotspot pins', () => {
  const hotspot: SpeciesHotspot = {
    id: 'L123',
    name: 'Bosque <Estatal>',
    lat: 18.15,
    lon: -66.77,
    checklists: 38,
    found: 33,
    frequency: 0.8684,
    low: 0.7267,
    high: 0.9425,
    observers: 21,
    observers_effective: 11.1,
    observers_found: 16,
    support: 'strong',
    rank: 1,
  };

  it('labels a pin with the name and its share of outings', () => {
    const [feature] = hotspotsToGeoJson([hotspot]);
    expect(feature.geometry).toEqual({
      type: 'Point',
      coordinates: [-66.77, 18.15],
    });
    expect(feature.properties?.label).toBe('Bosque <Estatal>\n87%');
  });

  it('describes a hotspot with its own numbers and a link to eBird', () => {
    const html = hotspotPopupHtml(hotspot, 'Puerto Rican Woodpecker', 'day');
    expect(html).toContain('Bosque &lt;Estatal&gt;');
    expect(html).toContain(
      '<strong>87%</strong> of outings here found Puerto Rican Woodpecker (33 of 38 outings).'
    );
    expect(html).toContain('38 outings by 21 observers.');
    expect(html).toContain('L123');
  });
});

describe('cellsToGeoJson', () => {
  it('draws each square from its south-west corner and keeps not-found ones apart', () => {
    const features = cellsToGeoJson(
      response([cell(), cell({ lat: 18, found: 0, frequency: 0, low: 0 })])
    );
    expect(features).toHaveLength(2);
    const ring = (features[0].geometry as { coordinates: number[][][] })
      .coordinates[0];
    expect(ring[0]).toEqual([-66.88, 17.96]);
    expect(ring[2][0]).toBeCloseTo(-66.86);
    expect(ring[2][1]).toBeCloseTo(17.98);
    expect(ring[4]).toEqual(ring[0]); // closed
    expect(features[0].properties).toMatchObject({
      id: '17.9600,-66.8800',
      found: 262,
      support: 'strong',
      sort: 0.8007,
    });
    expect(features[1].properties?.sort).toBe(-1);
  });
});

describe('shareable links', () => {
  it('round-trips a selection and leaves defaults out', () => {
    const link = {
      region: 'PR',
      species: 'purtod1',
      month: 3,
      period: 'night' as const,
    };
    expect(buildSpeciesLink(link)).toBe(
      '?region=PR&species=purtod1&month=3&period=night'
    );
    expect(parseSpeciesLink(buildSpeciesLink(link))).toEqual(link);
    expect(buildSpeciesLink({ ...link, month: 0, period: 'auto' })).toBe(
      '?region=PR&species=purtod1'
    );
    expect(buildSpeciesLink({ ...link, species: null })).toBe('');
  });

  it('accepts a state or province as the region', () => {
    expect(parseSpeciesLink('?region=US-NY&species=purtod1').region).toBe(
      'US-NY'
    );
    expect(parseSpeciesLink('?region=US-new-york').region).toBeNull();
  });

  it('ignores anything malformed', () => {
    expect(
      parseSpeciesLink('?region=pr&species=<script>&month=13&period=dusk')
    ).toEqual({ region: null, species: null, month: 0, period: 'auto' });
    expect(parseSpeciesLink('')).toEqual({
      region: null,
      species: null,
      month: 0,
      period: 'auto',
    });
  });
});

describe('cellPopupHtml', () => {
  it('states the share, the range and the evidence', () => {
    const html = cellPopupHtml(cell(), response([]));
    expect(html).toContain(
      '<strong>85%</strong> of outings found Puerto Rican Tody'
    );
    expect(html).toContain('262 of 310 outings');
    expect(html).toContain('Likely range 80%–88%');
    expect(html).toContain('Well surveyed.');
    expect(html).toContain('https://ebird.org/hotspot/L123/');
    expect(html).toContain('Busiest of 3 eBird hotspots here');
  });

  it('says "not found" rather than 0% for a surveyed square', () => {
    const html = cellPopupHtml(
      cell({ found: 0, frequency: 0, low: 0, high: 0.02, hotspot_id: null }),
      response([])
    );
    expect(html).toContain('<strong>Not found</strong> on any of 310 outings');
    expect(html).not.toContain('Likely range');
    expect(html).not.toContain('ebird.org');
  });

  it('escapes names from the data', () => {
    const html = cellPopupHtml(
      cell({ name: '<img src=x onerror=alert(1)>', area: 'A & B' }),
      response([])
    );
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img');
    expect(html).toContain('A &amp; B');
  });
});

describe('placeTrail', () => {
  it('names the smallest place first and adds the country of a state', () => {
    expect(
      placeTrail({ region: 'US-NY', name: 'New York', area: 'Kings' })
    ).toBe('Kings · New York · United States');
    expect(
      placeTrail({ region: 'PR', name: 'Puerto Rico', area: 'San Juan' })
    ).toBe('San Juan · Puerto Rico');
    expect(placeTrail({ region: 'MX', name: 'Mexico', area: null })).toBe(
      'Mexico'
    );
  });
});

describe('placeReachKm', () => {
  it('looks further for data the further out the map is', () => {
    expect(placeReachKm(12, 40)).toBe(0); // streets: the backend's own short reach
    expect(placeReachKm(8, 40)).toBe(33);
    expect(placeReachKm(6, 25)).toBe(160);
    expect(placeReachKm(3, 25)).toBe(160); // never further than that
  });
});
