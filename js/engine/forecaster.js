/**
 * CashLens 12-Month Cash-Flow & Emergency-Fund Runway Forecaster
 * Projects monthly net cash flow, minimum balance trough, emergency runway,
 * and debt-payoff snowball vs avalanche comparison.
 * Fully deterministic. Zero external dependencies.
 */

/**
 * Aggregate transactions into monthly summaries.
 * @param {Array} transactions
 * @returns {Map} Map of "YYYY-MM" to { income, expenses, net }
 */
export function aggregateMonthly(transactions) {
  const monthly = new Map();

  for (const t of transactions) {
    const d = t.date;
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

    if (!monthly.has(key)) {
      monthly.set(key, { income: 0, expenses: 0, net: 0, count: 0 });
    }

    const m = monthly.get(key);
    if (t.amount >= 0) {
      m.income += t.amount;
    } else {
      m.expenses += Math.abs(t.amount);
    }
    m.count++;
  }

  // Calculate net for each month
  for (const m of monthly.values()) {
    m.net = Math.round((m.income - m.expenses) * 100) / 100;
    m.income = Math.round(m.income * 100) / 100;
    m.expenses = Math.round(m.expenses * 100) / 100;
  }

  return monthly;
}

/**
 * Calculate average monthly income and expenses from historical data.
 * @param {Array} transactions
 * @param {number} months - Number of months of history (default: auto-detect)
 * @returns {{ avgIncome: number, avgExpenses: number, avgNet: number, monthsAnalyzed: number }}
 */
export function calculateAverages(transactions, months = null) {
  const monthly = aggregateMonthly(transactions);
  const entries = [...monthly.entries()].sort((a, b) => a[0].localeCompare(b[0]));

  if (entries.length === 0) {
    return { avgIncome: 0, avgExpenses: 0, avgNet: 0, monthsAnalyzed: 0 };
  }

  const lookedAt = months ? entries.slice(-months) : entries;
  const count = lookedAt.length;

  const totalIncome = lookedAt.reduce((sum, [, m]) => sum + m.income, 0);
  const totalExpenses = lookedAt.reduce((sum, [, m]) => sum + m.expenses, 0);

  return {
    avgIncome: Math.round((totalIncome / count) * 100) / 100,
    avgExpenses: Math.round((totalExpenses / count) * 100) / 100,
    avgNet: Math.round(((totalIncome - totalExpenses) / count) * 100) / 100,
    monthsAnalyzed: count
  };
}

/**
 * Forecast 12 months of cash flow based on historical averages.
 * @param {Array} transactions - Historical transactions
 * @param {object} options
 * @param {number} options.startingBalance - Current balance (default 0)
 * @param {number} options.monthlyIncomeOverride - Override average income
 * @param {number} options.monthlyExpenseOverride - Override average expenses
 * @param {number} options.incomeGrowthRate - Monthly income growth rate (default 0)
 * @param {number} options.expenseGrowthRate - Monthly expense growth rate (default 0)
 * @returns {object} Forecast results
 */
