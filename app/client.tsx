import React, { useEffect, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import type { AuthResponse, Credentials, EventInput, PlannerEvent, PlannerExpense, PlannerTask, TaskInput, ApiError } from './shared';
import './style.css';
import { Calendar, localTime, toInstant, shiftDate } from './calendar';
import { MonthCalendar } from './month-calendar';
import { isCalendarDate, shiftMonth } from './month-dates';
import { TodayOverview } from './today-overview';
import { PlannerBrand, PlannerLandscape } from './planner-art';
import { PlannerTopbar } from './planner-topbar';
import type { SourceStatus } from './source-status';
import { Expenses } from './expenses';
import { EventList } from './event-list';
import { TaskEditor, TaskControls } from './task-editor';
import { WeeklyReview } from './weekly-review';
import { SearchFilters } from './search-filters';

class RequestError extends Error {
  constructor(public data: ApiError) { super(data.error); }
}
async function request<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch(path, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await response.json();
  if (!response.ok) throw new RequestError(data as ApiError);
  return data as T;
}
function App() {
  const mode = location.pathname === '/register' ? 'register' : 'login';
  const [isAuthPage, setIsAuthPage] = useState(() => ['/register', '/login'].includes(location.pathname));
  const [error, setError] = useState('');
  const [events, setEvents] = useState<PlannerEvent[]>([]);
  const [tasks, setTasks] = useState<PlannerTask[]>([]);
  const [expenses, setExpenses] = useState<PlannerExpense[]>([]);
  const [eventsStatus, setEventsStatus] = useState<SourceStatus>('loading');
  const [tasksStatus, setTasksStatus] = useState<SourceStatus>('loading');
  const [expensesStatus, setExpensesStatus] = useState<SourceStatus>('loading');
  const [taskActive, setTaskActive] = useState(false);
  const [editingTask, setEditingTask] = useState<PlannerTask | null>(null);
  const [taskEditorVersion, setTaskEditorVersion] = useState(0);
  const [taskConfirmationToken, setTaskConfirmationToken] = useState<string>();
  const [quickEntry, setQuickEntry] = useState<{ kind: 'expense' | 'task' | 'event'; date: string }>();
  useEffect(() => {
    if (!quickEntry) return;
    const field = document.getElementById(`${quickEntry.kind}-quick-field`);
    field?.scrollIntoView({ block: 'center' });
    field?.focus({ preventScroll: true });
  }, [quickEntry]);
  function editTask(task: PlannerTask) {
    setTaskConfirmationToken(undefined);
    setEditingTask(task); setTaskActive(true); setTaskEditorVersion(v => v + 1); setError('');
    document.getElementById('task-editor')?.scrollIntoView({ block: 'center' });
  }
  async function completeTask(task: PlannerTask, completed: boolean) {
    setError('');
    try {
      const updated = await request<PlannerTask>(`/api/tasks/${task.id}`, 'PATCH', { completed });
      setTasks(current => current.map(item => item.id === updated.id ? updated : item));
    } catch (e) { setError((e as Error).message); }
  }
  async function saveTask(input: TaskInput) {
    setError('');
    try {
      await request<PlannerTask>(editingTask ? `/api/tasks/${editingTask.id}` : '/api/tasks', editingTask ? 'PATCH' : 'POST', { ...input, confirmationToken: taskConfirmationToken });
      setTasks(await request<PlannerTask[]>('/api/tasks'));
      setEditingTask(null); setTaskConfirmationToken(undefined); return true;
    } catch (e) {
      setTaskConfirmationToken(e instanceof RequestError ? e.data.confirmationToken : undefined);
      setError((e as Error).message); return false;
    }
  }
  async function confirmTask(input: TaskInput) {
    if (taskConfirmationToken || !input.start || !input.end) return;
    try {
      const disclosure = await request<ApiError>('/api/conflicts', 'POST', { kind: 'tasks', id: editingTask?.id, input });
      setTaskConfirmationToken(disclosure.confirmationToken);
      setError(disclosure.conflicts?.length ? disclosure.error : '');
    } catch (e) { setError((e as Error).message); throw e; }
  }
  const [email, setEmail] = useState('');
  const [view, setView] = useState<'日' | '週' | '月'>('日');
  const [date, setDate] = useState(() => localTime(new Date().toISOString()).slice(0, 10));
  const [preferredMonthDay, setPreferredMonthDay] = useState<number>();
  function selectDate(nextDate: string) {
    if (!isCalendarDate(nextDate)) return;
    setDate(nextDate);
    setPreferredMonthDay(undefined);
  }
  function movePeriod(direction: -1 | 1) {
    if (view === '月') {
      const day = preferredMonthDay ?? Number(date.slice(8, 10));
      setDate(shiftMonth(date, direction, day));
      setPreferredMonthDay(day);
      return;
    }
    selectDate(shiftDate(date, direction * (view === '日' ? 1 : 7)));
  }
  const [editing, setEditing] = useState<PlannerEvent | null>(null);
  const [draft, setDraft] = useState({ title: '', start: '', end: '', reminderAt: '', allDay: false, hidden: false, confirmOverlap: false });
  const [showHidden, setShowHidden] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmationToken, setConfirmationToken] = useState<string>();
  const [recurrence, setRecurrence] = useState<EventInput['recurrence']>();
  const finishedSeries = !!editing?.seriesId && !events.some(item => item.seriesId === editing.seriesId && Date.parse(item.start) >= Date.now());
  function changeDraft(patch: Partial<typeof draft>) {
    setConfirmationToken(undefined);
    setDraft(current => ({ ...current, ...patch, confirmOverlap: false }));
  }
  function changeRecurrence(next: EventInput['recurrence']) {
    setRecurrence(next);
    changeDraft({});
  }
  function eventInput(): EventInput {
    if (finishedSeries) throw new Error('此系列已無未來行程，僅供檢視。');
    if (recurrence && (!recurrence.weekdays.length || !recurrence.until)) {
      throw new Error('請選擇至少一個星期與重複結束日期');
    }
    if (recurrence && !editing?.seriesId && recurrence.until < draft.start.slice(0, 10)) {
      throw new Error('重複結束日期不得早於開始日期');
    }
    return { ...draft, recurrence, reminderAt: draft.reminderAt ? toInstant(draft.reminderAt) : null,
      confirmationToken, start: toInstant(draft.start), end: toInstant(draft.end) };
  }
  async function confirmEvent(checked: boolean) {
    setDraft(current => ({ ...current, confirmOverlap: checked }));
    if (!checked || confirmationToken) return;
    setSaving(true);
    try {
      const input = eventInput();
      const disclosure = await request<ApiError>('/api/conflicts', 'POST', { kind: 'events', id: editing?.id, input });
      setConfirmationToken(disclosure.confirmationToken);
      setError(disclosure.conflicts?.length ? disclosure.error : '');
    } catch (e) {
      setDraft(current => ({ ...current, confirmOverlap: false })); setError((e as Error).message);
    } finally { setSaving(false); }
  }
  function resetEditor(start = '') {
    setConfirmationToken(undefined);
    setRecurrence(undefined);
    setEditing(null);
    setDraft({ title: '', start, end: start ? localTime(new Date(Date.parse(toInstant(start)) + 3600_000).toISOString()) : '', reminderAt: '', allDay: false, hidden: false, confirmOverlap: false });
  }
  function create(start = '') {
    setTaskActive(false);
    resetEditor(start);
    setError('');
    document.getElementById('event-editor')?.scrollIntoView({ block: 'center' });
  }
  function quickAdd(kind: 'expense' | 'task' | 'event') {
    if (kind === 'task') {
      if (editingTask) {
        setTaskConfirmationToken(undefined);
        setEditingTask(null);
        setTaskEditorVersion(v => v + 1);
      }
      setTaskActive(true);
      setError('');
    } else if (kind === 'event') {
      // Repeated presses keep an unfinished new item; an edited item must
      // become a new one before the quick action can save it.
      if (editing || (!draft.title && !draft.start && !draft.end && !draft.reminderAt && !draft.allDay && !draft.hidden && !recurrence)) {
        resetEditor(`${date}T09:00`);
      }
      setTaskActive(false);
      setError('');
    }
    setQuickEntry({ kind, date });
  }
  function edit(event: PlannerEvent) {
    setConfirmationToken(undefined);
    const next = event.seriesId && Date.parse(event.start) < Date.now()
      ? events.filter(item => item.seriesId === event.seriesId && Date.parse(item.start) >= Date.now()).sort((a, b) => a.start.localeCompare(b.start))[0]
      : undefined;
    const template = next ?? event;
    setRecurrence(template.recurrence ? { ...template.recurrence, weekdays: [...template.recurrence.weekdays] } : undefined);
    setTaskActive(false);
    setEditing(event);
    setDraft({ title: template.title, start: localTime(template.start), end: localTime(template.end), reminderAt: template.reminderAt ? localTime(template.reminderAt) : '', allDay: template.allDay ?? false, hidden: template.hidden ?? false, confirmOverlap: false });
    setError('');
    document.getElementById('event-editor')?.scrollIntoView({ block: 'center' });
  }
  useEffect(() => {
    if (isAuthPage) return;
    void request<AuthResponse>('/api/auth/me').then(result => setEmail(result.user.email)).catch(() => location.assign('/login'));
    void request<PlannerEvent[]>('/api/events').then(rows => { setEvents(rows); setEventsStatus('ready'); }).catch(e => { setEventsStatus('error'); setError(e.message); });
    void request<PlannerTask[]>('/api/tasks').then(rows => { setTasks(rows); setTasksStatus('ready'); }).catch(e => { setTasksStatus('error'); setError(e.message); });
    void request<PlannerExpense[]>('/api/expenses').then(rows => { setExpenses(rows); setExpensesStatus('ready'); }).catch(e => { setExpensesStatus('error'); setError(e.message); });
  }, [isAuthPage]);
  async function authenticate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); setError('');
    const data = new FormData(e.currentTarget);
    const credentials: Credentials = { email: String(data.get('email')), password: String(data.get('password')) };
    try {
      const result = await request<AuthResponse>(`/api/auth/${mode}`, 'POST', credentials);
      setEmail(result.user.email);
      history.replaceState(null, '', '/');
      setIsAuthPage(false);
    }
    catch (e) { setError((e as Error).message); }
  }
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); setError('');
    setSaving(true);
    try {
      const input = eventInput();
      await request<PlannerEvent>(editing ? `/api/events/${editing.id}` : '/api/events', editing ? 'PATCH' : 'POST', input);
      setEvents(await request<PlannerEvent[]>('/api/events'));
      resetEditor();
    }
    catch (e) {
      setConfirmationToken(e instanceof RequestError ? e.data.confirmationToken : undefined);
      setDraft(current => ({ ...current, confirmOverlap: false }));
      setError((e as Error).message);
    }
    finally { setSaving(false); }
  }
  async function remove() {
    if (!editing || finishedSeries || !window.confirm(editing.seriesId ? `刪除「${editing.title}」的未來系列行程與提醒？過去行程將保留。` : `刪除「${editing.title}」？`)) return;
    setError(''); setSaving(true);
    try {
      await request(`/api/events/${editing.id}`, 'DELETE');
      setEvents(await request<PlannerEvent[]>('/api/events'));
      resetEditor();
    } catch (e) { setError((e as Error).message); }
    finally { setSaving(false); }
  }
  const sourceStatus = { events: eventsStatus, tasks: tasksStatus, expenses: expensesStatus };
  const calendarEvents = events.filter(event => showHidden || !event.hidden);
  if (isAuthPage) return <main className="signin-shell">
    <div className="signin-art">
      <PlannerBrand />
      <div className="signin-art-heading">
        <h1>安排每一天</h1>
        <p>在同一個地方管理行程、待辦、提醒與支出。</p>
      </div>
      <PlannerLandscape className="signin-landscape" />
    </div>
    <section className="signin-form" aria-labelledby="signin-title">
      <h2 id="signin-title">{mode === 'register' ? '建立帳號' : '登入帳號'}</h2>
      {error && <p role="alert">{error}</p>}
      <form onSubmit={authenticate}>
        <label>電子郵件<input name="email" type="email" autoComplete="email" required /></label>
        <label>密碼<input name="password" type="password" minLength={12} maxLength={128} aria-describedby="password-hint"
          autoComplete={mode === 'register' ? 'new-password' : 'current-password'} required /></label>
        <p id="password-hint" className="password-hint">密碼至少需要 12 個字元。</p>
        <button>{mode === 'register' ? '註冊' : '登入'}</button>
      </form>
      <a href={mode === 'register' ? '/login' : '/register'}>{mode === 'register' ? '已有帳號，前往登入' : '建立新帳號'}</a>
    </section>
  </main>;
  return <>
    <PlannerTopbar email={email} error={error} onSignOut={async () => {
      setError('');
      try { await request('/api/auth/logout', 'POST'); location.assign('/login'); }
      catch (cause) { setError((cause as Error).message); }
    }} />
    <main className="planner-main">
      <TodayOverview events={events} tasks={tasks} expenses={expenses} onEditEvent={edit} onEditTask={editTask}
        status={sourceStatus} onQuickAdd={quickAdd}
        onViewExpenses={today => {
          selectDate(today);
          const list = document.getElementById('expense-list');
          list?.scrollIntoView({ block: 'center' });
          list?.focus({ preventScroll: true });
        }} />
      <section className="planner-panel calendar-panel" id="calendar" aria-labelledby="calendar-heading">
        <h2 id="calendar-heading" tabIndex={-1}>行事曆</h2>
        <div className="calendar-toolbar">
          <div className="calendar-view-actions" role="group" aria-label="行事曆檢視">
            <button type="button" aria-pressed={view === '日'} onClick={() => setView('日')}>日</button>
            <button type="button" aria-pressed={view === '週'} onClick={() => setView('週')}>週</button>
            <button type="button" aria-pressed={view === '月'} onClick={() => setView('月')}>月</button>
          </div>
          <label>日期<input type="date" required value={date} onChange={e => selectDate(e.target.value)} /></label>
          <div className="calendar-date-actions">
            <button type="button" disabled={view === '月' && date.startsWith('0001-01-')} onClick={() => movePeriod(-1)}>上一{view}</button>
            <button type="button" onClick={() => selectDate(localTime(new Date().toISOString()).slice(0, 10))}>今天</button>
            <button type="button" disabled={view === '月' && date.startsWith('9999-12-')} onClick={() => movePeriod(1)}>下一{view}</button>
          </div>
          <label className="confirm calendar-hidden"><input type="checkbox" checked={showHidden} onChange={e => setShowHidden(e.target.checked)} />顯示隱藏行程</label>
        </div>
        <div className={view === '月' ? 'calendar-layout calendar-layout-month' : 'calendar-layout'}>
          <div className="calendar-column">
            {view === '月' ? <MonthCalendar date={date} events={calendarEvents} tasks={tasks} onSelect={selectDate} /> :
              <Calendar view={view} date={date} events={calendarEvents} onCreate={create} onEdit={edit} />}
          </div>
          <div className="calendar-agenda">
            <EventList view={view} date={date} events={events} onEdit={edit} tasks={tasks} onEditTask={editTask} onCompleteTask={completeTask} />
          </div>
        </div>
        <div className="event-editor">
          <h3 id="event-editor">{editing ? '修改行程' : '新增行程'}</h3><p>時間以台北時區（UTC+8）輸入與顯示。{view === '月' ? '從日行程清單選取行程修改與刪除。' : '點選時間格新增，或點選行程編輯。單次計時行程可拖曳右上方移動、右下方調整時長，每次 15 分鐘。放開後按「儲存行程」才會更新。'}</p><form onSubmit={save}>
            <label>行程名稱<input id="event-quick-field" name="title" maxLength={200} required value={draft.title} onFocus={() => setTaskActive(false)} onChange={e => changeDraft({ title: e.target.value })} /></label>
            {!taskActive && <>
            <label>開始時間<input name="start" type="datetime-local" required value={draft.start} onChange={e => changeDraft({ start: e.target.value })} /></label>
            <label>結束時間<input name="end" type="datetime-local" required value={draft.end} onChange={e => changeDraft({ end: e.target.value })} /></label>
            <label>行程提醒時間<input type="datetime-local" value={draft.reminderAt} onChange={e => changeDraft({ reminderAt: e.target.value })} /></label>
            <label className="confirm"><input name="allDay" type="checkbox" checked={draft.allDay} onChange={e => changeDraft({ allDay: e.target.checked })} />全天</label>
            {draft.allDay && <p>全天起訖須為台北時間午夜；結束日期不包含在行程內。</p>}
            <label className="confirm"><input name="hidden" type="checkbox" checked={draft.hidden} onChange={e => changeDraft({ hidden: e.target.checked })} />隱藏行程</label>
            <label className="confirm"><input name="weekly" type="checkbox" disabled={saving || !!editing?.seriesId} checked={!!recurrence}
              onChange={e => changeRecurrence(e.target.checked ? { frequency: 'weekly', weekdays: [], until: '' } : undefined)} />每週重複</label>
            {recurrence && <fieldset disabled={saving || finishedSeries}>
              <legend>重複星期</legend>
              {([1, 2, 3, 4, 5, 6, 0] as const).map(day => <label className="confirm" key={day}>
                <input type="checkbox" checked={recurrence.weekdays.includes(day)} onChange={e => changeRecurrence({ ...recurrence,
                  weekdays: e.target.checked ? [...recurrence.weekdays, day].sort((a, b) => a - b) : recurrence.weekdays.filter(value => value !== day) })} />
                {['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'][day]}
              </label>)}
              <label>重複結束日期<input name="recurrenceUntil" type="date" required min={editing?.seriesId ? undefined : draft.start.slice(0, 10)} value={recurrence.until}
                onChange={e => changeRecurrence({ ...recurrence, until: e.target.value })} /></label>
            </fieldset>}
            {editing?.seriesId && <p>儲存或刪除系列會更新未來行程與提醒，保留過去行程。</p>}
            {editing?.seriesId && Date.parse(editing.start) < Date.now() && <p>{finishedSeries ? '此系列已無未來行程，僅供檢視。' : '已開啟過去行程；編輯欄位顯示下一筆未來行程的設定。'}</p>}
            <label className="confirm"><input name="confirmOverlap" type="checkbox" disabled={saving} checked={draft.confirmOverlap} onChange={e => { void confirmEvent(e.target.checked); }} />確認允許時段重疊</label>
            <button disabled={saving || finishedSeries}>{editing?.seriesId ? '儲存系列' : '儲存行程'}</button>
            {editing && <button className="button-danger" type="button" disabled={saving || finishedSeries} onClick={remove}>{editing.seriesId ? '刪除系列' : '刪除行程'}</button>}
            <button className="button-secondary" type="button" disabled={saving} onClick={() => create()}>取消編輯</button>
            </>}
          </form>
        </div>
      </section>
      <section className="planner-panel" id="tasks" aria-labelledby="tasks-heading">
        <h2 id="tasks-heading" tabIndex={-1}>待辦</h2>
        <div className="tasks-layout">
          <TaskEditor key={taskEditorVersion} editing={editingTask} active={taskActive} onActivate={() => setTaskActive(true)} onSave={saveTask} onConfirm={confirmTask}
            onCancel={() => { setTaskConfirmationToken(undefined); setEditingTask(null); setTaskActive(false); setTaskEditorVersion(v => v + 1); setError(''); }} />
          <section aria-label="未排程待辦"><h2>未排程待辦</h2><ul>{tasks.filter(task => task.start === null).map(task =>
            <li key={task.id} data-testid={`task-${task.id}`}><strong>{task.title}</strong>
              <TaskControls task={task} onEdit={editTask} onComplete={completeTask} />
            </li>)}</ul>{!tasks.some(task => task.start === null) && <p>尚無未排程待辦</p>}</section>
        </div>
      </section>
      <section className="planner-panel" id="expenses" aria-labelledby="expenses-heading">
        <h2 id="expenses-heading" tabIndex={-1}>記帳</h2>
        <div className="expenses-layout">
          <Expenses date={date} request={request} expenses={expenses} loaded={expensesStatus === 'ready'}
            onSaved={expense => setExpenses(current => [...current, expense])} quickAdd={quickEntry?.kind === 'expense' ? quickEntry : undefined} />
        </div>
      </section>
      <SearchFilters events={events} tasks={tasks} expenses={expenses} onEditEvent={edit} onEditTask={editTask}
        status={sourceStatus} />
      <WeeklyReview date={date} tasks={tasks} expenses={expenses} status={sourceStatus}
          onDateChange={selectDate} onEditTask={editTask}
        onDefer={async input => {
          const updated = await request<PlannerTask[]>('/api/tasks/defer-week', 'POST', input);
          const replacements = new Map(updated.map(task => [task.id, task]));
          setTasks(current => current.map(task => replacements.get(task.id) ?? task));
        }}
        onReloadTasks={async () => {
          try {
            setTasks(await request<PlannerTask[]>('/api/tasks'));
            setTasksStatus('ready');
          } catch (cause) { setTasksStatus('error'); throw cause; }
        }} />
    </main>
  </>;
}
createRoot(document.getElementById('root')!).render(<App />);
