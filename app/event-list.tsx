import React from 'react';
import type { PlannerEvent, PlannerTask } from './shared';
import { TaskControls } from './task-editor';
import { datesForView, localTime, toInstant } from './calendar';

type ListItem = PlannerEvent & { task?: PlannerTask };
export function EventList({ view, date, events, onEdit, tasks, onEditTask, onCompleteTask }: {
  view: '日' | '週' | '月'; date: string; events: PlannerEvent[];
  onEdit(event: PlannerEvent): void;
  tasks: PlannerTask[]; onEditTask(task: PlannerTask): void;
  onCompleteTask(task: PlannerTask, completed: boolean): Promise<void>;
}) {
  const items: ListItem[] = [...events, ...tasks.flatMap(task => task.start && task.end ? [{
    id: task.id, title: task.title, start: task.start, end: task.end, hidden: false, task,
  }] : [])];
  const period = view === '週' ? '週' : '日';
  const days = datesForView(period, date);
  const dayMs = 86_400_000;
  const first = Date.parse(toInstant(`${days[0]}T00:00`));
  const groups = days.map((day, index) => {
    const midnight = first + index * dayMs;
    // Include continuations, but never include an exclusive end at midnight.
    const dailyItems = items.filter(event =>
      Date.parse(event.start) < midnight + dayMs && Date.parse(event.end) > midnight
    ).sort((a, b) =>
      Number(Boolean(b.allDay)) - Number(Boolean(a.allDay)) ||
      Date.parse(a.start) - Date.parse(b.start) || Date.parse(a.end) - Date.parse(b.end) || a.id.localeCompare(b.id));
    return { day, items: dailyItems };
  });
  // Keep persisted events discoverable after login, even outside the selected
  // period. Do not mix them into the date-filtered day/week region.
  const otherEvents = view === '月' ? [] : items.filter(event =>
    Date.parse(event.end) <= first || Date.parse(event.start) >= first + days.length * dayMs
  ).sort((a, b) => Date.parse(a.start) - Date.parse(b.start) || a.id.localeCompare(b.id));
  function rows(items: ListItem[]) {
    return <ul>{items.map(event => <li key={event.id} data-testid={`${event.task ? 'task' : 'event'}-${event.id}`}>
      <button type="button" className="list-event" onClick={() => event.task ? onEditTask(event.task) : onEdit(event)}>
        <strong>{event.title}</strong>{event.allDay && <span> 全天</span>}{event.hidden && <span> 已隱藏</span>}<br />
        <time dateTime={event.start}>{localTime(event.start).replace('T', ' ')}</time> – <time dateTime={event.end}>{localTime(event.end).replace('T', ' ')}</time>
      </button>
      {event.task && <TaskControls task={event.task} onEdit={onEditTask} onComplete={onCompleteTask} />}
    </li>)}</ul>;
  }
  return <><section className="schedule-list" aria-label={`${period}行程清單`}>
    <h2>{period}行程清單</h2>
    {view === '月' && <p><time dateTime={date}>{date}</time></p>}
    {period === '日' ? rows(groups[0].items) : groups.filter(group => group.items.length).map(group =>
      <section role="group" aria-label={group.day} key={group.day}><h3>{group.day}</h3>{rows(group.items)}</section>)}
    {groups.every(group => !group.items.length) && <p>此{period}尚無行程</p>}
  </section>{otherEvents.length > 0 && <section className="schedule-list other-dates" aria-label="其他日期行程">
    <h2>其他日期行程</h2>{rows(otherEvents)}
  </section>}</>;
}
