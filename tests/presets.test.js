import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  seededRandom,
  generateHighSchoolSaver,
  generateCollegeStudent,
  generateYoungProfessional,
  generateFamilyHousehold,
  getPreset,
  listPresets,
  PRESETS
} from '../js/engine/presets.js';

describe('seededRandom', () => {
  test('returns deterministic sequence for same seed', () => {
    const rng1 = seededRandom(42);
    const rng2 = seededRandom(42);
    for (let i = 0; i < 10; i++) {
      assert.equal(rng1(), rng2());
    }
  });

  test('returns different sequence for different seeds', () => {
    const rng1 = seededRandom(42);
    const rng2 = seededRandom(43);
    const vals1 = Array.from({ length: 5 }, () => rng1());
    const vals2 = Array.from({ length: 5 }, () => rng2());
    assert.notDeepEqual(vals1, vals2);
  });

  test('returns values in [0, 1)', () => {
    const rng = seededRandom(12345);
    for (let i = 0; i < 100; i++) {
      const v = rng();
      assert.ok(v >= 0 && v < 1, `Value ${v} out of range`);
    }
  });

  test('seed 0 works', () => {
    const rng = seededRandom(0);
    const v = rng();
    assert.ok(v >= 0 && v < 1);
  });
});

describe('generateHighSchoolSaver', () => {
  const txns = generateHighSchoolSaver();

  test('returns non-empty array', () => {
    assert.ok(txns.length > 0);
  });

  test('all transactions have required fields', () => {
    for (const t of txns) {
      assert.ok(t.date instanceof Date);
      assert.ok(typeof t.dateStr === 'string');
      assert.ok(typeof t.description === 'string');
      assert.ok(typeof t.amount === 'number');
      assert.ok(typeof t.category === 'string');
      assert.ok(typeof t.type === 'string');
    }
  });

  test('transactions are sorted by date ascending', () => {
    for (let i = 1; i < txns.length; i++) {
      assert.ok(txns[i].date >= txns[i - 1].date);
    }
  });

  test('spans approximately 6 months', () => {
    const dates = txns.map(t => t.date);
    const min = new Date(Math.min(...dates));
    const max = new Date(Math.max(...dates));
    const months = (max.getFullYear() - min.getFullYear()) * 12 + (max.getMonth() - min.getMonth());
    assert.ok(months >= 5 && months <= 6, `Expected ~6 months, got ${months}`);
  });

  test('has income transactions', () => {
    const income = txns.filter(t => t.amount > 0);
    assert.ok(income.length > 0);
  });

  test('has subscription transactions', () => {
    const subs = txns.filter(t => t.category === 'Subscription');
    assert.ok(subs.length > 0);
  });

  test('is deterministic (same output on re-run)', () => {
    const txns2 = generateHighSchoolSaver();
    assert.equal(txns.length, txns2.length);
    for (let i = 0; i < txns.length; i++) {
      assert.equal(txns[i].dateStr, txns2[i].dateStr);
      assert.equal(txns[i].amount, txns2[i].amount);
      assert.equal(txns[i].description, txns2[i].description);
    }
  });

  test('has a duplicate charge in month 3', () => {
    const gems = txns.filter(t => t.description === 'MobileGame Gems Pack');
    // Should have 7 total (6 months + 1 duplicate)
    assert.equal(gems.length, 7);
  });

  test('streaming price increases after month 3', () => {
    const stream = txns.filter(t => t.description === 'StreamTube Monthly');
    const prices = stream.map(t => Math.abs(t.amount));
    assert.ok(prices[0] < prices[prices.length - 1], 'Price should increase');
  });
});

describe('generateCollegeStudent', () => {
  const txns = generateCollegeStudent();

  test('returns non-empty array', () => {
    assert.ok(txns.length > 0);
  });

  test('has rent transactions', () => {
    const rent = txns.filter(t => t.category === 'Rent/Mortgage');
    assert.ok(rent.length >= 6);
  });

  test('has financial aid disbursements', () => {
    const aid = txns.filter(t => t.description.includes('Financial Aid'));
    assert.equal(aid.length, 2);
  });

  test('music subscription price increases', () => {
    const music = txns.filter(t => t.description === 'SoundWave Student Plan');
    const prices = [...new Set(music.map(t => Math.abs(t.amount)))];
    assert.ok(prices.length >= 2, 'Should have at least 2 distinct prices');
    assert.ok(prices[0] < prices[prices.length - 1]);
  });

  test('video subscription price increases', () => {
    const video = txns.filter(t => t.description === 'StreamFlix Standard');
    const prices = [...new Set(video.map(t => Math.abs(t.amount)))];
    assert.ok(prices.length >= 2);
  });

  test('has a late fee', () => {
    const fees = txns.filter(t => t.category === 'Fees');
    assert.ok(fees.length > 0);
  });

  test('is deterministic', () => {
    const txns2 = generateCollegeStudent();
    assert.equal(txns.length, txns2.length);
    assert.equal(txns[0].dateStr, txns2[0].dateStr);
    assert.equal(txns[0].amount, txns2[0].amount);
  });

  test('all amounts are rounded to 2 decimal places', () => {
    for (const t of txns) {
      const rounded = Math.round(t.amount * 100) / 100;
      assert.equal(t.amount, rounded);
    }
  });
});

