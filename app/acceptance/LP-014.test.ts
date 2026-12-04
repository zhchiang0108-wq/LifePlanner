import { randomUUID } from 'node:crypto';
import { chromium, type APIRequestContext, type Browser, type Locator } from 'playwright';
import { expect, test } from 'vitest';
import pg from 'pg';
import { startApp, type RunningApp } from '../server';

test('LP-014: today overview links persisted items and follows Taipei reminders, midnight and quick expenses independently of calendar selection', async () => {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw Error('Set TEST_DATABASE_URL to a disposable PostgreSQL database');
  const admin = new pg.Pool({ connectionString: url });
  const schema = 'lp014_' + randomUUID().replaceAll('-', '');
  const db = new URL(url);
  db.searchParams.set('options', '-c search_path=' + schema);
  const instant = (local: string) => new Date(local + '+08:00');
  const now = () => instant('2026-12-02T23:59:58');
  const titles = {
    hidden: 'LP014 hidden tomorrow event', later: 'LP014 later tomorrow event',
    fromYesterday: 'LP014 task crossing into today', intoTomorrow: 'LP014 task crossing into tomorrow',
    tomorrow: 'LP014 tomorrow task', yesterday: 'LP014 yesterday task',
    due: 'LP014 due task reminder', soon: 'LP014 upcoming task reminder',
  };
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
        email: randomUUID() + '@example.test', password: 'LP014-password!42',
      } })).status()).toBe(201);
    }
    async function post(context: APIRequestContext, path: string, data: unknown) {
      const response = await context.post(path, { data });
      expect(response.status(), `Persist fixture at ${path}`).toBe(201);
      return response.json();
    }
    const iso = (local: string) => instant(local).toISOString();
    await register(owner.request);
    await post(owner.request, '/api/events', {
      title: 'LP014 past event', start: iso('2026-12-02T10:00:00'), end: iso('2026-12-02T11:00:00'),
    });
    await post(owner.request, '/api/events', {
      title: titles.hidden, start: iso('2026-12-03T08:00:00'), end: iso('2026-12-03T08:30:00'),
      hidden: true, reminderAt: iso('2026-12-03T00:00:01'),
    });
    await post(owner.request, '/api/events', {
      title: titles.later, start: iso('2026-12-03T09:00:00'), end: iso('2026-12-03T10:00:00'),
    });
    for (const [title, start, end] of [
      [titles.yesterday, '2026-12-01T22:00:00', '2026-12-01T23:30:00'],
      [titles.fromYesterday, '2026-12-01T23:30:00', '2026-12-02T00:30:00'],
      [titles.intoTomorrow, '2026-12-02T23:30:00', '2026-12-03T00:30:00'],
      [titles.tomorrow, '2026-12-03T01:00:00', '2026-12-03T02:00:00'],
    ]) {
      await post(owner.request, '/api/tasks', { title, start: iso(start), end: iso(end) });
    }
    for (const [title, at] of [[titles.due, '2026-12-02T23:50:00'], [titles.soon, '2026-12-02T23:59:59']]) {
      await post(owner.request, '/api/tasks', { title, start: null, end: null, reminderAt: iso(at) });
    }
    for (const [amount, category, date] of [
      ['99.00', 'LP014 yesterday', '2026-12-01'], ['0.10', 'LP014 today', '2026-12-02'],
      ['1.20', 'LP014 tomorrow', '2026-12-03'],
    ]) await post(owner.request, '/api/expenses', { amount, category, date });

    // Independent cookies and real persisted rows must never affect this owner's overview.
    const other = await browser.newContext({ baseURL: app.url, timezoneId: 'Asia/Taipei' });
    await register(other.request);
    await post(other.request, '/api/events', {
      title: 'LP014-other earlier event', start: iso('2026-12-03T07:00:00'), end: iso('2026-12-03T07:30:00'),
      reminderAt: iso('2026-12-02T23:55:00'),
    });
    await post(other.request, '/api/tasks', {
      title: 'LP014-other task', start: iso('2026-12-02T23:00:00'), end: iso('2026-12-02T23:15:00'),
    });
    await post(other.request, '/api/expenses', { amount: '50.00', category: 'LP014-other expense', date: '2026-12-02' });

    const page = await owner.newPage();
    await page.clock.install({ time: instant('2026-12-02T23:59:57') });
    await page.clock.pauseAt(now());
    let navigations = 0;
    page.on('framenavigated', frame => { if (frame === page.mainFrame()) navigations++; });
    const loaded = ['/api/auth/me', '/api/events', '/api/tasks', '/api/expenses'].map(path =>
      page.waitForResponse(r => new URL(r.url()).pathname === path && r.request().method() === 'GET'));
    await page.goto('/');
    for (const response of await Promise.all(loaded)) expect(response.status()).toBe(200);
    await page.getByLabel('行程名稱', { exact: true }).waitFor();
    const overview = page.getByRole('region', { name: '今日總覽', exact: true });
    // Earliest red is the absent user-facing overview, rather than a downstream click timeout.
    expect(await overview.count(), 'The home must expose today overview').toBe(1);
    const next = overview.getByRole('group', { name: '下一個行程', exact: true });
    const todayTasks = overview.getByRole('group', { name: '今日待辦', exact: true });
    const upcoming = overview.getByRole('group', { name: '即將到期的提醒', exact: true });
    const spending = overview.getByRole('group', { name: '今日支出', exact: true });
    const due = overview.getByRole('region', { name: '到期提醒', exact: true });
    expect(await page.getByRole('region', { name: '到期提醒', exact: true }).count()).toBe(1);
    async function rowsContain(region: Locator, expected: string[]) {
      const rows = region.getByRole('listitem');
      await expect.poll(() => rows.count()).toBe(expected.length);
      for (const title of expected) await expect.poll(() => rows.allTextContents())
        .toEqual(expect.arrayContaining([expect.stringContaining(title)]));
    }
    // Hidden changes calendar layout only; the earliest upcoming item is tomorrow.
    await expect.poll(() => next.textContent()).toContain(titles.hidden);
    expect(await next.textContent()).not.toContain(titles.later);
    await rowsContain(todayTasks, [titles.fromYesterday, titles.intoTomorrow]);
    await rowsContain(due, [titles.due]);
    await expect.poll(() => upcoming.textContent()).toContain(titles.soon);
    await expect.poll(() => spending.getByTestId('today-expense-total').textContent()).toBe('0.10');
    expect(await overview.textContent()).not.toContain('LP014-other');

    await next.getByRole('button', { name: '編輯下一個行程', exact: true }).click();
    expect(await page.getByLabel('行程名稱', { exact: true }).inputValue()).toBe(titles.hidden);
    await todayTasks.getByRole('button', { name: `編輯今日待辦 ${titles.intoTomorrow}`, exact: true }).click();
    expect(await page.getByLabel('待辦名稱', { exact: true }).inputValue()).toBe(titles.intoTomorrow);
    await due.getByRole('button', { name: `編輯提醒 ${titles.due}`, exact: true }).click();
    expect(await page.getByLabel('待辦名稱', { exact: true }).inputValue()).toBe(titles.due);
    await upcoming.getByRole('button', { name: '編輯即將到期的提醒', exact: true }).click();
    expect(await page.getByLabel('待辦名稱', { exact: true }).inputValue()).toBe(titles.soon);

    await page.getByLabel('日期', { exact: true }).fill('2026-12-01');
    expect(await spending.getByTestId('today-expense-total').textContent()).toBe('0.10');
    await page.getByRole('region', { name: '快速新增', exact: true })
      .getByRole('button', { name: '記支出', exact: true }).click();
    await page.getByLabel('支出金額', { exact: true }).fill('0.20');
    await page.getByLabel('支出類別', { exact: true }).fill('LP014 quick today');
    await page.getByLabel('支出日期', { exact: true }).fill('2026-12-02');
    const saved = page.waitForResponse(r => new URL(r.url()).pathname === '/api/expenses' && r.request().method() === 'POST');
    await page.getByRole('button', { name: '儲存支出', exact: true }).click();
    const response = await saved;
    expect(response.status()).toBe(201);
    expect(await response.json()).toMatchObject({ amount: '0.20', category: 'LP014 quick today', date: '2026-12-02' });
    await expect.poll(() => spending.getByTestId('today-expense-total').textContent()).toBe('0.30');
    expect(await page.getByLabel('日期', { exact: true }).inputValue()).toBe('2026-12-01');
    await spending.getByRole('button', { name: '查看今日支出', exact: true }).click();
    expect(await page.getByLabel('日期', { exact: true }).inputValue()).toBe('2026-12-02');
    await rowsContain(page.getByRole('region', { name: '支出清單', exact: true }), ['LP014 today', 'LP014 quick today']);

    await page.clock.runFor(1_000);
    await rowsContain(due, [titles.due, titles.soon]);
    await expect.poll(() => upcoming.textContent()).toContain(titles.hidden);
    await upcoming.getByRole('button', { name: '編輯即將到期的提醒', exact: true }).click();
    expect(await page.getByLabel('行程名稱', { exact: true }).inputValue()).toBe(titles.hidden);
    await page.clock.runFor(1_000);
    await rowsContain(todayTasks, [titles.intoTomorrow, titles.tomorrow]);
    await expect.poll(() => spending.getByTestId('today-expense-total').textContent()).toBe('1.20');
    expect(await page.getByLabel('日期', { exact: true }).inputValue()).toBe('2026-12-02');
    await page.clock.runFor(1_000);
    await rowsContain(due, [titles.due, titles.soon, titles.hidden]);
    await expect.poll(() => upcoming.getByRole('button', { name: '編輯即將到期的提醒', exact: true }).count()).toBe(0);
    expect(navigations, 'Overview, source actions, quick save and time changes must work without reload').toBe(1);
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
