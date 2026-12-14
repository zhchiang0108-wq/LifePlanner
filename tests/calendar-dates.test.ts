import assert from 'node:assert/strict';
import test from 'node:test';
import { datesForView, localTime, shiftDate, toInstant } from '../app/calendar-dates.ts';

test('calendar editor converts instants and minute-precision Taipei wall time', () => {
  assert.equal(localTime('2026-12-31T15:59:59.999Z'), '2026-12-31T23:59');
  assert.equal(localTime('2026-12-31T16:21:13.123Z'), '2027-01-01T00:21');
  assert.equal(toInstant('2027-01-01T00:21'), '2026-12-31T16:21:00.000Z');
});

test('calendar date shifts preserve civil dates over leap days and year boundaries', () => {
  assert.equal(shiftDate('2024-03-01', -1), '2024-02-29');
  assert.equal(shiftDate('2026-12-30', 3), '2027-01-02');
  assert.equal(shiftDate('2027-01-02', 0), '2027-01-02');
});

test('a single-day view preserves its selected date and a week starts on Monday', () => {
  const week = ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03'];
  assert.deepEqual(datesForView('日', '2027-01-03'), ['2027-01-03']);
  assert.deepEqual(datesForView('週', '2027-01-03'), week);
  assert.deepEqual(datesForView('週', '2026-12-28'), week);
});
