import { build } from 'esbuild';
import { chromium } from 'playwright';
import { expect, test } from 'vitest';

test('next event advances one millisecond after its start and refreshes after edits, removal, and waking', async () => {
  const bundle = await build({ bundle: true, write: false, stdin: { loader: 'tsx', resolveDir: process.cwd(), contents: `
    import React from 'react';
    import { createRoot } from 'react-dom/client';
    import { flushSync } from 'react-dom';
    import { TodayOverview } from './app/today-overview';
    const root = createRoot(document.getElementById('root'));
    window.renderEvents = events => flushSync(() => root.render(
      <TodayOverview events={events} tasks={[]} expenses={[]}
        status={{events:'ready', tasks:'ready', expenses:'ready'}}
        onEditEvent={() => {}} onEditTask={() => {}} onViewExpenses={() => {}} />
    ));
  ` } });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const start = Date.parse('2026-12-01T10:00:00+08:00');
    await page.clock.install({ time: new Date(start - 60_000) });
    await page.clock.pauseAt(new Date(start - 1_000));
    await page.setContent('<div id="root"></div>');
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    const event = (id: string, offset: number) => ({
      id, title: `Event ${id}`, hidden: false,
      start: new Date(start + offset).toISOString(),
      end: new Date(start + offset + 60_000).toISOString(),
    });
    const render = (events: ReturnType<typeof event>[]) => page.evaluate(events =>
      (window as unknown as { renderEvents(events: unknown[]): void }).renderEvents(events), events);
    const next = page.getByRole('group').first();
    const shown = async (title: string) => {
      await next.getByText(title, { exact: true }).waitFor();
      expect(await next.locator('p').first().textContent()).toBe(title);
    };
    const later = [event('B', 60_000), event('C', 120_000)];
    await render([event('A', 0), ...later]);
    await shown('Event A');
    await page.clock.runFor(1_000);
    await shown('Event A'); // start == now remains eligible.
    await page.clock.runFor(1);
    await shown('Event B'); // No navigation or reload between these checks.

    await render([event('A', 10_000), ...later]);
    await shown('Event A');
    await page.clock.runFor(9_999);
    await shown('Event A');
    await page.clock.runFor(1);
    await shown('Event B');

    await render([event('A', 20_000), ...later]);
    await shown('Event A');
    await render(later);
    await shown('Event B');
    await page.clock.runFor(10_000);
    await shown('Event B');

    // Moving wall time alone models a suspended tab without firing its timers.
    await page.clock.setSystemTime(new Date(start + 60_001));
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await shown('Event C');
  } finally { await browser.close(); }
});
