import { randomUUID } from 'node:crypto';
import { chromium, devices, type Browser, type BrowserContext, type Locator, type Page, type Response } from 'playwright';
import { expect, test } from 'vitest';
import pg from 'pg';
import { startApp, type RunningApp } from '../server';
import type { PlannerEvent } from '../shared';

const date = '2026-12-09';
const local = (time: string) => `${date}T${time}`;
const instant = (time: string) => new Date(`${local(time)}:00+08:00`);
const password = 'LP017-test-password!42';
const eventTitle = 'LP-017 desktop planning meeting';
const taskTitle = 'LP-017 mobile follow-up';
const conflictTitle = 'LP-017 overlapping draft';

const label = (scope: Page | Locator, name: string) => scope.getByLabel(name, { exact: true });
const button = (scope: Page | Locator, name: string) => scope.getByRole('button', { name, exact: true });
const region = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
const eventEditor = (page: Page) => page.locator('form').filter({ has: label(page, '行程名稱') });
const dayList = (page: Page) => region(page, '日行程清單');
const row = (list: Locator, title: string) => list.getByRole('listitem').filter({ hasText: title });
const calendar = (page: Page, view: '日' | '週' = '日') => page.getByRole('grid', { name: `${view}行事曆`, exact: true });
const due = (page: Page) => region(page, '到期提醒');
const expenseList = (page: Page) => region(page, '支出清單');

function observe(page: Page, method: string, path: string) {
  return page.waitForResponse(response =>
    response.request().method() === method && new URL(response.url()).pathname === path)
    .catch(cause => { throw new Error(`No browser response for ${method} ${path}`, { cause }); });
}

function checkStatus(response: Response, expected: number, action: string) {
  const path = new URL(response.url()).pathname;
  expect(response.status(), `${action} (${response.request().method()} ${path})`).toBe(expected);
}

async function submit(page: Page, control: Locator, path: string, status: number, action: string, method = 'POST') {
  const [response] = await Promise.all([observe(page, method, path), control.click()]);
  checkStatus(response, status, action);
  return response;
}

async function fillSlot(editor: Locator, start: string, end: string) {
  await label(editor, '開始時間').fill(local(start));
  await label(editor, '結束時間').fill(local(end));
}

async function plannerLoad(page: Page, email: string, navigate: () => Promise<unknown>) {
  const reads = ['/api/auth/me', '/api/events', '/api/tasks', '/api/expenses']
    .map(path => observe(page, 'GET', path));
  const [responses] = await Promise.all([Promise.all(reads), navigate()]);
  for (const response of responses) checkStatus(response, 200, `Load planner for ${email}`);
  expect(await responses[0].json()).toMatchObject({ user: { email } });
  await page.getByText(email, { exact: true }).waitFor();
  const overview = region(page, '今日總覽');
  await overview.getByTestId('today-expense-total').waitFor();
  const unresolved = overview.getByRole('status').filter({ hasText: /載入中|暫時無法載入/ });
  await expect.poll(() => unresolved.allTextContents(), {
    message: `Finish rendering events, tasks, reminders and expenses for ${email}`,
  }).toEqual([]);
  expect(await label(page, '日期').inputValue()).toBe(date);
  return responses.slice(1);
}

async function authenticate(page: Page, mode: 'register' | 'login', email: string) {
  await page.goto(`/${mode}`);
  await label(page, '電子郵件').fill(email);
  await label(page, '密碼').fill(password);
  const control = button(page, mode === 'register' ? '註冊' : '登入');
  return plannerLoad(page, email, () =>
    submit(page, control, `/api/auth/${mode}`, mode === 'register' ? 201 : 200, `Authenticate ${email}`));
}

async function saveExpense(page: Page, amount: string, category: string) {
  const editor = region(page, '記錄支出');
  await label(editor, '支出金額').fill(amount);
  await label(editor, '支出類別').fill(category);
  await label(editor, '支出日期').fill(date);
  await submit(page, button(editor, '儲存支出'), '/api/expenses', 201, `Save ${category} expense`);
  await expenseList(page).getByText(`${amount} — ${category} — ${date}`, { exact: true }).waitFor();
}

