/**
 * CashLens Export Module
 * Generates CSV and JSON financial summary exports.
 * Fully deterministic. Zero external dependencies.
 */

/**
 * Escape a value for CSV output.
 * Neutralizes CSV formula injection for string values by prefixing a single
 * quote when the value leads with =, +, -, @, tab, or CR (after any leading
 * spaces). JS numbers are real numeric amounts, not formulas, so they are
 * never prefixed.
 * @param {*} value
 * @returns {string}
 */
export function csvEscape(value) {
  if (value === null || value === undefined) return '';
  let str = String(value);
  if (typeof value === 'string' && (/^[ \t\r\n]*[=+\-@]/.test(str) || /^[\t\r]/.test(str))) {
    str = "'" + str;
  }
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Convert an array of objects to CSV string.
 * @param {Array} rows - Array of objects
 * @param {string[]} columns - Column keys to include
 * @returns {string}
 */
export function toCSV(rows, columns) {
  if (!rows || rows.length === 0) return '';

  const header = columns.map(csvEscape).join(',');
  const dataRows = rows.map(row =>
    columns.map(col => csvEscape(row[col])).join(',')
  );

  return [header, ...dataRows].join('\n');
}

/**
 * Export transactions to CSV.
 * @param {Array} transactions
 * @returns {string}
 */
export function exportTransactionsCSV(transactions) {
  const columns = ['dateStr', 'description', 'amount', 'category', 'type'];
  const rows = transactions.map(t => ({
    dateStr: t.dateStr,
    description: t.description,
    amount: t.amount,
    category: t.category,
    type: t.type
  }));
  // Rename dateStr to date for cleaner output
  const header = 'date,description,amount,category,type';
  const dataRows = rows.map(r =>
    [r.dateStr, csvEscape(r.description), r.amount, csvEscape(r.category), r.type].join(',')
  );
  return [header, ...dataRows].join('\n');
}

/**
 * Export recurring charges detection results to CSV.
 * @param {Array} recurring
 * @returns {string}
 */
export function exportRecurringCSV(recurring) {
  const header = 'merchant,occurrences,first_date,last_date,avg_amount,current_monthly,annualized,price_hikes,total_increase,category';
  const rows = recurring.map(r => [
    csvEscape(r.displayName),
    r.occurrenceCount,
    r.firstDate,
    r.lastDate,
    r.avgAmount,
    r.currentMonthlyCost,
    r.annualizedCost,
    r.priceHikes.length,
    r.totalPriceIncrease,
    csvEscape(r.category)
  ].join(','));
  return [header, ...rows].join('\n');
}

/**
 * Export cash-flow forecast to CSV.
 * @param {Array} projections
 * @returns {string}
 */
export function exportForecastCSV(projections) {
  const header = 'month,income,expenses,net,balance';
  const rows = projections.map(p =>
    [p.month, p.income, p.expenses, p.net, p.balance].join(',')
  );
  return [header, ...rows].join('\n');
}

/**
 * Export category breakdown to CSV.
 * @param {Array} breakdown
 * @returns {string}
 */
export function exportCategoryCSV(breakdown) {
  const header = 'category,amount,percentage';
  const rows = breakdown.map(c =>
    [csvEscape(c.category), c.amount, c.percentage].join(',')
  );
  return [header, ...rows].join('\n');
}

/**
 * Generate a complete JSON financial summary.
 * @param {object} data - All analysis results
 * @returns {string} JSON string
 */
export function exportJSONSummary(data) {
  const summary = {
    app: 'CashLens',
    version: '1.0.0',
    generatedAt: data.generatedAt || new Date().toISOString(),
    preset: data.presetName || 'Custom CSV',
    summary: {
      totalTransactions: data.transactionCount,
      dateRange: data.dateRange,
      totalIncome: data.totalIncome,
      totalExpenses: data.totalExpenses,
      netCashFlow: data.netCashFlow,
      avgMonthlyIncome: data.avgMonthlyIncome,
      avgMonthlyExpenses: data.avgMonthlyExpenses
    },
    recurringCharges: data.recurring?.map(r => ({
      merchant: r.displayName,
      occurrences: r.occurrenceCount,
      currentMonthlyCost: r.currentMonthlyCost,
      annualizedCost: r.annualizedCost,
      priceHikes: r.priceHikes,
      totalPriceIncrease: r.totalPriceIncrease,
      category: r.category
    })) || [],
    duplicateCharges: data.duplicates || [],
    feeLeaks: data.feeLeaks || [],
    savingsPotential: data.savingsSummary || {},
    cashFlowForecast: data.forecast ? {
      startingBalance: data.forecast.startingBalance,
      endingBalance: data.forecast.endingBalance,
      minBalance: data.forecast.minBalance,
      minBalanceMonth: data.forecast.minBalanceMonthName,
      emergencyRunwayMonths: data.forecast.emergencyRunwayMonths,
      projections: data.forecast.projections
    } : null,
    debtPayoff: data.debtComparison ? {
      snowball: {
        monthsToPayoff: data.debtComparison.snowball.monthsToPayoff,
        totalInterestPaid: data.debtComparison.snowball.totalInterestPaid
      },
      avalanche: {
        monthsToPayoff: data.debtComparison.avalanche.monthsToPayoff,
        totalInterestPaid: data.debtComparison.avalanche.totalInterestPaid
      },
      recommendation: data.debtComparison.comparison
    } : null,
    compoundProjection: data.compoundProjection || null,
    categoryBreakdown: data.categoryBreakdown || []
  };

  return JSON.stringify(summary, null, 2);
}

/**
 * Trigger a file download in the browser.
 * @param {string} content - File content
 * @param {string} filename - Name of the file
 * @param {string} mimeType - MIME type
 */
export function downloadFile(content, filename, mimeType = 'text/plain') {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Generate a filename with timestamp.
 * @param {string} prefix
 * @param {string} extension
 * @returns {string}
 */
export function generateFilename(prefix, extension) {
  const now = new Date();
  const ts = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}-${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`;
  return `${prefix}-${ts}.${extension}`;
}
