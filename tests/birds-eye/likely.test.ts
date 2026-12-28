// cspell:ignore Cyanolyca nanus Cardellina rubra Aegolius Ixtlán nswowl acadicus dwajay redwar
import { describe, expect, it } from 'vitest';
import {
  expectedLabel,
  likelyTargets,
  likelyToGeoJson,
  LikelyPlace,
  LikelyResponse,
  lowShare,
  needs,
} from '../../src/birds-eye/likely';
import type { LifeData } from '../../src/birds-eye/lifeList';
import { hotspotBirdsButton } from '../../src/birds-eye/map';

const place = (id: string, day: number, night: number | null = null) =>
  ({
    id,
    name: `Spot ${id}`,
    lat: 17,
    lon: -96,
    country: 'MX',
    state: 'MX-OAX',
    county_name: 'Ixtlán',
    day,
    night,
  }) as LikelyPlace;
const bird = (
  code: string,
  name: string,
  scientific_name: string,
  period: 'day' | 'night' = 'day'
) => ({ code, name, scientific_name, period });

const response: Pick<LikelyResponse, 'species' | 'hotspots'> = {
  species: [
    bird('dwajay1', 'Dwarf Jay', 'Cyanolyca nanus'),
    bird('redwar1', 'Red Warbler', 'Cardellina rubra'),
    bird('nswowl', 'Northern Saw-whet Owl', 'Aegolius acadicus', 'night'),
  ],
  hotspots: [
    {
      ...place('L1', 80, 10),
      birds: [
        [0, 60],
        [1, 72],
        [2, 5],
      ],
    },
    { ...place('L2', 3), birds: [[0, 3]] },
  ],
};

const life = (state: string): LifeData => ({
  version: 2,
  loadedAt: '',
  sightings: [
    {
      species: 'Cardellina rubra',
      name: 'Red Warbler',
      state,
      county: 'Ixtlán',
      date: '2025-02-01',
    },
  ],
  lifers: [],
  home: null,
});

describe('likely targets', () => {
  it('leaves out what is on the list, for the place the list is about', () => {
    const names = (data: LifeData, scope: 'world' | 'state') =>
      likelyTargets(response, needs(data, 'life', scope)).birds.map(
        (b) => b.species.name
      );
    expect(names(life('MX-PUE'), 'world')).toEqual([
      'Dwarf Jay',
      'Northern Saw-whet Owl',
    ]);
    expect(names(life('MX-PUE'), 'state')).toContain('Red Warbler');
    expect(names(life('MX-OAX'), 'state')).not.toContain('Red Warbler');
  });

  it('puts 60 of 80 before 3 of 3, for a bird and for a stop', () => {
    const all = likelyTargets(response, () => true);
    const jay = all.birds.find((b) => b.species.code === 'dwajay1')!;
    expect(jay.chances.map((c) => c.place.id)).toEqual(['L1', 'L2']);
    expect(lowShare(60, 80)).toBeGreaterThan(lowShare(3, 3));
    expect(all.stops[0].place.id).toBe('L1');
  });

  it('adds up daytime shares only, and gives an owl its share of nights', () => {
    const all = likelyTargets(response, () => true);
    expect(all.stops[0].expected).toBeCloseTo(60 / 80 + 72 / 80);
    expect(all.stops[0].birds.map((b) => b.share)).toEqual([0.9, 0.75, 0.5]);
    expect(expectedLabel(1.65)).toBe('about 2');
    expect(expectedLabel(0.4)).toBe('under 1');
  });

  it('shows birds to expect on the map, or the share of the chosen one', () => {
    const all = likelyTargets(response, () => true);
    const text = (chosen?: string) =>
      likelyToGeoJson(all, chosen).map((f) => f.properties?.text);
    expect(text()).toEqual(['2', '1']);
    expect(text('nswowl')).toEqual(['50%']);
    expect(text('gone')).toEqual([]);
  });

  it('keeps a hotspot name from breaking out of its button', () => {
    const html = hotspotBirdsButton({
      ...place('L1', 1),
      name: `"><img src=x> O'Hare`,
    });
    expect(html).not.toContain('<img');
    expect(html.match(/data-hotspot="[^"]*"/)).not.toBeNull();
  });
});
