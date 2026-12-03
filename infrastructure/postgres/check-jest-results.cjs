const { readFileSync } = require('node:fs');

const [reportPath, suite, minimumTests] = process.argv.slice(2);
const report = JSON.parse(readFileSync(reportPath, 'utf8'));
const cases = report.testResults.flatMap((result) => result.assertionResults);

if (
  report.success !== true ||
  report.numPassedTestSuites < 1 ||
  report.numPendingTestSuites !== 0 ||
  report.numPendingTests !== 0 ||
  report.numTodoTests !== 0 ||
  cases.length < Number(minimumTests) ||
  cases.some((testCase) => testCase.status !== 'passed')
) {
  throw new Error(`${suite}: expected at least ${minimumTests} PostgreSQL tests and every test to pass.`);
}

console.log(`${suite}: all ${cases.length} PostgreSQL tests passed.`);
