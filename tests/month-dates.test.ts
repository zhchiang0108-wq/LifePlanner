import assert from 'node:assert/strict';
import test from 'node:test';
import { isCalendarDate, monthDates, monthItemsByDate, shiftMonth } from '../app/month-dates.ts';
import { shiftDate } from '../app/calendar-dates.ts';
import type { PlannerEvent, PlannerTask } from '../app/shared.ts';

function event(id: string, start: string, end: string, options: Partial<PlannerEvent> = {}): PlannerEvent {
  return { id, title: id, start, end, hidden: false, ...options };
}

function task(id: string, start: string | null, end: string | null, completed = false): PlannerTask {
  return { id, title: id, start, end, completed };
}

test('the month grid covers four to six complete Monday-first weeks', () => {
  const february = monthDates('2021-02-28');
  assert.equal(february.length, 28);
  assert.equal(february[0], '2021-02-01');
  assert.equal(february.at(-1), '2021-02-28');

  const december = monthDates('2024-12-15');
  assert.equal(december.length, 42);
  assert.deepEqual(december.slice(0, 7), [
    '2024-11-25', '2024-11-26', '2024-11-27', '2024-11-28', '2024-11-29', '2024-11-30', '2024-12-01',
  ]);
  assert.deepEqual(december.slice(-7), [
    '2024-12-30', '2024-12-31', '2025-01-01', '2025-01-02', '2025-01-03', '2025-01-04', '2025-01-05',
  ]);
  assert.equal(new Set(december).size, 42);

  const leapMonth = monthDates('2024-02-29');
  assert.equal(leapMonth.length, 35);
  assert.deepEqual(leapMonth.slice(-4), ['2024-02-29', '2024-03-01', '2024-03-02', '2024-03-03']);
});

test('month navigation clamps short months and recovers the intended day across a year boundary', () => {
  assert.equal(shiftMonth('2024-01-31', 1), '2024-02-29');
  assert.equal(shiftMonth('2023-01-31', 1), '2023-02-28');
  assert.equal(shiftMonth('2024-02-29', 1, 31), '2024-03-31');
  assert.equal(shiftMonth('2024-01-31', -1), '2023-12-31');
  assert.equal(shiftMonth('2024-12-30', 1), '2025-01-30');
});

test('calendar dates and month navigation respect the four-digit year boundaries', () => {
  for (const date of ['0001-01-01', '2024-02-29', '9999-12-31']) assert.equal(isCalendarDate(date), true);
  for (const date of ['', '0000-12-31', '2023-02-29', '2024-04-31', '2024-2-01', '2024-00-01', '+010000-01-01']) {
    assert.equal(isCalendarDate(date), false);
  }
  assert.equal(shiftMonth('0001-01-15', -1), '0001-01-15');
  assert.equal(shiftMonth('9999-12-31', 1), '9999-12-31');
  assert.equal(shiftMonth('0099-12-31', 1), '0100-01-31');
  assert.equal(monthDates('0001-01-01')[0], '0001-01-01');
  assert.deepEqual(monthDates('9999-12-31').slice(-3), ['9999-12-31', '+010000-01-01', '+010000-01-02']);
  assert.deepEqual(monthItemsByDate([], [], ['+010000-01-01']), new Map());
  assert.equal(shiftDate('9999-12-31', 1), '+010000-01-01');
  assert.equal(shiftDate('+010000-01-01', -1), '9999-12-31');
});

test('events and scheduled tasks continue through Taipei midnight and exclude their end boundary', () => {
  const ending = event('ends-midnight', '2026-12-31T15:00:00Z', '2026-12-31T16:00:00Z');
  const continuing = event('overnight-event', '2026-12-31T15:59:59.999Z', '2027-01-01T16:00:00Z');
  const starts = event('starts-midnight', '2026-12-31T16:00:00Z', '2026-12-31T16:15:00Z');
  const spansTwoDays = task('overnight-task', '2027-01-01T15:00:00Z', '2027-01-01T17:00:00Z', true);
  const unscheduled = task('no-schedule', null, null);
  const events = [ending, continuing, starts];
  const tasks = [unscheduled, spansTwoDays];

  const byDate = monthItemsByDate(events, tasks, monthDates('2027-01-01'));
  assert.deepEqual(byDate.get('2027-01-01'), [
    { kind: 'event', item: continuing, continued: true },
    { kind: 'event', item: starts, continued: false },
    { kind: 'task', item: spansTwoDays, continued: false },
  ]);
  assert.deepEqual(byDate.get('2027-01-02'), [
    { kind: 'task', item: spansTwoDays, continued: true },
  ]);
});

test('month items use the agenda ordering across event and task types', () => {
  const allDay = event('all-day', '2026-12-31T16:00:00Z', '2027-01-01T16:00:00Z', { allDay: true });
  const early = task('early', '2026-12-31T15:00:00Z', '2026-12-31T16:30:00Z');
  const laterEnd = event('later-end', '2027-01-01T00:30:00Z', '2027-01-01T02:00:00Z');
  const a = task('a', '2027-01-01T08:30:00+08:00', '2027-01-01T09:00:00+08:00');
  const b = event('b', '2027-01-01T00:30:00Z', '2027-01-01T01:00:00Z');

  const events = [laterEnd, b, allDay];
  const tasks = [a, early];
  const ids = [allDay.id, early.id, a.id, b.id, laterEnd.id];
  const day = '2027-01-01';
  const dates = monthDates(day);
  const byDate = monthItemsByDate(events, tasks, dates);
  const reversed = monthItemsByDate(events.toReversed(), tasks.toReversed(), dates);
  assert.deepEqual(byDate.get(day)?.map(({ item }) => item.id), ids);
  assert.deepEqual(reversed.get(day)?.map(({ item }) => item.id), ids);
});

test('month item buckets clip long ranges and ignore endpoints without a schedule', () => {
  const dates = monthDates('2027-02-07');
  const spanning = event('entire-grid', '2027-01-31T15:00:00Z', '2027-03-01T17:00:00Z');
  const noIntersection = event('after-grid', '2027-02-28T16:00:00Z', '2027-03-01T00:00:00Z');
  const invalid = event('invalid-date', 'invalid', spanning.end);
  const empty = event('empty-range', '2027-02-12T00:00:00Z', '2027-02-12T00:00:00Z');
  const incomplete = task('incomplete', spanning.start, null);
  const events = [spanning, noIntersection, invalid, empty];

  assert.deepEqual(monthItemsByDate(events, [incomplete], []), new Map());
  const byDate = monthItemsByDate(events, [incomplete], dates);
  assert.deepEqual([...byDate.keys()], dates);
  for (const rows of byDate.values()) {
    assert.deepEqual(rows, [{ kind: 'event', item: spanning, continued: true }]);
  }
});
