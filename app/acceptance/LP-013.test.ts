import { randomUUID } from 'node:crypto';
import { chromium, type Browser, type Locator } from 'playwright';
import { expect, test } from 'vitest';
import pg from 'pg';
import { startApp, type RunningApp } from '../server';

test('LP-013: mobile home quick actions save expenses, tasks and events and refresh their persisted lists', async () => {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw Error('Set TEST_DATABASE_URL to a disposable PostgreSQL database');
  const admin = new pg.Pool({ connectionString: url });
  const schema = 'lp013_' + randomUUID().replaceAll('-', '');
  const db = new URL(url);
  db.searchParams.set('options', '-c search_path=' + schema);
  const now = () => new Date('2026-12-02T04:00:00Z');
  const date = '2026-12-02';
  const category = 'LP-013 午餐';
  const taskTitle = 'LP-013 買文具';
  const eventTitle = 'LP-013 下午討論';
  let created = false;
  let app: RunningApp | undefined;
  let browser: Browser | undefined;
  try {
    await admin.query(`CREATE SCHEMA "${schema}"`);
    created = true;
    app = await startApp({ databaseUrl: db.href, now });
    browser = await chromium.launch();
    const context = await browser.newContext({
      baseURL: app.url, timezoneId: 'Asia/Taipei',
      viewport: { width: 393, height: 851 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2.75,
    });
    expect((await context.request.post('/api/auth/register', { data: {
      email: randomUUID() + '@example.test', password: 'LP013-password!42',
    } })).status()).toBe(201);
    const page = await context.newPage();
    await page.clock.setFixedTime(now());
    let navigations = 0;
    page.on('framenavigated', frame => { if (frame === page.mainFrame()) navigations++; });
    const loaded = ['/api/auth/me', '/api/events', '/api/tasks', '/api/expenses'].map(path =>
      page.waitForResponse(r => new URL(r.url()).pathname === path && r.request().method() === 'GET'));
    await page.goto('/');
    for (const response of await Promise.all(loaded)) expect(response.status()).toBe(200);
    await page.getByLabel('行程名稱', { exact: true }).waitFor();
    const quick = page.getByRole('region', { name: '快速新增', exact: true });
    // The red phase reports the missing product feature as count 0 versus 1.
    expect(await quick.count(), 'The mobile home must expose quick add').toBe(1);

    async function inViewport(control: Locator) {
      await expect.poll(() => control.evaluate(element => {
        const box = element.getBoundingClientRect();
        return box.width > 0 && box.height > 0 && box.top >= 0 && box.left >= 0
          && box.bottom <= window.innerHeight && box.right <= window.innerWidth;
      })).toBe(true);
    }
    async function homeActions() {
      await page.evaluate(() => window.scrollTo(0, 0));
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
      await inViewport(quick);
      for (const name of ['記支出', '新增待辦', '新增行程']) {
        const button = quick.getByRole('button', { name, exact: true });
        expect(await button.count()).toBe(1);
        await inViewport(button);
        expect(await button.isEnabled()).toBe(true);
      }
    }
    async function open(name: string, editor: Locator) {
      await homeActions();
      await quick.getByRole('button', { name, exact: true }).tap();
      await expect.poll(() => editor.evaluate(element => element === document.activeElement)).toBe(true);
      await inViewport(editor);
    }
    async function save(name: string, path: string) {
      const posted = page.waitForResponse(r => new URL(r.url()).pathname === path && r.request().method() === 'POST');
      await page.getByRole('button', { name, exact: true }).tap();
      const response = await posted;
      expect(response.status()).toBe(201);
      return response.json();
    }
    const expenseRows = page.getByRole('region', { name: '支出清單', exact: true }).getByRole('listitem');
    const taskRows = page.getByRole('region', { name: '未排程待辦', exact: true }).getByRole('listitem');
    const eventRows = page.getByRole('region', { name: '日行程清單', exact: true }).getByRole('listitem');
    expect(await expenseRows.count()).toBe(0);
    expect(await taskRows.count()).toBe(0);
    expect(await eventRows.count()).toBe(0);

    const amount = page.getByLabel('支出金額', { exact: true });
    await open('記支出', amount);
    await amount.fill('120');
    await page.getByLabel('支出類別', { exact: true }).fill(category);
    await page.getByLabel('支出日期', { exact: true }).fill(date);
    const expense = await save('儲存支出', '/api/expenses');
    expect(expense).toMatchObject({ id: expect.any(String), amount: '120.00', category, date });
    await expect.poll(() => expenseRows.count()).toBe(1);
    expect(await expenseRows.innerText()).toContain(category);
    expect(await expenseRows.innerText()).toContain('120.00');

    const taskName = page.getByLabel('待辦名稱', { exact: true });
    await open('新增待辦', taskName);
    await taskName.fill(taskTitle);
    const taskEditor = page.getByRole('region', { name: '待辦編輯', exact: true });
    expect(await taskEditor.getByLabel('開始時間', { exact: true }).inputValue()).toBe('');
    expect(await taskEditor.getByLabel('結束時間', { exact: true }).inputValue()).toBe('');
    const task = await save('儲存待辦', '/api/tasks');
    expect(task).toMatchObject({ id: expect.any(String), title: taskTitle, start: null, end: null, completed: false });
    await expect.poll(() => taskRows.count()).toBe(1);
    expect(await taskRows.innerText()).toContain(taskTitle);

    const eventName = page.getByLabel('行程名稱', { exact: true });
    await open('新增行程', eventName);
    await eventName.fill(eventTitle);
    await page.getByLabel('開始時間', { exact: true }).fill(date + 'T15:00');
    await page.getByLabel('結束時間', { exact: true }).fill(date + 'T16:00');
    // An unscheduled task cannot conflict with this event: no overlap override is needed.
    expect(await page.getByLabel('確認允許時段重疊', { exact: true }).isChecked()).toBe(false);
    const event = await save('儲存行程', '/api/events');
    expect(event).toMatchObject({ id: expect.any(String), title: eventTitle,
      start: '2026-12-02T07:00:00.000Z', end: '2026-12-02T08:00:00.000Z' });
    await expect.poll(() => eventRows.count()).toBe(1);
    expect(await eventRows.innerText()).toContain(eventTitle);
    expect(await eventRows.innerText()).toContain(date + ' 15:00');
    expect(navigations, 'All three lists must update without document reload').toBe(1);

    // Read the real persisted rows after a fresh document load; exact lists reject duplicates.
    const reloaded = ['/api/events', '/api/tasks', '/api/expenses'].map(path =>
      page.waitForResponse(r => new URL(r.url()).pathname === path && r.request().method() === 'GET'));
    await page.reload();
    for (const response of await Promise.all(reloaded)) expect(response.status()).toBe(200);
    await expect.poll(() => expenseRows.allTextContents()).toEqual([expect.stringContaining(category)]);
    await expect.poll(() => taskRows.allTextContents()).toEqual([expect.stringContaining(taskTitle)]);
    await expect.poll(() => eventRows.allTextContents()).toEqual([expect.stringContaining(eventTitle)]);
    await homeActions();
    for (const [path, expected] of [['/api/expenses', expense], ['/api/tasks', task], ['/api/events', event]] as const) {
      const response = await context.request.get(path);
      expect(response.status()).toBe(200);
      expect(await response.json()).toEqual([expected]);
    }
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
