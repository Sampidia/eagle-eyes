import { readShellSource } from './testSupport/readShellSource.mjs';
import { readStylesheet } from './testSupport/readStylesheet.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const css = readStylesheet(path.join(ROOT, 'style.css'));
const ui = readShellSource();
const sceneChrome = fs.readFileSync(
  path.join(ROOT, 'src', 'ui', 'templates', 'scene-chrome.html'),
  'utf8',
);
const sceneJs = fs.readFileSync(
  path.join(ROOT, 'src', 'app', 'scene.js'),
  'utf8',
);

test('Cesium credit container is mounted inside the Credits dialog slot', () => {
  assert.match(sceneChrome, /id="legal-credits-slot"/);
  assert.match(
    sceneJs,
    /getElementById\('legal-credits-slot'\)/,
    'scene.js should mount #cesium-credits inside #legal-credits-slot',
  );
  const creditRule = css.match(/#cesium-credits\s*\{([^}]*)\}/);
  assert.ok(creditRule, '#cesium-credits rule is present');
  assert.match(creditRule[1], /position:\s*static;/);
  assert.doesNotMatch(creditRule[1], /display\s*:\s*none/);
  assert.doesNotMatch(creditRule[1], /visibility\s*:\s*hidden/);
});

test('bottom-left footer exposes About, Terms & Conditions, Privacy, and Credits', () => {
  assert.match(sceneChrome, /id="app-footer"/);
  for (const key of ['about', 'terms', 'privacy', 'credits']) {
    assert.match(
      sceneChrome,
      new RegExp(`data-legal-open="${key}"`),
      `footer must include trigger for ${key}`,
    );
    assert.match(
      sceneChrome,
      new RegExp(`data-legal-tab="${key}"`),
      `dialog must include tab for ${key}`,
    );
    assert.match(
      sceneChrome,
      new RegExp(`data-legal-panel="${key}"`),
      `dialog must include panel for ${key}`,
    );
  }
  assert.match(ui, /bindLegalDialogs/);
});
