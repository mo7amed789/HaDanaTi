import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateProratedFee, countWorkingDays, isWorkingDay } from '../worker/working-calendar';

test('default nursery calendar is Sunday through Thursday', () => {
  assert.equal(isWorkingDay('2026-12-11'), false); // Friday
  assert.equal(isWorkingDay('2026-12-12'), false); // Saturday
  assert.equal(isWorkingDay('2026-12-13'), true); // Sunday
});

test('holidays are excluded from working-day calculations', () => {
  assert.equal(countWorkingDays('2026-12-13', '2026-12-17', { holidays: ['2026-12-15'] }), 4);
});

test('mid-month fee is prorated by remaining working days', () => {
  assert.equal(calculateProratedFee(10000, '2026-12-15', '2026-12-01', '2026-12-31'), 5652);
});
