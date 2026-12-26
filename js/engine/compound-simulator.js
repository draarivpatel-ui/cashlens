/**
 * CashLens Real-Return Compound Goal Simulator
 * Models savings goals under inflation, HYSA vs index-fund expected returns,
 * and deterministic seeded quantile bands (P10 / P50 / P90).
 * Fully deterministic. Zero external dependencies.
 */

/**
 * Seeded pseudo-random number generator (mulberry32).
 * Same implementation as presets.js for consistency.
 * @param {number} seed
 * @returns {() => number}
 */
export function seededRandom(seed) {
  let a = seed >>> 0;
  return function() {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Box-Muller transform to generate a normal distribution sample.
 * @param {() => number} rng - Uniform random source
 * @returns {number} Standard normal sample
 */
export function normalSample(rng) {
  let u = 0;
  let v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
}

/**
 * Calculate compound growth with monthly contributions.
 * @param {object} params
 * @param {number} params.principal - Starting amount
 * @param {number} params.monthlyContribution - Monthly addition
 * @param {number} params.annualRate - Annual interest rate (percent, e.g. 7 for 7%)
 * @param {number} params.years - Number of years
 * @param {number} params.inflationRate - Annual inflation rate (percent, default 0)
 * @returns {object} Growth results
 */
export function calculateCompoundGrowth(params) {
  const {
    principal = 0,
    monthlyContribution = 0,
    annualRate = 7,
    years = 10,
    inflationRate = 0
  } = params;

  const monthlyRate = annualRate / 100 / 12;
  const safeYears = Math.max(0, Math.floor(years));
  const months = safeYears * 12;
  const inflationFactor = 1 + inflationRate / 100;

  let balance = principal;
  let realContributions = principal;
  const yearlySnapshots = [];

  for (let m = 1; m <= months; m++) {
    balance = balance * (1 + monthlyRate) + monthlyContribution;
    realContributions += monthlyContribution / Math.pow(inflationFactor, m / 12);

    if (m % 12 === 0) {
      const year = m / 12;
      const nominalBalance = balance;
      const realBalance = balance / Math.pow(inflationFactor, year);
      const totalContributions = principal + monthlyContribution * m;
      const growth = nominalBalance - totalContributions;

      yearlySnapshots.push({
        year,
        nominalBalance: Math.round(nominalBalance * 100) / 100,
        realBalance: Math.round(realBalance * 100) / 100,
        totalContributions: Math.round(totalContributions * 100) / 100,
        realContributions: Math.round(realContributions * 100) / 100,
        growth: Math.round(growth * 100) / 100,
        realGrowth: Math.round((realBalance - realContributions) * 100) / 100
      });
    }
  }

  const finalNominal = balance;
  const finalReal = balance / Math.pow(inflationFactor, safeYears);
  const totalContributions = principal + monthlyContribution * months;

  return {
    finalNominal: Math.round(finalNominal * 100) / 100,
    finalReal: Math.round(finalReal * 100) / 100,
    totalContributions: Math.round(totalContributions * 100) / 100,
    realContributions: Math.round(realContributions * 100) / 100,
    nominalGrowth: Math.round((finalNominal - totalContributions) * 100) / 100,
    realGrowth: Math.round((finalReal - realContributions) * 100) / 100,
    inflationImpact: Math.round((finalNominal - finalReal) * 100) / 100,
    yearlySnapshots,
    effectiveAnnualRate: annualRate,
    inflationRate
  };
}

/**
 * Generate deterministic quantile bands using seeded Monte Carlo simulation.
 * Uses geometric Brownian motion approximation for monthly returns.
 *
 * @param {object} params
 * @param {number} params.principal - Starting amount
 * @param {number} params.monthlyContribution - Monthly addition
 * @param {number} params.expectedAnnualReturn - Expected annual return (percent)
 * @param {number} params.volatility - Annual volatility (percent, e.g. 15 for index funds)
 * @param {number} params.years - Number of years
 * @param {number} params.inflationRate - Annual inflation rate (percent)
 * @param {number} params.seed - Random seed for determinism
 * @param {number} params.simulations - Number of Monte Carlo simulations (default 500)
 * @returns {object} Quantile band results
 */
export function generateQuantileBands(params) {
  const {
    principal = 0,
    monthlyContribution = 0,
    expectedAnnualReturn = 7,
    volatility = 15,
    years = 10,
    inflationRate = 2.5,
    seed = 12345,
    simulations = 500
  } = params;

  const safeYears = Math.max(0, Math.floor(years));
  const months = safeYears * 12;
  const mu = expectedAnnualReturn / 100;
  const sigma = Math.max(0, volatility / 100);
  const drift = (mu - 0.5 * sigma * sigma) / 12;
  const volStep = sigma / Math.sqrt(12);

  const rng = seededRandom(seed);
  const results = [];

  for (let sim = 0; sim < simulations; sim++) {
    let balance = principal;
    const snapshot = [];

    for (let m = 1; m <= months; m++) {
      // Exact log-normal geometric Brownian motion step
      const z = normalSample(rng);
      balance = balance * Math.exp(drift + volStep * z) + monthlyContribution;

      if (m % 12 === 0) {
        snapshot.push(balance);
      }
    }

    results.push({
      finalBalance: balance,
      yearlyBalances: snapshot
    });
  }

  // Sort by final balance for percentile calculation
  results.sort((a, b) => a.finalBalance - b.finalBalance);

  // Calculate percentiles at each year
  const yearlyBands = [];
  for (let y = 0; y < safeYears; y++) {
    const values = results.map(r => r.yearlyBalances[y]).sort((a, b) => a - b);
    const p10 = percentile(values, 10);
    const p50 = percentile(values, 50);
    const p90 = percentile(values, 90);

    const year = y + 1;
    const deflator = Math.pow(1 + inflationRate / 100, year);

    yearlyBands.push({
      year,
      p10: Math.round(p10 * 100) / 100,
      p50: Math.round(p50 * 100) / 100,
      p90: Math.round(p90 * 100) / 100,
      p10Real: Math.round((p10 / deflator) * 100) / 100,
      p50Real: Math.round((p50 / deflator) * 100) / 100,
      p90Real: Math.round((p90 / deflator) * 100) / 100
    });
  }

  const finalValues = results.map(r => r.finalBalance).sort((a, b) => a - b);
  const finalDeflator = Math.pow(1 + inflationRate / 100, safeYears);

  return {
    yearlyBands,
    finalP10: Math.round(percentile(finalValues, 10) * 100) / 100,
    finalP50: Math.round(percentile(finalValues, 50) * 100) / 100,
    finalP90: Math.round(percentile(finalValues, 90) * 100) / 100,
    finalP10Real: Math.round((percentile(finalValues, 10) / finalDeflator) * 100) / 100,
    finalP50Real: Math.round((percentile(finalValues, 50) / finalDeflator) * 100) / 100,
    finalP90Real: Math.round((percentile(finalValues, 90) / finalDeflator) * 100) / 100,
    simulations,
    seed,
    expectedAnnualReturn,
    volatility,
    inflationRate,
    years: safeYears
  };
}

/**
 * Calculate percentile from sorted array.
 * @param {number[]} sorted - Sorted array of numbers
 * @param {number} p - Percentile (0-100)
 * @returns {number}
 */
export function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0];
  const index = (p / 100) * (sorted.length - 1);
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  const weight = index - lower;
  return sorted[lower] * (1 - weight) + sorted[upper] * weight;
}

