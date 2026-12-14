import assert from 'node:assert/strict';
import test from 'node:test';
import fc from 'fast-check';
import { expenseAmount, expenseCents, formatCents, parseExpense } from '../../app/expense-values.ts';

const runs = {
  numRuns: 150,
  seed: Number(process.env.FC_SEED ?? 20261213),
  ...(process.env.FC_PATH && { path: process.env.FC_PATH }),
};

const maxWhole = 9_999_999_999_999_999n;
const wholeAmount = fc.oneof(fc.constantFrom(0n, 1n, 90_071_992_547_409n, 9_007_199_254_740_993n, maxWhole),
  fc.bigInt({ min: 0n, max: maxWhole }));
const fraction = fc.oneof(fc.constant(''), fc.constantFrom('0', '1', '9', '00', '01', '09', '10', '99'),
  fc.integer({ min: 0, max: 99 }).map(value => String(value).padStart(2, '0')));

test('expense normalization preserves exact cents across the supported decimal range', () => {
  fc.assert(fc.property(wholeAmount, fraction, fc.integer({ min: 1, max: 16 }), (whole, fraction, width) => {
    const input = whole.toString().padStart(width, '0') + (fraction ? `.${fraction}` : '');
    const hundredths = fraction.padEnd(2, '0');
    const expectedCents = BigInt(`${whole}${hundredths}`);
    const canonical = `${whole}.${hundredths}`;
    const body = { amount: input, category: '  food  ', date: '2024-02-29' };

    assert.equal(expenseCents(input), expectedCents);
    assert.equal(formatCents(expectedCents), canonical);
    if (expectedCents === 0n) {
      assert.equal(expenseAmount(input), undefined);
      assert.equal(parseExpense(body), undefined);
    } else {
      assert.equal(expenseAmount(input), canonical);
      assert.equal(expenseAmount(canonical), canonical);
      assert.deepEqual(parseExpense(body), { ...body, amount: canonical, category: 'food' });
    }
  }), runs);
});

test('expense normalization rejects signs, excess precision, excess width and non-decimal inputs', () => {
  fc.assert(fc.property(wholeAmount, fc.integer({ min: 100, max: 999 }), (whole, fraction) => {
    const inputs = [`-${whole}.01`, `+${whole}.01`, ` ${whole}.01`, `${whole}.01 `,
      `${whole}.${fraction}`, `${whole}`.padStart(17, '0'), `${whole}e0`, Number(whole)];

    for (const amount of inputs) {
      assert.equal(expenseAmount(amount), undefined, String(amount));
      assert.equal(parseExpense({ amount, category: 'food', date: '2024-02-29' }), undefined);
    }
  }), runs);
});
