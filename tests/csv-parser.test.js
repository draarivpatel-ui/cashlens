import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseCSV,
  parseCSVLine,
  parseDate,
  parseAmount,
  formatDate,
  categorizeTransaction,
  generateCSVTemplate
} from '../js/engine/csv-parser.js';

describe('parseCSVLine', () => {
  test('parses simple comma-separated values', () => {
    assert.deepEqual(parseCSVLine('a,b,c'), ['a', 'b', 'c']);
  });

  test('handles quoted fields with commas', () => {
    assert.deepEqual(parseCSVLine('"hello, world",foo'), ['hello, world', 'foo']);
  });

  test('handles escaped double quotes', () => {
    assert.deepEqual(parseCSVLine('"say ""hi""",bar'), ['say "hi"', 'bar']);
  });

  test('handles empty fields', () => {
    assert.deepEqual(parseCSVLine('a,,c'), ['a', '', 'c']);
  });

  test('handles single field', () => {
    assert.deepEqual(parseCSVLine('only'), ['only']);
  });

  test('handles trailing comma', () => {
    assert.deepEqual(parseCSVLine('a,b,'), ['a', 'b', '']);
  });

  test('handles quoted field at start', () => {
    assert.deepEqual(parseCSVLine('"quoted",normal'), ['quoted', 'normal']);
  });

  test('handles quoted field at end', () => {
    assert.deepEqual(parseCSVLine('normal,"quoted"'), ['normal', 'quoted']);
  });

  test('handles all quoted fields', () => {
    assert.deepEqual(parseCSVLine('"a","b","c"'), ['a', 'b', 'c']);
  });
});

describe('parseDate', () => {
  test('parses YYYY-MM-DD format', () => {
    const d = parseDate('2025-01-15');
    assert.equal(d.getFullYear(), 2025);
    assert.equal(d.getMonth(), 0);
    assert.equal(d.getDate(), 15);
  });

  test('parses YYYY/MM/DD format', () => {
    const d = parseDate('2025/03/20');
    assert.equal(d.getFullYear(), 2025);
    assert.equal(d.getMonth(), 2);
    assert.equal(d.getDate(), 20);
  });

  test('parses MM/DD/YYYY format', () => {
    const d = parseDate('03/15/2025');
    assert.equal(d.getFullYear(), 2025);
    assert.equal(d.getMonth(), 2);
    assert.equal(d.getDate(), 15);
  });

  test('parses MM-DD-YYYY format', () => {
    const d = parseDate('12-25-2025');
    assert.equal(d.getFullYear(), 2025);
    assert.equal(d.getMonth(), 11);
    assert.equal(d.getDate(), 25);
  });

  test('parses DD/MM/YYYY when day > 12', () => {
    const d = parseDate('25/12/2025');
    assert.equal(d.getFullYear(), 2025);
    assert.equal(d.getMonth(), 11);
    assert.equal(d.getDate(), 25);
  });

  test('returns null for invalid string', () => {
    assert.equal(parseDate('not-a-date'), null);
  });

  test('returns null for empty string', () => {
    assert.equal(parseDate(''), null);
  });

  test('returns null for null input', () => {
    assert.equal(parseDate(null), null);
  });

  test('handles single digit month and day', () => {
    const d = parseDate('2025-1-5');
    assert.equal(d.getMonth(), 0);
    assert.equal(d.getDate(), 5);
  });
});

describe('parseAmount', () => {
  test('parses positive number', () => {
    assert.equal(parseAmount('100.50'), 100.50);
  });

  test('parses negative number', () => {
    assert.equal(parseAmount('-50.25'), -50.25);
  });

  test('parses currency with dollar sign', () => {
    assert.equal(parseAmount('$1,234.56'), 1234.56);
  });

  test('parses negative currency', () => {
    assert.equal(parseAmount('-$99.99'), -99.99);
  });

  test('parses parentheses as negative', () => {
    assert.equal(parseAmount('(50.00)'), -50.00);
  });

  test('parses DR suffix as negative', () => {
    assert.equal(parseAmount('100.00 DR'), -100.00);
  });

  test('parses CR suffix as positive', () => {
    assert.equal(parseAmount('100.00 CR'), 100.00);
  });

  test('handles commas in numbers', () => {
    assert.equal(parseAmount('1,000,000.00'), 1000000.00);
  });

  test('returns null for invalid amount', () => {
    assert.equal(parseAmount('abc'), null);
  });

  test('returns null for empty string', () => {
    assert.equal(parseAmount(''), null);
  });

  test('parses integer without decimals', () => {
    assert.equal(parseAmount('42'), 42);
  });

  test('parses with leading plus', () => {
    assert.equal(parseAmount('+15.00'), 15.00);
  });
});

