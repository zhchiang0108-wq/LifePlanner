import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { basename, dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import pixelmatch from 'pixelmatch';
import { chromium, devices, type Browser, type BrowserContextOptions, type Page } from 'playwright';
import { PNG } from 'pngjs';
import { startApp } from '../../app/server.ts';

const require = createRequire(import.meta.url);
const baselineDirectory = join(fileURLToPath(new URL('./baselines/', import.meta.url)), process.platform);
const resultDirectory = join('test-results', 'visual');
const date = '2026-12-09';
const now = () => new Date(date + 'T10:00:00+08:00');
const email = 'visual@example.test';
const credentials = { email, password: 'Planner-visual-password!42' };
const eventTitle = '專題進度討論';
const taskTitle = '準備簡報';
const desktopViewport = { width: 1440, height: 960 };
const update = process.env.PLANNER_UPDATE_VISUAL_BASELINES === '1';

async function installTestFont(page: Page) {
  const fontStylesPath = require.resolve('@fontsource-variable/noto-sans-tc/index.css');
  const css = await readFile(fontStylesPath, 'utf8');
  await page.route('**/__visual-fonts/*.woff2', async route => {
    const font = basename(new URL(route.request().url()).pathname);
    await route.fulfill({ path: join(dirname(fontStylesPath), 'files', font), contentType: 'font/woff2' });
  });
  await page.addStyleTag({
    content: css.replaceAll('./files/', '/__visual-fonts/') +
      '\n:root { font-family: "Noto Sans TC Variable", sans-serif !important; }',
  });
  const loaded = await page.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts].some(face => face.family.includes('Noto Sans TC Variable') && face.status === 'loaded');
  });
  assert(loaded, 'The pinned screenshot font must load');
}

async function comparePage(page: Page, name: string) {
  await installTestFont(page);
  const screenshot = await page.screenshot({ animations: 'disabled', caret: 'hide', scale: 'css' });
  const baseline = join(baselineDirectory, name + '.png');
  if (update) {
    await mkdir(baselineDirectory, { recursive: true });
    await writeFile(baseline, screenshot);
    return;
  }

  const expected = await readFile(baseline).catch(error => {
    if (error.code !== 'ENOENT') throw error;
    return undefined;
  });
  if (expected?.equals(screenshot)) return;
  await mkdir(resultDirectory, { recursive: true });
  const actualPath = join(resultDirectory, name + '-actual.png');
  const expectedPath = join(resultDirectory, name + '-expected.png');
  if (!expected) {
    await writeFile(actualPath, screenshot);
    assert.fail('Missing visual baseline ' + baseline + '. Captured ' + actualPath);
  }

  const actualImage = PNG.sync.read(screenshot);
  const expectedImage = PNG.sync.read(expected);
  const { width, height } = expectedImage;
  if (actualImage.width !== width || actualImage.height !== height) {
    await Promise.all([writeFile(actualPath, screenshot), writeFile(expectedPath, expected)]);
    assert.fail('Expected ' + width + '×' + height + ' but captured ' +
      actualImage.width + '×' + actualImage.height + '. Screenshot evidence is in ' + resultDirectory);
  }

  // A shared font and CSS-pixel scale stabilize geometry. Pixelmatch ignores
  // antialiasing, while the threshold permits small rasterization differences.
  const diff = new PNG({ width, height });
  const changed = pixelmatch(expectedImage.data, actualImage.data, diff.data, width, height, { threshold: 0.06 });
  if (changed === 0) return;

  await Promise.all([
    writeFile(actualPath, screenshot),
    writeFile(expectedPath, expected),
    writeFile(join(resultDirectory, name + '-diff.png'), PNG.sync.write(diff)),
  ]);
  assert.fail(changed + ' of ' + width * height + ' pixels differ. Screenshot evidence is in ' + resultDirectory);
}

