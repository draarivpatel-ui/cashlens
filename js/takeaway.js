/**
 * CashLens Live Financial Verdict
 * Pure helper that computes a concise, plain-English, dollar-backed headline
 * and summary directly from loaded engine outputs. No DOM, no side effects.
 * Fully deterministic. Zero external dependencies.
 */

/**
 * Format a number as USD currency string.
 * @param {number} n
 * @returns {string}
 */
function fmt(n) {
  const safe = Number.isFinite(n) ? n : 0;
  const rounded = Math.round(safe * 100) / 100;
  return rounded.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
}

/**
 * Format a number as compact USD (e.g. $1.2k, $3.4M).
 * @param {number} n
 * @returns {string}
 */
function fmtCompact(n) {
  const safe = Number.isFinite(n) ? n : 0;
  const abs = Math.abs(safe);
  const sign = safe < 0 ? '-' : '';
  if (abs >= 1000000) return `${sign}$${(abs / 1000000).toFixed(2)}M`;
  if (abs >= 10000) return `${sign}$${(abs / 1000).toFixed(1)}k`;
  return fmt(safe);
}

/**
 * Compute the live financial verdict from engine outputs.
 *
 * @param {object} input
 * @param {object|null} input.detection - Result of runFullDetection(transactions)
 * @param {object|null} input.forecast - Result of forecastCashFlow(transactions, opts)
 * @param {object|null} input.debtComparison - Result of comparePayoffStrategies(debts, extra)
 * @param {object|null} input.compoundData - Compound projections (leakImpact, goal, vehicles)
 * @param {Array}  [input.debts] - Current debt list (used to detect debt-free scenario)
 * @param {string} [input.presetName] - Display name of the active dataset
 * @returns {{
 *   headline: string,
 *   tone: 'danger'|'warning'|'success'|'info',
 *   items: Array<{ key: string, label: string, value: string, detail: string, tone: string }>
 * }}
 */
