import React, { useRef, useState } from 'react';
import Autocomplete from '@mui/material/Autocomplete';
import TextField from '@mui/material/TextField';
import { useSheetHeight } from './PhoneSheet';
import { RegionIndex } from './regionIndex';
import { RegionMenu } from './RegionMenu';
import {
  Bounds,
  cellId,
  cellLabel,
  cellsInView,
  countryFlag,
  countryOf,
  darkestShare,
  endemicSentence,
  dataEnd,
  experienceSentence,
  formatPercent,
  hotspotsInView,
  hotspotWarnings,
  keyPercent,
  MAX_HOTSPOTS,
  FREQUENCY_STOPS,
  Period,
  placeName,
  placesInView,
  placeTrail,
  raritySentence,
  regionPlaces,
  SpeciesArea,
  SpeciesCell,
  SpeciesCellsResponse,
  SpeciesHotspot,
  SpeciesHotspotsResponse,
  SpeciesMapRegion,
  SpeciesOption,
  SpeciesPlace,
  speciesTag,
  SUPPORT_LABEL,
  SUPPORT_OPACITY,
  supportNote,
} from './speciesMap';

const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
const LIST_LENGTH = 25;
const MOST_LISTED = 1500; // species in the menu before anything is typed

export type SpeciesPanelProps = {
  /** undefined while loading, null when the backend has no species map (yet) */
  region: SpeciesMapRegion | null | undefined;
  index: RegionIndex;
  areasOf: (code: string) => Promise<SpeciesArea[]>;
  /** where the map is centred; null until known */
  place: SpeciesPlace | null;
  onRegion: (code: string) => void;
  /** the lists stay with `region` wherever the map goes */
  locked: boolean;
  onLock: () => void;
  /** the lists are about everything on the map; `region` is only what is under its centre */
  everywhere: boolean;
  /** more than one country is on the map */
  flags: boolean;
  onRetry: () => void;
  options: SpeciesOption[];
  selected: SpeciesOption | null;
  /** the name of a species that was chosen but does not occur in this region */
  missing: string | null;
  onSelect: (species: SpeciesOption | null) => void;
  month: number;
  onMonth: (month: number) => void;
  period: Period | 'auto';
  onPeriod: (period: Period | 'auto') => void;
  data: SpeciesCellsResponse | null;
  /** the squares on the map: smaller than those of `data` once a big country is zoomed in */
  drawn: SpeciesCellsResponse | null;
  /** the part of the map the user went to; null while the map shows the whole region */
  view: Bounds | null;
  loading: boolean;
  error: string | null;
  /** "Likely areas": squares on the map and in the list, instead of hotspots */
  areas: boolean;
  /** the map shows squares: with `areas`, and always from far out */
  squares: boolean;
  onAreas: (areas: boolean) => void;
  /** null until they are here */
  hotspots: SpeciesHotspotsResponse | null;
  /** those on the map: the ones around here, when a country has too many to send */
  drawnHotspots: SpeciesHotspotsResponse | null;
  /** some hotspots in view are not drawn: a better one is too close by at this zoom */
  hotspotsHidden: boolean;
  hotspotsFailed: boolean;
  /** the square or hotspot pointed at in the list */
  hoveredId: string | null;
  onHover: (id: string | null) => void;
  onClickCell: (cell: SpeciesCell, response: SpeciesCellsResponse) => void;
  onClickHotspot: (hotspot: SpeciesHotspot) => void;
};

/** One line of the list of places, whichever kind they are. */
type ListedPlace = {
  id: string;
  name: string;
  /** the country it is in, where the map shows more than one */
  country?: string;
  detail: string;
  /** how often newcomers and experienced or guided birders find it there */
  split?: string;
  warnings?: string[];
  open: () => void;
};

