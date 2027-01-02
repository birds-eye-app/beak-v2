import React, { useState } from 'react';
import {
  expectedLabel,
  FEW_OUTINGS,
  LikelyPlace,
  LikelyTargets,
} from './likely';
import { PhoneSheet } from './PhoneSheet';
import { formatPercent, monthWindow, speciesTag } from './speciesMap';

const MOST = 100; // rows: past that nobody is reading, and the map has the rest

const counted = (n: number, what: string) =>
  `${n.toLocaleString()} ${what}${n === 1 ? '' : 's'}`;

/** The birds you still need around here, by your best chance at each, and the best stops. */
export function LikelyPanel({
  targets,
  month,
  capped,
  chosen,
  onChoose,
  onOpen,
  open,
  onToggle,
}: {
  targets: LikelyTargets;
  month: number;
  capped: boolean;
  /** the species code of the bird the map is showing, if only one */
  chosen?: string;
  onChoose: (code: string | undefined) => void;
  onOpen: (place: LikelyPlace) => void;
  /** phones: whether the list is unfolded */
  open: boolean;
  onToggle: () => void;
}) {
  const [tab, setTab] = useState<'birds' | 'stops'>('birds');
  const { birds, stops } = targets;
  const bird = birds.find((b) => b.species.code === chosen);
  const few = (outings: number) =>
    outings < FEW_OUTINGS ? ' · few outings' : '';
  return (
    <PhoneSheet
      className="species-panel likely-panel"
      open={open}
      onToggle={onToggle}
      summary={
        bird ? (
          <>
            <strong>{bird.species.name}</strong> ·{' '}
            {counted(bird.chances.length, 'hotspot')}
          </>
        ) : (
          <>
            <strong>{counted(birds.length, 'bird')}</strong> likely in{' '}
            {monthWindow(month)}
          </>
        )
      }
    >
      <h3 className="desktop-only">Likely in {monthWindow(month)}</h3>
      {bird ? (
        <>
          <button
            type="button"
            className="likely-back"
            onClick={() => onChoose(undefined)}
          >
            ← All birds you need
          </button>
          <h4 className="desktop-only">{bird.species.name}</h4>
          {speciesTag(bird.species) && (
            <p className="species-endemic">{speciesTag(bird.species)}</p>
          )}
          <ol className="species-list checkbox-scroll-list">
            {bird.chances.slice(0, MOST).map((c, i) => (
              <li key={c.place.id}>
                <button type="button" onClick={() => onOpen(c.place)}>
                  <span className="species-list-rank">{i + 1}</span>
                  <span className="species-list-body">
                    <span className="species-list-name">{c.place.name}</span>
                    <span className="species-list-detail">
                      {formatPercent(c.share)} of{' '}
                      {bird.species.period === 'night' ? 'after-dark ' : ''}
                      outings ({c.found.toLocaleString()} of{' '}
                      {c.outings.toLocaleString()}){few(c.outings)}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </>
      ) : (
        <>
          <div
            className="species-months likely-tabs"
            role="group"
            aria-label="Show"
          >
            <button
              type="button"
              className={tab === 'birds' ? 'selected' : ''}
              aria-pressed={tab === 'birds'}
              onClick={() => setTab('birds')}
            >
              Birds ({birds.length.toLocaleString()})
            </button>
            <button
              type="button"
              className={tab === 'stops' ? 'selected' : ''}
              aria-pressed={tab === 'stops'}
              onClick={() => setTab('stops')}
            >
              Hotspots ({stops.length.toLocaleString()})
            </button>
          </div>
          {!birds.length && (
            <p>Nothing on record here this time of year that you still need.</p>
          )}
          <ol className="species-list checkbox-scroll-list">
            {tab === 'birds'
              ? birds.slice(0, MOST).map(({ species, chances }, i) => (
                  <li key={species.code}>
                    <button
                      type="button"
                      onClick={() => onChoose(species.code)}
                    >
                      <span className="species-list-rank">{i + 1}</span>
                      <span className="species-list-body">
                        <span className="species-list-name">
                          {species.name}
                        </span>
                        <span className="species-list-detail">
                          {formatPercent(chances[0].share)} at{' '}
                          {chances[0].place.name}
                          {few(chances[0].outings)}
                        </span>
                        {speciesTag(species) && (
                          <span className="species-list-split">
                            {speciesTag(species)}
                          </span>
                        )}
                      </span>
                    </button>
                  </li>
                ))
              : stops.slice(0, MOST).map((stop, i) => (
                  <li key={stop.place.id}>
                    <button type="button" onClick={() => onOpen(stop.place)}>
                      <span className="species-list-rank">{i + 1}</span>
                      <span className="species-list-body">
                        <span className="species-list-name">
                          {stop.place.name}
                        </span>
                        <span className="species-list-detail">
                          {expectedLabel(stop.expected)} on an average outing
                          {few(stop.place.day ?? 0)}
                        </span>
                        <span className="species-list-split">
                          {stop.birds
                            .slice(0, 3)
                            .map((b) => b.species.name)
                            .join(', ')}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
          </ol>
        </>
      )}
      <p className="species-citation">
        Shares of outings in past years, not live sightings: for what is around
        today, switch to Realtime.
        {capped && ' Showing the busiest hotspots in view: zoom in for more.'}
      </p>
    </PhoneSheet>
  );
}
