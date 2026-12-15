import React, { useRef, useState, type PointerEvent } from 'react';
import { localTime } from './calendar-dates';
import { canDragEvent, dragEvent } from './calendar-drag';
import type { dayLayout } from './calendar-layout';
import type { PlannerEvent } from './shared';

type Gesture = {
  pointer: number;
  x: number;
  y: number;
  mode: 'move' | 'resize';
};
type Preview = { event: PlannerEvent; x: number; y: number; column: number; width: number };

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
    const cell = button.parentElement!.getBoundingClientRect();
    gesture.current = { pointer: e.pointerId, x: e.clientX, y: e.clientY - cell.top,
      mode: handle?.getAttribute('data-drag') === 'resize' ? 'resize' : 'move' };
    button.focus({ preventScroll: true });
    button.setPointerCapture(e.pointerId);
  }

  function position(e: PointerEvent<HTMLButtonElement>): Preview | null {
    const start = gesture.current!;
    const cell = e.currentTarget.parentElement!.getBoundingClientRect();
    const dy = e.clientY - cell.top - start.y;
    if (!dragged.current && Math.hypot(e.clientX - start.x, dy) < 5) return null;
    dragged.current = true;
    const region = e.currentTarget.closest('.calendar-scroll')!.getBoundingClientRect();
    if (e.clientX < region.left || e.clientX >= region.right || e.clientY < region.top || e.clientY >= region.bottom) return null;
    const column = start.mode === 'move' ? Math.floor((e.clientX - cell.left) / cell.width) : 0;
    const row = e.currentTarget.parentElement!.parentElement!;
    const index = Array.from(row.children).indexOf(e.currentTarget.parentElement!);
    if (index + column < 1 || index + column >= row.children.length) return null;
    const next = dragEvent(event, start.mode, dy * 60 / hourHeight, column);
    return { event: next, x: e.clientX, y: e.clientY, column, width: cell.width };
  }

  function cancel() {
    gesture.current = null;
    setPreview(null);
  }

  function finish(e: PointerEvent<HTMLButtonElement>) {
    if (gesture.current?.pointer !== e.pointerId) return;
    const next = position(e)?.event;
    cancel();
    if (next && next !== event) onEdit(next);
  }

  const displayed = preview?.event ?? event;
  const start = localTime(displayed.start).replace('T', ' ');
  const end = localTime(displayed.end).replace('T', ' ');
  const delta = (Date.parse(displayed.start) - Date.parse(event.start)) / 60_000;
  const stretch = (Date.parse(displayed.end) - Date.parse(event.end)) / 60_000 - delta;
  const height = Math.max(24, (duration + stretch) * hourHeight / 60 - 2);
  return <>
    <button type="button" className={`calendar-event${eligible ? ' calendar-draggable' : ''}${preview ? ' calendar-dragging' : ''}`}
      data-testid={`event-${event.id}`}
      onPointerDown={begin}
      onPointerMove={e => { if (gesture.current?.pointer === e.pointerId) setPreview(position(e)); }}
      onPointerUp={finish} onPointerCancel={cancel} onLostPointerCapture={cancel}
      onKeyDown={e => { if (e.key === 'Escape') cancel(); }}
      onClick={e => { if (!dragged.current || e.detail === 0) onEdit(event); }}
      style={{ left: `calc(6px + (100% - 12px) * ${lane / lanes})`, width: `calc((100% - 12px) / ${lanes} - 2px)`,
        top: (minute % 60) * hourHeight / 60, height,
        transform: preview ? `translate(${preview.column * preview.width}px, ${(delta - preview.column * 1440) * hourHeight / 60}px)` : undefined }}>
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
