import { describe, expect, it, vi } from 'vitest';
import {
  ALL_PINS_ZOOM,
  Bounds,
  boundsContain,
  buildSpeciesLink,
  cellCenter,
  cellId,
  cellLabel,
  cellsToGeoJson,
  darkestShare,
  Endemism,
  endemicSentence,
  dataEnd,
  experienceSentence,
  formatPercent,
  hotspotsInView,
  hotspotsToGeoJson,
  hotspotWarnings,
  keyPercent,
  fetchSpeciesPlace,
  foundBounds,
  countryFlag,
  countryOf,
  growBounds,
  parseSpeciesLink,
  pinDrawn,
  pinZooms,
  placeName,
  placeReachKm,
  placesInView,
  placeTrail,
  raritySentence,
  regionFrame,
  regionPlaces,
  scaleForZoom,
  squaresShown,
  SpeciesCell,
  SpeciesCellsResponse,
  SpeciesHotspot,
  speciesTag,
  supportNote,
  supportReason,
  wrapBounds,
} from '../../src/birds-eye/speciesMap';
import {
  cellPopupHtml,
  hotspotPopupHtml,
} from '../../src/birds-eye/speciesLayer';
import { partFor } from '../../src/birds-eye/useSpeciesView';
import { parseViewLink } from '../../src/birds-eye/viewLink';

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

  it('shows squares from far out, and at every zoom with likely areas', () => {
    expect(squaresShown(false, scaleForZoom(5))).toBe(true);
    expect(squaresShown(false, scaleForZoom(7))).toBe(false);
    expect(squaresShown(false, scaleForZoom(12))).toBe(false);
    expect(squaresShown(true, scaleForZoom(12))).toBe(true);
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
      speciesTag({
        period: 'day',
        endemic: e({ level: 'endemic', place: 'MX', range: 'tiny' }),
      })
    ).toBe('★ Mexico endemic · 💎 tiny range');
    expect(
      speciesTag({
        period: 'night',
        endemic: e({ level: 'near', place: 'MX' }),
      })
    ).toBe('☆ Mexico near-endemic · 🌙 after dark');
    expect(
      speciesTag({
        period: 'day',
        experience: { ratio: 2.9, place: 'US-NY' },
        rarity: { years: [2020], of: 8, first_year: 2019, place: 'US' },
      })
    ).toBe(
      '🔭 takes experience or a guide · 🦄 hardly ever reported in the US'
    );
    // tables from before these existed
    expect(speciesTag({ period: 'day', endemic: null })).toBe('');
  });

  it('says what the icons mean, and where the data ends', () => {
    expect(dataEnd('relJul-2026')).toBe('July 2026');
    expect(dataEnd('something else')).toBe('something else');
    const place = { place: 'US-NY', place_name: 'New York' };
    expect(experienceSentence({ ratio: 2.9, ...place })).toContain(
      'in New York, birders who have either find it about 2.9 times as often'
    );
    expect(
      raritySentence(
        { years: [2020, 2024], of: 8, first_year: 2019, ...place },
        'relJul-2026'
      )
    ).toBe(
      '🦄 Hardly ever reported in New York: only in 2020 and 2024 (eBird data from 2019 to July 2026).'
    );
    expect(experienceSentence(null)).toBe('');
    expect(raritySentence(undefined, 'relJul-2026')).toBe('');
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
      '★ Found only in Mexico. 💎 Tiny range: nearly all its records anywhere are in 2 areas about 27 km across.'
    );
    expect(
      endemicSentence(e({ level: 'near', place: 'MX', country_share: 0.942 }))
    ).toBe('☆ Almost only in Mexico: 94% of its records worldwide.');
    // astride a border: a tiny range, endemic to neither side
    expect(endemicSentence(e({ range: 'tiny', range_cells: 5 }))).toBe(
      '💎 Tiny range: nearly all its records anywhere are in 5 areas about 27 km across.'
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
    const about = {
      speciesName: 'Puerto Rican Woodpecker',
      period: 'day',
      month: 1,
      release: 'relJul-2026',
    };
    const html = hotspotPopupHtml(hotspot, about);
    expect(html).toContain('Bosque &lt;Estatal&gt;');
    expect(html).toContain(
      '<strong>87%</strong> of outings here found Puerto Rican Woodpecker (33 of 38 outings).'
    );
    expect(html).toContain('38 outings by 21 observers.');
    expect(html).toContain('L123');
    expect(html).toContain('Likely range');
    expect(html).not.toContain('⚠');

    const split = hotspotPopupHtml(
      {
        ...hotspot,
        one_birder: 20,
        by_experience: { new: 0.031, experienced: 0.17 },
      },
      about
    );
    expect(split).toContain('⚠ One birder made 20 of the 33 reports.');
    // the country only where the map shows more than one
    const inCanada = { ...hotspot, region: 'CA-ON' };
    expect(hotspotPopupHtml(inCanada, about)).not.toContain('Canada');
    expect(hotspotPopupHtml(inCanada, { ...about, flags: true })).toContain(
      'eBird hotspot · 🇨🇦 Canada'
    );
    expect(split).toContain('<dd>about 3%</dd>');
    expect(split).toContain('<dd>about 17%</dd>');
    expect(split).not.toContain('Likely range');
  });

  it('gives an old report with the date the data ends', () => {
    const old = {
      found: 105,
      old: { last: '2022–23', checklists_since: 146, seasons_since: 3 },
    };
    expect(hotspotWarnings(old, 12, 'relJul-2026')).toEqual([
      'Last reported here in Nov–Jan 2022–23. None on the next 146 Nov–Jan outings, in data up to July 2026.',
    ]);
    expect(
      hotspotWarnings(
        { ...old, old: { ...old.old, last: '2023' } },
        0,
        'relJul-2026'
      )[0]
    ).toContain('Last reported here in 2023. None on the next 146 outings,');
    const since = (checklists_since: number, month: number) =>
      hotspotWarnings(
        { ...old, old: { ...old.old, checklists_since } },
        month,
        'relNov-2026'
      )[0];
    expect(since(0, 12)).toBe(
      'Last reported here in Nov–Jan 2022–23. No Nov–Jan outings here in later years, in data up to November 2026.'
    );
    expect(since(0, 0)).toContain('No outings here in later years, in data');
    expect(since(1, 12)).toContain('None on the next 1 Nov–Jan outing, in');
    expect(hotspotWarnings({ found: 7, one_birder: 7 }, 1, '')).toEqual([
      'One birder made all 7 reports.',
    ]);
    expect(hotspotWarnings({ found: 7 }, 1, '')).toEqual([]);
  });

  it('draws a hotspot with only old reports below the others', () => {
    const [best, old] = hotspotsToGeoJson([
      { ...hotspot, low: 0.1 },
      {
        ...hotspot,
        old: { last: '2021', checklists_since: 90, seasons_since: 4 },
      },
    ]).map((f) => f.properties!);
    expect(best.old).toBe(false);
    expect(old.old).toBe(true);
    expect(old.label).toMatch(/\nolder reports$/);
    expect(best.label).toMatch(/%$/);
    expect(best.sort).toBeLessThan(old.sort);
  });

  it('gives way to a better pin close by until zoomed in', () => {
    const near = { ...hotspot, id: 'L2', lon: hotspot.lon + 0.01 };
    const far = { ...hotspot, id: 'L3', lon: hotspot.lon + 40 };
    const [best, crowded, alone] = pinZooms([hotspot, near, far]);
    expect(best).toBe('0123456789');
    expect(pinDrawn(alone, 3)).toBe(true);
    // 0.01 degrees is 14 px a little past zoom 9.9
    expect(crowded).toBe('');
    expect(pinDrawn(crowded, 9.9)).toBe(false);
    expect(pinDrawn(crowded, ALL_PINS_ZOOM)).toBe(true);
    const nearer = { ...hotspot, id: 'L4', lon: hotspot.lon + 0.1 };
    expect(pinZooms([hotspot, nearer])[1]).toBe('789');
  });

  it('never lets a hotspot hide a better one, at any zoom', () => {
    // in a row, 0.06 degrees apart: from far out the best hides the second, not the third
    const second = { ...hotspot, id: 'L6', lon: hotspot.lon + 0.06 };
    const third = { ...hotspot, id: 'L7', lon: hotspot.lon + 0.12 };
    const [, better, worse] = pinZooms([hotspot, second, third]);
    expect(pinDrawn(better, 7)).toBe(false);
    expect(pinDrawn(worse, 7)).toBe(true);
    // 0.06 degrees is 14 px from about zoom 7.4: the second is on the map from 8, whatever
    // was drawn beside it further out
    expect(better).toBe('89');
  });

  it('gives a spot to the better one even if a worse one had it further out', () => {
    // the third is 0.03 from the second: at zoom 8 there is room for one of them
    const second = { ...hotspot, id: 'L8', lon: hotspot.lon + 0.06 };
    const third = { ...hotspot, id: 'L9', lon: hotspot.lon + 0.09 };
    const [, better, worse] = pinZooms([hotspot, second, third]);
    expect([better, worse]).toEqual(['89', '79']);
  });

  it('lists the ones in view, also past the date line', () => {
    const pacific = { ...hotspot, id: 'L5', lat: -17, lon: -179 };
    expect(hotspotsInView([hotspot, pacific], [-67, 18, -66, 19])).toEqual([
      hotspot,
    ]);
    expect(hotspotsInView([hotspot, pacific], [178, -18, 182, -16])).toEqual([
      pacific,
    ]);
    expect(hotspotsInView([hotspot, pacific], null)).toHaveLength(2);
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

describe('a piece of the map', () => {
  it('grows on every side, also across the date line', () => {
    expect(growBounds([10, 40, 12, 41], 0.5)).toEqual([9, 39.5, 13, 41.5]);
    expect(growBounds([178, -20, -178, -16], 0.5)).toEqual([
      176, -22, -176, -14,
    ]);
    expect(growBounds([-150, -60, 150, 80], 1)).toEqual([-180, -90, 180, 90]);
  });

  it('keeps using a part while the screen is inside it', () => {
    const part = (of: string, zoom: number, capped: boolean) => ({
      of,
      bounds: [0, 0, 10, 10] as [number, number, number, number],
      zoom,
      capped,
      value: 1,
    });
    const all = [part('robin', 8, false)];
    expect(partFor(all, 'robin', [2, 2, 5, 5], 11)).toBe(all[0]);
    expect(partFor(all, 'robin', [8, 2, 11, 5], 8)).toBeUndefined();
    expect(partFor(all, 'wren', [2, 2, 5, 5], 8)).toBeUndefined();
    // only the best were sent: closer in there are more to ask for
    const best = [part('robin', 8, true)];
    expect(partFor(best, 'robin', [2, 2, 5, 5], 8)).toBe(best[0]);
    expect(partFor(best, 'robin', [2, 2, 5, 5], 9)).toBeUndefined();
  });

  it('has a flag for a country and none for anything else', () => {
    expect(countryFlag(countryOf('CA-ON'))).toBe('🇨🇦');
    expect(countryFlag('XX')).toBe('');
    expect(countryFlag('')).toBe('');
  });
});

describe('shareable links', () => {
  it('round-trips a selection and leaves defaults out', () => {
    const link = {
      region: 'PR',
      species: 'purtod1',
      month: 3,
      period: 'night' as const,
      areas: false,
    };
    expect(buildSpeciesLink(link)).toBe(
      '?region=PR&species=purtod1&month=3&period=night'
    );
    expect(parseSpeciesLink(buildSpeciesLink(link))).toEqual(link);
    // all year is said, since a link without a month opens on the current one
    const allYear = { ...link, month: 0, period: 'auto' as const };
    expect(buildSpeciesLink(allYear)).toBe(
      '?region=PR&species=purtod1&month=all'
    );
    expect(parseSpeciesLink(buildSpeciesLink(allYear))).toEqual(allYear);
    expect(buildSpeciesLink({ ...link, species: null })).toBe('');
    const areas = buildSpeciesLink({ ...link, areas: true });
    expect(areas).toContain('&areas=1');
    expect(parseSpeciesLink(areas).areas).toBe(true);
  });

  it('links to the piece of the map when no region is locked', () => {
    const link = {
      region: null,
      species: 'purtod1',
      month: 12,
      period: 'auto' as const,
      areas: false,
      at: { lat: 43.105, lng: -79.065, zoom: 12.6 },
    };
    const search = buildSpeciesLink(link);
    expect(search).toBe('?species=purtod1&month=12&at=43.1050,-79.0650,12.6');
    expect(parseViewLink(search)).toMatchObject({
      view: undefined,
      at: link.at,
    });
    // a region is framed whole: where the map was says nothing
    const locked = buildSpeciesLink({ ...link, region: 'US-NY' });
    expect(locked).not.toContain('at=');
    expect(parseViewLink(`${locked}&at=1,2,3`).at).toBeUndefined();
  });

  it('accepts a county as the region', () => {
    expect(parseSpeciesLink('?region=US-NY-061').region).toBe('US-NY-061');
    expect(parseSpeciesLink('?region=US-NY-061-1').region).toBeNull();
  });

  it('accepts a state or province as the region', () => {
    expect(parseSpeciesLink('?region=US-NY&species=purtod1').region).toBe(
      'US-NY'
    );
    expect(parseSpeciesLink('?region=US-new-york').region).toBeNull();
  });

  it('opens on the current month when there is none in the link', () => {
    const today = new Date(2026, 11, 28);
    expect(parseSpeciesLink('?region=PR', today).month).toBe(12);
    expect(parseSpeciesLink('?region=PR&month=4', today).month).toBe(4);
    expect(parseSpeciesLink('?region=PR&month=all', today).month).toBe(0);
  });

  it('ignores anything malformed', () => {
    const today = new Date(2026, 4, 1);
    expect(
      parseSpeciesLink(
        '?region=pr&species=<script>&month=13&period=dusk',
        today
      )
    ).toEqual({
      region: null,
      species: null,
      month: 5,
      period: 'auto',
      areas: false,
    });
    expect(parseSpeciesLink('', today)).toEqual({
      region: null,
      species: null,
      month: 5,
      period: 'auto',
      areas: false,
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

  it('names the state of a country mapped whole, once', () => {
    const lares = {
      region: 'PR',
      name: 'Puerto Rico',
      area: 'Lares',
      state_name: 'Lares',
    };
    expect(placeTrail(lares)).toBe('Lares · Puerto Rico');
    expect(placeTrail({ ...lares, area: 'Downtown' })).toBe(
      'Downtown · Lares · Puerto Rico'
    );
    expect(
      placeTrail({
        region: 'MX-OAX',
        name: 'Oaxaca',
        area: 'Tehuantepec',
        state_name: 'Oaxaca',
        country_name: 'Mexico',
      })
    ).toBe('Tehuantepec · Oaxaca · Mexico');
  });
});

describe('fetchSpeciesPlace', () => {
  it('asks on the grid that the backend knows borders by', async () => {
    const fetched = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue({ ok: true, json: async () => ({}) } as never);
    // Yuma, across the river from California
    await fetchSpeciesPlace(32.7253, -114.6244);
    const url = String(fetched.mock.calls[0][0]);
    fetched.mockRestore();
    expect(url).toMatch(/latitude=32\.725&longitude=-114\.62[05]/);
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

describe('a country too big to send whole', () => {
  const best = cell({ lat: 18.0, lon: -67.0, rank: 1 });
  const big: SpeciesCellsResponse = {
    ...response([
      cell({ lat: 18.0, lon: -67.0, rank: 1 }),
      cell({ lat: 30.0, lon: -90.0, rank: 2 }),
    ]),
    scale: 25,
    cell_deg: 0.5,
    top: { cell_deg: 0.02, ranked: 812, cells: [best] },
  };

  it('lists its best small squares, and says how many there are', () => {
    const places = regionPlaces(big);
    expect(places.cells).toEqual([best]);
    expect(places.total).toBe(812);
    // opened as places of 2 km, not as the bigger squares
    expect(places.response).toMatchObject({ scale: 1, cell_deg: 0.02 });
    expect(
      regionPlaces(response([best, cell({ rank: undefined })])).total
    ).toBe(1);
  });

  it('lists the small squares in view once the map draws them', () => {
    const view: [number, number, number, number] = [-67.1, 17.9, -66.9, 18.1];
    const drawn = {
      ...big,
      scale: 1,
      cell_deg: 0.02,
      top: null,
      cells: [best, cell({ lat: 18.04, lon: -67.0, rank: 2 })],
    };
    expect(placesInView(big, drawn, view).cells).toHaveLength(2);
    // zoomed out it draws the big ones: those partly in view count
    const coarse = placesInView(big, big, view);
    expect(coarse.cells).toHaveLength(1);
    expect(coarse.response.scale).toBe(25);
  });
});

describe('framing a species in a region with far corners', () => {
  const mainland = [
    cell({ lat: 40, lon: -100, rank: 1 }),
    cell({ lat: 41, lon: -90, rank: 2 }),
  ];
  const northern = cell({ lat: 61, lon: -150, rank: 3 });

  it('keeps to the frame of the region when most of its squares are there', () => {
    const [west, , , north] = foundBounds(
      response([...mainland, northern]),
      [-125, 24, -66, 49]
    )!;
    expect(west).toBe(-100);
    expect(north).toBeCloseTo(41.02);
  });

  it('goes to the corner for a bird that lives there', () => {
    const bounds = foundBounds(response([northern]), [-125, 24, -66, 49])!;
    expect(bounds[0]).toBe(-150);
  });
});

describe('the date line', () => {
  it('frames squares on both sides of it a few degrees wide', () => {
    const [west, , east] = foundBounds(
      response([
        cell({ lon: 177.4, rank: 1 }),
        cell({ lon: 179.9, rank: 2 }),
        cell({ lon: -179.8, rank: 3 }),
      ])
    )!;
    expect(west).toBeCloseTo(177.4);
    expect(east).toBeCloseTo(180.22);
  });

  it('wraps what the map reports', () => {
    expect(wrapBounds([170, -20, 190, -10])).toEqual([170, -20, -170, -10]);
    expect(wrapBounds([-300, -95, 100, 95])).toEqual([-180, -90, 180, 90]);
  });

  it('knows when a part already covers the view', () => {
    expect(boundsContain([-10, 0, 10, 10], [-5, 1, 5, 9])).toBe(true);
    expect(boundsContain([-10, 0, 10, 10], [-5, 1, 12, 9])).toBe(false);
    expect(boundsContain([-10, 0, 10, 10], [-5, -1, 5, 9])).toBe(false);
    expect(boundsContain([170, 0, -170, 10], [175, 1, -175, 9])).toBe(true);
    expect(boundsContain([170, 0, -170, 10], [160, 1, -175, 9])).toBe(false);
    expect(boundsContain([-180, -90, 180, 90], [170, 0, -170, 10])).toBe(true);
  });
});

describe('regionFrame', () => {
  it('frames Fiji where it is, not round the whole globe', () => {
    const [west, , east] = regionFrame({
      code: 'FJ',
      bbox: [-180, -19.05, 179.99, -12.5],
    });
    expect(east - west).toBeLessThan(10);
    expect(west).toBeLessThan(177.3); // the main island
    expect(east).toBeGreaterThan(180); // the eastern islands
  });

  it('keeps the frame of every other region, and a repaired one', () => {
    const wide: Bounds = [-117, 14, -86, 32];
    expect(regionFrame({ code: 'MX', bbox: wide })).toBe(wide);
    const repaired: Bounds = [177, -19, 182, -16];
    expect(regionFrame({ code: 'FJ', bbox: repaired })).toBe(repaired);
  });
});
