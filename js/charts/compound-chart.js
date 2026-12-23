/**
 * CashLens SVG Compound Growth Fan Chart
 * Renders P10/P50/P90 quantile bands as a fan chart with deterministic seeded data.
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
 * Format currency compactly.
 * @param {number} n
 * @returns {string}
 */
function fmt(n) {
  const abs = Math.abs(n);
  if (abs >= 1000000) return `$${(n / 1000000).toFixed(1)}M`;
  if (abs >= 10000) return `$${(n / 1000).toFixed(0)}k`;
  return `$${n.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
}

/**
 * Render a compound growth fan chart with quantile bands.
 * @param {HTMLElement} container
 * @param {Array} yearlyBands - Array of { year, p10, p50, p90, p10Real, p50Real, p90Real }
 * @param {object} options
 * @param {boolean} options.showReal - Show inflation-adjusted values (default false)
 * @param {Array} options.deterministicLine - Optional deterministic projection line [{ year, value }]
 * @param {string} options.deterministicLabel - Label for deterministic line
 * @param {number} options.initialValue - Starting principal at year 0 (default 0)
 */
export function renderCompoundFanChart(container, yearlyBands, options = {}) {
  const {
    width = 800,
    height = 400,
    showReal = false,
    deterministicLine = null,
    deterministicLabel = 'Expected',
    initialValue = 0
  } = options;

  container.innerHTML = '';
  if (!yearlyBands || yearlyBands.length === 0) return;

  const pad = { top: 24, right: 24, bottom: 48, left: 72 };
  const chartW = width - pad.left - pad.right;
  const chartH = height - pad.top - pad.bottom;

  const key = showReal ? 'Real' : '';
  const p10Key = `p10${key}`;
  const p50Key = `p50${key}`;
  const p90Key = `p90${key}`;

  // Include year 0 at the actual starting principal, not $0.
  // For real (inflation-adjusted) view, year 0 real value equals nominal principal.
  const yearZero = { year: 0, [p10Key]: initialValue, [p50Key]: initialValue, [p90Key]: initialValue };
  const data = [yearZero, ...yearlyBands];

  const allValues = data.flatMap(d => [d[p10Key], d[p90Key]]);
  if (deterministicLine) {
    allValues.push(...deterministicLine.map(d => d.value));
  }

  const maxVal = Math.max(...allValues, 1);
  const minVal = Math.min(...allValues, 0);
  const range = maxVal - minVal || 1;
  const paddedMax = maxVal + range * 0.05;
  const paddedMin = Math.min(0, minVal - range * 0.05);

  const xScale = (year) => pad.left + (year / data[data.length - 1].year) * chartW;
  const yScale = (v) => pad.top + chartH - ((v - paddedMin) / (paddedMax - paddedMin)) * chartH;

  const svg = svgEl('svg', {
    viewBox: `0 0 ${width} ${height}`,
    width: '100%',
    role: 'img',
    'aria-label': 'Compound growth projection fan chart with confidence bands'
  });

  // Grid lines
  const gridCount = 5;
  for (let i = 0; i <= gridCount; i++) {
    const val = paddedMin + (paddedMax - paddedMin) * (i / gridCount);
    const y = yScale(val);
    svg.appendChild(svgEl('line', {
      x1: pad.left, y1: y, x2: width - pad.right, y2: y,
      stroke: 'var(--border-color)', 'stroke-width': 1,
      'stroke-dasharray': '4 4'
    }));
    const label = svgEl('text', {
      x: pad.left - 8, y: y + 4,
      'text-anchor': 'end', 'font-size': 11,
      fill: 'var(--text-tertiary)', 'font-family': 'var(--font-sans)'
    });
    label.textContent = fmt(val);
    svg.appendChild(label);
  }

  // X-axis year labels
  const yearStep = Math.ceil(data[data.length - 1].year / 10);
  for (let y = 0; y <= data[data.length - 1].year; y += yearStep) {
    const x = xScale(y);
    const label = svgEl('text', {
      x, y: height - pad.bottom + 20,
      'text-anchor': 'middle', 'font-size': 11,
      fill: 'var(--text-tertiary)', 'font-family': 'var(--font-sans)'
    });
    label.textContent = `Yr ${y}`;
    svg.appendChild(label);
  }

  // Build fan band paths
  const topPoints = data.map(d => `${xScale(d.year)},${yScale(d[p90Key])}`);
  const bottomPoints = data.map(d => `${xScale(d.year)},${yScale(d[p10Key])}`).reverse();

  // P10-P90 band (outer)
  const bandPath = `M ${topPoints.join(' L ')} L ${bottomPoints.join(' L ')} Z`;
  svg.appendChild(svgEl('path', {
    d: bandPath,
    fill: 'var(--chart-band)',
    stroke: 'none'
  }));

  // P50 line (median)
  const p50Points = data.map(d => `${xScale(d.year)},${yScale(d[p50Key])}`).join(' ');
  svg.appendChild(svgEl('polyline', {
    points: p50Points,
    fill: 'none',
    stroke: 'var(--chart-p50)',
    'stroke-width': 2.5,
    'stroke-linejoin': 'round',
    'stroke-linecap': 'round'
  }));

  // P10 line (lower bound)
  const p10Points = data.map(d => `${xScale(d.year)},${yScale(d[p10Key])}`).join(' ');
  svg.appendChild(svgEl('polyline', {
    points: p10Points,
    fill: 'none',
    stroke: 'var(--chart-p10)',
    'stroke-width': 1.5,
    'stroke-dasharray': '6 4',
    'stroke-linejoin': 'round'
  }));

  // P90 line (upper bound)
  const p90Points = data.map(d => `${xScale(d.year)},${yScale(d[p90Key])}`).join(' ');
  svg.appendChild(svgEl('polyline', {
    points: p90Points,
    fill: 'none',
    stroke: 'var(--chart-p90)',
    'stroke-width': 1.5,
    'stroke-dasharray': '6 4',
    'stroke-linejoin': 'round'
  }));

  // Deterministic expected line (if provided)
  if (deterministicLine && deterministicLine.length > 0) {
    const detPoints = deterministicLine.map(d => `${xScale(d.year)},${yScale(d.value)}`).join(' ');
    svg.appendChild(svgEl('polyline', {
      points: detPoints,
      fill: 'none',
      stroke: 'var(--warning)',
      'stroke-width': 2,
      'stroke-dasharray': '2 4',
      'stroke-linejoin': 'round'
    }));
  }

  // End point dots with labels
  const last = data[data.length - 1];
  const endX = xScale(last.year);

  // P50 end dot
  const p50Dot = svgEl('circle', {
    cx: endX, cy: yScale(last[p50Key]), r: 5,
    fill: 'var(--chart-p50)', stroke: 'var(--bg-secondary)', 'stroke-width': 2
  });
  p50Dot.appendChild(svgEl('title', {})).textContent = `P50 (Median): ${fmt(last[p50Key])}`;
  svg.appendChild(p50Dot);

  const p50Label = svgEl('text', {
    x: endX - 8, y: yScale(last[p50Key]) - 10,
    'text-anchor': 'end', 'font-size': 12, 'font-weight': 700,
    fill: 'var(--chart-p50)', 'font-family': 'var(--font-sans)'
  });
  p50Label.textContent = `P50 ${fmt(last[p50Key])}`;
  svg.appendChild(p50Label);

  container.appendChild(svg);

  // Legend
  const legend = document.createElement('div');
  legend.className = 'chart-legend';
  legend.innerHTML = `
    <div class="legend-item"><span class="legend-swatch" style="background:var(--chart-band);border:1px solid var(--chart-p50)"></span>P10-P90 Range</div>
    <div class="legend-item"><span class="legend-swatch" style="background:var(--chart-p50)"></span>P50 (Median)</div>
    <div class="legend-item"><span class="legend-swatch" style="background:var(--chart-p10)"></span>P10 (Conservative)</div>
    <div class="legend-item"><span class="legend-swatch" style="background:var(--chart-p90)"></span>P90 (Optimistic)</div>
    ${deterministicLine ? `<div class="legend-item"><span class="legend-swatch" style="background:var(--warning)"></span>${deterministicLabel}</div>` : ''}
  `;
  container.appendChild(legend);
}

/**
 * Render a simple line chart comparing two scenarios (e.g., HYSA vs Index).
 * @param {HTMLElement} container
 * @param {Array} series - Array of { name, color, points: [{ year, value }] }
 * @param {object} options
 */
export function renderComparisonChart(container, series, options = {}) {
  const { width = 800, height = 360 } = options;

  container.innerHTML = '';
  if (!series || series.length === 0) return;

  const pad = { top: 24, right: 24, bottom: 48, left: 72 };
  const chartW = width - pad.left - pad.right;
  const chartH = height - pad.top - pad.bottom;

  const allPoints = series.flatMap(s => s.points);
  const maxYear = Math.max(...allPoints.map(p => p.year));
  const maxVal = Math.max(...allPoints.map(p => p.value), 1);
  const minVal = Math.min(...allPoints.map(p => p.value), 0);

  const xScale = (year) => pad.left + (year / maxYear) * chartW;
  const yScale = (v) => pad.top + chartH - ((v - minVal) / (maxVal - minVal || 1)) * chartH;

  const svg = svgEl('svg', {
    viewBox: `0 0 ${width} ${height}`,
    width: '100%',
    role: 'img',
    'aria-label': 'Compound growth comparison chart'
  });

  // Grid
  for (let i = 0; i <= 5; i++) {
    const val = minVal + (maxVal - minVal) * (i / 5);
    const y = yScale(val);
    svg.appendChild(svgEl('line', {
      x1: pad.left, y1: y, x2: width - pad.right, y2: y,
      stroke: 'var(--border-color)', 'stroke-width': 1, 'stroke-dasharray': '4 4'
    }));
    const label = svgEl('text', {
      x: pad.left - 8, y: y + 4, 'text-anchor': 'end', 'font-size': 11,
      fill: 'var(--text-tertiary)', 'font-family': 'var(--font-sans)'
    });
    label.textContent = fmt(val);
    svg.appendChild(label);
  }

  // Year labels
  const yearStep = Math.ceil(maxYear / 10);
  for (let y = 0; y <= maxYear; y += yearStep) {
    const label = svgEl('text', {
      x: xScale(y), y: height - pad.bottom + 20,
      'text-anchor': 'middle', 'font-size': 11,
      fill: 'var(--text-tertiary)', 'font-family': 'var(--font-sans)'
    });
    label.textContent = `Yr ${y}`;
    svg.appendChild(label);
  }

  // Lines
  for (const s of series) {
    const points = s.points.map(p => `${xScale(p.year)},${yScale(p.value)}`).join(' ');
    svg.appendChild(svgEl('polyline', {
      points,
      fill: 'none',
      stroke: s.color,
      'stroke-width': 2.5,
      'stroke-linejoin': 'round',
      'stroke-linecap': 'round'
    }));

    // End dot
    const last = s.points[s.points.length - 1];
    const dot = svgEl('circle', {
      cx: xScale(last.year), cy: yScale(last.value), r: 5,
      fill: s.color, stroke: 'var(--bg-secondary)', 'stroke-width': 2
    });
    dot.appendChild(svgEl('title', {})).textContent = `${s.name}: ${fmt(last.value)}`;
    svg.appendChild(dot);
  }

  container.appendChild(svg);

  // Legend
  const legend = document.createElement('div');
  legend.className = 'chart-legend';
  for (const s of series) {
    const div = document.createElement('div');
    div.className = 'legend-item';
    div.innerHTML = `<span class="legend-swatch" style="background:${s.color}"></span>${s.name}`;
    legend.appendChild(div);
  }
  container.appendChild(legend);
}
