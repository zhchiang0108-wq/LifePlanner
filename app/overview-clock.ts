import { useEffect, useState } from 'react';
import { nextOverviewDelay } from './overview-timing';

// Re-arm from the current clock after data changes or a suspended tab resumes.
export function useOverviewClock(boundaries: number[], daily = false) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    let timer: number;
    function update() {
      window.clearTimeout(timer);
      const current = Date.now();
      setNow(current);
      const delay = nextOverviewDelay(current, boundaries, daily);
      if (delay !== undefined) timer = window.setTimeout(update, delay);
    }
    update();
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, [boundaries, daily]);
  return now;
}
