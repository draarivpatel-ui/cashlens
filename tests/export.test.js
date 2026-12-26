import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  csvEscape,
  toCSV,
  exportTransactionsCSV,
  exportRecurringCSV,
  exportForecastCSV,
  exportCategoryCSV,
  exportJSONSummary,
  generateFilename
} from '../js/engine/export.js';
import { generateYoungProfessional } from '../js/engine/presets.js';
import { runFullDetection } from '../js/engine/recurring-detector.js';
import { forecastCashFlow, calculateCategoryBreakdown } from '../js/engine/forecaster.js';

describe('csvEscape', () => {
  test('returns plain string unchanged', () => {
    assert.equal(csvEscape('hello'), 'hello');
  });

  test('returns number as string', () => {
    assert.equal(csvEscape(42), '42');
    assert.equal(csvEscape(3.14), '3.14');
  });

  test('wraps strings with commas in quotes', () => {
    assert.equal(csvEscape('hello, world'), '"hello, world"');
  });

  test('wraps strings with quotes and escapes them', () => {
    assert.equal(csvEscape('say "hi"'), '"say ""hi"""');
  });

  test('handles null', () => {
    assert.equal(csvEscape(null), '');
  });

  test('handles undefined', () => {
    assert.equal(csvEscape(undefined), '');
  });

  test('handles empty string', () => {
    assert.equal(csvEscape(''), '');
  });

  test('handles newline', () => {
    assert.equal(csvEscape('line1\nline2'), '"line1\nline2"');
  });
});

describe('csvEscape formula injection neutralization', () => {
  test('neutralizes leading equals sign', () => {
    assert.equal(csvEscape('=cmd|/c calc!A1'), "'=cmd|/c calc!A1");
    assert.equal(csvEscape('=1+1'), "'=1+1");
    assert.equal(csvEscape('=HYPERLINK("http://evil.example","click")'), "\"'=HYPERLINK(\"\"http://evil.example\"\",\"\"click\"\")\"");
  });

  test('neutralizes leading plus sign', () => {
    assert.equal(csvEscape('+SUM(A1:A2)'), "'+SUM(A1:A2)");
    assert.equal(csvEscape('+cmd'), "'+cmd");
  });

  test('neutralizes leading minus sign in strings', () => {
    assert.equal(csvEscape('-1+2'), "'-1+2");
    assert.equal(csvEscape('-cmd'), "'-cmd");
  });

  test('neutralizes leading at sign', () => {
    assert.equal(csvEscape('@eval(x)'), "'@eval(x)");
    assert.equal(csvEscape('@SUM(A1)'), "'@SUM(A1)");
  });

  test('neutralizes formula triggers after leading spaces', () => {
    assert.equal(csvEscape('  =1+1'), "'  =1+1");
    assert.equal(csvEscape('   +SUM(A1)'), "'   +SUM(A1)");
  });

  test('neutralizes formula triggers after leading tabs', () => {
    assert.equal(csvEscape('\t=1+1'), "'\t=1+1");
    assert.equal(csvEscape('\t-1+2'), "'\t-1+2");
  });

  test('neutralizes strings starting with tab or CR', () => {
    assert.equal(csvEscape('\thello'), "'\thello");
    assert.equal(csvEscape('\rhello'), "'\rhello");
  });

  test('does not neutralize JS numbers (real numeric amounts)', () => {
    assert.equal(csvEscape(-50), '-50');
    assert.equal(csvEscape(-1.5), '-1.5');
    assert.equal(csvEscape(0), '0');
    assert.equal(csvEscape(42), '42');
    assert.equal(csvEscape(3.14), '3.14');
  });

  test('does not neutralize normal text', () => {
    assert.equal(csvEscape('hello'), 'hello');
    assert.equal(csvEscape('Coffee Shop'), 'Coffee Shop');
    assert.equal(csvEscape('a-b'), 'a-b');
    assert.equal(csvEscape('a=b'), 'a=b');
    assert.equal(csvEscape('price is $5'), 'price is $5');
  });

  test('does not neutralize empty or whitespace-only strings', () => {
    assert.equal(csvEscape(''), '');
    assert.equal(csvEscape('   '), '   ');
  });

  test('RFC 4180 quoting still works after neutralization', () => {
    assert.equal(csvEscape('=foo,bar'), "\"'=foo,bar\"");
    assert.equal(csvEscape('normal, text'), '"normal, text"');
    assert.equal(csvEscape('say "hi"'), '"say ""hi"""');
  });

  test('round-trips through parseCSV without errors', async () => {
    const { parseCSV } = await import('../js/engine/csv-parser.js');
    const hostile = [
      { dateStr: '2025-01-01', description: '=cmd|/c calc!A1', amount: -50, category: 'Other', type: 'debit' },
      { dateStr: '2025-01-02', description: '+SUM(A1:A2)', amount: -10, category: 'Other', type: 'debit' },
      { dateStr: '2025-01-03', description: 'Normal Coffee', amount: -5, category: 'Dining', type: 'debit' }
    ];
    const csv = exportTransactionsCSV(hostile);
    const { transactions, errors } = parseCSV(csv);
    assert.equal(errors.length, 0);
    assert.equal(transactions.length, 3);
  });

  test('exportTransactionsCSV neutralizes hostile descriptions', () => {
    const hostile = [
      { dateStr: '2025-01-01', description: '=HYPERLINK("http://evil.example","click")', amount: -50, category: 'Other', type: 'debit' },
      { dateStr: '2025-01-02', description: '@eval(x)', amount: -10, category: 'Other', type: 'debit' },
      { dateStr: '2025-01-03', description: '  -1+2', amount: -5, category: 'Other', type: 'debit' }
    ];
    const csv = exportTransactionsCSV(hostile);
    assert.ok(csv.includes("'=HYPERLINK"));
    assert.ok(csv.includes("'@eval(x)"));
    assert.ok(csv.includes("'  -1+2"));
    // Numeric amount column must NOT be prefixed
    const lines = csv.split('\n');
    assert.ok(lines[1].includes(',-50,'), 'amount -50 should stay numeric');
  });
});