export function forecastCashFlow(transactions, options = {}) {
  const {
    startingBalance = 0,
    monthlyIncomeOverride = null,
    monthlyExpenseOverride = null,
    incomeGrowthRate = 0,
    expenseGrowthRate = 0
  } = options;

  const averages = calculateAverages(transactions);
  const monthlyIncome = monthlyIncomeOverride ?? averages.avgIncome;
  const monthlyExpenses = monthlyExpenseOverride ?? averages.avgExpenses;

  const projections = [];
  let balance = startingBalance;
  let minBalance = startingBalance;
  let minBalanceMonth = 0;

  const now = new Date();
  const startYear = now.getFullYear();
  const startMonth = now.getMonth();

  for (let i = 0; i < 12; i++) {
    const monthDate = new Date(startYear, startMonth + i, 1);
    const monthKey = `${monthDate.getFullYear()}-${String(monthDate.getMonth() + 1).padStart(2, '0')}`;
    const monthName = monthDate.toLocaleString('en-US', { month: 'short', year: 'numeric' });

    const income = monthlyIncome * Math.pow(1 + incomeGrowthRate, i);
    const expenses = monthlyExpenses * Math.pow(1 + expenseGrowthRate, i);
    const net = income - expenses;

    balance += net;

    if (balance < minBalance) {
      minBalance = balance;
      minBalanceMonth = i;
    }

    projections.push({
      month: monthKey,
      monthName,
      monthIndex: i,
      income: Math.round(income * 100) / 100,
      expenses: Math.round(expenses * 100) / 100,
      net: Math.round(net * 100) / 100,
      balance: Math.round(balance * 100) / 100
    });
  }

  // Calculate emergency runway (months until balance hits 0 with no income)
  const avgMonthlyExpenses = monthlyExpenses;
  const emergencyRunway = avgMonthlyExpenses > 0
    ? Math.floor(startingBalance / avgMonthlyExpenses)
    : 0;

  // Calculate runway from minimum projected balance
  const runwayFromTrough = avgMonthlyExpenses > 0
    ? Math.floor(minBalance / avgMonthlyExpenses)
    : 0;

  const endingBalance = projections[projections.length - 1].balance;
  const totalNet = projections.reduce((sum, p) => sum + p.net, 0);

  return {
    projections,
    startingBalance: Math.round(startingBalance * 100) / 100,
    endingBalance: Math.round(endingBalance * 100) / 100,
    minBalance: Math.round(minBalance * 100) / 100,
    minBalanceMonth,
    minBalanceMonthName: projections[minBalanceMonth]?.monthName || 'N/A',
    totalNet12mo: Math.round(totalNet * 100) / 100,
    avgMonthlyIncome: Math.round(monthlyIncome * 100) / 100,
    avgMonthlyExpenses: Math.round(monthlyExpenses * 100) / 100,
    avgMonthlyNet: Math.round((monthlyIncome - monthlyExpenses) * 100) / 100,
    emergencyRunwayMonths: emergencyRunway,
    runwayFromTroughMonths: Math.max(0, runwayFromTrough),
    monthsAnalyzed: averages.monthsAnalyzed
  };
}

/**
 * Calculate debt payoff using the snowball method (smallest balance first).
 * @param {Array} debts - Array of { name, balance, apr, minPayment }
 * @param {number} monthlyExtra - Extra amount paid per month beyond minimums
 * @returns {object} Payoff schedule and summary
 */
export function calculateSnowball(debts, monthlyExtra = 0) {
  return calculatePayoff(debts, monthlyExtra, 'snowball');
}

/**
 * Calculate debt payoff using the avalanche method (highest APR first).
 * @param {Array} debts - Array of { name, balance, apr, minPayment }
 * @param {number} monthlyExtra - Extra amount paid per month beyond minimums
 * @returns {object} Payoff schedule and summary
 */
export function calculateAvalanche(debts, monthlyExtra = 0) {
  return calculatePayoff(debts, monthlyExtra, 'avalanche');
}

/**
 * Core debt payoff calculator.
 * @param {Array} debts
 * @param {number} monthlyExtra
 * @param {'snowball' | 'avalanche'} strategy
 * @returns {object}
 */
export function calculatePayoff(debts, monthlyExtra, strategy) {
  // Deep copy debts
  const remaining = debts.map(d => ({
    name: d.name,
    balance: d.balance,
    apr: d.apr,
    minPayment: d.minPayment,
    originalBalance: d.balance,
    paidOff: false,
    payoffMonth: null
  }));

  const schedule = [];
  let month = 0;
  let totalInterestPaid = 0;
  const maxMonths = 600; // 50 years safety cap

  while (remaining.some(d => d.balance > 0.005) && month < maxMonths) {
    month++;

    // Sort by strategy
    const active = remaining.filter(d => d.balance > 0.005);
    if (strategy === 'snowball') {
      active.sort((a, b) => a.balance - b.balance);
    } else {
      active.sort((a, b) => b.apr - a.apr);
    }

    // Accrue interest
    for (const d of active) {
      const monthlyRate = d.apr / 100 / 12;
      const interest = d.balance * monthlyRate;
      d.balance += interest;
      totalInterestPaid += interest;
    }

    // Pay minimums on all active debts
    let extraRemaining = monthlyExtra;
    for (const d of active) {
      const payment = Math.min(d.minPayment, d.balance);
      d.balance -= payment;
    }

    // Apply extra to target debt
    const target = active[0];
    if (target && extraRemaining > 0 && target.balance > 0) {
      const extraPayment = Math.min(extraRemaining, target.balance);
      target.balance -= extraPayment;
      extraRemaining -= extraPayment;
    }

    // Check for newly paid off debts
    for (const d of remaining) {
      if (!d.paidOff && d.balance <= 0.005) {
        d.balance = 0;
        d.paidOff = true;
        d.payoffMonth = month;
        // Roll its minimum payment into extra for next month
        monthlyExtra += d.minPayment;
      }
    }

    // Record schedule entry
    const monthEntry = {
      month,
      debts: remaining.map(d => ({
        name: d.name,
        balance: Math.round(d.balance * 100) / 100,
        paidOff: d.paidOff
      })),
      totalRemaining: Math.round(remaining.reduce((sum, d) => sum + d.balance, 0) * 100) / 100
    };
    schedule.push(monthEntry);
  }

  const totalPaid = debts.reduce((sum, d) => sum + d.balance, 0) + totalInterestPaid;
  const totalPrincipal = debts.reduce((sum, d) => sum + d.balance, 0);

  return {
    strategy,
    monthsToPayoff: month,
    payoffDate: formatMonthYear(month),
    totalInterestPaid: Math.round(totalInterestPaid * 100) / 100,
    totalPaid: Math.round(totalPaid * 100) / 100,
    totalPrincipal: Math.round(totalPrincipal * 100) / 100,
    schedule,
    debtPayoffOrder: remaining
      .filter(d => d.paidOff)
      .sort((a, b) => a.payoffMonth - b.payoffMonth)
      .map(d => ({ name: d.name, payoffMonth: d.payoffMonth }))
  };
}

