import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium, devices, type APIRequestContext, type Browser, type Locator, type Page } from 'playwright';
import pg from 'pg';
import { expect, test } from 'vitest';
import { startApp, type RunningApp } from '../server';

const today = '2024-01-31';
const selected = '2024-01-30';
const now = () => new Date(`${today}T10:00:00+08:00`);
const email = 'month-demo@example.test';
const credentials = { email, password: 'Planner-month-demo!42' };
const review = '一月專題回顧';
const task = '整理專題筆記';
const overnight = '跨日資料備份';
const midnightEnd = '午夜結束的場地預約';
const hidden = '私人行程';

const button = (scope: Locator | Page, name: string) => scope.getByRole('button', { name, exact: true });
const dateField = (page: Page) => page.getByLabel('日期', { exact: true });
const calendar = (page: Page, view: '日' | '週' | '月') => page.getByRole('grid', { name: `${view}行事曆`, exact: true });
const dayList = (page: Page) => page.getByRole('region', { name: '日行程清單', exact: true });
const dateName = (date: string) => new RegExp(`^${date}`);
const dateCell = (grid: Locator, date: string) => grid.getByRole('gridcell')
  .filter({ has: grid.page().getByRole('button', { name: dateName(date) }) });
const dateButton = (grid: Locator, date: string) => dateCell(grid, date).getByRole('button', { name: dateName(date) });

async function expectSelected(page: Page, date: string) {
  const grid = calendar(page, '月');
  const selectedButton = dateButton(grid, date);
  await selectedButton.waitFor();
  expect(await selectedButton.getAttribute('aria-pressed'), `Select ${date} in the month grid`).toBe('true');
  expect(await grid.getByRole('button', { pressed: true }).count()).toBe(1);
  expect(await dateField(page).inputValue()).toBe(date);
}

async function post(request: APIRequestContext, path: string, data: unknown, status = 201) {
  const response = await request.post(path, { data, timeout: 8_000 });
  expect(response.status(), `POST ${path}`).toBe(status);
}

async function seed(request: APIRequestContext) {
  const slot = (start: string, end: string) => ({ start: `${start}:00+08:00`, end: `${end}:00+08:00` });
  for (const [path, item] of [
    ['/api/events', { title: review, ...slot('2024-01-31T13:00', '2024-01-31T14:00') }],
    ['/api/tasks', { title: task, ...slot('2024-01-31T15:00', '2024-01-31T16:00') }],
    ['/api/events', { title: overnight, ...slot('2024-01-29T23:00', '2024-01-30T01:00') }],
    ['/api/events', { title: midnightEnd, ...slot('2024-01-27T22:00', '2024-01-28T00:00') }],
    ['/api/events', { title: hidden, ...slot('2024-01-29T11:00', '2024-01-29T12:00'), hidden: true }],
  ] as const) {
    await post(request, path, item);
  }
}

async function openPlanner(page: Page) {
  page.setDefaultTimeout(6_000);
  page.setDefaultNavigationTimeout(12_000);
  await page.clock.setFixedTime(now());
  const auth = page.waitForResponse(response => new URL(response.url()).pathname === '/api/auth/me');
  const [response] = await Promise.all([auth, page.goto('/')]);
  expect(response.status()).toBe(200);
  expect(await response.json()).toMatchObject({ user: { email } });
  await dayList(page).getByText(review, { exact: true }).waitFor();
  await dayList(page).getByText(task, { exact: true }).waitFor();
}

async function screenshot(page: Page, name: string) {
  if (process.env.PLANNER_SCREENSHOTS !== '1') return;
  const directory = join('test-results', 'month');
  await mkdir(directory, { recursive: true });
  const heading = page.getByRole('heading', { name: '行事曆', exact: true });
  await heading.evaluate(element => element.scrollIntoView({ block: 'start', behavior: 'instant' }));
  await page.screenshot({ path: join(directory, name), animations: 'disabled', scale: 'css' });
}

