import React, { useEffect, useRef, useState } from 'react';
import type { ApiError, PlannerExpense, PlannerTask, TaskDeferWeekInput } from './shared';
import { datesForView, localTime, shiftDate } from './calendar';
import { expenseCents, formatCents } from './expense-values';
import type { SourceStatus } from './today-overview';

export function WeeklyReview({ date, tasks, expenses, status, onDateChange, onEditTask, onDefer, onReloadTasks }: {
  date: string; tasks: PlannerTask[]; expenses: PlannerExpense[];
  status: { tasks: SourceStatus; expenses: SourceStatus };
  onDateChange(date: string): void; onEditTask(task: PlannerTask): void;
  onDefer(input: TaskDeferWeekInput): Promise<void>; onReloadTasks(): Promise<void>;
}) {
  const days = datesForView('週', date);
  const weekStart = days[0]!;
  const weekEnd = days[6]!;
  const nextWeek = shiftDate(weekEnd, 1);
  // A scheduled task belongs to its start date, including cross-midnight tasks.
  const scheduled = tasks.filter(task => {
    const start = task.start && localTime(task.start).slice(0, 10);
    return start && start >= weekStart && start < nextWeek;
  }).sort((a, b) => a.start!.localeCompare(b.start!) || a.id.localeCompare(b.id));
  const completed = scheduled.filter(task => task.completed);
  const incomplete = scheduled.filter(task => !task.completed);
  const categories = new Map<string, bigint>();
  for (const expense of expenses) {
    if (expense.date >= weekStart && expense.date < nextWeek) {
      categories.set(expense.category, (categories.get(expense.category) ?? 0n) + expenseCents(expense.amount));
    }
  }
  const total = [...categories.values()].reduce((sum, value) => sum + value, 0n);
  const [selected, setSelected] = useState<string[]>([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [token, setToken] = useState<string>();
  const [confirmed, setConfirmed] = useState(false);
  // An old response must not disclose conflicts for a different week or selection.
  const context = useRef({ weekStart, tasks });
  if (context.current.weekStart !== weekStart || context.current.tasks !== tasks) {
    context.current = { weekStart, tasks };
  }
  useEffect(() => {
    setSelected([]); setToken(undefined); setConfirmed(false);
  }, [weekStart, tasks]);
  useEffect(() => { setError(''); }, [weekStart]);
  function select(id: string, checked: boolean) {
    setSelected(current => checked ? [...current, id] : current.filter(value => value !== id));
    setError(''); setToken(undefined); setConfirmed(false);
  }
  async function defer() {
    if (pending || !selected.length || (token && !confirmed)) return;
    const submitted = context.current;
    setPending(true); setError('');
    try {
      await onDefer({ weekStart, taskIds: selected, ...(token && confirmed ? { confirmOverlap: true, confirmationToken: token } : {}) });
      if (context.current === submitted) { setSelected([]); setToken(undefined); setConfirmed(false); }
    } catch (cause) {
      if (context.current !== submitted) return;
      const failure = cause as Error & { data?: ApiError };
      setError(failure.message); setToken(failure.data?.confirmationToken); setConfirmed(false);
      if (!failure.data?.confirmationToken) {
        setSelected([]);
        // Another session may have completed or moved a selected task.
        try { await onReloadTasks(); }
        catch (reloadFailure) {
          if (context.current === submitted) setError(`${failure.message}；待辦重新載入失敗：${(reloadFailure as Error).message}`);
        }
      }
    } finally { setPending(false); }
  }
  function sourceMessage(value: SourceStatus, name: string) {
    return value !== 'ready' && <p role="status">{name}{value === 'loading' ? '載入中…' : '暫時無法載入'}</p>;
  }
  function taskRows(rows: PlannerTask[], selectable: boolean) {
    return <ul>{rows.map(task => <li key={task.id}>
      <strong>{task.title}</strong><p>{localTime(task.start!).replace('T', ' ')} 至 {localTime(task.end!).replace('T', ' ')}</p>
      {selectable && <label className="confirm"><input type="checkbox" aria-label={`延期 ${task.title}`}
        disabled={pending || status.tasks !== 'ready'} checked={selected.includes(task.id)} onChange={e => select(task.id, e.target.checked)} />延期</label>}
      <button type="button" disabled={pending} aria-label={`編輯每週待辦 ${task.title}`} onClick={() => onEditTask(task)}>編輯</button>
    </li>)}</ul>;
  }
  return <section aria-label="每週回顧" className="weekly-review">
    <h2>每週回顧</h2><p>{weekStart} 至 {weekEnd}（台北時間）</p>
    <div className="calendar-toolbar">
      <button type="button" aria-label="上一週回顧" onClick={() => onDateChange(shiftDate(date, -7))}>上一週</button>
      <button type="button" aria-label="下一週回顧" onClick={() => onDateChange(shiftDate(date, 7))}>下一週</button>
    </div>
    <div className="overview-cards">
      <section role="group" aria-label="已完成待辦"><h3>已完成待辦</h3>
        {status.tasks === 'ready' && <><p>已完成 {completed.length} 項</p>{taskRows(completed, false)}</>}
        {sourceMessage(status.tasks, '待辦')}
      </section>
      <section role="group" aria-label="未完成待辦"><h3>未完成待辦</h3>
        {status.tasks === 'ready' && <><p>未完成 {incomplete.length} 項</p>{taskRows(incomplete, true)}</>}
        {sourceMessage(status.tasks, '待辦')}
        {error && <p role="alert">{error}</p>}
        {token && <label className="confirm"><input type="checkbox" disabled={pending} checked={confirmed}
          onChange={e => setConfirmed(e.target.checked)} />確認允許延期時段重疊</label>}
        <button type="button" disabled={pending || status.tasks !== 'ready' || !selected.length || (!!token && !confirmed)} onClick={() => void defer()}>延至下週</button>
        {pending && <p role="status">延期中…</p>}
      </section>
      <section role="group" aria-label="分類支出"><h3>分類支出</h3>
        {status.expenses === 'ready' && <><ul>{[...categories].sort(([a], [b]) => a.localeCompare(b)).map(([category, amount]) =>
          <li key={category}>{category} <output>{formatCents(amount)}</output></li>)}</ul><p>合計 <output>{formatCents(total)}</output></p></>}
        {sourceMessage(status.expenses, '支出')}
      </section>
    </div>
  </section>;
}