/**
 * Compare snowball vs avalanche strategies.
 * @param {Array} debts
 * @param {number} monthlyExtra
 * @returns {object} Comparison results
 */
export function comparePayoffStrategies(debts, monthlyExtra = 0) {
  const snowball = calculateSnowball(debts, monthlyExtra);
  const avalanche = calculateAvalanche(debts, monthlyExtra);

  const interestSaved = snowball.totalInterestPaid - avalanche.totalInterestPaid;
  const monthsSaved = snowball.monthsToPayoff - avalanche.monthsToPayoff;

  return {
    snowball,
    avalanche,
    comparison: {
      interestSavedWithAvalanche: Math.round(interestSaved * 100) / 100,
      monthsSavedWithAvalanche: monthsSaved,
      recommendedStrategy: interestSaved > 0 ? 'avalanche' : 'snowball',
      recommendationReason: interestSaved > 0
        ? `Avalanche saves $${Math.abs(interestSaved).toFixed(2)} in interest${monthsSaved > 0 ? ` and pays off ${monthsSaved} month${monthsSaved === 1 ? '' : 's'} sooner` : ''}.`
        : monthsSaved < 0
          ? `Snowball pays off ${Math.abs(monthsSaved)} month${Math.abs(monthsSaved) === 1 ? '' : 's'} sooner and costs $${Math.abs(interestSaved).toFixed(2)} less.`
          : 'Both strategies result in the same payoff timeline and interest cost.'
    }
  };
}

/**
 * Format a month count as "X years Y months" or "Y months".
 * @param {number} months
 * @returns {string}
 */
export function formatMonthYear(months) {
  if (months < 12) {
    return `${months} month${months === 1 ? '' : 's'}`;
  }
  const years = Math.floor(months / 12);
  const remainingMonths = months % 12;
  if (remainingMonths === 0) {
    return `${years} year${years === 1 ? '' : 's'}`;
  }
  return `${years} year${years === 1 ? '' : 's'} ${remainingMonths} month${remainingMonths === 1 ? '' : 's'}`;
}

/**
 * Calculate category breakdown from transactions.
 * @param {Array} transactions
 * @returns {Array} Array of { category, amount, percentage }
 */
export function calculateCategoryBreakdown(transactions) {
  const categories = new Map();
  let totalExpenses = 0;

  for (const t of transactions) {
    if (t.amount >= 0) continue;
    const cat = t.category || 'Other';
    const amt = Math.abs(t.amount);
    totalExpenses += amt;

    if (!categories.has(cat)) {
      categories.set(cat, 0);
    }
    categories.set(cat, categories.get(cat) + amt);
  }

  const result = [];
  for (const [category, amount] of categories) {
    result.push({
      category,
      amount: Math.round(amount * 100) / 100,
      percentage: totalExpenses > 0 ? Math.round((amount / totalExpenses) * 1000) / 10 : 0
    });
  }

  result.sort((a, b) => b.amount - a.amount);
  return result;
}