describe('generateYoungProfessional', () => {
  const txns = generateYoungProfessional();

  test('returns non-empty array', () => {
    assert.ok(txns.length > 0);
  });

  test('has high income', () => {
    const income = txns.filter(t => t.amount > 0);
    const totalIncome = income.reduce((s, t) => s + t.amount, 0);
    assert.ok(totalIncome > 20000, 'Should have significant income over 6 months');
  });

  test('has multiple subscriptions', () => {
    const subs = txns.filter(t => t.category === 'Subscription');
    const merchants = new Set(subs.map(t => t.description));
    assert.ok(merchants.size >= 5, 'Should have at least 5 distinct subscriptions');
  });

  test('StreamFlix has multiple price hikes', () => {
    const stream = txns.filter(t => t.description === 'StreamFlix Premium 4K');
    const prices = [...new Set(stream.map(t => Math.abs(t.amount)))];
    assert.ok(prices.length >= 3, 'Should have at least 3 price points');
  });

  test('CloudBox has multiple price hikes', () => {
    const cloud = txns.filter(t => t.description === 'CloudBox Storage 2TB');
    const prices = [...new Set(cloud.map(t => Math.abs(t.amount)))];
    assert.ok(prices.length >= 3, 'Should have at least 3 price points');
  });

  test('has duplicate DesignPro charge', () => {
    const design = txns.filter(t => t.description === 'DesignPro Creative Suite');
    assert.equal(design.length, 7); // 6 months + 1 duplicate
  });

  test('has ATM fee leaks', () => {
    const atmFees = txns.filter(t => t.description.includes('ATM'));
    assert.ok(atmFees.length > 0);
  });

  test('has annual credit card fee', () => {
    const annual = txns.filter(t => t.description.includes('Annual Fee'));
    assert.equal(annual.length, 1);
  });

  test('is deterministic', () => {
    const txns2 = generateYoungProfessional();
    assert.equal(txns.length, txns2.length);
    for (let i = 0; i < Math.min(10, txns.length); i++) {
      assert.equal(txns[i].dateStr, txns2[i].dateStr);
      assert.equal(txns[i].amount, txns2[i].amount);
    }
  });
});

describe('generateFamilyHousehold', () => {
  const txns = generateFamilyHousehold();

  test('returns non-empty array', () => {
    assert.ok(txns.length > 0);
  });

  test('has dual income', () => {
    const income = txns.filter(t => t.amount > 0);
    const descriptions = new Set(income.map(t => t.description));
    assert.ok(descriptions.size >= 2, 'Should have at least 2 income sources');
  });

  test('has mortgage payment', () => {
    const mortgage = txns.filter(t => t.description.includes('Mortgage'));
    assert.ok(mortgage.length >= 6);
  });

  test('has many subscriptions', () => {
    const subs = txns.filter(t => t.category === 'Subscription');
    const merchants = new Set(subs.map(t => t.description));
    assert.ok(merchants.size >= 7, 'Family should have many subscriptions');
  });

  test('meal kit price increases', () => {
    const meal = txns.filter(t => t.description === 'HomeChef Weekly Meal Kit');
    const prices = [...new Set(meal.map(t => Math.abs(t.amount)))];
    assert.ok(prices.length >= 2);
    assert.ok(prices[0] < prices[prices.length - 1]);
  });

  test('cloud storage price increases', () => {
    const cloud = txns.filter(t => t.description === 'CloudBox Family Vault 5TB');
    const prices = [...new Set(cloud.map(t => Math.abs(t.amount)))];
    assert.ok(prices.length >= 2);
  });

  test('has duplicate StreamFlix charge', () => {
    const stream = txns.filter(t => t.description === 'StreamFlix Family Plan');
    assert.equal(stream.length, 7); // 6 months + 1 duplicate
  });

  test('has insurance payments', () => {
    const insurance = txns.filter(t => t.category === 'Insurance');
    assert.ok(insurance.length > 0);
  });

  test('has kids activity expenses', () => {
    const kids = txns.filter(t => t.description.includes('Soccer') || t.description.includes('Piano'));
    assert.ok(kids.length > 0);
  });

  test('is deterministic', () => {
    const txns2 = generateFamilyHousehold();
    assert.equal(txns.length, txns2.length);
    assert.equal(txns[0].dateStr, txns2[0].dateStr);
  });
});

