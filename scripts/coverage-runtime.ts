import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserContext, Page } from 'playwright';

type Coverage = Record<string, {
  s: Record<string, number>;
  f: Record<string, number>;
  b: Record<string, number[]>;
}>;

type InstrumentedGlobal = {
  __lifePlannerCoverage__?: Coverage;
  __saveLifePlannerCoverage?: (coverage: Coverage) => Promise<void>;
};

const directory = process.env.PLANNER_COVERAGE_RAW;
export const coverageEnabled = Boolean(directory);

function saveCoverage(source: 'browser' | 'vitest' | 'unit' | 'properties', snapshot?: Coverage) {
  if (!directory || !snapshot || !Object.keys(snapshot).length) return;
  const counters = Object.fromEntries(Object.entries(snapshot).map(([file, { s, f, b }]) => [file, { s, f, b }]));
  writeFileSync(join(directory, source + '-' + randomUUID() + '.json'), JSON.stringify(counters));
}

export function saveNodeCoverage(source: 'vitest' | 'unit' | 'properties') {
  saveCoverage(source, (globalThis as InstrumentedGlobal).__lifePlannerCoverage__);
}

export async function collectBrowserCoverage(context: BrowserContext) {
  async function capture(page: Page) {
    if (page.isClosed()) return;
    const snapshot = await page.evaluate(() => (globalThis as InstrumentedGlobal).__lifePlannerCoverage__);
    saveCoverage('browser', snapshot);
  }

  // Pagehide preserves counters on redirects that replace the application's document.
  await context.exposeBinding('__saveLifePlannerCoverage', (_source, snapshot: Coverage) => {
    saveCoverage('browser', snapshot);
  });
  await context.addInitScript(() => {
    const browser = globalThis as InstrumentedGlobal;
    addEventListener('pagehide', () => {
      if (browser.__lifePlannerCoverage__) void browser.__saveLifePlannerCoverage?.(browser.__lifePlannerCoverage__);
    });
  });

  function watchPage(page: Page) {
    const close = page.close.bind(page);
    const goto = page.goto.bind(page);
    const reload = page.reload.bind(page);
    page.close = async options => { try { await capture(page); } finally { await close(options); } };
    page.goto = async (url, options) => { await capture(page); return goto(url, options); };
    page.reload = async options => { await capture(page); return reload(options); };
  }
  context.on('page', watchPage);
  for (const page of context.pages()) watchPage(page);
  return () => Promise.all(context.pages().map(capture));
}
