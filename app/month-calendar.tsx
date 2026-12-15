import React, { useLayoutEffect, useRef, type KeyboardEvent } from 'react';
import { localTime, shiftDate } from './calendar-dates';
import { isCalendarDate, monthDates, monthItemsByDate } from './month-dates';
import { useOverviewClock } from './overview-clock';
import type { PlannerEvent, PlannerTask } from './shared';

const weekdays = ['一', '二', '三', '四', '五', '六', '日'];
const arrowDays: Readonly<Partial<Record<string, number>>> = {
  ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7,
};
const previewLimit = 3;
const noTimedBoundaries: number[] = [];

export function MonthCalendar({ date, events, tasks, onSelect }: {
  date: string;
  events: PlannerEvent[];
  tasks: PlannerTask[];
  onSelect(date: string): void;
}) {
  const today = localTime(new Date(useOverviewClock(noTimedBoundaries, true)).toISOString()).slice(0, 10);
  const selectedButton = useRef<HTMLButtonElement>(null);
  const focusSelected = useRef(false);
  useLayoutEffect(() => {
    if (focusSelected.current) {
      focusSelected.current = false;
      selectedButton.current?.focus();
    }
  }, [date]);

  const days = monthDates(date);
  const itemsByDate = monthItemsByDate(events, tasks, days);
  const weeks = Array.from({ length: days.length / weekdays.length }, (_, index) =>
    days.slice(index * weekdays.length, (index + 1) * weekdays.length));
  const month = date.slice(0, 7);

  function select(day: string) {
    focusSelected.current = day !== date;
    onSelect(day);
  }

  function navigate(event: KeyboardEvent<HTMLButtonElement>, day: string) {
    const offset = arrowDays[event.key];
    if (offset === undefined || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    const nextDay = shiftDate(day, offset);
    if (isCalendarDate(nextDay)) select(nextDay);
  }

  return <div className="month-calendar">
    <h3 className="month-heading" aria-live="polite">{date.slice(0, 4)}年{Number(date.slice(5, 7))}月</h3>
    <div className="month-grid" role="grid" aria-label="月行事曆">
      <div className="month-row" role="row">
        {weekdays.map(day => <span className="month-weekday" role="columnheader" key={day}>{day}</span>)}
      </div>
      {weeks.map(week => <div className="month-row" role="row" key={week[0]}>
        {week.map(day => {
          const selected = day === date;
          const enabled = isCalendarDate(day);
          const items = (enabled && itemsByDate.get(day)) || [];
          const overflow = items.length - previewLimit;
          return <div className="month-cell" role="gridcell" key={day}>
            <button type="button" className={`month-date${day.slice(0, 7) === month ? '' : ' month-date-outside'}`}
              ref={selected ? selectedButton : undefined} disabled={!enabled} tabIndex={selected ? 0 : -1}
              aria-label={items.length ? `${day} ${items.length} 項行程或待辦` : day}
              aria-pressed={selected} aria-current={day === today ? 'date' : undefined}
              onClick={() => select(day)} onKeyDown={event => navigate(event, day)}>
              <span className="month-day-number">{Number(day.slice(-2))}</span>
              {items.length > 0 && <span className="month-previews" aria-hidden="true">
                {items.slice(0, previewLimit).map(({ kind, item }) => <span key={`${kind}-${item.id}`}
                  className={`month-preview month-preview-${kind}`} title={item.title}>
                  <span className="month-preview-title">{item.title}</span>
                </span>)}
                {overflow > 0 && <span className="month-overflow">+{overflow}</span>}
              </span>}
            </button>
          </div>;
        })}
      </div>)}
    </div>
  </div>;
}
