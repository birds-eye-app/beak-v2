import { describe, expect, it } from 'vitest';
import { RootLayerIDs } from '../../src/birds-eye/constants';
import { buildViewLink, parseViewLink } from '../../src/birds-eye/viewLink';

describe('links to a view', () => {
  it('round-trips a targets view', () => {
    const search = buildViewLink({
      view: RootLayerIDs.NewLifers,
      list: 'year',
      scope: 'county',
      month: 5,
      at: { lat: 40.72451, lng: -73.94336, zoom: 11.04 },
    });
    expect(search).toBe(
      '?view=targets&list=year&scope=county&at=40.7245,-73.9434,11.0'
    );
    expect(parseViewLink(search)).toEqual({
      view: RootLayerIDs.NewLifers,
      list: 'year',
      scope: 'county',
      month: 0,
      at: { lat: 40.7245, lng: -73.9434, zoom: 11 },
    });
  });

  it('round-trips likely targets with their month', () => {
    const search = buildViewLink({
      view: RootLayerIDs.NewLifers,
      list: 'life',
      scope: 'state',
      likely: true,
      month: 5,
    });
    expect(search).toBe('?view=targets&scope=state&when=likely&month=5');
    expect(parseViewLink(search)).toMatchObject({ likely: true, month: 5 });
  });

  it('leaves defaults out and keeps the month for hotspot views', () => {
    expect(
      buildViewLink({
        view: RootLayerIDs.NewLifers,
        list: 'life',
        scope: 'world',
        month: 5,
      })
    ).toBe('?view=targets');
    expect(
      buildViewLink({
        view: RootLayerIDs.PopularHotspots,
        list: 'life',
        scope: 'world',
        month: 5,
      })
    ).toBe('?view=hotspots&month=5');
  });

  it('writes nothing for "Find a species", which has its own links', () => {
    expect(
      buildViewLink({
        view: RootLayerIDs.FindSpecies,
        list: 'life',
        scope: 'world',
        month: 0,
      })
    ).toBe('');
  });

  it('ignores what it cannot read', () => {
    const link = parseViewLink(
      '?view=nonsense&list=decade&scope=galaxy&month=13&at=1,2,3'
    );
    expect(link).toEqual({
      view: undefined,
      list: 'life',
      scope: 'world',
      month: 0,
      at: undefined,
    });
    expect(parseViewLink('?view=lifers&at=95,0,10').at).toBeUndefined();
    expect(parseViewLink('?view=lifers&at=here').at).toBeUndefined();
    expect(parseViewLink('?region=PR&species=purtod1').view).toBeUndefined();
  });
});
