import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { calculateReportSummary, filterReportRows, isReportDateInRange } from '../src/modules/reports.js';

const now = new Date(2026, 11, 13, 12, 0, 0);

test('report ranges include both calendar boundaries and exclude older/future dates', () => {
  assert.equal(isReportDateInRange('2026-12-07', '7', now), true);
  assert.equal(isReportDateInRange('2026-12-06', '7', now), false);
  assert.equal(isReportDateInRange('2026-12-13', '7', now), true);
  assert.equal(isReportDateInRange('2026-12-14', '7', now), false);
  assert.equal(isReportDateInRange('invalid-date', '30', now), false);
});

test('year and all-time report filters follow the selected period', () => {
  assert.equal(isReportDateInRange('2026-01-01', 'year', now), true);
  assert.equal(isReportDateInRange('2025-12-31', 'year', now), false);
  assert.equal(isReportDateInRange('', 'all', now), true);
  assert.deepEqual(
    filterReportRows([{date:'2026-12-07'},{date:'2026-12-06'},{date:'invalid'}], '7', now),
    [{date:'2026-12-07'}]
  );
});

test('summary cards and exports use returns-adjusted totals and recorded costs', () => {
  const summary = calculateReportSummary({
    sales: [{total:110,tax:10,discount:5,cost:60}],
    returns: [{total:22,tax:2,discount:1,cost:12}],
    expenses: [{amount:8}],
    purchases: [{qty:2,unitCost:30},{total:40}],
    books: [{stock:5,cost:4},{stock:2,cost:10}]
  });

  assert.deepEqual(summary, {
    revenue:80,
    taxTotal:8,
    discountTotal:4,
    cogs:48,
    gross:32,
    expenseTotal:8,
    net:24,
    purchaseTotal:100,
    totalSales:110,
    totalReturns:22,
    stockValue:40
  });
});

test('summary calculations safely treat missing and invalid numeric fields as zero', () => {
  const summary = calculateReportSummary({
    sales: [{total:'not-a-number',tax:undefined,cost:null}],
    returns: [],
    expenses: [{amount:'bad'}],
    purchases: [{qty:'2',unitCost:'3'}],
    books: [{stock:4,cost:'bad'}]
  });
  assert.equal(summary.revenue, 0);
  assert.equal(summary.expenseTotal, 0);
  assert.equal(summary.purchaseTotal, 6);
  assert.equal(summary.stockValue, 0);
});

test('Reports page displays the complete top summary row and uses the shared calculations', () => {
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const reportStart = main.indexOf('function reportsPage(){');
  const reportEnd = main.indexOf('\nfunction settingsPage()', reportStart);
  const page = main.slice(reportStart, reportEnd);

  assert.ok(reportStart >= 0 && reportEnd > reportStart);
  assert.ok(page.indexOf("card('Net sales'") < page.indexOf("card('Gross profit'"));
  assert.ok(page.indexOf("card('Gross profit'") < page.indexOf("card('Operating expenses'"));
  assert.ok(page.indexOf("card('Operating expenses'") < page.indexOf("card('Net operating profit'"));
  assert.match(page, /calculateReportSummary\(\{sales,returns,expenses,purchases,books:state\.books\}\)/);
  assert.match(page, /filterReportRows\(state\.sales,range,now\)/);
});
