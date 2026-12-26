import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { computeTakeaway } from '../js/takeaway.js';
import { runFullDetection } from '../js/engine/recurring-detector.js';
import { forecastCashFlow, comparePayoffStrategies } from '../js/engine/forecaster.js';
import { calculateLeakRedirectImpact } from '../js/engine/compound-simulator.js';
import { getPreset, listPresets } from '../js/engine/presets.js';

/**
 * Build a full takeaway input from a preset, mirroring what app.js runAnalysis() produces.
 */
function buildInput(presetId, overrides = {}) {
  const preset = getPreset(presetId);
  const txns = preset.transactions;
  const startingBalance = overrides.startingBalance ?? preset.startingBalance;
  const debts = overrides.debts ?? preset.debts;
  const monthlyExtra = overrides.monthlyExtra ?? 200;

  const detection = runFullDetection(txns);
  const forecast = forecastCashFlow(txns, { startingBalance });
  const debtComparison = comparePayoffStrategies(debts, monthlyExtra);
  const monthlyLeak = Math.round(((detection.summary.annualRecurringSavings || 0) / 12) * 100) / 100;
  const compoundData = {
    leakImpact: calculateLeakRedirectImpact({
      monthlyLeakAmount: monthlyLeak,
      baseMonthlyContribution: 200,
      years: 10,
      annualRate: 7,
      inflationRate: 2.5,
      currentSavings: 5000
    })
  };

  return {
    detection,
    forecast,
    debtComparison,
    compoundData,
    debts,
    presetName: preset.info.name,
    ...overrides
  };
}

describe('computeTakeaway: default presets', () => {
  for (const preset of listPresets()) {
    test(`${preset.name}: returns headline, tone, and 3 items`, () => {
      const input = buildInput(preset.id);
      const result = computeTakeaway(input);

      assert.ok(typeof result.headline === 'string' && result.headline.length > 0,
        'headline must be a non-empty string');
      assert.ok(['danger', 'warning', 'success', 'info'].includes(result.tone),
        `tone must be valid, got ${result.tone}`);
      assert.ok(Array.isArray(result.items), 'items must be an array');
      assert.ok(result.items.length >= 2, `expected at least 2 items, got ${result.items.length}`);

      const keys = result.items.map(i => i.key);
      assert.ok(keys.includes('leaks'), 'must include leaks item');
      assert.ok(keys.includes('cashflow'), 'must include cashflow item');
      assert.ok(keys.includes('debt'), 'must include debt item');
    });

    test(`${preset.name}: every item has label, value, detail, tone`, () => {
      const input = buildInput(preset.id);
      const result = computeTakeaway(input);

      for (const item of result.items) {
        assert.ok(typeof item.label === 'string' && item.label.length > 0, 'item.label non-empty');
        assert.ok(typeof item.value === 'string' && item.value.length > 0, 'item.value non-empty');
        assert.ok(typeof item.detail === 'string' && item.detail.length > 0, 'item.detail non-empty');
        assert.ok(['danger', 'warning', 'success', 'info'].includes(item.tone),
          `item.tone valid, got ${item.tone}`);
      }
    });

    test(`${preset.name}: leaks item contains dollar amounts`, () => {
      const input = buildInput(preset.id);
      const result = computeTakeaway(input);
      const leaksItem = result.items.find(i => i.key === 'leaks');

      assert.ok(leaksItem, 'leaks item exists');
      assert.match(leaksItem.value, /\$/, 'leaks value contains a dollar sign');
      assert.match(leaksItem.detail, /\$|No recurring/, 'leaks detail mentions dollars or no leaks');
    });

    test(`${preset.name}: is deterministic`, () => {
      const input = buildInput(preset.id);
      const r1 = computeTakeaway(input);
      const r2 = computeTakeaway(input);
      assert.equal(r1.headline, r2.headline);
      assert.equal(r1.tone, r2.tone);
      assert.deepEqual(r1.items, r2.items);
    });
  }
});

