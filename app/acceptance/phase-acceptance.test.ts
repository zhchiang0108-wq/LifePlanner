import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { chromium, request, type Browser, type Page } from 'playwright';
import { expect, test } from 'vitest';
import { startApp, type RunningApp } from '../server';
import type { EventInput, PlannerEvent, PlannerTask } from '../shared';

const now = new Date('2026-12-09T12:00:00+08:00');
const slot = (title: string, start: string, end: string) => ({
  title, start: `${start}:00+08:00`, end: `${end}:00+08:00`,
});

const planner = test.extend<{
  workspace: { app: RunningApp; pool: pg.Pool; schema: string };
  page: Page;
}>({
  workspace: async ({}, use) => {
    const url = process.env.TEST_DATABASE_URL;
    if (!url) throw new Error('Set TEST_DATABASE_URL to a disposable PostgreSQL database');
    const pool = new pg.Pool({ connectionString: url });
    const schema = `phase_${randomUUID().replaceAll('-', '')}`;
    const db = new URL(url);
    db.searchParams.set('options', `-c search_path=${schema}`);
    let app: RunningApp | undefined;
    let created = false;
    try {
      await pool.query(`CREATE SCHEMA "${schema}"`);
      created = true;
      app = await startApp({ databaseUrl: db.href, now: () => now });
      await use({ app, pool, schema });
    } finally {
      try { await app?.close(); }
      finally {
        try { if (created) await pool.query(`DROP SCHEMA "${schema}" CASCADE`); }
        finally { await pool.end(); }
      }
    }
  },
  page: async ({ workspace }, use) => {
    let browser: Browser | undefined;
    try {
      browser = await chromium.launch();
      const ctx = await browser.newContext({ baseURL: workspace.app.url, timezoneId: 'Asia/Taipei' });
      const page = await ctx.newPage();
      await page.clock.setFixedTime(now);
      await use(page);
    } finally { await browser?.close(); }
  },
});

const credentials = { email: 'planner@example.test', password: 'correct-password!42' };

async function createAccount(page: Page) {
  expect((await page.request.post('/api/auth/register', { data: credentials })).status()).toBe(201);
}

function waitForApi(page: Page, path: string, method: string) {
  return page.waitForResponse(response => new URL(response.url()).pathname === path && response.request().method() === method);
}

planner('browser displays failed sign-in and signs out a valid session', async ({ page }) => {
  await page.goto('/');
  await page.waitForURL('**/login');
  const email = page.getByRole('textbox', { name: '電子郵件' });
  const password = page.getByLabel('密碼', { exact: true });
  const login = page.getByRole('button', { name: '登入', exact: true });
  await email.fill(credentials.email);
  await password.fill(credentials.password);
  await login.click();
  const error = page.getByRole('alert');
  await error.waitFor();
  expect(await error.textContent()).toBe('電子郵件或密碼錯誤');

  // Register from a separate client, without adding its cookie to the browser.
  const api = await request.newContext({ baseURL: new URL(page.url()).origin });
  try {
    expect((await api.post('/api/auth/register', { data: credentials })).status()).toBe(201);
    await login.click();
    await page.waitForURL(url => url.pathname === '/');
    await page.getByText(credentials.email, { exact: true }).waitFor();
    await page.getByRole('button', { name: '登出', exact: true }).click();
    await page.waitForURL('**/login');
    expect((await page.request.get('/api/auth/me')).status()).toBe(401);
    expect((await api.get('/api/auth/me')).status()).toBe(200);
    await login.waitFor();
  } finally { await api.dispose(); }
});

