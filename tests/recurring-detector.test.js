import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeDescription,
  extractMerchantKey,
  daysBetween,
  detectRecurringCharges,
  detectPriceHikes,
  detectDuplicateCharges,
  detectFeeLeaks,
  runFullDetection
} from '../js/engine/recurring-detector.js';
import { generateYoungProfessional, generateFamilyHousehold, generateHighSchoolSaver } from '../js/engine/presets.js';

// Helper to create a transaction
function txn(dateStr, description, amount, category = 'Subscription') {
  const [y, m, d] = dateStr.split('-').map(Number);
  return {
    date: new Date(y, m - 1, d),
    dateStr,
    description,
    amount,
    category,
    type: amount < 0 ? 'debit' : 'credit'
  };
}

describe('normalizeDescription', () => {
  test('lowercases the input', () => {
    assert.equal(normalizeDescription('NETFLIX'), 'netflix');
  });

  test('strips punctuation', () => {
    assert.equal(normalizeDescription('Store, Inc.'), 'store inc');
  });

  test('collapses multiple spaces', () => {
    assert.equal(normalizeDescription('a  b   c'), 'a b c');
  });

  test('handles empty string', () => {
    assert.equal(normalizeDescription(''), '');
  });

  test('handles null', () => {
    assert.equal(normalizeDescription(null), '');
  });
});

describe('extractMerchantKey', () => {
  test('extracts key from simple description', () => {
    const key = extractMerchantKey('Netflix Subscription');
    assert.ok(key.includes('netflix'));
  });

  test('removes pure numbers', () => {
    const key = extractMerchantKey('Store Purchase 12345');
    assert.ok(!key.includes('12345'));
  });

  test('removes noise words', () => {
    const key = extractMerchantKey('The Coffee Shop Inc');
    assert.ok(!key.includes('inc'));
    assert.ok(!key.includes('the'));
  });

  test('handles empty input', () => {
    assert.equal(extractMerchantKey(''), '');
  });

  test('limits to 4 tokens', () => {
    const key = extractMerchantKey('one two three four five six seven');
    assert.ok(key.split(' ').length <= 4);
  });
});

describe('daysBetween', () => {
  test('calculates correct days between dates', () => {
    const a = new Date(2025, 0, 1);
    const b = new Date(2025, 0, 31);
    assert.equal(daysBetween(a, b), 30);
  });

  test('returns 0 for same date', () => {
    const a = new Date(2025, 5, 15);
    assert.equal(daysBetween(a, a), 0);
  });

  test('handles month boundaries', () => {
    const a = new Date(2025, 0, 31);
    const b = new Date(2025, 1, 1);
    assert.equal(daysBetween(a, b), 1);
  });

  test('handles year boundaries', () => {
    const a = new Date(2024, 11, 31);
    const b = new Date(2025, 0, 1);
    assert.equal(daysBetween(a, b), 1);
  });
});

