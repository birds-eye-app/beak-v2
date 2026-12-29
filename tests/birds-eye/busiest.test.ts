import { describe, expect, it } from 'vitest';
import {
  busiestToGeoJson,
  BusyHotspot,
  hotspotSummary,
  rankHotspots,
} from '../../src/birds-eye/busiest';
import { RootLayerIDs } from '../../src/birds-eye/constants';

const spot = (id: string, outings: number, species: number): BusyHotspot => ({
  id,
  name: `Spot ${id}`,
  lat: 19.4,
  lon: -99.2,
  outings,
  species,
});
const spots = [
  spot('lucky', 10, 90),
  spot('rich', 52, 63),
  spot('busy', 342, 36),
];
const ids = (list: BusyHotspot[]) => list.map((h) => h.id);

describe('busiest hotspots', () => {
  it('ranks by outings, or by common species with thinly birded places last', () => {
    expect(ids(rankHotspots(spots, RootLayerIDs.PopularHotspots))).toEqual([
      'busy',
      'rich',
      'lucky',
    ]);
    expect(ids(rankHotspots(spots, RootLayerIDs.LikelyCommonSpecies))).toEqual([
      'rich',
      'busy',
      'lucky',
    ]);
    expect(ids(spots)).toEqual(['lucky', 'rich', 'busy']);
  });

  it('marks places with under 20 outings on the map', () => {
    const rough = busiestToGeoJson([spot('a', 19, 40), spot('b', 20, 40)]).map(
      (f) => f.properties?.rough
    );
    expect(rough).toEqual([true, false]);
  });

  it('says in words what the numbers are', () => {
    const { PopularHotspots, LikelyCommonSpecies } = RootLayerIDs;
    expect(hotspotSummary(spots[1], LikelyCommonSpecies)).toBe(
      '63 common species · 52 outings'
    );
    expect(hotspotSummary(spots[0], LikelyCommonSpecies)).toBe(
      '90 common species · 10 outings (few: a rough guide)'
    );
    expect(hotspotSummary(spots[1], PopularHotspots)).toBe(
      '52 outings · 63 common species'
    );
  });
});
