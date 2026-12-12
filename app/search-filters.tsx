import React, { useState } from 'react';
import { localTime } from './calendar';
import type { PlannerEvent, PlannerExpense, PlannerTask } from './shared';
import type { SourceStatus } from './today-overview';

function sourceMessage(status: SourceStatus, name: string) {
  if (status === 'ready') return null;
  return <p role="status">{name}{status === 'loading' ? '載入中…' : '暫時無法載入'}</p>;
}

function scheduleTime(start: string | null, end: string | null) {
  if (!start || !end) return '未排程';
  return <>
    <time dateTime={start}>{localTime(start).replace('T', ' ')}</time>
    {' – '}
    <time dateTime={end}>{localTime(end).replace('T', ' ')}</time>
  </>;
}

export function SearchFilters({ events, tasks, expenses, status, onEditEvent, onEditTask }: {
  events: PlannerEvent[]; tasks: PlannerTask[]; expenses: PlannerExpense[];
  status: { events: SourceStatus; tasks: SourceStatus; expenses: SourceStatus };
  onEditEvent(event: PlannerEvent): void; onEditTask(task: PlannerTask): void;
}) {
  const [keyword, setKeyword] = useState('');
  const [expenseDate, setExpenseDate] = useState('');
  const [expenseCategory, setExpenseCategory] = useState('');
  const query = keyword.trim().toLowerCase();
  const titleMatches = ({ title }: { title: string }) => title.toLowerCase().includes(query);
  const matchingEvents = query ? events.filter(titleMatches) : [];
  const matchingTasks = query ? tasks.filter(titleMatches) : [];
  const hasSearchResults = matchingEvents.length > 0 || matchingTasks.length > 0;
  const categories = [...new Set(expenses.map(expense => expense.category))].sort((a, b) => a.localeCompare(b, 'zh-TW'));
  const hasExpenseFilters = Boolean(expenseDate || expenseCategory);
  const matchingExpenses = hasExpenseFilters ? expenses.filter(expense =>
    (!expenseDate || expense.date === expenseDate) && (!expenseCategory || expense.category === expenseCategory))
    .sort((a, b) => b.date.localeCompare(a.date)) : [];

  function clearConditions() {
    setKeyword('');
    setExpenseDate('');
    setExpenseCategory('');
  }

  return <section aria-label="搜尋與篩選" className="search-filters">
    <div className="search-filters-heading">
      <h2>搜尋與篩選</h2>
      <button type="button" onClick={clearConditions}>清除條件</button>
    </div>
    <div className="search-filters-panels">
      <section role="group" aria-label="行程與待辦搜尋結果">
        <h3>行程與待辦</h3>
        <label>行程與待辦關鍵字<input type="search" value={keyword} onChange={e => setKeyword(e.target.value)} /></label>
        {sourceMessage(status.events, '行程')}
        {sourceMessage(status.tasks, '待辦')}
        {!query && <p>輸入標題關鍵字以搜尋所有日期的行程與待辦。</p>}
        {query && !hasSearchResults && status.events === 'ready' && status.tasks === 'ready' &&
          <p role="status">找不到符合關鍵字的行程或待辦。</p>}
        {hasSearchResults && <ul role="list">
          {matchingEvents.map(event => <li key={`event-${event.id}`}>
            <button type="button" className="list-event" onClick={() => onEditEvent(event)}>
              <strong>{event.title}</strong>
              <span>行程{event.allDay && '・全天'}{event.hidden && '・已隱藏'}</span>
              <span>{scheduleTime(event.start, event.end)}</span>
            </button>
          </li>)}
          {matchingTasks.map(task => <li key={`task-${task.id}`}>
            <button type="button" className="list-event" onClick={() => onEditTask(task)}>
              <strong>{task.title}</strong>
              <span>待辦・{task.completed ? '已完成' : '未完成'}</span>
              <span>{scheduleTime(task.start, task.end)}</span>
            </button>
          </li>)}
        </ul>}
      </section>
      <section role="group" aria-label="支出篩選結果">
        <h3>支出篩選</h3>
        <div className="expense-filter-fields">
          <label>篩選日期<input type="date" value={expenseDate} onChange={e => setExpenseDate(e.target.value)} /></label>
          <label>篩選類別<select value={expenseCategory} onChange={e => setExpenseCategory(e.target.value)}>
            <option value="">所有類別</option>
            {categories.map(category => <option key={category} value={category}>{category}</option>)}
          </select></label>
        </div>
        {sourceMessage(status.expenses, '支出')}
        {!hasExpenseFilters && <p>選擇日期或類別以查看符合條件的支出。</p>}
        {hasExpenseFilters && !matchingExpenses.length && status.expenses === 'ready' &&
          <p role="status">找不到符合篩選條件的支出。</p>}
        {matchingExpenses.length > 0 && <ul role="list">
          {matchingExpenses.map(expense => <li key={expense.id}>
            <time dateTime={expense.date}>{expense.date}</time>{' ・ '}{expense.category}{' ・ '}<strong>{expense.amount}</strong>
          </li>)}
        </ul>}
      </section>
    </div>
  </section>;
}
