# CashLens: Devpost Submission Pack

Global FinTech Innovation Challenge 2026

## Project Name

CashLens

## Tagline

Offline Cash-Flow Forecaster, Subscription Creep Detector, and Compound Goal Simulator

## Live URL

https://aariv.xyz/cashlens/

## Repository URL

https://github.com/draarivpatel-ui/cashlens

## Demo Video URL

https://youtu.be/-GAfl25E83s

## Short Description (280 characters)

CashLens finds hidden subscription creep, forecasts your 12-month cash flow, compares debt payoff strategies, and simulates compound savings goals. Fully offline, zero backend, zero data collection. Your finances never leave your browser.

## Long Description

### The Problem

Most people have no idea how much they lose to subscription creep, avoidable fees, and duplicate charges. Banking apps show transactions but do not analyze them. Spreadsheets are powerful but require manual effort. Existing fintech apps require account connections and send your financial data to remote servers.

### The Solution

CashLens is a fully offline static web app that turns raw bank CSV statements into actionable financial intelligence. Everything runs in the browser. No data ever leaves your device.

### Key Features

1. Subscription Creep Detector: Automatically identifies recurring charges, price hikes, duplicate billing, and fee leaks from CSV statements. Shows annualized savings potential separated into one-time recoverable and recurring savings.

2. Cash-Flow Forecaster: Projects 12 months of cash flow, identifies the minimum balance trough, and calculates emergency-fund runway in months. Editable starting balance for personalized forecasts.

3. Debt Payoff Comparator: Compares snowball vs avalanche strategies with interest saved and payoff timeline for each. Multi-debt presets with divergent APR/balance orders demonstrate genuine Avalanche savings.

4. Compound Goal Simulator: Models savings under inflation with HYSA vs index-fund returns and deterministic P10, P50, P90 quantile bands. Shows the impact of redirecting detected leaks into savings.

5. Six-Step Guided Demo: Walks judges through the full analysis pipeline from data upload to export.

6. Four Realistic Presets: High-School Saver, College Student Budget, Young Professional, and Family Household datasets for instant evaluation without needing a CSV.

### Technical Highlights

- Zero external runtime dependencies. No CDNs, no frameworks, no network requests.
- Fully deterministic engine using seeded pseudo-random number generation.
- Hand-built interactive SVG charts (cash-flow bars, category donut, compound fan chart).
- Light and dark theme with responsive layout at 390px and 1280px.
- Service worker enables full offline functionality after first visit (cashlens-v6 cache, scoped cache reads, waitUntil-guarded cache writes).
- 461 unit tests across 72 suites, all passing.
- Automated check script validates syntax, zero external URLs, and required files.

### Verification

- Test count: 461 tests, 72 suites, 461 passed, 0 failed.
- Check count: 39 checks passed, 0 errors, 0 warnings.
- All JavaScript files pass syntax validation.
- Zero external runtime URLs confirmed by automated scan.
- 0-byte .nojekyll file present for GitHub Pages compatibility.

### AI-Assisted Development Disclosure

This project was developed by a solo developer with AI assistance. An AI coding agent contributed to code generation, test authoring, and documentation drafting under the developer's direction and review. All code was validated by an automated test suite run locally before submission. We disclose this in accordance with the hackathon rules allowing AI tools.

### Educational Disclaimer

CashLens is an educational tool. Projections and estimates are illustrative only, based on simplified models and historical averages. This is not financial advice.

### What Makes CashLens Different

- Privacy first: no accounts, no servers, no tracking. Financial data never leaves the browser.
- Deterministic: seeded algorithms mean every user and every judge sees identical results for the same inputs.
- Educational: shows not just what is wrong but the dollar impact and how to fix it.
- Accessible: four built-in presets mean judges can evaluate the full pipeline in under 60 seconds without preparing any data.

### Future Roadmap

- OFX and QFX file format support beyond CSV
- Bill negotiation letter generator for detected price hikes
- Shared household mode for family financial planning
- Export to popular budgeting apps
