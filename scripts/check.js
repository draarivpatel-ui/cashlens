#!/usr/bin/env node
/**
 * CashLens Check Script
 * Validates: JS syntax, zero external runtime URLs, .nojekyll presence.
 * Exit code 0 = all checks pass, 1 = failures found.
 */

import { readFileSync, readdirSync, statSync, existsSync } from 'fs';
import { join, extname, relative } from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';
import { execSync } from 'child_process';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

let errors = [];
let warnings = [];
let checksPassed = 0;

function pass(msg) {
  checksPassed++;
  console.log(`  PASS  ${msg}`);
}

function fail(msg) {
  errors.push(msg);
  console.log(`  FAIL  ${msg}`);
}

function warn(msg) {
  warnings.push(msg);
  console.log(`  WARN  ${msg}`);
}

// ---------- Collect all files ----------
function walk(dir, exts = null) {
  const results = [];
  const entries = readdirSync(dir);
  for (const entry of entries) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      if (entry === 'node_modules' || entry === '.git') continue;
      results.push(...walk(full, exts));
    } else {
      if (exts === null || exts.includes(extname(entry))) {
        results.push(full);
      }
    }
  }
  return results;
}

console.log('\n=== CashLens Check ===\n');

// ---------- Check 1: .nojekyll exists ----------
console.log('1. .nojekyll file:');
const nojekyllPath = join(ROOT, '.nojekyll');
if (existsSync(nojekyllPath)) {
  const content = readFileSync(nojekyllPath, 'utf-8');
  if (content.length === 0) {
    pass('.nojekyll exists and is 0 bytes');
  } else {
    fail(`.nojekyll exists but is not 0 bytes (${content.length} bytes)`);
  }
} else {
  fail('.nojekyll is missing');
}

// ---------- Check 2: JS syntax ----------
console.log('\n2. JavaScript syntax:');
const jsFiles = walk(ROOT, ['.js']);
let syntaxOk = 0;
for (const file of jsFiles) {
  const rel = relative(ROOT, file);
  try {
    execSync(`node --check "${file}"`, { stdio: 'pipe', cwd: ROOT });
    syntaxOk++;
    pass(`${rel}`);
  } catch (e) {
    const stderr = e.stderr?.toString() || e.message;
    fail(`${rel}: ${stderr.split('\n')[0]}`);
  }
}
console.log(`  (${syntaxOk}/${jsFiles.length} files passed)`);

// ---------- Check 3: Zero external runtime URLs ----------
console.log('\n3. External runtime URL scan:');
const runtimeFiles = walk(ROOT, ['.js', '.html', '.css']);
const externalPatterns = [
  { pattern: /https?:\/\/(?!localhost|127\.0\.0\.1|www\.w3\.org)/gi, name: 'HTTP(S) URL' },
  { pattern: /\/\/cdn\./gi, name: 'CDN reference' },
  { pattern: /unpkg\.com/gi, name: 'unpkg CDN' },
  { pattern: /cdnjs\./gi, name: 'cdnjs CDN' },
  { pattern: /jsdelivr\./gi, name: 'jsDelivr CDN' },
  { pattern: /googleapis\.com/gi, name: 'Google APIs' },
  { pattern: /fonts\.google/gi, name: 'Google Fonts' },
  { pattern: /@import\s+url\(['"]?https?:/gi, name: 'CSS external import' },
  { pattern: /<script[^>]+src=['"]https?:/gi, name: 'External script tag' },
  { pattern: /<link[^>]+href=['"]https?:/gi, name: 'External link tag' },
  { pattern: /fetch\(['"]https?:/gi, name: 'External fetch call' },
  { pattern: /XMLHttpRequest/gi, name: 'XMLHttpRequest usage' },
];

// Files to skip for URL scanning (docs, tests, check script itself)
const skipFiles = ['README.md', 'DEVPOST_SUBMISSION_PACK.md', 'check.js', '.gitignore', 'package.json'];

let urlIssues = 0;
for (const file of runtimeFiles) {
  const rel = relative(ROOT, file);
  if (skipFiles.some(s => rel.endsWith(s))) continue;
  if (rel.startsWith('tests/') || rel.startsWith('scripts/')) continue;

  const content = readFileSync(file, 'utf-8');
  for (const { pattern, name } of externalPatterns) {
    const matches = content.match(pattern);
    if (matches) {
      // Filter out acceptable matches
      const filtered = matches.filter(m => {
        // Allow SVG namespace (not a runtime fetch)
        if (m.includes('www.w3.org/2000/svg')) return false;
        // Allow localhost
        if (m.includes('localhost') || m.includes('127.0.0.1')) return false;
        // Allow comments mentioning URLs (simple heuristic: check if line starts with // or *)
        return true;
      });
      if (filtered.length > 0) {
        fail(`${rel}: found ${name}: ${[...new Set(filtered)].join(', ')}`);
        urlIssues++;
      }
    }
  }
}

if (urlIssues === 0) {
  pass('Zero external runtime URLs found in JS/HTML/CSS');
}

// ---------- Check 4: No eval or Function constructor in engine ----------
console.log('\n4. Dangerous pattern scan:');
const engineFiles = walk(join(ROOT, 'js', 'engine'), ['.js']);
for (const file of engineFiles) {
  const rel = relative(ROOT, file);
  const content = readFileSync(file, 'utf-8');
  if (/\beval\s*\(/.test(content)) {
    fail(`${rel}: uses eval()`);
  }
  if (/new\s+Function\s*\(/.test(content)) {
    fail(`${rel}: uses Function constructor`);
  }
  if (/document\.write\s*\(/.test(content)) {
    fail(`${rel}: uses document.write()`);
  }
}
pass('No eval, Function constructor, or document.write in engine files');

// ---------- Check 5: Required files exist ----------
console.log('\n5. Required files:');
const required = [
  'index.html',
  'sw.js',
  'package.json',
  'css/styles.css',
  'js/app.js',
  'js/engine/csv-parser.js',
  'js/engine/presets.js',
  'js/engine/recurring-detector.js',
  'js/engine/forecaster.js',
  'js/engine/compound-simulator.js',
  'js/engine/export.js',
  'js/charts/cashflow-chart.js',
  'js/charts/category-chart.js',
  'js/charts/compound-chart.js',
];
for (const f of required) {
  if (existsSync(join(ROOT, f))) {
    pass(f);
  } else {
    fail(`Missing required file: ${f}`);
  }
}

// ---------- Summary ----------
console.log('\n=== Summary ===');
console.log(`Checks passed: ${checksPassed}`);
console.log(`Errors: ${errors.length}`);
console.log(`Warnings: ${warnings.length}`);

if (errors.length > 0) {
  console.log('\nErrors:');
  errors.forEach(e => console.log(`  - ${e}`));
  process.exit(1);
}

console.log('\nAll checks passed.');
process.exit(0);
