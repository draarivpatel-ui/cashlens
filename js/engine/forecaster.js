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
    expenseGrowthRate = 0,
    startDate = null
  } = options;

  const averages = calculateAverages(transactions);
  const monthlyIncome = monthlyIncomeOverride ?? averages.avgIncome;
  const monthlyExpenses = monthlyExpenseOverride ?? averages.avgExpenses;

  const projections = [];
  let balance = startingBalance;
  let minBalance = startingBalance;
  let minBalanceMonth = 0;
  let troughIsStartingBalance = true;

  // Deterministic anchor: month AFTER the latest transaction, falling back to
  // options.startDate or 2025-07 (never wall-clock new Date()).
  let startYear = 2025;
  let startMonth = 6; // 0-indexed July -> 2025-07

  if (startDate instanceof Date && !isNaN(startDate.getTime())) {
    startYear = startDate.getFullYear();
    startMonth = startDate.getMonth();
  } else if (typeof startDate === 'string') {
    const match = startDate.trim().match(/^(\d{4})-(\d{1,2})/);
    if (match) {
      startYear = parseInt(match[1], 10);
      startMonth = parseInt(match[2], 10) - 1;
    }
  } else if (transactions && transactions.length > 0) {
    let latestDate = null;
    for (const t of transactions) {
      if (t.date instanceof Date && !isNaN(t.date.getTime())) {
        if (!latestDate || t.date > latestDate) {
          latestDate = t.date;
        }
      }
    }
    if (latestDate) {
      const nextMonth = new Date(latestDate.getFullYear(), latestDate.getMonth() + 1, 1);
      startYear = nextMonth.getFullYear();
      startMonth = nextMonth.getMonth();
    }
  }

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
      troughIsStartingBalance = false;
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

  // Calculate emergency runway to 1 decimal, clamped >= 0
  const avgMonthlyExpenses = monthlyExpenses;
  const emergencyRunway = avgMonthlyExpenses > 0
    ? Math.max(0, Math.round((startingBalance / avgMonthlyExpenses) * 10) / 10)
    : 0;

  // Calculate runway from minimum projected balance to 1 decimal, clamped >= 0
  const runwayFromTrough = avgMonthlyExpenses > 0
    ? Math.max(0, Math.round((minBalance / avgMonthlyExpenses) * 10) / 10)
    : 0;

  const endingBalance = projections[projections.length - 1].balance;
  const totalNet = projections.reduce((sum, p) => sum + p.net, 0);

  return {
    projections,
    startingBalance: Math.round(startingBalance * 100) / 100,
    endingBalance: Math.round(endingBalance * 100) / 100,
    minBalance: Math.round(minBalance * 100) / 100,
    minBalanceMonth,
    minBalanceMonthName: troughIsStartingBalance
      ? 'Starting Balance'
      : (projections[minBalanceMonth]?.monthName || 'N/A'),
    totalNet12mo: Math.round(totalNet * 100) / 100,
    avgMonthlyIncome: Math.round(monthlyIncome * 100) / 100,
    avgMonthlyExpenses: Math.round(monthlyExpenses * 100) / 100,
    avgMonthlyNet: Math.round((monthlyIncome - monthlyExpenses) * 100) / 100,
    emergencyRunwayMonths: emergencyRunway,
    runwayFromTroughMonths: runwayFromTrough,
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
  let rollingExtra = Math.max(0, Number(monthlyExtra) || 0);

  // Deep copy debts with inputs clamped >= 0
  const remaining = (debts || []).map((d, idx) => {
    const bal = Math.max(0, Number(d.balance) || 0);
    return {
      name: d.name || `Debt ${idx + 1}`,
      balance: bal,
      apr: Math.max(0, Number(d.apr) || 0),
      minPayment: Math.max(0, Number(d.minPayment) || 0),
      originalBalance: bal,
      origIndex: idx,
      paidOff: bal <= 0.005,
      payoffMonth: bal <= 0.005 ? 0 : null
    };
  });

  const schedule = [];
  let month = 0;
  let totalInterestPaid = 0;
  let actualTotalPaid = 0;
  let unpayable = false;
  const maxMonths = 600; // 50 years safety cap

  while (remaining.some(d => !d.paidOff && d.balance > 0.005) && month < maxMonths) {
    month++;

    // Sort active debts with deterministic tie-breakers
    const active = remaining.filter(d => !d.paidOff && d.balance > 0.005);
    if (strategy === 'snowball') {
      active.sort((a, b) => (a.balance - b.balance) || (b.apr - a.apr) || (a.origIndex - b.origIndex));
    } else {
      active.sort((a, b) => (b.apr - a.apr) || (a.balance - b.balance) || (a.origIndex - b.origIndex));
    }

    // Track pre-interest balance to detect negative amortization
    for (const d of active) {
      d.prevBalance = d.balance;
    }

    // Accrue interest
    for (const d of active) {
      const monthlyRate = d.apr / 100 / 12;
      const interest = d.balance * monthlyRate;
      d.balance += interest;
      totalInterestPaid += interest;
    }

    // Pay minimums on all active debts; roll any unused minimum into extraRemaining same month
    let extraRemaining = rollingExtra;
    for (const d of active) {
      const payment = Math.min(d.minPayment, d.balance);
      d.balance -= payment;
      actualTotalPaid += payment;
      if (payment < d.minPayment) {
        extraRemaining += (d.minPayment - payment);
      }
    }

    // Spill extra cash down the priority order in the same month
    for (const target of active) {
      if (extraRemaining <= 0.005) break;
      if (target.balance > 0) {
        const extraPayment = Math.min(extraRemaining, target.balance);
        target.balance -= extraPayment;
        actualTotalPaid += extraPayment;
        extraRemaining -= extraPayment;
      }
    }

    // Check for newly paid off debts
    for (const d of remaining) {
      if (!d.paidOff && d.balance <= 0.005) {
        d.balance = 0;
        d.paidOff = true;
        d.payoffMonth = month;
        // Roll its minimum payment into extra for subsequent months
        rollingExtra += d.minPayment;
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

    // Detect negative amortization / zero progress across all active debts
    const stillActive = remaining.filter(d => !d.paidOff && d.balance > 0.005);
    if (
      stillActive.length > 0 &&
      stillActive.length === active.length &&
      active.every(d => d.balance >= d.prevBalance - 1e-9)
    ) {
      unpayable = true;
      break;
    }
  }

  if (remaining.some(d => !d.paidOff && d.balance > 0.005)) {
    unpayable = true;
  }

  const paidOff = !unpayable;
  const totalPrincipal = remaining.reduce((sum, d) => sum + d.originalBalance, 0);

  return {
    strategy,
    paidOff,
    unpayable,
    monthsToPayoff: paidOff ? month : null,
    payoffDate: paidOff ? formatMonthYear(month) : 'Unpayable',
    totalInterestPaid: Math.round(totalInterestPaid * 100) / 100,
    totalPaid: Math.round(actualTotalPaid * 100) / 100,
    totalPrincipal: Math.round(totalPrincipal * 100) / 100,
    schedule,
    debtPayoffOrder: remaining
      .filter(d => d.paidOff && d.payoffMonth > 0)
      .sort((a, b) => (a.payoffMonth - b.payoffMonth) || (a.origIndex - b.origIndex))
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

  if (snowball.unpayable && avalanche.unpayable) {
    return {
      snowball,
      avalanche,
      comparison: {
        unpayable: true,
        interestSavedWithAvalanche: 0,
        monthsSavedWithAvalanche: 0,
        recommendedStrategy: 'avalanche',
        recommendationReason: 'Current payments do not cover accruing interest or exceed 50 years. Increase your monthly payment to pay off these debts.'
      }
    };
  }

  if (snowball.unpayable && !avalanche.unpayable) {
    return {
      snowball,
      avalanche,
      comparison: {
        unpayable: false,
        interestSavedWithAvalanche: 0,
        monthsSavedWithAvalanche: 0,
        recommendedStrategy: 'avalanche',
        recommendationReason: 'Avalanche pays off your debts under this budget, while Snowball does not cover accruing interest.'
      }
    };
  }

  if (!snowball.unpayable && avalanche.unpayable) {
    return {
      snowball,
      avalanche,
      comparison: {
        unpayable: false,
        interestSavedWithAvalanche: 0,
        monthsSavedWithAvalanche: 0,
        recommendedStrategy: 'snowball',
        recommendationReason: 'Snowball pays off your debts under this budget, while Avalanche does not cover accruing interest.'
      }
    };
  }

  const interestSaved = snowball.totalInterestPaid - avalanche.totalInterestPaid;
  const monthsSaved = snowball.monthsToPayoff - avalanche.monthsToPayoff;

  return {
    snowball,
    avalanche,
    comparison: {
      unpayable: false,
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
 * @param {number | null} months
 * @returns {string}
 */
export function formatMonthYear(months) {
  if (months === null || months === undefined || !Number.isFinite(months)) {
    return 'Unpayable';
  }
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