describe('computeTakeaway: young professional preset specifics', () => {
  test('detects meaningful subscription creep with dollar amounts', () => {
    const input = buildInput('young-professional');
    const result = computeTakeaway(input);
    const leaksItem = result.items.find(i => i.key === 'leaks');

    assert.ok(input.detection.summary.monthlyRecurringSavings > 0,
      'young professional should have recurring savings');
    assert.match(leaksItem.value, /\$|mo/, 'leaks value shows dollar amount');
    assert.ok(leaksItem.tone === 'danger' || leaksItem.tone === 'warning',
      `leaks tone should be danger or warning, got ${leaksItem.tone}`);
  });

  test('headline mentions dollar amount when leaks exceed $50/mo', () => {
    const input = buildInput('young-professional');
    const monthlyLeak = input.detection.summary.monthlyRecurringSavings;
    const result = computeTakeaway(input);

    if (monthlyLeak > 50) {
      assert.match(result.headline, /\$/, 'headline includes dollar amount for high leaks');
      assert.equal(result.tone, 'danger');
    }
  });

  test('debt item shows avalanche savings for young professional', () => {
    const input = buildInput('young-professional');
    const result = computeTakeaway(input);
    const debtItem = result.items.find(i => i.key === 'debt');

    assert.ok(debtItem, 'debt item exists');
    assert.ok(input.debtComparison.comparison.interestSavedWithAvalanche > 0,
      'avalanche should save interest for this preset');
    assert.match(debtItem.value, /\$|saved/i, 'debt value mentions savings');
  });
});

