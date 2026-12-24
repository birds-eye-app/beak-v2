import React, { useEffect, useState } from 'react';
import {
  countryOptions,
  countrySelection,
  findRegion,
  MenuOption,
  RegionIndex,
  stateOptions,
} from './regionIndex';
import { SpeciesArea, SpeciesMapRegion } from './speciesMap';

type Props = {
  region: SpeciesMapRegion;
  index: RegionIndex;
  /** the states or counties directly inside a place */
  areasOf: (code: string) => Promise<SpeciesArea[]>;
  onRegion: (code: string) => void;
};

/** The places directly inside `code`; empty while loading, and where the data has none. */
function useAreas(code: string | null, areasOf: Props['areasOf']) {
  const [loaded, setLoaded] = useState<{ of: string; areas: MenuOption[] }>();
  useEffect(() => {
    if (!code) return;
    let cancelled = false;
    areasOf(code)
      .then((areas) => {
        if (!cancelled) setLoaded({ of: code, areas });
      })
      // an older backend has no such list: the menu stops at the level above
      .catch((e) => console.warn('No list of areas:', e));
    return () => {
      cancelled = true;
    };
  }, [code, areasOf]);
  return loaded && loaded.of === code ? loaded.areas : [];
}

function Level({
  label,
  value,
  all,
  options,
  onChange,
}: {
  label: string;
  value: string;
  /** the first option: everything one level up. Left out where that has no data. */
  all?: MenuOption;
  options: MenuOption[];
  onChange: (code: string) => void;
}) {
  return (
    <select
      className="species-region"
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      {all && <option value={all.code}>{all.name}</option>}
      {options.map((o) => (
        <option key={o.code} value={o.code}>
          {o.name}
        </option>
      ))}
    </select>
  );
}

/** Country, then state, then county: each menu appears once the one before it has a choice. */
export function RegionMenu({ region, index, areasOf, onRegion }: Props) {
  const parts = region.code.split('-');
  const country = parts[0];
  const state = parts.length > 1 ? parts.slice(0, 2).join('-') : null;

  // a big country's states are regions of their own; a small one's have to be asked for
  const mapped = stateOptions(index, country);
  const inside = useAreas(mapped.length ? null : country, areasOf);
  const states = mapped.length ? mapped : inside;
  const counties = useAreas(state, areasOf);
  const whole = findRegion(index, country);

  return (
    <div className="species-regions">
      <Level
        label="Country"
        value={country}
        options={countryOptions(index)}
        onChange={(code) => onRegion(countrySelection(index, code))}
      />
      {states.length > 0 && (
        <Level
          label="State or province"
          value={state ?? country}
          all={whole ? { code: country, name: 'All states' } : undefined}
          options={states}
          onChange={onRegion}
        />
      )}
      {state && counties.length > 0 && (
        <Level
          label="County"
          value={region.code}
          all={{ code: state, name: 'All counties' }}
          options={counties}
          onChange={onRegion}
        />
      )}
    </div>
  );
}
