/**
 * CashLens Main Application
 * Wires together the engine, charts, and UI for the 6-step judge demo.
 * Zero external dependencies. Fully offline.
 */

import { parseCSV, generateCSVTemplate } from './engine/csv-parser.js';
import { listPresets, getPreset } from './engine/presets.js';
import { runFullDetection } from './engine/recurring-detector.js';
import {
  forecastCashFlow,
  comparePayoffStrategies,
  calculateCategoryBreakdown,
  calculateAverages,
  formatMonthYear
} from './engine/forecaster.js';
import {
  compareSavingsVehicles,
  calculateLeakRedirectImpact,
  calculateGoalFeasibility,
  calculateCompoundGrowth,
  generateQuantileBands
} from './engine/compound-simulator.js';
import {
  exportTransactionsCSV,
  exportRecurringCSV,
  exportForecastCSV,
  exportCategoryCSV,
  exportJSONSummary,
  downloadFile,
  generateFilename
} from './engine/export.js';
import { renderCashFlowChart, formatCurrencyFull } from './charts/cashflow-chart.js';
import { renderCategoryChart, renderCategoryDonut } from './charts/category-chart.js';
import { renderCompoundFanChart, renderComparisonChart } from './charts/compound-chart.js';
import { computeTakeaway } from './takeaway.js';

// ---------- Application State ----------
const state = {
  currentStep: 1,
  transactions: [],
  presetId: null,
  presetName: 'Custom CSV',
  startingBalance: 3000,
  monthlyExtra: 200,
  forecastParams: {
    incomeGrowthPct: 0,
    expenseGrowthPct: 0
  },
  detection: null,
  forecast: null,
  categoryBreakdown: null,
  debtComparison: null,
  compoundData: null,
  debts: [
    { name: 'Credit Card', balance: 2400, apr: 24.99, minPayment: 60 },
    { name: 'Car Loan', balance: 8500, apr: 6.5, minPayment: 180 },
    { name: 'Student Loan', balance: 12000, apr: 5.2, minPayment: 140 }
  ],
  goalParams: {
    principal: 5000,
    monthlyContribution: 200,
    years: 10,
    inflationRate: 2.5,
    hysaRate: 4.5,
    indexReturn: 7,
    indexVolatility: 15,
    target: 50000
  }
};

// ---------- DOM Helpers ----------
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);

function el(tag, className, innerHTML) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (innerHTML) e.innerHTML = innerHTML;
  return e;
}

function fmt(n) {
  return n.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
}

function fmtCompact(n) {
  const abs = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (abs >= 1000000) return `${sign}$${(abs / 1000000).toFixed(2)}M`;
  if (abs >= 10000) return `${sign}$${(abs / 1000).toFixed(1)}k`;
  return fmt(n);
}

function getMonthlyRecurringLeak() {
  const annualRecurring = state.detection?.summary?.annualRecurringSavings || 0;
  return Math.round((annualRecurring / 12) * 100) / 100;
}

// ---------- Theme ----------
function initTheme() {
  const saved = localStorage.getItem('cashlens-theme');
  const preferred = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  const theme = saved || preferred;
  document.documentElement.setAttribute('data-theme', theme);

  $('#themeToggle').addEventListener('click', () => {
    if (demoState.active) stopDemo();
    const current = document.documentElement.getAttribute('data-theme');
    const next = current === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem('cashlens-theme', next);
  });
}

// ---------- Step Navigation ----------
function initStepNav() {
  $$('.step-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      if (demoState.active) stopDemo();
      const step = parseInt(btn.dataset.step, 10);
      if (canNavigateToStep(step)) {
        goToStep(step);
      }
    });
  });
}

function canNavigateToStep(step) {
  if (step === 1) return true;
  if (step <= 3) return state.transactions.length > 0;
  if (step === 4) return state.transactions.length > 0;
  if (step === 5) return state.transactions.length > 0;
  if (step === 6) return state.transactions.length > 0;
  return false;
}

function updateStepButtons() {
  $$('.step-btn').forEach(btn => {
    const s = parseInt(btn.dataset.step, 10);
    btn.classList.toggle('active', s === state.currentStep);
    btn.classList.toggle('completed', s < state.currentStep && canNavigateToStep(s));
    btn.disabled = !canNavigateToStep(s);
  });
}

function goToStep(step) {
  state.currentStep = step;

  $$('.step-panel').forEach(p => p.classList.remove('active'));
  $(`#step${step}`).classList.add('active');

  updateStepButtons();

  // Render step content on demand
  if (step === 2) renderStep2();
  if (step === 3) renderStep3();
  if (step === 4) renderStep4();
  if (step === 5) renderStep5();
  if (step === 6) renderStep6();

  // Scroll to top of main content
  $('.main-content').scrollIntoView({ behavior: 'smooth' });
}

// ---------- Guided Demo Walkthrough ----------
const demoState = {
  active: false,
  timer: null,
  stepIndex: 0,
  steps: [1, 2, 3, 4, 5]
};

function initDemoButton() {
  const btn = $('#demoBtn');
  if (!btn) return;
  btn.addEventListener('click', () => {
    if (demoState.active) {
      stopDemo();
    } else {
      startDemo();
    }
  });
}

function startDemo() {
  stopDemo();
  demoState.active = true;
  demoState.stepIndex = 0;
  const btn = $('#demoBtn');
  if (btn) {
    btn.textContent = 'Stop demo';
    btn.classList.add('playing');
  }
  runDemoStep();
}

function stopDemo() {
  demoState.active = false;
  if (demoState.timer) {
    clearTimeout(demoState.timer);
    demoState.timer = null;
  }
  clearDemoHighlight();
  const btn = $('#demoBtn');
  if (btn) {
    btn.textContent = 'Show me';
    btn.classList.remove('playing');
  }
}

function clearDemoHighlight() {
  $$('.demo-highlight').forEach(el => el.classList.remove('demo-highlight'));
}

function runDemoStep() {
  if (!demoState.active) return;

  const step = demoState.steps[demoState.stepIndex];
  if (!step || !canNavigateToStep(step)) {
    stopDemo();
    return;
  }

  goToStep(step);
  highlightDemoInsight(step);

  demoState.stepIndex++;
  if (demoState.stepIndex >= demoState.steps.length) {
    demoState.timer = setTimeout(() => stopDemo(), 3000);
    return;
  }
  demoState.timer = setTimeout(() => runDemoStep(), 3500);
}

function highlightDemoInsight(step) {
  clearDemoHighlight();
  let target = null;

  if (step === 1) {
    target = $('#dataSummary') || $('#presetGrid');
  } else if (step === 2) {
    target = $('#step2Content .stat-row') || $('#step2Content .callout');
  } else if (step === 3) {
    target = $('#step3Content .stat-row') || $('#step3Content .callout');
  } else if (step === 4) {
    target = $('#debtResults .stat-row') || $('#debtResults .callout');
  } else if (step === 5) {
    target = $('#goalResults .stat-row') || $('#goalResults .callout');
  }

  if (!target) {
    target = $(`#step${step} .stat-row`) || $(`#step${step} .callout`) || $(`#step${step} .card`);
  }
  if (target) {
    target.classList.add('demo-highlight');
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
}

// ---------- Step 1: Data Source ----------
function initStep1() {
  renderPresetCards();
  initUploadZone();

  $('#analyzeBtn').addEventListener('click', () => {
    runAnalysis();
    goToStep(2);
  });

  $('#downloadTemplateBtn').addEventListener('click', () => {
    downloadFile(generateCSVTemplate(), 'cashlens-template.csv', 'text/csv');
  });

  $('#browseBtn').addEventListener('click', () => {
    $('#csvFileInput').click();
  });

  $('#csvFileInput').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (file) handleFileUpload(file);
  });
}