describe('formatDate', () => {
  test('formats date as YYYY-MM-DD', () => {
    const d = new Date(2025, 0, 5);
    assert.equal(formatDate(d), '2025-01-05');
  });

  test('pads single digit month', () => {
    const d = new Date(2025, 2, 15);
    assert.equal(formatDate(d), '2025-03-15');
  });

  test('pads single digit day', () => {
    const d = new Date(2025, 11, 3);
    assert.equal(formatDate(d), '2025-12-03');
  });
});

describe('categorizeTransaction', () => {
  test('categorizes streaming as Subscription', () => {
    assert.equal(categorizeTransaction('Netflix Subscription'), 'Subscription');
    assert.equal(categorizeTransaction('SPOTIFY MONTHLY'), 'Subscription');
    assert.equal(categorizeTransaction('Disney Plus'), 'Subscription');
  });

  test('categorizes grocery stores', () => {
    assert.equal(categorizeTransaction('Whole Foods Market'), 'Groceries');
    assert.equal(categorizeTransaction('Trader Joes'), 'Groceries');
  });

  test('categorizes dining', () => {
    assert.equal(categorizeTransaction('Starbucks Coffee'), 'Dining');
    assert.equal(categorizeTransaction('McDonalds'), 'Dining');
    assert.equal(categorizeTransaction('DoorDash Delivery'), 'Dining');
  });

  test('categorizes transport', () => {
    assert.equal(categorizeTransaction('Uber Trip'), 'Transport');
    assert.equal(categorizeTransaction('Shell Gas Station'), 'Transport');
  });

  test('categorizes utilities', () => {
    assert.equal(categorizeTransaction('City Electric Bill'), 'Utilities');
    assert.equal(categorizeTransaction('Comcast Internet'), 'Utilities');
    assert.equal(categorizeTransaction('Verizon Wireless'), 'Utilities');
  });

  test('categorizes rent', () => {
    assert.equal(categorizeTransaction('Monthly Rent Payment'), 'Rent/Mortgage');
    assert.equal(categorizeTransaction('Mortgage Loan'), 'Rent/Mortgage');
  });

  test('categorizes health', () => {
    assert.equal(categorizeTransaction('CVS Pharmacy'), 'Health');
    assert.equal(categorizeTransaction('Gym Membership'), 'Health');
  });

  test('categorizes income', () => {
    assert.equal(categorizeTransaction('Payroll Deposit'), 'Income');
    assert.equal(categorizeTransaction('Salary Payment'), 'Income');
  });

  test('categorizes fees', () => {
    assert.equal(categorizeTransaction('ATM Fee'), 'Fees');
    assert.equal(categorizeTransaction('Overdraft Charge'), 'Fees');
    assert.equal(categorizeTransaction('Late Fee'), 'Fees');
  });

  test('categorizes entertainment', () => {
    assert.equal(categorizeTransaction('Movie Theater Tickets'), 'Entertainment');
    assert.equal(categorizeTransaction('Steam Game Purchase'), 'Entertainment');
  });

  test('returns Other for unknown', () => {
    assert.equal(categorizeTransaction('Random Unknown Merchant XYZ'), 'Other');
  });

  test('handles empty description', () => {
    assert.equal(categorizeTransaction(''), 'Other');
  });

  test('handles null description', () => {
    assert.equal(categorizeTransaction(null), 'Other');
  });
});

