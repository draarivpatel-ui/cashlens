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
  const sign = n < 0 ? '-' : '';
  if (abs >= 1000000) return `${sign}$${(abs / 1000000).toFixed(1)}M`;
  if (abs >= 10000) return `${sign}$${(abs / 1000).toFixed(0)}k`;
  return `${sign}$${abs.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
}

function fmtFull(n) {
  return n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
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
  const tipW = tip.offsetWidth || 170;
  const left = Math.max(8, Math.min(x + 12, container.scrollWidth - tipW - 8));
  const top = Math.max(8, y - tip.offsetHeight - 12);
  tip.style.left = `${left}px`;
  tip.style.top = `${top}px`;
}

function hideTooltip(tip) {
  tip.classList.remove('visible');
}

function appendLegendItem(legend, swatchStyle, labelText) {
  const div = document.createElement('div');
  div.className = 'legend-item';
  const swatch = document.createElement('span');
  swatch.className = 'legend-swatch';
  swatch.setAttribute('style', swatchStyle);
  div.appendChild(swatch);
  div.appendChild(document.createTextNode(labelText));
  legend.appendChild(div);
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

  const tooltip = createTooltip(container);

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

  const maxYear = data[data.length - 1].year || 1;
  const xScale = (year) => pad.left + (year / maxYear) * chartW;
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
  const yearStep = Math.max(1, Math.ceil(maxYear / 10));
  for (let y = 0; y <= maxYear; y += yearStep) {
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

  // Interactive hover strips per year
  const detMap = new Map((deterministicLine || []).map(d => [d.year, d.value]));
  const hoverLine = svgEl('line', {
    x1: 0, y1: pad.top, x2: 0, y2: pad.top + chartH,
    stroke: 'var(--text-tertiary)', 'stroke-width': 1, 'stroke-dasharray': '3 3',
    opacity: 0
  });
  svg.appendChild(hoverLine);

  const stepW = chartW / Math.max(1, data.length - 1);
  data.forEach((d) => {
    const cx = xScale(d.year);
    const stripX = Math.max(pad.left, cx - stepW / 2);
    const stripW = Math.min(width - pad.right, cx + stepW / 2) - stripX;
    const hit = svgEl('rect', {
      x: stripX,
      y: pad.top,
      width: Math.max(stripW, 4),
      height: chartH,
      fill: 'transparent',
      style: 'cursor: crosshair;'
    });
    const rows = [
      `P90 (Optimistic): ${fmtFull(d[p90Key])}`,
      `P50 (Median): ${fmtFull(d[p50Key])}`,
      `P10 (Conservative): ${fmtFull(d[p10Key])}`
    ];
    if (detMap.has(d.year)) {
      rows.push(`${deterministicLabel}: ${fmtFull(detMap.get(d.year))}`);
    }
    hit.addEventListener('mousemove', (e) => {
      hoverLine.setAttribute('x1', cx);
      hoverLine.setAttribute('x2', cx);
      hoverLine.setAttribute('opacity', '0.7');
      showTooltip(tooltip, container, e, `Year ${d.year}${showReal ? ' (Real)' : ''}`, rows);
    });
    hit.addEventListener('mouseleave', () => {
      hoverLine.setAttribute('opacity', '0');
      hideTooltip(tooltip);
    });
    svg.appendChild(hit);
  });

  container.appendChild(svg);

  // Legend
  const legend = document.createElement('div');
  legend.className = 'chart-legend';
  appendLegendItem(legend, 'background:var(--chart-band);border:1px solid var(--chart-p50)', 'P10-P90 Range');
  appendLegendItem(legend, 'background:var(--chart-p50)', 'P50 (Median)');
  appendLegendItem(legend, 'background:var(--chart-p10)', 'P10 (Conservative)');
  appendLegendItem(legend, 'background:var(--chart-p90)', 'P90 (Optimistic)');
  if (deterministicLine) {
    appendLegendItem(legend, 'background:var(--warning)', deterministicLabel);
  }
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

  const tooltip = createTooltip(container);

  const pad = { top: 24, right: 24, bottom: 48, left: 72 };
  const chartW = width - pad.left - pad.right;
  const chartH = height - pad.top - pad.bottom;

  const allPoints = series.flatMap(s => s.points);
  if (allPoints.length === 0) return;
  const maxYear = Math.max(...allPoints.map(p => p.year), 0);
  const safeMaxYear = maxYear || 1;
  const maxVal = Math.max(...allPoints.map(p => p.value), 1);
  const minVal = Math.min(...allPoints.map(p => p.value), 0);

  const xScale = (year) => pad.left + (year / safeMaxYear) * chartW;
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
  const yearStep = Math.max(1, Math.ceil(safeMaxYear / 10));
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
    if (last) {
      const dot = svgEl('circle', {
        cx: xScale(last.year), cy: yScale(last.value), r: 5,
        fill: s.color, stroke: 'var(--bg-secondary)', 'stroke-width': 2
      });
      dot.appendChild(svgEl('title', {})).textContent = `${s.name}: ${fmt(last.value)}`;
      svg.appendChild(dot);
    }
  }

  // Interactive hover strips per year across all series
  const years = [...new Set(allPoints.map(p => p.year))].sort((a, b) => a - b);
  const seriesMaps = series.map(s => ({
    name: s.name,
    map: new Map(s.points.map(p => [p.year, p.value]))
  }));
  const hoverLine = svgEl('line', {
    x1: 0, y1: pad.top, x2: 0, y2: pad.top + chartH,
    stroke: 'var(--text-tertiary)', 'stroke-width': 1, 'stroke-dasharray': '3 3',
    opacity: 0
  });
  svg.appendChild(hoverLine);

  const stepW = chartW / Math.max(1, years.length - 1);
  years.forEach((yr) => {
    const cx = xScale(yr);
    const stripX = Math.max(pad.left, cx - stepW / 2);
    const stripW = Math.min(width - pad.right, cx + stepW / 2) - stripX;
    const hit = svgEl('rect', {
      x: stripX,
      y: pad.top,
      width: Math.max(stripW, 4),
      height: chartH,
      fill: 'transparent',
      style: 'cursor: crosshair;'
    });
    const rows = seriesMaps
      .filter(sm => sm.map.has(yr))
      .map(sm => `${sm.name}: ${fmtFull(sm.map.get(yr))}`);
    hit.addEventListener('mousemove', (e) => {
      hoverLine.setAttribute('x1', cx);
      hoverLine.setAttribute('x2', cx);
      hoverLine.setAttribute('opacity', '0.7');
      showTooltip(tooltip, container, e, `Year ${yr}`, rows);
    });
    hit.addEventListener('mouseleave', () => {
      hoverLine.setAttribute('opacity', '0');
      hideTooltip(tooltip);
    });
    svg.appendChild(hit);
  });

  container.appendChild(svg);

  // Legend (safe DOM construction)
  const legend = document.createElement('div');
  legend.className = 'chart-legend';
  for (const s of series) {
    appendLegendItem(legend, `background:${s.color}`, s.name);
  }
  container.appendChild(legend);
}
