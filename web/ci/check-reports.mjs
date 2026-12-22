// Compare native runner reports with the reviewed, parameter-expanded inventory.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import console from 'node:console';
import { URL } from 'node:url';

const [kind, reportPath] = process.argv.slice(2);
if (!['vitest', 'playwright'].includes(kind) || !reportPath) {
  throw new Error('Usage: node ci/check-reports.mjs <vitest|playwright> <report>');
}
const inventory = JSON.parse(readFileSync(new URL('./mandatory-tests.json', import.meta.url), 'utf8'));
const report = JSON.parse(readFileSync(reportPath, 'utf8'));
const actual = new Map();
function add(identity, passed) {
  if (!passed) throw new Error('Test did not pass: ' + identity);
  actual.set(identity, (actual.get(identity) ?? 0) + 1);
}
if (kind === 'vitest') {
  if (report.success !== true || !Array.isArray(report.testResults)) throw new Error('Invalid or unsuccessful Vitest report');
  for (const suite of report.testResults) {
    const file = path.relative(process.cwd(), suite.name).split(path.sep).join('/');
    if (!Array.isArray(suite.assertionResults)) throw new Error('Missing Vitest assertions');
    for (const test of suite.assertionResults) add(file + ' :: ' + test.fullName, test.status === 'passed');
  }
} else {
  if (!Array.isArray(report.suites) || !Array.isArray(report.errors) || report.errors.length) throw new Error('Invalid or unsuccessful Playwright report');
  function visit(suite, parents = []) {
    const next = suite.file ? parents : [...parents, suite.title];
    for (const spec of suite.specs ?? []) {
      for (const test of spec.tests ?? []) {
        const identity = 'e2e/' + spec.file.replaceAll('\\', '/') + ' :: ' + [...next, spec.title].filter(Boolean).join(' > ') + ' :: ' + test.projectName;
        add(identity, spec.ok === true && test.expectedStatus === 'passed' &&
          test.status === 'expected' && test.results?.length > 0 &&
          test.results.every((result) => result.status === 'passed'));
      }
    }
    for (const child of suite.suites ?? []) visit(child, next);
  }
  for (const suite of report.suites) visit(suite);
}
const required = new Map();
for (const identity of inventory[kind]) required.set(identity, (required.get(identity) ?? 0) + 1);
if (required.size === 0) throw new Error('Mandatory inventory is empty');
for (const [identity, count] of required) {
  if ((actual.get(identity) ?? 0) < count) throw new Error('Missing mandatory test: ' + identity);
}
console.log(kind + ': all mandatory test identities passed');
