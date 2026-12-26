import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  seededRandom,
  normalSample,
  calculateCompoundGrowth,
  generateQuantileBands,
  percentile,
  compareSavingsVehicles,
  calculateLeakRedirectImpact,
  calculateGoalFeasibility
} from '../js/engine/compound-simulator.js';

describe('seededRandom', () => {
  test('is deterministic for same seed', () => {
    const r1 = seededRandom(999);
    const r2 = seededRandom(999);
    for (let i = 0; i < 20; i++) {
      assert.equal(r1(), r2());
    }
  });

  test('produces values in [0, 1)', () => {
    const rng = seededRandom(42);
    for (let i = 0; i < 200; i++) {
      const v = rng();
      assert.ok(v >= 0 && v < 1);
    }
  });

  test('different seeds produce different sequences', () => {
    const r1 = seededRandom(1);
    const r2 = seededRandom(2);
    assert.notEqual(r1(), r2());
  });
});

describe('normalSample', () => {
  test('returns a finite number', () => {
    const rng = seededRandom(123);
    const v = normalSample(rng);
    assert.ok(Number.isFinite(v));
  });

  test('produces roughly normal distribution', () => {
    const rng = seededRandom(42);
    const samples = Array.from({ length: 1000 }, () => normalSample(rng));
    const mean = samples.reduce((a, b) => a + b, 0) / samples.length;
    // Mean should be close to 0
    assert.ok(Math.abs(mean) < 0.2, `Mean ${mean} too far from 0`);
  });

  test('is deterministic with seeded rng', () => {
    const r1 = seededRandom(77);
    const r2 = seededRandom(77);
    assert.equal(normalSample(r1), normalSample(r2));
  });
});

describe('percentile', () => {
  test('calculates median of odd-length array', () => {
    assert.equal(percentile([1, 2, 3, 4, 5], 50), 3);
  });

  test('calculates median of even-length array', () => {
    assert.equal(percentile([1, 2, 3, 4], 50), 2.5);
  });

  test('calculates 0th percentile', () => {
    assert.equal(percentile([5, 10, 15], 0), 5);
  });

  test('calculates 100th percentile', () => {
    assert.equal(percentile([5, 10, 15], 100), 15);
  });

  test('calculates 10th percentile', () => {
    const arr = Array.from({ length: 100 }, (_, i) => i + 1);
    const p10 = percentile(arr, 10);
    assert.ok(p10 >= 10 && p10 <= 11);
  });

  test('calculates 90th percentile', () => {
    const arr = Array.from({ length: 100 }, (_, i) => i + 1);
    const p90 = percentile(arr, 90);
    assert.ok(p90 >= 90 && p90 <= 91);
  });

  test('handles single element', () => {
    assert.equal(percentile([42], 50), 42);
  });

  test('handles empty array', () => {
    assert.equal(percentile([], 50), 0);
  });

  test('interpolates between values', () => {
    assert.equal(percentile([0, 10], 25), 2.5);
    assert.equal(percentile([0, 10], 75), 7.5);
  });
});

