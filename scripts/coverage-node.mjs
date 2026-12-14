import { saveNodeCoverage } from './coverage-runtime.ts';

process.on('exit', () => saveNodeCoverage(process.env.PLANNER_COVERAGE_SUITE));
