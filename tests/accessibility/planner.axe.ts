import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import axe, { type AxeResults } from 'axe-core';
import pg from 'pg';
import { chromium, devices, type Browser, type Page } from 'playwright';
import { startApp, type RunningApp } from '../../app/server.ts';

const date = '2026-12-09';
const now = () => new Date(`${date}T10:00:00+08:00`);
const credentials = { email: 'axe@example.test', password: 'Axe-planner-fixture!42' };
const eventTitle = '無障礙測試行程';
const taskTitle = '無障礙測試待辦';
const expenseCategory = '無障礙測試支出';
const directory = join('test-results', 'accessibility');

async function audit(page: Page, name: string) {
  await page.addScriptTag({ content: axe.source });
  const result = await page.evaluate(() => {
    const browserAxe = (window as Window & { axe?: typeof axe }).axe;
    if (!browserAxe) throw new Error('Axe-core did not load in Chromium');
    return browserAxe.run({ runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } });
  }) satisfies AxeResults;
  await writeFile(join(directory, `${name}.json`), JSON.stringify(result, null, 2) + '\n');
  const findings = result.violations.flatMap(rule => rule.nodes.map(node =>
    `${name}: ${rule.id} at ${node.target.join(' ')}\n${node.failureSummary ?? rule.help}`));
  return { result, findings };
}

test('axe-core scans sign-in, desktop planner and mobile planner against WCAG 2.1 A and AA rules', { timeout: 90_000 }, async t => {
  const connectionString = process.env.TEST_DATABASE_URL;
  assert.ok(connectionString, 'TEST_DATABASE_URL must point to a disposable PostgreSQL test database');
  const admin = new pg.Pool({ connectionString });
  const schema = `planner_axe_${randomUUID().replaceAll('-', '')}`;
  const databaseUrl = new URL(connectionString);
  databaseUrl.searchParams.set('options', `-c search_path=${schema}`);
  let schemaCreated = false;
  let app: RunningApp | undefined;
  let browser: Browser | undefined;

  try {
    await admin.query(`CREATE SCHEMA "${schema}"`);
    schemaCreated = true;
    app = await startApp({ databaseUrl: databaseUrl.href, now });
    browser = await chromium.launch();
    const context = { baseURL: app.url, timezoneId: 'Asia/Taipei', reducedMotion: 'reduce' } as const;
    const desktop = await browser.newPage({ ...context, viewport: { width: 1440, height: 960 } });
    const mobile = await browser.newPage({ ...devices['Pixel 7'], ...context });
    for (const page of [desktop, mobile]) {
      page.setDefaultTimeout(8_000);
      page.setDefaultNavigationTimeout(15_000);
      await page.clock.setFixedTime(now());
    }
    await mkdir(directory, { recursive: true });
    await desktop.goto('/login');
    await desktop.getByRole('heading', { name: '登入帳號', exact: true }).waitFor();
    await desktop.getByLabel('電子郵件', { exact: true }).waitFor();
    await desktop.getByLabel('密碼', { exact: true }).waitFor();
    const findings: string[] = [];
    async function checkPage(page: Page, name: string) {
      const auditResult = await audit(page, name);
      const { violations, incomplete, passes } = auditResult.result;
      t.diagnostic(`${name}: ${violations.length} violated rules (${auditResult.findings.length} affected nodes), ${passes.length} passed rules, ${incomplete.length} rules to review manually`);
      findings.push(...auditResult.findings);
    }
    await checkPage(desktop, 'sign-in');

    const register = await desktop.request.post('/api/auth/register', { data: credentials });
    assert.equal(register.status(), 201, 'Register the disposable audit account');
    for (const [path, data] of [
      ['/api/events', { title: eventTitle, start: `${date}T05:00:00Z`, end: `${date}T06:00:00Z` }],
      ['/api/tasks', { title: taskTitle, start: null, end: null, completed: false }],
      ['/api/expenses', { amount: '85.00', category: expenseCategory, date }],
    ] as const) {
      const response = await desktop.request.post(path, { data });
      assert.equal(response.status(), 201, `Seed ${path}`);
    }
    const login = await mobile.request.post('/api/auth/login', { data: credentials });
    assert.equal(login.status(), 200, 'Sign in the independent mobile browser context');

    for (const [page, name] of [[desktop, 'desktop-planner'], [mobile, 'mobile-planner']] as const) {
      await page.goto('/');
      await page.getByRole('heading', { name: '行事曆', exact: true }).waitFor();
      await page.getByText(eventTitle, { exact: true }).first().waitFor();
      await page.getByText(taskTitle, { exact: true }).first().waitFor();
      await page.getByTestId('today-expense-total').filter({ hasText: /^85\.00$/ }).waitFor();
      await checkPage(page, name);

      const occupiedSlot = page.getByRole('button', { name: `新增行程 ${date} 13:00`, exact: true });
      await occupiedSlot.focus();
      const plusVisibleOnFocus = await occupiedSlot.evaluate(button => {
        const glyph = document.createRange();
        glyph.selectNodeContents(button);
        const { x, y, width, height } = glyph.getBoundingClientRect();
        return button.matches(':focus-visible') &&
          document.elementFromPoint(x + width / 2, y + height / 2) === button;
      });
      assert.ok(plusVisibleOnFocus, `${name} exposes the add control in the occupied calendar slot on keyboard focus`);

      await page.getByRole('button', { name: '月', exact: true }).click();
      await page.getByRole('grid', { name: '月行事曆', exact: true }).waitFor();
      await checkPage(page, `${name}-month`);
    }
    assert.deepEqual(findings, [], 'Axe-core found accessibility violations');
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
