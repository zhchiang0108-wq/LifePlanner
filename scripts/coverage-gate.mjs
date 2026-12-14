const minimum = { lines: 95, branches: 90 };

export function checkCoverage(summary) {
  const failures = [];
  for (const [metric, target] of Object.entries(minimum)) {
    const { covered, total } = summary?.[metric] ?? {};
    if (!Number.isSafeInteger(covered) || !Number.isSafeInteger(total) ||
        total <= 0 || covered < 0 || covered > total) {
      failures.push(`${metric} has missing or invalid counters`);
    } else if (100n * BigInt(covered) < BigInt(target) * BigInt(total)) {
      failures.push(`${metric} ${covered}/${total} is below ${target}%`);
    }
  }
  if (failures.length) throw new Error(failures.join('\n'));
}
