import assert from 'node:assert/strict';
import test from 'node:test';
import { checkCoverage } from '../../scripts/coverage-gate.mjs';

const passing = {
  lines: { covered: 19, total: 20 },
  branches: { covered: 9, total: 10 },
};

test('coverage gate accepts exact thresholds and higher coverage', () => {
  assert.doesNotThrow(() => checkCoverage(passing));
  assert.doesNotThrow(() => checkCoverage({
    lines: { covered: 96, total: 100, pct: 0 },
    branches: { covered: 91, total: 100, pct: 0 },
  }));
});

test('coverage gate rejects line coverage that rounds to 95 percent', () => {
  assert.throws(() => checkCoverage({
    ...passing,
    lines: { covered: 94_999, total: 100_000, pct: 95 },
  }));
});

test('coverage gate rejects branch coverage that rounds to 90 percent', () => {
  assert.throws(() => checkCoverage({
    ...passing,
    branches: { covered: 89_999, total: 100_000, pct: 90 },
  }));
});

test('coverage gate compares large safe counts without rounding the ratio or cross products', () => {
  const total = Number.MAX_SAFE_INTEGER;
  assert.throws(() => checkCoverage({ ...passing, lines: { covered: 8_556_839_292_003_941, total } }));
  assert.throws(() => checkCoverage({ ...passing, branches: { covered: 8_106_479_329_266_891, total } }));
});

test('coverage gate requires both coverage metrics', () => {
  for (const summary of [undefined, null, {}, { lines: passing.lines }, { branches: passing.branches }]) {
    assert.throws(() => checkCoverage(summary));
  }
});

test('coverage gate rejects zero samples and malformed counts for either metric', () => {
  const invalid = {
    'zero samples': { covered: 0, total: 0 },
    'missing covered count': { total: 100 },
    'missing total count': { covered: 100 },
    'negative covered count': { covered: -1, total: 100 },
    'negative total count': { covered: 100, total: -1 },
    'more hits than samples': { covered: 101, total: 100 },
    'fractional covered count': { covered: 99.5, total: 100 },
    'fractional total count': { covered: 99, total: 100.5 },
    'string covered count': { covered: '100', total: 100 },
    'string total count': { covered: 100, total: '100' },
    'NaN count': { covered: NaN, total: 100 },
    'infinite count': { covered: Infinity, total: Infinity },
  };

  for (const metric of ['lines', 'branches']) {
    for (const [name, counts] of Object.entries(invalid)) {
      assert.throws(() => checkCoverage({ ...passing, [metric]: counts }), `${metric} accepted ${name}`);
    }
  }
});
