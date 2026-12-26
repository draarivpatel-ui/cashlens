import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeDescription,
  extractMerchantKey,
  daysBetween,
  modalCategory,
  detectRecurringCharges,
  detectPriceHikes,
  detectDuplicateCharges,
  detectFeeLeaks,
  runFullDetection
} from '../js/engine/recurring-detector.js';
import { generateYoungProfessional, generateFamilyHousehold, generateHighSchoolSaver, generateCollegeStudent } from '../js/engine/presets.js';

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

describe('modalCategory (v6 audit fix)', () => {
  test('returns the most frequent category in a merchant group', () => {
    const txns = [
      txn('2025-01-01', 'StreamCo Monthly', -10, 'Dining'),
      txn('2025-01-31', 'StreamCo Monthly', -10, 'Subscription'),
      txn('2025-03-02', 'StreamCo Monthly', -10, 'Subscription'),
    ];
    assert.equal(modalCategory(txns), 'Subscription');
  });

  test('breaks ties deterministically toward the earliest transaction', () => {
    const txns = [
      txn('2025-01-01', 'StreamCo Monthly', -10, 'Entertainment'),
      txn('2025-01-31', 'StreamCo Monthly', -10, 'Subscription'),
    ];
    assert.equal(modalCategory(txns), 'Entertainment');
  });

  test('treats missing categories as Subscription', () => {
    const txns = [
      txn('2025-01-01', 'StreamCo Monthly', -10, null),
      txn('2025-01-31', 'StreamCo Monthly', -10, 'Dining'),
    ];
    assert.equal(modalCategory(txns), 'Subscription');
  });

  test('detectRecurringCharges uses the modal category for mixed groups', () => {
    const txns = [
      txn('2025-01-01', 'StreamCo Monthly', -10, 'Dining'),
      txn('2025-01-31', 'StreamCo Monthly', -10, 'Subscription'),
      txn('2025-03-02', 'StreamCo Monthly', -12, 'Subscription'),
    ];
    const result = detectRecurringCharges(txns);
    assert.equal(result.length, 1);
    assert.equal(result[0].category, 'Subscription');
    // Majority Subscription means price-hike detection applies to the group,
    // even though the chronologically first transaction says Dining.
    assert.equal(result[0].hasPriceHike, true);
  });

  test('modal category is deterministic regardless of input order', () => {
    const mk = (d, amt, cat) => txn(d, 'StreamCo Monthly', amt, cat);
    const a = [
      mk('2025-01-01', -10, 'Subscription'),
      mk('2025-01-31', -10, 'Dining'),
      mk('2025-03-02', -10, 'Subscription'),
    ];
    const b = [a[2], a[0], a[1]];
    const catA = detectRecurringCharges(a)[0].category;
    const catB = detectRecurringCharges(b)[0].category;
    assert.equal(catA, 'Subscription');
    assert.equal(catB, catA);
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

// ---------- Regression tests for audit fixes ----------

describe('Fee detection: word-boundary matching (audit fix)', () => {
  test('does NOT flag "BrewHouse Coffee" as a fee', () => {
    const txns = [
      txn('2025-01-15', 'BrewHouse Coffee', -5.50, 'Dining'),
      txn('2025-02-15', 'BrewHouse Coffee', -5.50, 'Dining'),
    ];
    const fees = detectFeeLeaks(txns);
    assert.equal(fees.length, 0, 'Coffee merchants must not be flagged as fees');
  });

  test('does NOT flag "Campus Cafe Coffee" as a fee', () => {
    const txns = [
      txn('2025-01-15', 'Campus Cafe Coffee', -4.25, 'Dining'),
      txn('2025-02-15', 'Campus Cafe Coffee', -4.25, 'Dining'),
    ];
    const fees = detectFeeLeaks(txns);
    assert.equal(fees.length, 0, 'Coffee merchants must not be flagged as fees');
  });

  test('does NOT flag "Coffee Shop" as a fee (contains "fee" substring)', () => {
    const txns = [txn('2025-01-15', 'Coffee Shop', -6.00, 'Dining')];
    const fees = detectFeeLeaks(txns);
    assert.equal(fees.length, 0);
  });

  test('DOES flag "ATM Fee" as a fee', () => {
    const txns = [txn('2025-01-15', 'ATM Fee', -3.50, 'Fees')];
    const fees = detectFeeLeaks(txns);
    assert.ok(fees.length > 0);
  });

  test('DOES flag "Overdraft Fee" as a fee', () => {
    const txns = [txn('2025-01-15', 'Overdraft Fee', -35.00, 'Fees')];
    const fees = detectFeeLeaks(txns);
    assert.ok(fees.length > 0);
  });

  test('DOES flag "Annual Fee" as a fee', () => {
    const txns = [txn('2025-01-15', 'Credit Card Annual Fee', -95.00, 'Fees')];
    const fees = detectFeeLeaks(txns);
    assert.ok(fees.length > 0);
  });

  test('DOES flag "Monthly Maintenance Fee" as a fee', () => {
    const txns = [txn('2025-01-15', 'Monthly Maintenance Fee', -12.00, 'Fees')];
    const fees = detectFeeLeaks(txns);
    assert.ok(fees.length > 0);
  });
});

describe('Fee annualization: annual fees count 1x not 12x (audit fix)', () => {
  test('single annual fee counts once per year and is classified as annual', () => {
    const txns = [txn('2025-01-25', 'Credit Card Annual Fee', -95.00, 'Fees')];
    const fees = detectFeeLeaks(txns);
    assert.equal(fees.length, 1);
    assert.equal(fees[0].frequency, 'annual');
    assert.equal(fees[0].annualizedImpact, 95.00, 'Annual fee should count once, not 12x');
  });

  test('single non-annual fee is classified as one-time', () => {
    const txns = [txn('2025-01-25', 'Overdraft Fee', -35.00, 'Fees')];
    const fees = detectFeeLeaks(txns);
    assert.equal(fees.length, 1);
    assert.equal(fees[0].frequency, 'one-time');
    assert.equal(fees[0].annualizedImpact, 35.00);
  });

  test('annual fee occurring once per year counts 1x', () => {
    const txns = [
      txn('2024-06-15', 'Credit Card Annual Fee', -95.00, 'Fees'),
      txn('2025-06-15', 'Credit Card Annual Fee', -95.00, 'Fees'),
    ];
    const fees = detectFeeLeaks(txns);
    assert.equal(fees.length, 1);
    assert.equal(fees[0].frequency, 'annual');
    assert.equal(fees[0].annualizedImpact, 95.00, 'Annual fee should count once per year');
  });

  test('monthly maintenance fee annualizes to 12x', () => {
    const txns = [
      txn('2025-01-15', 'Monthly Maintenance Fee', -12.00, 'Fees'),
      txn('2025-02-15', 'Monthly Maintenance Fee', -12.00, 'Fees'),
      txn('2025-03-15', 'Monthly Maintenance Fee', -12.00, 'Fees'),
    ];
    const fees = detectFeeLeaks(txns);
    assert.equal(fees.length, 1);
    assert.equal(fees[0].frequency, 'monthly');
    assert.equal(fees[0].annualizedImpact, 144.00, 'Monthly fee should annualize to 12x');
  });
});

describe('Price hikes: utility swings excluded (audit fix)', () => {
  test('utility bill fluctuation is NOT flagged as a price hike', () => {
    const txns = [
      txn('2025-01-05', 'City Power & Light', -85.00, 'Utilities'),
      txn('2025-02-05', 'City Power & Light', -120.00, 'Utilities'),
      txn('2025-03-05', 'City Power & Light', -95.00, 'Utilities'),
      txn('2025-04-05', 'City Power & Light', -110.00, 'Utilities'),
    ];
    const hikes = detectPriceHikes(txns, 'Utilities');
    assert.equal(hikes.length, 0, 'Utility bill swings are seasonal, not subscription creep');
  });

  test('subscription price hike IS still flagged', () => {
    const txns = [
      txn('2025-01-05', 'StreamFlix Premium', -15.99, 'Subscription'),
      txn('2025-02-05', 'StreamFlix Premium', -15.99, 'Subscription'),
      txn('2025-03-05', 'StreamFlix Premium', -19.99, 'Subscription'),
      txn('2025-04-05', 'StreamFlix Premium', -19.99, 'Subscription'),
    ];
    const hikes = detectPriceHikes(txns, 'Subscription');
    assert.ok(hikes.length > 0, 'Subscription price hikes should still be detected');
  });

  test('groceries price variation is NOT flagged as a price hike', () => {
    const txns = [
      txn('2025-01-05', 'FreshMart', -80.00, 'Groceries'),
      txn('2025-02-05', 'FreshMart', -120.00, 'Groceries'),
      txn('2025-03-05', 'FreshMart', -95.00, 'Groceries'),
    ];
    const hikes = detectPriceHikes(txns, 'Groceries');
    assert.equal(hikes.length, 0);
  });

  test('dining price variation is NOT flagged as a price hike', () => {
    const txns = [
      txn('2025-01-05', 'Restaurant', -25.00, 'Dining'),
      txn('2025-02-05', 'Restaurant', -45.00, 'Dining'),
      txn('2025-03-05', 'Restaurant', -30.00, 'Dining'),
    ];
    const hikes = detectPriceHikes(txns, 'Dining');
    assert.equal(hikes.length, 0);
  });
});

describe('Savings breakdown: non-overlapping (audit fix)', () => {
  test('summary separates one-time recoverable from recurring savings', () => {
    const txns = generateYoungProfessional();
    const { summary } = runFullDetection(txns);
    assert.ok(typeof summary.oneTimeRecoverableSavings === 'number');
    assert.ok(typeof summary.monthlyRecurringSavings === 'number');
    assert.ok(typeof summary.annualRecurringSavings === 'number');
    assert.ok(typeof summary.totalAnnualizedSavings === 'number');
  });

  test('one-time recoverable includes duplicate charges', () => {
    const txns = [
      txn('2025-01-15', 'DesignPro Suite', -22.99, 'Subscription'),
      txn('2025-01-15', 'DesignPro Suite', -22.99, 'Subscription'), // duplicate
      txn('2025-02-15', 'DesignPro Suite', -22.99, 'Subscription'),
      txn('2025-03-15', 'DesignPro Suite', -22.99, 'Subscription'),
    ];
    const { summary } = runFullDetection(txns);
    assert.ok(summary.oneTimeRecoverableSavings > 0, 'Duplicate should count as one-time recoverable');
  });

  test('total annualized = annual recurring + one-time recoverable', () => {
    const txns = generateYoungProfessional();
    const { summary } = runFullDetection(txns);
    const expected = Math.round((summary.annualRecurringSavings + summary.oneTimeRecoverableSavings) * 100) / 100;
    assert.equal(summary.totalAnnualizedSavings, expected);
  });

  test('duplicate savings are NOT multiplied by 12', () => {
    // A single $22.99 duplicate should count as $22.99 one-time, not $275.88/year
    const txns = [
      txn('2025-01-15', 'DesignPro Suite', -22.99, 'Subscription'),
      txn('2025-01-15', 'DesignPro Suite', -22.99, 'Subscription'), // duplicate same day
      txn('2025-02-15', 'DesignPro Suite', -22.99, 'Subscription'),
      txn('2025-03-15', 'DesignPro Suite', -22.99, 'Subscription'),
      txn('2025-04-15', 'DesignPro Suite', -22.99, 'Subscription'),
      txn('2025-05-15', 'DesignPro Suite', -22.99, 'Subscription'),
      txn('2025-06-15', 'DesignPro Suite', -22.99, 'Subscription'),
    ];
    const { summary, duplicates } = runFullDetection(txns);
    assert.ok(duplicates.length > 0);
    // One-time recoverable should be close to the duplicate amount, not 12x
    assert.ok(summary.oneTimeRecoverableSavings < 100, 'One-time duplicate should not be annualized 12x');
  });
});

// ---------- Regression tests for R2 review double-counting fixes ----------

describe('R2 Fix 1: generic "fee" keyword is category-gated', () => {
  test('"Youth Soccer League Fee" (Entertainment) is NOT flagged as a fee leak', () => {
    const txns = [
      txn('2025-01-07', 'Youth Soccer League Fee', -85.00, 'Entertainment'),
      txn('2025-02-07', 'Youth Soccer League Fee', -85.00, 'Entertainment'),
      txn('2025-03-07', 'Youth Soccer League Fee', -85.00, 'Entertainment'),
    ];
    const fees = detectFeeLeaks(txns);
    assert.equal(fees.length, 0, 'Entertainment category with generic "fee" must not be a fee leak');
  });

  test('generic "fee" still matches when category is Fees', () => {
    const txns = [txn('2025-01-15', 'Some Generic Fee', -10.00, 'Fees')];
    const fees = detectFeeLeaks(txns);
    assert.ok(fees.length > 0, 'Fees category should still match generic fee words');
  });

  test('generic "fee" matches when category is Banking', () => {
    const txns = [txn('2025-01-15', 'Account Fee', -12.00, 'Banking')];
    const fees = detectFeeLeaks(txns);
    assert.ok(fees.length > 0);
  });

  test('generic "fee" matches when category is Finance', () => {
    const txns = [txn('2025-01-15', 'Platform Fee', -8.00, 'Finance')];
    const fees = detectFeeLeaks(txns);
    assert.ok(fees.length > 0);
  });

  test('generic "fee" matches when category is Uncategorized', () => {
    const txns = [txn('2025-01-15', 'Mystery Fee', -5.00, 'Uncategorized')];
    const fees = detectFeeLeaks(txns);
    assert.ok(fees.length > 0);
  });

  test('explicit banking terms match regardless of category', () => {
    // "Overdraft" on a Shopping transaction is still a bank fee
    const txns = [txn('2025-01-15', 'Overdraft Protection', -35.00, 'Shopping')];
    const fees = detectFeeLeaks(txns);
    assert.ok(fees.length > 0, 'Explicit banking terms should match any category');
  });

  test('"Wire Fee" matches even on a non-fee category', () => {
    const txns = [txn('2025-01-15', 'Wire Fee', -25.00, 'Shopping')];
    const fees = detectFeeLeaks(txns);
    assert.ok(fees.length > 0);
  });

  test('"Foreign Transaction Fee" matches even on a non-fee category', () => {
    const txns = [txn('2025-01-15', 'Foreign Transaction Fee', -3.00, 'Travel')];
    const fees = detectFeeLeaks(txns);
    assert.ok(fees.length > 0);
  });

  test('"Service Fee" matches even on a non-fee category', () => {
    const txns = [txn('2025-01-15', 'Service Fee', -4.50, 'Shopping')];
    const fees = detectFeeLeaks(txns);
    assert.ok(fees.length > 0);
  });

  test('Family Household preset: soccer fee is not in feeLeaks', () => {
    const txns = generateFamilyHousehold();
    const fees = detectFeeLeaks(txns);
    const soccer = fees.find(f => f.description.includes('Soccer'));
    assert.ok(!soccer, 'Youth Soccer League Fee must not appear in fee leaks');
  });
});

describe('R2 Fix 1: no merchant in both cuttable recurring and fee leaks', () => {
  const presets = [
    ['High-School Saver', generateHighSchoolSaver],
    ['College Student', generateCollegeStudent],
    ['Young Professional', generateYoungProfessional],
    ['Family Household', generateFamilyHousehold],
  ];

  for (const [name, gen] of presets) {
    test(`${name}: no merchant appears in both buckets`, () => {
      const { recurring, feeLeaks } = runFullDetection(gen());
      const cuttable = recurring.filter(
        r => r.category === 'Subscription' || r.category === 'Entertainment'
      );
      const cuttableKeys = new Set(cuttable.map(r => r.merchantKey));
      for (const fee of feeLeaks) {
        const key = extractMerchantKey(fee.description);
        assert.ok(
          !cuttableKeys.has(key),
          `Merchant "${fee.description}" (key: "${key}") appears in BOTH cuttable recurring and fee leaks`
        );
      }
    });
  }

  test('Family Household: "Youth Soccer League Fee" is counted at most once', () => {
    const { recurring, feeLeaks, summary } = runFullDetection(generateFamilyHousehold());

    // It must be detected as a recurring Entertainment charge
    const soccerRecurring = recurring.find(r => r.displayName.includes('Soccer'));
    assert.ok(soccerRecurring, 'Soccer should be detected as a recurring charge');
    assert.equal(soccerRecurring.category, 'Entertainment');

    // It must NOT appear in fee leaks
    const soccerFee = feeLeaks.find(f => f.description.includes('Soccer'));
    assert.ok(!soccerFee, 'Soccer must not appear in fee leaks');

    // The monthly savings must not include the soccer amount twice.
    // Cuttable subscriptions include soccer at $85/mo. If it were also
    // counted as a monthly fee leak, monthlyRecurringSavings would be
    // inflated by another $85.
    const cuttable = recurring.filter(
      r => r.category === 'Subscription' || r.category === 'Entertainment'
    );
    const expectedSubCost = cuttable.reduce((s, r) => s + r.currentMonthlyCost, 0);
    // monthlyRecurringSavings = subCost + nonCuttableHikes + monthlyFees
    // Since soccer is the only Entertainment recurring and there are no
    // non-cuttable hikes in this preset, and the only remaining fee leak
    // is a one-time maintenance fee, monthlyRecurringSavings should equal
    // the cuttable subscription cost exactly.
    assert.equal(
      summary.monthlyRecurringSavings,
      Math.round(expectedSubCost * 100) / 100,
      'monthlyRecurringSavings should equal cuttable subscription cost (soccer counted once)'
    );
  });
});

describe('R2 Fix 2: price-hike deltas are not double-counted', () => {
  test('cuttable subscription hike delta is NOT added on top of post-hike cost', () => {
    // StreamFlix: $10/mo for 2 months, then hikes to $13/mo for 3 months.
    // currentMonthlyCost = avg of last 3 = $13 (post-hike). totalPriceIncrease = $3.
    // monthlyRecurringSavings must be $13, NOT $13 + $3 = $16.
    const txns = [
      txn('2025-01-05', 'StreamFlix', -10.00, 'Subscription'),
      txn('2025-02-05', 'StreamFlix', -10.00, 'Subscription'),
      txn('2025-03-05', 'StreamFlix', -13.00, 'Subscription'),
      txn('2025-04-05', 'StreamFlix', -13.00, 'Subscription'),
      txn('2025-05-05', 'StreamFlix', -13.00, 'Subscription'),
    ];
    const { summary, recurring } = runFullDetection(txns);
    assert.equal(recurring.length, 1);
    assert.equal(recurring[0].currentMonthlyCost, 13.00);
    assert.equal(recurring[0].totalPriceIncrease, 3.00);
    assert.equal(
      summary.monthlyRecurringSavings,
      13.00,
      'Hike delta must not be added on top of post-hike currentMonthlyCost'
    );
  });

  test('non-cuttable recurring hike delta IS still counted', () => {
    // A non-cuttable, non-variable category with a price hike: only the
    // delta counts as savings since the base cost is not cuttable.
    const txns = [
      txn('2025-01-05', 'Premium Support Plan', -50.00, 'Other'),
      txn('2025-02-05', 'Premium Support Plan', -50.00, 'Other'),
      txn('2025-03-05', 'Premium Support Plan', -65.00, 'Other'),
      txn('2025-04-05', 'Premium Support Plan', -65.00, 'Other'),
      txn('2025-05-05', 'Premium Support Plan', -65.00, 'Other'),
    ];
    const { summary, recurring } = runFullDetection(txns);
    assert.equal(recurring.length, 1);
    assert.equal(recurring[0].totalPriceIncrease, 15.00);
    // Non-cuttable: base cost not in monthlySubscriptionCost, only the
    // $15 hike delta counts toward savings.
    assert.equal(summary.monthlyRecurringSavings, 15.00);
  });

  const presets = [
    ['High-School Saver', generateHighSchoolSaver],
    ['College Student', generateCollegeStudent],
    ['Young Professional', generateYoungProfessional],
    ['Family Household', generateFamilyHousehold],
  ];

  for (const [name, gen] of presets) {
    test(`${name}: monthlyRecurringSavings does not double-count hikes`, () => {
      const { recurring, feeLeaks, summary } = runFullDetection(gen());

      const cuttable = recurring.filter(
        r => r.category === 'Subscription' || r.category === 'Entertainment'
      );
      const monthlySubscriptionCost = cuttable.reduce((s, r) => s + r.currentMonthlyCost, 0);

      const nonCuttableHikeDelta = recurring
        .filter(r => r.category !== 'Subscription' && r.category !== 'Entertainment')
        .reduce((s, r) => s + r.totalPriceIncrease, 0);

      const monthlyFees = feeLeaks
        .filter(f => f.frequency === 'monthly' || f.frequency === 'frequent')
        .reduce((s, f) => s + (f.annualizedImpact / 12), 0);

      const expected = Math.round(
        (monthlySubscriptionCost + nonCuttableHikeDelta + monthlyFees) * 100
      ) / 100;

      assert.equal(
        summary.monthlyRecurringSavings,
        expected,
        'monthlyRecurringSavings must equal subCost + nonCuttableHikes + monthlyFees (no double-count)'
      );

      // Additionally: the cuttable hike delta must NOT be separately added.
      // If it were, monthlyRecurringSavings would exceed expected by that amount.
      const cuttableHikeDelta = cuttable.reduce((s, r) => s + r.totalPriceIncrease, 0);
      if (cuttableHikeDelta > 0) {
        const inflated = Math.round((expected + cuttableHikeDelta) * 100) / 100;
        assert.notEqual(
          summary.monthlyRecurringSavings,
          inflated,
          'Cuttable hike delta must not be added on top of post-hike cost'
        );
      }
    });
  }
});

// ---------- Regression tests for Tough Judge P0/P1 fixes ----------

describe('Irregular fees, annual fee classification, and recurring vs one-time split', () => {
  test('irregular fees annualize via avgAmount * (365 / avgInterval) without 50% fencepost inflation', () => {
    // 3 ATM fees spaced 60 days apart: Jan 1, Mar 2, May 1 -> avgInterval = 60 days
    // Correct annualized: 3.50 * (365 / 60) = 21.29 (NOT 3.50 * (3/120)*365 = 31.94!)
    const txns = [
      txn('2025-01-01', 'Out-of-Network ATM Fee', -3.50, 'Fees'),
      txn('2025-03-02', 'Out-of-Network ATM Fee', -3.50, 'Fees'),
      txn('2025-05-01', 'Out-of-Network ATM Fee', -3.50, 'Fees')
    ];
    const fees = detectFeeLeaks(txns);
    assert.equal(fees.length, 1);
    assert.equal(fees[0].frequency, 'irregular');
    const expected = Math.round(3.50 * (365 / 60) * 100) / 100;
    assert.equal(fees[0].annualizedImpact, expected);
  });

  test('irregular fees are included in annualRecurringSavings and totalAnnualizedSavings', () => {
    const txns = [
      txn('2025-01-01', 'Out-of-Network ATM Fee', -3.50, 'Fees'),
      txn('2025-03-02', 'Out-of-Network ATM Fee', -3.50, 'Fees'),
      txn('2025-05-01', 'Out-of-Network ATM Fee', -3.50, 'Fees')
    ];
    const { feeLeaks, summary } = runFullDetection(txns);
    const feeTotal = feeLeaks.reduce((s, f) => s + f.annualizedImpact, 0);
    assert.equal(summary.annualRecurringSavings, feeTotal);
    assert.equal(summary.totalAnnualizedSavings, feeTotal);
  });

  test('potentialMonthlySavings excludes one-time recoverable refunds', () => {
    const txns = [
      txn('2025-01-15', 'DesignPro Suite', -20.00, 'Subscription'),
      txn('2025-01-15', 'DesignPro Suite', -20.00, 'Subscription'), // $20 one-time duplicate
      txn('2025-02-15', 'DesignPro Suite', -20.00, 'Subscription'),
      txn('2025-03-15', 'DesignPro Suite', -20.00, 'Subscription')
    ];
    const { summary } = runFullDetection(txns);
    assert.equal(summary.oneTimeRecoverableSavings, 20);
    assert.equal(summary.annualRecurringSavings, 240);
    assert.equal(summary.totalAnnualizedSavings, 260);
    // Monthly leak for compounding must be annualRecurringSavings / 12 = $20, NOT 260/12 = $21.67
    assert.equal(summary.potentialMonthlySavings, 20);
  });

  test('post-hike subscription currentMonthlyCost uses latest charge, not diluted 3-month avg', () => {
    const txns = [
      txn('2025-01-05', 'StreamFlix', -10.00, 'Subscription'),
      txn('2025-02-05', 'StreamFlix', -10.00, 'Subscription'),
      txn('2025-03-05', 'StreamFlix', -10.00, 'Subscription'),
      txn('2025-04-05', 'StreamFlix', -15.00, 'Subscription')
    ];
    const result = detectRecurringCharges(txns);
    assert.equal(result.length, 1);
    assert.equal(result[0].currentMonthlyCost, 15.00);
    assert.equal(result[0].annualizedCost, 180.00);
  });
});