function renderPresetCards() {
  const grid = $('#presetGrid');
  grid.innerHTML = '';
  const presets = listPresets();

  const icons = {
    book: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 19.5A2.5 2.5 0 016.5 17H20M4 19.5A2.5 2.5 0 006.5 22H20V2H6.5A2.5 2.5 0 004 4.5v15z"/></svg>',
    graduation: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 10L12 5 2 10l10 5 10-5z"/><path d="M6 12v5c0 1.5 3 3 6 3s6-1.5 6-3v-5"/></svg>',
    briefcase: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 7V5a2 2 0 00-2-2h-4a2 2 0 00-2 2v2"/></svg>',
    home: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2V9z"/><path d="M9 22V12h6v10"/></svg>'
  };

  for (const preset of presets) {
    // Generate a quick preview to show stats
    const preview = getPreset(preset.id);
    const txns = preview.transactions;
    const avg = calculateAverages(txns);
    // Count unique subscription merchants, not individual transaction charges
    const subMerchants = new Set(
      txns.filter(t => t.category === 'Subscription').map(t => t.description)
    );
    const subCount = subMerchants.size;

    const card = el('button', 'preset-card');
    card.dataset.presetId = preset.id;
    card.innerHTML = `
      <div class="preset-icon">${icons[preset.icon] || icons.briefcase}</div>
      <h3>${preset.name}</h3>
      <p>${preset.description}</p>
      <div class="preset-stats">
        <div class="preset-stat">
          <div class="preset-stat-value">${txns.length}</div>
          <div class="preset-stat-label">Transactions</div>
        </div>
        <div class="preset-stat">
          <div class="preset-stat-value">${fmtCompact(avg.avgIncome)}</div>
          <div class="preset-stat-label">Avg Income/mo</div>
        </div>
        <div class="preset-stat">
          <div class="preset-stat-value">${subCount}</div>
          <div class="preset-stat-label">Subscriptions</div>
        </div>
      </div>
    `;
    card.addEventListener('click', () => selectPreset(preset.id));
    grid.appendChild(card);
  }
}

function showUploadMessage(message, type = 'danger') {
  const box = $('#uploadError');
  if (!box) return;
  box.className = `callout callout-${type}`;
  box.textContent = message;
}

function clearUploadMessage() {
  const box = $('#uploadError');
  if (!box) return;
  box.className = 'callout callout-danger hidden';
  box.textContent = '';
}

function selectPreset(presetId) {
  if (demoState.active) stopDemo();
  $$('.preset-card').forEach(c => c.classList.remove('selected'));
  $(`.preset-card[data-preset-id="${presetId}"]`)?.classList.add('selected');

  const preset = getPreset(presetId);
  if (!preset) return;

  clearUploadMessage();

  state.transactions = preset.transactions;
  state.presetId = presetId;
  state.presetName = preset.info.name;
  state.startingBalance = preset.startingBalance;
  state.debts = preset.debts;
  state.forecastParams = { incomeGrowthPct: 0, expenseGrowthPct: 0 };

  runAnalysis();
  updateStepButtons();
  showDataSummary();
}

function handleFileUpload(file) {
  if (demoState.active) stopDemo();
  const reader = new FileReader();
  reader.onload = (e) => {
    const text = e.target.result;
    const { transactions, errors } = parseCSV(text);

    if (errors.length > 0 && transactions.length === 0) {
      showUploadMessage(`Could not parse CSV: ${errors.slice(0, 3).join('; ')}`, 'danger');
      return;
    }

    if (transactions.length === 0) {
      showUploadMessage('No valid transactions found in CSV. Check that date and amount columns are present.', 'danger');
      return;
    }

    state.transactions = transactions;
    state.presetId = null;
    state.presetName = file.name.replace(/\.csv$/i, '');
    state.startingBalance = 3000;
    state.forecastParams = { incomeGrowthPct: 0, expenseGrowthPct: 0 };
    state.debts = [
      { name: 'Credit Card', balance: 2400, apr: 24.99, minPayment: 60 },
      { name: 'Car Loan', balance: 8500, apr: 6.5, minPayment: 180 },
      { name: 'Student Loan', balance: 12000, apr: 5.2, minPayment: 140 }
    ];

    $$('.preset-card').forEach(c => c.classList.remove('selected'));

    if (errors.length > 0) {
      showUploadMessage(`Loaded ${transactions.length} transactions (${errors.length} row${errors.length === 1 ? '' : 's'} skipped: ${errors.slice(0, 2).join('; ')}).`, 'warning');
    } else {
      clearUploadMessage();
    }

    runAnalysis();
    updateStepButtons();
    showDataSummary();
  };
  reader.readAsText(file);
}

function initUploadZone() {
  const zone = $('#uploadZone');

  zone.addEventListener('dragover', (e) => {
    e.preventDefault();
    zone.classList.add('dragover');
  });

  zone.addEventListener('dragleave', () => {
    zone.classList.remove('dragover');
  });

  zone.addEventListener('drop', (e) => {
    e.preventDefault();
    zone.classList.remove('dragover');
    const file = e.dataTransfer.files[0];
    if (file && /\.csv$/i.test(file.name)) {
      handleFileUpload(file);
    } else if (file) {
      showUploadMessage('Please upload a .csv file.', 'danger');
    }
  });
}

function renderStep1Preview() {
  const previewWrap = $('#step1Preview');
  if (!previewWrap || !state.forecast) return;
  previewWrap.innerHTML = `
    <div class="step1-preview-title">Live 12-Month Cash-Flow Preview (${escapeHtml(state.presetName)})</div>
    <div class="chart-container" id="step1PreviewChart"></div>
  `;
  renderCashFlowChart($('#step1PreviewChart'), state.forecast.projections, { width: 800, height: 280 });
}

