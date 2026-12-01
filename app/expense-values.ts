import type { ExpenseInput } from './shared';

// Decimal strings stay exact from input through PostgreSQL and the UI. The
// database's numeric(18,2) permits at most sixteen digits before the point.
export function expenseAmount(value: unknown): string | undefined {
  if (typeof value !== 'string' || !/^\d{1,16}(?:\.\d{1,2})?$/.test(value)) return;
  const [whole, fraction = ''] = value.split('.');
  const cents = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
  if (cents <= 0n) return;
  return formatCents(cents);
}
export function formatCents(cents: bigint): string {
  return (cents / 100n).toString() + '.' + (cents % 100n).toString().padStart(2, '0');
}
export function expenseCents(amount: string): bigint {
  const [whole, fraction] = amount.split('.');
  return BigInt(whole) * 100n + BigInt(fraction);
}
export function parseExpense(body: unknown): ExpenseInput | undefined {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return;
  const { amount, category, date } = body as Record<string, unknown>;
  const normalized = expenseAmount(amount);
  if (!normalized || typeof category !== 'string' || !category.trim() || category.length > 200) return;
  if (typeof date !== 'string' || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(date) || date.startsWith('0000-')) return;
  const parsed = new Date(date + 'T00:00:00Z');
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) return;
  return { amount: normalized, category: category.trim(), date };
}
