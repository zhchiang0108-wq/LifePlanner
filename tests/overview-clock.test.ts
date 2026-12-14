import assert from 'node:assert/strict';
import test from 'node:test';
import { nextOverviewDelay } from '../app/overview-timing.ts';

test('the overview re-arms for the earliest strictly future boundary', () => {
  const now = 1_001;
  assert.equal(nextOverviewDelay(now, [now + 50, now - 1, now, NaN, now + 1], false), 1);
  assert.equal(nextOverviewDelay(now, [now, now - 1, Infinity], false), undefined);
  assert.equal(nextOverviewDelay(now, [], false), undefined);
});

test('the overview refreshes at Taipei midnight and then schedules the following midnight', () => {
  const midnight = Date.parse('2026-12-31T16:00:00Z');
  assert.equal(nextOverviewDelay(midnight - 2, [midnight - 1], true), 1);
  assert.equal(nextOverviewDelay(midnight - 1, [midnight + 100], true), 1);
  assert.equal(nextOverviewDelay(midnight, [midnight, midnight + 100], true), 100);
  assert.equal(nextOverviewDelay(midnight, [], true), 86_400_000);
});

test('a distant reminder uses the largest safe timeout delay and a nearer one uses its full delay', () => {
  assert.equal(nextOverviewDelay(1, [2_147_483_649], false), 2_147_483_647);
  assert.equal(nextOverviewDelay(1, [2_147_483_639], false), 2_147_483_638);
});
