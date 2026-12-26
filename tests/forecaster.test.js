import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateMonthly,
  calculateAverages,
  forecastCashFlow,
  calculateSnowball,
  calculateAvalanche,
  calculatePayoff,
  comparePayoffStrategies,
  formatMonthYear,
  calculateCategoryBreakdown
} from '../js/engine/forecaster.js';
import { generateYoungProfessional, generateCollegeStudent } from '../js/engine/presets.js';

function txn(dateStr, description, amount, category = 'Other') {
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

describe('aggregateMonthly', () => {
  test('groups transactions by month', () => {
    const txns = [
      txn('2025-01-05', 'A', 1000),
      txn('2025-01-15', 'B', -200),
      txn('2025-02-05', 'C', 1000),
    ];
    const monthly = aggregateMonthly(txns);
    assert.equal(monthly.size, 2);
    assert.ok(monthly.has('2025-01'));
    assert.ok(monthly.has('2025-02'));
  });

  test('calculates income and expenses correctly', () => {
    const txns = [
      txn('2025-01-05', 'Income', 1000),
      txn('2025-01-15', 'Expense1', -200),
      txn('2025-01-20', 'Expense2', -300),
    ];
    const monthly = aggregateMonthly(txns);
    const jan = monthly.get('2025-01');
    assert.equal(jan.income, 1000);
    assert.equal(jan.expenses, 500);
    assert.equal(jan.net, 500);
  });

  test('handles empty array', () => {
    const monthly = aggregateMonthly([]);
    assert.equal(monthly.size, 0);
  });

  test('rounds to 2 decimal places', () => {
    const txns = [txn('2025-01-05', 'A', 100.126)];
    const monthly = aggregateMonthly(txns);
    assert.equal(monthly.get('2025-01').income, 100.13);
  });
});

describe('calculateAverages', () => {
  test('calculates correct averages', () => {
    const txns = [
      txn('2025-01-05', 'Inc', 1000),
      txn('2025-01-15', 'Exp', -600),
      txn('2025-02-05', 'Inc', 1200),
      txn('2025-02-15', 'Exp', -800),
    ];
    const avg = calculateAverages(txns);
    assert.equal(avg.avgIncome, 1100);
    assert.equal(avg.avgExpenses, 700);
    assert.equal(avg.avgNet, 400);
    assert.equal(avg.monthsAnalyzed, 2);
  });

  test('handles empty array', () => {
    const avg = calculateAverages([]);
    assert.equal(avg.avgIncome, 0);
    assert.equal(avg.avgExpenses, 0);
    assert.equal(avg.avgNet, 0);
    assert.equal(avg.monthsAnalyzed, 0);
  });

  test('respects months limit', () => {
    const txns = [
      txn('2025-01-05', 'Inc', 1000),
      txn('2025-02-05', 'Inc', 2000),
      txn('2025-03-05', 'Inc', 3000),
    ];
    const avg = calculateAverages(txns, 2);
    assert.equal(avg.monthsAnalyzed, 2);
    assert.equal(avg.avgIncome, 2500); // avg of 2000 and 3000
  });

  test('works with preset data', () => {
    const txns = generateYoungProfessional();
    const avg = calculateAverages(txns);
    assert.ok(avg.avgIncome > 0);
    assert.ok(avg.avgExpenses > 0);
    assert.ok(avg.monthsAnalyzed >= 5);
  });
});

describe('forecastCashFlow', () => {
  test('returns 12 months of projections', () => {
    const txns = generateYoungProfessional();
    const forecast = forecastCashFlow(txns, { startingBalance: 1000 });
    assert.equal(forecast.projections.length, 12);
  });

  test('each projection has required fields', () => {
    const txns = generateYoungProfessional();
    const forecast = forecastCashFlow(txns, { startingBalance: 1000 });
    for (const p of forecast.projections) {
      assert.ok(typeof p.month === 'string');
      assert.ok(typeof p.monthName === 'string');
      assert.ok(typeof p.income === 'number');
      assert.ok(typeof p.expenses === 'number');
      assert.ok(typeof p.net === 'number');
      assert.ok(typeof p.balance === 'number');
    }
  });

  test('balance accumulates correctly', () => {
    const txns = [
      txn('2025-01-01', 'Inc', 1000),
      txn('2025-01-15', 'Exp', -500),
    ];
    const forecast = forecastCashFlow(txns, { startingBalance: 100 });
    // Each month: +1000 -500 = +500 net
    assert.equal(forecast.projections[0].balance, 600);
    assert.equal(forecast.projections[1].balance, 1100);
  });

  test('tracks minimum balance', () => {
    const txns = [
      txn('2025-01-01', 'Inc', 500),
      txn('2025-01-15', 'Exp', -1000),
    ];
    const forecast = forecastCashFlow(txns, { startingBalance: 200 });
    // Net is -500/month. After 12 months: 200 - 500*12 = -5800
    assert.equal(forecast.minBalance, -5800);
    assert.equal(forecast.minBalanceMonth, 11); // Last month (0-indexed)
  });

  test('tracks minimum balance with positive net', () => {
    const txns = [
      txn('2025-01-01', 'Inc', 2000),
      txn('2025-01-15', 'Exp', -500),
    ];
    const forecast = forecastCashFlow(txns, { startingBalance: 200 });
    // Net is +1500/month, so minimum is the starting balance
    assert.equal(forecast.minBalance, 200);
    assert.equal(forecast.minBalanceMonth, 0);
  });

  test('calculates emergency runway', () => {
    const txns = [
      txn('2025-01-01', 'Inc', 3000),
      txn('2025-01-15', 'Exp', -1500),
    ];
    const forecast = forecastCashFlow(txns, { startingBalance: 4500 });
    assert.equal(forecast.emergencyRunwayMonths, 3); // 4500 / 1500
  });

  test('handles zero expenses for runway', () => {
    const txns = [txn('2025-01-01', 'Inc', 1000)];
    const forecast = forecastCashFlow(txns, { startingBalance: 1000 });
    assert.equal(forecast.emergencyRunwayMonths, 0);
  });

  test('applies income growth rate', () => {
    const txns = [txn('2025-01-01', 'Inc', 1000)];
    const f1 = forecastCashFlow(txns, { startingBalance: 0, incomeGrowthRate: 0 });
    const f2 = forecastCashFlow(txns, { startingBalance: 0, incomeGrowthRate: 0.01 });
    assert.ok(f2.projections[11].income > f1.projections[11].income);
  });

  test('respects income override', () => {
    const txns = [txn('2025-01-01', 'Inc', 1000)];
    const forecast = forecastCashFlow(txns, { startingBalance: 0, monthlyIncomeOverride: 2000 });
    assert.equal(forecast.projections[0].income, 2000);
  });

  test('respects expense override', () => {
    const txns = [txn('2025-01-01', 'Exp', -500)];
    const forecast = forecastCashFlow(txns, { startingBalance: 0, monthlyExpenseOverride: 800 });
    assert.equal(forecast.projections[0].expenses, 800);
  });

  test('is deterministic', () => {
    const txns = generateYoungProfessional();
    const f1 = forecastCashFlow(txns, { startingBalance: 1000 });
    const f2 = forecastCashFlow(txns, { startingBalance: 1000 });
    assert.deepEqual(f1.projections, f2.projections);
  });

  test('ending balance matches last projection', () => {
    const txns = generateYoungProfessional();
    const forecast = forecastCashFlow(txns, { startingBalance: 500 });
    assert.equal(forecast.endingBalance, forecast.projections[11].balance);
  });
});

describe('calculateSnowball', () => {
  const debts = [
    { name: 'Card A', balance: 500, apr: 20, minPayment: 25 },
    { name: 'Card B', balance: 2000, apr: 15, minPayment: 50 },
    { name: 'Loan', balance: 5000, apr: 5, minPayment: 100 },
  ];

  test('pays off smallest balance first', () => {
    const result = calculateSnowball(debts, 100);
    assert.equal(result.debtPayoffOrder[0].name, 'Card A');
  });

  test('all debts eventually paid off', () => {
    const result = calculateSnowball(debts, 200);
    assert.ok(result.monthsToPayoff > 0);
    assert.ok(result.monthsToPayoff < 600);
    for (const d of result.debtPayoffOrder) {
      assert.ok(d.payoffMonth > 0);
    }
  });

  test('returns valid schedule', () => {
    const result = calculateSnowball(debts, 100);
    assert.ok(result.schedule.length > 0);
    assert.ok(result.schedule.length === result.monthsToPayoff);
  });

  test('total paid equals principal plus interest', () => {
    const result = calculateSnowball(debts, 100);
    const principal = debts.reduce((s, d) => s + d.balance, 0);
    assert.ok(Math.abs(result.totalPaid - (principal + result.totalInterestPaid)) < 1);
  });

  test('zero extra still pays off via minimums', () => {
    const result = calculateSnowball(debts, 0);
    assert.ok(result.monthsToPayoff > 0);
  });

  test('more extra means faster payoff', () => {
    const r1 = calculateSnowball(debts, 0);
    const r2 = calculateSnowball(debts, 500);
    assert.ok(r2.monthsToPayoff < r1.monthsToPayoff);
  });

  test('more extra means less interest', () => {
    const r1 = calculateSnowball(debts, 0);
    const r2 = calculateSnowball(debts, 500);
    assert.ok(r2.totalInterestPaid < r1.totalInterestPaid);
  });

  test('handles single debt', () => {
    const result = calculateSnowball([{ name: 'Only', balance: 1000, apr: 10, minPayment: 50 }], 50);
    assert.ok(result.monthsToPayoff > 0);
    assert.equal(result.debtPayoffOrder.length, 1);
  });

  test('handles zero APR debt', () => {
    const result = calculateSnowball([{ name: 'Free', balance: 1200, apr: 0, minPayment: 100 }], 0);
    assert.equal(result.monthsToPayoff, 12);
    assert.equal(result.totalInterestPaid, 0);
  });
});

describe('calculateAvalanche', () => {
  const debts = [
    { name: 'Low APR', balance: 500, apr: 5, minPayment: 25 },
    { name: 'High APR', balance: 2000, apr: 25, minPayment: 50 },
    { name: 'Mid APR', balance: 5000, apr: 10, minPayment: 100 },
  ];

  test('pays off highest APR first', () => {
    const result = calculateAvalanche(debts, 100);
    assert.equal(result.debtPayoffOrder[0].name, 'High APR');
  });

  test('all debts eventually paid off', () => {
    const result = calculateAvalanche(debts, 200);
    assert.ok(result.monthsToPayoff > 0);
    assert.ok(result.monthsToPayoff < 600);
  });

  test('avalanche pays less interest than snowball for spread APRs', () => {
    const snowball = calculateSnowball(debts, 100);
    const avalanche = calculateAvalanche(debts, 100);
    assert.ok(avalanche.totalInterestPaid <= snowball.totalInterestPaid);
  });

  test('handles single debt', () => {
    const result = calculateAvalanche([{ name: 'Only', balance: 1000, apr: 10, minPayment: 50 }], 50);
    assert.ok(result.monthsToPayoff > 0);
  });
});

describe('comparePayoffStrategies', () => {
  const debts = [
    { name: 'Credit Card', balance: 2400, apr: 24.99, minPayment: 60 },
    { name: 'Car Loan', balance: 8500, apr: 6.5, minPayment: 180 },
    { name: 'Student Loan', balance: 12000, apr: 5.2, minPayment: 140 },
  ];

  test('returns both strategies', () => {
    const result = comparePayoffStrategies(debts, 200);
    assert.ok(result.snowball);
    assert.ok(result.avalanche);
    assert.ok(result.comparison);
  });

  test('comparison has required fields', () => {
    const { comparison } = comparePayoffStrategies(debts, 200);
    assert.ok(typeof comparison.interestSavedWithAvalanche === 'number');
    assert.ok(typeof comparison.monthsSavedWithAvalanche === 'number');
    assert.ok(['avalanche', 'snowball'].includes(comparison.recommendedStrategy));
    assert.ok(typeof comparison.recommendationReason === 'string');
  });

  test('avalanche saves interest with spread APRs', () => {
    const { comparison } = comparePayoffStrategies(debts, 200);
    assert.ok(comparison.interestSavedWithAvalanche >= 0);
  });

  test('is deterministic', () => {
    const r1 = comparePayoffStrategies(debts, 200);
    const r2 = comparePayoffStrategies(debts, 200);
    assert.equal(r1.snowball.totalInterestPaid, r2.snowball.totalInterestPaid);
    assert.equal(r1.avalanche.totalInterestPaid, r2.avalanche.totalInterestPaid);
    assert.equal(r1.snowball.monthsToPayoff, r2.snowball.monthsToPayoff);
  });

  test('identical APRs produce identical results', () => {
    const sameDebts = [
      { name: 'A', balance: 1000, apr: 10, minPayment: 50 },
      { name: 'B', balance: 2000, apr: 10, minPayment: 50 },
    ];
    const { snowball, avalanche } = comparePayoffStrategies(sameDebts, 100);
    assert.ok(Math.abs(snowball.totalInterestPaid - avalanche.totalInterestPaid) < 1);
  });
});

describe('formatMonthYear', () => {
  test('formats months only', () => {
    assert.equal(formatMonthYear(1), '1 month');
    assert.equal(formatMonthYear(6), '6 months');
    assert.equal(formatMonthYear(11), '11 months');
  });

  test('formats years only', () => {
    assert.equal(formatMonthYear(12), '1 year');
    assert.equal(formatMonthYear(24), '2 years');
  });

  test('formats years and months', () => {
    assert.equal(formatMonthYear(13), '1 year 1 month');
    assert.equal(formatMonthYear(25), '2 years 1 month');
    assert.equal(formatMonthYear(18), '1 year 6 months');
  });

  test('handles zero', () => {
    assert.equal(formatMonthYear(0), '0 months');
  });
});

describe('calculateCategoryBreakdown', () => {
  test('groups expenses by category', () => {
    const txns = [
      txn('2025-01-01', 'A', -100, 'Groceries'),
      txn('2025-01-02', 'B', -50, 'Groceries'),
      txn('2025-01-03', 'C', -200, 'Rent/Mortgage'),
    ];
    const breakdown = calculateCategoryBreakdown(txns);
    assert.equal(breakdown.length, 2);
    const groceries = breakdown.find(b => b.category === 'Groceries');
    assert.equal(groceries.amount, 150);
  });

  test('ignores income', () => {
    const txns = [
      txn('2025-01-01', 'Paycheck', 3000, 'Income'),
      txn('2025-01-02', 'Food', -100, 'Groceries'),
    ];
    const breakdown = calculateCategoryBreakdown(txns);
    assert.equal(breakdown.length, 1);
    assert.equal(breakdown[0].category, 'Groceries');
  });

  test('calculates percentages', () => {
    const txns = [
      txn('2025-01-01', 'A', -75, 'A'),
      txn('2025-01-02', 'B', -25, 'B'),
    ];
    const breakdown = calculateCategoryBreakdown(txns);
    const a = breakdown.find(b => b.category === 'A');
    const b = breakdown.find(b => b.category === 'B');
    assert.equal(a.percentage, 75);
    assert.equal(b.percentage, 25);
  });

  test('sorted by amount descending', () => {
    const txns = [
      txn('2025-01-01', 'A', -10, 'Small'),
      txn('2025-01-02', 'B', -100, 'Large'),
      txn('2025-01-03', 'C', -50, 'Medium'),
    ];
    const breakdown = calculateCategoryBreakdown(txns);
    assert.equal(breakdown[0].category, 'Large');
    assert.equal(breakdown[1].category, 'Medium');
    assert.equal(breakdown[2].category, 'Small');
  });

  test('handles empty array', () => {
    const breakdown = calculateCategoryBreakdown([]);
    assert.equal(breakdown.length, 0);
  });

  test('uses Other for missing category', () => {
    const txns = [{ date: new Date(), dateStr: '2025-01-01', description: 'X', amount: -50, category: '', type: 'debit' }];
    const breakdown = calculateCategoryBreakdown(txns);
    assert.equal(breakdown[0].category, 'Other');
  });

  test('works with preset data', () => {
    const txns = generateCollegeStudent();
    const breakdown = calculateCategoryBreakdown(txns);
    assert.ok(breakdown.length > 0);
    const total = breakdown.reduce((s, b) => s + b.amount, 0);
    assert.ok(total > 0);
  });
});

// ---------- Regression tests for audit fixes ----------

describe('Avalanche vs Snowball: meaningful savings (audit fix)', () => {
  test('Young Professional preset: Avalanche saves meaningful interest over Snowball', () => {
    const debts = [
      { name: 'Store Card (0% Promo)', balance: 600, apr: 0, minPayment: 25 },
      { name: 'Credit Card', balance: 4200, apr: 29.99, minPayment: 105 },
      { name: 'Car Loan', balance: 12000, apr: 6.5, minPayment: 220 }
    ];
    const { comparison } = comparePayoffStrategies(debts, 200);
    assert.ok(comparison.interestSavedWithAvalanche > 0,
      `Avalanche should save interest, got $${comparison.interestSavedWithAvalanche}`);
    assert.ok(comparison.interestSavedWithAvalanche > 100,
      `Avalanche savings should be meaningful (>$100), got $${comparison.interestSavedWithAvalanche}`);
  });

  test('Family Household preset: Avalanche saves meaningful interest over Snowball', () => {
    const debts = [
      { name: 'Medical Bill (0%)', balance: 500, apr: 0, minPayment: 50 },
      { name: 'Credit Card', balance: 5500, apr: 24.99, minPayment: 140 },
      { name: 'Auto Loan', balance: 18000, apr: 7.2, minPayment: 320 },
      { name: 'Mortgage', balance: 185000, apr: 6.8, minPayment: 1450 }
    ];
    const { comparison } = comparePayoffStrategies(debts, 200);
    assert.ok(comparison.interestSavedWithAvalanche > 0,
      `Avalanche should save interest, got $${comparison.interestSavedWithAvalanche}`);
  });

  test('scenario where highest APR is NOT smallest balance produces Avalanche savings', () => {
    // Smallest balance has 0% APR, largest balance has HIGH APR
    const debts = [
      { name: 'Small 0% Promo', balance: 500, apr: 0, minPayment: 25 },
      { name: 'Large High-Apr', balance: 5000, apr: 29.99, minPayment: 125 },
    ];
    const { comparison, snowball, avalanche } = comparePayoffStrategies(debts, 200);
    assert.ok(comparison.interestSavedWithAvalanche > 0,
      'Avalanche should save when high-APR debt is large');
    assert.ok(avalanche.totalInterestPaid < snowball.totalInterestPaid);
    assert.ok(comparison.interestSavedWithAvalanche > 100,
      `Savings should be meaningful, got $${comparison.interestSavedWithAvalanche}`);
  });

  test('Avalanche Saves is never $0.00 for spread-APR debts with different targets', () => {
    // Snowball targets small balance, Avalanche targets high APR - different debts
    const debts = [
      { name: 'Tiny 0%', balance: 300, apr: 0, minPayment: 20 },
      { name: 'Big 24%', balance: 3000, apr: 24.99, minPayment: 75 },
      { name: 'Huge 6%', balance: 15000, apr: 6.5, minPayment: 250 },
    ];
    const { comparison } = comparePayoffStrategies(debts, 200);
    assert.notEqual(comparison.interestSavedWithAvalanche, 0,
      'Avalanche savings should not be $0 when strategies target different debts');
    assert.ok(comparison.interestSavedWithAvalanche > 50,
      `Savings should be meaningful, got $${comparison.interestSavedWithAvalanche}`);
  });
});

// ---------- Regression tests for Tough Judge P0/P1 fixes ----------

describe('Debt payoff amortization: spillover, unused min-payment, negative amortization', () => {
  test('excess extra spills across multiple debts in the same month', () => {
    // Debt A ($40, 0%, min $20) + Debt B ($100, 0%, min $20) + Debt C ($500, 0%, min $20)
    // Extra $200 => Month 1 total budget = $260:
    // Minimums pay $20 each -> remaining: A=$20, B=$80, C=$480.
    // Extra $200 spills: $20 finishes A, $80 finishes B, $100 goes to C -> C=$380!
    const debts = [
      { name: 'Debt A', balance: 40, apr: 0, minPayment: 20 },
      { name: 'Debt B', balance: 100, apr: 0, minPayment: 20 },
      { name: 'Debt C', balance: 500, apr: 0, minPayment: 20 }
    ];
    const result = calculateSnowball(debts, 200);
    assert.equal(result.paidOff, true);
    assert.equal(result.unpayable, false);
    assert.equal(result.schedule[0].debts[0].balance, 0);
    assert.equal(result.schedule[0].debts[1].balance, 0);
    assert.equal(result.schedule[0].debts[2].balance, 380);
    assert.equal(result.schedule[0].totalRemaining, 380);
    assert.equal(result.totalPaid, 640);
  });

  test('unused minimum payment rolls into extraRemaining in the same month', () => {
    // Debt A ($40, 0%, min $100), Debt B ($500, 0%, min $50), extra $100
    // Month 1 budget = $100 + $50 + $100 = $250.
    // Debt A only needs $40 -> $60 unused min rolls into extraRemaining ($160) -> Debt B gets $50 + $160 = $210 -> B=$290!
    const debts = [
      { name: 'Small', balance: 40, apr: 0, minPayment: 100 },
      { name: 'Large', balance: 500, apr: 0, minPayment: 50 }
    ];
    const result = calculateSnowball(debts, 100);
    assert.equal(result.paidOff, true);
    assert.equal(result.schedule[0].debts[0].balance, 0);
    assert.equal(result.schedule[0].debts[1].balance, 290);
    assert.equal(result.monthsToPayoff, 3);
    assert.equal(result.totalPaid, 540);
  });

  test('detects negative amortization and reports actual cash paid (not $8.11B)', () => {
    // $10,000 at 24% APR accrues $200/mo interest, but payment is only $50/mo
    const debts = [
      { name: 'Runaway Card', balance: 10000, apr: 24, minPayment: 50 }
    ];
    const result = calculateAvalanche(debts, 0);
    assert.equal(result.paidOff, false);
    assert.equal(result.unpayable, true);
    assert.equal(result.monthsToPayoff, null);
    assert.equal(result.payoffDate, 'Unpayable');
    assert.ok(result.totalPaid < 1000, `totalPaid should reflect actual cash paid, got ${result.totalPaid}`);

    const cmp = comparePayoffStrategies(debts, 0);
    assert.equal(cmp.comparison.unpayable, true);
  });

  test('clamps negative inputs >= 0 and uses deterministic tie-breakers', () => {
    const clamped = calculateSnowball([
      { name: 'Valid', balance: 1000, apr: 10, minPayment: 100 },
      { name: 'Negative Clamped', balance: -500, apr: -5, minPayment: -20 }
    ], -100);
    assert.equal(clamped.paidOff, true);
    assert.equal(clamped.totalPrincipal, 1000);

    // Snowball tie-breaker on equal balance prefers higher APR first
    const sbTie = calculateSnowball([
      { name: 'Tie Low APR', balance: 1000, apr: 10, minPayment: 50 },
      { name: 'Tie High APR', balance: 1000, apr: 20, minPayment: 50 }
    ], 150);
    assert.equal(sbTie.paidOff, true);
    assert.equal(sbTie.debtPayoffOrder[0].name, 'Tie High APR');

    // Avalanche tie-breaker on equal APR prefers smaller balance first
    const avTie = calculateAvalanche([
      { name: 'Tie Large Bal', balance: 2000, apr: 18, minPayment: 60 },
      { name: 'Tie Small Bal', balance: 1000, apr: 18, minPayment: 60 }
    ], 150);
    assert.equal(avTie.paidOff, true);
    assert.equal(avTie.debtPayoffOrder[0].name, 'Tie Small Bal');
  });

  test('handles empty debts array cleanly', () => {
    const cmp = comparePayoffStrategies([], 200);
    assert.equal(cmp.snowball.paidOff, true);
    assert.equal(cmp.snowball.unpayable, false);
    assert.equal(cmp.snowball.monthsToPayoff, 0);
    assert.equal(cmp.snowball.totalPaid, 0);
    assert.equal(cmp.comparison.unpayable, false);
  });

  test('formatMonthYear returns Unpayable for null', () => {
    assert.equal(formatMonthYear(null), 'Unpayable');
  });
});

describe('Deterministic cash-flow forecast anchor, trough label, and runway', () => {
  test('anchors forecast to the month AFTER the latest transaction', () => {
    const txns = [
      txn('2025-01-10', 'Income', 3000),
      txn('2025-06-25', 'Expense', -1500)
    ];
    const forecast = forecastCashFlow(txns, { startingBalance: 2000 });
    assert.equal(forecast.projections[0].month, '2025-07');
    assert.equal(forecast.projections[11].month, '2026-06');
  });

  test('falls back to 2025-07 when transactions are empty and no startDate given', () => {
    const forecast = forecastCashFlow([], {
      startingBalance: 1000,
      monthlyIncomeOverride: 2000,
      monthlyExpenseOverride: 1500
    });
    assert.equal(forecast.projections[0].month, '2025-07');
  });

  test('respects explicit options.startDate anchor', () => {
    const forecast = forecastCashFlow([], {
      startingBalance: 1000,
      monthlyIncomeOverride: 2000,
      monthlyExpenseOverride: 1500,
      startDate: '2026-03'
    });
    assert.equal(forecast.projections[0].month, '2026-03');
    assert.equal(forecast.projections[11].month, '2027-02');
  });

  test('labels trough as Starting Balance when balance increases every projected month', () => {
    const txns = [
      txn('2025-06-01', 'Inc', 3000),
      txn('2025-06-15', 'Exp', -1000)
    ];
    const forecast = forecastCashFlow(txns, { startingBalance: 500 });
    assert.equal(forecast.minBalance, 500);
    assert.equal(forecast.minBalanceMonthName, 'Starting Balance');
  });

  test('reports emergency runway to 1 decimal and clamps >= 0', () => {
    const txns = [
      txn('2025-06-01', 'Inc', 2000),
      txn('2025-06-15', 'Exp', -1200)
    ];
    const f1 = forecastCashFlow(txns, { startingBalance: 2000 });
    assert.equal(f1.emergencyRunwayMonths, 1.7); // 2000 / 1200 = 1.666... -> 1.7
    const f2 = forecastCashFlow(txns, { startingBalance: -500 });
    assert.equal(f2.emergencyRunwayMonths, 0);
  });
});
