import { shiftDate, toInstant } from './calendar-dates.ts';
import type { PlannerEvent, PlannerTask } from './shared.ts';

export type MonthItem =
  | { kind: 'event'; item: PlannerEvent; continued: boolean }
  | { kind: 'task'; item: PlannerTask; continued: boolean };

export function isCalendarDate(date: string): boolean {
  if (!/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = new Date(`${date}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
}

export function shiftMonth(date: string, months: number, preferredDay = Number(date.slice(8, 10))): string {
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7)) - 1;
  const target = Math.max(12, Math.min(9999 * 12 + 11, year * 12 + month + months));
  const targetDate = new Date(0);
  // Day zero gives the last date in the target month, including leap days.
  targetDate.setUTCFullYear(Math.floor(target / 12), target % 12 + 1, 0);
  targetDate.setUTCDate(Math.min(preferredDay, targetDate.getUTCDate()));
  return targetDate.toISOString().slice(0, 10);
}

export function monthDates(date: string): string[] {
  const firstDate = `${date.slice(0, 7)}-01`;
  const first = new Date(`${firstDate}T00:00:00Z`);
  const daysBefore = (first.getUTCDay() + 6) % 7;
  const last = new Date(first);
  last.setUTCMonth(first.getUTCMonth() + 1, 0);
  const daysAfter = (7 - last.getUTCDay()) % 7;
  return Array.from({ length: daysBefore + last.getUTCDate() + daysAfter },
    (_, index) => shiftDate(firstDate, index - daysBefore));
}

// Use the consecutive Taipei dates from monthDates. The caller applies visibility.
export function monthItemsByDate(events: readonly PlannerEvent[], tasks: readonly PlannerTask[],
  dates: readonly string[]): Map<string, MonthItem[]> {
  const byDate = new Map<string, MonthItem[]>();
  if (dates.length === 0) return byDate;

  const dayMilliseconds = 86_400_000;
  const rangeStart = Date.parse(toInstant(`${dates[0]}T00:00`));
  const rangeEnd = rangeStart + dates.length * dayMilliseconds;
  const candidates = [
    ...events.map(item => ({ kind: 'event' as const, item })),
    ...tasks.map(item => ({ kind: 'task' as const, item })),
  ];
  const scheduled = candidates.flatMap(candidate => {
    const { item } = candidate;
    if (!item.start || !item.end) return [];
    const start = Date.parse(item.start);
    const end = Date.parse(item.end);
    const visibleStart = Math.max(start, rangeStart);
    const visibleEnd = Math.min(end, rangeEnd);
    if (!(visibleStart < visibleEnd)) return [];
    const allDay = candidate.kind === 'event' && Boolean(candidate.item.allDay);
    return [{ candidate, start, end, visibleStart, visibleEnd, allDay }];
  });
  scheduled.sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start - b.start ||
    a.end - b.end || a.candidate.item.id.localeCompare(b.candidate.item.id));
  for (const entry of scheduled) {
    const firstDay = Math.floor((entry.visibleStart - rangeStart) / dayMilliseconds);
    const afterLastDay = Math.ceil((entry.visibleEnd - rangeStart) / dayMilliseconds);
    for (let index = firstDay; index < afterLastDay; index++) {
      const date = dates[index];
      const item = { ...entry.candidate, continued: entry.start < rangeStart + index * dayMilliseconds };
      const items = byDate.get(date);
      if (items) items.push(item);
      else byDate.set(date, [item]);
    }
  }
  return byDate;
}
