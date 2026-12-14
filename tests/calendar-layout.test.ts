import assert from 'node:assert/strict';
import test from 'node:test';
import { dayLayout } from '../app/calendar-layout.ts';
import type { PlannerEvent } from '../app/shared.ts';

const day = '2026-12-14';
function event(id: string, start: string, end: string): PlannerEvent {
  return { id, title: id, start, end, hidden: false };
}

test('the calendar clips spanning events and excludes events that only touch either day boundary', () => {
  const ending = event('ends-before', '2026-12-13T15:00:00Z', '2026-12-13T16:00:00Z');
  const early = event('early', '2026-12-13T15:30:00Z', '2026-12-13T16:45:00Z');
  const overnight = event('overnight', '2026-12-14T15:30:00Z', '2026-12-14T16:15:00Z');
  const starting = event('starts-after', '2026-12-14T16:00:00Z', '2026-12-14T17:00:00Z');
  const layout = dayLayout([starting, overnight, ending, early], day);
  assert.deepEqual(layout.map(({ event, lane, lanes, minute, duration }) => [event.id, lane, lanes, minute, duration]), [
    ['early', 0, 1, 0, 45],
    ['overnight', 0, 1, 1410, 30],
  ]);
  assert.equal(layout[0].event, early);
  assert.equal(layout[1].event, overnight);
  assert.deepEqual(dayLayout([], day), []);
});

test('the calendar reuses lanes at exclusive ends and gives each connected group one width', () => {
  const long = event('long', '2026-12-14T00:00:00Z', '2026-12-14T03:00:00Z');
  const a = event('A', '2026-12-14T00:00:00Z', '2026-12-14T01:00:00Z');
  const b = event('B', a.start, a.end);
  const c = event('C', a.end, '2026-12-14T02:00:00Z');
  const d = event('D', c.end, long.end);
  const separate = event('separate', long.end, '2026-12-14T04:00:00Z');

  const layout = dayLayout([separate, c, b, long, a, d], day);
  assert.deepEqual(layout.map(({ event, lane, lanes, minute, duration }) => [event.id, lane, lanes, minute, duration]), [
    ['A', 0, 3, 480, 60],
    ['B', 1, 3, 480, 60],
    ['long', 2, 3, 480, 180],
    ['C', 0, 3, 540, 60],
    ['D', 0, 3, 600, 60],
    ['separate', 0, 1, 660, 60],
  ]);
});

test('historical calendar groups keep their own lane widths', () => {
  const first = event('first', '1969-12-30T01:00:00Z', '1969-12-30T02:00:00Z');
  const second = event('second', '1969-12-30T01:30:00Z', '1969-12-30T02:30:00Z');
  const adjacent = event('adjacent', second.end, '1969-12-30T03:00:00Z');
  const layout = dayLayout([second, adjacent, first], '1969-12-30');

  assert.deepEqual(dayLayout([second, first], '1969-12-30').map(item => item.lanes), [2, 2]);

  assert.deepEqual(layout.map(({ event, lane, lanes, minute, duration }) => [event.id, lane, lanes, minute, duration]), [
    ['first', 0, 2, 540, 60],
    ['second', 1, 2, 570, 60],
    ['adjacent', 0, 1, 630, 30],
  ]);
});