function showDataSummary() {
  const summary = $('#dataSummary');
  const grid = $('#dataSummaryGrid');
  summary.classList.remove('hidden');

  const txns = state.transactions;
  const avg = calculateAverages(txns);
  const dates = txns.map(t => t.date).sort((a, b) => a - b);
  const dateRange = dates.length > 0
    ? `${dates[0].toLocaleDateString('en-US', { month: 'short', year: 'numeric' })} - ${dates[dates.length - 1].toLocaleDateString('en-US', { month: 'short', year: 'numeric' })}`
    : 'N/A';

  const totalIncome = txns.filter(t => t.amount > 0).reduce((s, t) => s + t.amount, 0);
  const totalExpenses = txns.filter(t => t.amount < 0).reduce((s, t) => s + Math.abs(t.amount), 0);

  grid.innerHTML = `
    <div class="summary-item">
      <div class="summary-item-value">${txns.length}</div>
      <div class="summary-item-label">Transactions</div>
    </div>
    <div class="summary-item">
      <div class="summary-item-value">${dateRange}</div>
      <div class="summary-item-label">Date Range</div>
    </div>
    <div class="summary-item">
      <div class="summary-item-value" style="color:var(--success)">${fmtCompact(totalIncome)}</div>
      <div class="summary-item-label">Total Income</div>
    </div>
    <div class="summary-item">
      <div class="summary-item-value" style="color:var(--danger)">${fmtCompact(totalExpenses)}</div>
      <div class="summary-item-label">Total Expenses</div>
    </div>
    <div class="summary-item">
      <div class="summary-item-value" style="color:var(--accent-text)">${fmtCompact(avg.avgNet)}/mo</div>
      <div class="summary-item-label">Avg Net Cash Flow</div>
    </div>
  `;

  // Add starting balance input below the summary grid
  let balanceInput = $('#startingBalanceInput');
  if (!balanceInput) {
    const balanceDiv = document.createElement('div');
    balanceDiv.className = 'form-group';
    balanceDiv.style.marginTop = '16px';
    balanceDiv.innerHTML = `
      <label for="startingBalanceInput">Starting Balance ($)</label>
      <input type="number" id="startingBalanceInput" value="${state.startingBalance}" min="0" step="100" style="max-width:200px">
      <span class="form-hint">Your current bank balance, used for cash-flow forecasting</span>
    `;
    grid.parentNode.insertBefore(balanceDiv, grid.nextSibling);
    balanceInput = $('#startingBalanceInput');
    const onBalanceUpdate = (e) => {
      const val = parseFloat(e.target.value);
      state.startingBalance = Number.isFinite(val) ? Math.max(0, val) : 0;
      runAnalysis();
      renderStep1Preview();
    };
    balanceInput.addEventListener('change', onBalanceUpdate);
    balanceInput.addEventListener('input', onBalanceUpdate);
  } else {
    balanceInput.value = state.startingBalance;
  }

  renderStep1Preview();

  $('#analyzeBtn').textContent = `Explore ${state.presetName} Report`;
}

// ---------- Analysis Engine ----------
function runAnalysis() {
  const txns = state.transactions;

  state.detection = runFullDetection(txns);
  state.forecast = forecastCashFlow(txns, {
    startingBalance: state.startingBalance,
    incomeGrowthRate: state.forecastParams.incomeGrowthPct / 100,
    expenseGrowthRate: state.forecastParams.expenseGrowthPct / 100
  });
  state.categoryBreakdown = calculateCategoryBreakdown(txns);
  state.debtComparison = comparePayoffStrategies(state.debts, state.monthlyExtra);

  // Compound data: feed ONLY recurring monthly leak (annualRecurringSavings / 12)
  const monthlyLeak = getMonthlyRecurringLeak();
  state.compoundData = {
    vehicles: compareSavingsVehicles({
      principal: state.goalParams.principal,
      monthlyContribution: state.goalParams.monthlyContribution,
      years: state.goalParams.years,
      inflationRate: state.goalParams.inflationRate,
      hysaRate: state.goalParams.hysaRate,
      indexReturn: state.goalParams.indexReturn,
      indexVolatility: state.goalParams.indexVolatility,
      seed: 12345
    }),
    leakImpact: calculateLeakRedirectImpact({
      monthlyLeakAmount: monthlyLeak,
      baseMonthlyContribution: state.goalParams.monthlyContribution,
      years: state.goalParams.years,
      annualRate: state.goalParams.indexReturn,
      inflationRate: state.goalParams.inflationRate,
      currentSavings: state.goalParams.principal
    }),
    goal: calculateGoalFeasibility({
      target: state.goalParams.target,
      principal: state.goalParams.principal,
      monthlyContribution: state.goalParams.monthlyContribution + monthlyLeak,
      annualRate: state.goalParams.indexReturn,
      inflationRate: state.goalParams.inflationRate
    })
  };

  renderVerdictBanner();
}

// ---------- Live Verdict Banner ----------
function renderVerdictBanner() {
  const banner = $('#verdictBanner');
  const headlineEl = $('#verdictHeadline');
  const itemsEl = $('#verdictItems');
  if (!banner || !headlineEl || !itemsEl) return;

  const takeaway = computeTakeaway({
    detection: state.detection,
    forecast: state.forecast,
    debtComparison: state.debtComparison,
    compoundData: state.compoundData,
    debts: state.debts,
    presetName: state.presetName
  });

  banner.className = `verdict-banner tone-${takeaway.tone}`;
  headlineEl.textContent = takeaway.headline;

  itemsEl.innerHTML = takeaway.items.map(item => `
    <div class="verdict-item tone-${item.tone}">
      <div class="verdict-item-label">${escapeHtml(item.label)}</div>
      <div class="verdict-item-value">${escapeHtml(item.value)}</div>
      <div class="verdict-item-detail">${escapeHtml(item.detail)}</div>
    </div>
  `).join('');
}