/**
 * Compare HYSA vs Index Fund scenarios.
 * @param {object} params
 * @param {number} params.principal
 * @param {number} params.monthlyContribution
 * @param {number} params.years
 * @param {number} params.inflationRate
 * @param {number} params.hysaRate - HYSA annual rate (default 4.5)
 * @param {number} params.indexReturn - Index fund expected return (default 7)
 * @param {number} params.indexVolatility - Index fund volatility (default 15)
 * @param {number} params.seed
 * @returns {object} Comparison results
 */
export function compareSavingsVehicles(params) {
  const {
    principal = 0,
    monthlyContribution = 0,
    years = 10,
    inflationRate = 2.5,
    hysaRate = 4.5,
    indexReturn = 7,
    indexVolatility = 15,
    seed = 12345
  } = params;

  const hysa = calculateCompoundGrowth({
    principal,
    monthlyContribution,
    annualRate: hysaRate,
    years,
    inflationRate
  });

  const indexDeterministic = calculateCompoundGrowth({
    principal,
    monthlyContribution,
    annualRate: indexReturn,
    years,
    inflationRate
  });

  const indexBands = generateQuantileBands({
    principal,
    monthlyContribution,
    expectedAnnualReturn: indexReturn,
    volatility: indexVolatility,
    years,
    inflationRate,
    seed
  });

  const hysaBands = generateQuantileBands({
    principal,
    monthlyContribution,
    expectedAnnualReturn: hysaRate,
    volatility: 0.5, // HYSA is very low volatility
    years,
    inflationRate,
    seed: seed + 1
  });

  return {
    hysa: {
      ...hysa,
      bands: hysaBands,
      rate: hysaRate
    },
    index: {
      ...indexDeterministic,
      bands: indexBands,
      rate: indexReturn,
      volatility: indexVolatility
    },
    comparison: {
      nominalDifference: Math.round((indexDeterministic.finalNominal - hysa.finalNominal) * 100) / 100,
      realDifference: Math.round((indexDeterministic.finalReal - hysa.finalReal) * 100) / 100,
      indexP10vsHysaP50: Math.round((indexBands.finalP10 - hysa.finalNominal) * 100) / 100,
      yearsToDouble: {
        hysa: hysaRate > 0 ? Math.round((Math.log(2) / Math.log(1 + hysaRate / 100)) * 10) / 10 : null,
        index: indexReturn > 0 ? Math.round((Math.log(2) / Math.log(1 + indexReturn / 100)) * 10) / 10 : null
      }
    }
  };
}