const outingsDetail = (
  p: Pick<SpeciesCell, 'frequency' | 'found' | 'checklists' | 'support'>
) => {
  const note = supportNote(p);
  return `${formatPercent(p.frequency)} of outings (${p.found.toLocaleString()} of ${p.checklists.toLocaleString()})${note ? ` · ${note}` : ''}`;
};

function monthWindowLabel(months: number[]): string {
  if (months.length === 12) return 'all year';
  return `${MONTHS[months[0] - 1]}–${MONTHS[months[months.length - 1] - 1]}`;
}

/** Twelve bars: how often the species is reported region-wide around each month. */
function SeasonBars({
  data,
  month,
  onMonth,
}: {
  data: SpeciesCellsResponse;
  month: number;
  onMonth: (month: number) => void;
}) {
  const peak = Math.max(...data.season.map((s) => s.frequency ?? 0), 0.0001);
  return (
    <div className="species-season" role="group" aria-label="Season">
      {data.season.map((s) => {
        const share = s.frequency ?? 0;
        const active = month === 0 || data.months.includes(s.month);
        return (
          <button
            key={s.month}
            type="button"
            className={`species-season-bar${s.month === month ? ' selected' : ''}`}
            title={
              s.frequency === null
                ? `${s.label}: no outings`
                : `${s.label}: on ${formatPercent(share)} of outings. Click to map ${s.label}.`
            }
            aria-pressed={s.month === month}
            onClick={() => onMonth(s.month === month ? 0 : s.month)}
          >
            <span className="species-season-track">
              <span
                className="species-season-fill"
                style={{
                  height: `${Math.max(share > 0 ? 6 : 0, (share / peak) * 100)}%`,
                  opacity: active ? 1 : 0.4,
                }}
              />
            </span>
            <span className="species-season-label">{s.label[0]}</span>
          </button>
        );
      })}
    </div>
  );
}

function Legend({
  darkest,
  areas,
  squares,
  capped,
  old,
}: {
  darkest: number;
  areas: boolean;
  squares: boolean;
  capped: boolean;
  /** some hotspots only have old reports */
  old: boolean;
}) {
  const gradient = `linear-gradient(to right, ${FREQUENCY_STOPS.map(
    ([stop, color]) => `${color} ${stop * 100}%`
  ).join(', ')})`;
  const swatch = FREQUENCY_STOPS[3][1];
  return (
    <div className="species-legend">
      <div className="species-legend-title">Share of outings that find it</div>
      <div className="species-legend-ramp" style={{ background: gradient }} />
      <div className="species-legend-scale">
        <span>0%</span>
        <span>{keyPercent(darkest / 2)}</span>
        <span>{keyPercent(darkest)}</span>
      </div>
      {darkest < 1 && (
        <p className="species-legend-note">
          Zoomed out, the darkest color is the best big square, not 100%.
          {!areas && ' Zoom in for the hotspots.'}
        </p>
      )}
      {!squares && capped && (
        <p className="species-legend-note">
          Only the {MAX_HOTSPOTS.toLocaleString()} most reliable hotspots fit on
          this map. Zoom in for the rest.
        </p>
      )}
      <div className="species-legend-keys">
        {(['strong', 'some', 'thin'] as const).map((s) => (
          <span key={s} className="species-legend-key">
            <span className={`species-legend-chip${squares ? '' : ' pin'}`}>
              <span
                style={{ background: swatch, opacity: SUPPORT_OPACITY[s] }}
              />
            </span>
            {SUPPORT_LABEL[s]}
          </span>
        ))}
        {squares && (
          <span className="species-legend-key">
            <span className="species-legend-chip absent" />
            Well surveyed, never found
          </span>
        )}
        {!squares && old && (
          <span className="species-legend-key">
            <span className="species-legend-chip pin old">
              <span />
            </span>
            Only older reports
          </span>
        )}
      </div>
    </div>
  );
}

