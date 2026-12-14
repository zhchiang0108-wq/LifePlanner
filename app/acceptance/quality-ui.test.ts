import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium, devices, type Browser, type Locator, type Page } from 'playwright';
import { expect, test } from 'vitest';
import pg from 'pg';
import { startApp, type RunningApp } from '../server';

const date = '2026-12-09';
const now = () => new Date(`${date}T10:00:00+08:00`);
const email = 'demo@example.test';
const password = 'Planner-demo-password!42';
const eventTitle = '專題進度討論';
const navigationLabels = ['今日總覽', '行事曆', '待辦', '記帳', '搜尋', '每週回顧'];

const button = (scope: Page | Locator, name: string) => scope.getByRole('button', { name, exact: true });
const label = (scope: Page | Locator, name: string) => scope.getByLabel(name, { exact: true });
const region = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
const navigation = (page: Page) => page.getByRole('navigation', { name: '主要導覽', exact: true });
const calendarLink = (page: Page) => navigation(page).getByRole('link', { name: '行事曆', exact: true });
const weekGrid = (page: Page) => page.getByRole('grid', { name: '週行事曆', exact: true });

async function screenshot(page: Page, name: string) {
  if (process.env.PLANNER_SCREENSHOTS !== '1') return;
  const directory = join('test-results', 'ui');
  await mkdir(directory, { recursive: true });
  await page.screenshot({ path: join(directory, name), animations: 'disabled', scale: 'css' });
}

async function submit(page: Page, path: string, status: number, activate: () => Promise<void>) {
  const [response] = await Promise.all([
    page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === path),
    activate(),
  ]);
  expect(response.status(), `POST ${path}`).toBe(status);
}

async function authenticate(page: Page, mode: 'register' | 'login') {
  await page.goto(`/${mode}`);
  await label(page, '電子郵件').fill(email);
  await label(page, '密碼').fill(password);
  await submit(page, `/api/auth/${mode}`, mode === 'register' ? 201 : 200,
    () => button(page, mode === 'register' ? '註冊' : '登入').click());
  await region(page, '今日總覽').getByTestId('today-expense-total').waitFor();
  expect(await navigation(page).count(), 'The planner exposes one landmark named 主要導覽').toBe(1);
}

