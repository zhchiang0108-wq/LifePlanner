import { randomUUID } from 'node:crypto';
import { chromium, type Browser } from 'playwright';
import { expect, test } from 'vitest';
import pg from 'pg';
import { startApp, type RunningApp } from '../server';
import type { PlannerTask } from '../shared';

test('weekly review refreshes a stale selection without moving the other selected task', async () => {
  const databaseUrl = process.env.TEST_DATABASE_URL;
  if (!databaseUrl) throw new Error('Set TEST_DATABASE_URL to a disposable PostgreSQL database');
  const admin = new pg.Pool({ connectionString: databaseUrl });
  const schema = 'review_' + randomUUID().replaceAll('-', '');
  const db = new URL(databaseUrl);
  db.searchParams.set('options', '-c search_path=' + schema);
  const now = new Date('2026-12-09T12:00:00+08:00');
  let schemaCreated = false;
  let app: RunningApp | undefined;
  let browser: Browser | undefined;

  try {
    await admin.query(`CREATE SCHEMA "${schema}"`);
    schemaCreated = true;
    app = await startApp({ databaseUrl: db.href, now: () => now });
    browser = await chromium.launch();
    const settings = { baseURL: app.url, timezoneId: 'Asia/Taipei' };
    const first = await browser.newContext(settings);
    const second = await browser.newContext(settings);
    const credentials = { email: randomUUID() + '@example.test', password: 'weekly-review-password!42' };
    expect((await first.request.post('/api/auth/register', { data: credentials })).status()).toBe(201);
    expect((await second.request.post('/api/auth/login', { data: credentials })).status()).toBe(200);

    async function createTask(title: string, start: string, end: string): Promise<PlannerTask> {
      const response = await first.request.post('/api/tasks', { data: { title, start, end, completed: false } });
      expect(response.status()).toBe(201);
      return response.json();
    }
    const stale = await createTask('Task moved elsewhere', '2026-12-08T09:00:00+08:00', '2026-12-08T10:00:00+08:00');
    const untouched = await createTask('Task that must stay', '2026-12-09T09:00:00+08:00', '2026-12-09T10:00:00+08:00');
    const page = await first.newPage();
    await page.clock.setFixedTime(now);
    await page.goto('/');
    const review = page.getByRole('region', { name: '每週回顧', exact: true });
    const staleSelection = review.getByRole('checkbox', { name: `延期 ${stale.title}`, exact: true });
    const untouchedSelection = review.getByRole('checkbox', { name: `延期 ${untouched.title}`, exact: true });
    const defer = review.getByRole('button', { name: '延至下週', exact: true });
    await staleSelection.check();
    await untouchedSelection.check();

    const otherDeferral = await second.request.post('/api/tasks/defer-week', {
      data: { weekStart: '2026-12-07', taskIds: [stale.id] },
    });
    expect(otherDeferral.status()).toBe(200);
    const [rejected, refreshed] = await Promise.all([
      page.waitForResponse(response => new URL(response.url()).pathname === '/api/tasks/defer-week'),
      page.waitForResponse(response => new URL(response.url()).pathname === '/api/tasks' && response.request().method() === 'GET'),
      defer.click(),
    ]);
    expect(rejected.status()).toBe(409);
    expect(refreshed.status()).toBe(200);

    await staleSelection.waitFor({ state: 'detached' });
    await untouchedSelection.waitFor({ state: 'visible' });
    expect(await untouchedSelection.isChecked()).toBe(false);
    expect(await defer.isEnabled()).toBe(false);
    expect(await review.getByRole('alert').textContent()).toBeTruthy();
    const response = await second.request.get('/api/tasks');
    expect(response.status()).toBe(200);
    const persisted: PlannerTask[] = await response.json();
    expect(persisted.find(task => task.id === untouched.id)).toEqual(untouched);
    expect(persisted.find(task => task.id === stale.id)?.start).toBe('2026-12-15T01:00:00.000Z');
  } finally {
    try { await browser?.close(); }
    finally {
      try { await app?.close(); }
      finally {
        try { if (schemaCreated) await admin.query(`DROP SCHEMA "${schema}" CASCADE`); }
        finally { await admin.end(); }
      }
    }
  }
});
