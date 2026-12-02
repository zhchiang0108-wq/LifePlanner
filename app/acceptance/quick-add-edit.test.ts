import { randomUUID } from 'node:crypto';
import { chromium, type Browser } from 'playwright';
import { expect, test } from 'vitest';
import pg from 'pg';
import { startApp, type RunningApp } from '../server';

test('quick add creates separate records from existing editors and preserves an unfinished expense', async () => {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw Error('Set TEST_DATABASE_URL to a disposable PostgreSQL database');
  const admin = new pg.Pool({ connectionString: url });
  const schema = 'quick_edit_' + randomUUID().replaceAll('-', '');
  const db = new URL(url);
  db.searchParams.set('options', '-c search_path=' + schema);
  const now = () => new Date('2026-12-02T04:00:00Z');
  let created = false;
  let app: RunningApp | undefined;
  let browser: Browser | undefined;
  try {
    await admin.query(`CREATE SCHEMA "${schema}"`);
    created = true;
    app = await startApp({ databaseUrl: db.href, now });
    browser = await chromium.launch();
    const context = await browser.newContext({ baseURL: app.url, timezoneId: 'Asia/Taipei',
      viewport: { width: 393, height: 851 }, isMobile: true, hasTouch: true });
    expect((await context.request.post('/api/auth/register', { data: {
      email: randomUUID() + '@example.test', password: 'Quick-edit-password!42',
    } })).status()).toBe(201);
    async function seed(path: string, data: unknown) {
      const response = await context.request.post(path, { data });
      expect(response.status()).toBe(201);
      return response.json();
    }
    const originalTask = await seed('/api/tasks', { title: 'Original completed task',
      start: null, end: null, completed: true, reminderAt: '2026-12-03T01:00:00.000Z' });
    const originalEvent = await seed('/api/events', { title: 'Original morning event',
      start: '2026-12-02T00:00:00.000Z', end: '2026-12-02T01:00:00.000Z',
      reminderAt: '2026-12-01T23:30:00.000Z' });
    const page = await context.newPage();
    await page.clock.setFixedTime(now());
    const writes: string[] = [];
    page.on('request', request => {
      const path = new URL(request.url()).pathname;
      if (/^\/api\/(tasks|events)(\/[^/]+)?$/.test(path) && ['POST', 'PATCH'].includes(request.method())) {
        writes.push(request.method() + ' ' + path);
      }
    });
    await page.goto('/');
    const quick = page.getByRole('region', { name: '快速新增', exact: true });
    const tasks = page.getByRole('region', { name: '未排程待辦', exact: true });
    const events = page.getByRole('region', { name: '日行程清單', exact: true });
    const taskName = page.getByLabel('待辦名稱', { exact: true });
    const eventName = page.getByLabel('行程名稱', { exact: true });
    async function shortcut(name: string) {
      await quick.getByRole('button', { name, exact: true }).tap();
    }
    async function save(name: string, path: string) {
      // Accept PATCH in the waiter so an accidental overwrite fails an assertion immediately.
      const pending = page.waitForResponse(response =>
        new URL(response.url()).pathname.startsWith(path) && ['POST', 'PATCH'].includes(response.request().method()));
      await page.getByRole('button', { name, exact: true }).tap();
      const response = await pending;
      expect(response.request().method()).toBe('POST');
      expect(new URL(response.url()).pathname).toBe(path);
      expect(response.status()).toBe(201);
      return response.json();
    }

    await tasks.getByTestId('task-' + originalTask.id).getByRole('button', { name: '編輯待辦', exact: true }).tap();
    await expect.poll(() => taskName.inputValue()).toBe(originalTask.title);
    await taskName.fill('Unsaved edit to original task');
    await shortcut('新增待辦');
    await expect.poll(() => taskName.inputValue()).toBe('');
    expect(await page.getByRole('heading', { name: '新增待辦', exact: true }).count()).toBe(1);
    const taskEditor = page.getByRole('region', { name: '待辦編輯', exact: true });
    for (const label of ['開始時間', '結束時間', '待辦提醒時間']) {
      expect(await taskEditor.getByLabel(label, { exact: true }).inputValue()).toBe('');
    }
    await taskName.fill('Second independent task');
    const newTask = await save('儲存待辦', '/api/tasks');
    expect(newTask).toMatchObject({ title: 'Second independent task', start: null, end: null, completed: false });
    expect(newTask.reminderAt ?? null).toBeNull();
    expect(newTask.id).not.toBe(originalTask.id);
    await expect.poll(() => tasks.getByRole('listitem').count()).toBe(2);

    await events.getByTestId('event-' + originalEvent.id).getByRole('button').tap();
    await expect.poll(() => eventName.inputValue()).toBe(originalEvent.title);
    await eventName.fill('Unsaved edit to original event');
    await shortcut('新增行程');
    await expect.poll(() => eventName.inputValue()).toBe('');
    expect(await page.getByRole('heading', { name: '新增行程', exact: true }).count()).toBe(1);
    expect(await page.getByLabel('行程提醒時間', { exact: true }).inputValue()).toBe('');
    expect(await page.getByRole('button', { name: '刪除行程', exact: true }).count()).toBe(0);
    await eventName.fill('Second independent event');
    await page.getByLabel('開始時間', { exact: true }).fill('2026-12-02T15:00');
    await page.getByLabel('結束時間', { exact: true }).fill('2026-12-02T16:00');
    const newEvent = await save('儲存行程', '/api/events');
    expect(newEvent).toMatchObject({ title: 'Second independent event',
      start: '2026-12-02T07:00:00.000Z', end: '2026-12-02T08:00:00.000Z' });
    expect(newEvent.reminderAt ?? null).toBeNull();
    expect(newEvent.id).not.toBe(originalEvent.id);
    await expect.poll(() => events.getByRole('listitem').count()).toBe(2);
    expect(writes).toEqual(['POST /api/tasks', 'POST /api/events']);
    for (const [path, original, added] of [
      ['/api/tasks', originalTask, newTask], ['/api/events', originalEvent, newEvent],
    ] as const) {
      const response = await context.request.get(path);
      expect(response.status()).toBe(200);
      const rows = await response.json();
      expect(rows).toHaveLength(2);
      expect(rows).toEqual(expect.arrayContaining([original, added]));
    }

    await shortcut('記支出');
    await page.getByLabel('支出金額', { exact: true }).fill('85.50');
    await page.getByLabel('支出類別', { exact: true }).fill('Unfinished lunch');
    await page.getByLabel('支出日期', { exact: true }).fill('2026-12-03');
    await shortcut('新增待辦');
    // A different selected day must not replace a date already chosen in the draft.
    await page.getByLabel('日期', { exact: true }).fill('2026-12-04');
    await shortcut('記支出');
    expect(await page.getByLabel('支出金額', { exact: true }).inputValue()).toBe('85.50');
    expect(await page.getByLabel('支出類別', { exact: true }).inputValue()).toBe('Unfinished lunch');
    expect(await page.getByLabel('支出日期', { exact: true }).inputValue()).toBe('2026-12-03');
    const expense = await save('儲存支出', '/api/expenses');
    expect(expense).toMatchObject({ amount: '85.50', category: 'Unfinished lunch', date: '2026-12-03' });
    const response = await context.request.get('/api/expenses');
    expect(response.status()).toBe(200);
    expect(await response.json()).toEqual([expense]);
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