describe('parseCSV', () => {
  test('parses valid CSV with all columns', () => {
    const csv = 'date,description,amount,category,type\n2025-01-01,Payroll,3000,Income,credit\n2025-01-02,Groceries,-50,Groceries,debit';
    const { transactions, errors } = parseCSV(csv);
    assert.equal(errors.length, 0);
    assert.equal(transactions.length, 2);
    assert.equal(transactions[0].description, 'Payroll');
    assert.equal(transactions[0].amount, 3000);
    assert.equal(transactions[1].amount, -50);
  });

  test('parses CSV with minimal columns (date, amount)', () => {
    const csv = 'date,amount\n2025-01-01,100\n2025-01-02,-50';
    const { transactions, errors } = parseCSV(csv);
    assert.equal(errors.length, 0);
    assert.equal(transactions.length, 2);
  });

  test('sorts transactions by date ascending', () => {
    const csv = 'date,description,amount\n2025-03-01,C,-30\n2025-01-01,A,-10\n2025-02-01,B,-20';
    const { transactions } = parseCSV(csv);
    assert.equal(transactions[0].description, 'A');
    assert.equal(transactions[1].description, 'B');
    assert.equal(transactions[2].description, 'C');
  });

  test('returns error for empty input', () => {
    const { errors } = parseCSV('');
    assert.ok(errors.length > 0);
  });

  test('returns error for null input', () => {
    const { errors } = parseCSV(null);
    assert.ok(errors.length > 0);
  });

  test('returns error for header-only CSV', () => {
    const { errors } = parseCSV('date,description,amount');
    assert.ok(errors.length > 0);
  });

  test('returns error when date column missing', () => {
    const csv = 'description,amount\nTest,100';
    const { errors } = parseCSV(csv);
    assert.ok(errors.length > 0);
  });

  test('returns error when amount column missing', () => {
    const csv = 'date,description\n2025-01-01,Test';
    const { errors } = parseCSV(csv);
    assert.ok(errors.length > 0);
  });

  test('skips rows with invalid dates and records error', () => {
    const csv = 'date,description,amount\ninvalid-date,Test,100\n2025-01-01,Valid,50';
    const { transactions, errors } = parseCSV(csv);
    assert.equal(transactions.length, 1);
    assert.ok(errors.length > 0);
  });

  test('skips rows with invalid amounts and records error', () => {
    const csv = 'date,description,amount\n2025-01-01,Test,not-a-number\n2025-01-02,Valid,50';
    const { transactions, errors } = parseCSV(csv);
    assert.equal(transactions.length, 1);
    assert.ok(errors.length > 0);
  });

  test('handles quoted descriptions with commas', () => {
    const csv = 'date,description,amount\n2025-01-01,"Store, Inc. Purchase",-25.00';
    const { transactions, errors } = parseCSV(csv);
    assert.equal(errors.length, 0);
    assert.equal(transactions[0].description, 'Store, Inc. Purchase');
  });

  test('auto-categorizes when category column missing', () => {
    const csv = 'date,description,amount\n2025-01-01,Netflix Subscription,-15.99';
    const { transactions } = parseCSV(csv);
    assert.equal(transactions[0].category, 'Subscription');
  });

  test('auto-assigns type based on amount sign', () => {
    const csv = 'date,description,amount\n2025-01-01,Income,500\n2025-01-02,Expense,-30';
    const { transactions } = parseCSV(csv);
    assert.equal(transactions[0].type, 'credit');
    assert.equal(transactions[1].type, 'debit');
  });

  test('handles case-insensitive headers', () => {
    const csv = 'Date,DESCRIPTION,Amount\n2025-01-01,Test,100';
    const { transactions, errors } = parseCSV(csv);
    assert.equal(errors.length, 0);
    assert.equal(transactions.length, 1);
  });

  test('handles various date column names', () => {
    const csv = 'Transaction Date,Description,Amount\n2025-01-01,Test,100';
    const { transactions, errors } = parseCSV(csv);
    assert.equal(errors.length, 0);
    assert.equal(transactions.length, 1);
  });

  test('handles empty lines gracefully', () => {
    const csv = 'date,description,amount\n2025-01-01,Test,100\n\n2025-01-02,Test2,200\n';
    const { transactions, errors } = parseCSV(csv);
    assert.equal(errors.length, 0);
    assert.equal(transactions.length, 2);
  });
});

describe('generateCSVTemplate', () => {
  test('returns a string', () => {
    assert.equal(typeof generateCSVTemplate(), 'string');
  });

  test('includes header row', () => {
    const template = generateCSVTemplate();
    assert.ok(template.includes('date,description,amount,category,type'));
  });

  test('includes example rows', () => {
    const template = generateCSVTemplate();
    const lines = template.split('\n');
    assert.ok(lines.length > 2);
  });

  test('template is parseable by parseCSV', () => {
    const template = generateCSVTemplate();
    const { transactions, errors } = parseCSV(template);
    assert.equal(errors.length, 0);
    assert.ok(transactions.length > 0);
  });
});

// ---------- Regression tests for audit fixes ----------