describe('detectRecurringCharges', () => {
  test('detects monthly subscription', () => {
    const txns = [
      txn('2025-01-05', 'Netflix', -15.99),
      txn('2025-02-05', 'Netflix', -15.99),
      txn('2025-03-05', 'Netflix', -15.99),
    ];
    const result = detectRecurringCharges(txns);
    assert.equal(result.length, 1);
    assert.equal(result[0].occurrenceCount, 3);
  });

  test('does not detect one-time charges', () => {
    const txns = [
      txn('2025-01-05', 'Amazon Purchase', -50.00),
      txn('2025-03-15', 'Target Run', -75.00),
    ];
    const result = detectRecurringCharges(txns);
    assert.equal(result.length, 0);
  });

  test('calculates annualized cost correctly', () => {
    const txns = [
      txn('2025-01-05', 'Gym Membership', -30.00),
      txn('2025-02-05', 'Gym Membership', -30.00),
      txn('2025-03-05', 'Gym Membership', -30.00),
    ];
    const result = detectRecurringCharges(txns);
    assert.equal(result[0].annualizedCost, 360.00);
  });

  test('detects price hike in recurring charge', () => {
    const txns = [
      txn('2025-01-05', 'Streaming Service', -10.00),
      txn('2025-02-05', 'Streaming Service', -10.00),
      txn('2025-03-05', 'Streaming Service', -13.00),
      txn('2025-04-05', 'Streaming Service', -13.00),
    ];
    const result = detectRecurringCharges(txns);
    assert.equal(result.length, 1);
    assert.ok(result[0].hasPriceHike);
    assert.equal(result[0].totalPriceIncrease, 3.00);
  });

  test('ignores credits (positive amounts)', () => {
    const txns = [
      txn('2025-01-05', 'Refund', 15.99, 'Income'),
      txn('2025-02-05', 'Refund', 15.99, 'Income'),
    ];
    const result = detectRecurringCharges(txns);
    assert.equal(result.length, 0);
  });

  test('requires minimum occurrences', () => {
    const txns = [txn('2025-01-05', 'Spotify', -9.99)];
    const result = detectRecurringCharges(txns, { minOccurrences: 2 });
    assert.equal(result.length, 0);
  });

  test('respects custom min/max days', () => {
    // Weekly charges (7 days apart) should not qualify as monthly
    const txns = [
      txn('2025-01-01', 'Weekly Service', -5.00),
      txn('2025-01-08', 'Weekly Service', -5.00),
      txn('2025-01-15', 'Weekly Service', -5.00),
      txn('2025-01-22', 'Weekly Service', -5.00),
    ];
    const result = detectRecurringCharges(txns, { minDays: 20, maxDays: 45 });
    assert.equal(result.length, 0);
  });

  test('results sorted by annualized cost descending', () => {
    const txns = [
      txn('2025-01-01', 'Cheap Sub', -5.00),
      txn('2025-02-01', 'Cheap Sub', -5.00),
      txn('2025-01-01', 'Expensive Sub', -50.00),
      txn('2025-02-01', 'Expensive Sub', -50.00),
    ];
    const result = detectRecurringCharges(txns);
    assert.ok(result[0].annualizedCost >= result[1].annualizedCost);
  });

  test('works with young professional preset', () => {
    const txns = generateYoungProfessional();
    const result = detectRecurringCharges(txns);
    assert.ok(result.length >= 5, 'Should detect multiple subscriptions');
  });

  test('detects StreamFlix price hikes in young professional preset', () => {
    const txns = generateYoungProfessional();
    const result = detectRecurringCharges(txns);
    const streamflix = result.find(r => r.displayName.includes('StreamFlix'));
    assert.ok(streamflix, 'Should find StreamFlix');
    assert.ok(streamflix.hasPriceHike, 'StreamFlix should have price hikes');
    assert.ok(streamflix.priceHikes.length >= 2, 'Should have at least 2 hikes');
  });
});

describe('detectPriceHikes', () => {
  test('detects a simple price increase', () => {
    const txns = [
      txn('2025-01-01', 'Service', -10.00),
      txn('2025-02-01', 'Service', -12.00),
    ];
    const hikes = detectPriceHikes(txns);
    assert.equal(hikes.length, 1);
    assert.equal(hikes[0].fromAmount, 10.00);
    assert.equal(hikes[0].toAmount, 12.00);
    assert.equal(hikes[0].increase, 2.00);
  });

  test('ignores price decreases', () => {
    const txns = [
      txn('2025-01-01', 'Service', -15.00),
      txn('2025-02-01', 'Service', -10.00),
    ];
    const hikes = detectPriceHikes(txns);
    assert.equal(hikes.length, 0);
  });

  test('ignores tiny increases below threshold', () => {
    const txns = [
      txn('2025-01-01', 'Service', -10.00),
      txn('2025-02-01', 'Service', -10.10),
    ];
    const hikes = detectPriceHikes(txns);
    assert.equal(hikes.length, 0);
  });

  test('calculates percent increase correctly', () => {
    const txns = [
      txn('2025-01-01', 'Service', -10.00),
      txn('2025-02-01', 'Service', -15.00),
    ];
    const hikes = detectPriceHikes(txns);
    assert.equal(hikes[0].percentIncrease, 50.0);
  });

  test('detects multiple hikes', () => {
    const txns = [
      txn('2025-01-01', 'Service', -10.00),
      txn('2025-02-01', 'Service', -12.00),
      txn('2025-03-01', 'Service', -12.00),
      txn('2025-04-01', 'Service', -15.00),
    ];
    const hikes = detectPriceHikes(txns);
    assert.equal(hikes.length, 2);
  });

  test('returns empty array for single transaction', () => {
    const txns = [txn('2025-01-01', 'Service', -10.00)];
    const hikes = detectPriceHikes(txns);
    assert.equal(hikes.length, 0);
  });
});

