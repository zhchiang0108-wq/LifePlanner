import React, { useMemo } from 'react';
import type { PlannerEvent, PlannerTask } from './shared';
import { useOverviewClock } from './overview-clock';
import { dueReminders, plannerReminders } from './reminder-values';

export { plannerReminders } from './reminder-values';

type EditReminderProps = {
  onEditEvent?(event: PlannerEvent): void; onEditTask?(task: PlannerTask): void;
};

export function DueReminders({ events, tasks, onEditEvent, onEditTask }: {
  events: PlannerEvent[]; tasks: PlannerTask[];
} & EditReminderProps) {
  const reminders = useMemo(() => plannerReminders(events, tasks), [events, tasks]);
  const boundaries = useMemo(() => reminders.map(item => item.at), [reminders]);
  const now = useOverviewClock(boundaries);
  return <DueReminderList reminders={reminders} now={now} onEditEvent={onEditEvent} onEditTask={onEditTask} />;
}

export function DueReminderList({ reminders, now, onEditEvent, onEditTask }: {
  reminders: ReturnType<typeof plannerReminders>; now: number;
} & EditReminderProps) {
  const due = dueReminders(reminders, now);
  return <section className="reminder-list" aria-label="到期提醒"><h2>到期提醒</h2>
    {!due.length && <p>目前沒有到期提醒</p>}
    <ul aria-live="polite">{due.map(item => <li key={item.key}>{item.event && onEditEvent
      ? <button type="button" className="list-event" aria-label={`編輯提醒 ${item.title}`} onClick={() => onEditEvent(item.event)}>{item.title}</button>
      : item.task && onEditTask
        ? <button type="button" className="list-event" aria-label={`編輯提醒 ${item.title}`} onClick={() => onEditTask(item.task)}>{item.title}</button>
        : item.title}</li>)}</ul>
  </section>;
}
