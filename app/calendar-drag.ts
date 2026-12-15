import type { PlannerEvent } from './shared.ts';

const quarterHour = 15 * 60_000;
const day = 24 * 60 * 60_000;
const firstInstant = Date.parse('0001-01-01T00:00:00+08:00');
const afterLastInstant = Date.parse('+010000-01-01T00:00:00+08:00');

function inCalendar(instant: number): boolean {
  return instant >= firstInstant && instant < afterLastInstant;
}

export function canDragEvent(event: PlannerEvent): boolean {
  if (event.allDay || event.seriesId || event.recurrence) return false;
  const start = Date.parse(event.start);
  const end = Date.parse(event.end);
  return start < end && inCalendar(start) && inCalendar(end) &&
    (event.reminderAt == null || inCalendar(Date.parse(event.reminderAt)));
}

export function dragEvent(event: PlannerEvent, mode: 'move' | 'resize', minutes: number, days: number): PlannerEvent {
  if (!canDragEvent(event)) return event;

  const vertical = Math.sign(minutes) * Math.round(Math.abs(minutes) / 15) * quarterHour;
  const shift = mode === 'move' ? vertical + days * day : vertical;
  if (shift === 0) return event;

  const start = Date.parse(event.start);
  const end = Date.parse(event.end);
  if (mode === 'resize') {
    const minimumEnd = Math.min(end, start + quarterHour);
    const nextEnd = Math.max(minimumEnd, end + shift);
    if (nextEnd === end || !inCalendar(nextEnd)) return event;
    return { ...event, end: new Date(nextEnd).toISOString() };
  }

  const nextStart = start + shift;
  const nextEnd = end + shift;
  if (!inCalendar(nextStart) || !inCalendar(nextEnd)) return event;
  const moved = { ...event, start: new Date(nextStart).toISOString(), end: new Date(nextEnd).toISOString() };
  if (event.reminderAt == null) return moved;
  const nextReminder = Date.parse(event.reminderAt) + shift;
  return inCalendar(nextReminder) ? { ...moved, reminderAt: new Date(nextReminder).toISOString() } : event;
}
