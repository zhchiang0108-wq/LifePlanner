import { spawnSync } from 'node:child_process';

const { status, error } = spawnSync(process.execPath, [
  '--test',
  '--test-isolation=none',
  'tests/*.test.ts',
  'tests/properties/*.test.ts',
], {
  env: { ...process.env, FC_SEED: '20261213', FC_PATH: '' },
  stdio: 'inherit',
  // The Windows runner cannot always terminate a non-terminating mutant's child process.
  timeout: 3_000,
});

if (error) throw error;
process.exitCode = status ?? 1;