async function newPage(browser: Browser, baseURL: string, options: BrowserContextOptions) {
  const page = await browser.newPage({
    ...options,
    baseURL,
    timezoneId: 'Asia/Taipei',
    locale: 'en-US',
    colorScheme: 'light',
    reducedMotion: 'reduce',
    deviceScaleFactor: 1,
  });
  page.setDefaultTimeout(8_000);
  await page.clock.setFixedTime(now());
  return page;
}

async function postFixture(page: Page, endpoint: string, data: unknown, status = 201) {
  const response = await page.request.post(endpoint, { data });
  assert.equal(response.status(), status, 'POST ' + endpoint + ' should create the visual fixture');
}

async function showDashboard(page: Page) {
  await page.goto('/');
  await page.locator('.account-email').getByText(email, { exact: true }).waitFor();
  const overview = page.locator('#today');
  await overview.getByText(eventTitle, { exact: true }).waitFor();
  await overview.getByText(taskTitle, { exact: true }).waitFor();
  await overview.getByTestId('today-expense-total').getByText('85.00', { exact: true }).waitFor();
}

test('Life Planner screenshot baselines', { timeout: 90_000 }, async t => {
  assert(['linux', 'win32'].includes(process.platform), 'Visual baselines are available for Linux and Windows');
  assert(!update || !process.env.CI, 'Visual baselines cannot be refreshed in CI');
  await rm(resultDirectory, { recursive: true, force: true });

  const connectionString = process.env.TEST_DATABASE_URL;
  assert(connectionString, 'TEST_DATABASE_URL must point to a disposable PostgreSQL test database');
  const admin = new pg.Pool({ connectionString });
  const schema = 'visual_ui_' + randomUUID().replaceAll('-', '');
  t.after(async () => { await admin.end(); });
  await admin.query('CREATE SCHEMA "' + schema + '"');
  const databaseUrl = new URL(connectionString);
  databaseUrl.searchParams.set('options', '-c search_path=' + schema);
  let closeApp: (() => Promise<void>) | undefined;
  let browser: Browser | undefined;
  try {
    const app = await startApp({ databaseUrl: databaseUrl.href, now });
    closeApp = app.close;
    browser = await chromium.launch({
      args: ['--force-color-profile=srgb', '--disable-lcd-text', '--font-render-hinting=none', '--hide-scrollbars'],
    });
    const desktop = await newPage(browser, app.url, { viewport: desktopViewport });
    await t.test('sign-in', async () => {
      await desktop.goto('/login');
      await desktop.getByRole('heading', { name: '登入帳號', exact: true }).waitFor();
      await comparePage(desktop, 'sign-in');
    });

    await postFixture(desktop, '/api/auth/register', credentials);
    await postFixture(desktop, '/api/events', {
      title: eventTitle, start: date + 'T05:00:00Z', end: date + 'T06:00:00Z',
    });
    await postFixture(desktop, '/api/events', {
      title: '圖書館自習', start: date + 'T07:00:00Z', end: date + 'T08:00:00Z',
    });
    await postFixture(desktop, '/api/tasks', { title: '整理測試報告', start: null, end: null, completed: false });
    await postFixture(desktop, '/api/tasks', {
      title: taskTitle, start: date + 'T08:00:00Z', end: date + 'T09:00:00Z', completed: false,
    });
    await postFixture(desktop, '/api/expenses', { amount: '85.00', category: '午餐', date });

    await t.test('desktop dashboard', async () => {
      await showDashboard(desktop);
      await comparePage(desktop, 'desktop-home');
    });

    const mobile = await newPage(browser, app.url, devices['Pixel 7']);
    await t.test('mobile dashboard', async () => {
      await postFixture(mobile, '/api/auth/login', credentials, 200);
      await showDashboard(mobile);
      await comparePage(mobile, 'mobile-home');
    });
  } finally {
    try { await browser?.close(); }
    finally {
      try { await closeApp?.(); }
      finally { await admin.query('DROP SCHEMA "' + schema + '" CASCADE'); }
    }
  }
});
