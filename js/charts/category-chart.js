/**
 * CashLens SVG Category Breakdown Chart
 * Renders a horizontal bar chart of spending by category.
 * Zero external dependencies.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, v);
  }
  return el;
}

/**
 * Category color palette (deterministic assignment).
 */
const CATEGORY_COLORS = {
  'Subscription': '#8b5cf6',
  'Groceries': '#16a34a',
  'Dining': '#f59e0b',
  'Transport': '#3b82f6',
  'Utilities': '#06b6d4',
  'Rent/Mortgage': '#ef4444',
  'Health': '#ec4899',
  'Shopping': '#f97316',
  'Entertainment': '#a855f7',
  'Income': '#22c55e',
  'Fees': '#dc2626',
  'Transfer': '#64748b',
  'Insurance': '#14b8a6',
  'Other': '#94a3b8'
};

/**
 * Get a color for a category.
 * @param {string} category
 * @returns {string}
 */
export function getCategoryColor(category) {
  return CATEGORY_COLORS[category] || CATEGORY_COLORS['Other'];
}

/**
 * Format currency compactly.
 * @param {number} n
 * @returns {string}
 */
function fmt(n) {
  if (n >= 10000) return `$${(n / 1000).toFixed(1)}k`;
  return `$${n.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
}

/**
 * Render a category breakdown horizontal bar chart.
 * @param {HTMLElement} container
 * @param {Array} breakdown - Array of { category, amount, percentage }
 * @param {object} options
 */
export function renderCategoryChart(container, breakdown, options = {}) {
  const {
    width = 800,
    barHeight = 32,
    gap = 12,
    labelWidth = 140,
    valueWidth = 80
  } = options;

  container.innerHTML = '';
  if (!breakdown || breakdown.length === 0) return;

  const top = breakdown.slice(0, 10); // Top 10 categories
  const height = top.length * (barHeight + gap) + 16;
  const chartW = width - labelWidth - valueWidth - 32;
  const maxAmount = Math.max(...top.map(c => c.amount));

  const svg = svgEl('svg', {
    viewBox: `0 0 ${width} ${height}`,
    width: '100%',
    role: 'img',
    'aria-label': 'Spending by category chart'
  });

  top.forEach((item, i) => {
    const y = 8 + i * (barHeight + gap);
    const barW = (item.amount / maxAmount) * chartW;
    const color = getCategoryColor(item.category);

    // Category label
    const label = svgEl('text', {
      x: labelWidth - 8,
      y: y + barHeight / 2 + 4,
      'text-anchor': 'end',
      'font-size': 12,
      'font-weight': 600,
      fill: 'var(--text-secondary)',
      'font-family': 'var(--font-sans)'
    });
    label.textContent = item.category;
    svg.appendChild(label);

    // Bar background
    svg.appendChild(svgEl('rect', {
      x: labelWidth,
      y,
      width: chartW,
      height: barHeight,
      fill: 'var(--bg-tertiary)',
      rx: 6
    }));

    // Bar fill
    const bar = svgEl('rect', {
      x: labelWidth,
      y,
      width: Math.max(barW, 2),
      height: barHeight,
      fill: color,
      rx: 6
    });
    bar.appendChild(svgEl('title', {})).textContent =
      `${item.category}: $${item.amount.toLocaleString('en-US', { minimumFractionDigits: 2 })} (${item.percentage}%)`;
    svg.appendChild(bar);

    // Value label
    const valueLabel = svgEl('text', {
      x: labelWidth + chartW + 8,
      y: y + barHeight / 2 + 4,
      'text-anchor': 'start',
      'font-size': 12,
      'font-weight': 700,
      fill: 'var(--text-primary)',
      'font-family': 'var(--font-sans)'
    });
    valueLabel.textContent = fmt(item.amount);
    svg.appendChild(valueLabel);

    // Percentage label inside bar (if wide enough)
    if (barW > 60) {
      const pctLabel = svgEl('text', {
        x: labelWidth + barW - 8,
        y: y + barHeight / 2 + 4,
        'text-anchor': 'end',
        'font-size': 11,
        'font-weight': 600,
        fill: '#ffffff',
        'font-family': 'var(--font-sans)'
      });
      pctLabel.textContent = `${item.percentage}%`;
      svg.appendChild(pctLabel);
    }
  });

  container.appendChild(svg);
}

/**
 * Render a donut chart for category breakdown.
 * @param {HTMLElement} container
 * @param {Array} breakdown
 * @param {object} options
 */
export function renderCategoryDonut(container, breakdown, options = {}) {
  const { size = 280, strokeWidth = 36 } = options;

  container.innerHTML = '';
  if (!breakdown || breakdown.length === 0) return;

  const top = breakdown.slice(0, 8);
  const otherAmount = breakdown.slice(8).reduce((sum, c) => sum + c.amount, 0);
  const items = otherAmount > 0
    ? [...top, { category: 'Other', amount: otherAmount, percentage: Math.round((otherAmount / breakdown.reduce((s, c) => s + c.amount, 0)) * 1000) / 10 }]
    : top;

  const total = items.reduce((sum, c) => sum + c.amount, 0);
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const center = size / 2;

  const svg = svgEl('svg', {
    viewBox: `0 0 ${size} ${size}`,
    width: size,
    height: size,
    role: 'img',
    'aria-label': 'Spending category donut chart'
  });

  let offset = 0;
  for (const item of items) {
    const fraction = item.amount / total;
    const dashLength = fraction * circumference;
    const color = getCategoryColor(item.category);

    const circle = svgEl('circle', {
      cx: center,
      cy: center,
      r: radius,
      fill: 'none',
      stroke: color,
      'stroke-width': strokeWidth,
      'stroke-dasharray': `${dashLength} ${circumference - dashLength}`,
      'stroke-dashoffset': -offset,
      transform: `rotate(-90 ${center} ${center})`
    });
    circle.appendChild(svgEl('title', {})).textContent =
      `${item.category}: $${item.amount.toLocaleString('en-US', { minimumFractionDigits: 2 })} (${item.percentage}%)`;
    svg.appendChild(circle);

    offset += dashLength;
  }

  // Center label
  const centerLabel = svgEl('text', {
    x: center,
    y: center - 4,
    'text-anchor': 'middle',
    'font-size': 13,
    fill: 'var(--text-tertiary)',
    'font-family': 'var(--font-sans)'
  });
  centerLabel.textContent = 'Total Spent';
  svg.appendChild(centerLabel);

  const centerValue = svgEl('text', {
    x: center,
    y: center + 18,
    'text-anchor': 'middle',
    'font-size': 20,
    'font-weight': 700,
    fill: 'var(--text-primary)',
    'font-family': 'var(--font-sans)'
  });
  centerValue.textContent = fmt(total);
  svg.appendChild(centerValue);

  container.appendChild(svg);

  // Legend
  const legend = document.createElement('div');
  legend.className = 'chart-legend';
  for (const item of items) {
    const div = document.createElement('div');
    div.className = 'legend-item';
    div.innerHTML = `<span class="legend-swatch" style="background:${getCategoryColor(item.category)}"></span>${item.category} (${item.percentage}%)`;
    legend.appendChild(div);
  }
  container.appendChild(legend);
}
