'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const HTML_PATH = path.join(ROOT, 'index.html');

function extractLocalRefs(html) {
  const scripts = [];
  const styles = [];
  for (const m of html.matchAll(/<script\b([^>]*?)src="([^"]+)"([^>]*)>/gi)) {
    const attrs = `${m[1]} ${m[3]}`;
    assert.ok(!/type\s*=\s*["']module["']/i.test(attrs), `must not use ES module script: ${m[2]}`);
    if (!/^https?:\/\//i.test(m[2])) scripts.push(m[2]);
  }
  for (const m of html.matchAll(/<link\b[^>]*rel="stylesheet"[^>]*href="([^"]+)"/gi)) {
    if (!/^https?:\/\//i.test(m[1])) styles.push(m[1]);
  }
  return { scripts, styles };
}

test('index.html references only existing local classic scripts and balanced CSS files', () => {
  const html = fs.readFileSync(HTML_PATH, 'utf8');
  const { scripts, styles } = extractLocalRefs(html);

  assert.ok(scripts.length >= 10, 'expected modular classic defer scripts');
  assert.ok(styles.length >= 6, 'expected split domain stylesheets');
  assert.ok(!styles.includes('src/styles.css'), 'legacy monolithic styles.css must not be referenced');

  for (const rel of scripts) {
    assert.ok(fs.existsSync(path.join(ROOT, rel)), `missing script: ${rel}`);
  }
  for (const rel of styles) {
    const full = path.join(ROOT, rel);
    assert.ok(fs.existsSync(full), `missing stylesheet: ${rel}`);
    const css = fs.readFileSync(full, 'utf8');
    const opens = (css.match(/\{/g) || []).length;
    const closes = (css.match(/\}/g) || []).length;
    assert.equal(opens, closes, `unbalanced braces in ${rel}: ${opens} vs ${closes}`);
  }

  const workbenchCss = fs.readFileSync(path.join(ROOT, 'src', 'styles', 'workbench.css'), 'utf8');
  assert.ok(!workbenchCss.includes('.mobile-only-filter-btn { display: none; }'), 'workbench.css must not override .mobile-only-filter-btn after recipes.css');
});

test('all classic scripts load cleanly in order under simulated file:// offline environment', () => {
  const html = fs.readFileSync(HTML_PATH, 'utf8');
  const { scripts } = extractLocalRefs(html);

  const makeEl = () => ({
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    dataset: {},
    style: {},
    value: '',
    textContent: '',
    innerHTML: '',
    checked: false,
    addEventListener() {},
    querySelector() { return makeEl(); },
    querySelectorAll() { return []; },
    closest() { return makeEl(); },
    appendChild() {},
    setAttribute() {},
    removeAttribute() {},
    focus() {},
    select() {},
    click() {},
    scrollIntoView() {},
    getBoundingClientRect() { return { top: 0 }; },
  });

  const head = {
    appendChild(node) {
      if (node && node.src && node.src.endsWith('bundle.js')) {
        const bundleSrc = fs.readFileSync(path.join(ROOT, 'data', 'bundle.js'), 'utf8');
        vm.runInContext(bundleSrc, ctx, { filename: 'data/bundle.js' });
        if (typeof node.onload === 'function') node.onload();
      }
    },
  };

  const sandbox = {
    console,
    setTimeout: () => 0,
    clearTimeout: () => {},
    requestAnimationFrame: () => 0,
    location: { protocol: 'file:', hostname: '' },
    name: '',
    innerWidth: 1280,
    scrollTo() {},
    addEventListener() {},
    localStorage: { getItem: () => null, setItem() {} },
    sessionStorage: { getItem: () => null, setItem() {} },
    Image: function Image() { this.src = ''; this.complete = false; this.naturalWidth = 0; },
    document: {
      title: '',
      head,
      body: makeEl(),
      documentElement: makeEl(),
      activeElement: null,
      getElementById: () => makeEl(),
      querySelector: () => makeEl(),
      querySelectorAll: () => [],
      createElement: () => makeEl(),
      addEventListener() {},
    },
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  const ctx = vm.createContext(sandbox);

  for (const rel of scripts) {
    const code = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    vm.runInContext(code, ctx, { filename: rel });
  }

  const sf = sandbox.Starfarm;
  assert.ok(sf, 'window.Starfarm namespace should be initialized');
  for (const key of ['flowerSolver', 'cropSolver', 'recipeEngine', 'kit', 'store', 'data', 'shell', 'exporter']) {
    assert.ok(sf[key], `Starfarm.${key} should be registered`);
  }
  for (const feat of ['flowers', 'island', 'crops', 'recipes', 'neighbors']) {
    assert.ok(sf.features && sf.features[feat], `Starfarm.features.${feat} should be registered`);
  }
});
