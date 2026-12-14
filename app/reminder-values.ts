import type { PlannerEvent, PlannerTask } from './shared.ts';

export function plannerReminders(events: PlannerEvent[], tasks: PlannerTask[]) {
  return [
    ...events.flatMap(event => event.reminderAt ? [{ key: `event-${event.id}`, title: event.title, at: Date.parse(event.reminderAt), event, task: undefined }] : []),
    ...tasks.flatMap(task => task.reminderAt ? [{ key: `task-${task.id}`, title: task.title, at: Date.parse(task.reminderAt), event: undefined, task }] : []),
  ].sort((a, b) => a.at - b.at || a.key.localeCompare(b.key));
}

export function dueReminders(reminders: ReturnType<typeof plannerReminders>, now: number) {
  return reminders.filter(item => item.at <= now);
}