describe('toCSV', () => {
  test('converts array of objects to CSV', () => {
    const rows = [
      { a: 1, b: 2 },
      { a: 3, b: 4 }
    ];
    const csv = toCSV(rows, ['a', 'b']);
    const lines = csv.split('\n');
    assert.equal(lines[0], 'a,b');
    assert.equal(lines[1], '1,2');
    assert.equal(lines[2], '3,4');
  });

  test('handles empty array', () => {
    assert.equal(toCSV([], ['a']), '');
  });

  test('handles null input', () => {
    assert.equal(toCSV(null, ['a']), '');
  });

  test('escapes special characters', () => {
    const rows = [{ a: 'hello, world', b: 'normal' }];
    const csv = toCSV(rows, ['a', 'b']);
    assert.ok(csv.includes('"hello, world"'));
  });
});

describe('exportTransactionsCSV', () => {
  const txns = generateYoungProfessional();

  test('produces valid CSV with header', () => {
    const csv = exportTransactionsCSV(txns);
    const lines = csv.split('\n');
    assert.equal(lines[0], 'date,description,amount,category,type');
  });

  test('includes all transactions', () => {
    const csv = exportTransactionsCSV(txns);
    const lines = csv.split('\n');
    assert.equal(lines.length, txns.length + 1); // +1 for header
  });

  test('is deterministic', () => {
    const csv1 = exportTransactionsCSV(txns);
    const csv2 = exportTransactionsCSV(txns);
    assert.equal(csv1, csv2);
  });

  test('handles empty array', () => {
    const csv = exportTransactionsCSV([]);
    assert.equal(csv, 'date,description,amount,category,type');
  });

  test('round-trips through parseCSV', async () => {
    const { parseCSV } = await import('../js/engine/csv-parser.js');
    const csv = exportTransactionsCSV(txns);
    const { transactions, errors } = parseCSV(csv);
    assert.equal(errors.length, 0);
    assert.equal(transactions.length, txns.length);
  });
});

describe('exportRecurringCSV', () => {
  const txns = generateYoungProfessional();
  const { recurring } = runFullDetection(txns);

  test('produces valid CSV with header', () => {
    const csv = exportRecurringCSV(recurring);
    const lines = csv.split('\n');
    assert.ok(lines[0].startsWith('merchant,'));
  });

  test('includes all recurring charges', () => {
    const csv = exportRecurringCSV(recurring);
    const lines = csv.split('\n');
    assert.equal(lines.length, recurring.length + 1);
  });

  test('handles empty array', () => {
    const csv = exportRecurringCSV([]);
    assert.ok(csv.includes('merchant'));
  });

  test('is deterministic', () => {
    const csv1 = exportRecurringCSV(recurring);
    const csv2 = exportRecurringCSV(recurring);
    assert.equal(csv1, csv2);
  });
});