describe('detectDuplicateCharges', () => {
  test('detects same-day duplicate', () => {
    const txns = [
      txn('2025-01-15', 'Coffee Shop', -5.00, 'Dining'),
      txn('2025-01-15', 'Coffee Shop', -5.00, 'Dining'),
    ];
    const dups = detectDuplicateCharges(txns);
    assert.equal(dups.length, 1);
    assert.equal(dups[0].amount, 5.00);
  });

  test('detects next-day duplicate', () => {
    const txns = [
      txn('2025-01-15', 'Amazon', -25.00, 'Shopping'),
      txn('2025-01-16', 'Amazon', -25.00, 'Shopping'),
    ];
    const dups = detectDuplicateCharges(txns);
    assert.equal(dups.length, 1);
  });

  test('does not flag legitimate monthly repeats', () => {
    const txns = [
      txn('2025-01-15', 'Netflix', -15.99),
      txn('2025-02-15', 'Netflix', -15.99),
    ];
    const dups = detectDuplicateCharges(txns);
    assert.equal(dups.length, 0);
  });

  test('does not flag different amounts', () => {
    const txns = [
      txn('2025-01-15', 'Store', -10.00, 'Shopping'),
      txn('2025-01-15', 'Store', -20.00, 'Shopping'),
    ];
    const dups = detectDuplicateCharges(txns);
    assert.equal(dups.length, 0);
  });

  test('finds duplicates in young professional preset', () => {
    const txns = generateYoungProfessional();
    const dups = detectDuplicateCharges(txns);
    assert.ok(dups.length > 0, 'Should find the DesignPro duplicate');
  });

  test('finds duplicates in family household preset', () => {
    const txns = generateFamilyHousehold();
    const dups = detectDuplicateCharges(txns);
    assert.ok(dups.length > 0, 'Should find the StreamFlix duplicate');
  });

  test('finds duplicates in high school saver preset', () => {
    const txns = generateHighSchoolSaver();
    const dups = detectDuplicateCharges(txns);
    assert.ok(dups.length > 0, 'Should find the MobileGame duplicate');
  });
});

