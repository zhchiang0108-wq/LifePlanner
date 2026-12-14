import React, { useEffect, useRef, useState, type MouseEvent } from 'react';
import { PlannerBrand } from './planner-art';

const destinations = [
  { id: 'today', label: '今日總覽' },
  { id: 'calendar', label: '行事曆' },
  { id: 'tasks', label: '待辦' },
  { id: 'expenses', label: '記帳' },
  { id: 'search', label: '搜尋' },
  { id: 'weekly-review', label: '每週回顧' },
] as const;

type Destination = typeof destinations[number]['id'];

function visitSection(id: Destination, header: HTMLElement | null) {
  const section = document.getElementById(id);
  const heading = section?.querySelector<HTMLElement>('h1, h2');
  heading?.focus({ preventScroll: true });
  section?.scrollIntoView({ block: 'start' });
  if (header && heading) {
    const covered = header.getBoundingClientRect().bottom + 8 - heading.getBoundingClientRect().top;
    if (covered > 0) window.scrollBy(0, -covered);
  }
}

export function PlannerTopbar({ email, error, onSignOut }: { email: string; error: string; onSignOut(): void }) {
  const header = useRef<HTMLElement>(null);
  const jump = useRef<number | null>(null);
  const [active, setActive] = useState<Destination>('today');

  useEffect(() => {
    function syncScroll() {
      // The browser can clamp a jump near the end of the page. Keep the
      // selected link active at that position until the user scrolls away.
      if (jump.current === window.scrollY) return;
      jump.current = null;
      const threshold = (header.current?.getBoundingClientRect().bottom ?? 0) + 72;
      const current = destinations.findLast(({ id }) =>
        (document.getElementById(id)?.getBoundingClientRect().top ?? Infinity) <= threshold);
      setActive(current?.id ?? 'today');
    }
    function syncHash() {
      const current = destinations.find(({ id }) => `#${id}` === location.hash);
      if (current) {
        visitSection(current.id, header.current);
        jump.current = window.scrollY;
        setActive(current.id);
      } else {
        jump.current = null;
        syncScroll();
      }
    }
    syncHash();
    window.addEventListener('hashchange', syncHash);
    window.addEventListener('scroll', syncScroll, { passive: true });
    const observer = new ResizeObserver(syncScroll);
    if (header.current) observer.observe(header.current);
    const main = document.querySelector('.planner-main');
    if (main) observer.observe(main);
    return () => {
      window.removeEventListener('hashchange', syncHash);
      window.removeEventListener('scroll', syncScroll);
      observer.disconnect();
    };
  }, []);

  function navigate(event: MouseEvent<HTMLAnchorElement>, id: Destination) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (location.hash !== `#${id}`) history.pushState(null, '', `#${id}`);
    visitSection(id, header.current);
    jump.current = window.scrollY;
    setActive(id);
  }

  return <header className="topbar" ref={header}>
    <div className="topbar-inner">
      <PlannerBrand />
      <nav className="app-nav" aria-label="主要導覽">
        {destinations.map(({ id, label }) => <a key={id} href={`#${id}`}
          aria-current={active === id ? 'location' : undefined} onClick={event => navigate(event, id)}>{label}</a>)}
      </nav>
      <div className="account">
        <span className="account-email" title={email}>{email}</span>
        <button type="button" onClick={onSignOut}>登出</button>
      </div>
    </div>
    {error && <p className="planner-alert" role="alert">{error}</p>}
  </header>;
}
