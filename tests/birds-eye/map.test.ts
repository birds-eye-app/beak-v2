import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('mapbox-gl', () => ({ default: {} }));
import { localDay } from '../../src/birds-eye/map';

describe('localDay', () => {
  const zone = process.env.TZ;
  beforeEach(() => {
    process.env.TZ = 'America/Mexico_City';
  });
  afterEach(() => {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  });
  it('keeps the day of a bare date west of Greenwich', () => {
    expect(new Date('2024-03-03').getDate()).toBe(2); // the trap
    expect(localDay('2024-03-03')).toMatch(/\b03\b/);
    expect(localDay('2024-03-03')).not.toMatch(/\b02\b/);
  });
  it('ignores the time of a recent sighting', () => {
    expect(localDay('2026-12-16 23:45')).toBe(localDay('2026-12-16'));
  });
});
