import Dialog from '@mui/material/Dialog';
import DialogContent from '@mui/material/DialogContent';
import React, { useEffect, useState } from 'react';
import {
  FEW_OUTINGS,
  fetchHotspotBirds,
  HotspotBird,
  HotspotBirds,
  LikelyPlace,
  Needs,
} from './likely';
import { hotspotUrl } from './map';
import {
  dataEnd,
  formatPercent,
  MONTH_NAMES,
  monthWindow,
  speciesTag,
} from './speciesMap';

export type HotspotRef = Pick<LikelyPlace, 'id' | 'name' | 'lat' | 'lon'>;

/** Every bird reported from one hotspot around a month, the likeliest first. */
export function HotspotBirdsDialog({
  hotspot,
  month: openedOn,
  needed,
  needLabel,
  onClose,
}: {
  hotspot: HotspotRef;
  month: number;
  /** with an eBird export: is this bird missing from the chosen list? */
  needed?: Needs;
  needLabel: string;
  onClose: () => void;
}) {
  const [month, setMonth] = useState(openedOn);
  const [onlyNeeded, setOnlyNeeded] = useState(false);
  // undefined while loading, null when it could not be loaded
  const [data, setData] = useState<HotspotBirds | null | undefined>();
  useEffect(() => {
    let stale = false;
    setData(undefined);
    fetchHotspotBirds(hotspot, month)
      .then((body) => !stale && setData(body))
      .catch(() => !stale && setData(null));
    return () => {
      stale = true;
    };
  }, [hotspot, month]);

  const missing = (bird: HotspotBird) => !!data && !!needed?.(bird, data);
  const shown = (data?.birds ?? []).filter((b) => !onlyNeeded || missing(b));
  const row = (bird: HotspotBird) => (
    <li key={bird.code}>
      <span className="hotspot-bird-name">
        {bird.name}
        {!onlyNeeded && missing(bird) && (
          <span className="hotspot-bird-new">need</span>
        )}
        {speciesTag(bird) && <small>{speciesTag(bird)}</small>}
        {bird.old && (
          <small>
            Last in {bird.old.last}, none on the next{' '}
            {bird.old.checklists_since.toLocaleString()} outings
          </small>
        )}
      </span>
      <span
        className="hotspot-bird-share"
        title={`${bird.found.toLocaleString()} of ${bird.checklists.toLocaleString()} outings`}
      >
        {bird.old ? '' : formatPercent(bird.frequency)}
      </span>
    </li>
  );
  const current = shown.filter((b) => !b.old);
  const old = shown.filter((b) => b.old);
  const when = month ? `around ${MONTH_NAMES[month - 1]}` : 'all year';
  return (
    <Dialog
      open
      onClose={onClose}
      sx={{ zIndex: 10000 }}
      fullWidth
      maxWidth="xs"
      aria-labelledby="hotspot-birds-title"
    >
      <DialogContent className="hotspot-birds">
        <button
          type="button"
          className="hotspot-birds-close"
          aria-label="Close"
          onClick={onClose}
        >
          ×
        </button>
        <h3 id="hotspot-birds-title">{hotspot.name}</h3>
        <div className="hotspot-birds-controls">
          <select
            aria-label="Month"
            value={month}
            onChange={(e) => setMonth(Number(e.target.value))}
          >
            <option value={0}>All year</option>
            {MONTH_NAMES.map((name, i) => (
              <option key={name} value={i + 1}>
                {name}
              </option>
            ))}
          </select>
          {needed && (
            <label>
              <input
                type="checkbox"
                checked={onlyNeeded}
                onChange={(e) => setOnlyNeeded(e.target.checked)}
              />
              Only birds I need ({needLabel})
            </label>
          )}
        </div>
        {data === undefined && <p>Loading…</p>}
        {data === null && <p>No bird list for this hotspot {when}.</p>}
        {data && (
          <>
            <p>
              Share of {(data.day ?? data.night ?? 0).toLocaleString()} outings
              {month ? ` in ${monthWindow(month)}` : ''} that reported each
              bird, in data up to {dataEnd(data.release)}.
              {(data.day ?? 0) < FEW_OUTINGS &&
                ' That is few outings, so take it as a rough guide.'}
            </p>
            <ul>{current.map(row)}</ul>
            {!shown.length && <p>None {when}.</p>}
            {old.length > 0 && (
              <>
                <h4>Only older reports</h4>
                <ul>{old.map(row)}</ul>
              </>
            )}
          </>
        )}
        <a href={hotspotUrl(hotspot.id)} target="_blank" rel="noreferrer">
          Open on eBird ↗
        </a>
      </DialogContent>
    </Dialog>
  );
}
