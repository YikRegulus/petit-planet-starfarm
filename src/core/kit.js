/**
 * 《星布谷地》前端共享纯工具与高频输入绑定器（挂载 window.Starfarm.kit）
 */
(function (root) {
  'use strict';

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[c]));
  }

  function colLabel(c) {
    let s = '';
    let n = c;
    while (n >= 0) {
      s = String.fromCharCode(65 + (n % 26)) + s;
      n = Math.floor(n / 26) - 1;
    }
    return s;
  }

  function formatDimPair(c, r) {
    if (c && r) return `${c}×${r}`;
    if (c && !r) return `宽${c}×高不限`;
    if (!c && r) return `宽不限×高${r}`;
    return '宽高不限';
  }

  function flowerSVG(colorHexMap, colorKey, size = 28) {
    const pal = (colorHexMap && (colorHexMap[colorKey] || colorHexMap.white)) || {
      stroke: '#D4CFC3',
      petal: '#FFFFFF',
      center: '#F6C945',
    };
    return `
      <svg width="${size}" height="${size}" viewBox="0 0 36 36" aria-hidden="true">
        <g stroke="${pal.stroke}" stroke-width="1.6" fill="${pal.petal}">
          <circle cx="18" cy="9.5" r="5.6"/>
          <circle cx="26" cy="15.2" r="5.6"/>
          <circle cx="23" cy="24.5" r="5.6"/>
          <circle cx="13" cy="24.5" r="5.6"/>
          <circle cx="10" cy="15.2" r="5.6"/>
        </g>
        <circle cx="18" cy="18" r="4.6" fill="${pal.center}" stroke="${pal.stroke}" stroke-width="1.2"/>
      </svg>`;
  }

  function syncSegActive(containerOrSelector, activeVal, dataAttr = 'val') {
    const rootEl = typeof containerOrSelector === 'string'
      ? document.querySelector(containerOrSelector)
      : containerOrSelector;
    if (!rootEl) return;
    rootEl.querySelectorAll('.seg-btn').forEach(b => {
      b.classList.toggle('active', b.dataset[dataAttr] === activeVal);
    });
  }

  function bindNumericInput(el, opts) {
    if (!el) return;
    const { min = 0, max = 999, onChange, getResetValue, onEmpty, syncOnChange = false } = opts || {};
    el.addEventListener('focus', () => el.select());
    const sync = () => {
      const clean = el.value.replace(/[^\d]/g, '');
      if (el.value !== clean) el.value = clean;
      if (clean === '') {
        if (onEmpty) onEmpty();
        return;
      }
      const next = Math.max(min, Math.min(max, parseInt(clean, 10)));
      if (onChange) onChange(next);
    };
    el.addEventListener('input', sync);
    if (syncOnChange) el.addEventListener('change', sync);
    el.addEventListener('blur', () => {
      if (getResetValue) el.value = String(getResetValue());
    });
  }

  function bindOptionalDimInput(el, maxVal, onChange) {
    if (!el) return;
    el.addEventListener('focus', () => el.select());
    el.addEventListener('input', () => {
      const clean = el.value.replace(/[^\d]/g, '');
      if (el.value !== clean) el.value = clean;
      if (clean === '') {
        onChange(null);
        return;
      }
      const v = parseInt(clean, 10);
      if (v >= 2) onChange(Math.min(maxVal, v));
    });
    el.addEventListener('blur', () => {
      const clean = el.value.replace(/[^\d]/g, '');
      if (clean === '') {
        onChange(null);
        el.value = '';
        return;
      }
      const v = Math.max(2, Math.min(maxVal, parseInt(clean, 10)));
      el.value = String(v);
      onChange(v);
    });
  }

  root.Starfarm = root.Starfarm || {};
  root.Starfarm.kit = {
    escapeHtml,
    colLabel,
    formatDimPair,
    flowerSVG,
    syncSegActive,
    bindNumericInput,
    bindOptionalDimInput,
  };
})(typeof window !== 'undefined' ? window : globalThis);