async function newPage(context: BrowserContext) {
  const page = await context.newPage();
  page.setDefaultTimeout(8_000);
  await page.clock.setFixedTime(instant('12:00'));
  return page;
}

test('LP-017: desktop and Android browser sessions share planner writes after reload and isolate another account', async () => {
  const connectionString = process.env.TEST_DATABASE_URL;
  if (!connectionString) throw new Error('TEST_DATABASE_URL must point to a disposable PostgreSQL test database');
  const admin = new pg.Pool({ connectionString });
  const schema = `lp017_${randomUUID().replaceAll('-', '')}`;
  const databaseUrl = new URL(connectionString);
  databaseUrl.searchParams.set('options', `-c search_path=${schema}`);
  const email = `lp017-${randomUUID()}@example.test`;
  const otherEmail = `lp017-other-${randomUUID()}@example.test`;
  let schemaCreated = false;
  let app: RunningApp | undefined;
  let browser: Browser | undefined;

  try {
    await admin.query(`CREATE SCHEMA "${schema}"`);
    schemaCreated = true;
    app = await startApp({ databaseUrl: databaseUrl.href, now: () => instant('12:00') });
    browser = await chromium.launch();
    const contextOptions = { baseURL: app.url, timezoneId: 'Asia/Taipei' };
    const desktopOptions = { ...contextOptions, viewport: { width: 1280, height: 900 } };
    const desktop = await newPage(await browser.newContext(desktopOptions));
    const mobile = await newPage(await browser.newContext({ ...devices['Pixel 7'], ...contextOptions }));
    await authenticate(desktop, 'register', email);
    await authenticate(mobile, 'login', email);

    const desktopEditor = eventEditor(desktop);
    await label(desktopEditor, '行程名稱').fill(eventTitle);
    await fillSlot(desktopEditor, '13:00', '14:00');
    await label(desktopEditor, '行程提醒時間').fill(local('11:45'));
    const created = await submit(desktop, button(desktopEditor, '儲存行程'), '/api/events', 201, 'Create the desktop event');
    const event: PlannerEvent = await created.json();
    await saveExpense(desktop, '24.50', 'Desktop train fare');

    // The mobile session was already logged in when the desktop wrote its data.
    await plannerLoad(mobile, email, () => mobile.reload());
    const mobileEvent = row(dayList(mobile), eventTitle);
    await mobileEvent.waitFor();
    const eventDetails = await mobileEvent.innerText();
    expect(eventDetails).toContain(`${date} 13:00`);
    expect(eventDetails).toContain(`${date} 14:00`);
    await calendar(mobile).getByText(eventTitle, { exact: true }).waitFor();
    await button(due(mobile), `編輯提醒 ${eventTitle}`).waitFor();
    await expenseList(mobile).getByText(`24.50 — Desktop train fare — ${date}`, { exact: true }).waitFor();

    await mobileEvent.getByRole('button').tap();
    const mobileEditor = eventEditor(mobile);
    expect(await label(mobileEditor, '行程提醒時間').inputValue()).toBe(local('11:45'));
    await label(mobileEditor, '行程提醒時間').fill(local('11:50'));
    await label(mobileEditor, '隱藏行程').check();
    const eventPath = `/api/events/${event.id}`;
    await submit(mobile, button(mobileEditor, '儲存行程'), eventPath, 200, 'Hide the event and update its reminder on mobile', 'PATCH');
    await expect.poll(() => mobileEvent.innerText()).toContain('已隱藏');

    await button(region(mobile, '快速新增'), '新增待辦').tap();
    const mobileTaskEditor = region(mobile, '待辦編輯');
    await label(mobileTaskEditor, '待辦名稱').fill(taskTitle);
    await fillSlot(mobileTaskEditor, '14:30', '15:30');
    await label(mobileTaskEditor, '待辦提醒時間').fill(local('11:55'));
    await submit(mobile, button(mobileTaskEditor, '儲存待辦'), '/api/tasks', 201, 'Schedule the mobile task with a reminder');
    await saveExpense(mobile, '17.25', 'Mobile lunch');

    await plannerLoad(desktop, email, () => desktop.reload());
    const desktopEvent = row(dayList(desktop), eventTitle);
    const desktopTask = row(dayList(desktop), taskTitle);
    for (const view of ['日', '週'] as const) {
      await button(desktop, view).click();
      const listed = row(region(desktop, `${view}行程清單`), eventTitle);
      await listed.getByText('已隱藏', { exact: true }).waitFor();
      const block = calendar(desktop, view).getByText(eventTitle, { exact: true });
      expect(await block.count(), `Hide the mobile-edited event in the desktop ${view} calendar`).toBe(0);
    }
    await button(desktop, '日').click();
    await desktopTask.waitFor();
    const taskDetails = await desktopTask.innerText();
    expect(taskDetails).toContain(`${date} 14:30`);
    expect(taskDetails).toContain(`${date} 15:30`);
    await expenseList(desktop).getByText(`17.25 — Mobile lunch — ${date}`, { exact: true }).waitFor();
    expect(await desktop.getByTestId('expense-day-total').textContent()).toBe('41.75');

    // Inspect the editors after reload as both reminder times are already due.
    await button(due(desktop), `編輯提醒 ${taskTitle}`).click();
    const desktopTaskEditor = region(desktop, '待辦編輯');
    expect(await label(desktopTaskEditor, '待辦提醒時間').inputValue()).toBe(local('11:55'));
    await button(desktopTaskEditor, '取消待辦編輯').click();
    await button(due(desktop), `編輯提醒 ${eventTitle}`).click();
    expect(await label(desktopEditor, '行程提醒時間').inputValue()).toBe(local('11:50'));
    expect(await label(desktopEditor, '隱藏行程').isChecked()).toBe(true);
    await button(desktopEditor, '取消編輯').click();

    await label(desktopEditor, '行程名稱').fill(conflictTitle);
    await fillSlot(desktopEditor, '13:15', '13:45');
    await submit(desktop, button(desktopEditor, '儲存行程'), '/api/events', 409, 'Disclose an overlap with the mobile-hidden event');
    const conflict = desktop.getByRole('alert').filter({ hasText: eventTitle });
    await conflict.waitFor();
    const message = await conflict.innerText();
    for (const time of ['13:00', '14:00']) {
      expect(message.includes(instant(time).toISOString()) || message.includes(`${date} ${time}`),
        `Show the hidden event's Taipei ${time} endpoint in the conflict`).toBe(true);
    }
    await button(desktopEditor, '取消編輯').click();
    await plannerLoad(desktop, email, () => desktop.reload());
    await desktopEvent.getByText('已隱藏', { exact: true }).waitFor();
    expect(await row(dayList(desktop), conflictTitle).count(), 'Leave the unconfirmed draft unsaved').toBe(0);

    const other = await newPage(await browser.newContext(desktopOptions));
    await authenticate(other, 'login', email);
    await row(dayList(other), eventTitle).waitFor();
    await submit(other, button(other, '登出'), '/api/auth/logout', 200, 'Sign out before switching accounts');
    await other.waitForURL('**/login');
    const otherLists = await authenticate(other, 'register', otherEmail);
    for (const response of otherLists) {
      expect(await response.json(), `Keep ${new URL(response.url()).pathname} private to the owner`).toEqual([]);
    }
    await dayList(other).getByText('此日尚無行程', { exact: true }).waitFor();
    await expenseList(other).getByText('當日尚無支出', { exact: true }).waitFor();
    expect(await dayList(other).getByRole('listitem').count()).toBe(0);
    expect(await calendar(other).getByText(eventTitle, { exact: true }).count()).toBe(0);
    expect(await due(other).getByRole('listitem').count()).toBe(0);
    expect(await expenseList(other).getByRole('listitem').count()).toBe(0);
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
