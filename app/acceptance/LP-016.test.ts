import { randomUUID } from 'node:crypto';
import { chromium, type APIRequestContext, type Browser } from 'playwright';
import { expect, test } from 'vitest';
import pg from 'pg';
import { startApp, type RunningApp } from '../server';
import type { ExpenseInput } from '../shared';

test('LP-016: searches persisted events and tasks across dates and intersects expense date and category', async () => {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw Error('Set TEST_DATABASE_URL to a disposable PostgreSQL database');
  const admin = new pg.Pool({ connectionString: url });
  const schema = 'lp016_' + randomUUID().replaceAll('-', '');
  const db = new URL(url);
  db.searchParams.set('options', '-c search_path=' + schema);
  const iso = (local: string) => new Date(local + '+08:00').toISOString();
  const today = '2026-12-10';
  const now = () => new Date(iso(today + 'T12:00:00'));
  const pastEvent = 'Review Atlas itinerary';
  const hiddenEvent = 'Call AtLaS coordinator';
  const pastTask = 'Archive atlas tickets';
  const unscheduledTask = 'Send Atlas follow-up';
  const unrelatedEvent = 'Review supplies';
  const unrelatedTask = 'Buy stamps';
  const date = '2026-12-08';
  const category = '交通';
  const intersection = { amount: '23.40', category, date };
  const sameDate = { amount: '56.70', category: '交通補助', date };
  const sameCategory = { amount: '98.10', category, date: today };
  const neither = { amount: '11.22', category: '餐飲', date: today };
  let created = false;
  let app: RunningApp | undefined;
  let browser: Browser | undefined;
  try {
    await admin.query(`CREATE SCHEMA "${schema}"`);
    created = true;
    app = await startApp({ databaseUrl: db.href, now });
    browser = await chromium.launch();
    const owner = await browser.newContext({ baseURL: app.url, timezoneId: 'Asia/Taipei' });
    const other = await browser.newContext({ baseURL: app.url, timezoneId: 'Asia/Taipei' });

    async function post(context: APIRequestContext, path: string, data: unknown) {
      const response = await context.post(path, { data });
      expect(response.status(), `Persist fixture at ${path}`).toBe(201);
    }
    async function register(context: APIRequestContext) {
      await post(context, '/api/auth/register', {
        email: randomUUID() + '@example.test', password: 'LP016-password!42',
      });
    }
    function slot(day: string, start: string, end: string) {
      return { start: iso(`${day}T${start}:00`), end: iso(`${day}T${end}:00`) };
    }

    await register(owner.request);
    await post(owner.request, '/api/events', { title: pastEvent, ...slot('2026-12-04', '09:00', '10:00') });
    await post(owner.request, '/api/events', { title: hiddenEvent, ...slot(today, '13:00', '14:00'), hidden: true });
    await post(owner.request, '/api/events', { title: unrelatedEvent, ...slot(today, '15:00', '16:00') });
    await post(owner.request, '/api/tasks', { title: pastTask, ...slot('2026-12-07', '09:00', '10:00') });
    await post(owner.request, '/api/tasks', { title: unscheduledTask, start: null, end: null });
    await post(owner.request, '/api/tasks', { title: unrelatedTask, start: null, end: null });
    for (const expense of [intersection, sameDate, sameCategory, neither]) {
      await post(owner.request, '/api/expenses', expense);
    }

    await register(other.request);
    await post(other.request, '/api/events', {
      title: 'Meet Atlas client from another account', ...slot('2026-12-06', '09:00', '10:00'),
    });
    await post(other.request, '/api/tasks', { title: 'Atlas private reminder', start: null, end: null });
    await post(other.request, '/api/expenses', { amount: '43.21', category, date });

    const page = await owner.newPage();
    await page.clock.setFixedTime(now());
    const loaded = ['/api/auth/me', '/api/events', '/api/tasks', '/api/expenses'].map(path =>
      page.waitForResponse(response => new URL(response.url()).pathname === path && response.request().method() === 'GET'));
    await page.goto('/');
    for (const response of await Promise.all(loaded)) expect(response.status()).toBe(200);

    const calendarDate = page.getByLabel('日期', { exact: true });
    const dayList = page.getByRole('region', { name: '日行程清單', exact: true });
    const pastList = page.getByRole('region', { name: '其他日期行程', exact: true });
    const taskList = page.getByRole('region', { name: '未排程待辦', exact: true });
    const expenseList = page.getByRole('region', { name: '支出清單', exact: true });
    await dayList.getByText(unrelatedEvent, { exact: true }).waitFor();
    await pastList.getByText(pastTask, { exact: true }).waitFor();
    await taskList.getByText(unrelatedTask, { exact: true }).waitFor();
    await expenseList.getByText(sameCategory.amount, { exact: false }).waitFor();
    const section = page.getByRole('region', { name: '搜尋與篩選', exact: true });
    expect(await section.count(), 'The loaded planner must expose 搜尋與篩選').toBe(1);

    const keyword = section.getByRole('searchbox', { name: '行程與待辦關鍵字', exact: true });
    const expenseDate = section.getByLabel('篩選日期', { exact: true });
    const expenseCategory = section.getByRole('combobox', { name: '篩選類別', exact: true });
    const searchRows = section.getByRole('group', { name: '行程與待辦搜尋結果', exact: true }).getByRole('listitem');
    const expenseRows = section.getByRole('group', { name: '支出篩選結果', exact: true }).getByRole('listitem');
    const sourceLists = [dayList, pastList, taskList, expenseList];
    const sourceRows = () => Promise.all(sourceLists.map(list => list.getByRole('listitem').allTextContents()));
    const originalRows = await sourceRows();

    async function expectSearch(titles: string[]) {
      await expect.poll(() => searchRows.count()).toBe(titles.length);
      if (titles.length) await expect.poll(() => searchRows.allTextContents())
        .toEqual(expect.arrayContaining(titles.map(title => expect.stringContaining(title))));
    }
    async function expectExpenses(...expected: ExpenseInput[]) {
      await expect.poll(() => expenseRows.count()).toBe(expected.length);
      for (const { amount, category, date } of expected) {
        const row = expenseRows.filter({ hasText: amount });
        await expect.poll(() => row.count()).toBe(1);
        expect(await row.textContent()).toContain(category);
        expect(await row.textContent()).toContain(date);
      }
    }

    await expectSearch([]);
    await expectExpenses();
    await keyword.fill(' aTlAs ');
    const matches = [pastEvent, hiddenEvent, pastTask, unscheduledTask];
    await expectSearch(matches);
    await keyword.fill('   ');
    await expectSearch([]);
    await keyword.fill(' aTlAs ');
    await expectSearch(matches);
    await expectExpenses();

    await expenseDate.fill(date);
    await expectExpenses(intersection, sameDate);
    await expenseCategory.selectOption(category);
    await expectExpenses(intersection);
    await expenseDate.fill('');
    await expectExpenses(intersection, sameCategory);
    await expenseDate.fill('2026-12-09');
    await expectExpenses();
    await expenseDate.fill(date);
    await expectExpenses(intersection);
    await expectSearch(matches);
    expect(await calendarDate.inputValue()).toBe(today);
    expect(await sourceRows()).toEqual(originalRows);

    await section.getByRole('button', { name: '清除條件', exact: true }).click();
    await expect.poll(async () => Promise.all([keyword.inputValue(), expenseDate.inputValue(), expenseCategory.inputValue()]))
      .toEqual(['', '', '']);
    await expectSearch([]);
    await expectExpenses();
    expect(await calendarDate.inputValue()).toBe(today);
    expect(await sourceRows()).toEqual(originalRows);
  } finally {
    try { await browser?.close(); }
    finally {
      try { await app?.close(); }
      finally {
        try { if (created) await admin.query(`DROP SCHEMA "${schema}" CASCADE`); }
        finally { await admin.end(); }
      }
    }
  }
});