function HowToRead({
  region,
  everywhere,
}: {
  region: SpeciesMapRegion;
  everywhere: boolean;
}) {
  return (
    <details className="species-how">
      <summary>How to read this map</summary>
      <p>
        Each dot is an eBird hotspot where the species was found. Its color is
        the share of birding outings there that reported it, so a dark dot is a
        place where most visits find it, not a place with lots of records. From
        far out, big squares show where to zoom in.
      </p>
      <p>
        Many outings are not at a hotspot. Squares count those too, and likely
        areas shows them at every zoom, down to about 2 km across. Zoomed out,
        squares are added up into bigger ones, and the darkest is the best of
        those.
      </p>
      <p>
        Only complete eBird checklists of {region.min_minutes} minutes to{' '}
        {region.max_minutes / 60} hours covering at most {region.max_km} km
        count, {region.first_year}–{region.last_year}
        {!everywhere &&
          `: ${region.checklists.toLocaleString()} outings${
            region.observers !== null
              ? ` by ${region.observers.toLocaleString()} observers`
              : ''
          }`}
        . Expect to do worse on a shorter visit and better on a longer one.
      </p>
      <p>
        Faint dots and squares rest on few outings or mostly on one person. A
        blank part of the map says nothing about the bird: turn on likely areas
        to see where people looked and never found it. Places are ranked by the
        cautious end of the estimate, so 6 for 6 does not beat 480 of 600.
      </p>
      <p>
        🔭 marks a bird that experienced birders, or people out with one, find
        far more often than newcomers on their own at the same hotspots in the
        same month. It only shows when that gap is large and too consistent to
        be chance. The two figures at a hotspot are estimates. 🦄 marks a bird
        recorded in a region in only one or two of the years covered. ⚠ marks a
        hotspot whose reports are old, or mostly one person’s.
      </p>
      <p>
        With several regions on the map, ★ and 🦄 only show when they are true
        of every one of them that has the bird.
      </p>
      <p>
        Owls and nightjars are mapped from outings that started after 6 pm. A
        month shows the three months around it. Sensitive species whose
        locations eBird withholds
        {region.code === 'PR' ? ' (here, the Puerto Rican Amazon)' : ''} cannot
        be mapped. The data ends in {dataEnd(region.release)}, so anything newer
        is not here: check eBird for recent sightings.
      </p>
      <p className="species-citation">
        Data: eBird Basic Dataset, Cornell Lab of Ornithology.
      </p>
    </details>
  );
}

/**
 * The species search box. Rendered in the panel on a wide screen and in the top bar on a phone,
 * where a box at the bottom of the screen would sit under the keyboard.
 */
