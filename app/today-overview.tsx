import React, { useMemo } from 'react';
import type { PlannerEvent, PlannerExpense, PlannerTask } from './shared';
import { localTime, toInstant } from './calendar';
import { DueReminderList, plannerReminders } from './due-reminders';
import { expenseCents, formatCents } from './expense-values';
import { useOverviewClock } from './overview-clock';
import { PlannerIcon, PlannerLandscape } from './planner-art';
import { sourceMessage, type SourceStatus } from './source-status';

const taipeiDate = new Intl.DateTimeFormat('zh-TW', {
  year: 'numeric', month: 'long', day: 'numeric', weekday: 'long', timeZone: 'Asia/Taipei',
});

export function TodayOverview({ events, tasks, expenses, status, onEditEvent, onEditTask, onViewExpenses, onQuickAdd }: {
  events: PlannerEvent[]; tasks: PlannerTask[]; expenses: PlannerExpense[];
  status: { events: SourceStatus; tasks: SourceStatus; expenses: SourceStatus };
  onEditEvent(event: PlannerEvent): void; onEditTask(task: PlannerTask): void;
  onViewExpenses(date: string): void;
  onQuickAdd?(kind: 'expense' | 'task' | 'event'): void;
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
  return <section id="today" aria-label="今日總覽" className="today-overview dashboard-section">
    <div className="planner-hero">
      <div className="planner-hero-copy">
        <time className="planner-date" dateTime={today}>{taipeiDate.format(now)}・台北時間</time>
        <h1 tabIndex={-1}>今日總覽</h1>
        {onQuickAdd && <section aria-label="快速新增" className="quick-add">
          <h2>快速新增</h2>
          <div className="quick-add-actions">
            <button type="button" onClick={() => onQuickAdd('event')}><PlannerIcon name="event" />新增行程</button>
            <button type="button" onClick={() => onQuickAdd('task')}><PlannerIcon name="task" />新增待辦</button>
            <button type="button" onClick={() => onQuickAdd('expense')}><PlannerIcon name="expense" />記支出</button>
          </div>
        </section>}
      </div>
      <PlannerLandscape className="planner-hero-art" />
    </div>
    <div className="overview-cards today-metrics">
      <section className="metric-card" data-tone="forest" role="group" aria-label="下一個行程">
        <div className="metric-card-heading"><PlannerIcon name="event" className="metric-icon" /><h3>下一個行程</h3></div>
        {next ? <><p className="metric-value">{next.title}</p>
          <time className="metric-detail" dateTime={next.start}>{localTime(next.start).replace('T', ' ')}</time>
          <button type="button" onClick={() => onEditEvent(next)}>編輯下一個行程</button></> :
          status.events === 'ready' && <p className="metric-empty">尚無接下來的行程</p>}
        {sourceMessage(status.events, '行程')}
      </section>
      <section className="metric-card" data-tone="blue" role="group" aria-label="今日待辦">
        <div className="metric-card-heading"><PlannerIcon name="task" className="metric-icon" /><h3>今日待辦</h3></div>
        {scheduled.length > 0 && <ul>{scheduled.map(task => <li key={task.id}>
          <strong>{task.title}</strong><span className="metric-detail">{task.completed ? ' 已完成' : ' 未完成'}</span>
          <button type="button" aria-label={`編輯今日待辦 ${task.title}`} onClick={() => onEditTask(task)}>編輯</button>
        </li>)}</ul>}
        {status.tasks === 'ready' && !scheduled.length && <p className="metric-empty">今日尚無排程待辦</p>}
        {sourceMessage(status.tasks, '待辦')}
      </section>
      <section className="metric-card" data-tone="amber" role="group" aria-label="即將到期的提醒">
        <div className="metric-card-heading"><PlannerIcon name="reminder" className="metric-icon" /><h3>即將到期的提醒</h3></div>
        {upcoming ? <><p className="metric-value">{upcoming.title}</p>
          <time className="metric-detail" dateTime={new Date(upcoming.at).toISOString()}>{localTime(new Date(upcoming.at).toISOString()).replace('T', ' ')}</time>
          <button type="button" onClick={() => upcoming.event ? onEditEvent(upcoming.event) : onEditTask(upcoming.task)}>編輯即將到期的提醒</button></> :
          status.events === 'ready' && status.tasks === 'ready' && <p className="metric-empty">尚無即將到期的提醒</p>}
        {sourceMessage(status.events, '行程提醒')}{sourceMessage(status.tasks, '待辦提醒')}
      </section>
      <section className="metric-card" data-tone="plum" role="group" aria-label="今日支出">
        <div className="metric-card-heading"><PlannerIcon name="expense" className="metric-icon" /><h3>今日支出</h3></div>
        {status.expenses === 'ready' ? <p className="metric-value"><output data-testid="today-expense-total">{total}</output> <span className="metric-detail">元</span></p> : sourceMessage(status.expenses, '支出')}
        <button type="button" onClick={() => onViewExpenses(today)}>查看今日支出</button>
      </section>
    </div>
    <DueReminderList reminders={reminders} now={now} onEditEvent={onEditEvent} onEditTask={onEditTask} />
    {sourceMessage(status.events, '行程到期提醒')}{sourceMessage(status.tasks, '待辦到期提醒')}
  </section>;
}
