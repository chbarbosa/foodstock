// Fail closed if the approved real-backend scenario was not run successfully.
import { readFileSync } from 'node:fs';
import process from 'node:process';
import console from 'node:console';

const file = process.argv[2];
if (!file) throw new Error('Usage: node ci/check-p12-report.mjs <report>');
const report = JSON.parse(readFileSync(file, 'utf8'));
if (!Array.isArray(report.suites) || !Array.isArray(report.errors) || report.errors.length) {
  throw new Error('Invalid or unsuccessful Playwright report');
}
const matches = [];
function visit(suite) {
  for (const spec of suite.specs ?? []) {
    if (spec.file?.replaceAll('\\', '/') === 'real-backend.spec.ts' &&
        spec.title === 'P12: built React against real NestJS and restricted PostgreSQL') {
      matches.push(spec);
    }
  }
  for (const child of suite.suites ?? []) visit(child);
}
for (const suite of report.suites) visit(suite);
if (matches.length !== 1 || matches[0].ok !== true || matches[0].tests?.length !== 1) {
  throw new Error('Missing, duplicate, or unsuccessful P12 scenario');
}
const test = matches[0].tests[0];
if (test.projectName !== 'chromium' || test.expectedStatus !== 'passed' ||
    test.status !== 'expected' || test.results?.length !== 1 ||
    test.results[0].status !== 'passed') {
  throw new Error('P12 did not pass exactly once in Chromium');
}
console.log('P12: mandatory scenario passed');
