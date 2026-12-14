import React, { useLayoutEffect, useRef } from 'react';
import type { PlannerEvent } from './shared';
import { datesForView, localTime } from './calendar-dates';
import { dayLayout } from './calendar-layout';

export { datesForView, localTime, shiftDate, toInstant } from './calendar-dates';

const hourHeight = 80;

export function Calendar({ view, date, events, onCreate, onEdit }: {
  view: '日' | '週'; date: string; events: PlannerEvent[];
  onCreate(start: string): void; onEdit(event: PlannerEvent): void;
}) {
  const scrollArea = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    // Start near the current part of the day while keeping the full grid available.
    const currentHour = Number(localTime(new Date().toISOString()).slice(11, 13));
    const firstHour = Math.max(8, Math.min(18, currentHour - 1));
    if (scrollArea.current) scrollArea.current.scrollTop = firstHour * hourHeight;
  }, []);

  const days = datesForView(view, date);
  const layouts = new Map(days.map(day => [day, dayLayout(events, day)]));
  return <div ref={scrollArea} className="calendar-scroll" tabIndex={0} role="region" aria-label="行事曆捲動區">
    <div role="grid" aria-label={`${view}行事曆`} className={`calendar ${view === '週' ? 'week' : ''}`}>
      <div role="row" className="calendar-row">
        <span role="columnheader">時間</span>{days.map(day => <span role="columnheader" key={day}>{day}</span>)}
      </div>
      {Array.from({ length: 24 }, (_, hour) => {
        const time = `${String(hour).padStart(2, '0')}:00`;
        return <div role="row" className="calendar-row" key={hour}>
          <span role="rowheader">{time}</span>{days.map(day => {
            const start = `${day}T${time}`;
            const blocks = layouts.get(day)!.filter(item => Math.floor(item.minute / 60) === hour);
            return <div role="gridcell" aria-label={`${day} ${time}`} key={day} onClick={e => { if (e.target === e.currentTarget) onCreate(start); }}>
              <button type="button" className="new-slot" aria-label={`新增行程 ${day} ${time}`} onClick={() => onCreate(start)}>＋</button>
              {blocks.map(({ event, lane, lanes, minute, duration }) => <button type="button" className="calendar-event" key={event.id} data-testid={`event-${event.id}`} onClick={() => onEdit(event)}
                style={{ left: `calc(6px + (100% - 12px) * ${lane / lanes})`, width: `calc((100% - 12px) / ${lanes} - 2px)`,
                  top: (minute % 60) * hourHeight / 60, height: Math.max(24, duration * hourHeight / 60 - 2) }}>
                <strong>{event.title}</strong>{event.hidden && <span> 已隱藏</span>}<br />{localTime(event.start).replace('T', ' ')} – {localTime(event.end).replace('T', ' ')}
              </button>)}
            </div>;
          })}
        </div>;
      })}
    </div>
  </div>;
}
