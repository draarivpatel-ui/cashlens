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
    const priceHikes = detectPriceHikes(txns);

    // Calculate monthly cost (average of recent amounts)
    const recentAmounts = amounts.slice(-3);
    const monthlyCost = recentAmounts.reduce((a, b) => a + b, 0) / recentAmounts.length;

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
      category: txns[0].category || 'Subscription'
    });
  }

  // Sort by annualized cost descending
  recurring.sort((a, b) => b.annualizedCost - a.annualizedCost);

  return recurring;
}

/**
 * Detect price hikes within a recurring charge group.
 * @param {Array} txns - Sorted transactions for one merchant
 * @returns {Array} Array of price hike objects
 */
export function detectPriceHikes(txns) {
  const hikes = [];

  for (let i = 1; i < txns.length; i++) {
    const prev = Math.abs(txns[i - 1].amount);
    const curr = Math.abs(txns[i].amount);

    if (curr > prev) {
      const increase = curr - prev;
      const percentIncrease = (increase / prev) * 100;
      // Only flag meaningful increases (> 2% or > $0.50)
      if (percentIncrease > 2 || increase > 0.50) {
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
 * Detect fee leaks: bank fees, ATM fees, late fees, overdraft charges.
 * @param {Array} transactions
 * @returns {Array} Array of fee leak objects
 */
export function detectFeeLeaks(transactions) {
  const feeKeywords = ['fee', 'charge', 'penalty', 'overdraft', 'atm', 'late', 'service charge', 'maintenance', 'surcharge', 'annual fee'];
  const fees = [];

  for (const t of transactions) {
    if (t.amount >= 0) continue;

    const desc = t.description.toLowerCase();
    const category = (t.category || '').toLowerCase();

    const isFee = feeKeywords.some(kw => desc.includes(kw)) || category === 'fees';

    if (isFee) {
      fees.push({
        date: t.dateStr,
        description: t.description,
        amount: Math.abs(t.amount),
        category: t.category || 'Fees'
      });
    }
  }

  // Group by description to show frequency
  const grouped = new Map();
  for (const fee of fees) {
    const key = normalizeDescription(fee.description);
    if (!grouped.has(key)) {
      grouped.set(key, {
        description: fee.description,
        occurrences: [],
        totalAmount: 0
      });
    }
    const g = grouped.get(key);
    g.occurrences.push(fee.date);
    g.totalAmount += fee.amount;
  }

  const result = [];
  for (const [key, g] of grouped) {
    result.push({
      description: g.description,
      occurrenceCount: g.occurrences.length,
      dates: g.occurrences,
      totalAmount: Math.round(g.totalAmount * 100) / 100,
      annualizedImpact: Math.round((g.totalAmount / g.occurrences.length) * 12 * 100) / 100
    });
  }

  result.sort((a, b) => b.totalAmount - a.totalAmount);
  return result;
}

/**
 * Run full anomaly detection on transactions.
 * @param {Array} transactions
 * @returns {object} Complete detection results
 */
export function runFullDetection(transactions) {
  const recurring = detectRecurringCharges(transactions);
  const duplicates = detectDuplicateCharges(transactions);
  const feeLeaks = detectFeeLeaks(transactions);

  // Calculate total annualized savings potential
  const subscriptionSavings = recurring
    .filter(r => r.category === 'Subscription' || r.category === 'Entertainment')
    .reduce((sum, r) => sum + r.annualizedCost, 0);

  const priceHikeSavings = recurring
    .reduce((sum, r) => sum + (r.totalPriceIncrease * 12), 0);

  const duplicateSavings = duplicates.reduce((sum, d) => sum + d.potentialSavings, 0);

  const feeSavings = feeLeaks.reduce((sum, f) => sum + f.annualizedImpact, 0);

  const totalAnnualizedSavings = Math.round(
    (subscriptionSavings * 0.3 + priceHikeSavings + duplicateSavings + feeSavings) * 100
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
      totalAnnualizedSavings,
      potentialMonthlySavings: Math.round(totalAnnualizedSavings / 12 * 100) / 100
    }
  };
}