// ---------- Step 2: Subscription Creep ----------
function renderStep2() {
  const container = $('#step2Content');
  const d = state.detection;
  if (!d) { container.innerHTML = '<p>No data analyzed yet.</p>'; return; }

  const s = d.summary;

  let html = `
    <div class="stat-row">
      <div class="stat-card">
        <div class="stat-card-label">Recurring Charges</div>
        <div class="stat-card-value accent">${s.totalRecurring}</div>
        <div class="stat-card-sub">${s.totalSubscriptions} subscriptions detected</div>
      </div>
      <div class="stat-card">
        <div class="stat-card-label">Monthly Recurring Cost</div>
        <div class="stat-card-value negative">${fmt(s.monthlyRecurringCost)}</div>
        <div class="stat-card-sub">${fmt(s.annualizedRecurringCost)}/year</div>
      </div>
      <div class="stat-card">
        <div class="stat-card-label">Price Hikes Found</div>
        <div class="stat-card-value warning">${s.totalPriceHikes}</div>
        <div class="stat-card-sub">Subscription creep detected</div>
      </div>
      <div class="stat-card">
        <div class="stat-card-label">Annual Savings Potential</div>
        <div class="stat-card-value positive">${fmt(s.totalAnnualizedSavings)}</div>
        <div class="stat-card-sub">Recurring: ${fmt(s.annualRecurringSavings)}/yr + One-time recoverable: ${fmt(s.oneTimeRecoverableSavings)}</div>
      </div>
    </div>
  `;

  // Price hike callout
  const hikesFound = d.recurring.filter(r => r.hasPriceHike);
  if (hikesFound.length > 0) {
    html += `<div class="callout callout-warning">
      <svg class="callout-icon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"><path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
      <div><strong>Subscription Creep Alert:</strong> ${hikesFound.length} service${hikesFound.length === 1 ? '' : 's'} raised prices during this period. ${hikesFound.map(r => `${escapeHtml(r.displayName)} (+${fmt(r.totalPriceIncrease)}/mo)`).join(', ')}.</div>
    </div>`;
  }

  // Duplicate charges callout
  if (d.duplicates.length > 0) {
    html += `<div class="callout callout-danger">
      <svg class="callout-icon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
      <div><strong>Duplicate Charges Detected:</strong> ${d.duplicates.length} potential double-billing${d.duplicates.length === 1 ? '' : 's'} found. ${d.duplicates.map(dup => `${escapeHtml(dup.displayName)} (${fmt(dup.amount)})`).join(', ')}. Contact merchants for refunds.</div>
    </div>`;
  }

  // Fee leaks callout
  if (d.feeLeaks.length > 0) {
    const totalFees = d.feeLeaks.reduce((sum, f) => sum + f.totalAmount, 0);
    html += `<div class="callout callout-danger">
      <svg class="callout-icon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2v20M17 5H9.5a3.5 3.5 0 000 7h5a3.5 3.5 0 010 7H6"/></svg>
      <div><strong>Fee Leaks:</strong> ${d.feeLeaks.length} type${d.feeLeaks.length === 1 ? '' : 's'} of avoidable fees totaling ${fmt(totalFees)}. Annualized impact: ${fmt(d.feeLeaks.reduce((sum, f) => sum + f.annualizedImpact, 0))}.</div>
    </div>`;
  }

  // Recurring charges table
  html += `<div class="card">
    <div class="card-header"><span class="card-title">Detected Recurring Charges</span></div>
    <div class="table-wrapper">
      <table>
        <thead><tr>
          <th>Merchant</th><th class="text-right">Occurrences</th><th class="text-right">Monthly</th>
          <th class="text-right">Annualized</th><th class="text-right">Price Hike</th><th>Category</th>
        </tr></thead>
        <tbody>
          ${d.recurring.map(r => `
            <tr>
              <td><strong>${escapeHtml(r.displayName)}</strong></td>
              <td class="text-right">${r.occurrenceCount}x</td>
              <td class="text-right">${fmt(r.currentMonthlyCost)}</td>
              <td class="text-right">${fmt(r.annualizedCost)}</td>
              <td class="text-right">${r.hasPriceHike ? `<span class="badge badge-warning">+${fmt(r.totalPriceIncrease)}/mo</span>` : '<span style="color:var(--text-tertiary)">None</span>'}</td>
              <td><span class="badge badge-accent">${escapeHtml(r.category)}</span></td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  </div>`;

  // Price hike detail cards
  if (hikesFound.length > 0) {
    html += `<div class="card">
      <div class="card-header"><span class="card-title">Price Hike Timeline</span></div>
      ${hikesFound.map(r => `
        <div style="margin-bottom:16px;padding:16px;background:var(--bg-tertiary);border-radius:var(--radius-md)">
          <strong>${escapeHtml(r.displayName)}</strong>
          <span style="color:var(--text-secondary);font-size:0.85rem;margin-left:8px">
            ${fmt(r.minAmount)} &rarr; ${fmt(r.maxAmount)}/mo
          </span>
          <div style="margin-top:8px;font-size:0.85rem;color:var(--text-secondary)">
            ${r.priceHikes.map(h => `
              <span class="badge badge-warning" style="margin-right:8px">
                ${escapeHtml(h.date)}: ${fmt(h.fromAmount)} &rarr; ${fmt(h.toAmount)} (+${h.percentIncrease}%)
              </span>
            `).join('')}
          </div>
        </div>
      `).join('')}
    </div>`;
  }

  // Category breakdown chart
  html += `<div class="card">
    <div class="card-header"><span class="card-title">Spending by Category</span></div>
    <div class="chart-container" id="categoryChart"></div>
  </div>`;

  // Step navigation
  html += renderStepActions(2);

  container.innerHTML = html;

  // Render charts after DOM insertion
  renderCategoryChart($('#categoryChart'), state.categoryBreakdown);

  bindStepActions(container);
}

// ---------- Step 3: Cash Flow ----------
function renderStep3() {
  const container = $('#step3Content');
  const f = state.forecast;
  if (!f) { container.innerHTML = '<p>No data analyzed yet.</p>'; return; }

  const runwayDisplay = f.emergencyRunwayMonths.toFixed(1);
  const troughPrep = f.minBalanceMonthName === 'Starting Balance' ? 'at' : 'in';

  let html = `
    <div class="card">
      <div class="card-header"><span class="card-title">Forecast Assumptions</span></div>
      <div class="form-grid" style="margin-bottom:0">
        <div class="form-group">
          <label for="step3StartingBalance">Starting Balance ($)</label>
          <input type="number" id="step3StartingBalance" value="${state.startingBalance}" min="0" step="100">
        </div>
        <div class="form-group">
          <label for="step3IncomeGrowth">Monthly Income Growth (%)</label>
          <input type="number" id="step3IncomeGrowth" value="${state.forecastParams.incomeGrowthPct}" min="-20" max="50" step="0.1">
        </div>
        <div class="form-group">
          <label for="step3ExpenseGrowth">Monthly Expense Growth (%)</label>
          <input type="number" id="step3ExpenseGrowth" value="${state.forecastParams.expenseGrowthPct}" min="-20" max="50" step="0.1">
        </div>
        <div class="form-group" style="justify-content:flex-end">
          <button class="btn btn-primary" id="updateForecastBtn">Update Forecast</button>
        </div>
      </div>
    </div>

    <div class="stat-row">
      <div class="stat-card">
        <div class="stat-card-label">Avg Monthly Income</div>
        <div class="stat-card-value positive">${fmt(f.avgMonthlyIncome)}</div>
      </div>
      <div class="stat-card">
        <div class="stat-card-label">Avg Monthly Expenses</div>
        <div class="stat-card-value negative">${fmt(f.avgMonthlyExpenses)}</div>
      </div>
      <div class="stat-card">
        <div class="stat-card-label">Avg Monthly Net</div>
        <div class="stat-card-value ${f.avgMonthlyNet >= 0 ? 'positive' : 'negative'}">${fmt(f.avgMonthlyNet)}</div>
      </div>
      <div class="stat-card">
        <div class="stat-card-label">Emergency Runway</div>
        <div class="stat-card-value accent">${runwayDisplay} month${runwayDisplay === '1.0' ? '' : 's'}</div>
        <div class="stat-card-sub">At current balance of ${fmt(f.startingBalance)}</div>
      </div>
    </div>

    <div class="callout ${f.minBalance < 0 ? 'callout-danger' : f.minBalance < f.startingBalance * 0.5 ? 'callout-warning' : 'callout-success'}">
      <svg class="callout-icon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 3v18h18"/><path d="M18 17V9M13 17V5M8 17v-3"/></svg>
      <div><strong>Minimum Balance Trough:</strong> Projected low of <strong>${fmt(f.minBalance)}</strong> ${troughPrep} <strong>${escapeHtml(f.minBalanceMonthName)}</strong>.
      ${f.minBalance < 0 ? ' Your balance goes negative. Consider reducing expenses or building income.' : f.endingBalance > f.startingBalance ? ` You end the year at ${fmt(f.endingBalance)}, a gain of ${fmt(f.endingBalance - f.startingBalance)}.` : ''}</div>
    </div>

    <div class="card">
      <div class="card-header"><span class="card-title">12-Month Balance Projection</span></div>
      <div class="chart-container" id="cashflowChart"></div>
    </div>

    <div class="card">
      <div class="card-header"><span class="card-title">Monthly Projection Detail</span></div>
      <div class="table-wrapper">
        <table>
          <thead><tr><th>Month</th><th class="text-right">Income</th><th class="text-right">Expenses</th><th class="text-right">Net</th><th class="text-right">Balance</th></tr></thead>
          <tbody>
            ${f.projections.map(p => `
              <tr>
                <td>${escapeHtml(p.monthName)}</td>
                <td class="text-right text-positive">${fmt(p.income)}</td>
                <td class="text-right text-negative">${fmt(p.expenses)}</td>
                <td class="text-right ${p.net >= 0 ? 'text-positive' : 'text-negative'}">${fmt(p.net)}</td>
                <td class="text-right"><strong>${fmt(p.balance)}</strong></td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>

    <div class="card">
      <div class="card-header"><span class="card-title">Spending Categories</span></div>
      <div class="chart-container" id="categoryDonut"></div>
    </div>
  `;

  html += renderStepActions(3);
  container.innerHTML = html;

  const applyForecastChanges = () => {
    const sbVal = parseFloat($('#step3StartingBalance').value);
    const incVal = parseFloat($('#step3IncomeGrowth').value);
    const expVal = parseFloat($('#step3ExpenseGrowth').value);
    state.startingBalance = Number.isFinite(sbVal) ? Math.max(0, sbVal) : 0;
    state.forecastParams.incomeGrowthPct = Number.isFinite(incVal) ? Math.max(-20, Math.min(50, incVal)) : 0;
    state.forecastParams.expenseGrowthPct = Number.isFinite(expVal) ? Math.max(-20, Math.min(50, expVal)) : 0;
    const step1Bal = $('#startingBalanceInput');
    if (step1Bal) step1Bal.value = state.startingBalance;
    runAnalysis();
    renderStep1Preview();
    renderStep3();
  };

  $('#updateForecastBtn').addEventListener('click', applyForecastChanges);
  $('#step3StartingBalance').addEventListener('change', applyForecastChanges);
  $('#step3IncomeGrowth').addEventListener('change', applyForecastChanges);
  $('#step3ExpenseGrowth').addEventListener('change', applyForecastChanges);

  renderCashFlowChart($('#cashflowChart'), f.projections);
  renderCategoryDonut($('#categoryDonut'), state.categoryBreakdown);

  bindStepActions(container);
}

// ---------- Step 4: Debt Payoff ----------
function renderStep4() {
  const container = $('#step4Content');

  let html = `
    <div class="card">
      <div class="card-header">
        <span class="card-title">Your Debts</span>
        <button class="btn btn-secondary btn-sm" id="addDebtBtn">+ Add Debt</button>
      </div>
      <div id="debtRows">
        ${state.debts.length > 0
          ? state.debts.map((d, i) => renderDebtRow(d, i)).join('')
          : '<div class="empty-state" style="padding:24px"><p>No debts entered. Click "+ Add Debt" to model a payoff plan.</p></div>'}
      </div>
      <div class="form-grid" style="margin-top:16px">
        <div class="form-group">
          <label for="monthlyExtra">Extra Monthly Payment</label>
          <input type="number" id="monthlyExtra" value="${state.monthlyExtra}" min="0" step="50">
          <span class="form-hint">Amount beyond minimum payments</span>
        </div>
        <div class="form-group" style="justify-content:flex-end">
          <button class="btn btn-primary" id="calculateDebtBtn">Compare Strategies</button>
        </div>
      </div>
    </div>
    <div id="debtResults"></div>
  `;

  html += renderStepActions(4);
  container.innerHTML = html;

  // Bind debt form events: always readDebtInputs() before mutating state.debts
  $('#addDebtBtn').addEventListener('click', () => {
    readDebtInputs();
    state.debts.push({ name: 'New Debt', balance: 1000, apr: 15, minPayment: 50 });
    state.debtComparison = comparePayoffStrategies(state.debts, state.monthlyExtra);
    renderStep4();
    renderVerdictBanner();
  });

  $('#calculateDebtBtn').addEventListener('click', () => {
    readDebtInputs();
    state.debtComparison = comparePayoffStrategies(state.debts, state.monthlyExtra);
    renderDebtResults();
    renderVerdictBanner();
  });

  bindDebtRowEvents();
  bindStepActions(container);

  state.debtComparison = comparePayoffStrategies(state.debts, state.monthlyExtra);
  renderDebtResults();
}

function renderDebtRow(debt, index) {
  return `
    <div class="debt-row" data-index="${index}">
      <input type="text" class="debt-name" value="${escapeHtml(debt.name)}" placeholder="Debt name" aria-label="Debt name">
      <input type="number" class="debt-balance" value="${debt.balance}" min="0" step="100" placeholder="Balance" aria-label="Balance">
      <input type="number" class="debt-apr" value="${debt.apr}" min="0" max="100" step="0.01" placeholder="APR %" aria-label="APR percent">
      <input type="number" class="debt-min" value="${debt.minPayment}" min="0" step="10" placeholder="Min payment" aria-label="Minimum payment">
      <button class="debt-remove" aria-label="Remove debt" title="Remove">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
      </button>
    </div>
  `;
}

function bindDebtRowEvents() {
  $$('.debt-remove').forEach(btn => {
    btn.addEventListener('click', (e) => {
      readDebtInputs();
      const row = e.target.closest('.debt-row');
      const index = parseInt(row.dataset.index, 10);
      state.debts.splice(index, 1);
      state.debtComparison = comparePayoffStrategies(state.debts, state.monthlyExtra);
      renderStep4();
      renderVerdictBanner();
    });
  });
}

function readDebtInputs() {
  const rows = $$('.debt-row');
  if (rows.length > 0) {
    state.debts = Array.from(rows).map((row, i) => ({
      name: row.querySelector('.debt-name').value || `Debt ${i + 1}`,
      balance: Math.max(0, parseFloat(row.querySelector('.debt-balance').value) || 0),
      apr: Math.max(0, parseFloat(row.querySelector('.debt-apr').value) || 0),
      minPayment: Math.max(0, parseFloat(row.querySelector('.debt-min').value) || 0)
    }));
  }
  const extraEl = $('#monthlyExtra');
  if (extraEl) {
    const extraVal = parseFloat(extraEl.value);
    state.monthlyExtra = Number.isFinite(extraVal) ? Math.max(0, extraVal) : 0;
  }
}

function renderDebtResults() {
  const container = $('#debtResults');
  if (state.debts.length === 0) {
    container.innerHTML = `
      <div class="card">
        <div class="empty-state">
          <h3>No debts entered</h3>
          <p>Add one or more debts above to compare Snowball vs Avalanche payoff timelines and interest savings.</p>
        </div>
      </div>
    `;
    return;
  }

  const c = state.debtComparison;
  if (!c) return;

  const comp = c.comparison;
  const winner = comp.recommendedStrategy;
  const anyUnpayable = c.snowball.unpayable || c.avalanche.unpayable;

  let html = '';

  if (anyUnpayable) {
    html += `
      <div class="callout callout-danger" role="alert">
        <svg class="callout-icon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
        <div><strong>Unpayable Debt Warning (Negative Amortization):</strong> ${escapeHtml(comp.recommendationReason)}</div>
      </div>
    `;
  } else {
    html += `
      <div class="callout ${winner === 'avalanche' ? 'callout-info' : 'callout-success'}">
        <svg class="callout-icon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 11-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
        <div><strong>Recommendation: ${winner === 'avalanche' ? 'Avalanche' : 'Snowball'} Method.</strong> ${escapeHtml(comp.recommendationReason)}</div>
      </div>
    `;
  }

  html += `
    <div class="stat-row">
      <div class="stat-card" style="border-color:${!anyUnpayable && winner === 'snowball' ? 'var(--accent)' : 'var(--border-color)'}">
        <div class="stat-card-label">Snowball (Smallest First)</div>
        <div class="stat-card-value ${c.snowball.unpayable ? 'negative' : ''}">${c.snowball.unpayable ? 'Unpayable' : formatMonthYear(c.snowball.monthsToPayoff)}</div>
        <div class="stat-card-sub">${c.snowball.unpayable ? `Cash paid before stop: ${fmt(c.snowball.totalPaid)}` : `Interest paid: ${fmt(c.snowball.totalInterestPaid)}`}</div>
        ${!c.snowball.unpayable && winner === 'snowball' ? '<span class="badge badge-success" style="margin-top:8px">Recommended</span>' : ''}
      </div>
      <div class="stat-card" style="border-color:${!anyUnpayable && winner === 'avalanche' ? 'var(--accent)' : 'var(--border-color)'}">
        <div class="stat-card-label">Avalanche (Highest APR First)</div>
        <div class="stat-card-value ${c.avalanche.unpayable ? 'negative' : ''}">${c.avalanche.unpayable ? 'Unpayable' : formatMonthYear(c.avalanche.monthsToPayoff)}</div>
        <div class="stat-card-sub">${c.avalanche.unpayable ? `Cash paid before stop: ${fmt(c.avalanche.totalPaid)}` : `Interest paid: ${fmt(c.avalanche.totalInterestPaid)}`}</div>
        ${!c.avalanche.unpayable && winner === 'avalanche' ? '<span class="badge badge-success" style="margin-top:8px">Recommended</span>' : ''}
      </div>
      <div class="stat-card">
        <div class="stat-card-label">Avalanche Saves</div>
        <div class="stat-card-value ${anyUnpayable ? 'negative' : 'positive'}">${anyUnpayable ? 'N/A' : fmt(Math.abs(comp.interestSavedWithAvalanche))}</div>
        <div class="stat-card-sub">${anyUnpayable
          ? 'Increase monthly payment to compare'
          : comp.monthsSavedWithAvalanche > 0
            ? `${comp.monthsSavedWithAvalanche} months sooner`
            : comp.monthsSavedWithAvalanche < 0
              ? `${Math.abs(comp.monthsSavedWithAvalanche)} months later`
              : 'Same timeline'} ${anyUnpayable ? '' : 'vs snowball'}</div>
      </div>
    </div>

    <div class="card">
      <div class="card-header"><span class="card-title">Payoff Order Comparison</span></div>
      <div class="payoff-grid">
        <div>
          <h4 style="margin-bottom:12px;color:var(--text-secondary);font-size:0.9rem">Snowball Order</h4>
          ${c.snowball.debtPayoffOrder.length > 0 ? c.snowball.debtPayoffOrder.map((d, i) => `
            <div style="display:flex;align-items:center;gap:12px;padding:8px 0;border-bottom:1px solid var(--border-color)">
              <span style="width:28px;height:28px;border-radius:50%;background:var(--accent-light);color:var(--accent-text);display:flex;align-items:center;justify-content:center;font-weight:700;font-size:0.8rem">${i + 1}</span>
              <span style="flex:1">${escapeHtml(d.name)}</span>
              <span style="color:var(--text-tertiary);font-size:0.85rem">Month ${d.payoffMonth}</span>
            </div>
          `).join('') : '<p style="color:var(--text-tertiary);font-size:0.85rem">No debts paid off under current payment budget.</p>'}
        </div>
        <div>
          <h4 style="margin-bottom:12px;color:var(--text-secondary);font-size:0.9rem">Avalanche Order</h4>
          ${c.avalanche.debtPayoffOrder.length > 0 ? c.avalanche.debtPayoffOrder.map((d, i) => `
            <div style="display:flex;align-items:center;gap:12px;padding:8px 0;border-bottom:1px solid var(--border-color)">
              <span style="width:28px;height:28px;border-radius:50%;background:var(--accent-light);color:var(--accent-text);display:flex;align-items:center;justify-content:center;font-weight:700;font-size:0.8rem">${i + 1}</span>
              <span style="flex:1">${escapeHtml(d.name)}</span>
              <span style="color:var(--text-tertiary);font-size:0.85rem">Month ${d.payoffMonth}</span>
            </div>
          `).join('') : '<p style="color:var(--text-tertiary);font-size:0.85rem">No debts paid off under current payment budget.</p>'}
        </div>
      </div>
    </div>
  `;

  container.innerHTML = html;
}

// ---------- Step 5: Compound Goals ----------
function renderStep5() {
  const container = $('#step5Content');
  const gp = state.goalParams;
  const cd = state.compoundData;

  let html = `
    <div class="card">
      <div class="card-header"><span class="card-title">Goal Parameters</span></div>
      <div class="form-grid">
        <div class="form-group">
          <label for="goalPrincipal">Starting Savings</label>
          <input type="number" id="goalPrincipal" value="${gp.principal}" min="0" step="500">
        </div>
        <div class="form-group">
          <label for="goalMonthly">Monthly Contribution</label>
          <input type="number" id="goalMonthly" value="${gp.monthlyContribution}" min="0" step="50">
        </div>
        <div class="form-group">
          <label for="goalYears">Time Horizon (Years)</label>
          <input type="number" id="goalYears" value="${gp.years}" min="1" max="50" step="1">
        </div>
        <div class="form-group">
          <label for="goalTarget">Savings Goal</label>
          <input type="number" id="goalTarget" value="${gp.target}" min="0" step="1000">
        </div>
        <div class="form-group">
          <label for="goalInflation">Inflation Rate (%)</label>
          <input type="number" id="goalInflation" value="${gp.inflationRate}" min="0" max="20" step="0.1">
        </div>
        <div class="form-group">
          <label for="goalHysa">HYSA Rate (%)</label>
          <input type="number" id="goalHysa" value="${gp.hysaRate}" min="0" max="20" step="0.1">
        </div>
        <div class="form-group">
          <label for="goalIndex">Index Fund Return (%)</label>
          <input type="number" id="goalIndex" value="${gp.indexReturn}" min="0" max="30" step="0.5">
        </div>
        <div class="form-group" style="justify-content:flex-end">
          <button class="btn btn-primary" id="recalculateGoalBtn">Recalculate</button>
        </div>
      </div>
    </div>
    <div id="goalResults"></div>
  `;

  html += renderStepActions(5);
  container.innerHTML = html;

  $('#recalculateGoalBtn').addEventListener('click', () => {
    const pVal = parseFloat($('#goalPrincipal').value);
    const mVal = parseFloat($('#goalMonthly').value);
    const yVal = parseInt($('#goalYears').value, 10);
    const tVal = parseFloat($('#goalTarget').value);
    const infVal = parseFloat($('#goalInflation').value);
    const hysaVal = parseFloat($('#goalHysa').value);
    const idxVal = parseFloat($('#goalIndex').value);
    gp.principal = Number.isFinite(pVal) ? Math.max(0, pVal) : 0;
    gp.monthlyContribution = Number.isFinite(mVal) ? Math.max(0, mVal) : 0;
    gp.years = Math.max(1, Math.min(50, yVal || 10));
    $('#goalYears').value = gp.years;
    gp.target = Number.isFinite(tVal) ? Math.max(0, tVal) : 50000;
    gp.inflationRate = Number.isFinite(infVal) ? Math.max(0, Math.min(20, infVal)) : 2.5;
    gp.hysaRate = Number.isFinite(hysaVal) ? Math.max(0, Math.min(20, hysaVal)) : 4.5;
    gp.indexReturn = Number.isFinite(idxVal) ? Math.max(0, Math.min(30, idxVal)) : 7;

    // Recalculate compound data using ONLY recurring monthly leak savings
    const monthlyLeak = getMonthlyRecurringLeak();
    state.compoundData = {
      vehicles: compareSavingsVehicles({
        principal: gp.principal,
        monthlyContribution: gp.monthlyContribution,
        years: gp.years,
        inflationRate: gp.inflationRate,
        hysaRate: gp.hysaRate,
        indexReturn: gp.indexReturn,
        indexVolatility: gp.indexVolatility,
        seed: 12345
      }),
      leakImpact: calculateLeakRedirectImpact({
        monthlyLeakAmount: monthlyLeak,
        baseMonthlyContribution: gp.monthlyContribution,
        years: gp.years,
        annualRate: gp.indexReturn,
        inflationRate: gp.inflationRate,
        currentSavings: gp.principal
      }),
      goal: calculateGoalFeasibility({
        target: gp.target,
        principal: gp.principal,
        monthlyContribution: gp.monthlyContribution + monthlyLeak,
        annualRate: gp.indexReturn,
        inflationRate: gp.inflationRate
      })
    };

    renderGoalResults();
    renderVerdictBanner();
  });

  bindStepActions(container);
  renderGoalResults();
}

function renderGoalResults() {
  const container = $('#goalResults');
  const cd = state.compoundData;
  const gp = state.goalParams;
  if (!cd) return;

  const v = cd.vehicles;
  const leak = cd.leakImpact;
  const goal = cd.goal;
  const monthlyLeak = getMonthlyRecurringLeak();

  let html = `
    <div class="stat-row">
      <div class="stat-card">
        <div class="stat-card-label">HYSA Projection (${gp.hysaRate}%)</div>
        <div class="stat-card-value">${fmtCompact(v.hysa.finalNominal)}</div>
        <div class="stat-card-sub">Real value: ${fmtCompact(v.hysa.finalReal)} after inflation</div>
      </div>
      <div class="stat-card">
        <div class="stat-card-label">Index Fund P50 (${gp.indexReturn}%)</div>
        <div class="stat-card-value accent">${fmtCompact(v.index.bands.finalP50)}</div>
        <div class="stat-card-sub">Real value: ${fmtCompact(v.index.bands.finalP50Real)}</div>
      </div>
      <div class="stat-card">
        <div class="stat-card-label">Index Fund Range</div>
        <div class="stat-card-value" style="font-size:1.2rem">${fmtCompact(v.index.bands.finalP10)} - ${fmtCompact(v.index.bands.finalP90)}</div>
        <div class="stat-card-sub">P10 to P90 confidence band</div>
      </div>
      <div class="stat-card">
        <div class="stat-card-label">Index Premium over HYSA</div>
        <div class="stat-card-value positive">${fmtCompact(v.comparison.nominalDifference)}</div>
        <div class="stat-card-sub">Extra growth over ${gp.years} years</div>
      </div>
    </div>
  `;

  // Leak redirect impact
  if (leak.monthlyLeakAmount > 0) {
    html += `
      <div class="callout callout-success">
        <svg class="callout-icon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"><polyline points="23 6 13.5 15.5 8.5 10.5 1 18"/><polyline points="17 6 23 6 23 12"/></svg>
        <div><strong>Subscription Leak Redirect:</strong> Redirecting <strong>${fmt(leak.monthlyLeakAmount)}/month</strong> in recurring leaks into an index fund grows to <strong>${fmtCompact(leak.additionalNominal)}</strong> extra over ${gp.years} years. That is <strong>${leak.growthMultiple}x</strong> your total redirected contributions of ${fmtCompact(leak.totalLeakRedirected)}.</div>
      </div>
    `;
  }

  // Goal feasibility
  html += `
    <div class="callout ${goal.achievable ? 'callout-success' : 'callout-warning'}">
      <svg class="callout-icon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
      <div><strong>Goal: ${fmtCompact(gp.target)}</strong> ${goal.achievable
        ? `reachable in <strong>${formatMonthYear(goal.monthsToGoal)}</strong> with ${fmt(gp.monthlyContribution + monthlyLeak)}/mo (including recurring leak redirect). Final real value: ${fmtCompact(goal.finalReal)}.`
        : `not reachable within 100 years at current contribution levels. Increase monthly contributions or lower the target.`}</div>
    </div>
  `;

  // Fan chart
  html += `
    <div class="card">
      <div class="card-header">
        <span class="card-title">Index Fund Growth Projection (P10 / P50 / P90)</span>
        <div style="display:flex;gap:8px;align-items:center">
          <label style="font-size:0.85rem;color:var(--text-secondary);display:flex;align-items:center;gap:6px;cursor:pointer">
            <input type="checkbox" id="showRealToggle"> Inflation-adjusted (all charts)
          </label>
        </div>
      </div>
      <div class="chart-container" id="compoundFanChart"></div>
    </div>
  `;

  // HYSA vs Index comparison
  html += `
    <div class="card">
      <div class="card-header"><span class="card-title">HYSA vs Index Fund (Deterministic Expected Returns)</span></div>
      <div class="chart-container" id="comparisonChart"></div>
    </div>
  `;

  // Leak redirect chart
  if (leak.monthlyLeakAmount > 0) {
    html += `
      <div class="card">
        <div class="card-header"><span class="card-title">Impact of Redirecting Recurring Subscription Leaks</span></div>
        <div class="chart-container" id="leakImpactChart"></div>
      </div>
    `;
  }

  container.innerHTML = html;

  // Render all 3 Step 5 charts in sync with #showRealToggle
  const renderAllStep5Charts = (showReal) => {
    const detLine = [
      { year: 0, value: gp.principal },
      ...v.index.yearlySnapshots.map(s => ({
        year: s.year,
        value: showReal ? s.realBalance : s.nominalBalance
      }))
    ];
    renderCompoundFanChart($('#compoundFanChart'), v.index.bands.yearlyBands, {
      showReal,
      deterministicLine: detLine,
      deterministicLabel: showReal ? 'Expected (real)' : 'Expected (deterministic)',
      initialValue: gp.principal
    });

    const hysaLine = [
      { year: 0, value: gp.principal },
      ...v.hysa.yearlySnapshots.map(s => ({
        year: s.year,
        value: showReal ? s.realBalance : s.nominalBalance
      }))
    ];
    const indexLine = [
      { year: 0, value: gp.principal },
      ...v.index.yearlySnapshots.map(s => ({
        year: s.year,
        value: showReal ? s.realBalance : s.nominalBalance
      }))
    ];
    renderComparisonChart($('#comparisonChart'), [
      { name: `HYSA (${gp.hysaRate}%${showReal ? ', real' : ''})`, color: 'var(--info)', points: hysaLine },
      { name: `Index Fund (${gp.indexReturn}%${showReal ? ', real' : ''})`, color: 'var(--accent)', points: indexLine }
    ]);

    if (leak.monthlyLeakAmount > 0 && $('#leakImpactChart')) {
      const withLeak = [
        { year: 0, value: gp.principal },
        ...leak.yearlyBreakdown.map(y => ({
          year: y.year,
          value: showReal ? y.withRedirectReal : y.withRedirect
        }))
      ];
      const withoutLeak = [
        { year: 0, value: gp.principal },
        ...leak.yearlyBreakdown.map(y => ({
          year: y.year,
          value: showReal ? y.withoutRedirectReal : y.withoutRedirect
        }))
      ];
      renderComparisonChart($('#leakImpactChart'), [
        { name: showReal ? 'Without Leak Redirect (real)' : 'Without Leak Redirect', color: 'var(--text-tertiary)', points: withoutLeak },
        { name: showReal ? 'With Leak Redirect (real)' : 'With Leak Redirect', color: 'var(--success)', points: withLeak }
      ]);
    }
  };

  renderAllStep5Charts(false);

  $('#showRealToggle').addEventListener('change', (e) => {
    renderAllStep5Charts(e.target.checked);
  });
}

// ---------- Step 6: Export ----------
function renderStep6() {
  const container = $('#step6Content');
  const d = state.detection;
  const f = state.forecast;

  let html = `
    <div class="export-grid">
      <div class="export-card">
        <div class="export-card-icon">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>
        </div>
        <h3>Full Financial Summary (JSON)</h3>
        <p>Complete analysis including all detections, forecasts, debt comparison, and compound projections in a structured JSON file.</p>
        <button class="btn btn-primary" id="exportJSON">Download JSON</button>
      </div>

      <div class="export-card">
        <div class="export-card-icon">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="9" y1="21" x2="9" y2="9"/></svg>
        </div>
        <h3>Transactions (CSV)</h3>
        <p>All ${state.transactions.length} parsed transactions with dates, descriptions, amounts, and categories.</p>
        <button class="btn btn-secondary" id="exportTxns">Download CSV</button>
      </div>

      <div class="export-card">
        <div class="export-card-icon">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"><polyline points="23 6 13.5 15.5 8.5 10.5 1 18"/><polyline points="17 6 23 6 23 12"/></svg>
        </div>
        <h3>Recurring Charges (CSV)</h3>
        <p>${d?.summary.totalRecurring || 0} detected recurring charges with price hikes, annualized costs, and categories.</p>
        <button class="btn btn-secondary" id="exportRecurring">Download CSV</button>
      </div>

      <div class="export-card">
        <div class="export-card-icon">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 000 7h5a3.5 3.5 0 010 7H6"/></svg>
        </div>
        <h3>Cash-Flow Forecast (CSV)</h3>
        <p>12-month projection with monthly income, expenses, net cash flow, and running balance.</p>
        <button class="btn btn-secondary" id="exportForecast">Download CSV</button>
      </div>

      <div class="export-card">
        <div class="export-card-icon">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"><path d="M21.21 15.89A10 10 0 118 2.83"/><path d="M22 12A10 10 0 0012 2v10z"/></svg>
        </div>
        <h3>Category Breakdown (CSV)</h3>
        <p>Spending by category with amounts and percentage of total expenses.</p>
        <button class="btn btn-secondary" id="exportCategory">Download CSV</button>
      </div>

      <div class="export-card">
        <div class="export-card-icon">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 19.5A2.5 2.5 0 016.5 17H20M4 19.5A2.5 2.5 0 006.5 22H20V2H6.5A2.5 2.5 0 004 4.5v15z"/></svg>
        </div>
        <h3>CSV Template</h3>
        <p>Blank template with example rows showing the expected format for your own bank CSV uploads.</p>
        <button class="btn btn-secondary" id="exportTemplate">Download Template</button>
      </div>
    </div>
  `;

  html += renderStepActions(6);
  container.innerHTML = html;

  // Bind export buttons
  $('#exportJSON').addEventListener('click', () => {
    const json = exportJSONSummary(buildExportData());
    downloadFile(json, generateFilename('cashlens-summary', 'json'), 'application/json');
  });

  $('#exportTxns').addEventListener('click', () => {
    downloadFile(exportTransactionsCSV(state.transactions), generateFilename('cashlens-transactions', 'csv'), 'text/csv');
  });

  $('#exportRecurring').addEventListener('click', () => {
    if (state.detection) {
      downloadFile(exportRecurringCSV(state.detection.recurring), generateFilename('cashlens-recurring', 'csv'), 'text/csv');
    }
  });

  $('#exportForecast').addEventListener('click', () => {
    if (state.forecast) {
      downloadFile(exportForecastCSV(state.forecast.projections), generateFilename('cashlens-forecast', 'csv'), 'text/csv');
    }
  });

  $('#exportCategory').addEventListener('click', () => {
    if (state.categoryBreakdown) {
      downloadFile(exportCategoryCSV(state.categoryBreakdown), generateFilename('cashlens-categories', 'csv'), 'text/csv');
    }
  });

  $('#exportTemplate').addEventListener('click', () => {
    downloadFile(generateCSVTemplate(), 'cashlens-template.csv', 'text/csv');
  });

  bindStepActions(container);
}

function buildExportData() {
  const txns = state.transactions;
  const totalIncome = txns.filter(t => t.amount > 0).reduce((s, t) => s + t.amount, 0);
  const totalExpenses = txns.filter(t => t.amount < 0).reduce((s, t) => s + Math.abs(t.amount), 0);
  const avg = calculateAverages(txns);
  const dates = txns.map(t => t.date).sort((a, b) => a - b);

  return {
    generatedAt: new Date().toISOString(),
    presetName: state.presetName,
    transactionCount: txns.length,
    dateRange: dates.length > 0 ? `${dates[0].toISOString().split('T')[0]} to ${dates[dates.length - 1].toISOString().split('T')[0]}` : 'N/A',
    totalIncome: Math.round(totalIncome * 100) / 100,
    totalExpenses: Math.round(totalExpenses * 100) / 100,
    netCashFlow: Math.round((totalIncome - totalExpenses) * 100) / 100,
    avgMonthlyIncome: avg.avgIncome,
    avgMonthlyExpenses: avg.avgExpenses,
    recurring: state.detection?.recurring,
    duplicates: state.detection?.duplicates,
    feeLeaks: state.detection?.feeLeaks,
    savingsSummary: state.detection?.summary,
    forecast: state.forecast,
    debtComparison: state.debtComparison,
    compoundProjection: state.compoundData ? {
      hysa: { finalNominal: state.compoundData.vehicles.hysa.finalNominal, finalReal: state.compoundData.vehicles.hysa.finalReal },
      index: { finalP10: state.compoundData.vehicles.index.bands.finalP10, finalP50: state.compoundData.vehicles.index.bands.finalP50, finalP90: state.compoundData.vehicles.index.bands.finalP90 },
      leakRedirect: state.compoundData.leakImpact,
      goal: state.compoundData.goal
    } : null,
    categoryBreakdown: state.categoryBreakdown
  };
}

// ---------- Shared UI Helpers ----------
function renderStepActions(currentStep) {
  const prevDisabled = currentStep === 1 ? 'disabled' : '';
  const nextLabel = currentStep === 6 ? 'Back to Start' : 'Next Step';
  const nextStep = currentStep === 6 ? 1 : currentStep + 1;

  return `
    <div class="step-actions">
      <button class="btn btn-ghost" data-nav="${currentStep - 1}" ${prevDisabled}>&larr; Previous</button>
      <button class="btn btn-primary" data-nav="${nextStep}">${nextLabel} &rarr;</button>
    </div>
  `;
}

function bindStepActions(container) {
  container.querySelectorAll('[data-nav]').forEach(btn => {
    btn.addEventListener('click', () => {
      const step = parseInt(btn.dataset.nav, 10);
      if (step >= 1 && step <= 6 && canNavigateToStep(step)) {
        goToStep(step);
      }
    });
  });
}

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

// ---------- Service Worker Registration ----------
function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(err => {
      console.warn('Service worker registration failed:', err);
    });
  }
}

// ---------- Initialize ----------
function init() {
  initTheme();
  initStepNav();
  initStep1();
  initDemoButton();
  registerServiceWorker();

  // Cancel the demo on any manual pointer interaction outside the demo button
  document.addEventListener('pointerdown', (e) => {
    if (demoState.active && !e.target.closest('#demoBtn')) {
      stopDemo();
    }
  }, true);

  // Instant first-10-seconds live state: pre-select Young Professional,
  // run analysis, unlock all 6 step buttons, and render live preview chart in Step 1.
  selectPreset('young-professional');
}

document.addEventListener('DOMContentLoaded', init);
