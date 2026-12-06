import { randomUUID } from 'node:crypto';
import { chromium, type APIRequestContext, type Browser, type Locator } from 'playwright';
import { expect, test } from 'vitest';
import pg from 'pg';
import { startApp, type RunningApp } from '../server';
import type { PlannerTask, TaskInput } from '../shared';

test('LP-015: selected Taipei week reviews tasks and exact category expenses and postpones only selected unfinished tasks persistently', async () => {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw Error('Set TEST_DATABASE_URL to a disposable PostgreSQL database');
  const admin = new pg.Pool({ connectionString: url });
  const schema = 'lp015_' + randomUUID().replaceAll('-', '');
  const db = new URL(url);
  db.searchParams.set('options', '-c search_path=' + schema);
  const database = new pg.Pool({ connectionString: db.href });
  const instant = (local: string) => new Date(local + '+08:00');
  const iso = (local: string) => instant(local).toISOString();
  const now = () => instant('2026-12-09T12:00:00');
  let created = false;
  let app: RunningApp | undefined;
  let browser: Browser | undefined;
  try {
    await admin.query(`CREATE SCHEMA "${schema}"`);
    created = true;
    app = await startApp({ databaseUrl: db.href, now });
    browser = await chromium.launch();
    const owner = await browser.newContext({ baseURL: app.url, timezoneId: 'Asia/Taipei' });
    async function register(context: APIRequestContext) {
      expect((await context.post('/api/auth/register', { data: {
        email: randomUUID() + '@example.test', password: 'LP015-password!42',
      } })).status()).toBe(201);
    }
    async function post(context: APIRequestContext, path: string, data: unknown) {
      const response = await context.post(path, { data });
      expect(response.status(), `Persist fixture at ${path}`).toBe(201);
      return response.json();
    }
    async function list(context: APIRequestContext, path: string) {
      const response = await context.get(path);
      expect(response.status()).toBe(200);
      return response.json();
    }
    await register(owner.request);
    async function task(title: string, start: string | null, end: string | null, completed = false, reminder?: string) {
      const input: TaskInput = { title, start: start && iso(start), end: end && iso(end), completed,
        ...(reminder && { reminderAt: iso(reminder) }) };
      return await post(owner.request, '/api/tasks', input) as PlannerTask;
    }
    const beforeWeek = await task('LP015 previous Sunday', '2026-11-29T23:00:00', '2026-11-29T23:30:00');
    const monday = await task('LP015 selected Monday midnight', '2026-11-30T00:00:00', '2026-11-30T00:30:00', false, '2026-11-29T23:50:00');
    const completedMonday = await task('LP015 completed Monday', '2026-11-30T08:00:00', '2026-11-30T09:00:00', true);
    const untouched = await task('LP015 unselected Wednesday', '2026-12-02T10:00:00', '2026-12-02T11:00:00', false, '2026-12-02T09:45:00');
    const completedSunday = await task('LP015 completed Sunday', '2026-12-06T22:00:00', '2026-12-06T22:30:00', true);
    const sunday = await task('LP015 selected Sunday late', '2026-12-06T23:00:00', '2026-12-06T23:30:00', false, '2026-12-06T22:50:00');
    const nextMonday = await task('LP015 next Monday', '2026-12-07T01:00:00', '2026-12-07T02:00:00');
    const unscheduled = await task('LP015 unscheduled', null, null);
    const originalTasks = [beforeWeek, monday, completedMonday, untouched, completedSunday, sunday, nextMonday, unscheduled];
    const expenses = [];
    for (const [amount, category, date] of [
      ['999.00', 'LP015 previous expense', '2026-11-29'],
      ['0.10', 'LP015 food', '2026-11-30'], ['0.20', 'LP015 food', '2026-12-06'],
      ['10.30', 'LP015 transport', '2026-12-02'], ['20.05', 'LP015 next expense', '2026-12-07'],
    ]) expenses.push(await post(owner.request, '/api/expenses', { amount, category, date }));

    const other = await browser.newContext({ baseURL: app.url, timezoneId: 'Asia/Taipei' });
    await register(other.request);
    const otherTask = await post(other.request, '/api/tasks', {
      title: 'LP015 other account task', start: iso('2026-12-02T10:00:00'), end: iso('2026-12-02T11:00:00'),
    });
    const otherExpense = await post(other.request, '/api/expenses', {
      amount: '500.00', category: 'LP015 other account expense', date: '2026-12-02',
    });

    const page = await owner.newPage();
    await page.clock.setFixedTime(now());
    const loaded = ['/api/auth/me', '/api/events', '/api/tasks', '/api/expenses'].map(path =>
      page.waitForResponse(r => new URL(r.url()).pathname === path && r.request().method() === 'GET'));
    await page.goto('/');
    for (const response of await Promise.all(loaded)) expect(response.status()).toBe(200);
    await page.getByLabel('日期', { exact: true }).waitFor();
    const review = page.getByRole('region', { name: '每週回顧', exact: true });
    // Earliest red is the absent user feature, with actual count 0 versus expected 1.
    expect(await review.count(), 'The planner must expose weekly review').toBe(1);
    const done = review.getByRole('group', { name: '已完成待辦', exact: true });
    const unfinished = review.getByRole('group', { name: '未完成待辦', exact: true });
    const spending = review.getByRole('group', { name: '分類支出', exact: true });
    async function rowsContain(group: Locator, titles: string[]) {
      const rows = group.getByRole('listitem');
      await expect.poll(() => rows.count()).toBe(titles.length);
      await expect.poll(() => rows.allTextContents()).toEqual(expect.arrayContaining(titles.map(title => expect.stringContaining(title))));
    }
    async function checkWeek(date: string, range: string, finished: string[], pending: string[], categories: Array<[string, string]>, total: string) {
      await page.getByLabel('日期', { exact: true }).fill(date);
      await expect.poll(() => review.textContent()).toContain(range);
      await rowsContain(done, finished);
      await rowsContain(unfinished, pending);
      expect(await done.textContent()).toMatch(new RegExp(`已完成\\s*${finished.length}\\s*項`));
      expect(await unfinished.textContent()).toMatch(new RegExp(`未完成\\s*${pending.length}\\s*項`));
      await rowsContain(spending, categories.map(([category]) => category));
      for (const [category, amount] of categories) {
        expect(await spending.getByRole('listitem').filter({ hasText: category }).textContent()).toContain(amount);
      }
      expect(await spending.textContent()).toMatch(new RegExp(`合計\\s*${total.replace('.', '\\.')}\\b`));
      expect(await review.textContent()).not.toContain('LP015 other account');
    }
    const initialDone = [completedMonday.title, completedSunday.title];
    const initialPending = [monday.title, untouched.title, sunday.title];
    const initialCategories: Array<[string, string]> = [['LP015 food', '0.30'], ['LP015 transport', '10.30']];
    await checkWeek('2026-12-02', '2026-11-30 至 2026-12-06', initialDone, initialPending, initialCategories, '10.60');
    expect(await review.getByRole('checkbox', { name: `延期 ${completedMonday.title}`, exact: true }).count()).toBe(0);
    expect(await review.getByRole('checkbox', { name: `延期 ${unscheduled.title}`, exact: true }).count()).toBe(0);
    expect(await review.getByRole('button', { name: '延至下週', exact: true }).isEnabled()).toBe(false);
    // A Sunday still belongs to this Monday-based week, independently of today's week.
    await checkWeek('2026-12-06', '2026-11-30 至 2026-12-06', initialDone, initialPending, initialCategories, '10.60');
    await checkWeek('2026-12-07', '2026-12-07 至 2026-12-13', [], [nextMonday.title], [['LP015 next expense', '20.05']], '20.05');
    await checkWeek('2026-11-29', '2026-11-23 至 2026-11-29', [], [beforeWeek.title], [['LP015 previous expense', '999.00']], '999.00');
    await checkWeek('2026-12-02', '2026-11-30 至 2026-12-06', initialDone, initialPending, initialCategories, '10.60');
    await review.getByRole('checkbox', { name: `延期 ${monday.title}`, exact: true }).check();
    await review.getByRole('checkbox', { name: `延期 ${sunday.title}`, exact: true }).check();
    await review.getByRole('button', { name: '延至下週', exact: true }).click();
    await rowsContain(unfinished, [untouched.title]);
    await checkWeek('2026-12-02', '2026-11-30 至 2026-12-06', initialDone, [untouched.title], initialCategories, '10.60');
    const shift = (value: string) => new Date(Date.parse(value) + 7 * 86_400_000).toISOString();
    const expectedTasks = originalTasks.map(item => item.id === monday.id || item.id === sunday.id
      ? { ...item, start: shift(item.start!), end: shift(item.end!), reminderAt: shift(item.reminderAt!) } : item);
    const persisted = await list(owner.request, '/api/tasks');
    expect(persisted).toHaveLength(originalTasks.length);
    expect(persisted).toEqual(expect.arrayContaining(expectedTasks));
    expect(await list(owner.request, '/api/expenses')).toEqual(expect.arrayContaining(expenses));
    expect(await list(owner.request, '/api/expenses')).toHaveLength(expenses.length);
    const sql = await database.query('SELECT id,title,starts_at,ends_at,completed,reminder_at FROM tasks WHERE id=ANY($1::uuid[])', [originalTasks.map(item => item.id)]);
    expect(sql.rows).toHaveLength(originalTasks.length);
    for (const expected of expectedTasks) expect(sql.rows.find(row => row.id === expected.id)).toEqual({
      id: expected.id, title: expected.title, starts_at: expected.start ? new Date(expected.start) : null,
      ends_at: expected.end ? new Date(expected.end) : null, completed: expected.completed,
      reminder_at: expected.reminderAt ? new Date(expected.reminderAt) : null,
    });

    await checkWeek('2026-12-07', '2026-12-07 至 2026-12-13', [], [monday.title, sunday.title, nextMonday.title], [['LP015 next expense', '20.05']], '20.05');
    const reloaded = ['/api/tasks', '/api/expenses'].map(path => page.waitForResponse(r =>
      new URL(r.url()).pathname === path && r.request().method() === 'GET'));
    await page.reload();
    for (const response of await Promise.all(reloaded)) expect(response.status()).toBe(200);
    await checkWeek('2026-12-02', '2026-11-30 至 2026-12-06', initialDone, [untouched.title], initialCategories, '10.60');
    await checkWeek('2026-12-13', '2026-12-07 至 2026-12-13', [], [monday.title, sunday.title, nextMonday.title], [['LP015 next expense', '20.05']], '20.05');
    expect(await list(other.request, '/api/tasks')).toEqual([otherTask]);
    expect(await list(other.request, '/api/expenses')).toEqual([otherExpense]);
    const otherPage = await other.newPage();
    await otherPage.clock.setFixedTime(now());
    await otherPage.goto('/');
    await otherPage.getByLabel('日期', { exact: true }).fill('2026-12-02');
    const otherReview = otherPage.getByRole('region', { name: '每週回顧', exact: true });
    await rowsContain(otherReview.getByRole('group', { name: '未完成待辦', exact: true }), [otherTask.title]);
    await rowsContain(otherReview.getByRole('group', { name: '已完成待辦', exact: true }), []);
    await rowsContain(otherReview.getByRole('group', { name: '分類支出', exact: true }), [otherExpense.category]);
    expect(await otherReview.textContent()).toContain('500.00');
    expect(await otherReview.textContent()).not.toContain(untouched.title);
    expect(await otherReview.textContent()).not.toContain('LP015 food');
  } finally {
    try { await browser?.close(); }
    finally {
      try { await app?.close(); }
      finally {
        await database.end();
        try { if (created) await admin.query(`DROP SCHEMA "${schema}" CASCADE`); }
        finally { await admin.end(); }
      }
    }
  }
});
