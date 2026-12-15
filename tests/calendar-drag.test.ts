import assert from 'node:assert/strict';
import test from 'node:test';
import { canDragEvent, dragEvent } from '../app/calendar-drag.ts';
import type { PlannerEvent } from '../app/shared.ts';

const event: PlannerEvent = Object.freeze({
  id: 'event-1',
  title: 'Late meeting',
  start: '2026-12-31T15:00:00.000Z',
  end: '2026-12-31T15:45:00.000Z',
  reminderAt: '2026-12-31T14:30:00.000Z',
  hidden: true,
});

test('moving across days and midnight shifts both endpoints and the reminder equally', () => {
  assert.deepEqual(dragEvent(event, 'move', 38, 1), {
    ...event,
    start: '2027-01-01T15:45:00.000Z',
    end: '2027-01-01T16:30:00.000Z',
    reminderAt: '2027-01-01T15:15:00.000Z',
  });
});

test('moving rounds half increments away from zero and leaves smaller displacements unchanged', () => {
  assert.equal(dragEvent(event, 'move', 7.5, 0).start, '2026-12-31T15:15:00.000Z');
  assert.equal(dragEvent(event, 'move', -7.5, 0).start, '2026-12-31T14:45:00.000Z');
  assert.equal(dragEvent(event, 'move', 7.49, 0), event);
  assert.equal(dragEvent(event, 'move', -7.49, 0), event);
});

test('resizing changes only the end, ignores days, and allows the end to cross midnight', () => {
  assert.deepEqual(dragEvent(event, 'resize', 22.5, -1), {
    ...event,
    end: '2026-12-31T16:15:00.000Z',
  });
  assert.equal(dragEvent(event, 'resize', 0, 1), event);
});

test('shortening stops at 15 minutes and preserves existing shorter events', () => {
  const minimum = dragEvent(event, 'resize', -90, 0);
  assert.equal(minimum.end, '2026-12-31T15:15:00.000Z');
  assert.equal(dragEvent(minimum, 'resize', -15, 0), minimum);

  const short = { ...event, end: '2026-12-31T15:05:00.000Z' };
  assert.equal(dragEvent(short, 'resize', -15, 0), short);
  assert.equal(dragEvent(short, 'resize', 7, 0), short);
  assert.equal(dragEvent(short, 'resize', 15, 0).end, '2026-12-31T15:20:00.000Z');
});

test('all-day and recurring events keep their original identity', () => {
  const ineligible: PlannerEvent[] = [
    { ...event, allDay: true },
    { ...event, seriesId: 'series-1' },
    { ...event, recurrence: { frequency: 'weekly', weekdays: [4], until: '2027-01-31' } },
  ];
  for (const candidate of ineligible) {
    assert.equal(dragEvent(candidate, 'move', 15, 1), candidate);
    assert.equal(dragEvent(candidate, 'resize', 15, 0), candidate);
  }
});

test('drag eligibility requires ordered endpoints and valid Taipei instants', () => {
  const first = '0000-12-31T16:00:00.000Z';
  const last = '9999-12-31T15:59:59.999Z';
  const beforeFirst = '0000-12-31T15:59:59.999Z';
  const afterLast = '9999-12-31T16:00:00.000Z';
  const boundary = { ...event, start: first, end: last };
  for (const reminderAt of [first, last, null, undefined]) {
    assert.equal(canDragEvent({ ...boundary, reminderAt }), true);
  }

  const invalid: [string, Partial<PlannerEvent>][] = [
    ['equal endpoints', { end: first }],
    ['reversed endpoints', { start: last, end: first }],
    ['invalid start', { start: 'invalid' }],
    ['invalid end', { end: 'invalid' }],
    ['invalid reminder', { reminderAt: 'invalid' }],
    ['start before Taipei year 1', { start: beforeFirst }],
    ['end after Taipei year 9999', { end: afterLast }],
    ['reminder before Taipei year 1', { reminderAt: beforeFirst }],
    ['reminder after Taipei year 9999', { reminderAt: afterLast }],
  ];
  for (const [reason, fields] of invalid) {
    assert.equal(canDragEvent({ ...boundary, ...fields }), false, reason);
  }
});

test('the start, end, and reminder must stay within Taipei years 1 through 9999', () => {
  const first = {
    ...event,
    start: '0000-12-31T16:30:00.000Z',
    end: '0000-12-31T17:15:00.000Z',
    reminderAt: '0000-12-31T16:15:00.000Z',
  };
  assert.equal(dragEvent(first, 'move', -15, 0).reminderAt, '0000-12-31T16:00:00.000Z');
  assert.equal(dragEvent(first, 'move', -30, 0), first);
  const noReminder = { ...first, reminderAt: null };
  assert.equal(dragEvent(noReminder, 'move', -30, 0).start, '0000-12-31T16:00:00.000Z');
  assert.equal(dragEvent(noReminder, 'move', -45, 0), noReminder);

  const last = {
    ...event,
    start: '9999-12-31T14:00:00.000Z',
    end: '9999-12-31T15:45:00.000Z',
    reminderAt: null,
  };
  assert.equal(dragEvent(last, 'resize', 15, 0), last);
  assert.equal(dragEvent(last, 'move', 15, 0), last);
});