describe('CSV column mapping: Transaction Date collision (audit fix)', () => {
  test('"Transaction Date,Description,Amount" parses date AND description cleanly', () => {
    const csv = 'Transaction Date,Description,Amount\n2025-01-15,Whole Foods Market,-85.32\n2025-01-20,Shell Gas,-42.00';
    const { transactions, errors } = parseCSV(csv);
    assert.equal(errors.length, 0);
    assert.equal(transactions.length, 2);
    // Date should be parsed from column 0
    assert.equal(transactions[0].dateStr, '2025-01-15');
    // Description should be parsed from column 1, NOT column 0
    assert.equal(transactions[0].description, 'Whole Foods Market');
    assert.equal(transactions[1].description, 'Shell Gas');
    // Amount should be parsed from column 2
    assert.equal(transactions[0].amount, -85.32);
    assert.equal(transactions[1].amount, -42.00);
  });

  test('"Transaction Date" column is NOT also used as description', () => {
    const csv = 'Transaction Date,Description,Amount\n2025-03-01,Netflix Subscription,-15.99';
    const { transactions, errors } = parseCSV(csv);
    assert.equal(errors.length, 0);
    assert.equal(transactions.length, 1);
    // The description should be "Netflix Subscription", not the date string
    assert.notEqual(transactions[0].description, '2025-03-01');
    assert.equal(transactions[0].description, 'Netflix Subscription');
  });

  test('"Trans Date,Memo,Amount" parses correctly', () => {
    const csv = 'Trans Date,Memo,Amount\n2025-01-15,Coffee Shop,-5.50';
    const { transactions, errors } = parseCSV(csv);
    assert.equal(errors.length, 0);
    assert.equal(transactions[0].dateStr, '2025-01-15');
    assert.equal(transactions[0].description, 'Coffee Shop');
    assert.equal(transactions[0].amount, -5.50);
  });

  test('"Posting Date,Name,Value" parses correctly', () => {
    const csv = 'Posting Date,Name,Value\n2025-01-15,Payroll Deposit,3000.00';
    const { transactions, errors } = parseCSV(csv);
    assert.equal(errors.length, 0);
    assert.equal(transactions[0].dateStr, '2025-01-15');
    assert.equal(transactions[0].description, 'Payroll Deposit');
    assert.equal(transactions[0].amount, 3000.00);
  });

  test('lowercase "transaction date,description,amount" also works', () => {
    const csv = 'transaction date,description,amount\n2025-01-15,Test Merchant,-25.00';
    const { transactions, errors } = parseCSV(csv);
    assert.equal(errors.length, 0);
    assert.equal(transactions[0].dateStr, '2025-01-15');
    assert.equal(transactions[0].description, 'Test Merchant');
    assert.equal(transactions[0].amount, -25.00);
  });
});

// ---------- Regression tests for Tough Judge P1 CSV hardening ----------

describe('CSV parser hardening: sign negation, split columns, currencies, strict validation', () => {
  test('negates positive amounts when type is debit, dr, or withdrawal', () => {
    const csv = [
      'date,description,amount,type',
      '2025-01-01,Coffee,5.50,debit',
      '2025-01-02,Gym,40.00,DR',
      '2025-01-03,ATM Cash,100.00,Withdrawal',
      '2025-01-04,Payroll,2000.00,credit'
    ].join('\n');
    const { transactions, errors } = parseCSV(csv);
    assert.equal(errors.length, 0);
    assert.equal(transactions.length, 4);
    assert.equal(transactions[0].amount, -5.50);
    assert.equal(transactions[1].amount, -40.00);
    assert.equal(transactions[2].amount, -100.00);
    assert.equal(transactions[3].amount, 2000.00);
  });

  test('supports split Debit and Credit columns without an Amount column', () => {
    const csv = [
      'Date,Description,Debit,Credit',
      '2025-01-01,Payroll,,3200.00',
      '2025-01-02,Whole Foods,85.40,',
      '2025-01-03,Refund,,15.00'
    ].join('\n');
    const { transactions, errors } = parseCSV(csv);
    assert.equal(errors.length, 0);
    assert.equal(transactions.length, 3);
    assert.equal(transactions[0].amount, 3200.00);
    assert.equal(transactions[1].amount, -85.40);
    assert.equal(transactions[2].amount, 15.00);
  });

  test('parses EUR, GBP, JPY, INR currency symbols and trailing minus', () => {
    assert.equal(parseAmount('€42.50'), 42.50);
    assert.equal(parseAmount('-£120.00'), -120.00);
    assert.equal(parseAmount('¥5,000'), 5000);
    assert.equal(parseAmount('₹1,250.75'), 1250.75);
    assert.equal(parseAmount('50.00-'), -50.00);
    assert.equal(parseAmount('$125.50-'), -125.50);
  });

  test('strict amount regex rejects trailing garbage like 12.34abc', () => {
    assert.equal(parseAmount('12.34abc'), null);
    assert.equal(parseAmount('12.34.56'), null);
    assert.equal(parseAmount('$'), null);
  });

  test('calendar round-trip rejects invalid dates like 2025-02-31', () => {
    assert.equal(parseDate('2025-02-31'), null);
    assert.equal(parseDate('2025-02-29'), null);
    assert.equal(parseDate('2025-04-31'), null);
    assert.equal(parseDate('02/31/2025'), null);
    // Valid leap day passes
    const leap = parseDate('2024-02-29');
    assert.ok(leap instanceof Date);
    assert.equal(leap.getMonth(), 1);
    assert.equal(leap.getDate(), 29);
  });

  test('word-boundary category regexes avoid false substring matches', () => {
    assert.notEqual(categorizeTransaction('Different Vendor'), 'Rent/Mortgage');
    assert.notEqual(categorizeTransaction('Las Vegas Hotel'), 'Transport');
    assert.notEqual(categorizeTransaction('Restore Backup Service'), 'Shopping');
    assert.notEqual(categorizeTransaction('Online Training Course'), 'Transport');
    assert.notEqual(categorizeTransaction('Current Account Misc'), 'Rent/Mortgage');
  });
});
