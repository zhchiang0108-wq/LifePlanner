import React, { useRef, useState, type PointerEvent } from 'react';
import { localTime } from './calendar-dates';
import { canDragEvent, dragEvent } from './calendar-drag';
import type { dayLayout } from './calendar-layout';
import type { PlannerEvent } from './shared';

type Gesture = {
  pointer: number;
  x: number;
  y: number;
  cell: HTMLElement;
  viewport: HTMLElement;
  mode: 'move' | 'resize';
};
type Preview = { event: PlannerEvent; x: number; y: number; dx: number; dy: number; stretch: number };

const dragThreshold = 5;
const minuteMs = 60_000;

function previewAt(start: Gesture, event: PlannerEvent, x: number, y: number, hourHeight: number): Preview | null {
  const region = start.viewport.getBoundingClientRect();
  const corner = start.viewport.querySelector('[role=columnheader]')!.getBoundingClientRect();
  // The sticky day headers and time gutter cover the underlying grid while scrolling.
  const right = region.left + start.viewport.clientLeft + start.viewport.clientWidth;
  const bottom = region.top + start.viewport.clientTop + start.viewport.clientHeight;
  if (x < corner.right || x >= right || y < corner.bottom || y >= bottom) return null;

  const cell = start.cell.getBoundingClientRect();
  const column = start.mode === 'move' ? Math.floor((x - cell.left) / cell.width) : 0;
  const minutes = (y - cell.top - start.y) * 60 / hourHeight;
  const next = dragEvent(event, start.mode, minutes, column);
  if (next === event) return null;

  // Position the preview using the snapped, possibly clamped times from the draft.
  const delta = (Date.parse(next.start) - Date.parse(event.start)) / minuteMs;
  const stretch = (Date.parse(next.end) - Date.parse(event.end)) / minuteMs - delta;
  return { event: next, x, y, dx: column * cell.width, dy: (delta - column * 1440) * hourHeight / 60, stretch };
}

export function CalendarBlock({ block, hourHeight, onEdit }: {
  block: ReturnType<typeof dayLayout>[number];
  hourHeight: number;
  onEdit(event: PlannerEvent): void;
}) {
  const { event, minute, duration, lane, lanes } = block;
  const eligible = canDragEvent(event);
  const gesture = useRef<Gesture | null>(null);
  const dragged = useRef(false);
  const [preview, setPreview] = useState<Preview | null>(null);

  function begin(e: PointerEvent<HTMLButtonElement>) {
    if (!e.isPrimary || e.button !== 0) return;
    dragged.current = false;
    const handle = (e.target as HTMLElement).closest('[data-drag]');
    // Only the handles take over touch scrolling. Tapping the body still edits.
    if (!eligible || (e.pointerType === 'touch' && !handle)) return;
    const button = e.currentTarget;
    const cell = button.closest<HTMLElement>('[role=gridcell]')!;
    gesture.current = {
      pointer: e.pointerId, cell, viewport: button.closest<HTMLElement>('.calendar-scroll')!,
      x: e.clientX, y: e.clientY - cell.getBoundingClientRect().top,
      mode: handle?.getAttribute('data-drag') === 'resize' ? 'resize' : 'move',
    };
    button.focus({ preventScroll: true });
    button.setPointerCapture(e.pointerId);
  }

  function position(e: PointerEvent<HTMLButtonElement>): Preview | null {
    const start = gesture.current!;
    if (!dragged.current) {
      const dy = e.clientY - start.cell.getBoundingClientRect().top - start.y;
      if (Math.hypot(e.clientX - start.x, dy) < dragThreshold) return null;
      dragged.current = true;
    }
    return previewAt(start, event, e.clientX, e.clientY, hourHeight);
  }

  function cancel() {
    gesture.current = null;
    setPreview(null);
  }

  function finish(e: PointerEvent<HTMLButtonElement>) {
    if (gesture.current?.pointer !== e.pointerId) return;
    const next = position(e)?.event;
    cancel();
    if (next) onEdit(next);
  }

  const displayed = preview?.event ?? event;
  const start = localTime(displayed.start).replace('T', ' ');
  const end = localTime(displayed.end).replace('T', ' ');
  const height = Math.max(24, (duration + (preview?.stretch ?? 0)) * hourHeight / 60 - 2);
  const classes = ['calendar-event', eligible && 'calendar-draggable', height < 48 && 'calendar-compact',
    preview && 'calendar-dragging'].filter(Boolean).join(' ');
  return <>
    <button type="button" className={classes}
      data-testid={`event-${event.id}`}
      onPointerDown={begin}
      onPointerMove={e => { if (gesture.current?.pointer === e.pointerId) setPreview(position(e)); }}
      onPointerUp={finish} onPointerCancel={cancel} onLostPointerCapture={cancel}
      onKeyDown={e => { if (e.key === 'Escape') cancel(); }}
      onClick={e => { if (!dragged.current || e.detail === 0) onEdit(event); }}
      style={{ left: `calc(6px + (100% - 12px) * ${lane / lanes})`, width: `calc((100% - 12px) / ${lanes} - 2px)`,
        top: (minute % 60) * hourHeight / 60, height,
        transform: preview ? `translate(${preview.dx}px, ${preview.dy}px)` : undefined }}>
      <strong>{event.title}</strong>{event.hidden && <span> 已隱藏</span>}<br />{start} – {end}
      {eligible && <>
        <span aria-hidden="true" className="calendar-move" data-drag="move" title="拖曳移動行程" />
        {block.end === Date.parse(event.end) &&
          <span aria-hidden="true" className="calendar-resize" data-drag="resize" title="拖曳調整結束時間" />}
      </>}
    </button>
    {preview && <div role="status" className="calendar-preview" style={{
      left: Math.max(12, Math.min(preview.x - 125, window.innerWidth - 262)), top: Math.max(8, preview.y - 88),
    }}>
      <strong>{start} – {start.slice(0, 10) === end.slice(0, 10) ? end.slice(11) : end}</strong>
      <span>放開後編輯，再儲存</span>
    </div>}
  </>;
}