async function checkNavigation(page: Page) {
  const destinations = new Set<string>();
  for (const name of navigationLabels) {
    const href = await navigation(page).getByRole('link', { name, exact: true }).getAttribute('href');
    expect(href, `${name} links to a planner section`).toMatch(/^#[\w-]+$/);
    const destination = href!.slice(1);
    expect(await page.evaluate(id => document.getElementById(id) !== null, destination),
      `The ${name} section exists`).toBe(true);
    destinations.add(destination);
  }
  expect(destinations.size).toBe(navigationLabels.length);
}

async function returnToCalendar(page: Page, activate: () => Promise<void>) {
  const href = await calendarLink(page).getAttribute('href');
  await activate();
  await expect.poll(() => new URL(page.url()).hash).toBe(href);
  const heading = page.getByRole('heading', { name: '行事曆', exact: true });
  await expect.poll(() => heading.evaluate(element => document.activeElement === element)).toBe(true);
  await expect.poll(() => heading.evaluate(element => {
    const bounds = element.getBoundingClientRect();
    return bounds.top >= 0 && bounds.bottom <= window.innerHeight;
  }), { message: 'Scroll the calendar heading into view' }).toBe(true);
}

async function setUpPage(page: Page) {
  page.setDefaultTimeout(8_000);
  page.setDefaultNavigationTimeout(15_000);
  await page.clock.setFixedTime(now());
}

async function seedDemoItems(page: Page) {
  // Populate the rest of the demo through the authenticated API in the disposable schema.
  for (const [path, data] of [
    ['/api/events', { title: '圖書館自習', start: `${date}T07:00:00Z`, end: `${date}T08:00:00Z` }],
    ['/api/tasks', { title: '整理測試報告', start: null, end: null, completed: false }],
    ['/api/tasks', { title: '準備簡報', start: `${date}T08:00:00Z`, end: `${date}T09:00:00Z`, completed: false }],
    ['/api/expenses', { amount: '85.00', category: '午餐', date }],
  ] as const) {
    const response = await page.request.post(path, { data });
    expect(response.status(), `Seed ${path}`).toBe(201);
  }
}

test('planner quality: use quick entry and section navigation on desktop and reach the full week on mobile', async () => {
  const connectionString = process.env.TEST_DATABASE_URL;
  if (!connectionString) throw new Error('TEST_DATABASE_URL must point to a disposable PostgreSQL test database');
  const admin = new pg.Pool({ connectionString });
  const schema = `quality_ui_${randomUUID().replaceAll('-', '')}`;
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
    const contextOptions = { baseURL: app.url, timezoneId: 'Asia/Taipei', reducedMotion: 'reduce' } as const;
    const desktop = await (await browser.newContext({ ...contextOptions, viewport: { width: 1440, height: 960 } })).newPage();
    const { viewport: mobileViewport } = devices['Pixel 7'];
    const mobile = await (await browser.newContext({ ...devices['Pixel 7'], ...contextOptions })).newPage();
    await setUpPage(desktop);
    await setUpPage(mobile);

    await desktop.goto('/login');
    await desktop.getByRole('heading', { name: '登入帳號', exact: true }).waitFor();
    await label(desktop, '電子郵件').waitFor();
    await label(desktop, '密碼').waitFor();
    await screenshot(desktop, 'sign-in.png');

    await authenticate(desktop, 'register');
    await checkNavigation(desktop);
    await calendarLink(desktop).focus();
    await returnToCalendar(desktop, () => calendarLink(desktop).press('Enter'));
    await button(desktop, '週').click();
    expect(await button(desktop, '週').getAttribute('aria-pressed')).toBe('true');

    const title = label(desktop, '行程名稱');
    const editor = desktop.locator('form').filter({ has: title });
    await button(region(desktop, '快速新增'), '新增行程').click();
    await expect.poll(() => title.evaluate(element => document.activeElement === element)).toBe(true);
    await title.fill(eventTitle);
    await label(editor, '開始時間').fill(`${date}T13:00`);
    await label(editor, '結束時間').fill(`${date}T14:00`);
    await submit(desktop, '/api/events', 201, () => button(editor, '儲存行程').click());
    await returnToCalendar(desktop, () => calendarLink(desktop).click());
    await weekGrid(desktop).getByRole('gridcell', { name: `${date} 13:00`, exact: true })
      .getByRole('button', { name: new RegExp(eventTitle) }).waitFor();

    await seedDemoItems(desktop);
    await desktop.goto('/');
    const desktopOverview = region(desktop, '今日總覽');
    await desktopOverview.getByText(eventTitle, { exact: true }).waitFor();
    await desktopOverview.getByText('準備簡報', { exact: true }).waitFor();
    await expect.poll(() => desktop.getByTestId('today-expense-total').textContent()).toBe('85.00');
    await screenshot(desktop, 'desktop-home.png');

    await authenticate(mobile, 'login');
    await checkNavigation(mobile);
    const mobileOverview = region(mobile, '今日總覽');
    await mobileOverview.getByText(eventTitle, { exact: true }).waitFor();
    await mobileOverview.getByText('準備簡報', { exact: true }).waitFor();
    await screenshot(mobile, 'mobile-home.png');
    await returnToCalendar(mobile, () => calendarLink(mobile).tap());
    await button(mobile, '週').tap();
    expect(await button(mobile, '週').getAttribute('aria-pressed')).toBe('true');
    const grid = weekGrid(mobile);
    expect(await grid.getByRole('columnheader').count()).toBe(8);
    const scrollArea = label(mobile, '行事曆捲動區');
    const localWidth = await scrollArea.evaluate(element => ({
      visible: element.clientWidth,
      content: element.scrollWidth,
      overflow: getComputedStyle(element).overflowX,
    }));
    expect(localWidth.content).toBeGreaterThan(localWidth.visible);
    expect(localWidth.overflow).toMatch(/^(auto|scroll)$/);
    await grid.getByRole('columnheader', { name: '2026-12-13', exact: true }).scrollIntoViewIfNeeded();
    await expect.poll(() => scrollArea.evaluate(element => element.scrollLeft)).toBeGreaterThan(0);
    const documentWidth = await mobile.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      content: document.documentElement.scrollWidth,
      scroll: window.scrollX,
    }));
    expect(documentWidth.viewport).toBe(mobileViewport.width);
    expect(documentWidth.content).toBe(documentWidth.viewport);
    expect(documentWidth.scroll).toBe(0);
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
