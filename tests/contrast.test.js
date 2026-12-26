import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CSS = readFileSync(join(ROOT, 'css', 'styles.css'), 'utf-8');

// Extract the first CSS block for a selector, e.g. ":root" or '.upload-zone'.
// Selectors are matched literally so '.upload-zone' does not match
// '.upload-zone.dragover'.
function extractBlocks(selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(escaped + '\\s*\\{([^}]*)\\}', 'g');
  const blocks = [];
  let m;
  while ((m = re.exec(CSS)) !== null) blocks.push(m[1]);
  return blocks;
}

function parseVariables(block) {
  const vars = {};
  const re = /(--[a-z0-9-]+)\s*:\s*([^;]+);/g;
  let m;
  while ((m = re.exec(block)) !== null) vars[m[1]] = m[2].trim();
  return vars;
}

function resolveVar(value, vars) {
  const m = value.match(/var\((--[a-z0-9-]+)\)/);
  if (!m) return value.trim();
  const resolved = vars[m[1]];
  if (!resolved) throw new Error(`unresolved variable ${m[1]}`);
  return resolved;
}

// WCAG relative luminance and contrast ratio for #rrggbb colors.
function luminance(hex) {
  const channels = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const lin = channels.map((c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

function contrastRatio(hexA, hexB) {
  const a = luminance(hexA);
  const b = luminance(hexB);
  const hi = Math.max(a, b);
  const lo = Math.min(a, b);
  return (hi + 0.05) / (lo + 0.05);
}

function themeVars(dark) {
  const root = parseVariables(extractBlocks(':root')[0]);
  if (!dark) return root;
  const darkBlock = extractBlocks('[data-theme="dark"]')[0];
  return { ...root, ...parseVariables(darkBlock) };
}

// The upload-zone border declaration from the rule that sets a border
// (the base .upload-zone rule, not .dragover or media-query overrides).
function uploadZoneBorderVar() {
  for (const block of extractBlocks('.upload-zone')) {
    const m = block.match(/border\s*:\s*([^;]+);/);
    if (m) {
      const v = m[1].match(/var\((--[a-z0-9-]+)\)/);
      if (v) return v[1];
      return null;
    }
  }
  throw new Error('no border declaration found on .upload-zone');
}

describe('upload-zone border contrast (WCAG 1.4.11, v6 audit fix)', () => {
  const borderVar = uploadZoneBorderVar();

  test('upload-zone border uses a dedicated contrast-checked token', () => {
    assert.ok(borderVar, 'upload-zone border must resolve through a CSS variable');
    assert.notEqual(borderVar, '--border-color', 'decorative --border-color fails 3:1 on the upload zone');
  });

  for (const dark of [false, true]) {
    const theme = dark ? 'dark' : 'light';
    const vars = themeVars(dark);
    const border = resolveVar(`var(${borderVar})`, vars);

    test(`${theme}: border ${border} >= 3.0:1 against page background`, () => {
      const bg = resolveVar('var(--bg-primary)', vars);
      const ratio = contrastRatio(border, bg);
      assert.ok(ratio >= 3.0, `expected >= 3.0:1, got ${ratio.toFixed(2)}:1 (${border} on ${bg})`);
    });

    test(`${theme}: border ${border} >= 3.0:1 against card background`, () => {
      const bg = resolveVar('var(--bg-secondary)', vars);
      const ratio = contrastRatio(border, bg);
      assert.ok(ratio >= 3.0, `expected >= 3.0:1, got ${ratio.toFixed(2)}:1 (${border} on ${bg})`);
    });
  }
});
