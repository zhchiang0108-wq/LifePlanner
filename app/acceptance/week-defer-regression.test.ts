import { randomUUID } from 'node:crypto';
import { request, type APIRequestContext } from 'playwright';
import { expect, test } from 'vitest';
import pg from 'pg';
import { startApp, type RunningApp } from '../server';
import type { ApiError, PlannerEvent, PlannerTask, TaskInput } from '../shared';

test('week deferral rejects stale selections atomically and requires current consent for every target overlap', async () => {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw Error('Set TEST_DATABASE_URL to a disposable PostgreSQL database');
  const admin = new pg.Pool({ connectionString: url });
  const schema = 'defer_' + randomUUID().replaceAll('-', '');
  const iso = (local: string) => new Date(local + ':00+08:00').toISOString();
  const shift = (value: string) => new Date(Date.parse(value) + 7 * 86_400_000).toISOString();
  const contexts: APIRequestContext[] = [];
  let created = false;
  let app: RunningApp | undefined;
  try {
    await admin.query(`CREATE SCHEMA "${schema}"`);
    created = true;
    const db = new URL(url);
    db.searchParams.set('options', '-c search_path=' + schema);
    app = await startApp({ databaseUrl: db.href, now: () => new Date(iso('2026-12-09T12:00')) });
    async function account() {
      const api = await request.newContext({ baseURL: app!.url });
      contexts.push(api);
      const credentials = { email: randomUUID() + '@example.test', password: 'week-defer-password!42' };
      expect((await api.post('/api/auth/register', { data: credentials })).status()).toBe(201);
      return { api, credentials };
    }
    async function tasks(api: APIRequestContext): Promise<PlannerTask[]> {
      const response = await api.get('/api/tasks');
      expect(response.status()).toBe(200);
      return response.json();
    }
    async function task(api: APIRequestContext, title: string, date: string, start: string, end: string, completed = false): Promise<PlannerTask> {
      const data: TaskInput = { title, start: iso(date + 'T' + start), end: iso(date + 'T' + end), completed,
        reminderAt: iso(date + 'T' + start) };
      const response = await api.post('/api/tasks', { data });
      expect(response.status()).toBe(201);
      return response.json();
    }
    const { api, credentials } = await account();
    const first = await task(api, 'selected Monday', '2026-11-30', '09:00', '10:00');
    const second = await task(api, 'selected Wednesday', '2026-12-02', '13:00', '14:00');
    const completed = await task(api, 'already completed', '2026-12-03', '09:00', '10:00', true);
    const moved = await task(api, 'already deferred', '2026-12-04', '16:00', '17:00');
    const { api: foreign } = await account();
    const foreignTask = await task(foreign, 'another owner', '2026-11-30', '09:00', '10:00');
    const defer = (taskIds: string[], consent = {}) => api.post('/api/tasks/defer-week', {
      data: { weekStart: '2026-11-30', taskIds, ...consent },
    });
    expect((await defer([moved.id])).status()).toBe(200);
    const before = await tasks(api);
    expect(before.find(item => item.id === moved.id)!.start).toBe(shift(moved.start!));
    for (const invalid of [completed.id, foreignTask.id, moved.id]) {
      expect((await defer([first.id, invalid, second.id])).status()).toBe(409);
      expect(await tasks(api), 'A stale or unauthorized member must prevent every selected write').toEqual(before);
      expect(await tasks(foreign)).toEqual([foreignTask]);
    }

    const hiddenResponse = await api.post('/api/events', { data: {
      title: 'hidden destination event', hidden: true,
      start: iso('2026-12-07T09:10'), end: iso('2026-12-07T09:20'),
    } });
    expect(hiddenResponse.status()).toBe(201);
    const hidden: PlannerEvent = await hiddenResponse.json();
    const blocker = await task(api, 'destination task', '2026-12-09', '13:15', '13:30');
    const blocked = await tasks(api);
    const ids = [first.id, second.id];
    const unconfirmed = await defer(ids);
    expect(unconfirmed.status()).toBe(409);
    const disclosure: ApiError = await unconfirmed.json();
    expect(new Set(disclosure.conflicts!.map(item => item.id))).toEqual(new Set([hidden.id, blocker.id]));
    expect(disclosure.confirmationToken).toEqual(expect.any(String));
    for (const consent of [{ confirmOverlap: true }, { confirmationToken: disclosure.confirmationToken }]) {
      expect((await defer(ids, consent)).status(), 'Consent needs both the explicit flag and disclosed token').toBe(409);
      expect(await tasks(api)).toEqual(blocked);
    }

    const otherSession = await request.newContext({ baseURL: app.url });
    contexts.push(otherSession);
    expect((await otherSession.post('/api/auth/login', { data: credentials })).status()).toBe(200);
    const late = await task(otherSession, 'new destination blocker', '2026-12-07', '09:40', '09:50');
    const beforeRetry = await tasks(api);
    const stale = await defer(ids, { confirmOverlap: true, confirmationToken: disclosure.confirmationToken });
    expect(stale.status()).toBe(409);
    const refreshed: ApiError = await stale.json();
    expect(new Set(refreshed.conflicts!.map(item => item.id))).toEqual(new Set([hidden.id, blocker.id, late.id]));
    expect(refreshed.confirmationToken).not.toBe(disclosure.confirmationToken);
    expect(await tasks(api), 'New blockers invalidate consent without partially moving the batch').toEqual(beforeRetry);
    const consent = { confirmOverlap: true, confirmationToken: refreshed.confirmationToken };
    expect((await defer(ids, consent)).status()).toBe(200);
    const expected = beforeRetry.map(item => ids.includes(item.id) ? {
      ...item, start: shift(item.start!), end: shift(item.end!), reminderAt: shift(item.reminderAt!),
    } : item);
    const persisted = await tasks(otherSession);
    expect(persisted).toHaveLength(expected.length);
    expect(persisted).toEqual(expect.arrayContaining(expected));
    expect((await defer(ids, consent)).status(), 'A repeated submission must fail its stale source-week guard').toBe(409);
    expect(await tasks(api), 'Repeated submission cannot shift the tasks a second time').toEqual(persisted);
    const events = await api.get('/api/events');
    expect(events.status()).toBe(200);
    expect(await events.json()).toEqual([hidden]);
    expect(await tasks(foreign)).toEqual([foreignTask]);
  } finally {
    try { await Promise.all(contexts.map(context => context.dispose())); }
    finally {
      try { await app?.close(); }
      finally {
        try { if (created) await admin.query(`DROP SCHEMA "${schema}" CASCADE`); }
        finally { await admin.end(); }
      }
    }
  }
});
