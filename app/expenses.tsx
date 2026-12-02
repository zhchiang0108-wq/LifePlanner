import React, { useEffect, useState, type FormEvent } from 'react';
import type { ExpenseInput, PlannerExpense } from './shared';
import { datesForView } from './calendar';
import { expenseCents, formatCents, parseExpense } from './expense-values';

type Request = <T>(path: string, method?: string, body?: unknown) => Promise<T>;
export function Expenses({ date, request, quickAdd }: {
  date: string; request: Request; quickAdd?: { date: string; version: number };
}) {
  const [expenses, setExpenses] = useState<PlannerExpense[]>([]);
  // The editor date is independent of navigation; browsing another day must not
  // silently move an expense that the user has already started entering.
  const [draft, setDraft] = useState<ExpenseInput>(() => ({ amount: '', category: '', date }));
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!quickAdd) return;
    // Explicit quick entry follows the selected date only before typing starts.
    setDraft(current => current.amount || current.category ? current : { ...current, date: quickAdd.date });
  }, [quickAdd]);
  useEffect(() => {
    let active = true;
    void request<PlannerExpense[]>('/api/expenses').then(rows => {
      if (active) { setExpenses(rows); setLoaded(true); }
    }).catch((e: Error) => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [request]);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!loaded || saving) return;
    setError('');
    const input = parseExpense(draft);
    if (!input) { setError('請輸入正數金額（最多兩位小數）、支出類別及有效日期'); return; }
    setSaving(true);
    try {
      const saved = await request<PlannerExpense>('/api/expenses', 'POST', input);
      setExpenses(current => [...current, saved]);
      setDraft(current => ({ ...current, amount: '', category: '' }));
    } catch (e) { setError((e as Error).message); }
    finally { setSaving(false); }
  }
  const day = expenses.filter(expense => expense.date === date);
  const week = new Set(datesForView('週', date));
  const total = (rows: PlannerExpense[]) => formatCents(rows.reduce((sum, expense) => sum + expenseCents(expense.amount), 0n));
  return <>
    <section aria-label="記錄支出"><h2>記錄支出</h2>
      {error && <p role="alert">{error}</p>}
      <form onSubmit={save}>
        <fieldset disabled={saving}>
          <legend>新增支出</legend>
          <label>支出金額<input id="expense-quick-field" name="expenseAmount" type="text" inputMode="decimal" required maxLength={19} value={draft.amount} onChange={e => setDraft(current => ({ ...current, amount: e.target.value }))} /></label>
          <label>支出類別<input name="expenseCategory" required maxLength={200} value={draft.category} onChange={e => setDraft(current => ({ ...current, category: e.target.value }))} /></label>
          <label>支出日期<input name="expenseDate" type="date" required value={draft.date} onChange={e => setDraft(current => ({ ...current, date: e.target.value }))} /></label>
          <button disabled={!loaded || saving}>儲存支出</button>
        </fieldset>
      </form>
    </section>
    <section aria-label="支出清單"><h2>支出清單</h2><p>{date}</p>
      <ul>{day.map(expense => <li key={expense.id}>{expense.amount} — {expense.category} — {expense.date}</li>)}</ul>
      {loaded && !day.length && <p>當日尚無支出</p>}
    </section>
    <section aria-label="支出統計"><h2>支出統計</h2>
      <p>當日總額：<output data-testid="expense-day-total">{total(day)}</output></p>
      <p>本週總額：<output data-testid="expense-week-total">{total(expenses.filter(expense => week.has(expense.date)))}</output></p>
    </section>
  </>;
}