describe('exportForecastCSV', () => {
  const txns = generateYoungProfessional();
  const forecast = forecastCashFlow(txns, { startingBalance: 1000 });

  test('produces valid CSV with header', () => {
    const csv = exportForecastCSV(forecast.projections);
    const lines = csv.split('\n');
    assert.equal(lines[0], 'month,income,expenses,net,balance');
  });

  test('includes 12 rows', () => {
    const csv = exportForecastCSV(forecast.projections);
    const lines = csv.split('\n');
    assert.equal(lines.length, 13); // header + 12 months
  });

  test('is deterministic', () => {
    const csv1 = exportForecastCSV(forecast.projections);
    const csv2 = exportForecastCSV(forecast.projections);
    assert.equal(csv1, csv2);
  });
});

describe('exportCategoryCSV', () => {
  const txns = generateYoungProfessional();
  const breakdown = calculateCategoryBreakdown(txns);

  test('produces valid CSV with header', () => {
    const csv = exportCategoryCSV(breakdown);
    const lines = csv.split('\n');
    assert.equal(lines[0], 'category,amount,percentage');
  });

  test('includes all categories', () => {
    const csv = exportCategoryCSV(breakdown);
    const lines = csv.split('\n');
    assert.equal(lines.length, breakdown.length + 1);
  });

  test('handles empty array', () => {
    const csv = exportCategoryCSV([]);
    assert.equal(csv, 'category,amount,percentage');
  });
});

describe('exportJSONSummary', () => {
  const txns = generateYoungProfessional();
  const detection = runFullDetection(txns);
  const forecast = forecastCashFlow(txns, { startingBalance: 1000 });
  const breakdown = calculateCategoryBreakdown(txns);

  const data = {
    generatedAt: '2025-06-01T00:00:00.000Z',
    presetName: 'Young Professional',
    transactionCount: txns.length,
    dateRange: '2025-01-01 to 2025-06-30',
    totalIncome: 29400,
    totalExpenses: 18000,
    netCashFlow: 11400,
    avgMonthlyIncome: 4900,
    avgMonthlyExpenses: 3000,
    recurring: detection.recurring,
    duplicates: detection.duplicates,
    feeLeaks: detection.feeLeaks,
    savingsSummary: detection.summary,
    forecast,
    debtComparison: null,
    compoundProjection: null,
    categoryBreakdown: breakdown
  };

  test('produces valid JSON', () => {
    const json = exportJSONSummary(data);
    const parsed = JSON.parse(json);
    assert.ok(parsed);
  });

  test('includes app metadata', () => {
    const parsed = JSON.parse(exportJSONSummary(data));
    assert.equal(parsed.app, 'CashLens');
    assert.equal(parsed.version, '1.0.0');
  });

  test('includes summary section', () => {
    const parsed = JSON.parse(exportJSONSummary(data));
    assert.ok(parsed.summary);
    assert.equal(parsed.summary.totalTransactions, txns.length);
  });

  test('includes recurring charges', () => {
    const parsed = JSON.parse(exportJSONSummary(data));
    assert.ok(Array.isArray(parsed.recurringCharges));
  });

  test('includes forecast when provided', () => {
    const parsed = JSON.parse(exportJSONSummary(data));
    assert.ok(parsed.cashFlowForecast);
    assert.equal(parsed.cashFlowForecast.projections.length, 12);
  });

  test('handles null forecast', () => {
    const parsed = JSON.parse(exportJSONSummary({ ...data, forecast: null }));
    assert.equal(parsed.cashFlowForecast, null);
  });

  test('handles null debt comparison', () => {
    const parsed = JSON.parse(exportJSONSummary({ ...data, debtComparison: null }));
    assert.equal(parsed.debtPayoff, null);
  });

  test('is deterministic for same input', () => {
    const json1 = exportJSONSummary(data);
    const json2 = exportJSONSummary(data);
    assert.equal(json1, json2);
  });

  test('includes category breakdown', () => {
    const parsed = JSON.parse(exportJSONSummary(data));
    assert.ok(Array.isArray(parsed.categoryBreakdown));
    assert.ok(parsed.categoryBreakdown.length > 0);
  });
});

describe('generateFilename', () => {
  test('includes prefix', () => {
    const name = generateFilename('cashlens', 'csv');
    assert.ok(name.startsWith('cashlens-'));
  });

  test('includes extension', () => {
    const name = generateFilename('cashlens', 'json');
    assert.ok(name.endsWith('.json'));
  });

  test('includes timestamp', () => {
    const name = generateFilename('test', 'csv');
    // Format: prefix-YYYYMMDD-HHMM.ext
    assert.ok(/^test-\d{8}-\d{4}\.csv$/.test(name), `Filename ${name} does not match expected format`);
  });

  test('different extensions work', () => {
    assert.ok(generateFilename('a', 'csv').endsWith('.csv'));
    assert.ok(generateFilename('a', 'json').endsWith('.json'));
    assert.ok(generateFilename('a', 'txt').endsWith('.txt'));
  });
});