test('LP-024: desktop and mobile browse the persisted Taipei month and its selected day', async () => {
  const connectionString = process.env.TEST_DATABASE_URL;
  if (!connectionString) throw new Error('TEST_DATABASE_URL must point to a disposable PostgreSQL test database');
  const admin = new pg.Pool({ connectionString });
  const schema = `lp024_${randomUUID().replaceAll('-', '')}`;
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
    const options = { baseURL: app.url, timezoneId: 'Asia/Taipei', reducedMotion: 'reduce' } as const;
    const desktop = await browser.newPage({ ...options, viewport: { width: 1440, height: 960 } });
    await post(desktop.request, '/api/auth/register', credentials);
    await seed(desktop.request);
    await openPlanner(desktop);

    const month = button(desktop, '月');
    expect(await month.count(), 'The authenticated planner exposes the 月 calendar view').toBe(1);
    await month.click();
    const grid = calendar(desktop, '月');
    await expectSelected(desktop, today);
    const weekdayHeadings = await grid.getByRole('columnheader').allTextContents();
    expect(weekdayHeadings.map(heading => heading.trim().replace(/^(週|星期|禮拜)/, '')))
      .toEqual(['一', '二', '三', '四', '五', '六', '日']);
    const firstWeek = grid.getByRole('row').filter({ has: desktop.getByRole('gridcell') }).first();
    const firstWeekCells = firstWeek.getByRole('gridcell');
    expect(await firstWeekCells.count()).toBe(7);
    for (let index = 0; index < 7; index++) {
      const date = `2024-01-0${index + 1}`;
      expect(await firstWeekCells.nth(index).getByRole('button', { name: dateName(date) }).count()).toBe(1);
    }

    const titleInCell = (date: string, title: string) => dateCell(grid, date).getByText(title, { exact: true });
    await titleInCell(today, review).waitFor();
    await titleInCell(today, task).waitFor();
    await titleInCell('2024-01-29', overnight).waitFor();
    await titleInCell(selected, overnight).waitFor();
    await titleInCell('2024-01-27', midnightEnd).waitFor();
    expect(await titleInCell('2024-01-28', midnightEnd).count(), 'An exclusive midnight end does not occupy the next date').toBe(0);
    expect(await grid.getByText(hidden, { exact: true }).count()).toBe(0);
    const showHidden = desktop.getByRole('checkbox', { name: '顯示隱藏行程', exact: true });
    await showHidden.check();
    await titleInCell('2024-01-29', hidden).waitFor();
    await showHidden.uncheck();
    await titleInCell('2024-01-29', hidden).waitFor({ state: 'hidden' });
    await screenshot(desktop, 'desktop.png');

    await dateButton(grid, selected).click();
    await expectSelected(desktop, selected);
    await dayList(desktop).getByText(overnight, { exact: true }).waitFor();
    expect(await dayList(desktop).getByText(review, { exact: true }).count()).toBe(0);
    await dateButton(grid, selected).press('ArrowRight');
    await expectSelected(desktop, today);
    expect(await dateButton(grid, today).evaluate(element => element === document.activeElement)).toBe(true);
    await dayList(desktop).getByText(review, { exact: true }).waitFor();
    await desktop.keyboard.press('ArrowLeft');
    await expectSelected(desktop, selected);
    expect(await dateButton(grid, selected).evaluate(element => element === document.activeElement)).toBe(true);
    for (const view of ['日', '週'] as const) {
      await button(desktop, view).click();
      await calendar(desktop, view).getByRole('columnheader', { name: selected, exact: true }).waitFor();
      expect(await dateField(desktop).inputValue()).toBe(selected);
    }
    await month.click();
    await expectSelected(desktop, selected);
    await button(desktop, '今天').click();
    await expectSelected(desktop, today);
    await button(desktop, '下一月').click();
    await expectSelected(desktop, '2024-02-29');
    await button(desktop, '下一月').click();
    await expectSelected(desktop, '2024-03-31');
    await button(desktop, '今天').click();
    await expectSelected(desktop, today);
    await button(desktop, '上一月').click();
    await expectSelected(desktop, '2023-12-31');
    await button(desktop, '下一月').click();
    await expectSelected(desktop, today);

    const phone = devices['Pixel 7'];
    const mobile = await browser.newPage({ ...phone, ...options });
    await post(mobile.request, '/api/auth/login', credentials, 200);
    await openPlanner(mobile);
    await button(mobile, '月').tap();
    await expectSelected(mobile, today);
    const mobileGrid = calendar(mobile, '月');
    await dateButton(mobileGrid, selected).tap();
    await expectSelected(mobile, selected);
    await dayList(mobile).getByText(overnight, { exact: true }).waitFor();
    expect(await dayList(mobile).getByText(review, { exact: true }).count()).toBe(0);
    expect(await mobileGrid.evaluate(element => ({
      viewport: document.documentElement.clientWidth,
      document: document.documentElement.scrollWidth,
      offset: window.scrollX,
    }))).toMatchObject({ viewport: phone.viewport.width, document: phone.viewport.width, offset: 0 });
    const gridBounds = await mobileGrid.boundingBox();
    expect(gridBounds).not.toBeNull();
    expect(gridBounds!.x).toBeGreaterThanOrEqual(0);
    expect(gridBounds!.x + gridBounds!.width).toBeLessThanOrEqual(phone.viewport.width);
    expect(await mobileGrid.evaluate(element => element.scrollWidth - element.clientWidth)).toBe(0);
    await screenshot(mobile, 'mobile.png');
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
