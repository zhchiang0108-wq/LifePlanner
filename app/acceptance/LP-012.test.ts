import { randomUUID } from 'node:crypto';
import { chromium, type APIRequestContext, type Browser, type Page } from 'playwright';
import { expect, test } from 'vitest';
import pg from 'pg';
import { startApp, type RunningApp } from '../server';

test('LP-012: expenses persist by account and total exact cents across Monday week boundaries', async () => {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw Error('Set TEST_DATABASE_URL to a disposable PostgreSQL database');
  const admin = new pg.Pool({ connectionString: url });
  const schema = 'lp012_' + randomUUID().replaceAll('-', '');
  const db = new URL(url);
  db.searchParams.set('options', '-c search_path=' + schema);
  const database = new pg.Pool({ connectionString: db.href });
  const credentials = { email: randomUUID() + '@example.test', password: 'LP012-password!42' };
  const inputs = [
    { amount: '120.00', category: '午餐', date: '2026-12-06' },
    { amount: '0.10', category: '交通', date: '2026-12-06' },
    { amount: '0.10', category: '早餐', date: '2026-12-07' },
    { amount: '0.20', category: '交通', date: '2026-12-07' },
    { amount: '10.30', category: '文具', date: '2026-12-09' },
    { amount: '999.00', category: '下週購物', date: '2026-12-14' },
  ];
  let created = false;
  let app: RunningApp | undefined;
  let browser: Browser | undefined;
  try {
    await admin.query(`CREATE SCHEMA "${schema}"`);
    created = true;
    app = await startApp({ databaseUrl: db.href });
    browser = await chromium.launch();
    const owner = await browser.newContext({ timezoneId: 'Asia/Taipei', baseURL: app.url });
    const registration = await owner.request.post('/api/auth/register', { data: credentials });
    expect(registration.status()).toBe(201);
    const user = (await registration.json()).user;
    const page = await owner.newPage();
    await page.goto('/');
    await page.getByLabel('行程名稱', { exact: true }).waitFor();
    // Missing product UI must fail an assertion before any expense click or API call.
    expect(await page.getByLabel('支出金額', { exact: true }).count(), 'The planner must offer an expense editor').toBe(1);

    async function list(context: APIRequestContext) {
      const response = await context.get('/api/expenses');
      expect(response.status()).toBe(200);
      return response.json();
    }
    async function reload(target: Page) {
      const loaded = target.waitForResponse(r => new URL(r.url()).pathname === '/api/expenses' && r.request().method() === 'GET');
      await target.reload();
      expect((await loaded).status()).toBe(200);
      await target.getByLabel('支出金額', { exact: true }).waitFor();
    }
    async function checkDay(target: Page, date: string, dayTotal: string, weekTotal: string, rows: typeof inputs) {
      await target.getByLabel('日期', { exact: true }).fill(date);
      await expect.poll(() => target.getByTestId('expense-day-total').textContent()).toBe(dayTotal);
      await expect.poll(() => target.getByTestId('expense-week-total').textContent()).toBe(weekTotal);
      const items = target.getByRole('region', { name: '支出清單', exact: true }).getByRole('listitem');
      expect(await items.count()).toBe(rows.length);
      for (const input of rows) {
        const text = await items.filter({ hasText: input.category }).innerText();
        expect(text).toContain(input.amount);
        expect(text).toContain(input.date);
      }
    }
    const saved: Array<(typeof inputs)[number] & { id: string }> = [];
    for (const input of inputs) {
      await page.getByLabel('支出金額', { exact: true }).fill(input.amount);
      await page.getByLabel('支出類別', { exact: true }).fill(input.category);
      await page.getByLabel('支出日期', { exact: true }).fill(input.date);
      const posted = page.waitForResponse(r => new URL(r.url()).pathname === '/api/expenses' && r.request().method() === 'POST');
      await page.getByRole('button', { name: '儲存支出', exact: true }).click();
      const response = await posted;
      expect(response.status()).toBe(201);
      const expense = await response.json();
      expect(expense).toMatchObject({ ...input, id: expect.any(String) });
      saved.push(expense);
      await page.getByLabel('日期', { exact: true }).fill(input.date);
      await expect.poll(() => page.getByRole('region', { name: '支出清單', exact: true })
        .getByRole('listitem').filter({ hasText: input.category }).count()).toBe(1);
    }
    expect(new Set(saved.map(expense => expense.id)).size).toBe(inputs.length);
    await reload(page);
    expect(await list(owner.request)).toEqual(expect.arrayContaining(saved));
    expect(await list(owner.request)).toHaveLength(inputs.length);
    await checkDay(page, '2026-12-06', '120.10', '120.10', inputs.slice(0, 2));
    await checkDay(page, '2026-12-07', '0.30', '10.60', inputs.slice(2, 4));
    await checkDay(page, '2026-12-09', '10.30', '10.60', inputs.slice(4, 5));
    await checkDay(page, '2026-12-13', '0.00', '10.60', []);
    await checkDay(page, '2026-12-14', '999.00', '999.00', inputs.slice(5));
    await checkDay(page, '2026-11-30', '0.00', '120.10', []);

    // Separate sessions read PostgreSQL-backed data and never another account's totals.
    const same = await browser.newContext({ timezoneId: 'Asia/Taipei', baseURL: app.url });
    expect((await same.request.post('/api/auth/login', { data: credentials })).status()).toBe(200);
    const second = await same.newPage();
    await second.goto('/');
    await reload(second);
    expect(await list(same.request)).toEqual(expect.arrayContaining(saved));
    await checkDay(second, '2026-12-07', '0.30', '10.60', inputs.slice(2, 4));
    const other = await browser.newContext({ timezoneId: 'Asia/Taipei', baseURL: app.url });
    expect((await other.request.post('/api/auth/register', { data: { ...credentials, email: randomUUID() + '@example.test' } })).status()).toBe(201);
    expect(await list(other.request)).toEqual([]);
    const forgedRead = await other.request.get('/api/expenses?userId=' + encodeURIComponent(user.id));
    expect(forgedRead.status()).toBe(200);
    expect(await forgedRead.json()).toEqual([]);
    const otherInput = { amount: '50.00', category: '他人支出', date: '2026-12-07' };
    expect((await other.request.post('/api/expenses', { data: { ...otherInput, userId: user.id } })).status()).toBe(201);
    const otherPage = await other.newPage();
    await otherPage.goto('/');
    await reload(otherPage);
    await checkDay(otherPage, '2026-12-07', '50.00', '50.00', [otherInput]);
    await reload(second);
    await checkDay(second, '2026-12-07', '0.30', '10.60', inputs.slice(2, 4));

    const anonymous = await browser.newContext({ baseURL: app.url });
    expect((await anonymous.request.get('/api/expenses')).status()).toBe(401);
    expect((await anonymous.request.post('/api/expenses', { data: inputs[0] })).status()).toBe(401);
    for (const patch of [
      { amount: '0' }, { amount: '-1' }, { amount: 'abc' }, { amount: '0.001' },
      { category: ' ' }, { date: '2026-02-30' }, { date: '2026-12-07T00:00:00Z' },
    ]) {
      expect((await owner.request.post('/api/expenses', { data: { ...inputs[0], ...patch } })).status()).toBe(400);
    }
    expect(await list(owner.request)).toEqual(expect.arrayContaining(saved));
    expect(await list(owner.request)).toHaveLength(inputs.length);
    expect((await database.query('SELECT count(*)::int AS count FROM expenses')).rows).toEqual([{ count: inputs.length + 1 }]);
    await reload(second);
    await checkDay(second, '2026-12-07', '0.30', '10.60', inputs.slice(2, 4));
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