export function computeTakeaway({ detection, forecast, debtComparison, compoundData, debts = [], presetName = '' }) {
  const items = [];

  // ---------- Item 1: Subscription creep & fee leaks ----------
  // Use annualized monthly equivalent (annualRecurringSavings / 12) so /mo, /yr,
  // and compound leak-redirect projections use the exact same figure as app.js.
  const annualLeak = Number.isFinite(detection?.summary?.annualRecurringSavings)
    ? detection.summary.annualRecurringSavings
    : 0;
  const monthlyLeak = Math.round((annualLeak / 12) * 100) / 100;
  const oneTimeRecoverable = Number.isFinite(detection?.summary?.oneTimeRecoverableSavings)
    ? detection.summary.oneTimeRecoverableSavings
    : 0;
  const priceHikeCount = detection?.summary?.totalPriceHikes ?? 0;
  const subCount = detection?.summary?.totalSubscriptions ?? 0;

  if (monthlyLeak > 0 || oneTimeRecoverable > 0) {
    const parts = [];
    if (monthlyLeak > 0) {
      parts.push(`${fmt(monthlyLeak)}/mo (${fmt(annualLeak)}/yr) in recurring subscription creep and fee leaks`);
    }
    if (oneTimeRecoverable > 0) {
      parts.push(`${fmt(oneTimeRecoverable)} in one-time recoverable charges`);
    }
    if (priceHikeCount > 0) {
      parts.push(`${priceHikeCount} price hike${priceHikeCount === 1 ? '' : 's'} across ${subCount} subscription${subCount === 1 ? '' : 's'}`);
    }
    items.push({
      key: 'leaks',
      label: 'Subscription Creep & Fee Leaks',
      value: monthlyLeak > 0 ? `${fmt(monthlyLeak)}/mo` : fmt(oneTimeRecoverable),
      detail: parts.join('; ') + '.',
      tone: monthlyLeak > 50 ? 'danger' : monthlyLeak > 0 ? 'warning' : 'info'
    });
  } else {
    items.push({
      key: 'leaks',
      label: 'Subscription Creep & Fee Leaks',
      value: '$0.00/mo',
      detail: 'No recurring subscription creep or fee leaks detected in this dataset.',
      tone: 'success'
    });
  }

  // ---------- Item 2: 12-month cash-flow forecast ----------
  if (forecast) {
    const endingDelta = forecast.endingBalance - forecast.startingBalance;
    const dipsNegative = forecast.minBalance < 0;

    if (dipsNegative) {
      items.push({
        key: 'cashflow',
        label: '12-Month Cash-Flow Forecast',
        value: `${fmt(forecast.minBalance)} low`,
        detail: `Balance dips negative in ${forecast.minBalanceMonthName}, bottoming at ${fmt(forecast.minBalance)}. Cash-crunch warning: reduce expenses or build income before ${forecast.minBalanceMonthName}.`,
        tone: 'danger'
      });
    } else if (endingDelta >= 0) {
      const runwayText = Number.isFinite(forecast.emergencyRunwayMonths)
        ? ` Emergency runway: ${forecast.emergencyRunwayMonths.toFixed(1)} months.`
        : '';
      items.push({
        key: 'cashflow',
        label: '12-Month Cash-Flow Forecast',
        value: `+${fmt(endingDelta)}`,
        detail: `Projected to end the year at ${fmt(forecast.endingBalance)}, a gain of ${fmt(endingDelta)} over the starting ${fmt(forecast.startingBalance)}.${runwayText}`,
        tone: 'success'
      });
    } else {
      items.push({
        key: 'cashflow',
        label: '12-Month Cash-Flow Forecast',
        value: `${fmt(endingDelta)}`,
        detail: `Projected to end the year at ${fmt(forecast.endingBalance)}, down ${fmt(Math.abs(endingDelta))} from the starting ${fmt(forecast.startingBalance)}. Lowest point: ${fmt(forecast.minBalance)} in ${forecast.minBalanceMonthName}.`,
        tone: 'warning'
      });
    }
  }

  // ---------- Item 3: Debt payoff or surplus investment ----------
  const hasDebts = Array.isArray(debts) && debts.some(d => (d.balance ?? 0) > 0);

  if (hasDebts && debtComparison) {
    const comp = debtComparison.comparison;
    if (comp.unpayable) {
      items.push({
        key: 'debt',
        label: 'Debt Payoff Strategy',
        value: 'Unpayable',
        detail: 'Current payments do not cover accruing interest. Increase monthly payments to unlock a payoff plan.',
        tone: 'danger'
      });
    } else {
      const saved = Math.abs(comp.interestSavedWithAvalanche || 0);
      const isAvalanche = comp.recommendedStrategy === 'avalanche';
      const winner = isAvalanche ? 'Avalanche' : 'Snowball';
      const rawMonthsDiff = Number.isFinite(comp.monthsSavedWithAvalanche) ? comp.monthsSavedWithAvalanche : 0;
      const winnerMonthsSaved = isAvalanche ? rawMonthsDiff : -rawMonthsDiff;
      const detailParts = [`${winner} method recommended`];
      if (saved > 0) {
        detailParts.push(`saves ${fmt(saved)} in interest vs the alternative`);
      }
      if (winnerMonthsSaved > 0) {
        detailParts.push(`pays off ${winnerMonthsSaved} month${winnerMonthsSaved === 1 ? '' : 's'} sooner`);
      }
      items.push({
        key: 'debt',
        label: 'Debt Payoff: Avalanche vs Snowball',
        value: saved > 0 ? `${fmt(saved)} saved` : 'Same cost',
        detail: detailParts.join(', ') + '.',
        tone: saved > 0 ? 'success' : 'info'
      });
    }
  } else if (!hasDebts && compoundData?.leakImpact && monthlyLeak > 0) {
    // Debt-free: show surplus investment projection instead
    const leak = compoundData.leakImpact;
    items.push({
      key: 'debt',
      label: 'Surplus Investment Projection',
      value: `+${fmtCompact(leak.additionalNominal)}`,
      detail: `Debt-free. Redirecting ${fmt(monthlyLeak)}/mo in recovered leaks into an index fund grows to ${fmtCompact(leak.additionalNominal)} extra over the projection horizon (${leak.growthMultiple}x your redirected contributions).`,
      tone: 'success'
    });
  } else if (!hasDebts) {
    items.push({
      key: 'debt',
      label: 'Debt Payoff',
      value: 'Debt-free',
      detail: 'No debts in this dataset. Surplus cash can be redirected into compound growth.',
      tone: 'success'
    });
  }

  // ---------- Headline ----------
  let headline;
  let tone;

  const cashflowItem = items.find(i => i.key === 'cashflow');
  const debtItem = items.find(i => i.key === 'debt');
  const leaksItem = items.find(i => i.key === 'leaks');

  if (cashflowItem?.tone === 'danger') {
    headline = `Cash-crunch ahead: balance dips to ${cashflowItem.value} in ${forecast.minBalanceMonthName}`;
    tone = 'danger';
  } else if (monthlyLeak > 50) {
    headline = `${fmt(monthlyLeak)}/mo leaking away in subscriptions and fees (${fmt(annualLeak)}/yr)`;
    tone = 'danger';
  } else if (monthlyLeak > 0) {
    headline = `${fmt(monthlyLeak)}/mo in recoverable subscription creep and fees`;
    tone = 'warning';
  } else if (debtItem && debtItem.tone === 'success' && hasDebts) {
    headline = `Debt-free path: ${debtItem.value} by choosing the right payoff order`;
    tone = 'success';
  } else if (!hasDebts && monthlyLeak === 0) {
    headline = 'Clean financial picture: no leaks detected, no debt burden';
    tone = 'success';
  } else {
    headline = `Financial verdict for ${presetName || 'this dataset'}`;
    tone = 'info';
  }

  return { headline, tone, items };
}
