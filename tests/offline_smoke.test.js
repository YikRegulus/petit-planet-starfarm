'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const HTML_PATH = path.join(ROOT, 'index.html');

function extractLocalRefs(html) {
  const withoutNoscript = html.replace(/<noscript>[\s\S]*?<\/noscript>/gi, '');
  const scripts = [];
  const styles = [];
  const deferredStyles = [];
  for (const m of withoutNoscript.matchAll(/<script\b([^>]*?)src="([^"]+)"([^>]*)>/gi)) {
    const attrs = `${m[1]} ${m[3]}`;
    assert.ok(!/type\s*=\s*["']module["']/i.test(attrs), `must not use ES module script: ${m[2]}`);
    if (!/^https?:\/\//i.test(m[2])) scripts.push(m[2]);
  }
  for (const m of withoutNoscript.matchAll(/<link\b([^>]*?)rel="stylesheet"([^>]*?)href="([^"]+)"([^>]*)>/gi)) {
    const attrs = `${m[1]} ${m[2]} ${m[4]}`;
    if (!/^https?:\/\//i.test(m[3])) {
      styles.push(m[3]);
      if (/media\s*=\s*["']print["']/i.test(attrs)) deferredStyles.push(m[3]);
    }
  }
  return { scripts, styles, deferredStyles };
}

test('index.html uses lean critical scripts, non-blocking offscreen CSS, and balanced styles', () => {
  const html = fs.readFileSync(HTML_PATH, 'utf8');
  const { scripts, styles, deferredStyles } = extractLocalRefs(html);

  assert.equal(scripts.length, 7, `expected 7 critical defer scripts, got ${scripts.length}: ${scripts.join(', ')}`);
  for (const lazySrc of [
    'src/crop_solver.js',
    'src/domain/recipe_engine.js',
    'src/export/png_exporter.js',
    'src/features/island.js',
    'src/features/crops.js',
    'src/features/recipes.js',
    'src/features/neighbors.js',
  ]) {
    assert.ok(!scripts.includes(lazySrc), `${lazySrc} should be lazy-loaded, not in initial defer scripts`);
    assert.ok(fs.existsSync(path.join(ROOT, lazySrc)), `missing lazy script: ${lazySrc}`);
  }

  assert.equal(styles.length, 6, 'expected 6 domain stylesheets');
  assert.ok(!styles.includes('src/styles.css'), 'legacy monolithic styles.css must not be referenced');
  for (const rel of ['src/styles/crops.css', 'src/styles/recipes.css', 'src/styles/neighbors.css']) {
    assert.ok(deferredStyles.includes(rel), `${rel} should be non-blocking media="print"`);
  }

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

  const baseCss = fs.readFileSync(path.join(ROOT, 'src', 'styles', 'base.css'), 'utf8');
  assert.ok(!baseCss.includes('filter: blur(90px)'), 'base.css must not use expensive blur(90px) aurora filter');

  const workbenchCss = fs.readFileSync(path.join(ROOT, 'src', 'styles', 'workbench.css'), 'utf8');
  assert.ok(!workbenchCss.includes('.mobile-only-filter-btn { display: none; }'), 'workbench.css must not override .mobile-only-filter-btn after recipes.css');
});

test('critical scripts and lazy modules load cleanly under simulated file:// offline environment', async () => {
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
    media: 'all',
    addEventListener() {},
    querySelector() { return makeEl(); },
    querySelectorAll() { return []; },
    closest() { return makeEl(); },
    appendChild() {},
    removeChild() {},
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
      if (!node || !node.src) return;
      const cleanRel = node.src.replace(/^\.\//, '');
      const full = path.join(ROOT, cleanRel);
      const srcCode = fs.readFileSync(full, 'utf8');
      vm.runInContext(srcCode, ctx, { filename: cleanRel });
      if (typeof node.onload === 'function') node.onload();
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
      readyState: 'complete',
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
  for (const key of ['flowerSolver', 'kit', 'store', 'data', 'shell']) {
    assert.ok(sf[key], `Starfarm.${key} should be registered eagerly`);
  }
  assert.ok(sf.features && sf.features.flowers, 'Starfarm.features.flowers should be registered eagerly');

  // Verify dynamic classic script lazy loading under file://
  await Promise.all([
    sf.data.ensureFeature('island'),
    sf.data.ensureFeature('crops'),
    sf.data.ensureFeature('recipes'),
    sf.data.ensureFeature('neighbors'),
    sf.data.ensureExporter(),
  ]);

  for (const key of ['cropSolver', 'recipeEngine', 'exporter']) {
    assert.ok(sf[key], `Starfarm.${key} should be registered after lazy load`);
  }
  for (const feat of ['flowers', 'island', 'crops', 'recipes', 'neighbors']) {
    assert.ok(sf.features && sf.features[feat], `Starfarm.features.${feat} should be registered after lazy load`);
  }
});