describe('calculateCompoundGrowth', () => {
  test('zero principal, zero contribution stays zero', () => {
    const result = calculateCompoundGrowth({ principal: 0, monthlyContribution: 0, annualRate: 7, years: 10 });
    assert.equal(result.finalNominal, 0);
  });

  test('principal only grows at annual rate', () => {
    const result = calculateCompoundGrowth({ principal: 1000, monthlyContribution: 0, annualRate: 12, years: 1 });
    // 1000 * (1 + 0.01)^12 = 1126.83 (approx)
    assert.ok(result.finalNominal > 1120 && result.finalNominal < 1130);
  });

  test('contributions only (0% rate) sum correctly', () => {
    const result = calculateCompoundGrowth({ principal: 0, monthlyContribution: 100, annualRate: 0, years: 2 });
    assert.equal(result.finalNominal, 2400);
    assert.equal(result.totalContributions, 2400);
  });

  test('growth exceeds contributions with positive rate', () => {
    const result = calculateCompoundGrowth({ principal: 1000, monthlyContribution: 100, annualRate: 7, years: 10 });
    assert.ok(result.nominalGrowth > 0);
    assert.ok(result.finalNominal > result.totalContributions);
  });

  test('inflation reduces real value', () => {
    const result = calculateCompoundGrowth({ principal: 10000, monthlyContribution: 0, annualRate: 5, years: 10, inflationRate: 3 });
    assert.ok(result.finalReal < result.finalNominal);
    assert.ok(result.inflationImpact > 0);
  });

  test('zero inflation means real equals nominal', () => {
    const result = calculateCompoundGrowth({ principal: 1000, monthlyContribution: 100, annualRate: 7, years: 5, inflationRate: 0 });
    assert.equal(result.finalReal, result.finalNominal);
  });

  test('produces yearly snapshots', () => {
    const result = calculateCompoundGrowth({ principal: 1000, monthlyContribution: 100, annualRate: 7, years: 5 });
    assert.equal(result.yearlySnapshots.length, 5);
    for (const snap of result.yearlySnapshots) {
      assert.ok(typeof snap.year === 'number');
      assert.ok(typeof snap.nominalBalance === 'number');
      assert.ok(typeof snap.realBalance === 'number');
      assert.ok(typeof snap.totalContributions === 'number');
      assert.ok(typeof snap.growth === 'number');
    }
  });

  test('yearly snapshots are monotonically increasing with positive rate', () => {
    const result = calculateCompoundGrowth({ principal: 1000, monthlyContribution: 100, annualRate: 7, years: 10 });
    for (let i = 1; i < result.yearlySnapshots.length; i++) {
      assert.ok(result.yearlySnapshots[i].nominalBalance > result.yearlySnapshots[i - 1].nominalBalance);
    }
  });

  test('is deterministic', () => {
    const params = { principal: 5000, monthlyContribution: 200, annualRate: 7, years: 10, inflationRate: 2.5 };
    const r1 = calculateCompoundGrowth(params);
    const r2 = calculateCompoundGrowth(params);
    assert.equal(r1.finalNominal, r2.finalNominal);
    assert.equal(r1.finalReal, r2.finalReal);
  });

  test('higher rate yields higher final balance', () => {
    const low = calculateCompoundGrowth({ principal: 1000, monthlyContribution: 100, annualRate: 3, years: 10 });
    const high = calculateCompoundGrowth({ principal: 1000, monthlyContribution: 100, annualRate: 10, years: 10 });
    assert.ok(high.finalNominal > low.finalNominal);
  });

  test('longer horizon yields higher final balance', () => {
    const short = calculateCompoundGrowth({ principal: 1000, monthlyContribution: 100, annualRate: 7, years: 5 });
    const long = calculateCompoundGrowth({ principal: 1000, monthlyContribution: 100, annualRate: 7, years: 20 });
    assert.ok(long.finalNominal > short.finalNominal);
  });

  test('real growth can be negative with high inflation', () => {
    const result = calculateCompoundGrowth({ principal: 1000, monthlyContribution: 0, annualRate: 1, years: 10, inflationRate: 5 });
    assert.ok(result.realGrowth < 0);
  });
});

