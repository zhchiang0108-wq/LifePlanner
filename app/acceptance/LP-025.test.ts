import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium, devices, type APIRequestContext, type Browser, type Locator, type Page } from 'playwright';
import pg from 'pg';
import { expect, test } from 'vitest';
import { startApp, type RunningApp } from '../server';

const today = '2024-01-31';
const tomorrow = '2024-02-01';
const now = () => new Date(`${today}T10:00:00+08:00`);
const credentials = { email: 'drag-demo@example.test', password: 'Planner-drag-demo!42' };
const title = '專題討論';
const hiddenTitle = '私人預約';

function times(date: string, start: string, end: string, reminderAt: string) {
  return { start: `${date}T${start}`, end: `${date}T${end}`, reminderAt: `${date}T${reminderAt}` };
}

type Times = ReturnType<typeof times>;
const instant = (local: string) => new Date(`${local}:00+08:00`).toISOString();
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const grid = (page: Page, view: '日' | '週') => page.getByRole('grid', { name: `${view}行事曆`, exact: true });
const cell = (calendar: Locator, date: string, hour: string) => calendar.getByRole('gridcell', { name: `${date} ${hour}`, exact: true });
const event = (slot: Locator) => slot.locator('.calendar-event').filter({ hasText: title });

async function post(request: APIRequestContext, path: string, data: unknown, status = 201) {
  const response = await request.post(path, { data, timeout: 8_000 });
  expect(response.status(), `POST ${path}`).toBe(status);
  return response.json();
}

async function openPlanner(page: Page) {
  page.setDefaultTimeout(6_000);
  page.setDefaultNavigationTimeout(12_000);
  await page.clock.setFixedTime(now());
  const auth = page.waitForResponse(response => new URL(response.url()).pathname === '/api/auth/me');
  const [response] = await Promise.all([auth, page.goto('/')]);
  expect(response.status()).toBe(200);
  expect(await response.json()).toMatchObject({ user: { email: credentials.email } });
}

async function expectDraft(page: Page, { start, end, reminderAt }: Times) {
  await page.getByRole('heading', { name: '修改行程', exact: true }).waitFor();
  expect(await page.getByLabel('行程名稱', { exact: true }).inputValue()).toBe(title);
  expect(await page.getByLabel('開始時間', { exact: true }).inputValue()).toBe(start);
  expect(await page.getByLabel('結束時間', { exact: true }).inputValue()).toBe(end);
  expect(await page.getByLabel('行程提醒時間', { exact: true }).inputValue()).toBe(reminderAt);
}

async function expectStored(page: Page, path: string, { start, end, reminderAt }: Times) {
  const response = await page.request.get(path, { timeout: 8_000 });
  expect(response.status()).toBe(200);
  expect(await response.json()).toMatchObject({ title, start: instant(start), end: instant(end), reminderAt: instant(reminderAt) });
}

async function save(page: Page, path: string, status = 200) {
  const response = page.waitForResponse(response => response.request().method() === 'PATCH' && new URL(response.url()).pathname === path);
  const [saved] = await Promise.all([response, button(page, '儲存行程').click()]);
  expect(saved.status()).toBe(status);
  if (status === 200) await page.getByRole('heading', { name: '新增行程', exact: true }).waitFor();
}

async function bounds(target: Locator) {
  const box = await target.boundingBox();
  if (!box) throw new Error('Expected a visible calendar target');
  return box;
}