/**
 * Calculate the impact of redirecting subscription savings into compound growth.
 * @param {object} params
 * @param {number} params.monthlyLeakAmount - Monthly amount recovered from leaks
 * @param {number} params.years - Investment horizon
 * @param {number} params.annualRate - Expected annual return
 * @param {number} params.inflationRate - Inflation rate
 * @param {number} params.currentSavings - Existing savings (principal)
 * @returns {object} Impact analysis
 */
export function calculateLeakRedirectImpact(params) {
  const {
    monthlyLeakAmount = 0,
    baseMonthlyContribution = 0,
    years = 10,
    annualRate = 7,
    inflationRate = 2.5,
    currentSavings = 0
  } = params;

  const withoutRedirect = calculateCompoundGrowth({
    principal: currentSavings,
    monthlyContribution: baseMonthlyContribution,
    annualRate,
    years,
    inflationRate
  });

  const withRedirect = calculateCompoundGrowth({
    principal: currentSavings,
    monthlyContribution: baseMonthlyContribution + monthlyLeakAmount,
    annualRate,
    years,
    inflationRate
  });

  const totalLeakRedirected = monthlyLeakAmount * 12 * years;
  const additionalGrowth = withRedirect.finalNominal - withoutRedirect.finalNominal;
  const additionalRealGrowth = withRedirect.finalReal - withoutRedirect.finalReal;

  return {
    monthlyLeakAmount,
    baseMonthlyContribution,
    totalLeakRedirected: Math.round(totalLeakRedirected * 100) / 100,
    withoutRedirect: {
      finalNominal: withoutRedirect.finalNominal,
      finalReal: withoutRedirect.finalReal
    },
    withRedirect: {
      finalNominal: withRedirect.finalNominal,
      finalReal: withRedirect.finalReal
    },
    additionalNominal: Math.round(additionalGrowth * 100) / 100,
    additionalReal: Math.round(additionalRealGrowth * 100) / 100,
    growthMultiple: totalLeakRedirected > 0
      ? Math.round((additionalGrowth / totalLeakRedirected) * 100) / 100
      : 0,
    yearlyBreakdown: withRedirect.yearlySnapshots.map((snap, i) => {
      const withoutSnap = withoutRedirect.yearlySnapshots[i];
      return {
        year: snap.year,
        withRedirect: snap.nominalBalance,
        withoutRedirect: withoutSnap?.nominalBalance || 0,
        withRedirectReal: snap.realBalance,
        withoutRedirectReal: withoutSnap?.realBalance || 0,
        difference: Math.round((snap.nominalBalance - (withoutSnap?.nominalBalance || 0)) * 100) / 100,
        differenceReal: Math.round((snap.realBalance - (withoutSnap?.realBalance || 0)) * 100) / 100
      };
    })
  };
}

/**
 * Calculate goal feasibility: months/years to reach a target amount.
 * @param {object} params
 * @param {number} params.target - Goal amount
 * @param {number} params.principal - Starting amount
 * @param {number} params.monthlyContribution - Monthly addition
 * @param {number} params.annualRate - Annual return rate
 * @param {number} params.inflationRate - Inflation (for real target adjustment)
 * @param {boolean} params.adjustForInflation - Whether target grows with inflation
 * @returns {object} Goal feasibility results
 */
export function calculateGoalFeasibility(params) {
  const {
    target = 10000,
    principal = 0,
    monthlyContribution = 100,
    annualRate = 7,
    inflationRate = 2.5,
    adjustForInflation = true
  } = params;

  const monthlyRate = annualRate / 100 / 12;
  let balance = principal;
  let month = 0;
  const maxMonths = 1200; // 100 years cap

  while (month < maxMonths) {
    month++;
    balance = balance * (1 + monthlyRate) + monthlyContribution;

    const effectiveTarget = adjustForInflation
      ? target * Math.pow(1 + inflationRate / 100, month / 12)
      : target;

    if (balance >= effectiveTarget) {
      const years = month / 12;
      const realBalance = balance / Math.pow(1 + inflationRate / 100, years);
      return {
        achievable: true,
        monthsToGoal: month,
        yearsToGoal: Math.round(years * 10) / 10,
        finalNominal: Math.round(balance * 100) / 100,
        finalReal: Math.round(realBalance * 100) / 100,
        targetAtGoal: Math.round(effectiveTarget * 100) / 100,
        totalContributions: Math.round((principal + monthlyContribution * month) * 100) / 100
      };
    }

    // Check if contributions can't keep up with inflation-adjusted target
    if (adjustForInflation && monthlyContribution <= 0 && balance <= principal) {
      break;
    }
  }

  return {
    achievable: false,
    monthsToGoal: null,
    yearsToGoal: null,
    finalNominal: Math.round(balance * 100) / 100,
    finalReal: Math.round((balance / Math.pow(1 + inflationRate / 100, maxMonths / 12)) * 100) / 100,
    targetAtGoal: target,
    totalContributions: Math.round((principal + monthlyContribution * maxMonths) * 100) / 100,
    message: 'Goal not reachable within 100 years at current contribution rate.'
  };
}