describe('getPreset', () => {
  test('returns preset data for valid ID', () => {
    const result = getPreset('high-school-saver');
    assert.ok(result !== null);
    assert.ok(Array.isArray(result.transactions));
    assert.equal(result.info.id, 'high-school-saver');
    assert.equal(result.info.name, 'High-School Saver');
  });

  test('returns null for invalid ID', () => {
    assert.equal(getPreset('nonexistent'), null);
  });

  test('works for all four presets', () => {
    for (const id of ['high-school-saver', 'college-student', 'young-professional', 'family-household']) {
      const result = getPreset(id);
      assert.ok(result !== null, `Preset ${id} should exist`);
      assert.ok(result.transactions.length > 0);
    }
  });
});

describe('listPresets', () => {
  const presets = listPresets();

  test('returns 4 presets', () => {
    assert.equal(presets.length, 4);
  });

  test('each preset has required metadata', () => {
    for (const p of presets) {
      assert.ok(typeof p.id === 'string');
      assert.ok(typeof p.name === 'string');
      assert.ok(typeof p.description === 'string');
      assert.ok(typeof p.icon === 'string');
    }
  });

  test('preset IDs are unique', () => {
    const ids = presets.map(p => p.id);
    assert.equal(new Set(ids).size, ids.length);
  });
});

describe('PRESETS export', () => {
  test('has all four expected keys', () => {
    assert.ok('high-school-saver' in PRESETS);
    assert.ok('college-student' in PRESETS);
    assert.ok('young-professional' in PRESETS);
    assert.ok('family-household' in PRESETS);
  });

  test('each preset has a generate function', () => {
    for (const key of Object.keys(PRESETS)) {
      assert.equal(typeof PRESETS[key].generate, 'function');
    }
  });
});

// ---------- Regression tests for audit fixes ----------

describe('Preset starting balances and debts (audit fix)', () => {
  test('each preset has a startingBalance', () => {
    for (const id of ['high-school-saver', 'college-student', 'young-professional', 'family-household']) {
      const preset = getPreset(id);
      assert.ok(typeof preset.startingBalance === 'number', `${id} should have a startingBalance`);
      assert.ok(preset.startingBalance >= 0, `${id} startingBalance should be non-negative`);
    }
  });

  test('each preset has a debts array', () => {
    for (const id of ['high-school-saver', 'college-student', 'young-professional', 'family-household']) {
      const preset = getPreset(id);
      assert.ok(Array.isArray(preset.debts), `${id} should have a debts array`);
    }
  });

  test('High-School Saver has $0 debt (not $22,900)', () => {
    const preset = getPreset('high-school-saver');
    assert.equal(preset.debts.length, 0, 'High-school saver should have no debts');
  });

  test('High-School Saver has a small realistic starting balance', () => {
    const preset = getPreset('high-school-saver');
    assert.ok(preset.startingBalance < 2000, 'High-school saver should have a modest balance');
    assert.ok(preset.startingBalance > 0, 'High-school saver should have some savings');
  });

  test('Young Professional debts: highest APR is NOT the smallest balance', () => {
    const preset = getPreset('young-professional');
    assert.ok(preset.debts.length >= 2, 'Should have multiple debts');
    // Find the highest APR debt and the smallest balance debt
    const sortedByApr = [...preset.debts].sort((a, b) => b.apr - a.apr);
    const sortedByBalance = [...preset.debts].sort((a, b) => a.balance - b.balance);
    const highestApr = sortedByApr[0];
    const smallestBalance = sortedByBalance[0];
    // They should be different debts for Avalanche to genuinely save
    assert.notEqual(highestApr.name, smallestBalance.name,
      'Highest APR debt should NOT be the smallest balance (so Avalanche saves money)');
    // Highest APR should be significantly higher than smallest balance APR
    assert.ok(highestApr.apr > smallestBalance.apr + 10,
      'APR spread should be significant for meaningful Avalanche savings');
  });

  test('Family Household debts: highest APR is NOT the smallest balance', () => {
    const preset = getPreset('family-household');
    assert.ok(preset.debts.length >= 2, 'Should have multiple debts');
    const sortedByApr = [...preset.debts].sort((a, b) => b.apr - a.apr);
    const sortedByBalance = [...preset.debts].sort((a, b) => a.balance - b.balance);
    const highestApr = sortedByApr[0];
    const smallestBalance = sortedByBalance[0];
    assert.notEqual(highestApr.name, smallestBalance.name);
    assert.ok(highestApr.apr > smallestBalance.apr + 10,
      'APR spread should be significant for meaningful Avalanche savings');
  });

  test('getPreset returns copy of debts (not shared reference)', () => {
    const p1 = getPreset('young-professional');
    const p2 = getPreset('young-professional');
    assert.notEqual(p1.debts, p2.debts, 'Each call should return a fresh debts array');
    assert.deepEqual(p1.debts, p2.debts, 'But the contents should be identical');
  });
});