describe('generateQuantileBands', () => {
  const baseParams = {
    principal: 10000,
    monthlyContribution: 200,
    expectedAnnualReturn: 7,
    volatility: 15,
    years: 10,
    inflationRate: 2.5,
    seed: 12345,
    simulations: 200
  };

  test('returns yearly bands for each year', () => {
    const result = generateQuantileBands(baseParams);
    assert.equal(result.yearlyBands.length, 10);
  });

  test('each band has P10, P50, P90', () => {
    const result = generateQuantileBands(baseParams);
    for (const band of result.yearlyBands) {
      assert.ok(typeof band.p10 === 'number');
      assert.ok(typeof band.p50 === 'number');
      assert.ok(typeof band.p90 === 'number');
      assert.ok(typeof band.p10Real === 'number');
      assert.ok(typeof band.p50Real === 'number');
      assert.ok(typeof band.p90Real === 'number');
    }
  });

  test('P10 <= P50 <= P90 for all years', () => {
    const result = generateQuantileBands(baseParams);
    for (const band of result.yearlyBands) {
      assert.ok(band.p10 <= band.p50, `Year ${band.year}: P10 ${band.p10} > P50 ${band.p50}`);
      assert.ok(band.p50 <= band.p90, `Year ${band.year}: P50 ${band.p50} > P90 ${band.p90}`);
    }
  });

  test('is deterministic with same seed', () => {
    const r1 = generateQuantileBands(baseParams);
    const r2 = generateQuantileBands(baseParams);
    assert.equal(r1.finalP10, r2.finalP10);
    assert.equal(r1.finalP50, r2.finalP50);
    assert.equal(r1.finalP90, r2.finalP90);
  });

  test('different seeds produce different results', () => {
    const r1 = generateQuantileBands({ ...baseParams, seed: 111 });
    const r2 = generateQuantileBands({ ...baseParams, seed: 222 });
    assert.notEqual(r1.finalP50, r2.finalP50);
  });

  test('higher volatility widens the band', () => {
    const lowVol = generateQuantileBands({ ...baseParams, volatility: 5 });
    const highVol = generateQuantileBands({ ...baseParams, volatility: 30 });
    const lowWidth = lowVol.finalP90 - lowVol.finalP10;
    const highWidth = highVol.finalP90 - highVol.finalP10;
    assert.ok(highWidth > lowWidth, 'Higher volatility should widen the band');
  });

  test('zero volatility produces tight bands', () => {
    const result = generateQuantileBands({ ...baseParams, volatility: 0 });
    const width = result.finalP90 - result.finalP10;
    assert.ok(width < result.finalP50 * 0.01, 'Band should be very tight with zero volatility');
  });

  test('real values are lower than nominal with positive inflation', () => {
    const result = generateQuantileBands(baseParams);
    assert.ok(result.finalP50Real < result.finalP50);
    assert.ok(result.finalP10Real < result.finalP10);
    assert.ok(result.finalP90Real < result.finalP90);
  });

  test('final values match last yearly band', () => {
    const result = generateQuantileBands(baseParams);
    const lastBand = result.yearlyBands[result.yearlyBands.length - 1];
    assert.equal(result.finalP10, lastBand.p10);
    assert.equal(result.finalP50, lastBand.p50);
    assert.equal(result.finalP90, lastBand.p90);
  });

  test('P50 grows over time with positive returns', () => {
    const result = generateQuantileBands(baseParams);
    for (let i = 1; i < result.yearlyBands.length; i++) {
      assert.ok(result.yearlyBands[i].p50 > result.yearlyBands[i - 1].p50);
    }
  });

  test('includes metadata', () => {
    const result = generateQuantileBands(baseParams);
    assert.equal(result.seed, 12345);
    assert.equal(result.simulations, 200);
    assert.equal(result.expectedAnnualReturn, 7);
    assert.equal(result.volatility, 15);
    assert.equal(result.years, 10);
  });
});

describe('compareSavingsVehicles', () => {
  const params = {
    principal: 5000,
    monthlyContribution: 200,
    years: 10,
    inflationRate: 2.5,
    hysaRate: 4.5,
    indexReturn: 7,
    indexVolatility: 15,
    seed: 12345
  };

  test('returns both hysa and index results', () => {
    const result = compareSavingsVehicles(params);
    assert.ok(result.hysa);
    assert.ok(result.index);
    assert.ok(result.comparison);
  });

  test('index outperforms HYSA deterministically', () => {
    const result = compareSavingsVehicles(params);
    assert.ok(result.index.finalNominal > result.hysa.finalNominal);
    assert.ok(result.comparison.nominalDifference > 0);
  });

  test('hysa has lower volatility band', () => {
    const result = compareSavingsVehicles(params);
    const hysaWidth = result.hysa.bands.finalP90 - result.hysa.bands.finalP10;
    const indexWidth = result.index.bands.finalP90 - result.index.bands.finalP10;
    assert.ok(hysaWidth < indexWidth);
  });

  test('calculates years to double', () => {
    const result = compareSavingsVehicles(params);
    assert.ok(result.comparison.yearsToDouble.hysa > 0);
    assert.ok(result.comparison.yearsToDouble.index > 0);
    assert.ok(result.comparison.yearsToDouble.index < result.comparison.yearsToDouble.hysa);
  });

  test('is deterministic', () => {
    const r1 = compareSavingsVehicles(params);
    const r2 = compareSavingsVehicles(params);
    assert.equal(r1.hysa.finalNominal, r2.hysa.finalNominal);
    assert.equal(r1.index.bands.finalP50, r2.index.bands.finalP50);
  });

  test('real difference accounts for inflation', () => {
    const result = compareSavingsVehicles(params);
    assert.ok(typeof result.comparison.realDifference === 'number');
  });
});