export function SpeciesPicker({
  options,
  selected,
  onSelect,
  region,
  index,
  areasOf,
  missing,
  place,
  onRegion,
  locked,
  onLock,
  everywhere,
}: Pick<
  SpeciesPanelProps,
  | 'options'
  | 'selected'
  | 'onSelect'
  | 'region'
  | 'index'
  | 'areasOf'
  | 'missing'
  | 'place'
  | 'onRegion'
  | 'locked'
  | 'onLock'
  | 'everywhere'
>) {
  // only the species that are special to this region: endemics and small-range birds
  const [specialOnly, setSpecialOnly] = useState(false);
  const special = options.filter((o) => o.endemic).length;
  const shown =
    specialOnly && special > 0 ? options.filter((o) => o.endemic) : options;
  return (
    <>
      {region && index.regions.length > 1 && (
        <RegionMenu
          region={region}
          index={index}
          areasOf={areasOf}
          onRegion={onRegion}
        />
      )}
      {region && place && (
        <p className="species-place" aria-live="polite">
          {place.region
            ? placeTrail(place)
            : everywhere
              ? 'No data here yet'
              : `No data here yet · showing ${region.name}`}
        </p>
      )}
      {region && index.regions.length > 1 && (
        <div className="species-lock">
          <span>
            {locked
              ? `Only ${region.name}`
              : everywhere
                ? 'All regions'
                : `${region.name}`}
          </span>
          <button
            type="button"
            className={locked ? 'selected' : ''}
            aria-pressed={locked}
            aria-label={`Lock to ${region.name}`}
            title={
              locked
                ? 'Let the list follow the map again'
                : `Keep the list to ${region.name} while you move the map`
            }
            onClick={onLock}
          >
            {locked ? '🔒 Unlock' : `🔓 Lock to ${region.name}`}
          </button>
        </div>
      )}
      {region && missing && (
        <p className="species-missing" role="status">
          No records of {missing}{' '}
          {everywhere ? 'on this part of the map' : `in ${region.name}`}.
        </p>
      )}
      <Autocomplete
        className="species-picker"
        size="small"
        options={shown}
        value={selected}
        blurOnSelect="touch"
        onChange={(_, value) => onSelect(value)}
        getOptionLabel={(o) => o.name}
        isOptionEqualToValue={(a, b) => a.code === b.code}
        filterOptions={(all, state) => {
          const q = state.inputValue.trim().toLowerCase();
          // the whole world has ten thousand: nobody scrolls that far, and it is slow to draw
          if (!q) return all.slice(0, MOST_LISTED);
          return all.filter(
            (o) =>
              o.name.toLowerCase().includes(q) ||
              o.scientific_name.toLowerCase().includes(q)
          );
        }}
        renderOption={(optionProps, o) => (
          <li {...optionProps} key={o.code}>
            <span className="species-option">
              <span>
                {o.name}
                {speciesTag(o) && (
                  <span
                    className="species-option-tag"
                    title={endemicSentence(o.endemic, index.regions)}
                  >
                    {speciesTag(o)}
                  </span>
                )}
              </span>
              <span className="species-option-share">
                {formatPercent(o.frequency)}
              </span>
            </span>
          </li>
        )}
        renderInput={(params) => (
          <TextField
            {...params}
            placeholder={`Search ${shown.length} species`}
            aria-label="Species"
          />
        )}
        slotProps={{
          popper: { style: { zIndex: 10001 } },
          listbox: { style: { maxHeight: 'min(40vh, 320px)' } },
        }}
        noOptionsText="No match. Sensitive species whose locations eBird withholds cannot be mapped."
      />
      {special > 0 && (
        <label className="species-special">
          <input
            type="checkbox"
            checked={specialOnly}
            onChange={(e) => setSpecialOnly(e.target.checked)}
          />
          ★ Only endemics and small-range birds ({special})
        </label>
      )}
    </>
  );
}

