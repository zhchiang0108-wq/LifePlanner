import assert from 'node:assert/strict';
import test from 'node:test';
import { expenseAmount, expenseCents, formatCents, parseExpense } from '../app/expense-values.ts';

test('expense amounts retain exact cents throughout normalization', () => {
  for (const [input, cents, normalized] of [
    ['0.01', 1n, '0.01'],
    ['12', 1_200n, '12.00'],
    ['0012.3', 1_230n, '12.30'],
    ['9999999999999999.99', 999_999_999_999_999_999n, '9999999999999999.99'],
  ] as const) {
    assert.equal(expenseCents(input), cents, input);
    assert.equal(formatCents(cents), normalized, input);
    assert.equal(expenseAmount(input), normalized, input);
  }
  assert.equal(formatCents(0n), '0.00');
});

test('expense amounts must be positive decimal strings within numeric(18,2)', () => {
  for (const value of [
    12, null, '', '0', '0.0', '0.00', '-1.00', '+1.00', ' 1.00', '1 ',
    '.50', '1.', '1.001', '1e2', '0x10', '10000000000000000.00',
  ]) {
    assert.equal(expenseAmount(value), undefined, JSON.stringify(value));
  }
});

test('expense parsing trims category and preserves the date and decimal value', () => {
  assert.deepEqual(parseExpense({ amount: '007.4', category: '  coffee  ', date: '2024-02-29' }), {
    amount: '7.40', category: 'coffee', date: '2024-02-29',
  });
  assert.deepEqual(parseExpense({ amount: '0.01', category: 'x'.repeat(200), date: '0001-01-01' }), {
    amount: '0.01', category: 'x'.repeat(200), date: '0001-01-01',
  });
});

test('expense parsing rejects malformed bodies, categories and civil dates', () => {
  const valid = { amount: '1', category: 'coffee', date: '2026-01-01' };
  const arrayBody = Object.assign([], valid);
  for (const body of [
    null, 'expense', arrayBody, {}, { ...valid, amount: '0' },
    { ...valid, category: 1 }, { ...valid, category: '  ' }, { ...valid, category: 'x'.repeat(201) },
  ]) {
    assert.equal(parseExpense(body), undefined, JSON.stringify(body));
  }
  for (const date of [
    20260101, ['2026-01-01'], '2026-1-01', '2026-001-01', '2026-01-1', '2026-01-001',
    '026-01-01', '02026-01-01', '2026-01-01T00:00:00Z', '0000-01-01',
    '2025-02-29', '2026-04-31', '2026-13-01', '2026-00-01',
  ]) {
    assert.equal(parseExpense({ ...valid, date }), undefined, JSON.stringify(date));
  }
});
