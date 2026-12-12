import test from 'node:test';
import assert from 'node:assert/strict';
import { cairoDate, getDaylightPhase, getCairoSunTimes, DAYLIGHT_TIMEZONE } from '../src/utils/daylight';

test('Cairo Nov 1 sunset matches the published 17:08 time within two minutes', () => {
  const { sunrise, sunset } = getCairoSunTimes(new Date('2026-11-01T15:15:00Z'));
  assert.ok(Math.abs(sunset.getTime() - Date.parse('2026-11-01T15:08:00Z')) < 120000);
  assert.ok(Math.abs(sunrise.getTime() - Date.parse('2026-11-01T04:08:00Z')) < 120000);
  assert.equal(getDaylightPhase(new Date('2026-11-01T15:12:00Z')), 'evening');
});

test('Theme follows sunrise, solar noon and sunset boundaries in winter and summer', () => {
  for (const day of ['2026-01-15', '2026-07-15', '2026-11-01']) {
    const { sunrise, sunset, solarNoon } = getCairoSunTimes(new Date(`${day}T12:00:00Z`));
    assert.equal(getDaylightPhase(new Date(sunrise.getTime()-1)), 'evening');
    assert.equal(getDaylightPhase(sunrise), 'morning');
    assert.equal(getDaylightPhase(new Date(solarNoon.getTime()-1)), 'morning');
    assert.equal(getDaylightPhase(solarNoon), 'afternoon');
    assert.equal(getDaylightPhase(new Date(sunset.getTime()-1)), 'afternoon');
    assert.equal(getDaylightPhase(sunset), 'evening');
  }
});

test('Cairo calendar date rolls over at local midnight, including summer DST', () => {
  assert.equal(getCairoSunTimes(new Date('2026-07-14T21:30:00Z')).key, '2026-07-15');
  assert.equal(getCairoSunTimes(new Date('2026-11-01T22:30:00Z')).key, '2026-11-02');
  const winter = getCairoSunTimes(new Date('2026-11-01T12:00:00Z'));
  const summer = getCairoSunTimes(new Date('2026-07-15T12:00:00Z'));
  const hour = (date: Date) => Number(new Intl.DateTimeFormat('en-GB',{timeZone:DAYLIGHT_TIMEZONE,hour:'2-digit',hourCycle:'h23'}).format(date));
  assert.equal(hour(winter.sunset),17);
  assert.equal(hour(summer.sunset),19);
});

test('Cairo form dates use the Cairo civil day instead of UTC day', () => {
  assert.equal(cairoDate(new Date('2026-11-01T22:30:00Z')), '2026-11-02');
  assert.equal(cairoDate(new Date('2026-07-14T21:30:00Z')), '2026-07-15');
});