export function SpeciesPanel(props: SpeciesPanelProps) {
  const { region, options, selected, data, month, period } = props;
  const [copied, setCopied] = useState(false);
  // phones only: the panel is a bottom sheet that starts as a one-line summary over the map
  const [expanded, setExpanded] = useState(false);
  // list the whole region's places even when the user is looking at one part of it
  const [listAll, setListAll] = useState(false);
  const sheetRef = useRef<HTMLDivElement>(null);
  useSheetHeight(sheetRef);

  if (region === undefined) {
    return (
      <div className="right-species-bar species-panel">Loading species…</div>
    );
  }
  if (region === null) {
    return (
      <div className="right-species-bar species-panel">
        <h3>Find a species</h3>
        <p>
          {props.error ??
            'The species map is not available right now. Please try again in a little while.'}
        </p>
        <button type="button" onClick={props.onRetry}>
          Try again
        </button>
      </div>
    );
  }

  const { everywhere: byView } = props;
  // from far out a view has squares and no pins: the list is of what the map shows
  const areas = props.areas || (byView && props.squares);
  // what the numbers are about
  const subject = byView ? 'this part of the map' : region.name;
  const listCell =
    (response: SpeciesCellsResponse) =>
    (cell: SpeciesCell): ListedPlace => ({
      id: cellId(cell),
      name:
        (response.scale ?? 1) > 1
          ? `Around ${cellLabel(cell).replace(/^Near /, '')}`
          : cellLabel(cell),
      detail: `${cell.name && cell.area ? `${cell.area} · ` : ''}${outingsDetail(cell)}`,
      open: () => props.onClickCell(cell, response),
    });
  const listHotspot = (hotspot: SpeciesHotspot): ListedPlace => ({
    id: hotspot.id,
    name: hotspot.name,
    country:
      props.flags && hotspot.region ? countryOf(hotspot.region) : undefined,
    detail: outingsDetail(hotspot),
    split:
      hotspot.by_experience &&
      `New here about ${formatPercent(hotspot.by_experience.new)} · 🔭 about ${formatPercent(hotspot.by_experience.experienced)}`,
    warnings: hotspotWarnings(
      hotspot,
      props.hotspots?.month ?? month,
      region.release
    ),
    open: () => props.onClickHotspot(hotspot),
  });
  // the best places of the whole region (or of the part in view), and how many there are
  const list = (view: Bounds | null) => {
    if (areas) {
      if (!data) return null;
      const found = view
        ? placesInView(data, props.drawn, view)
        : regionPlaces(data);
      return {
        total: found.total,
        top: found.cells.slice(0, LIST_LENGTH).map(listCell(found.response)),
      };
    }
    const from = view ? props.drawnHotspots : props.hotspots;
    if (!from) return null;
    const ranked = hotspotsInView(from.hotspots, view).filter(
      (h) => h.rank !== undefined
    );
    return {
      total: ranked.length,
      top: ranked.slice(0, LIST_LENGTH).map(listHotspot),
    };
  };
  const everywhere = list(null);
  const here = props.view ? list(props.view) : everywhere;
  // a choice between here and everywhere only means something when they differ
  const canNarrow =
    !byView && !!here && !!everywhere && here.total < everywhere.total;
  const places = byView ? here : listAll || !canNarrow ? everywhere : here;
  const placeCount = places?.total ?? 0;
  const kind = areas ? 'area' : 'hotspot';
  // a country's list stops at what the backend sends
  const capped =
    !areas && (props.hotspots?.hotspots.length ?? 0) >= MAX_HOTSPOTS;
  const more = capped && (listAll || !canNarrow) ? '+' : '';
  const unranked = areas
    ? // big squares hide how many small ones have too little data
      data && (data.scale ?? 1) === 1
      ? cellsInView(data, byView ? props.view : null).filter(
          (c) => c.found > 0 && c.rank === undefined
        ).length
      : 0
    : capped
      ? 0
      : hotspotsInView(
          props.hotspots?.hotspots ?? [],
          byView ? props.view : null
        ).filter((h) => h.rank === undefined).length;
  const shownPeriod = data?.period ?? selected?.period ?? 'day';

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt('Copy this link:', window.location.href);
    }
  };

  return (
    <div
      ref={sheetRef}
      className={`right-species-bar species-panel${
        selected && !expanded ? ' collapsed' : ''
      }`}
    >
      <h3 className="desktop-only">
        {props.index.regions.length > 1
          ? 'Find a species'
          : `Find a species in ${region.name}`}
      </h3>
      <div className="desktop-only">
        <SpeciesPicker
          options={options}
          selected={selected}
          onSelect={props.onSelect}
          region={region}
          index={props.index}
          areasOf={props.areasOf}
          missing={props.missing}
          place={props.place}
          onRegion={props.onRegion}
          locked={props.locked}
          onLock={props.onLock}
          everywhere={byView}
        />
      </div>

      {!selected && (
        <p className="species-hint">
          Pick a species to see where birders actually find it: the share of
          outings that report it, hotspot by hotspot, not the number of records.
        </p>
      )}

      {selected && (
        <>
          <button
            type="button"
            className="species-sheet-toggle mobile-only"
            aria-expanded={expanded}
            onClick={() => setExpanded((v) => !v)}
          >
            <span>
              {data ? (
                <>
                  <strong>{formatPercent(data.totals.frequency)}</strong>{' '}
                  {byView ? 'of outings here' : `in ${region.name}`}
                  {placeCount > 0
                    ? ` · ${placeCount.toLocaleString()}${more} ${kind}${placeCount === 1 ? '' : 's'}${canNarrow && !listAll ? ' here' : ''}`
                    : ''}
                </>
              ) : (
                selected.name
              )}
            </span>
            <span aria-hidden="true">{expanded ? '▾ Less' : '▴ More'}</span>
          </button>
          {props.hotspotsHidden && (
            <p className="species-hint">
              Some hotspots are hidden behind better ones close by. Zoom in to
              see them all.
            </p>
          )}
          {/* above the months: on a phone the map's own logo covers the bottom left corner */}
          <label className="species-special">
            <input
              type="checkbox"
              checked={props.areas}
              onChange={(e) => props.onAreas(e.target.checked)}
            />
            Likely areas, not just hotspots
          </label>
          <div className="species-months" role="group" aria-label="Month">
            <button
              type="button"
              className={month === 0 ? 'selected' : ''}
              aria-pressed={month === 0}
              onClick={() => props.onMonth(0)}
            >
              All year
            </button>
            {MONTHS.map((label, i) => (
              <button
                key={label}
                type="button"
                className={month === i + 1 ? 'selected' : ''}
                aria-pressed={month === i + 1}
                title={`${label} (with the month either side)`}
                onClick={() => props.onMonth(i + 1)}
              >
                {label[0]}
              </button>
            ))}
          </div>

          {selected.periods.length > 1 && (
            <div className="species-months" role="group" aria-label="Time">
              {(['day', 'night'] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  className={shownPeriod === p ? 'selected' : ''}
                  aria-pressed={shownPeriod === p}
                  onClick={() =>
                    props.onPeriod(p === selected.period ? 'auto' : p)
                  }
                >
                  {p === 'day' ? '☀️ Daytime outings' : '🌙 After 6 pm'}
                </button>
              ))}
            </div>
          )}

          {props.error && <p className="species-error">{props.error}</p>}
          {props.loading && !data && <p>Loading…</p>}

          {data && (
            <div
              className="species-detail"
              style={{ opacity: props.loading ? 0.5 : 1 }}
            >
              {[
                endemicSentence(
                  byView
                    ? selected.endemic
                    : (data.species.endemic ?? selected.endemic),
                  props.index.regions
                ),
                experienceSentence(selected.experience),
                raritySentence(selected.rarity, region.release),
              ]
                .filter(Boolean)
                .map((text) => (
                  <p key={text} className="species-endemic">
                    {text}
                  </p>
                ))}
              <p className="species-summary">
                <strong>{formatPercent(data.totals.frequency)}</strong> of{' '}
                {data.period === 'night' ? 'after-dark ' : ''}outings{' '}
                {byView ? 'on' : 'in'} {subject} report it (
                {monthWindowLabel(data.months)}
                ).
                {data.period === 'night' && period === 'auto' && (
                  <>
                    {' '}
                    Mapped from outings after 6 pm, when it is actually found.
                  </>
                )}
              </p>
              <SeasonBars data={data} month={month} onMonth={props.onMonth} />

              {canNarrow && (
                <div
                  className="species-months"
                  role="group"
                  aria-label="Places to list"
                >
                  <button
                    type="button"
                    className={listAll ? '' : 'selected'}
                    aria-pressed={!listAll}
                    onClick={() => setListAll(false)}
                  >
                    On the map
                  </button>
                  <button
                    type="button"
                    className={listAll ? 'selected' : ''}
                    aria-pressed={listAll}
                    onClick={() => setListAll(true)}
                  >
                    All of {region.name}
                  </button>
                </div>
              )}
              {!areas && !props.hotspots && !props.hotspotsFailed ? (
                <p className="species-hint">Loading hotspots…</p>
              ) : placeCount === 0 && canNarrow ? (
                <p className="species-hint">
                  {capped && props.squares
                    ? 'None of the most reliable hotspots are on this part of the map. Zoom in for the ones here'
                    : `No well-covered ${areas ? 'square' : 'hotspot'} on this part of the map has it. Zoom out`}
                  , or list all of {region.name}.
                </p>
              ) : !places || placeCount === 0 ? (
                <p className="species-hint">
                  {data.totals.found === 0
                    ? `No standard outing reported it ${monthWindowLabel(data.months) === 'all year' ? '' : `in ${monthWindowLabel(data.months)}`}. Try another month${byView ? ', or zoom out' : ''}.`
                    : areas
                      ? 'It was found in a few places, but none with enough outings to rank. The faint squares show where.'
                      : props.hotspotsFailed || !props.hotspots?.available
                        ? 'Could not load the hotspots. Likely areas still works.'
                        : unranked > 0
                          ? 'It was found at a few hotspots, but none with enough outings to rank. The faint dots show where. Likely areas also counts outings away from hotspots.'
                          : 'It was only found away from hotspots. Turn on likely areas to see where.'}
                </p>
              ) : (
                <>
                  <h4>
                    {areas ? 'Most likely areas' : 'Most reliable hotspots'}
                    {placeCount > LIST_LENGTH
                      ? ` (top ${LIST_LENGTH} of ${placeCount.toLocaleString()}${more})`
                      : ` (${placeCount})`}
                  </h4>
                  <ol className="species-list checkbox-scroll-list">
                    {places.top.map((place, i) => (
                      <li
                        key={place.id}
                        className={
                          props.hoveredId === place.id ? 'hovered' : ''
                        }
                      >
                        <button
                          type="button"
                          onClick={() => {
                            place.open();
                            setExpanded(false); // phones: get out of the way of the map
                          }}
                          onMouseEnter={() => props.onHover(place.id)}
                          onMouseLeave={() => props.onHover(null)}
                          onFocus={() => props.onHover(place.id)}
                          onBlur={() => props.onHover(null)}
                        >
                          <span className="species-list-rank">{i + 1}</span>
                          <span className="species-list-body">
                            <span className="species-list-name">
                              {place.country && (
                                <span
                                  role="img"
                                  className="species-list-flag"
                                  aria-label={`In ${placeName(place.country)}:`}
                                  title={placeName(place.country)}
                                >
                                  {countryFlag(place.country) || place.country}
                                </span>
                              )}
                              {place.name}
                            </span>
                            <span className="species-list-detail">
                              {place.detail}
                            </span>
                            {place.split && (
                              <span className="species-list-split">
                                {place.split}
                              </span>
                            )}
                            {place.warnings?.map((text) => (
                              <span key={text} className="species-list-warning">
                                ⚠ {text}
                              </span>
                            ))}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ol>
                  {unranked > 0 && (
                    <p className="species-footnote">
                      Also found {areas ? 'in' : 'at'}{' '}
                      {unranked.toLocaleString()} more{' '}
                      {areas ? 'square' : 'hotspot'}
                      {unranked === 1 ? '' : 's'}
                      {canNarrow ? ` across ${region.name}` : ''} with too
                      little data to rank (faint on the map).
                    </p>
                  )}
                </>
              )}
            </div>
          )}

          <div className="species-detail">
            <Legend
              darkest={props.drawn ? darkestShare(props.drawn) : 1}
              areas={props.areas}
              squares={props.squares}
              capped={capped && props.drawnHotspots === props.hotspots}
              old={!!props.drawnHotspots?.hotspots.some((h) => h.old)}
            />
            <button type="button" className="species-share" onClick={copyLink}>
              {copied ? 'Link copied' : '🔗 Copy link to this map'}
            </button>
          </div>
        </>
      )}
      <div className="species-detail">
        <HowToRead region={region} everywhere={props.everywhere} />
      </div>
    </div>
  );
}