planner('browser discloses weekly overlap and moves only the confirmed tasks', async ({ page }) => {
  await createAccount(page);
  const firstTask = slot('Prepare weekly report', '2026-12-08T09:00', '2026-12-08T10:00');
  const secondTask = slot('Review minutes', '2026-12-08T10:00', '2026-12-08T11:00');
  const blocker = slot('Board meeting', '2026-12-15T09:30', '2026-12-15T09:45');
  expect((await page.request.post('/api/events', { data: blocker })).status()).toBe(201);
  const first = await page.request.post('/api/tasks', { data: { ...firstTask, reminderAt: '2026-12-08T08:45:00+08:00' } });
  const second = await page.request.post('/api/tasks', { data: secondTask });
  expect(first.status()).toBe(201);
  expect(second.status()).toBe(201);
  const task: PlannerTask = await first.json();
  const untouched: PlannerTask = await second.json();

  await page.goto('/#weekly-review');
  const review = page.getByRole('region', { name: '每週回顧', exact: true });
  const selected = review.getByRole('checkbox', { name: `延期 ${task.title}`, exact: true });
  const remain = review.getByRole('checkbox', { name: `延期 ${untouched.title}`, exact: true });
  const defer = review.getByRole('button', { name: '延至下週', exact: true });
  await selected.check();
  await remain.check();
  await remain.uncheck();
  const initial = waitForApi(page, '/api/tasks/defer-week', 'POST');
  await defer.click();
  expect((await initial).status()).toBe(409);
  const disclosure = review.getByRole('alert');
  await disclosure.waitFor();
  expect(await disclosure.textContent()).toContain(blocker.title);
  expect(await defer.isEnabled()).toBe(false);
  expect(await (await page.request.get('/api/tasks')).json()).toEqual([task, untouched]);

  const consent = review.getByRole('checkbox', { name: '確認允許延期時段重疊' });
  await consent.check();
  const retried = waitForApi(page, '/api/tasks/defer-week', 'POST');
  await defer.click();
  expect((await retried).status()).toBe(200);
  await selected.waitFor({ state: 'detached' });
  await disclosure.waitFor({ state: 'detached' });
  expect(await remain.isChecked()).toBe(false);
  expect(await (await page.request.get('/api/tasks')).json()).toEqual([untouched, {
    ...task, start: '2026-12-15T01:00:00.000Z', end: '2026-12-15T02:00:00.000Z',
    reminderAt: '2026-12-15T00:45:00.000Z',
  }]);
});

planner('browser reports a task write and reload outage without applying the requested changes', async ({ page, workspace }) => {
  await createAccount(page);
  const response = await page.request.post('/api/tasks', {
    data: slot('Keep the original appointment', '2026-12-09T14:00', '2026-12-09T15:00'),
  });
  expect(response.status()).toBe(201);
  const original: PlannerTask = await response.json();
  await page.goto('/');
  const review = page.getByRole('region', { name: '每週回顧', exact: true });
  const selected = review.getByRole('checkbox', { name: `延期 ${original.title}`, exact: true });
  await selected.check();
  const table = `"${workspace.schema}"`;
  await workspace.pool.query(`ALTER TABLE ${table}.tasks RENAME TO tasks_unavailable`);
  try {
    const rejected = waitForApi(page, '/api/tasks/defer-week', 'POST');
    const failedReload = waitForApi(page, '/api/tasks', 'GET');
    const defer = review.getByRole('button', { name: '延至下週', exact: true });
    await defer.click();
    expect((await rejected).status()).toBe(500);
    expect((await failedReload).status()).toBe(500);
    await review.getByText('服務暫時無法使用；待辦重新載入失敗：服務暫時無法使用', { exact: true }).waitFor();
    expect(await defer.isEnabled()).toBe(false);
    await review.getByText('待辦暫時無法載入', { exact: true }).first().waitFor();
  } finally { await workspace.pool.query(`ALTER TABLE ${table}.tasks_unavailable RENAME TO tasks`); }
  expect(await (await page.request.get('/api/tasks')).json()).toEqual([original]);
});

planner('invalid API submissions leave the account state unchanged', async ({ workspace }) => {
  const api = await request.newContext({ baseURL: workspace.app.url });
  try {
    const invalid = await api.post('/api/auth/register');
    expect(invalid.status()).toBe(400);
    expect((await api.post('/api/auth/register', { data: credentials })).status()).toBe(201);
    const event = slot('Original appointment', '2026-12-10T09:00', '2026-12-10T10:00');
    const created = await api.post('/api/events', { data: event });
    expect(created.status()).toBe(201);
    const original = await created.json();
    const path = `/api/events/${original.id}`;

    expect((await api.post('/api/events', { headers: { 'Content-Type': 'application/json' }, data: '{' })).status()).toBe(400);
    expect((await api.post('/api/events', { data: { ...event, title: 'X'.repeat(17_000) } })).status()).toBe(413);
    expect((await api.post('/api/events', { headers: { Origin: 'https://other.example.test' }, data: event })).status()).toBe(403);
    expect((await api.post('/api/events')).status()).toBe(400);
    expect((await api.patch(path, { data: { ...event, allDay: true } })).status()).toBe(400);
    expect((await api.get('/api/events/invalid-id')).status()).toBe(404);
    expect((await api.patch('/api/events/invalid-id', { data: event })).status()).toBe(404);
    expect((await api.delete('/api/events/invalid-id')).status()).toBe(404);
    expect((await api.post('/api/tasks', { data: [] })).status()).toBe(400);
    expect((await api.post('/api/tasks/defer-week', { data: { weekStart: 'invalid', taskIds: [randomUUID()] } })).status()).toBe(400);
    expect((await api.post('/api/conflicts')).status()).toBe(400);
    expect((await api.post('/api/conflicts', { data: { kind: 'events', id: randomUUID(), input: event } })).status()).toBe(404);
    expect(await (await api.get('/api/events')).json()).toEqual([original]);
    expect(await (await api.get('/api/tasks')).json()).toEqual([]);
  } finally { await api.dispose(); }
});

