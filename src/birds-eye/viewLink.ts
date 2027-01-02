// Links to a view: which layer, where the map is, and that layer's settings.
//
//   ?view=targets&list=year&scope=county&at=40.7245,-73.9434,11
//   ?view=targets&when=likely&month=5&at=17.07,-96.72,10
//   ?view=hotspots&month=5&at=17.07,-96.72,10
//
// "Find a species" keeps its own older form (see speciesMap.ts): ?region=PR&species=purtod1 when it
// is locked to a region, else ?species=purtod1&at=18.2,-66.4,9 for that piece of the map. It has
// no `view`, so links already shared keep working. Nothing personal goes in a link: a
// targets link says which KIND of list, never what is on it.
import { RootLayerIDs } from './constants';
import type { ListKind, ListScope } from './lifeList';

const VIEW_NAMES: [string, RootLayerIDs][] = [
  ['targets', RootLayerIDs.NewLifers],
  ['lifers', RootLayerIDs.HistoricalLifers],
  ['hotspots', RootLayerIDs.PopularHotspots],
  ['diversity', RootLayerIDs.LikelyCommonSpecies],
];
const LIST_KINDS: ListKind[] = ['life', 'year', 'month', 'day'];
const LIST_SCOPES: ListScope[] = ['world', 'country', 'state', 'county'];

export type MapPosition = { lat: number; lng: number; zoom: number };

export type ViewLink = {
  /** undefined: no (valid) view in the link */
  view?: RootLayerIDs;
  list: ListKind;
  scope: ListScope;
  /** targets: birds likely in `month`, not the ones reported lately */
  likely?: boolean;
  /** 1-12, or 0 for "not given" */
  month: number;
  at?: MapPosition;
};

function parsePosition(raw: string | null): MapPosition | undefined {
  if (!raw) return undefined;
  const parts = raw.split(',').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    return undefined;
  }
  const [lat, lng, zoom] = parts;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180 || zoom < 0 || zoom > 22) {
    return undefined;
  }
  return { lat, lng, zoom };
}

/** Read a view link; anything malformed is ignored rather than guessed at. */
export function parseViewLink(search: string): ViewLink {
  const q = new URLSearchParams(search);
  const view = VIEW_NAMES.find(([name]) => name === q.get('view'))?.[1];
  const list = q.get('list') as ListKind;
  const scope = q.get('scope') as ListScope;
  const month = Number(q.get('month'));
  return {
    view,
    list: LIST_KINDS.includes(list) ? list : 'life',
    scope: LIST_SCOPES.includes(scope) ? scope : 'world',
    ...(q.get('when') === 'likely' ? { likely: true } : {}),
    month: Number.isInteger(month) && month >= 1 && month <= 12 ? month : 0,
    // a species without a region is wherever the map is
    at:
      view || (q.has('species') && !q.has('region'))
        ? parsePosition(q.get('at'))
        : undefined,
  };
}

/** "40.7245,-73.9434,11.0": 4 decimals is about 10 m, plenty for a map view, and short. */
export const positionParam = ({ lat, lng, zoom }: MapPosition) =>
  `${lat.toFixed(4)},${lng.toFixed(4)},${zoom.toFixed(1)}`;

/** The query string for a view; '' for a layer that has its own links ("Find a species"). */
export function buildViewLink(link: ViewLink): string {
  const name = VIEW_NAMES.find(([, id]) => id === link.view)?.[0];
  if (!name) return '';
  const q = new URLSearchParams({ view: name });
  if (link.view === RootLayerIDs.NewLifers) {
    if (link.list !== 'life') q.set('list', link.list);
    if (link.scope !== 'world') q.set('scope', link.scope);
    if (link.likely) q.set('when', 'likely');
  }
  if (
    link.month &&
    (link.view === RootLayerIDs.PopularHotspots ||
      link.view === RootLayerIDs.LikelyCommonSpecies ||
      (link.view === RootLayerIDs.NewLifers && link.likely))
  ) {
    q.set('month', String(link.month));
  }
  if (link.at) {
    q.set('at', positionParam(link.at));
  }
  // commas are fine in a query string and far easier to read than %2C
  return `?${q.toString().replace(/%2C/g, ',')}`;
}
