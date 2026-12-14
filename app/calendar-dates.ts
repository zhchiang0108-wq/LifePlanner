// Keep the calendar and the editor in the same explicit Taipei time zone.
export const localTime = (iso: string) => new Date(Date.parse(iso) + 8 * 3600_000).toISOString().slice(0, 16);
export const toInstant = (local: string) => new Date(`${local}+08:00`).toISOString();
export const shiftDate = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400_000).toISOString().split('T')[0]!;

// Both the calendar and list use Monday as the first day of a week.
export function datesForView(view: '日' | '週', date: string): string[] {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  const first = view === '週' ? shiftDate(date, -((weekday + 6) % 7)) : date;
  return Array.from({ length: view === '日' ? 1 : 7 }, (_, i) => shiftDate(first, i));
}