describe('computeTakeaway: negative-runway alert', () => {
  test('flags cash-crunch when balance dips negative', () => {
    // Build a scenario where expenses far exceed income
    const preset = getPreset('high-school-saver');
    const txns = preset.transactions;
    const detection = runFullDetection(txns);
    // Use a tiny starting balance so the forecast goes negative
    const forecast = forecastCashFlow(txns, { startingBalance: 10 });
    const debtComparison = comparePayoffStrategies([], 200);

    const result = computeTakeaway({
      detection,
      forecast,
      debtComparison,
      compoundData: null,
      debts: [],
      presetName: 'Test'
    });

    const cashflowItem = result.items.find(i => i.key === 'cashflow');
    assert.ok(cashflowItem, 'cashflow item exists');

    if (forecast.minBalance < 0) {
      assert.equal(cashflowItem.tone, 'danger', 'negative balance yields danger tone');
      assert.match(cashflowItem.detail, /negative|cash-crunch/i,
        'detail warns about negative balance');
      assert.equal(result.tone, 'danger', 'overall tone is danger');
      assert.match(result.headline, /cash-crunch|negative|dips/i,
        'headline warns about cash crunch');
    }
  });

  test('cash-crunch headline names the warning month', () => {
    const preset = getPreset('high-school-saver');
    const txns = preset.transactions;
    const detection = runFullDetection(txns);
    const forecast = forecastCashFlow(txns, { startingBalance: 1 });

    const result = computeTakeaway({
      detection,
      forecast,
      debtComparison: comparePayoffStrategies([], 0),
      compoundData: null,
      debts: [],
      presetName: 'Test'
    });

    if (forecast.minBalance < 0) {
      assert.match(result.headline, new RegExp(forecast.minBalanceMonthName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
        'headline includes the trough month name');
    }
  });
});

describe('computeTakeaway: zero-creep scenario', () => {
  test('reports zero leaks when no subscriptions or fees exist', () => {
    // Minimal transactions: income and groceries only, no subscriptions, no fees
    const txns = [
      { date: new Date(2025, 0, 5), dateStr: '2025-01-05', description: 'Payroll', amount: 3000, category: 'Income', type: 'credit' },
      { date: new Date(2025, 0, 15), dateStr: '2025-01-15', description: 'Grocery Store', amount: -400, category: 'Groceries', type: 'debit' },
      { date: new Date(2025, 1, 5), dateStr: '2025-02-05', description: 'Payroll', amount: 3000, category: 'Income', type: 'credit' },
      { date: new Date(2025, 1, 15), dateStr: '2025-02-15', description: 'Grocery Store', amount: -420, category: 'Groceries', type: 'debit' },
    ];

    const detection = runFullDetection(txns);
    const forecast = forecastCashFlow(txns, { startingBalance: 5000 });

    const result = computeTakeaway({
      detection,
      forecast,
      debtComparison: comparePayoffStrategies([], 0),
      compoundData: null,
      debts: [],
      presetName: 'Clean Dataset'
    });

    const leaksItem = result.items.find(i => i.key === 'leaks');
    assert.ok(leaksItem, 'leaks item exists');
    assert.equal(detection.summary.monthlyRecurringSavings, 0,
      'no monthly recurring savings in clean dataset');
    assert.equal(leaksItem.tone, 'success', 'zero leaks yields success tone');
    assert.match(leaksItem.value, /\$0/, 'leaks value shows $0');
  });

  test('debt-free with zero leaks yields positive headline', () => {
    const txns = [
      { date: new Date(2025, 0, 5), dateStr: '2025-01-05', description: 'Payroll', amount: 5000, category: 'Income', type: 'credit' },
      { date: new Date(2025, 0, 15), dateStr: '2025-01-15', description: 'Rent', amount: -1500, category: 'Rent/Mortgage', type: 'debit' },
      { date: new Date(2025, 1, 5), dateStr: '2025-02-05', description: 'Payroll', amount: 5000, category: 'Income', type: 'credit' },
      { date: new Date(2025, 1, 15), dateStr: '2025-02-15', description: 'Rent', amount: -1500, category: 'Rent/Mortgage', type: 'debit' },
    ];

    const detection = runFullDetection(txns);
    const forecast = forecastCashFlow(txns, { startingBalance: 10000 });

    const result = computeTakeaway({
      detection,
      forecast,
      debtComparison: comparePayoffStrategies([], 0),
      compoundData: null,
      debts: [],
      presetName: 'Clean'
    });

    const debtItem = result.items.find(i => i.key === 'debt');
    assert.ok(debtItem, 'debt item exists');
    assert.equal(debtItem.tone, 'success', 'debt-free yields success tone');
    assert.match(debtItem.value, /debt-free/i, 'debt value says debt-free');
  });
});

describe('computeTakeaway: debt-payoff savings', () => {
  test('shows avalanche interest savings when debts exist', () => {
    const debts = [
      { name: 'Store Card', balance: 600, apr: 0, minPayment: 25 },
      { name: 'Credit Card', balance: 4200, apr: 29.99, minPayment: 105 },
      { name: 'Car Loan', balance: 12000, apr: 6.5, minPayment: 220 }
    ];
    const debtComparison = comparePayoffStrategies(debts, 200);
    const preset = getPreset('young-professional');
    const detection = runFullDetection(preset.transactions);
    const forecast = forecastCashFlow(preset.transactions, { startingBalance: 5000 });

    const result = computeTakeaway({
      detection,
      forecast,
      debtComparison,
      compoundData: null,
      debts,
      presetName: 'Test'
    });

    const debtItem = result.items.find(i => i.key === 'debt');
    assert.ok(debtItem, 'debt item exists');
    assert.ok(debtComparison.comparison.interestSavedWithAvalanche > 0,
      'avalanche saves interest');
    assert.match(debtItem.value, /saved|\$/, 'debt value shows savings amount');
    assert.ok(debtItem.tone === 'success' || debtItem.tone === 'info',
      `debt tone is success or info, got ${debtItem.tone}`);
  });

  test('shows unpayable warning when debts cannot be paid off', () => {
    const debts = [
      { name: 'Runaway Card', balance: 10000, apr: 24, minPayment: 50 }
    ];
    const debtComparison = comparePayoffStrategies(debts, 0);
    const preset = getPreset('young-professional');
    const detection = runFullDetection(preset.transactions);
    const forecast = forecastCashFlow(preset.transactions, { startingBalance: 5000 });

    const result = computeTakeaway({
      detection,
      forecast,
      debtComparison,
      compoundData: null,
      debts,
      presetName: 'Test'
    });

    const debtItem = result.items.find(i => i.key === 'debt');
    assert.ok(debtItem, 'debt item exists');
    assert.equal(debtComparison.comparison.unpayable, true, 'scenario is unpayable');
    assert.equal(debtItem.tone, 'danger', 'unpayable yields danger tone');
    assert.match(debtItem.value, /unpayable/i, 'debt value says unpayable');
  });

  test('shows surplus investment projection when debt-free with leaks', () => {
    const preset = getPreset('young-professional');
    const detection = runFullDetection(preset.transactions);
    const forecast = forecastCashFlow(preset.transactions, { startingBalance: 5000 });
    const monthlyLeak = Math.round((detection.summary.annualRecurringSavings / 12) * 100) / 100;

    const compoundData = {
      leakImpact: calculateLeakRedirectImpact({
        monthlyLeakAmount: monthlyLeak,
        baseMonthlyContribution: 200,
        years: 10,
        annualRate: 7,
        inflationRate: 2.5,
        currentSavings: 5000
      })
    };

    const result = computeTakeaway({
      detection,
      forecast,
      debtComparison: comparePayoffStrategies([], 0),
      compoundData,
      debts: [],
      presetName: 'Test'
    });

    const debtItem = result.items.find(i => i.key === 'debt');
    assert.ok(debtItem, 'debt item exists');
    assert.ok(monthlyLeak > 0, 'preset has monthly leak');
    assert.equal(debtItem.label, 'Surplus Investment Projection',
      'debt-free with leaks shows surplus projection');
    assert.match(debtItem.value, /\$/, 'surplus value has dollar amount');
    assert.equal(debtItem.tone, 'success', 'surplus projection is success tone');
  });
});

describe('computeTakeaway: edge cases', () => {
  test('handles null detection gracefully', () => {
    const result = computeTakeaway({
      detection: null,
      forecast: null,
      debtComparison: null,
      compoundData: null,
      debts: [],
      presetName: 'Empty'
    });

    assert.ok(typeof result.headline === 'string');
    assert.ok(Array.isArray(result.items));
  });

  test('handles undefined fields gracefully', () => {
    const result = computeTakeaway({});
    assert.ok(typeof result.headline === 'string');
    assert.ok(['danger', 'warning', 'success', 'info'].includes(result.tone));
  });

  test('reconciles monthly and annual leak totals when annual fees are present', () => {
    const detection = {
      summary: {
        monthlyRecurringSavings: 15.99,
        annualRecurringSavings: 311.88, // 15.99*12 + $120 annual fee => $25.99/mo
        oneTimeRecoverableSavings: 0,
        totalPriceHikes: 0,
        totalSubscriptions: 1
      }
    };
    const monthlyLeak = Math.round((detection.summary.annualRecurringSavings / 12) * 100) / 100;
    const compoundData = {
      leakImpact: calculateLeakRedirectImpact({
        monthlyLeakAmount: monthlyLeak,
        baseMonthlyContribution: 200,
        years: 10,
        annualRate: 7,
        inflationRate: 2.5,
        currentSavings: 0
      })
    };

    const result = computeTakeaway({
      detection,
      forecast: null,
      debtComparison: null,
      compoundData,
      debts: [],
      presetName: 'Annual Fee Test'
    });

    const leaksItem = result.items.find(i => i.key === 'leaks');
    const surplusItem = result.items.find(i => i.key === 'debt');
    assert.equal(leaksItem.value, '$25.99/mo');
    assert.match(leaksItem.detail, /\$25\.99\/mo \(\$311\.88\/yr\)/);
    assert.match(surplusItem.detail, /Redirecting \$25\.99\/mo/);
  });

  test('guards non-finite numbers and missing emergencyRunwayMonths without NaN', () => {
    const result = computeTakeaway({
      detection: { summary: { annualRecurringSavings: Number.NaN } },
      forecast: { startingBalance: 1000, endingBalance: 1500, minBalance: 900, minBalanceMonthName: 'Feb' },
      debtComparison: {
        comparison: {
          unpayable: false,
          recommendedStrategy: 'avalanche',
          interestSavedWithAvalanche: 120,
          monthsSavedWithAvalanche: -2
        }
      },
      compoundData: null,
      debts: [{ name: 'Card', balance: 1000, apr: 20, minPayment: 40 }],
      presetName: 'Guard Test'
    });

    const allText = [result.headline, ...result.items.map(i => `${i.label} ${i.value} ${i.detail}`)].join(' ');
    assert.ok(!allText.includes('NaN'), `must never output NaN: ${allText}`);
    const debtItem = result.items.find(i => i.key === 'debt');
    assert.ok(!debtItem.detail.includes('sooner'), 'must not attribute negative monthsSaved to winner');
  });

  test('app.js re-renders verdict banner after debt and goal edits', () => {
    const appSrc = fs.readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
    const calls = appSrc.match(/renderVerdictBanner\(\)/g) || [];
    assert.ok(calls.length >= 5, `expected renderVerdictBanner() in runAnalysis + debt/goal handlers, found ${calls.length}`);
  });

  test('no em dashes or en dashes in any output text', () => {
    for (const preset of listPresets()) {
      const input = buildInput(preset.id);
      const result = computeTakeaway(input);

      const allText = [result.headline, ...result.items.map(i => `${i.label} ${i.value} ${i.detail}`)].join(' ');
      assert.ok(!/[\u2013\u2014]/.test(allText),
        `no em/en dashes in output for ${preset.name}`);
    }
  });
});
