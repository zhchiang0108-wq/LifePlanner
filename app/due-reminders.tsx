import React, { useMemo } from 'react';
import type { PlannerEvent, PlannerTask } from './shared';
import { useOverviewClock } from './overview-clock';

export function plannerReminders(events: PlannerEvent[], tasks: PlannerTask[]) {
  return [
    ...events.flatMap(event => event.reminderAt ? [{ key: `event-${event.id}`, title: event.title, at: Date.parse(event.reminderAt), event, task: undefined }] : []),
    ...tasks.flatMap(task => task.reminderAt ? [{ key: `task-${task.id}`, title: task.title, at: Date.parse(task.reminderAt), event: undefined, task }] : []),
  ].sort((a, b) => a.at - b.at || a.key.localeCompare(b.key));
}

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
  const due = reminders.filter(item => item.at <= now);
  return <section className="reminder-list" aria-label="到期提醒"><h2>到期提醒</h2>
    {!due.length && <p>目前沒有到期提醒</p>}
    <ul aria-live="polite">{due.map(item => <li key={item.key}>{item.event && onEditEvent
      ? <button type="button" className="list-event" aria-label={`編輯提醒 ${item.title}`} onClick={() => onEditEvent(item.event)}>{item.title}</button>
      : item.task && onEditTask
        ? <button type="button" className="list-event" aria-label={`編輯提醒 ${item.title}`} onClick={() => onEditTask(item.task)}>{item.title}</button>
        : item.title}</li>)}</ul>
  </section>;
}
