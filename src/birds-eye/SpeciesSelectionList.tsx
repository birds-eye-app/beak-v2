import React, { useState } from 'react';
import { SpeciesFilter, VisibleSpeciesWithLocation } from './BirdMap';
import { PhoneSheet } from './PhoneSheet';

export const SpeciesSelectionList = ({
  visibleSpeciesWithLocation,
  onUpdateToCheckedCodes,
  filter,
  tags,
  open,
  onToggle,
}: {
  /** the filter the map is using, also when this list was closed in between */
  filter: SpeciesFilter;
  /** what is worth knowing about a species (endemic, takes experience...), by code */
  tags?: Record<string, string>;
  visibleSpeciesWithLocation: VisibleSpeciesWithLocation;
  onUpdateToCheckedCodes: (filter: SpeciesFilter) => void;
  /** phones: whether the list is unfolded */
  open: boolean;
  onToggle: () => void;
}) => {
  const allCodes = Object.keys(visibleSpeciesWithLocation);
  const observations = Object.values(visibleSpeciesWithLocation).reduce(
    (sum, { lifers }) => sum + lifers.length,
    0
  );
  const speciesByTaxonomicOrder: {
    [taxonomicOrder: number]: VisibleSpeciesWithLocation;
  } = {};
  Object.entries(visibleSpeciesWithLocation).forEach(([code, info]) => {
    const taxonomicOrder = info.species.taxonomic_order;
    if (!speciesByTaxonomicOrder[taxonomicOrder]) {
      speciesByTaxonomicOrder[taxonomicOrder] = {};
    }
    if (!speciesByTaxonomicOrder[taxonomicOrder][code]) {
      speciesByTaxonomicOrder[taxonomicOrder][code] = info;
    }
  });

  const [preConfirmCheckedCodes, setPreConfirmCheckedCodes] =
    useState<SpeciesFilter>(filter);
  const [checkedCodes, setCheckedCodes] = useState<SpeciesFilter>(filter);
  const updateCode = (code: string) => {
    if (checkedCodes === 'all') {
      // if it's currently all codes, we now want to remove this code
      setCheckedCodes(allCodes.filter((c) => c !== code));
    } else if (
      typeof checkedCodes === 'object' &&
      checkedCodes.includes(code)
    ) {
      setCheckedCodes(checkedCodes.filter((c) => c !== code));
    } else {
      setCheckedCodes([...checkedCodes, code]);
    }
  };

  return (
    <PhoneSheet
      className="realtime-panel"
      open={open}
      onToggle={onToggle}
      summary={
        <>
          <strong>
            {filter !== 'all' && allCodes.length === 1
              ? visibleSpeciesWithLocation[allCodes[0]].species.common_name
              : `${allCodes.length} species`}
          </strong>
          {filter === 'all' ? ' reported here' : ' picked from the list'}
        </>
      }
    >
      <div className="checkbox-group">
        <button
          onClick={() =>
            setCheckedCodes(Object.keys(visibleSpeciesWithLocation))
          }
        >
          All
        </button>
        <button onClick={() => setCheckedCodes([])}>None</button>
        <div style={{ flex: 1 }} />
        <button
          disabled={checkedCodes === preConfirmCheckedCodes}
          onClick={() => {
            onUpdateToCheckedCodes(checkedCodes);
            setPreConfirmCheckedCodes(checkedCodes);
          }}
        >
          Confirm
        </button>
        <button
          disabled={checkedCodes === 'all'}
          onClick={() => {
            onUpdateToCheckedCodes('all');
            setCheckedCodes('all');
            setPreConfirmCheckedCodes('all');
          }}
        >
          Reset
        </button>
      </div>
      <div className="desktop-only">
        <h2>
          {allCodes.length} species | {observations} observations
        </h2>
      </div>
      <h3>Species - Observations - Locations</h3>
      <div className="checkbox-scroll-list">
        {Object.entries(speciesByTaxonomicOrder).map(
          ([taxonomicOrder, speciesWithLocation]) => (
            <div key={taxonomicOrder}>
              {Object.entries(speciesWithLocation).map(([code, info]) => (
                <div
                  key={code}
                  style={{
                    display: 'flex',
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 10,
                  }}
                >
                  <input
                    type="checkbox"
                    checked={
                      checkedCodes === 'all' || checkedCodes.includes(code)
                    }
                    id={code}
                    name={code}
                    value={info.species.common_name}
                    onChange={() => {
                      updateCode(code);
                    }}
                  />
                  <label
                    style={{ flex: 1, flexDirection: 'row', display: 'flex' }}
                    htmlFor={code}
                  >
                    <div style={{ flex: 1 }}>
                      {info.species.common_name}{' '}
                      {tags?.[code] && (
                        <span className="species-list-split target-tag">
                          {tags[code]}
                        </span>
                      )}
                    </div>
                    <div>
                      {info.lifers.length} /{' '}
                      {
                        new Set(info.lifers.map((lifer) => lifer.location_id))
                          .size
                      }
                    </div>
                  </label>

                  <button
                    style={{ paddingTop: 0, paddingBottom: 0 }}
                    onClick={() => {
                      setCheckedCodes([code]);
                    }}
                  >
                    Only
                  </button>
                </div>
              ))}
            </div>
          )
        )}
      </div>
    </PhoneSheet>
  );
};
