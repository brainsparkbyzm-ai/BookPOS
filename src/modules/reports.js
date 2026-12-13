const amount = value => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const sum = (rows, select) => rows.reduce((total, row) => total + amount(select(row)), 0);

/**
 * Checks a YYYY-MM-DD transaction date against a calendar-based report range.
 * Dates are compared at local noon to avoid midnight/DST boundary shifts.
 */
export function isReportDateInRange(date, range = '30', now = new Date()) {
  if (range === 'all') return true;

  const dateText = String(date ?? '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateText)) return false;

  const [year, month, day] = dateText.split('-').map(Number);
  const transactionDate = new Date(year, month - 1, day, 12, 0, 0, 0);
  const end = new Date(now);
  if (
    Number.isNaN(transactionDate.getTime()) || Number.isNaN(end.getTime()) ||
    transactionDate.getFullYear() !== year ||
    transactionDate.getMonth() !== month - 1 ||
    transactionDate.getDate() !== day
  ) return false;
  end.setHours(12, 0, 0, 0);

  const start = new Date(end);
  if (range === '7') start.setDate(start.getDate() - 6);
  else if (range === '30') start.setDate(start.getDate() - 29);
  else if (range === '90') start.setDate(start.getDate() - 89);
  else if (range === 'year') start.setMonth(0, 1);
  else return false;

  return transactionDate >= start && transactionDate <= end;
}

export function filterReportRows(rows, range = '30', now = new Date()) {
  return (Array.isArray(rows) ? rows : [])
    .filter(row => isReportDateInRange(row?.date, range, now));
}

/**
 * Shared calculation source for the Reports summary cards and CSV export.
 * Returns are deducted from sales, tax, discounts and COGS so the displayed
 * values reflect net activity for the selected reporting period.
 */
export function calculateReportSummary({
  sales = [],
  returns = [],
  expenses = [],
  purchases = [],
  books = []
} = {}) {
  const revenue = sum(sales, row => amount(row.total) - amount(row.tax))
    - sum(returns, row => amount(row.total) - amount(row.tax));
  const taxTotal = sum(sales, row => row.tax) - sum(returns, row => row.tax);
  const discountTotal = sum(sales, row => row.discount) - sum(returns, row => row.discount);
  const cogs = sum(sales, row => row.cost) - sum(returns, row => row.cost);
  const gross = revenue - cogs;
  const expenseTotal = sum(expenses, row => row.amount);
  const net = gross - expenseTotal;
  const purchaseTotal = sum(purchases, row =>
    row.total ?? amount(row.qty) * amount(row.unitCost)
  );
  const totalSales = sum(sales, row => row.total);
  const totalReturns = sum(returns, row => row.total);
  const stockValue = sum(books, row => amount(row.stock) * amount(row.cost));

  return {
    revenue, taxTotal, discountTotal, cogs, gross, expenseTotal, net,
    purchaseTotal, totalSales, totalReturns, stockValue
  };
}
