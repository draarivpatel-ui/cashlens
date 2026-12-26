/**
 * CashLens Recurring Charge & Anomaly Detector
 * Detects subscriptions, price hikes (subscription creep), duplicate charges, and fee leaks.
 * Fully deterministic. Zero external dependencies.
 */

/**
 * Normalize a description for comparison (lowercase, strip digits and punctuation).
 * @param {string} desc
 * @returns {string}
 */
export function normalizeDescription(desc) {
  if (!desc) return '';
  return desc
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Extract a "merchant key" from a description by removing common variable tokens.
 * @param {string} desc
 * @returns {string}
 */
export function extractMerchantKey(desc) {
  const normalized = normalizeDescription(desc);
  // Remove common variable tokens: dates, order numbers, locations, etc.
  const tokens = normalized.split(' ');
  const filtered = tokens.filter(t => {
    // Skip pure numbers (likely order IDs, amounts)
    if (/^\d+$/.test(t)) return false;
    // Skip single characters
    if (t.length <= 1) return false;
    // Skip common noise words
    const noise = ['the', 'and', 'for', 'inc', 'llc', 'co', 'ltd', 'corp', 'online', 'payment', 'purchase', 'transaction', 'pos', 'card', 'debit', 'credit'];
    if (noise.includes(t)) return false;
    return true;
  });
  return filtered.slice(0, 4).join(' ');
}

/**
 * Calculate days between two dates.
 * @param {Date} a
 * @param {Date} b
 * @returns {number}
 */
export function daysBetween(a, b) {
  return Math.round((b.getTime() - a.getTime()) / (1000 * 60 * 60 * 24));
}

/**
 * Return the modal (most frequent) category across a merchant group.
 * Missing categories count as 'Subscription'. Ties break deterministically
 * toward the category of the chronologically first transaction, so the
 * result depends only on date order, never on input ordering.
 *
 * @param {Array} txns - Transactions for one merchant, sorted by date
 * @returns {string} The most frequent category in the group
 */
export function modalCategory(txns) {
  const counts = new Map();
  for (const t of txns) {
    const c = t.category || 'Subscription';
    counts.set(c, (counts.get(c) || 0) + 1);
  }
  let best = 'Subscription';
  let bestCount = 0;
  for (const t of txns) {
    const c = t.category || 'Subscription';
    if (counts.get(c) > bestCount) {
      best = c;
      bestCount = counts.get(c);
    }
  }
  return best;
}

/**
 * Detect recurring charges in a set of transactions.
 * Groups by merchant key, finds charges that repeat at roughly monthly intervals.
 *
 * @param {Array} transactions - Array of transaction objects
 * @param {object} options
 * @param {number} options.minOccurrences - Minimum occurrences to qualify (default 2)
 * @param {number} options.minDays - Minimum days between occurrences (default 20)
 * @param {number} options.maxDays - Maximum days between occurrences (default 45)
 * @returns {Array} Array of recurring charge groups
 */
export function detectRecurringCharges(transactions, options = {}) {
  const {
    minOccurrences = 2,
    minDays = 20,
    maxDays = 45
  } = options;

  // Only look at debits (negative amounts)
  const debits = transactions.filter(t => t.amount < 0);

  // Group by merchant key
  const groups = new Map();
  for (const t of debits) {
    const key = extractMerchantKey(t.description);
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(t);
  }

  const recurring = [];

  for (const [key, txns] of groups) {
    if (txns.length < minOccurrences) continue;

    // Sort by date
    txns.sort((a, b) => a.date - b.date);

    // Check intervals between consecutive occurrences
    const intervals = [];
    for (let i = 1; i < txns.length; i++) {
      intervals.push(daysBetween(txns[i - 1].date, txns[i].date));
    }

    // Check if most intervals are roughly monthly
    const monthlyCount = intervals.filter(d => d >= minDays && d <= maxDays).length;
    const isRecurring = monthlyCount >= Math.ceil(intervals.length * 0.6) && txns.length >= minOccurrences;

    if (!isRecurring) continue;

    // Calculate average amount and detect price changes
    const amounts = txns.map(t => Math.abs(t.amount));
    const avgAmount = amounts.reduce((a, b) => a + b, 0) / amounts.length;
    const minAmount = Math.min(...amounts);
    const maxAmount = Math.max(...amounts);

    // Detect price hikes: compare first vs last, or find step increases
    // Pass category so variable-amount categories (utilities etc.) are excluded.
    // Use the modal category across the merchant group so a single
    // mis-categorized transaction cannot skew the whole group.
    const category = modalCategory(txns);
    const priceHikes = detectPriceHikes(txns, category);

    // Calculate current monthly cost:
    // Use latest charge for fixed/subscription categories (reflects post-hike price),
    // and recent 3-month average for variable categories (e.g. seasonal utilities).
    const recentAmounts = amounts.slice(-3);
    const monthlyCost = !VARIABLE_CATEGORIES.has(category)
      ? amounts[amounts.length - 1]
      : recentAmounts.reduce((a, b) => a + b, 0) / recentAmounts.length;

    // Average interval in days
    const avgInterval = intervals.reduce((a, b) => a + b, 0) / intervals.length;

    recurring.push({
      merchantKey: key,
      displayName: txns[0].description,
      transactions: txns,
      occurrenceCount: txns.length,
      firstDate: txns[0].dateStr,
      lastDate: txns[txns.length - 1].dateStr,
      avgIntervalDays: Math.round(avgInterval * 10) / 10,
      avgAmount: Math.round(avgAmount * 100) / 100,
      minAmount: Math.round(minAmount * 100) / 100,
      maxAmount: Math.round(maxAmount * 100) / 100,
      currentMonthlyCost: Math.round(monthlyCost * 100) / 100,
      annualizedCost: Math.round(monthlyCost * 12 * 100) / 100,
      priceHikes,
      hasPriceHike: priceHikes.length > 0,
      totalPriceIncrease: priceHikes.length > 0
        ? Math.round((maxAmount - minAmount) * 100) / 100
        : 0,
      category: category
    });
  }

  // Sort by annualized cost descending
  recurring.sort((a, b) => b.annualizedCost - a.annualizedCost);

  return recurring;
}

/**
 * Categories where amount variation is expected (utilities, seasonal bills).
 * Price swings in these categories are normal fluctuation, not subscription creep.
 */
const VARIABLE_CATEGORIES = new Set(['Utilities', 'Groceries', 'Dining', 'Transport', 'Shopping', 'Entertainment', 'Health', 'Rent/Mortgage', 'Insurance']);

/**
 * Detect price hikes within a recurring charge group.
 * Only flags persistent step-changes for subscription-like categories.
 * Variable-amount categories (utilities, groceries, etc.) are excluded
 * because their normal bill fluctuation is not subscription creep.
 *
 * @param {Array} txns - Sorted transactions for one merchant
 * @param {string} category - Transaction category (default 'Subscription')
 * @returns {Array} Array of price hike objects
 */
export function detectPriceHikes(txns, category = 'Subscription') {
  // Skip price-hike detection for variable-amount categories.
  // Utility bills naturally fluctuate seasonally; that is not subscription creep.
  if (VARIABLE_CATEGORIES.has(category)) {
    return [];
  }

  const hikes = [];

  for (let i = 1; i < txns.length; i++) {
    const prev = Math.abs(txns[i - 1].amount);
    const curr = Math.abs(txns[i].amount);

    if (curr > prev) {
      const increase = curr - prev;
      const percentIncrease = (increase / prev) * 100;
      // Only flag meaningful increases (> 2% or > $0.50)
      if (percentIncrease > 2 || increase > 0.50) {
        // Require a persistent step-change: the new price must hold for
        // at least one more cycle (or be the final observed price).
        // This filters out one-off seasonal spikes in the next cycle.
        const isLastObservation = i === txns.length - 1;
        const nextAmount = !isLastObservation ? Math.abs(txns[i + 1].amount) : curr;
        const isPersistent = isLastObservation || Math.abs(nextAmount - curr) < 0.01 || nextAmount >= curr;

        if (isPersistent) {
          hikes.push({
            date: txns[i].dateStr,
            fromAmount: Math.round(prev * 100) / 100,
            toAmount: Math.round(curr * 100) / 100,
            increase: Math.round(increase * 100) / 100,
            percentIncrease: Math.round(percentIncrease * 10) / 10
          });
        }
      }
    }
  }

  return hikes;
}

/**
 * Detect duplicate charges: same merchant, same amount, same or adjacent day.
 * @param {Array} transactions
 * @returns {Array} Array of duplicate charge groups
 */
export function detectDuplicateCharges(transactions) {
  const debits = transactions.filter(t => t.amount < 0);
  const duplicates = [];
  const seen = new Map();

  for (const t of debits) {
    const key = `${extractMerchantKey(t.description)}|${Math.abs(t.amount)}`;
    if (!seen.has(key)) {
      seen.set(key, []);
    }
    seen.get(key).push(t);
  }

  for (const [key, txns] of seen) {
    if (txns.length < 2) continue;

    // Sort by date
    txns.sort((a, b) => a.date - b.date);

    // Look for charges within 3 days of each other with same amount
    for (let i = 1; i < txns.length; i++) {
      const daysDiff = daysBetween(txns[i - 1].date, txns[i].date);
      if (daysDiff <= 3) {
        // Check if this looks like a duplicate rather than a legitimate repeat
        // (legitimate repeats are usually 20+ days apart)
        const [merchantKey, amountStr] = key.split('|');
        duplicates.push({
          merchantKey,
          displayName: txns[i].description,
          amount: Math.abs(txns[i].amount),
          firstDate: txns[i - 1].dateStr,
          duplicateDate: txns[i].dateStr,
          daysApart: daysDiff,
          potentialSavings: Math.abs(txns[i].amount)
        });
      }
    }
  }

  return duplicates;
}

/**
 * Categories where a generic "fee" keyword reliably indicates a bank/finance
 * fee. For any other category, only explicit banking/card fee terms match,
 * so messages like "Youth Soccer League Fee" (Entertainment) are not flagged.
 */
const FEE_CATEGORIES = new Set(['fees', 'banking', 'finance', 'uncategorized']);

/**
 * Explicit banking/card fee terms. These always indicate a fee leak
 * regardless of the transaction category.
 */
const EXPLICIT_FEE_PATTERNS = [
  /\boverdraft\b/i,
  /\batm fee\b/i,
  /\bannual fee\b/i,
  /\blate fee\b/i,
  /\bmaintenance fee\b/i,
  /\bservice fee\b/i,
  /\bwire fee\b/i,
  /\bforeign transaction fee\b/i,
  /\bbalance transfer fee\b/i,
  /\bcash advance fee\b/i,
  /\breturned payment\b/i,
  /\binsufficient funds\b/i,
  /\bnsf\b/i
];

/**
 * Generic fee words. Only treated as fee leaks when the transaction
 * category is a fee-like category (Fees, Banking, Finance, Uncategorized).
 */
const GENERIC_FEE_PATTERNS = [
  /\bfee\b/i,
  /\bpenalty\b/i,
  /\bsurcharge\b/i,
  /\bservice charge\b/i,
  /\bmonthly fee\b/i,
  /\bmembership fee\b/i,
  /\btransaction fee\b/i,
  /\bforeign fee\b/i
];

/**
 * Check if a description matches fee keywords using word boundaries.
 * Prevents false positives like "BrewHouse Coffee" matching "fee" and
 * "Youth Soccer League Fee" (Entertainment) being misread as a bank fee.
 * @param {string} desc - Description text
 * @param {string} category - Transaction category
 * @returns {boolean}
 */
function matchesFeeKeywords(desc, category) {
  // Explicit banking/card fee terms always match, any category.
  if (EXPLICIT_FEE_PATTERNS.some(pattern => pattern.test(desc))) return true;
  // Generic fee words only match for fee-like categories.
  const cat = (category || '').toLowerCase();
  if (FEE_CATEGORIES.has(cat)) {
    return GENERIC_FEE_PATTERNS.some(pattern => pattern.test(desc));
  }
  return false;
}

/**
 * Detect fee leaks: bank fees, ATM fees, late fees, overdraft charges.
 * Uses word-boundary matching to avoid false positives (e.g. "Coffee" containing "fee").
 * Distinguishes one-time/annual fees from monthly recurring fees for correct annualization.
 *
 * @param {Array} transactions
 * @returns {Array} Array of fee leak objects
 */
export function detectFeeLeaks(transactions) {
  const fees = [];

  for (const t of transactions) {
    if (t.amount >= 0) continue;

    const desc = t.description.toLowerCase();
    const category = (t.category || '').toLowerCase();

    const isFee = matchesFeeKeywords(desc, category) || category === 'fees';

    if (isFee) {
      fees.push({
        date: t.date,
        dateStr: t.dateStr,
        description: t.description,
        amount: Math.abs(t.amount),
        category: t.category || 'Fees'
      });
    }
  }

  // Group by normalized description to show frequency
  const grouped = new Map();
  for (const fee of fees) {
    const key = normalizeDescription(fee.description);
    if (!grouped.has(key)) {
      grouped.set(key, {
        description: fee.description,
        occurrences: [],
        totalAmount: 0,
        dates: []
      });
    }
    const g = grouped.get(key);
    g.occurrences.push(fee.dateStr);
    g.dates.push(fee.date);
    g.totalAmount += fee.amount;
  }

  const result = [];
  for (const [key, g] of grouped) {
    // Sort dates to compute intervals
    const sortedDates = [...g.dates].sort((a, b) => a - b);
    const count = g.occurrences.length;
    const avgAmount = g.totalAmount / count;

    // Determine fee frequency to annualize correctly.
    // Annual fees (e.g. credit card annual fee) occur ~once per year, not monthly.
    // Monthly fees (e.g. maintenance fee) occur ~every 30 days.
    let annualizedImpact;
    let frequency;

    if (count === 1) {
      // Single occurrence: classify explicit annual fees as recurring annual, others as one-time
      annualizedImpact = avgAmount;
      frequency = /\bannual\b/i.test(g.description) ? 'annual' : 'one-time';
    } else {
      // Compute average interval between occurrences
      const intervals = [];
      for (let i = 1; i < sortedDates.length; i++) {
        intervals.push(daysBetween(sortedDates[i - 1], sortedDates[i]));
      }
      const avgInterval = intervals.reduce((a, b) => a + b, 0) / intervals.length;

      if (avgInterval >= 300) {
        // Roughly annual (300+ days between occurrences)
        annualizedImpact = avgAmount;
        frequency = 'annual';
      } else if (avgInterval >= 20 && avgInterval <= 45) {
        // Roughly monthly
        annualizedImpact = avgAmount * 12;
        frequency = 'monthly';
      } else if (avgInterval > 0 && avgInterval < 20) {
        // More frequent than monthly (weekly, etc.)
        annualizedImpact = avgAmount * (365 / avgInterval);
        frequency = 'frequent';
      } else if (avgInterval === 0) {
        // Same-day occurrences: avoid divide-by-zero
        annualizedImpact = g.totalAmount;
        frequency = 'one-time';
      } else {
        // Irregular: annualize from average interval (avoids fencepost inflation)
        annualizedImpact = avgAmount * (365 / avgInterval);
        frequency = 'irregular';
      }
    }

    result.push({
      description: g.description,
      occurrenceCount: count,
      dates: g.occurrences,
      totalAmount: Math.round(g.totalAmount * 100) / 100,
      avgAmount: Math.round(avgAmount * 100) / 100,
      frequency,
      annualizedImpact: Math.round(annualizedImpact * 100) / 100
    });
  }

  result.sort((a, b) => b.totalAmount - a.totalAmount);
  return result;
}

/**
 * Run full anomaly detection on transactions.
 * Computes transparent, non-overlapping savings separated into:
 * - One-time recoverable: duplicate charges and one-time fees (refund claims)
 * - Recurring monthly: subscription costs that could be cancelled or reduced
 * - Recurring annual: annual fee impact and persistent price-hike increases
 *
 * @param {Array} transactions
 * @returns {object} Complete detection results
 */
export function runFullDetection(transactions) {
  const recurring = detectRecurringCharges(transactions);
  const duplicates = detectDuplicateCharges(transactions);
  const rawFeeLeaks = detectFeeLeaks(transactions);

  // --- Cuttable recurring subscriptions ---
  // Only count Subscription and Entertainment categories as cuttable.
  const cuttableSubscriptions = recurring.filter(
    r => r.category === 'Subscription' || r.category === 'Entertainment'
  );

  // --- Deduplicate fee leaks against cuttable recurring merchants ---
  // NO transaction/merchant may ever be counted in both buckets. If a
  // merchant is already counted as a cuttable recurring charge, its fee
  // leak entries are excluded from all savings math and from the reported
  // feeLeaks list so the UI stays consistent with the numbers.
  const cuttableMerchantKeys = new Set(cuttableSubscriptions.map(r => r.merchantKey));
  const feeLeaks = rawFeeLeaks.filter(f => {
    const key = extractMerchantKey(f.description);
    return !cuttableMerchantKeys.has(key);
  });

  // --- One-time recoverable savings (not recurring) ---
  // Duplicate charges are one-time refund claims, not annual recurring savings.
  const oneTimeDuplicateSavings = duplicates.reduce((sum, d) => sum + d.potentialSavings, 0);

  // One-time fees (frequency === 'one-time') are also one-time recoverable.
  const oneTimeFeeSavings = feeLeaks
    .filter(f => f.frequency === 'one-time')
    .reduce((sum, f) => sum + f.totalAmount, 0);

  const totalOneTimeRecoverable = Math.round((oneTimeDuplicateSavings + oneTimeFeeSavings) * 100) / 100;

  // --- Recurring monthly savings ---
  // Subscription costs that could be eliminated by cancelling.
  // currentMonthlyCost already reflects post-hike pricing, so the full
  // cost of cuttable subscriptions is counted here exactly once.
  const monthlySubscriptionCost = cuttableSubscriptions.reduce((sum, r) => sum + r.currentMonthlyCost, 0);

  // Persistent price-hike increases from NON-cuttable recurring charges only.
  // Cuttable subscriptions are already counted at full post-hike cost in
  // monthlySubscriptionCost, so adding their hike delta here would
  // double-count it. Non-cuttable charges (utilities, insurance, etc.)
  // are not in monthlySubscriptionCost, so only their hike delta counts.
  const monthlyPriceHikeIncrease = recurring
    .filter(r => r.category !== 'Subscription' && r.category !== 'Entertainment')
    .reduce((sum, r) => sum + r.totalPriceIncrease, 0);

  // Recurring monthly fees (maintenance fees, ATM fees that occur monthly).
  const monthlyRecurringFees = feeLeaks
    .filter(f => f.frequency === 'monthly' || f.frequency === 'frequent')
    .reduce((sum, f) => sum + (f.annualizedImpact / 12), 0);

  const totalMonthlyRecurringSavings = Math.round(
    (monthlySubscriptionCost + monthlyPriceHikeIncrease + monthlyRecurringFees) * 100
  ) / 100;

  // --- Recurring annual savings ---
  // Annual and irregular recurring fees (count at their annualized impact).
  const annualFeeImpact = feeLeaks
    .filter(f => f.frequency === 'annual' || f.frequency === 'irregular')
    .reduce((sum, f) => sum + f.annualizedImpact, 0);

  const totalAnnualRecurringSavings = Math.round(
    (totalMonthlyRecurringSavings * 12 + annualFeeImpact) * 100
  ) / 100;

  // Total annualized savings = recurring annual + one-time recoverable.
  // One-time items are reported separately and NOT multiplied into recurring savings.
  const totalAnnualizedSavings = Math.round(
    (totalAnnualRecurringSavings + totalOneTimeRecoverable) * 100
  ) / 100;

  return {
    recurring,
    duplicates,
    feeLeaks,
    summary: {
      totalRecurring: recurring.length,
      totalSubscriptions: recurring.filter(r => r.category === 'Subscription').length,
      totalPriceHikes: recurring.reduce((sum, r) => sum + r.priceHikes.length, 0),
      totalDuplicates: duplicates.length,
      totalFeeLeaks: feeLeaks.length,
      monthlyRecurringCost: Math.round(recurring.reduce((sum, r) => sum + r.currentMonthlyCost, 0) * 100) / 100,
      annualizedRecurringCost: Math.round(recurring.reduce((sum, r) => sum + r.annualizedCost, 0) * 100) / 100,
      // Transparent savings breakdown
      oneTimeRecoverableSavings: totalOneTimeRecoverable,
      monthlyRecurringSavings: totalMonthlyRecurringSavings,
      annualRecurringSavings: totalAnnualRecurringSavings,
      totalAnnualizedSavings,
      // Monthly recurring savings only (excludes one-time refunds)
      potentialMonthlySavings: Math.round((totalAnnualRecurringSavings / 12) * 100) / 100
    }
  };
}
