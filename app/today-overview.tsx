import React, { useMemo } from 'react';
import type { PlannerEvent, PlannerExpense, PlannerTask } from './shared';
import { localTime, toInstant } from './calendar';
import { DueReminders, plannerReminders } from './due-reminders';
import { expenseCents, formatCents } from './expense-values';
import { useOverviewClock } from './overview-clock';

export type SourceStatus = 'loading' | 'ready' | 'error';
const sourceMessage = (status: SourceStatus, name: string) => status === 'ready' ? null
  : <p role="status">{name}{status === 'loading' ? '載入中…' : '暫時無法載入'}</p>;

export function TodayOverview({ events, tasks, expenses, status, onEditEvent, onEditTask, onViewExpenses }: {
  events: PlannerEvent[]; tasks: PlannerTask[]; expenses: PlannerExpense[];
  status: { events: SourceStatus; tasks: SourceStatus; expenses: SourceStatus };
  onEditEvent(event: PlannerEvent): void; onEditTask(task: PlannerTask): void;
  onViewExpenses(date: string): void;
}) {
  const reminders = useMemo(() => plannerReminders(events, tasks), [events, tasks]);
  // At the exact start the event is still eligible (start >= now).
  const boundaries = useMemo(() => [...reminders.map(item => item.at), ...events.map(event => Date.parse(event.start) + 1)], [reminders, events]);
  const now = useOverviewClock(boundaries, true);
  const today = localTime(new Date(now).toISOString()).slice(0, 10);
  const midnight = Date.parse(toInstant(`${today}T00:00`));
  const next = events.filter(event => Date.parse(event.start) >= now)
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start) || a.id.localeCompare(b.id))[0];
  const scheduled = tasks.filter(task => task.start && task.end && Date.parse(task.start) < midnight + 86400_000 && Date.parse(task.end) > midnight)
    .sort((a, b) => Date.parse(a.start!) - Date.parse(b.start!) || a.id.localeCompare(b.id));
  const upcoming = reminders.find(item => item.at > now);
  const total = formatCents(expenses.filter(expense => expense.date === today)
    .reduce((sum, expense) => sum + expenseCents(expense.amount), 0n));
  return <section aria-label="今日總覽" className="today-overview">
    <h2>今日總覽</h2><p>{today}（台北時間）</p>
    <div className="overview-cards">
      <section role="group" aria-label="下一個行程"><h3>下一個行程</h3>
        {next ? <><p>{next.title}</p><p>{localTime(next.start).replace('T', ' ')}</p>
          <button type="button" onClick={() => onEditEvent(next)}>編輯下一個行程</button></> : status.events === 'ready' && <p>尚無接下來的行程</p>}
        {sourceMessage(status.events, '行程')}
      </section>
      <section role="group" aria-label="今日待辦"><h3>今日待辦</h3>
        <ul>{scheduled.map(task => <li key={task.id}><strong>{task.title}</strong>
          <span>{task.completed ? ' 已完成' : ' 未完成'}</span>
          <button type="button" aria-label={`編輯今日待辦 ${task.title}`} onClick={() => onEditTask(task)}>編輯</button>
        </li>)}</ul>{status.tasks === 'ready' && !scheduled.length && <p>今日尚無排程待辦</p>}
        {sourceMessage(status.tasks, '待辦')}
      </section>
      <section role="group" aria-label="即將到期的提醒"><h3>即將到期的提醒</h3>
        {upcoming ? <><p>{upcoming.title}</p><p>{localTime(new Date(upcoming.at).toISOString()).replace('T', ' ')}</p>
          <button type="button" onClick={() => upcoming.event ? onEditEvent(upcoming.event) : onEditTask(upcoming.task)}>編輯即將到期的提醒</button></> : status.events === 'ready' && status.tasks === 'ready' && <p>尚無即將到期的提醒</p>}
        {sourceMessage(status.events, '行程提醒')}{sourceMessage(status.tasks, '待辦提醒')}
      </section>
      <section role="group" aria-label="今日支出"><h3>今日支出</h3>
        {status.expenses === 'ready' ? <p>總額：<output data-testid="today-expense-total">{total}</output></p> : sourceMessage(status.expenses, '支出')}
        <button type="button" onClick={() => onViewExpenses(today)}>查看今日支出</button>
      </section>
    </div>
    <DueReminders events={events} tasks={tasks} now={now} onEditEvent={onEditEvent} onEditTask={onEditTask} />
    {sourceMessage(status.events, '行程到期提醒')}{sourceMessage(status.tasks, '待辦到期提醒')}
  </section>;
}