async function center(target: Locator) {
  await target.evaluate(element => element.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' }));
  const box = await bounds(target);
  return { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
}

async function startMouseDrag(page: Page, target: Locator, dx: number, dy: number) {
  const point = await center(target);
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.mouse.move(point.x + dx, point.y + dy, { steps: 8 });
}

async function screenshot(page: Page, name: string) {
  if (process.env.PLANNER_SCREENSHOTS !== '1') return;
  const directory = join('test-results', 'drag');
  await mkdir(directory, { recursive: true });
  await page.screenshot({ path: join(directory, name), animations: 'disabled', scale: 'css' });
}

test('LP-025: desktop and touch drag timed events into the editor and persist only confirmed saves', async () => {
  const connectionString = process.env.TEST_DATABASE_URL;
  if (!connectionString) throw new Error('TEST_DATABASE_URL must point to a disposable PostgreSQL test database');
  const admin = new pg.Pool({ connectionString });
  const schema = `lp025_${randomUUID().replaceAll('-', '')}`;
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
    const original = times(today, '13:00', '14:00', '12:30');
    const { id } = await post(desktop.request, '/api/events', {
      title, start: instant(original.start), end: instant(original.end), reminderAt: instant(original.reminderAt),
    });
    const path = `/api/events/${id}`;
    await post(desktop.request, '/api/events', {
      title: hiddenTitle, start: instant(`${tomorrow}T14:30`), end: instant(`${tomorrow}T15:00`), hidden: true,
    });
    await openPlanner(desktop);

    const day = grid(desktop, '日');
    const originalEvent = event(cell(day, today, '13:00'));
    await originalEvent.waitFor();
    expect(await originalEvent.locator('.calendar-resize').isVisible(), 'The 13:00 timed event has a visible resize handle').toBe(true);

    const moved = times(today, '14:00', '15:00', '13:30');
    // The day grid uses 80 px per hour. An off-grid drag must snap to 15-minute increments.
    await startMouseDrag(desktop, originalEvent, 0, 84);
    await screenshot(desktop, 'desktop.png');
    await desktop.mouse.up();
    await expectDraft(desktop, moved);
    await expectStored(desktop, path, original);
    await button(desktop, '取消編輯').click();
    await desktop.getByRole('heading', { name: '新增行程', exact: true }).waitFor();
    await expectStored(desktop, path, original);

    await startMouseDrag(desktop, originalEvent, 0, 80);
    await desktop.keyboard.press('Escape');
    await desktop.mouse.up();
    expect(await desktop.getByRole('heading', { name: '修改行程', exact: true }).count()).toBe(0);
    await expectStored(desktop, path, original);

    await startMouseDrag(desktop, originalEvent, 0, 8);
    await desktop.mouse.up();
    expect(await desktop.getByRole('heading', { name: '修改行程', exact: true }).count()).toBe(0);

    await startMouseDrag(desktop, originalEvent, 0, 84);
    await desktop.mouse.up();
    await expectDraft(desktop, moved);
    await save(desktop, path);
    const movedEvent = event(cell(day, today, '14:00'));
    await movedEvent.waitFor();

    const resized = times(today, '14:00', '15:30', '13:30');
    await startMouseDrag(desktop, movedEvent.locator('.calendar-resize'), 0, 39);
    await desktop.mouse.up();
    await expectDraft(desktop, resized);
    await expectStored(desktop, path, moved);
    await save(desktop, path);

    await button(desktop, '週').click();
    const week = grid(desktop, '週');
    const from = cell(week, today, '14:00');
    const to = cell(week, tomorrow, '14:00');
    await event(from).waitFor();
    expect(await week.getByText(hiddenTitle, { exact: true }).count()).toBe(0);
    const dayOffset = (await bounds(to)).x - (await bounds(from)).x;
    await startMouseDrag(desktop, event(from), dayOffset, 0);
    await desktop.mouse.up();

    const movedAcrossDays = times(tomorrow, '14:00', '15:30', '13:30');
    await expectDraft(desktop, movedAcrossDays);
    await expectStored(desktop, path, resized);
    await save(desktop, path, 409);
    await desktop.getByRole('alert').filter({ hasText: hiddenTitle }).waitFor();
    await expectStored(desktop, path, resized);
    await desktop.getByRole('checkbox', { name: '確認允許時段重疊', exact: true }).check();
    await save(desktop, path);

    await desktop.reload();
    await button(desktop, '週').click();
    await event(to).waitFor();
    expect(await event(from).count()).toBe(0);
    await event(to).click();
    await expectDraft(desktop, movedAcrossDays);
    await expectStored(desktop, path, movedAcrossDays);

    const mobile = await browser.newPage({ ...devices['Pixel 7'], ...options });
    await post(mobile.request, '/api/auth/login', credentials, 200);
    await openPlanner(mobile);
    await button(mobile, '下一日').tap();
    const mobileDay = grid(mobile, '日');
    const handle = event(cell(mobileDay, tomorrow, '14:00')).locator('.calendar-move');
    const point = await center(handle);
    const touch = await mobile.context().newCDPSession(mobile);
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
    for (const dy of [20, 40, 60, 80]) {
      await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: point.x, y: point.y + dy }] });
    }
    await screenshot(mobile, 'mobile.png');
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    const movedByTouch = times(tomorrow, '15:00', '16:30', '14:30');
    await expectDraft(mobile, movedByTouch);
    await expectStored(mobile, path, movedAcrossDays);
    await save(mobile, path);
    await event(cell(mobileDay, tomorrow, '15:00')).waitFor();
    await expectStored(mobile, path, movedByTouch);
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