describe('calculateLeakRedirectImpact', () => {
  const params = {
    monthlyLeakAmount: 50,
    years: 10,
    annualRate: 7,
    inflationRate: 2.5,
    currentSavings: 5000
  };

  test('redirecting leaks increases final balance', () => {
    const result = calculateLeakRedirectImpact(params);
    assert.ok(result.withRedirect.finalNominal > result.withoutRedirect.finalNominal);
  });

  test('additional growth is positive', () => {
    const result = calculateLeakRedirectImpact(params);
    assert.ok(result.additionalNominal > 0);
  });

  test('total leak redirected is correct', () => {
    const result = calculateLeakRedirectImpact(params);
    assert.equal(result.totalLeakRedirected, 50 * 12 * 10);
  });

  test('growth multiple is greater than 1', () => {
    const result = calculateLeakRedirectImpact(params);
    assert.ok(result.growthMultiple > 1, 'Compound growth should multiply contributions');
  });

  test('zero leak amount means no difference', () => {
    const result = calculateLeakRedirectImpact({ ...params, monthlyLeakAmount: 0 });
    assert.equal(result.additionalNominal, 0);
    assert.equal(result.growthMultiple, 0);
  });

  test('provides yearly breakdown', () => {
    const result = calculateLeakRedirectImpact(params);
    assert.equal(result.yearlyBreakdown.length, 10);
    for (const year of result.yearlyBreakdown) {
      assert.ok(year.withRedirect >= year.withoutRedirect);
      assert.ok(typeof year.difference === 'number');
    }
  });

  test('is deterministic', () => {
    const r1 = calculateLeakRedirectImpact(params);
    const r2 = calculateLeakRedirectImpact(params);
    assert.equal(r1.additionalNominal, r2.additionalNominal);
  });

  test('longer horizon increases impact', () => {
    const short = calculateLeakRedirectImpact({ ...params, years: 5 });
    const long = calculateLeakRedirectImpact({ ...params, years: 20 });
    assert.ok(long.additionalNominal > short.additionalNominal);
  });
});

describe('calculateGoalFeasibility', () => {
  test('achievable goal returns months to goal', () => {
    const result = calculateGoalFeasibility({
      target: 12000,
      principal: 0,
      monthlyContribution: 500,
      annualRate: 0,
      inflationRate: 0,
      adjustForInflation: false
    });
    assert.ok(result.achievable);
    assert.equal(result.monthsToGoal, 24);
  });

  test('unachievable goal returns achievable false', () => {
    const result = calculateGoalFeasibility({
      target: 10000000,
      principal: 0,
      monthlyContribution: 10,
      annualRate: 1,
      inflationRate: 0,
      adjustForInflation: false
    });
    assert.equal(result.achievable, false);
  });

  test('existing principal reduces time to goal', () => {
    const noPrincipal = calculateGoalFeasibility({
      target: 10000, principal: 0, monthlyContribution: 200, annualRate: 5, inflationRate: 0, adjustForInflation: false
    });
    const withPrincipal = calculateGoalFeasibility({
      target: 10000, principal: 5000, monthlyContribution: 200, annualRate: 5, inflationRate: 0, adjustForInflation: false
    });
    assert.ok(withPrincipal.monthsToGoal < noPrincipal.monthsToGoal);
  });

  test('higher contribution reaches goal faster', () => {
    const low = calculateGoalFeasibility({
      target: 10000, principal: 0, monthlyContribution: 100, annualRate: 5, inflationRate: 0, adjustForInflation: false
    });
    const high = calculateGoalFeasibility({
      target: 10000, principal: 0, monthlyContribution: 500, annualRate: 5, inflationRate: 0, adjustForInflation: false
    });
    assert.ok(high.monthsToGoal < low.monthsToGoal);
  });

  test('inflation-adjusted target takes longer', () => {
    const noInflation = calculateGoalFeasibility({
      target: 50000, principal: 0, monthlyContribution: 300, annualRate: 5, inflationRate: 0, adjustForInflation: false
    });
    const withInflation = calculateGoalFeasibility({
      target: 50000, principal: 0, monthlyContribution: 300, annualRate: 5, inflationRate: 3, adjustForInflation: true
    });
    if (noInflation.achievable && withInflation.achievable) {
      assert.ok(withInflation.monthsToGoal >= noInflation.monthsToGoal);
    }
  });

  test('already at goal returns month 1', () => {
    const result = calculateGoalFeasibility({
      target: 1000, principal: 5000, monthlyContribution: 100, annualRate: 5, inflationRate: 0, adjustForInflation: false
    });
    assert.ok(result.achievable);
    assert.equal(result.monthsToGoal, 1);
  });

  test('is deterministic', () => {
    const params = { target: 25000, principal: 2000, monthlyContribution: 300, annualRate: 7, inflationRate: 2.5, adjustForInflation: true };
    const r1 = calculateGoalFeasibility(params);
    const r2 = calculateGoalFeasibility(params);
    assert.equal(r1.monthsToGoal, r2.monthsToGoal);
    assert.equal(r1.achievable, r2.achievable);
  });

  test('returns final nominal and real values', () => {
    const result = calculateGoalFeasibility({
      target: 15000, principal: 1000, monthlyContribution: 300, annualRate: 7, inflationRate: 2.5, adjustForInflation: true
    });
    assert.ok(typeof result.finalNominal === 'number');
    assert.ok(typeof result.finalReal === 'number');
  });
});

