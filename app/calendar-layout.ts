import type { PlannerEvent } from './shared.ts';
import { toInstant } from './calendar-dates.ts';

// Partition each connected overlap group into lanes. Exclusive ends let
// adjacent events reuse a lane. Call with only the events being displayed.
export function dayLayout(events: PlannerEvent[], day: string) {
  const midnight = Date.parse(toInstant(`${day}T00:00`));
  const next = midnight + 86400_000;
  const items = events.map(event => ({ event,
    start: Math.max(midnight, Date.parse(event.start)),
    end: Math.min(next, Date.parse(event.end)), lane: 0, lanes: 1,
  })).filter(item => item.start < item.end)
    .sort((a, b) => a.start - b.start || a.end - b.end || a.event.id.localeCompare(b.event.id));
  let group: typeof items = [];
  let laneEnds: number[] = [];
  let groupEnd = -Infinity;
  function finishGroup() {
    for (const item of group) item.lanes = laneEnds.length;
    group = []; laneEnds = [];
  }
  for (const item of items) {
    if (item.start >= groupEnd) finishGroup();
    const available = laneEnds.findIndex(end => end <= item.start);
    item.lane = available < 0 ? laneEnds.length : available;
    laneEnds[item.lane] = item.end;
    group.push(item);
    groupEnd = Math.max(groupEnd, item.end);
  }
  finishGroup();
  return items.map(item => ({ ...item, minute: (item.start - midnight) / 60_000,
    duration: (item.end - item.start) / 60_000 }));
}