planner('editing a one-off event into a series retains reminder offset and protects historical occurrences', async ({ page }) => {
  await createAccount(page);
  const api = page.request;
  const single = slot('Single study session', '2026-12-07T09:00', '2026-12-07T10:00');
  const response = await api.post('/api/events', { data: { ...single, reminderAt: '2026-12-07T08:45:00+08:00' } });
  expect(response.status()).toBe(201);
  const original: PlannerEvent = await response.json();
  const path = `/api/events/${original.id}`;
  const proposal: EventInput = {
    ...slot('Weekly study session', '2026-12-07T11:00', '2026-12-07T12:00'),
    recurrence: { frequency: 'weekly', weekdays: [1], until: '2026-12-14' },
  };
  const emptySeries = { ...proposal, recurrence: { ...proposal.recurrence, weekdays: [2], until: '2026-12-07' } };
  expect((await api.post('/api/conflicts', { data: { kind: 'events', input: emptySeries } })).status()).toBe(400);
  expect((await api.post('/api/events', { data: emptySeries })).status()).toBe(400);
  expect((await api.patch(path, { data: proposal })).status()).toBe(200);
  const events: PlannerEvent[] = await (await api.get('/api/events')).json();
  expect(events).toHaveLength(2);
  const [historical, future] = events;
  expect(historical).toMatchObject({ id: original.id, title: proposal.title, reminderAt: '2026-12-07T02:45:00.000Z' });
  expect(future).toMatchObject({ seriesId: historical.seriesId, reminderAt: '2026-12-14T02:45:00.000Z' });
  await page.goto('/#search');
  const results = page.getByRole('group', { name: '行程與待辦搜尋結果' });
  const search = results.getByRole('searchbox', { name: '行程與待辦關鍵字' });
  const historicalResult = results.getByRole('button', { name: /Weekly study session/ }).filter({ hasText: '2026-12-07' });
  await search.fill('missing title');
  await results.getByText('找不到符合關鍵字的行程或待辦。', { exact: true }).waitFor();
  await search.fill(historical.title);
  await historicalResult.click();
  await page.getByText('已開啟過去行程；編輯欄位顯示下一筆未來行程的設定。', { exact: true }).waitFor();
  expect(await page.getByLabel('開始時間', { exact: true }).inputValue()).toBe('2026-12-14T11:00');

  expect((await api.delete(`/api/events/${future.id}`)).status()).toBe(200);
  const lateEdit = await api.patch(path, { data: { ...single, title: 'Do not revive completed series' } });
  expect(lateEdit.status()).toBe(200);
  expect(await lateEdit.json()).toEqual(historical);
  expect(await (await api.get('/api/events')).json()).toEqual([historical]);

  await page.reload();
  await search.fill(historical.title);
  await historicalResult.click();
  await page.getByText('此系列已無未來行程，僅供檢視。', { exact: true }).waitFor();
  expect(await page.getByRole('button', { name: '儲存系列' }).isEnabled()).toBe(false);
  expect(await page.getByRole('button', { name: '刪除系列' }).isEnabled()).toBe(false);
});

planner('expense validation preserves the draft and leaves existing records intact', async ({ page }) => {
  await createAccount(page);
  const api = page.request;
  const expense = { category: 'Travel', amount: '12.25', date: '2026-12-09' };
  const saved = await api.post('/api/expenses', { data: expense });
  expect(saved.status()).toBe(201);
  const original = await saved.json();
  await page.goto('/#expenses');
  const heading = page.getByRole('heading', { name: '記帳', exact: true });
  await expect.poll(() => heading.evaluate(node => node === document.activeElement)).toBe(true);
  const editor = page.getByRole('region', { name: '記錄支出' });
  const amount = editor.getByLabel('支出金額');
  const category = editor.getByLabel('支出類別');
  const save = editor.getByRole('button', { name: '儲存支出' });
  await amount.fill('2.001');
  await category.fill('Lunch');
  await save.click();
  await editor.getByRole('alert').waitFor();
  expect(await amount.inputValue()).toBe('2.001');
  expect(await category.inputValue()).toBe('Lunch');
  expect(await (await api.get('/api/expenses')).json()).toEqual([original]);
  await amount.fill('2.01');
  const request = waitForApi(page, '/api/expenses', 'POST');
  await save.click();
  expect((await request).status()).toBe(201);
  await editor.getByRole('alert').waitFor({ state: 'detached' });
  await expect.poll(() => page.getByTestId('expense-day-total').textContent()).toBe('14.26');
});