// ---------- Regression tests for Tough Judge P0/P1 fixes ----------

describe('Log-normal GBM, real contributions, 0% rate guard, and years = 0 safety', () => {
  test('log-normal GBM keeps balance strictly positive even at extreme volatility', () => {
    const result = generateQuantileBands({
      principal: 10000,
      monthlyContribution: 0,
      expectedAnnualReturn: 7,
      volatility: 80,
      years: 5,
      inflationRate: 2.5,
      seed: 12345,
      simulations: 300
    });
    assert.ok(result.finalP10 > 0, `Expected strictly positive P10 under log-normal GBM, got ${result.finalP10}`);
    assert.ok(result.finalP10 <= result.finalP50 && result.finalP50 <= result.finalP90);

    // Even at 200% volatility, log-normal GBM never goes negative
    const extreme = generateQuantileBands({
      principal: 10000,
      monthlyContribution: 0,
      expectedAnnualReturn: 7,
      volatility: 200,
      years: 5,
      inflationRate: 2.5,
      seed: 12345,
      simulations: 300
    });
    assert.ok(extreme.finalP10 >= 0, `Log-normal GBM must never go negative, got ${extreme.finalP10}`);
  });

  test('compareSavingsVehicles returns null (not Infinity) for 0% rate yearsToDouble', () => {
    const result = compareSavingsVehicles({
      principal: 5000,
      monthlyContribution: 100,
      years: 5,
      inflationRate: 2,
      hysaRate: 0,
      indexReturn: 0,
      indexVolatility: 10,
      seed: 12345
    });
    assert.equal(result.comparison.yearsToDouble.hysa, null);
    assert.equal(result.comparison.yearsToDouble.index, null);
  });

  test('realGrowth is near $0 when annualRate equals inflationRate with monthly contributions', () => {
    const result = calculateCompoundGrowth({
      principal: 5000,
      monthlyContribution: 200,
      annualRate: 3,
      years: 10,
      inflationRate: 3
    });
    // With nominal contributions this used to be deeply negative (-$3,000+);
    // with properly deflated realContributions it is close to $0 (small monthly vs annual compounding delta).
    assert.ok(Math.abs(result.realGrowth) < 150, `Expected realGrowth near $0, got ${result.realGrowth}`);
  });

  test('calculateLeakRedirectImpact includes baseMonthlyContribution and real breakdown', () => {
    const result = calculateLeakRedirectImpact({
      monthlyLeakAmount: 50,
      baseMonthlyContribution: 200,
      years: 10,
      annualRate: 7,
      inflationRate: 2.5,
      currentSavings: 5000
    });
    const baseOnly = calculateCompoundGrowth({
      principal: 5000,
      monthlyContribution: 200,
      annualRate: 7,
      years: 10,
      inflationRate: 2.5
    });
    assert.equal(result.withoutRedirect.finalNominal, baseOnly.finalNominal);
    assert.ok(result.yearlyBreakdown[0].withRedirectReal > 0);
    assert.ok(result.yearlyBreakdown[0].withoutRedirectReal > 0);
  });

  test('years = 0 does not loop infinitely and returns clean zero-horizon output', () => {
    const g = calculateCompoundGrowth({ principal: 5000, monthlyContribution: 200, annualRate: 7, years: 0, inflationRate: 2.5 });
    assert.equal(g.finalNominal, 5000);
    assert.equal(g.yearlySnapshots.length, 0);

    const b = generateQuantileBands({ principal: 5000, monthlyContribution: 200, expectedAnnualReturn: 7, volatility: 15, years: 0, seed: 12345, simulations: 20 });
    assert.equal(b.yearlyBands.length, 0);
    assert.equal(b.finalP50, 5000);
  });
});
