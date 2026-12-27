# CashLens

Offline Cash-Flow Forecaster, Subscription Creep Detector, and Compound Goal Simulator.

CashLens is a zero-backend, offline-first static web app built for the Global FinTech Innovation Challenge 2026. It runs entirely in the browser with no servers, no accounts, no tracking, and zero external runtime dependencies. Every calculation is deterministic and reproducible.

## Live Demo

https://aariv.xyz/cashlens/

## Repository

https://github.com/draarivpatel-ui/cashlens

## Demo Video

https://youtu.be/-GAfl25E83s

## Features

### 1. Transaction and Recurring-Charge Anomaly Detector

- Parses bank and card CSV statements with flexible column naming
- Four built-in deterministic 6-month presets: High-School Saver, College Student Budget, Young Professional, Family Household
- Automatically detects recurring subscriptions by grouping merchant descriptions and analyzing charge intervals
- Identifies price hikes (subscription creep) with dollar and percent increases
- Flags duplicate charges (same merchant, same amount, within 3 days)
- Detects fee leaks (ATM fees, overdraft charges, late fees, maintenance fees) with annualized impact
- Computes annualized savings potential across all detected anomalies, separated into one-time recoverable and recurring savings

### 2. 12-Month Cash-Flow and Emergency-Fund Runway Forecaster

- Projects monthly net cash flow for the next 12 months based on historical averages
- Identifies the minimum balance trough and the month it occurs
- Calculates emergency-fund runway in months (balance divided by average monthly expenses)
- Supports income and expense growth rate adjustments
- Editable starting balance input for personalized forecasts
- Interactive SVG chart with income bars, expense bars, and balance line
- Averages are computed over months present in the data; if a uploaded CSV has calendar gaps (e.g. a missing month), the average reflects only the months with transactions, not the full calendar span

### 3. Debt-Payoff Snowball vs Avalanche Comparison

- Snowball method: pays smallest balance first for psychological wins
- Avalanche method: pays highest APR first for maximum interest savings
- Interest saved and months saved between strategies
- Interactive debt editor with add and remove support
- Per-preset realistic debt scenarios; Avalanche saves interest on multi-debt presets with divergent APR/balance orders (Young Professional, Family Household), while College Student matches Snowball exactly and High School Saver starts debt-free
- Payoff order visualization for both strategies
- Clear recommendation with reasoning

### 4. Real-Return Compound Goal Simulator

- Models savings goals under inflation with real (inflation-adjusted) returns
- Compares HYSA vs index-fund expected returns side by side
- Deterministic seeded Monte Carlo simulation for P10, P50, P90 quantile bands
- Fan chart visualization showing the confidence interval over time, starting from actual principal
- Calculates the effect of redirecting detected subscription leaks into compound savings
- Goal feasibility calculator with inflation-adjusted targets

### 5. Six-Step Guided Judge Demo

1. Data: choose a preset or upload your own CSV
2. Subscriptions: view detected recurring charges, price hikes, duplicates, and fee leaks
3. Cash Flow: see the 12-month forecast, balance trough, and emergency runway
4. Debt Payoff: compare snowball vs avalanche with your own debts
5. Goals: simulate compound growth with HYSA vs index funds and quantile bands
6. Export: download your complete financial summary as CSV or JSON

### 6. Export and Data Portability

- Full financial summary as structured JSON
- Transactions, recurring charges, forecast, and category breakdown as CSV
- Downloadable CSV template for formatting your own statements
- Custom CSV upload with drag and drop

## Technology

- Pure JavaScript (ES modules), zero runtime dependencies
- Zero external URLs, CDNs, or network requests at runtime
- Interactive SVG charts hand-built with the DOM API
- Light and dark theme with CSS custom properties
- Responsive at 390px (mobile) and 1280px (desktop)
- Service worker for full offline support after first visit
- Node.js built-in test runner for the test suite

## Project Structure

```
cashlens/
  .nojekyll                  (0 bytes, for GitHub Pages)
  index.html                 (main page)
  sw.js                      (service worker, cashlens-v6 cache, offline support)
  package.json               (npm scripts for test and check)
  LICENSE                    (MIT license)
  css/
    styles.css               (all styles, light and dark theme)
  js/
    app.js                   (main application logic and UI wiring)
    takeaway.js              (verdict banner computation)
    engine/
      csv-parser.js          (CSV parsing and transaction categorization)
      presets.js             (four deterministic 6-month preset datasets)
      recurring-detector.js  (subscription, price-hike, duplicate, fee detection)
      forecaster.js          (cash-flow forecast, runway, debt payoff)
      compound-simulator.js  (compound growth, quantile bands, goal feasibility)
      export.js              (CSV and JSON export)
    charts/
      cashflow-chart.js      (SVG bar plus line chart)
      category-chart.js      (SVG horizontal bar and donut charts)
      compound-chart.js      (SVG fan chart and comparison chart)
  tests/
    csv-parser.test.js
    presets.test.js
    recurring-detector.test.js
    forecaster.test.js
    compound-simulator.test.js
    export.test.js
    takeaway.test.js
    sw.test.js
    contrast.test.js
  scripts/
    check.js                 (syntax, URL, and file checks)
```

## Running Locally

No build step required. Serve the directory with any static file server:

```
python3 -m http.server 8080
```

Then open http://localhost:8080 in your browser.

## Testing

```
npm test
```

Result: 461 tests across 72 suites, all passing. Tests cover CSV parsing, preset determinism, recurring-charge detection, modal category selection, price-hike detection, duplicate-charge detection, fee-leak detection, cash-flow forecasting, emergency runway, snowball vs avalanche payoff math, inflation-adjusted compound growth, seeded quantile bands, goal feasibility, export formats, CSV formula-injection neutralization, verdict banner computation, service worker caching behavior, and upload-zone border contrast.

## Checks

```
npm run check
```

Validates JavaScript syntax on all JS files, confirms zero external runtime URLs in JS/HTML/CSS, scans for dangerous patterns (eval, Function constructor, document.write), verifies the 0-byte .nojekyll file, and confirms all required files exist.

Result: 39 checks passed, 0 errors, 0 warnings (22 JS files syntax-checked).

## Determinism

All randomness in CashLens uses a seeded mulberry32 pseudo-random number generator. The same inputs always produce the same outputs. The four preset datasets use fixed seeds (42101 through 42104). The Monte Carlo quantile bands use a default seed of 12345. This means every judge sees identical results, and every test run is reproducible.

## AI-Assisted Development Disclosure

This project was developed by a solo developer with AI assistance. An AI coding agent contributed to code generation, test authoring, and documentation drafting under the developer's direction. All code was reviewed by the developer and validated by an automated test suite run locally before submission. We disclose this in accordance with the hackathon rules allowing AI tools.

## Educational Disclaimer

CashLens is an educational tool. Projections and estimates are illustrative only, based on simplified models and historical averages. This is not financial advice. Consult a qualified financial advisor before making financial decisions.

## License

MIT

## Competition

Built for the Global FinTech Innovation Challenge 2026 on Devpost.