describe('detectFeeLeaks', () => {
  test('detects ATM fees', () => {
    const txns = [
      txn('2025-01-15', 'ATM Fee', -3.50, 'Fees'),
      txn('2025-02-15', 'ATM Fee', -3.50, 'Fees'),
    ];
    const fees = detectFeeLeaks(txns);
    assert.ok(fees.length > 0);
  });

  test('detects overdraft fees', () => {
    const txns = [txn('2025-01-15', 'Overdraft Charge', -35.00, 'Fees')];
    const fees = detectFeeLeaks(txns);
    assert.ok(fees.length > 0);
  });

  test('detects late fees', () => {
    const txns = [txn('2025-01-15', 'Late Payment Fee', -25.00, 'Fees')];
    const fees = detectFeeLeaks(txns);
    assert.ok(fees.length > 0);
  });

  test('ignores non-fee transactions', () => {
    const txns = [
      txn('2025-01-15', 'Grocery Store', -50.00, 'Groceries'),
      txn('2025-01-16', 'Gas Station', -40.00, 'Transport'),
    ];
    const fees = detectFeeLeaks(txns);
    assert.equal(fees.length, 0);
  });

  test('ignores positive amounts', () => {
    const txns = [txn('2025-01-15', 'Fee Refund', 10.00, 'Income')];
    const fees = detectFeeLeaks(txns);
    assert.equal(fees.length, 0);
  });

  test('calculates annualized impact', () => {
    const txns = [
      txn('2025-01-15', 'Monthly Maintenance Fee', -12.00, 'Fees'),
      txn('2025-02-15', 'Monthly Maintenance Fee', -12.00, 'Fees'),
      txn('2025-03-15', 'Monthly Maintenance Fee', -12.00, 'Fees'),
    ];
    const fees = detectFeeLeaks(txns);
    assert.ok(fees.length > 0);
    assert.equal(fees[0].annualizedImpact, 144.00);
  });

  test('groups same fees together', () => {
    const txns = [
      txn('2025-01-15', 'ATM Fee', -3.50, 'Fees'),
      txn('2025-02-15', 'ATM Fee', -3.50, 'Fees'),
      txn('2025-03-15', 'ATM Fee', -3.50, 'Fees'),
    ];
    const fees = detectFeeLeaks(txns);
    assert.equal(fees.length, 1);
    assert.equal(fees[0].occurrenceCount, 3);
  });

  test('finds fees in young professional preset', () => {
    const txns = generateYoungProfessional();
    const fees = detectFeeLeaks(txns);
    assert.ok(fees.length > 0, 'Should find ATM fees and annual fee');
  });
});

describe('runFullDetection', () => {
  test('returns all detection categories', () => {
    const txns = generateYoungProfessional();
    const result = runFullDetection(txns);
    assert.ok(Array.isArray(result.recurring));
    assert.ok(Array.isArray(result.duplicates));
    assert.ok(Array.isArray(result.feeLeaks));
    assert.ok(typeof result.summary === 'object');
  });

  test('summary has all required fields', () => {
    const txns = generateYoungProfessional();
    const { summary } = runFullDetection(txns);
    assert.ok(typeof summary.totalRecurring === 'number');
    assert.ok(typeof summary.totalSubscriptions === 'number');
    assert.ok(typeof summary.totalPriceHikes === 'number');
    assert.ok(typeof summary.totalDuplicates === 'number');
    assert.ok(typeof summary.totalFeeLeaks === 'number');
    assert.ok(typeof summary.monthlyRecurringCost === 'number');
    assert.ok(typeof summary.annualizedRecurringCost === 'number');
    assert.ok(typeof summary.totalAnnualizedSavings === 'number');
    assert.ok(typeof summary.potentialMonthlySavings === 'number');
  });

  test('savings potential is positive for young professional', () => {
    const txns = generateYoungProfessional();
    const { summary } = runFullDetection(txns);
    assert.ok(summary.totalAnnualizedSavings > 0);
  });

  test('detects price hikes in young professional preset', () => {
    const txns = generateYoungProfessional();
    const { summary } = runFullDetection(txns);
    assert.ok(summary.totalPriceHikes > 0);
  });

  test('works with empty transaction array', () => {
    const result = runFullDetection([]);
    assert.equal(result.recurring.length, 0);
    assert.equal(result.duplicates.length, 0);
    assert.equal(result.feeLeaks.length, 0);
    assert.equal(result.summary.totalRecurring, 0);
  });

  test('is deterministic across runs', () => {
    const txns = generateYoungProfessional();
    const r1 = runFullDetection(txns);
    const r2 = runFullDetection(txns);
    assert.equal(r1.summary.totalAnnualizedSavings, r2.summary.totalAnnualizedSavings);
    assert.equal(r1.recurring.length, r2.recurring.length);
  });
});
