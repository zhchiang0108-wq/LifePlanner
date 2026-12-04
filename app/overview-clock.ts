import { useEffect, useState } from 'react';

// Re-arm from the current clock after data changes or a suspended tab resumes.
export function useOverviewClock(boundaries: number[], daily = false) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    let timer: number;
    function update() {
      window.clearTimeout(timer);
      const current = Date.now();
      setNow(current);
      let next = daily ? Math.floor((current + 8 * 3600_000) / 86400_000) * 86400_000 + 86400_000 - 8 * 3600_000 : Infinity;
      for (const at of boundaries) if (at > current) next = Math.min(next, at);
      if (Number.isFinite(next)) timer = window.setTimeout(update, Math.min(next - current, 2_147_483_647));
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
