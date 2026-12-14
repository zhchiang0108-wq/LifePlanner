const dayMs = 86_400_000;
const taipeiOffsetMs = 8 * 3_600_000;
const maxTimeoutMs = 2_147_483_647;

export function nextOverviewDelay(current: number, boundaries: number[], daily: boolean): number | undefined {
  let next = daily
    ? Math.floor((current + taipeiOffsetMs) / dayMs) * dayMs + dayMs - taipeiOffsetMs
    : Infinity;
  for (const at of boundaries) {
    if (at > current) next = Math.min(next, at);
  }
  return Number.isFinite(next) ? Math.min(next - current, maxTimeoutMs) : undefined;
}
