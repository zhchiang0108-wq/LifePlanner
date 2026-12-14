import assert from 'node:assert/strict';
import test from 'node:test';
import { dueReminders, plannerReminders } from '../app/reminder-values.ts';
import type { PlannerEvent, PlannerTask } from '../app/shared.ts';

const at = Date.parse('2026-12-14T03:45:00+08:00');
const reminderAt = new Date(at).toISOString();

test('reminders keep their event or task and sort by time, then by key for simultaneous reminders', () => {
  const event: PlannerEvent = {
    id: 'same-id', title: 'Event', reminderAt,
    start: '2026-12-14T04:00:00+08:00', end: '2026-12-14T04:30:00+08:00', hidden: true,
  };
  const task: PlannerTask = { id: 'same-id', title: 'Task', start: null, end: null, completed: true, reminderAt };
  const earlier = { ...task, id: 'Z', title: 'Earlier', reminderAt: new Date(at - 1).toISOString() };
  const later = { ...event, id: 'A', title: 'Later', reminderAt: new Date(at + 1).toISOString() };

  const reminders = plannerReminders(
    [later, event, { ...event, id: 'no-reminder', reminderAt: null }],
    [task, earlier, { ...task, id: 'no-reminder', reminderAt: undefined }],
  );
  assert.deepEqual(reminders, [
    { key: 'task-Z', title: 'Earlier', at: at - 1, event: undefined, task: earlier },
    { key: 'event-same-id', title: 'Event', at, event, task: undefined },
    { key: 'task-same-id', title: 'Task', at, event: undefined, task },
    { key: 'event-A', title: 'Later', at: at + 1, event: later, task: undefined },
  ]);
  assert.deepEqual(dueReminders(reminders, at - 2), []);
  assert.deepEqual(dueReminders(reminders, at - 1), reminders.slice(0, 1));
  assert.deepEqual(dueReminders(reminders, at), reminders.slice(0, 3));
  assert.deepEqual(dueReminders(reminders, at + 1), reminders);
  assert.deepEqual(plannerReminders([], []), []);
});

test('simultaneous reminders sort by persisted key even when input order is reversed', () => {
  const laterKey: PlannerTask = { id: 'Z', title: 'Task Z', start: null, end: null, completed: false, reminderAt };
  const earlierKey = { ...laterKey, id: 'A', title: 'Task A' };
  assert.deepEqual(plannerReminders([], [laterKey, earlierKey]).map(item => item.key), ['task-A', 'task-Z']);
});
