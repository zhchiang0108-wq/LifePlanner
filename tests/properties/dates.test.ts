import assert from 'node:assert/strict';
import test from 'node:test';
import fc from 'fast-check';
import { datesForView, localTime, shiftDate, toInstant } from '../../app/calendar-dates.ts';
import { parseExpense } from '../../app/expense-values.ts';
import { taipeiDate, validRecurrence } from '../../app/recurrence.ts';

const runs = {
  numRuns: 150,
  seed: Number(process.env.FC_SEED ?? 20261213),
  ...(process.env.FC_PATH && { path: process.env.FC_PATH }),
};

const year = fc.oneof(fc.constantFrom(1, 4, 100, 400, 1900, 2000, 2100, 2400, 9999),
  fc.integer({ min: 1, max: 9999 }));
const month = fc.oneof(fc.constant(2), fc.integer({ min: 1, max: 12 }));
const day = fc.oneof(fc.constantFrom(0, 28, 29, 30, 31, 32), fc.integer({ min: 1, max: 27 }));
const twoDigits = (value: number) => String(value).padStart(2, '0');

test('expense and recurrence dates obey Gregorian month and leap-year boundaries', () => {
  fc.assert(fc.property(year, month, day, (year, month, day) => {
    const leap = year % 400 === 0 || (year % 4 === 0 && year % 100 !== 0);
    const daysInMonth = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    const valid = day > 0 && day <= daysInMonth[month - 1];
    const date = `${String(year).padStart(4, '0')}-${twoDigits(month)}-${twoDigits(day)}`;
    const expense = { amount: '1.00', category: 'food', date };

    assert.deepEqual(parseExpense(expense), valid ? expense : undefined);
    assert.equal(validRecurrence({ frequency: 'weekly', weekdays: [1], until: date }), valid);
  }), runs);
});

// The planner assumes a fixed +08:00 offset. The IANA zone agrees across this modern range.
const taipeiFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Taipei', calendar: 'gregory', hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
});
const modernUtcDate = fc.date({
  min: new Date('1980-01-01T00:00:00Z'), max: new Date('2099-12-31T00:00:00Z'), noInvalidDate: true,
});
const minuteOfDay = fc.oneof(fc.constantFrom(0, 959, 960, 961, 1439), fc.integer({ min: 0, max: 1439 }));

test('calendar and recurrence agree with Taipei civil time across UTC midnight boundaries', () => {
  fc.assert(fc.property(modernUtcDate, minuteOfDay, (date, minute) => {
    const time = new Date(date.getTime());
    time.setUTCHours(0, minute, 0, 0);
    const instant = time.toISOString();
    const parts = Object.fromEntries(taipeiFormatter.formatToParts(time).map(({ type, value }) => [type, value]));
    const expectedDate = `${parts.year}-${parts.month}-${parts.day}`;
    const expectedLocal = `${expectedDate}T${parts.hour}:${parts.minute}`;

    assert.equal(taipeiDate(instant), expectedDate);
    assert.equal(localTime(instant), expectedLocal);
    assert.equal(toInstant(expectedLocal), instant);
  }), runs);
});

const mondayWeek = fc.integer({ min: -20_000, max: 20_000 });

test('calendar weeks start on Monday and date shifts cross civil month and year boundaries', () => {
  fc.assert(fc.property(mondayWeek, fc.integer({ min: 0, max: 6 }), fc.integer({ min: -400, max: 400 }),
    (week, weekday, shift) => {
      // 2000-01-03 was Monday. Date's Gregorian component arithmetic handles overflow.
      const dateAt = (offset: number) => new Date(Date.UTC(2000, 0, 3 + week * 7 + offset)).toISOString().slice(0, 10);
      const date = dateAt(weekday);

      assert.deepEqual(datesForView('日', date), [date]);
      assert.deepEqual(datesForView('週', date), Array.from({ length: 7 }, (_, offset) => dateAt(offset)));
      assert.equal(shiftDate(date, shift), dateAt(weekday + shift));
    }), runs);
});
