/**
 * CashLens SVG Cash-Flow Chart
 * Renders a 12-month cash-flow projection as an interactive SVG bar+line chart.
 * Zero external dependencies.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * Create an SVG element with attributes.
 * @param {string} tag
 * @param {object} attrs
 * @returns {SVGElement}
 */
function svgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, v);
  }
  return el;
}

/**
 * Format a number as currency.
 * Negative values render as -$X,XXX not $-X,XXX.
 * @param {number} n
 * @returns {string}
 */
export function formatCurrency(n) {
  const abs = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (abs >= 1000000) return `${sign}$${(abs / 1000000).toFixed(1)}M`;
  if (abs >= 10000) return `${sign}$${(abs / 1000).toFixed(1)}k`;
  return `${sign}$${abs.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
}

/**
 * Format a number as full currency.
 * @param {number} n
 * @returns {string}
 */
export function formatCurrencyFull(n) {
  return n.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
}

function createTooltip(container) {
  const tip = document.createElement('div');
  tip.className = 'chart-tooltip';
  container.appendChild(tip);
  return tip;
}

function showTooltip(tip, container, event, title, rows) {
  tip.textContent = '';
  const titleEl = document.createElement('div');
  titleEl.className = 'chart-tooltip-title';
  titleEl.textContent = title;
  tip.appendChild(titleEl);
  for (const row of rows) {
    const rowEl = document.createElement('div');
    rowEl.className = 'chart-tooltip-row';
    rowEl.textContent = row;
    tip.appendChild(rowEl);
  }
  tip.classList.add('visible');
  const rect = container.getBoundingClientRect();
  const x = event.clientX - rect.left + container.scrollLeft;
  const y = event.clientY - rect.top + container.scrollTop;
  const tipW = tip.offsetWidth || 160;
  const left = Math.max(8, Math.min(x + 12, container.scrollWidth - tipW - 8));
  const top = Math.max(8, y - tip.offsetHeight - 12);
  tip.style.left = `${left}px`;
  tip.style.top = `${top}px`;
}

function hideTooltip(tip) {
  tip.classList.remove('visible');
}

/**
 * Render a cash-flow forecast chart.
 * @param {HTMLElement} container - DOM element to render into
 * @param {Array} projections - Array of { monthName, income, expenses, net, balance }
 * @param {object} options
 * @param {number} options.width - SVG width (default 800)
 * @param {number} options.height - SVG height (default 360)
 */
export function renderCashFlowChart(container, projections, options = {}) {
  const {
    width = 800,
    height = 360
  } = options;

  container.innerHTML = '';
  if (!projections || projections.length === 0) return;

  const tooltip = createTooltip(container);

  const pad = { top: 24, right: 24, bottom: 48, left: 64 };
  const chartW = width - pad.left - pad.right;
  const chartH = height - pad.top - pad.bottom;

  // Calculate scales.
  // Expenses are stored as positive magnitudes but rendered as negative bars
  // below the zero line, so we must include -expenses in the domain to prevent
  // expense bars from overflowing past the axis into the month labels.
  const allValues = projections.flatMap(p => [p.income, -p.expenses, p.balance]);
  const maxVal = Math.max(...allValues, 0);
  const minVal = Math.min(...allValues, 0);
  const range = maxVal - minVal || 1;
  const paddedMax = maxVal + range * 0.1;
  const paddedMin = Math.min(minVal - range * 0.1, 0);

  const yScale = (v) => pad.top + chartH - ((v - paddedMin) / (paddedMax - paddedMin)) * chartH;
  const barWidth = chartW / projections.length;
  const groupWidth = barWidth * 0.7;
  const singleBarWidth = groupWidth / 2 - 2;

  const svg = svgEl('svg', {
    viewBox: `0 0 ${width} ${height}`,
    width: '100%',
    role: 'img',
    'aria-label': '12-month cash flow forecast chart'
  });

  // Grid lines
  const gridCount = 5;
  for (let i = 0; i <= gridCount; i++) {
    const val = paddedMin + (paddedMax - paddedMin) * (i / gridCount);
    const y = yScale(val);
    svg.appendChild(svgEl('line', {
      x1: pad.left, y1: y, x2: width - pad.right, y2: y,
      stroke: 'var(--border-color)', 'stroke-width': 1,
      'stroke-dasharray': i === 0 ? '0' : '4 4'
    }));
    const label = svgEl('text', {
      x: pad.left - 8, y: y + 4,
      'text-anchor': 'end',
      'font-size': 11,
      fill: 'var(--text-tertiary)',
      'font-family': 'var(--font-sans)'
    });
    label.textContent = formatCurrency(val);
    svg.appendChild(label);
  }

  // Zero line (more prominent)
  const zeroY = yScale(0);
  svg.appendChild(svgEl('line', {
    x1: pad.left, y1: zeroY, x2: width - pad.right, y2: zeroY,
    stroke: 'var(--text-tertiary)', 'stroke-width': 1.5
  }));

  // Bars for income and expenses
  projections.forEach((p, i) => {
    const cx = pad.left + barWidth * i + barWidth / 2;

    // Income bar (positive, green)
    const incomeH = Math.abs(yScale(0) - yScale(p.income));
    const incomeY = p.income >= 0 ? yScale(p.income) : yScale(0);
    const incomeBar = svgEl('rect', {
      x: cx - groupWidth / 2,
      y: incomeY,
      width: singleBarWidth,
      height: Math.max(incomeH, 1),
      fill: 'var(--chart-income)',
      rx: 3,
      opacity: 0.85
    });
    incomeBar.appendChild(svgEl('title', {})).textContent = `${p.monthName} Income: ${formatCurrencyFull(p.income)}`;
    svg.appendChild(incomeBar);

    // Expense bar (negative, red)
    const expenseH = Math.abs(yScale(0) - yScale(-p.expenses));
    const expenseY = yScale(0);
    const expenseBar = svgEl('rect', {
      x: cx - groupWidth / 2 + singleBarWidth + 4,
      y: expenseY,
      width: singleBarWidth,
      height: Math.max(expenseH, 1),
      fill: 'var(--chart-expense)',
      rx: 3,
      opacity: 0.85
    });
    expenseBar.appendChild(svgEl('title', {})).textContent = `${p.monthName} Expenses: ${formatCurrencyFull(p.expenses)}`;
    svg.appendChild(expenseBar);

    // Month label
    const label = svgEl('text', {
      x: cx, y: height - pad.bottom + 20,
      'text-anchor': 'middle',
      'font-size': 10,
      fill: 'var(--text-tertiary)',
      'font-family': 'var(--font-sans)'
    });
    label.textContent = p.monthName.split(' ')[0];
    svg.appendChild(label);
  });

  // Balance line
  const linePoints = projections.map((p, i) => {
    const cx = pad.left + barWidth * i + barWidth / 2;
    return `${cx},${yScale(p.balance)}`;
  }).join(' ');

  svg.appendChild(svgEl('polyline', {
    points: linePoints,
    fill: 'none',
    stroke: 'var(--chart-balance)',
    'stroke-width': 2.5,
    'stroke-linejoin': 'round',
    'stroke-linecap': 'round'
  }));

  // Balance dots + interactive month hover zones
  projections.forEach((p, i) => {
    const cx = pad.left + barWidth * i + barWidth / 2;
    const cy = yScale(p.balance);
    const dot = svgEl('circle', {
      cx, cy, r: 4,
      fill: 'var(--chart-balance)',
      stroke: 'var(--bg-secondary)',
      'stroke-width': 2
    });
    dot.appendChild(svgEl('title', {})).textContent = `${p.monthName} Balance: ${formatCurrencyFull(p.balance)}`;
    svg.appendChild(dot);

    const hit = svgEl('rect', {
      x: pad.left + barWidth * i,
      y: pad.top,
      width: barWidth,
      height: chartH,
      fill: 'transparent',
      style: 'cursor: crosshair;'
    });
    const tipRows = [
      `Income: ${formatCurrencyFull(p.income)}`,
      `Expenses: ${formatCurrencyFull(p.expenses)}`,
      `Net: ${formatCurrencyFull(p.net)}`,
      `Balance: ${formatCurrencyFull(p.balance)}`
    ];
    hit.addEventListener('mousemove', (e) => {
      dot.setAttribute('r', '6');
      showTooltip(tooltip, container, e, p.monthName, tipRows);
    });
    hit.addEventListener('mouseleave', () => {
      dot.setAttribute('r', '4');
      hideTooltip(tooltip);
    });
    svg.appendChild(hit);
  });

  container.appendChild(svg);

  // Legend
  const legend = document.createElement('div');
  legend.className = 'chart-legend';
  legend.innerHTML = `
    <div class="legend-item"><span class="legend-swatch" style="background:var(--chart-income)"></span>Income</div>
    <div class="legend-item"><span class="legend-swatch" style="background:var(--chart-expense)"></span>Expenses</div>
    <div class="legend-item"><span class="legend-swatch" style="background:var(--chart-balance);border-radius:50%"></span>Projected Balance</div>
  `;
  container.appendChild(legend);
}
