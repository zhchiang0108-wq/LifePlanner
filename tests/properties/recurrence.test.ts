import assert from 'node:assert/strict';
import test from 'node:test';
import fc from 'fast-check';
import { weeklyOccurrences } from '../../app/recurrence.ts';
import type { EventInput, WeeklyRecurrence } from '../../app/shared.ts';

const runs = {
  numRuns: 150,
  seed: Number(process.env.FC_SEED ?? 20261213),
  ...(process.env.FC_PATH && { path: process.env.FC_PATH }),
};

const weekday = fc.integer({ min: 0, max: 6 });
const series = fc.record({
  anchorWeek: fc.oneof(fc.constantFrom(-2, -1, 0, 1, 1573, 2825), fc.integer({ min: -6000, max: 8000 })),
  anchorWeekday: weekday,
  span: fc.oneof(fc.constantFrom(0, 1, 6, 7, 8), fc.integer({ min: 0, max: 60 })),
  weekdays: fc.uniqueArray(weekday, { minLength: 1, maxLength: 7 }),
  editOffset: fc.integer({ min: 0, max: 90 }),
  clock: fc.oneof(fc.constantFrom('00:00:00.000', '00:00:00.001', '08:00:00.000', '23:59:59.999'),
    fc.tuple(fc.integer({ min: 0, max: 23 }), fc.integer({ min: 0, max: 59 }))
      .map(([hour, minute]) => `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00.000`)),
  duration: fc.oneof(fc.constantFrom(1, 86_400_000, 172_800_000), fc.integer({ min: 1, max: 172_800_000 })),
  reminderOffset: fc.option(fc.integer({ min: -172_800_000, max: 172_800_000 })),
  hide: fc.boolean(),
});

const iso = (epoch: number) => new Date(epoch).toISOString();

test('weekly series schedules each selected Taipei weekday with the edited time, duration and reminder', () => {
  fc.assert(fc.property(series, fc.nat({ max: 60 }), (scenario, cutoffIndex) => {
    const { anchorWeek, anchorWeekday, span, weekdays, editOffset, clock, duration, reminderOffset, hide } = scenario;
    // 1970-01-04 was Sunday. Generate candidate dates by stepping one week for each selected weekday.
    const dateAt = (offset: number) => iso(Date.UTC(1970, 0, 4 + anchorWeek * 7 + offset)).slice(0, 10);
    const startAt = (offset: number) => Date.parse(`${dateAt(offset)}T${clock}+08:00`);
    const until = anchorWeekday + span;
    const recurrence: WeeklyRecurrence = { frequency: 'weekly', weekdays, until: dateAt(until) };
    const editStart = startAt(anchorWeekday + editOffset);
    const occurrence = (start: number): EventInput => ({
      title: 'Weekly series', hidden: hide, recurrence,
      start: iso(start), end: iso(start + duration),
      reminderAt: reminderOffset === null ? null : iso(start + reminderOffset),
    });
    const input = occurrence(editStart);

    const schedule = weekdays.flatMap(weekday => {
      const dates: number[] = [];
      for (let offset = weekday; offset <= until; offset += 7) {
        if (offset >= anchorWeekday) dates.push(startAt(offset));
      }
      return dates;
    }).sort((left, right) => left - right);
    const expected = schedule.map(occurrence);
    const anchor = dateAt(anchorWeekday);
    assert.deepEqual(weeklyOccurrences(input, anchor), expected);

    if (schedule.length > 0) {
      const index = cutoffIndex % schedule.length;
      const cutoff = schedule[index];
      assert.deepEqual(weeklyOccurrences(input, anchor, cutoff), expected.slice(index));
      assert.deepEqual(weeklyOccurrences(input, anchor, cutoff + 1), expected.slice(index + 1));
    }
  }), runs);
});
