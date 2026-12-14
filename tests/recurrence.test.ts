import assert from 'node:assert/strict';
import test from 'node:test';
import { InvalidRecurrence, taipeiDate, validRecurrence, weeklyOccurrences } from '../app/recurrence.ts';
import type { EventInput } from '../app/shared.ts';

const recurrence = { frequency: 'weekly', weekdays: [1, 3, 5], until: '2026-01-09' } as const;
const event: EventInput = {
  title: 'Weekly check-in',
  start: '2026-01-04T16:15:00.000Z',
  end: '2026-01-04T17:00:00.000Z',
  reminderAt: '2026-01-04T15:55:00.000Z',
  recurrence: { ...recurrence, weekdays: [...recurrence.weekdays] },
};

test('the Taipei calendar date changes at 16:00 UTC', () => {
  assert.equal(taipeiDate('2026-01-04T15:59:59.999Z'), '2026-01-04');
  assert.equal(taipeiDate('2026-01-04T16:00:00.000Z'), '2026-01-05');
});

test('weekly recurrence requires distinct weekdays and a civil end date', () => {
  assert.equal(validRecurrence(recurrence), true);
  assert.equal(validRecurrence({ ...recurrence, weekdays: [0, 1, 2, 3, 4, 5, 6], until: '2024-02-29' }), true);
  assert.equal(validRecurrence({ ...recurrence, weekdays: [6], until: '2026-01-03' }), true);
  for (const value of [
    null, false, Object.assign([], recurrence),
    { ...recurrence, frequency: 'daily' },
    ...[undefined, '1', [], [0, 0], [-1], [7], [1.5], ['1'], [1, 7]].map(weekdays => ({ ...recurrence, weekdays })),
    ...[null, { toString: '2026-01-09' }, '2026-1-09', '2026-001-09', '026-01-09', '02026-01-09', '2026-01-9',
      '2026-01-009', '2025-02-29', '2026-02-30', '2026-13-01'].map(until => ({ ...recurrence, until })),
  ]) {
    assert.equal(validRecurrence(value), false, JSON.stringify(value));
  }
});

test('weekly occurrences use Taipei weekdays and retain duration and reminder offsets', () => {
  assert.deepEqual(weeklyOccurrences(event, '2026-01-05'), [
    event,
    { ...event, start: '2026-01-06T16:15:00.000Z', end: '2026-01-06T17:00:00.000Z', reminderAt: '2026-01-06T15:55:00.000Z' },
    { ...event, start: '2026-01-08T16:15:00.000Z', end: '2026-01-08T17:00:00.000Z', reminderAt: '2026-01-08T15:55:00.000Z' },
  ]);
});

test('editing a series keeps the anchor and includes the occurrence at the cutoff', () => {
  const shifted = { ...event, start: '2026-01-08T16:15:00.000Z', end: '2026-01-08T17:00:00.000Z', reminderAt: null };
  assert.deepEqual(weeklyOccurrences(shifted, '2026-01-05', Date.parse('2026-01-06T16:15:00.000Z')), [
    { ...shifted, start: '2026-01-06T16:15:00.000Z', end: '2026-01-06T17:00:00.000Z' },
    shifted,
  ]);
  assert.deepEqual(weeklyOccurrences(shifted, '2026-01-05', Date.parse(shifted.start) + 1), []);
});

test('weekly occurrences retain wall-clock time before the Unix epoch', () => {
  const input: EventInput = {
    ...event, start: '1969-12-27T17:00:00.000Z', end: '1969-12-27T18:00:00.000Z',
    reminderAt: undefined, recurrence: { frequency: 'weekly', weekdays: [0], until: '1969-12-28' },
  };
  assert.deepEqual(weeklyOccurrences(input, '1969-12-28'), [{ ...input, reminderAt: null }]);
});

test('weekly occurrences enforce the date and occurrence limits', () => {
  const allWeekdays = [0, 1, 2, 3, 4, 5, 6];
  const anchor = '2026-01-05';
  const endDate = (days: number) => new Date(Date.parse(anchor) + days * 86_400_000).toISOString().slice(0, 10);
  const range = (weekdays: number[], delta: number): EventInput => ({
    ...event, recurrence: { frequency: 'weekly', weekdays, until: endDate(delta) },
  });
  assert.equal(weeklyOccurrences(range([1], 0), anchor).length, 1);
  assert.equal(weeklyOccurrences(range([1], 3_660), anchor).length, 523);
  assert.equal(weeklyOccurrences(range(allWeekdays, 999), anchor).length, 1_000);
  assert.throws(() => weeklyOccurrences(range([1], -1), anchor), InvalidRecurrence);
  assert.throws(() => weeklyOccurrences(range([1], 3_661), anchor), {
    constructor: InvalidRecurrence,
    message: '每週重複範圍最多十年',
  });
  assert.throws(() => weeklyOccurrences(range(allWeekdays, 1_000), anchor), {
    constructor: InvalidRecurrence,
    message: '每個系列最多一千次',
  });
});
