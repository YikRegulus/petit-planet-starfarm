/**
 * 《星布谷地》沐雪种星工作台 v2.1 —— 主应用逻辑
 * 架构：纯静态前端 + 独立 data/*.json 热更新 + 本地 localStorage 双向联动存档
 */

(function () {
  const STORAGE_KEY = 'petit_planet_workbench_v22';
  const LEGACY_STORAGE_KEY = 'petit_planet_workbench_v21';

  let SITE_META = null;
  let TIER_META = {};
  let COLOR_HEX = {};
  let FLOWER_SPECIES = [];
  let CROP_LIST = [];
  let CROP_TIPS = [];
  const CROP_IMG_CACHE = {};

  const state = {
    activeTab: 'crops',            // 'crops' | 'flowers' | 'island'
    speciesId: 'iceflower',
    countsBySpecies: {},           // speciesId -> { flowerId: number }
    activeSpeciesMap: {},          // speciesId -> boolean (true=正在种, false=已封地)

    // 鲜花布局方式（flowerPatchR / flowerPatchC 允许为 null = 不限）
    flowerLayoutMode: 'free',      // 'free' | 'patch'
    flowerPatchR: 3,
    flowerPatchC: 6,
    customPatchCounts: {},         // `${speciesId}:${recipeId}` -> number
    optStyle: 'max',               // 'max' | 'neat'
    includeOptional: false,
    strictAntiLeak: false,
    showHoleHeat: false,

    // 鲜花分片交互状态（key = `${speciesId}:${recipeId}:${patchIdx}`）
    currentPlan: null,
    patchRotations: {},
    manualGrids: {},
    editModePatches: {},
    pickedCell: {},
    selectedCell: {},
    checkedRows: {},

    // 总控台视图
    islandView: 'all',             // 'all' | 'active_only' | 'grouped'
    collapsedGroups: {},           // category -> boolean

    // 农田排阵状态（默认 90 格总上限 + 默认按单片 6×5 = 3 片；宽/高留空即不限）
    cropGoal: 'bountiful',         // 'bountiful' | 'exotic' | 'both' | 'fruitking'
    cropMaxPlots: 90,              // 固定总上限，绝不被单片规格篡改！
    cropLayoutMode: 'patch',       // 'free' | 'patch'
    cropPatchR: 5,                 // null 表示高度不限
    cropPatchC: 6,                 // null 表示宽度不限
    cropSingleId: 'wheat',
    exoticK: '9',                  // '4' | '5' | '9'
    cropExoticSelected: {
      '4': ['chili', 'wheat', 'rice', 'dragonfruit'],
      '5': ['wheat', 'rice', 'chili', 'garlic', 'dragonfruit'],
      '9': ['potato', 'pineapple', 'melon', 'carrot', 'corn', 'cucumber', 'cabbage', 'strawberry', 'eggplant'],
    },
    bothBountifulPlots: 30,
    bothBountifulPatches: 1,
    remainderTarget: 'bountiful',  // 'bountiful' | 'exotic'
    // 多作物梦幻果王状态：支持同时勾选多种作物并各自录入丰硕/奇异母株数
    fkSelectedIds: ['wheat', 'rice'],
    fkCountsByCrop: {
      wheat: { b: 4, e: 3 },
      rice: { b: 2, e: 2 },
    },
    cropCheckedRows: {},           // patchIdx -> Set(r)
    cropSelectedCell: {},          // patchIdx -> { r, c }
    cropRefFilter: 'all',
    currentCropPlan: null,
  };

  // ==================== 工具函数 ====================

  function colLabel(c) {
    let s = '';
    let n = c;
    while (n >= 0) { s = String.fromCharCode(65 + (n % 26)) + s; n = Math.floor(n / 26) - 1; }
    return s;
  }

  function showToast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.add('hidden'), 2400);
  }

  function parseCleanInt(raw, min, max) {
    const cleaned = String(raw || '').replace(/[^\d]/g, '');
    if (cleaned === '') return min;
    const v = parseInt(cleaned, 10);
    return Number.isNaN(v) ? min : Math.max(min, Math.min(max, v));
  }

  function formatDimPair(c, r) {
    if (c && r) return `${c}×${r}`;
    if (c && !r) return `宽${c}×高不限`;
    if (!c && r) return `宽不限×高${r}`;
    return '宽高不限';
  }

  function getFkCounts(cid) {
    if (!state.fkCountsByCrop[cid]) state.fkCountsByCrop[cid] = { b: 2, e: 2 };
    return state.fkCountsByCrop[cid];
  }

  function preloadCropImages() {
    const inlineIcons = window.__STARFARM_ICONS__ || null;
    for (const c of CROP_LIST) {
      if (!c.icon || CROP_IMG_CACHE[c.id]) continue;
      const img = new Image();
      img.src = (inlineIcons && inlineIcons[c.id]) ? inlineIcons[c.id] : c.icon;
      CROP_IMG_CACHE[c.id] = img;
    }
  }

  function getSpecies(id) {
    return FLOWER_SPECIES.find(s => s.id === id) || FLOWER_SPECIES[0];
  }

  function getCrop(id) {
    return CROP_LIST.find(c => c.id === id) || CROP_LIST[0];
  }

  function getSpeciesCounts(sp) {
    if (!state.countsBySpecies[sp.id]) {
      const init = {};
      for (const f of sp.flowers) init[f.id] = sp.defaultActive ? (f.defaultCount || 0) : 0;
      if (sp.id === 'custom') {
        for (const f of sp.flowers) init[f.id] = f.defaultCount || 0;
      }
      state.countsBySpecies[sp.id] = init;
    }
    return state.countsBySpecies[sp.id];
  }

  function speciesTotalFlowers(sp) {
    const cnt = getSpeciesCounts(sp);
    return Object.values(cnt).reduce((a, b) => a + (b || 0), 0);
  }

  function isSpeciesActiveOnIsland(sp) {
    if (sp.id === 'custom') return false;
    if (state.activeSpeciesMap[sp.id] !== undefined) return !!state.activeSpeciesMap[sp.id];
    return !!sp.defaultActive;
  }

  function flowerSVG(colorKey, size = 28) {
    const pal = COLOR_HEX[colorKey] || COLOR_HEX.white;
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

  function patchKey(spId, recipeId, pIdx) {
    return `${spId}:${recipeId}:${pIdx}`;
  }

  function clearSpeciesManualGrids(spId) {
    for (const k of Object.keys(state.manualGrids)) {
      if (k.startsWith(spId + ':')) delete state.manualGrids[k];
    }
    state.pickedCell = {};
  }

  // ==================== 持久化 ====================

  function saveLocal() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        speciesId: state.speciesId,
        countsBySpecies: state.countsBySpecies,
        activeSpeciesMap: state.activeSpeciesMap,
        flowerLayoutMode: state.flowerLayoutMode,
        flowerPatchR: state.flowerPatchR,
        flowerPatchC: state.flowerPatchC,
        customPatchCounts: state.customPatchCounts,
        optStyle: state.optStyle,
        includeOptional: state.includeOptional,
        strictAntiLeak: state.strictAntiLeak,
        showHoleHeat: state.showHoleHeat,
        islandView: state.islandView,
        cropGoal: state.cropGoal,
        cropMaxPlots: state.cropMaxPlots,
        cropLayoutMode: state.cropLayoutMode,
        cropPatchR: state.cropPatchR,
        cropPatchC: state.cropPatchC,
        cropSingleId: state.cropSingleId,
        exoticK: state.exoticK,
        cropExoticSelected: state.cropExoticSelected,
        bothBountifulPlots: state.bothBountifulPlots,
        bothBountifulPatches: state.bothBountifulPatches,
        remainderTarget: state.remainderTarget,
        fkSelectedIds: state.fkSelectedIds,
        fkCountsByCrop: state.fkCountsByCrop,
      }));
    } catch (_) {}
  }

  function loadLocal() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        // 若存在 v2.1 存档，温和迁移鲜花数量与在种开关，农田保留全新 v2.2 默认值（90 格 / 3 片 6×5）
        const legacy = localStorage.getItem(LEGACY_STORAGE_KEY);
        if (legacy) {
          const ld = JSON.parse(legacy);
          if (ld.countsBySpecies) state.countsBySpecies = ld.countsBySpecies;
          if (ld.activeSpeciesMap) state.activeSpeciesMap = ld.activeSpeciesMap;
        }
        return;
      }
      const d = JSON.parse(raw);
      const keys = [
        'speciesId', 'countsBySpecies', 'activeSpeciesMap',
        'flowerLayoutMode', 'flowerPatchR', 'flowerPatchC', 'customPatchCounts',
        'optStyle', 'includeOptional', 'strictAntiLeak', 'showHoleHeat', 'islandView',
        'cropGoal', 'cropMaxPlots', 'cropLayoutMode', 'cropPatchR', 'cropPatchC',
        'cropSingleId', 'exoticK', 'cropExoticSelected', 'bothBountifulPlots', 'bothBountifulPatches',
        'remainderTarget', 'fkSelectedIds', 'fkCountsByCrop',
      ];
      for (const k of keys) {
        if (d[k] !== undefined) state[k] = d[k];
      }
    } catch (_) {}
  }

  function loadOfflineBundle() {
    return new Promise((resolve, reject) => {
      if (window.__STARFARM_DATA__) return resolve(window.__STARFARM_DATA__);
      const s = document.createElement('script');
      s.src = './data/bundle.js';
      s.onload = () => {
        if (window.__STARFARM_DATA__) resolve(window.__STARFARM_DATA__);
        else reject(new Error('Offline bundle empty'));
      };
      s.onerror = () => reject(new Error('Offline bundle load failed'));
      document.head.appendChild(s);
    });
  }

  function applyLoadedData(meta, flwData, crpData) {
    SITE_META = meta;
    TIER_META = flwData.TIER_META;
    COLOR_HEX = flwData.COLOR_HEX;
    FLOWER_SPECIES = flwData.FLOWER_SPECIES;
    CROP_LIST = crpData.crops;
    CROP_TIPS = crpData.tips || [];
    preloadCropImages();
  }

  async function loadAllJSON() {
    if (window.location.protocol === 'file:') {
      const b = await loadOfflineBundle();
      applyLoadedData(b.site_meta, b.flowers, b.crops);
      return;
    }
    try {
      const bust = '?t=' + Date.now();
      const opts = { cache: 'no-store' };
      const [metaRes, flwRes, crpRes] = await Promise.all([
        fetch('./data/site_meta.json' + bust, opts),
        fetch('./data/flowers.json' + bust, opts),
        fetch('./data/crops.json' + bust, opts),
      ]);
      if (!metaRes.ok || !flwRes.ok || !crpRes.ok) throw new Error('JSON load failed');
      const [meta, flwData, crpData] = await Promise.all([metaRes.json(), flwRes.json(), crpRes.json()]);
      applyLoadedData(meta, flwData, crpData);
    } catch (_) {
      const b = await loadOfflineBundle();
      applyLoadedData(b.site_meta, b.flowers, b.crops);
    }
  }

  function applySiteMeta() {
    if (!SITE_META) return;
    document.title = SITE_META.siteName;
    document.getElementById('site-title').textContent = SITE_META.siteName;
    document.getElementById('site-subtitle').textContent = SITE_META.subtitle;
    document.getElementById('data-version-badge').textContent = SITE_META.dataVersion;
    document.getElementById('footer-signature').textContent = SITE_META.footerNote;
    document.getElementById('footer-version').textContent = `${SITE_META.gameVersion} ｜ 数据更新：${SITE_META.dataVersion}`;
    document.getElementById('changelog-body').innerHTML = (SITE_META.changelog || []).map(entry => `
      <div class="rule-card">
        <h4>📅 ${entry.date} · ${entry.title}</h4>
        <ul>${entry.items.map(it => `<li>${it}</li>`).join('')}</ul>
      </div>`).join('');
  }

  // ==================== 顶栏 Tab 切换 ====================

  function switchTab(tab) {
    state.activeTab = tab;
    document.querySelectorAll('.nav-tab').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
    document.getElementById('tab-flowers').classList.toggle('hidden', tab !== 'flowers');
    document.getElementById('tab-island').classList.toggle('hidden', tab !== 'island');
    document.getElementById('tab-crops').classList.toggle('hidden', tab !== 'crops');

    if (tab === 'flowers') {
      renderSpeciesSelectorBar();
      renderFlowerControls();
      recomputeFlowers();
    } else if (tab === 'island') {
      renderIslandDashboard();
    } else if (tab === 'crops') {
      renderCropPlanner();
      renderCropRefTable();
    }
    updateIslandBadge();
  }

  function updateIslandBadge() {
    let cnt = 0;
    for (const sp of FLOWER_SPECIES) {
      if (sp.id === 'custom') continue;
      if (isSpeciesActiveOnIsland(sp) && speciesTotalFlowers(sp) > 0) cnt++;
    }
    document.getElementById('island-active-badge').textContent = String(cnt);
  }

  // ==================== TAB 1：鲜花杂交排阵 ====================

  function renderSpeciesSelectorBar() {
    const groups = [
      { label: '五大冲金', items: FLOWER_SPECIES.filter(s => s.category === 'gold') },
      { label: '星海紫花', items: FLOWER_SPECIES.filter(s => s.category === 'starsea_purple') },
      { label: '星球常驻', items: FLOWER_SPECIES.filter(s => s.category === 'planet') },
      { label: '自由计算', items: FLOWER_SPECIES.filter(s => s.category === 'custom') },
    ];
    const wrap = document.getElementById('species-selector-bar');
    wrap.innerHTML = groups.map(g => `
      <div class="sp-group-row">
        <span class="sp-group-label">${g.label}</span>
        ${g.items.map(sp => {
          const active = sp.id === state.speciesId;
          const onIsland = isSpeciesActiveOnIsland(sp) && speciesTotalFlowers(sp) > 0;
          return `
            <button class="sp-chip ${active ? 'active' : ''}" data-pick-sp="${sp.id}">
              <span>${sp.icon}</span><span>${sp.name}</span>
              ${onIsland ? '<span class="chip-dot" title="全岛在种中"></span>' : ''}
            </button>`;
        }).join('')}
      </div>`).join('');

    wrap.querySelectorAll('[data-pick-sp]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.speciesId = btn.dataset.pickSp;
        state.patchRotations = {};
        state.editModePatches = {};
        state.pickedCell = {};
        state.selectedCell = {};
        state.checkedRows = {};
        renderSpeciesSelectorBar();
        renderFlowerControls();
        recomputeFlowers();
      });
    });
  }

  function renderFlowerControls() {
    const sp = getSpecies(state.speciesId);
    const counts = getSpeciesCounts(sp);

    document.getElementById('flower-active-pill').textContent = `${sp.icon} ${sp.name} · ${sp.goldSummary}`;
    document.getElementById('flower-source-tip').textContent = `📍 ${sp.sourceTip}`;

    const chkIsland = document.getElementById('chk-current-island-active');
    const lblIsland = document.getElementById('lbl-current-island-active');
    const wrapToggle = chkIsland.closest('.island-inline-toggle');
    if (sp.id === 'custom') {
      wrapToggle.classList.add('hidden');
    } else {
      wrapToggle.classList.remove('hidden');
      const on = isSpeciesActiveOnIsland(sp);
      chkIsland.checked = on;
      lblIsland.textContent = on ? '全岛在种中' : '已铺砖封地';
    }

    document.getElementById('flow-title').textContent = `${sp.icon} ${sp.name} · 杂交合成路线`;
    document.getElementById('flowchart-canvas').innerHTML = sp.flowchart.map(row => `
      <div class="flow-row">
        ${row.map(item => {
          if (item.arrow) return `<span class="flow-arrow">${item.arrow}</span>`;
          const t = TIER_META[item.tier] || TIER_META.C;
          const col = COLOR_HEX[item.color] || COLOR_HEX.white;
          return `
            <div class="flow-node" style="border-color:${t.border};background:${t.bg}">
              <span class="flow-node-dot" style="background:${col.petal};border-color:${col.stroke}"></span>
              <div>
                <div class="flow-node-main">${item.text}</div>
                <div class="flow-node-sub" style="color:${t.color}">${item.sub}</div>
              </div>
            </div>`;
        }).join('')}
      </div>`).join('');

    const grid = document.getElementById('flower-inputs-grid');
    grid.innerHTML = sp.flowers.map(f => {
      const t = TIER_META[f.tier];
      const val = counts[f.id] || 0;
      return `
        <div class="flower-input-card ${val > 0 ? 'has-value' : ''}" data-card-fid="${f.id}" style="border-color:${val > 0 ? t.border : 'var(--border)'}">
          <div class="flower-input-top">
            <span class="flower-label">${flowerSVG(f.color, 20)}<span>${f.name}</span></span>
            <span class="tier-pill" style="background:${t.badgeBg};color:${t.badgeText}">${t.label}</span>
          </div>
          <div class="stepper">
            <button type="button" class="stepper-btn" data-step="-1" data-fid="${f.id}">−</button>
            <input type="text" inputmode="numeric" class="clean-num-input" value="${val}" data-input-fid="${f.id}" />
            <button type="button" class="stepper-btn" data-step="1" data-fid="${f.id}">+</button>
          </div>
          <div class="flower-hint">${f.hint}</div>
        </div>`;
    }).join('');

    grid.querySelectorAll('.stepper-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const fid = btn.dataset.fid;
        const next = Math.max(0, Math.min(200, (counts[fid] || 0) + parseInt(btn.dataset.step, 10)));
        counts[fid] = next;
        const inp = grid.querySelector(`input[data-input-fid="${fid}"]`);
        if (inp) inp.value = String(next);
        clearSpeciesManualGrids(sp.id);
        updateFlowerCardVisual(fid, next, sp);
        recomputeFlowers();
      });
    });

    grid.querySelectorAll('input[data-input-fid]').forEach(inp => {
      inp.addEventListener('focus', () => inp.select());
      inp.addEventListener('input', () => {
        const fid = inp.dataset.inputFid;
        const clean = inp.value.replace(/[^\d]/g, '');
        if (inp.value !== clean) inp.value = clean;
        counts[fid] = clean === '' ? 0 : Math.min(200, parseInt(clean, 10));
        clearSpeciesManualGrids(sp.id);
        updateFlowerCardVisual(fid, counts[fid], sp);
        recomputeFlowers();
      });
      inp.addEventListener('blur', () => {
        inp.value = String(counts[inp.dataset.inputFid] || 0);
      });
    });

    // 布局方式控件同步（宽/高为 null 时输入框显示为空 = 不限）
    document.querySelectorAll('#seg-flower-layout .seg-btn').forEach(b => b.classList.toggle('active', b.dataset.val === state.flowerLayoutMode));
    document.getElementById('flower-patch-options').classList.toggle('hidden', state.flowerLayoutMode !== 'patch');
    document.getElementById('inp-flw-pr').value = state.flowerPatchR ? String(state.flowerPatchR) : '';
    document.getElementById('inp-flw-pc').value = state.flowerPatchC ? String(state.flowerPatchC) : '';
    syncFlowerPresetButtons();

    document.querySelectorAll('#seg-opt-style .seg-btn').forEach(b => b.classList.toggle('active', b.dataset.val === state.optStyle));
    document.getElementById('wrap-optional-toggle').classList.toggle('hidden', !sp.recipes.some(r => r.optional));
    document.getElementById('chk-optional').checked = state.includeOptional;
    document.getElementById('wrap-antileak-toggle').classList.toggle('hidden', !sp.recipes.some(r => r.selfLeakOf));
    document.getElementById('chk-antileak').checked = state.strictAntiLeak;
    document.getElementById('chk-hole-heat').checked = state.showHoleHeat;
  }

  function syncFlowerPresetButtons() {
    const cur = (state.flowerPatchR && state.flowerPatchC) ? `${state.flowerPatchR}x${state.flowerPatchC}` : '';
    document.querySelectorAll('[data-flw-preset]').forEach(b => {
      b.classList.toggle('active-preset', cur !== '' && b.dataset.flwPreset === cur);
    });
  }

  function updateFlowerCardVisual(fid, val, sp) {
    const card = document.querySelector(`.flower-input-card[data-card-fid="${fid}"]`);
    if (!card) return;
    const f = sp.flowers.find(x => x.id === fid);
    const t = TIER_META[f.tier];
    card.classList.toggle('has-value', val > 0);
    card.style.borderColor = val > 0 ? t.border : 'var(--border)';
  }

  function getPatchDisplayed(sp, z, p) {
    const pk = patchKey(sp.id, z.recipe.id, p.patchIdx);
    const isManual = !!state.manualGrids[pk];
    let grid = isManual ? state.manualGrids[pk] : p.grid;
    if (!isManual && state.patchRotations[pk]) grid = rotateGrid90(grid);
    const ev = evaluateGrid(grid, z.mode);
    return { pk, grid, ev, isManual };
  }

  function recomputeFlowers() {
    const sp = getSpecies(state.speciesId);
    const counts = getSpeciesCounts(sp);

    const optFlowers = sp.flowers.filter(f => f.role === 'optional');
    if (optFlowers.some(f => (counts[f.id] || 0) > 0) && !state.includeOptional) {
      state.includeOptional = true;
      document.getElementById('chk-optional').checked = true;
    }

    const perRecipePatchCounts = {};
    for (const r of sp.recipes) {
      const k = `${sp.id}:${r.id}`;
      if (state.customPatchCounts[k]) perRecipePatchCounts[r.id] = state.customPatchCounts[k];
    }

    const plan = planSpecies(sp, counts, {
      layoutMode: state.flowerLayoutMode,
      patchR: state.flowerPatchR,
      patchC: state.flowerPatchC,
      customPatchCounts: perRecipePatchCounts,
      optStyle: state.optStyle,
      includeOptional: state.includeOptional,
      strictAntiLeak: state.strictAntiLeak,
    });

    state.currentPlan = plan;
    saveLocal();
    updateIslandBadge();
    renderSpeciesSelectorBar();
    renderFlowerSummaryAndZones(sp, plan);
  }

  function renderFlowerSummaryAndZones(sp, plan) {
    let realTotalRolls = 0;
    let totalPatchCount = 0;
    for (const z of plan.zones) {
      for (const p of z.patches) {
        realTotalRolls += getPatchDisplayed(sp, z, p).ev.totalRolls;
        totalPatchCount++;
      }
    }

    const sharedFlower = sp.flowers.find(f => f.role === 'shared') || sp.flowers[0];
    const sharedUsed = plan.used[sharedFlower.id] || 0;
    const sharedTotal = plan.counts[sharedFlower.id] || 0;
    const totalUsedFlowers = Object.values(plan.used).reduce((a, b) => a + b, 0);
    const avgRolls = totalUsedFlowers > 0 ? (realTotalRolls / totalUsedFlowers).toFixed(2) : '0.00';
    const topGoal = plan.zones.length > 0
      ? `${plan.zones[0].recipe.outName}（${TIER_META[plan.zones[0].recipe.outTier].short}）`
      : '暂无有效分区';

    const isExactFlowerPatch = state.flowerLayoutMode === 'patch' && state.flowerPatchR && state.flowerPatchC;
    const flwDimText = formatDimPair(state.flowerPatchC, state.flowerPatchR);
    document.getElementById('flower-kpi-row').innerHTML = `
      <div class="kpi-card c-rose">
        <div class="kpi-val rose">${realTotalRolls} 次</div>
        <div class="kpi-label">总有效有向判定（株均 ${avgRolls} 次）</div>
      </div>
      <div class="kpi-card c-emerald">
        <div class="kpi-val emerald">${isExactFlowerPatch ? `${totalPatchCount} 片 (${flwDimText})` : `${plan.zones.length} 个区`}</div>
        <div class="kpi-label">${state.flowerLayoutMode === 'patch' ? (isExactFlowerPatch ? '按单片模组多片铺设' : `单边/不限布局（${flwDimText}）`) : '纯自由最大期望'}</div>
      </div>
      <div class="kpi-card c-sky">
        <div class="kpi-val sky">${sharedUsed} / ${sharedTotal} 朵</div>
        <div class="kpi-label">${sharedFlower.name}已分配 / 总数</div>
      </div>
      <div class="kpi-card c-amber">
        <div class="kpi-val amber">${topGoal}</div>
        <div class="kpi-label">当前最高冲击目标</div>
      </div>`;

    const bar = document.getElementById('flower-status-bar');
    if (plan.zones.length === 0) {
      bar.className = 'info-banner warn';
      bar.innerHTML = '⚠️ 当前花株数量不足以构成合法杂交（纯自交至少 2 株；异色杂交需双方各 ≥1 株），请在上方填入花株数量。';
    } else {
      const remParts = sp.flowers.filter(f => (plan.remaining[f.id] || 0) > 0).map(f => `${f.name} 结余 ${plan.remaining[f.id]} 朵`);
      const hasOpt = plan.zones.some(z => z.recipe.optional);
      bar.className = hasOpt ? 'info-banner warn' : 'info-banner';
      const parts = [];
      if (isExactFlowerPatch) {
        parts.push(`当前按 <strong>${flwDimText} 单片花圃</strong> 铺设（前片优先塞满高判定，余量成末片），共拆为 <strong>${totalPatchCount} 片</strong>独立花圃`);
      } else if (state.flowerLayoutMode === 'patch') {
        parts.push(`当前为 <strong>${flwDimText}</strong> 约束布局（留空维度默认不限），共 ${plan.zones.length} 个纯净花区`);
      } else {
        parts.push(`当前为 <strong>纯自由最大期望</strong> 模式，共 ${plan.zones.length} 个纯净花区`);
      }
      parts.push(remParts.length ? `未用结余：${remParts.join('、')}` : '全部输入花株已 100% 用完');
      if (hasOpt) parts.push('<strong>⚠ 已开启图鉴支线，出花后请撤掉防抢每日 10 蓝上限</strong>');
      bar.innerHTML = `${hasOpt ? '⚠️' : '✅'} ${parts.join(' ｜ ')}`;
    }

    const container = document.getElementById('zones-container');
    if (!plan.zones.length) {
      container.innerHTML = `<div class="empty-box"><h3>🌸 填入花株数量即可自动生成最优排阵</h3><p>支持「纯自由最大期望」与「按单片花圃（如多片 6×3）自动拆片」</p></div>`;
      return;
    }

    container.innerHTML = plan.zones.map((z, idx) => {
      const r = z.recipe;
      const tier = TIER_META[r.outTier];
      const isSelf = z.mode === 'self';
      const zoneRolls = z.patches.reduce((s, p) => s + getPatchDisplayed(sp, z, p).ev.totalRolls, 0);
      const zoneBuried = z.patches.reduce((s, p) => s + getPatchDisplayed(sp, z, p).ev.buried, 0);

      const titleText = isSelf
        ? `${z.nA} 朵${z.flowerA.short}（纯自交）→ 冲「${r.outName}」`
        : `${z.nA} 朵${z.flowerA.short} + ${z.nB} 朵${z.flowerB.short} → 冲「${r.outName}」`;

      // 仅当宽高均指定时提供「手动调拆片数 −/+」控件
      const patchCtrlHtml = isExactFlowerPatch ? `
        <div class="ctrl-row" style="gap:6px">
          <span class="ctrl-label">拆片数：</span>
          <button class="mini-btn" data-patch-cnt-delta="-1" data-rid="${r.id}" ${z.patches.length <= z.minPatches ? 'disabled style="opacity:0.4;cursor:not-allowed"' : ''}>−</button>
          <strong style="font-size:13px">${z.patches.length} 片</strong>
          <button class="mini-btn" data-patch-cnt-delta="1" data-rid="${r.id}" ${z.patches.length >= z.maxValidPatches ? 'disabled style="opacity:0.4;cursor:not-allowed"' : ''}>+</button>
          <span class="panel-note">(最少 ${z.minPatches} 片)</span>
        </div>` : '';

      const patchesHtml = z.patches.map((p, pi) => {
        const { pk, grid, ev, isManual } = getPatchDisplayed(sp, z, p);
        const isEdit = !!state.editModePatches[pk];
        const picked = state.pickedCell[pk] || null;
        const sel = state.selectedCell[pk] || null;
        const checkedSet = state.checkedRows[pk] || new Set();

        let leakPill = '';
        if (z.hasLeakRisk) {
          leakPill = ev.selfLeakRolls === 0
            ? `<span class="meta-pill leak-safe">🛡️ 0 串粉</span>`
            : `<span class="meta-pill leak-warn">⚡ 顺带自交 ${r.selfLeakOut}：${ev.selfLeakRolls} 次</span>`;
        }

        const pTitle = z.patches.length > 1
          ? `第 ${pi + 1} 片${pi === z.patches.length - 1 && p.nA + p.nB < z.patches[0].nA + z.patches[0].nB ? '（余量末片）' : ''}：${isSelf ? `${p.nA} 朵${z.flowerA.short}` : `${p.nA} 朵${z.flowerA.short} + ${p.nB} 朵${z.flowerB.short}`}`
          : `占地 ${ev.H}×${ev.W} ｜ ${isSelf ? `${ev.edges} 条边` : `${z.flowerA.short}${ev.rollsA} + ${z.flowerB.short}${ev.rollsB}`}`;

        const colHeads = `<tr><th></th>${Array.from({ length: ev.W }, (_, c) => `<th class="grid-col-head">${colLabel(c)}</th>`).join('')}</tr>`;
        const bodyRows = grid.map((row, rIdx) => {
          const rowDone = checkedSet.has(rIdx);
          const tds = row.map((cell, cIdx) => {
            const isPicked = isEdit && picked && picked.r === rIdx && picked.c === cIdx;
            const isSel = !isEdit && sel && sel.r === rIdx && sel.c === cIdx;
            const inRange = !isEdit && sel && Math.abs(sel.r - rIdx) <= 1 && Math.abs(sel.c - cIdx) <= 1 && !isSel;
            let isPartner = false;
            if (inRange && sel && grid[sel.r][sel.c] && cell) {
              isPartner = isSelf ? (cell === 'A') : (cell !== grid[sel.r][sel.c]);
            }
            if (!cell) {
              const load = ev.holeLoad[rIdx][cIdx];
              const hot = state.showHoleHeat && load >= 5;
              return `<td><div class="flower-cell empty ${hot ? 'hot-hole' : ''} ${isSel ? 'selected' : ''} ${isPicked ? 'swap-picked' : ''} ${inRange ? 'in-range' : ''}" data-pk="${pk}" data-r="${rIdx}" data-c="${cIdx}">·${state.showHoleHeat && load > 0 ? `<span class="hole-load-tag">${load}花</span>` : ''}</div></td>`;
            }
            const f = cell === 'A' ? z.flowerA : z.flowerB;
            const pal = COLOR_HEX[f.color] || COLOR_HEX.white;
            const rolls = ev.cellRolls[rIdx][cIdx];
            const buried = ev.cellBuried[rIdx][cIdx];
            return `
              <td>
                <div class="flower-cell ${buried ? 'buried' : ''} ${isSel ? 'selected' : ''} ${isPicked ? 'swap-picked' : ''} ${inRange ? (isPartner ? 'in-range-partner' : 'in-range') : ''}"
                     style="background:${pal.cellBg};border-color:${pal.cellBorder}" data-pk="${pk}" data-r="${rIdx}" data-c="${cIdx}">
                  ${flowerSVG(f.color, 28)}
                  <span class="cell-badge ${buried ? 'buried-badge' : ''}" style="background:${pal.badge}">${buried ? '闷' : rolls}</span>
                </div>
              </td>`;
          }).join('');
          return `
            <tr class="${rowDone ? 'grid-row-done' : ''}">
              <th class="grid-row-head" data-row-pk="${pk}" data-r="${rIdx}" title="点击勾选第 ${rIdx + 1} 行">
                <span class="row-check">${rowDone ? '✓' : (rIdx + 1)}</span>
              </th>
              ${tds}
            </tr>`;
        }).join('');

        const insp = buildFlowerInspector(z, grid, ev, sel, isEdit, picked);

        return `
          <div class="patch-subcard">
            <div class="patch-subhead">
              <div class="patch-subtitle">
                <span>${pTitle}</span>
                <span class="meta-pill">占地 ${ev.H}×${ev.W}</span>
                <span class="meta-pill rolls-${r.outTier}">${ev.totalRolls} 次判定</span>
                ${isManual ? '<span class="meta-pill edited">✋ 已手动微调</span>' : ''}
                ${leakPill}
              </div>
              <div class="zone-controls">
                <div class="seg-control">
                  <button class="seg-btn ${!isEdit ? 'active' : ''}" data-pk-inspect="${pk}">🔍 检视</button>
                  <button class="seg-btn ${isEdit ? 'active' : ''}" data-pk-edit="${pk}">✋ 挪花</button>
                </div>
                ${isManual ? `<button class="btn btn-soft-danger btn-xs" data-pk-revert="${pk}">↺ 还原</button>` : ''}
                <button class="btn btn-outline btn-xs" data-pk-rotate="${pk}">↻ 旋转 90°</button>
                <span class="panel-note">已摆 ${checkedSet.size}/${ev.H}行</span>
                ${checkedSet.size > 0 ? `<button class="btn btn-soft-rose btn-xs" data-pk-clear="${pk}">清勾</button>` : ''}
              </div>
            </div>

            <div class="grid-outer-frame">
              <span class="outer-ring-tag">🌱 四周虚线外围请预留 1 格可出芽地面（草地 / 幼苗图标沙土路，新花会直接刷在外围）</span>
              <table class="grid-table">
                <thead>${colHeads}</thead>
                <tbody>${bodyRows}</tbody>
              </table>
            </div>
            <div class="inspector-bar">${insp}</div>
          </div>`;
      }).join('');

      return `
        <article class="zone-card tier-${r.outTier}">
          <div class="zone-header">
            <div class="zone-title-wrap">
              <span class="tier-pill" style="background:${tier.badgeBg};color:${tier.badgeText}">第 ${idx + 1} 优先 · ${tier.label}</span>
              <span class="zone-title">${titleText}</span>
            </div>
            <div class="zone-pills">
              <span class="meta-pill">${z.patches.length} 片</span>
              <span class="meta-pill rolls-${r.outTier}">合计 ${zoneRolls} 次判定</span>
            </div>
          </div>
          <div class="zone-subbar">
            <span>${r.warn ? `⚠️ ${r.warn}` : `💡 ${r.note || '独立纯净花区'}`}${zoneBuried > 0 ? ` ｜ <strong style="color:var(--danger)">⚠ 有 ${zoneBuried} 株闷死</strong>` : ' ｜ ✅ 0 株闷死'}</span>
            ${patchCtrlHtml}
          </div>
          <div class="patches-wrap">${patchesHtml}</div>
        </article>`;
    }).join('');

    // 绑定所有分片与拆片数事件
    container.querySelectorAll('[data-patch-cnt-delta]').forEach(btn => {
      btn.addEventListener('click', () => {
        const rid = btn.dataset.rid;
        const delta = parseInt(btn.dataset.patchCntDelta, 10);
        const z = plan.zones.find(x => x.recipe.id === rid);
        if (!z) return;
        const next = Math.max(z.minPatches, Math.min(z.maxValidPatches, z.patches.length + delta));
        state.customPatchCounts[`${sp.id}:${rid}`] = next;
        clearSpeciesManualGrids(sp.id);
        recomputeFlowers();
      });
    });

    container.querySelectorAll('[data-pk-inspect]').forEach(b => {
      b.addEventListener('click', () => { state.editModePatches[b.dataset.pkInspect] = false; state.pickedCell[b.dataset.pkInspect] = null; renderFlowerSummaryAndZones(sp, plan); });
    });
    container.querySelectorAll('[data-pk-edit]').forEach(b => {
      b.addEventListener('click', () => { state.editModePatches[b.dataset.pkEdit] = true; state.selectedCell[b.dataset.pkEdit] = null; state.pickedCell[b.dataset.pkEdit] = null; renderFlowerSummaryAndZones(sp, plan); });
    });
    container.querySelectorAll('[data-pk-revert]').forEach(b => {
      b.addEventListener('click', () => { delete state.manualGrids[b.dataset.pkRevert]; state.pickedCell[b.dataset.pkRevert] = null; renderFlowerSummaryAndZones(sp, plan); showToast('↺ 已还原为最优阵型'); });
    });
    container.querySelectorAll('[data-pk-rotate]').forEach(b => {
      b.addEventListener('click', () => {
        const pk = b.dataset.pkRotate;
        if (state.manualGrids[pk]) state.manualGrids[pk] = rotateGrid90(state.manualGrids[pk]);
        else state.patchRotations[pk] = !state.patchRotations[pk];
        state.checkedRows[pk] = new Set();
        state.selectedCell[pk] = null;
        state.pickedCell[pk] = null;
        renderFlowerSummaryAndZones(sp, plan);
      });
    });
    container.querySelectorAll('[data-pk-clear]').forEach(b => {
      b.addEventListener('click', () => { state.checkedRows[b.dataset.pkClear] = new Set(); renderFlowerSummaryAndZones(sp, plan); });
    });
    container.querySelectorAll('[data-row-pk]').forEach(th => {
      th.addEventListener('click', () => {
        const pk = th.dataset.rowPk;
        const rIdx = parseInt(th.dataset.r, 10);
        if (!state.checkedRows[pk]) state.checkedRows[pk] = new Set();
        if (state.checkedRows[pk].has(rIdx)) state.checkedRows[pk].delete(rIdx);
        else state.checkedRows[pk].add(rIdx);
        renderFlowerSummaryAndZones(sp, plan);
      });
    });
    container.querySelectorAll('.flower-cell').forEach(el => {
      el.addEventListener('click', () => {
        const pk = el.dataset.pk;
        const rIdx = parseInt(el.dataset.r, 10);
        const cIdx = parseInt(el.dataset.c, 10);
        if (state.editModePatches[pk]) {
          const prev = state.pickedCell[pk];
          if (!prev) { state.pickedCell[pk] = { r: rIdx, c: cIdx }; renderFlowerSummaryAndZones(sp, plan); return; }
          if (prev.r === rIdx && prev.c === cIdx) { state.pickedCell[pk] = null; renderFlowerSummaryAndZones(sp, plan); return; }
          const parts = pk.split(':');
          const z = plan.zones.find(x => x.recipe.id === parts[1]);
          const p = z && z.patches[parseInt(parts[2], 10)];
          if (!p) return;
          const g = getPatchDisplayed(sp, z, p).grid.map(row => row.slice());
          const tmp = g[prev.r][prev.c]; g[prev.r][prev.c] = g[rIdx][cIdx]; g[rIdx][cIdx] = tmp;
          state.manualGrids[pk] = g;
          state.pickedCell[pk] = null;
          renderFlowerSummaryAndZones(sp, plan);
        } else {
          const prev = state.selectedCell[pk];
          if (prev && prev.r === rIdx && prev.c === cIdx) state.selectedCell[pk] = null;
          else state.selectedCell[pk] = { r: rIdx, c: cIdx };
          renderFlowerSummaryAndZones(sp, plan);
        }
      });
    });
  }

  function buildFlowerInspector(z, grid, ev, sel, isEdit, picked) {
    if (isEdit) {
      if (!picked) return '✋ <strong>手动挪花模式</strong>：点任意一格抓起，再点目标格立即互换/挪动，实时重算每格判定数';
      const coord = `${colLabel(picked.c)}${picked.r + 1}`;
      const pv = grid[picked.r][picked.c];
      return `✋ 已抓起 <strong>${coord}（${pv ? (pv === 'A' ? z.flowerA.name : z.flowerB.name) : '空位'}）</strong> → 点目标格互换（再点自身取消）`;
    }
    if (!sel) return '👆 点任意花朵看<strong>九宫格判定范围</strong>；点空位看<strong>抢洞热力</strong>；点左侧行号<strong>逐行打勾</strong>';
    const { r, c } = sel;
    const coord = `${colLabel(c)}${r + 1}`;
    const v = grid[r][c];
    if (!v) {
      const load = ev.holeLoad[r][c];
      return `📍 空位 <strong>${coord}</strong>：周围 <strong>${load} 株</strong>花可能向此出芽${load >= 5 ? '（🔥 较热门空位，次日及时铲新芽！）' : '（空位宽裕）'}`;
    }
    const f = v === 'A' ? z.flowerA : z.flowerB;
    if (ev.cellBuried[r][c]) return `⚠️ <strong>${coord} · ${f.name}</strong>：周围 8 格全满（<strong>0 空地闷死</strong>），判定 <strong>0 次</strong>！请用「✋ 挪花」腾出空位。`;
    return `🌸 <strong>${coord} · ${f.name}</strong>：向外判定 <strong>${ev.cellRolls[r][c]} 次</strong>（橙框为合法邻花）｜ 周围可用空地 <strong>${ev.cellEmpties[r][c]} 格</strong>`;
  }

  // ==================== TAB 2：全岛花圃总控台（全 13 花种直接填数 + 双向同步） ====================

  function computeSpeciesSummaryForIsland(sp) {
    const cnt = getSpeciesCounts(sp);
    const totalFlowers = Object.values(cnt).reduce((a, b) => a + (b || 0), 0);
    if (totalFlowers === 0) {
      return { totalFlowers: 0, totalRolls: 0, rollsByTier: { B: 0, A: 0, S: 0 }, flowersByTier: { B: 0, A: 0, S: 0 }, zoneCount: 0 };
    }
    const plan = planSpecies(sp, cnt, {
      layoutMode: state.flowerLayoutMode,
      patchR: state.flowerPatchR,
      patchC: state.flowerPatchC,
      optStyle: state.optStyle,
      includeOptional: sp.flowers.some(f => f.role === 'optional' && (cnt[f.id] || 0) > 0),
      strictAntiLeak: state.strictAntiLeak,
    });
    const rollsByTier = { B: 0, A: 0, S: 0 };
    let totalRolls = 0;
    for (const z of plan.zones) {
      for (const p of z.patches) {
        const r = getPatchDisplayed(sp, z, p).ev.totalRolls;
        totalRolls += r;
        rollsByTier[z.recipe.outTier] += r;
      }
    }
    return {
      totalFlowers,
      totalRolls,
      rollsByTier,
      flowersByTier: plan.flowersByTier,
      zoneCount: plan.zones.length,
    };
  }

  function renderIslandCapsOnly() {
    const allReal = FLOWER_SPECIES.filter(s => s.id !== 'custom');
    const sumRolls = { B: 0, A: 0, S: 0 };
    const sumFlowers = { B: 0, A: 0, S: 0 };
    let hasPlanetBlue = false, hasGoldBlue = false;

    for (const sp of allReal) {
      const info = computeSpeciesSummaryForIsland(sp);
      // 同步刷新卡片底部实时判定数
      const footStat = document.querySelector(`[data-island-stat="${sp.id}"]`);
      if (footStat) {
        footStat.innerHTML = info.totalRolls > 0
          ? `<strong>${info.totalRolls} 次判定</strong>（蓝${info.rollsByTier.B} / 紫${info.rollsByTier.A} / 金${info.rollsByTier.S}）`
          : `暂无有效配对（已填 ${info.totalFlowers} 株）`;
      }
      if (!isSpeciesActiveOnIsland(sp) || info.totalFlowers === 0) continue;
      sumRolls.B += info.rollsByTier.B;
      sumRolls.A += info.rollsByTier.A;
      sumRolls.S += info.rollsByTier.S;
      sumFlowers.B += info.flowersByTier.B || 0;
      sumFlowers.A += info.flowersByTier.A || 0;
      sumFlowers.S += info.flowersByTier.S || 0;
      if (sp.category === 'planet' && info.rollsByTier.B > 0) hasPlanetBlue = true;
      if (sp.category === 'gold' && info.rollsByTier.B > 0) hasGoldBlue = true;
    }

    const bluePct = Math.min(100, Math.round((sumFlowers.B / 220) * 100));
    const purplePct = Math.min(100, Math.round((sumRolls.A / 480) * 100));
    const goldPct = Math.min(100, Math.round((sumRolls.S / 220) * 100));

    document.getElementById('island-cap-cards').innerHTML = `
      <div class="cap-card cap-B">
        <div class="cap-card-top"><span style="color:var(--sky)">🔵 蓝品上限 10/日</span><span>${sumRolls.B} 次 · ${sumFlowers.B} 株</span></div>
        <div class="cap-track"><div class="cap-fill" style="width:${bluePct}%;background:var(--sky)"></div></div>
        <div class="cap-sub">满 4 好友参考 ~220 株吃满（当前约 ${bluePct}%）</div>
      </div>
      <div class="cap-card cap-A">
        <div class="cap-card-top"><span style="color:var(--violet)">🟣 紫品上限 8/日</span><span>${sumRolls.A} 次 · ${sumFlowers.A} 株</span></div>
        <div class="cap-track"><div class="cap-fill" style="width:${purplePct}%;background:var(--violet)"></div></div>
        <div class="cap-sub">与蓝品上限完全独立，星球紫花可放心全开！</div>
      </div>
      <div class="cap-card cap-S">
        <div class="cap-card-top"><span style="color:var(--amber)">🟡 金品上限 6/日</span><span>${sumRolls.S} 次 · ${sumFlowers.S} 株</span></div>
        <div class="cap-track"><div class="cap-fill" style="width:${goldPct}%;background:var(--amber)"></div></div>
        <div class="cap-sub">最高优先！全岛白花与浇水优先倾斜此处</div>
      </div>`;

    const conflictEl = document.getElementById('island-conflict-banner');
    if (hasPlanetBlue && hasGoldBlue) {
      conflictEl.className = 'info-banner warn';
      conflictEl.style.marginBottom = '0';
      conflictEl.innerHTML = '⚠️ <strong>抢蓝上限警报</strong>：同时开启了<strong>星球花（产蓝）</strong>与<strong>冲金星海花（产蓝）</strong>！建议把星球花蓝区铺死砖封地并在下方关闭开关，避免抢占每日 10 蓝上限。';
    } else {
      conflictEl.className = 'hidden';
    }
    updateIslandBadge();
  }

  function renderIslandCardHTML(sp) {
    const cnt = getSpeciesCounts(sp);
    const active = isSpeciesActiveOnIsland(sp);
    const info = computeSpeciesSummaryForIsland(sp);

    return `
      <div class="island-sp-card ${active ? '' : 'sealed'}" data-island-card="${sp.id}">
        <div class="island-sp-head">
          <div class="island-sp-title">
            <span>${sp.icon} ${sp.name}</span>
            <span class="meta-pill" style="font-size:11px">${sp.goldSummary}</span>
          </div>
          <label class="island-inline-toggle">
            <input type="checkbox" data-isl-toggle="${sp.id}" ${active ? 'checked' : ''} />
            <span class="switch-slider"></span>
            <span>${active ? '正在种' : '已封地'}</span>
          </label>
        </div>

        <div class="island-mini-inputs">
          ${sp.flowers.map(f => {
            const v = cnt[f.id] || 0;
            const col = COLOR_HEX[f.color] || COLOR_HEX.white;
            return `
              <div class="mini-flower-box ${v > 0 ? 'has-val' : ''}" data-mfb="${sp.id}:${f.id}">
                <div class="mini-flower-top">
                  <span style="display:inline-flex;align-items:center;gap:4px">
                    <span class="crop-dot" style="background:${col.petal};border:1px solid ${col.stroke}"></span>
                    ${f.short}
                  </span>
                  <span style="font-size:10px;color:${TIER_META[f.tier].color}">${TIER_META[f.tier].short}</span>
                </div>
                <div class="mini-stepper">
                  <button type="button" class="mini-btn" data-isl-step="-1" data-sp="${sp.id}" data-fid="${f.id}">−</button>
                  <input type="text" inputmode="numeric" class="clean-num-input" value="${v}" data-isl-inp="${sp.id}:${f.id}" />
                  <button type="button" class="mini-btn" data-isl-step="1" data-sp="${sp.id}" data-fid="${f.id}">+</button>
                </div>
              </div>`;
          }).join('')}
        </div>

        <div class="island-sp-foot">
          <span data-island-stat="${sp.id}">${info.totalRolls > 0 ? `<strong>${info.totalRolls} 次判定</strong>（蓝${info.rollsByTier.B} / 紫${info.rollsByTier.A} / 金${info.rollsByTier.S}）` : `暂无有效配对（已填 ${info.totalFlowers} 株）`}</span>
          <button class="btn btn-soft-violet btn-xs" data-isl-jump="${sp.id}">查看排阵详情 →</button>
        </div>
      </div>`;
  }

  function renderIslandDashboard() {
    document.querySelectorAll('#seg-island-view .seg-btn').forEach(b => b.classList.toggle('active', b.dataset.val === state.islandView));
    const allReal = FLOWER_SPECIES.filter(s => s.id !== 'custom');
    const slot = document.getElementById('island-editor-sections');

    if (state.islandView === 'active_only') {
      const actives = allReal.filter(sp => isSpeciesActiveOnIsland(sp) && speciesTotalFlowers(sp) > 0);
      slot.innerHTML = actives.length
        ? `<div class="island-section-title"><span>🌱 当前正在种的花种（${actives.length} 种）</span></div><div class="island-grid">${actives.map(renderIslandCardHTML).join('')}</div>`
        : `<div class="empty-box"><h3>当前没有正在种的花种</h3><p>切换到「🌱 在种置顶 + 全展开」即可直接给 13 种花填入数量并开启</p></div>`;
    } else if (state.islandView === 'grouped') {
      const groups = [
        { id: 'gold', label: '✨ 五大冲金星海花', items: allReal.filter(s => s.category === 'gold') },
        { id: 'starsea_purple', label: '🌌 其余星海紫花（2 种）', items: allReal.filter(s => s.category === 'starsea_purple') },
        { id: 'planet', label: '🏡 六大星球常驻花（6 种）', items: allReal.filter(s => s.category === 'planet') },
      ];
      slot.innerHTML = groups.map(g => {
        const collapsed = !!state.collapsedGroups[g.id];
        return `
          <div class="section-card accent-violet" style="padding:14px 18px">
            <div class="island-section-title" style="margin:0 0 ${collapsed ? '0' : '12px'}">
              <span>${g.label}</span>
              <button class="btn btn-outline btn-xs" data-toggle-grp="${g.id}">${collapsed ? '展开 ▾' : '收起 ▴'}</button>
            </div>
            ${collapsed ? '' : `<div class="island-grid">${g.items.map(renderIslandCardHTML).join('')}</div>`}
          </div>`;
      }).join('');
    } else {
      // 默认：🌱 在种置顶 + 全展开（融合 1+2+3！）
      const actives = allReal.filter(sp => isSpeciesActiveOnIsland(sp) && speciesTotalFlowers(sp) > 0);
      const restGold = allReal.filter(sp => sp.category === 'gold' && !actives.includes(sp));
      const restOther = allReal.filter(sp => sp.category !== 'gold' && !actives.includes(sp));

      let html = '';
      if (actives.length) {
        html += `<div class="island-section-title"><span>🌱 当前全岛在种区（置顶 · ${actives.length} 种）</span><span class="panel-note">修改任意颜色数量即实时同步上限与排阵页</span></div>`;
        html += `<div class="island-grid">${actives.map(renderIslandCardHTML).join('')}</div>`;
      }
      if (restGold.length) {
        html += `<div class="island-section-title"><span>✨ 其他冲金星海花（直接填数即自动启用）</span></div>`;
        html += `<div class="island-grid">${restGold.map(renderIslandCardHTML).join('')}</div>`;
      }
      if (restOther.length) {
        html += `<div class="island-section-title"><span>🌌 星海紫花 &amp; 🏡 星球常驻花（全展开直接填数）</span></div>`;
        html += `<div class="island-grid">${restOther.map(renderIslandCardHTML).join('')}</div>`;
      }
      slot.innerHTML = html;
    }

    renderIslandCapsOnly();

    // 绑定总控台事件（与 Tab 1 100% 双向联动！）
    slot.querySelectorAll('[data-toggle-grp]').forEach(b => {
      b.addEventListener('click', () => {
        const gid = b.dataset.toggleGrp;
        state.collapsedGroups[gid] = !state.collapsedGroups[gid];
        renderIslandDashboard();
      });
    });

    slot.querySelectorAll('[data-isl-toggle]').forEach(chk => {
      chk.addEventListener('change', () => {
        state.activeSpeciesMap[chk.dataset.islToggle] = chk.checked;
        saveLocal();
        renderIslandDashboard();
      });
    });

    slot.querySelectorAll('[data-isl-jump]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.speciesId = btn.dataset.islJump;
        switchTab('flowers');
      });
    });

    function onIslandCountChange(spId, fid, nextVal) {
      const sp = getSpecies(spId);
      const cnt = getSpeciesCounts(sp);
      const prevTot = speciesTotalFlowers(sp);
      cnt[fid] = nextVal;
      clearSpeciesManualGrids(spId);
      // 若此前全为 0 且现在填了 >0 且用户未显式封地，自动设为正在种并同步刷新该卡片开关视觉
      if (prevTot === 0 && nextVal > 0 && state.activeSpeciesMap[spId] === undefined) {
        state.activeSpeciesMap[spId] = true;
        const cardEl = slot.querySelector(`[data-island-card="${spId}"]`);
        const chkEl = slot.querySelector(`[data-isl-toggle="${spId}"]`);
        if (cardEl) cardEl.classList.remove('sealed');
        if (chkEl) {
          chkEl.checked = true;
          const lbl = chkEl.parentElement && chkEl.parentElement.querySelector('span:last-child');
          if (lbl) lbl.textContent = '正在种';
        }
      }
      saveLocal();
      const box = slot.querySelector(`[data-mfb="${spId}:${fid}"]`);
      if (box) box.classList.toggle('has-val', nextVal > 0);
      renderIslandCapsOnly();
    }

    slot.querySelectorAll('[data-isl-step]').forEach(btn => {
      btn.addEventListener('click', () => {
        const spId = btn.dataset.sp, fid = btn.dataset.fid;
        const cnt = getSpeciesCounts(getSpecies(spId));
        const next = Math.max(0, Math.min(200, (cnt[fid] || 0) + parseInt(btn.dataset.islStep, 10)));
        const inp = slot.querySelector(`input[data-isl-inp="${spId}:${fid}"]`);
        if (inp) inp.value = String(next);
        onIslandCountChange(spId, fid, next);
      });
    });

    slot.querySelectorAll('input[data-isl-inp]').forEach(inp => {
      inp.addEventListener('focus', () => inp.select());
      inp.addEventListener('input', () => {
        const [spId, fid] = inp.dataset.islInp.split(':');
        const clean = inp.value.replace(/[^\d]/g, '');
        if (inp.value !== clean) inp.value = clean;
        const v = clean === '' ? 0 : Math.min(200, parseInt(clean, 10));
        onIslandCountChange(spId, fid, v);
      });
      inp.addEventListener('blur', () => {
        const [spId, fid] = inp.dataset.islInp.split(':');
        inp.value = String(getSpeciesCounts(getSpecies(spId))[fid] || 0);
      });
    });
  }

  // ==================== TAB 3：农田排阵（默认 90 格 3 片 + 醒目图标选种 + 多作物果王 + 留空不限） ====================

  function renderCropPickerGrid(panelCls, titleHtml, hintText, isSingle, selectedIds, dataAttr) {
    return `
      <div class="crop-picker-panel ${panelCls}">
        <div class="crop-picker-head">
          <div class="crop-picker-title">${titleHtml}</div>
          <span class="crop-picker-hint">${hintText}</span>
        </div>
        <div class="crop-picker-grid">
          ${CROP_LIST.map(c => {
            const on = selectedIds.includes(c.id);
            return `
              <button type="button" class="crop-pick-card ${isSingle ? 'single-mode' : ''} ${on ? 'selected' : ''}"
                      ${dataAttr}="${c.id}"
                      style="${on ? `background:${c.bg};border-color:${c.color}` : ''}">
                <img class="crop-icon-md" src="${c.icon}" alt="${c.name}" />
                <div class="crop-pick-info">
                  <span class="crop-pick-name">${c.name}</span>
                  <span class="crop-pick-days">${c.days}天 · ${c.type}</span>
                </div>
                <span class="crop-pick-check">${on ? '✓' : ''}</span>
              </button>`;
          }).join('')}
        </div>
      </div>`;
  }

  function renderCropPlanner() {
    // 1. 同步 4 大种植期望卡片
    document.querySelectorAll('#crop-goal-cards .goal-card').forEach(b => b.classList.toggle('active', b.dataset.goal === state.cropGoal));

    // 2. 同步总上限 & 布局方式（含梦幻果王全部支持布局定制！留空=不限）
    const inpMax = document.getElementById('inp-crop-maxplots');
    if (document.activeElement !== inpMax) inpMax.value = String(state.cropMaxPlots);
    const segLayout = document.getElementById('seg-crop-layout');
    segLayout.classList.remove('hidden');
    segLayout.querySelectorAll('.seg-btn').forEach(b => b.classList.toggle('active', b.dataset.val === state.cropLayoutMode));

    const patchOpts = document.getElementById('crop-patch-options');
    patchOpts.classList.toggle('hidden', state.cropLayoutMode !== 'patch');
    const inpPR = document.getElementById('inp-crop-pr');
    const inpPC = document.getElementById('inp-crop-pc');
    if (document.activeElement !== inpPR) inpPR.value = state.cropPatchR ? String(state.cropPatchR) : '';
    if (document.activeElement !== inpPC) inpPC.value = state.cropPatchC ? String(state.cropPatchC) : '';
    const curPreset = (state.cropPatchR && state.cropPatchC) ? `${state.cropPatchR}x${state.cropPatchC}` : '';
    document.querySelectorAll('[data-crop-preset]').forEach(b => b.classList.toggle('active-preset', curPreset !== '' && b.dataset.cropPreset === curPreset));

    const isExactCropPatch = state.cropLayoutMode === 'patch' && state.cropPatchR && state.cropPatchC;

    // 3. 渲染次级参数槽（奇异色数 / 双目标配比）
    const subSlot = document.getElementById('crop-subparams-slot');
    let subHtml = '';

    if (state.cropGoal === 'exotic' || state.cropGoal === 'both') {
      subHtml += `
        <div class="ctrl-row" style="margin-top:2px">
          <span class="ctrl-label">🌈 奇异混种色数：</span>
          <div class="seg-control" id="seg-exotic-k">
            <button class="seg-btn ${state.exoticK === '4' ? 'active' : ''}" data-ek="4">4 色错位</button>
            <button class="seg-btn ${state.exoticK === '5' ? 'active' : ''}" data-ek="5">5 色骑士步(1天熟)</button>
            <button class="seg-btn ${state.exoticK === '9' ? 'active' : ''}" data-ek="9">9 色周期(2天熟天花板)</button>
          </div>
        </div>`;
    }

    if (state.cropGoal === 'both') {
      if (!isExactCropPatch) {
        const bPlots = Math.max(4, Math.min(state.cropMaxPlots - 4, state.bothBountifulPlots));
        state.bothBountifulPlots = bPlots;
        const ePlots = state.cropMaxPlots - bPlots;
        const bDesc = state.cropLayoutMode === 'patch' ? ` · ${formatDimPair(state.cropPatchC, state.cropPatchR)}` : '';
        subHtml += `
          <div class="both-split-bar">
            <span class="ctrl-label" style="color:var(--coral)">⚖️ 双区耕地分配（总上限 ${state.cropMaxPlots} 格${bDesc}）：</span>
            <span style="font-size:13px;font-weight:800;color:var(--emerald)">🌈 奇异 ${ePlots} 格</span>
            <input type="range" id="rng-both-bountiful" min="4" max="${Math.max(4, state.cropMaxPlots - 4)}" value="${bPlots}" />
            <span style="font-size:13px;font-weight:800;color:var(--violet)">🏆 丰硕</span>
            <label class="compact-input-wrap">
              <input id="inp-both-bplots" type="text" inputmode="numeric" class="clean-num-input" value="${bPlots}" />
              <span>格</span>
            </label>
          </div>`;
      } else {
        const area = state.cropPatchR * state.cropPatchC;
        const fullCnt = Math.floor(state.cropMaxPlots / area);
        const rem = state.cropMaxPlots % area;
        const bCnt = Math.max(0, Math.min(fullCnt, state.bothBountifulPatches));
        state.bothBountifulPatches = bCnt;
        const eCnt = fullCnt - bCnt;
        subHtml += `
          <div class="both-split-bar">
            <span class="ctrl-label" style="color:var(--coral)">⚖️ 单片分配（共 ${fullCnt} 片 ${state.cropPatchC}×${state.cropPatchR}${rem > 0 ? ` + 零头 ${rem} 格` : ''}）：</span>
            <span style="font-size:13px;font-weight:800;color:var(--emerald)">🌈 奇异 ${eCnt} 片</span>
            <span style="font-size:13px;font-weight:800;color:var(--violet)">🏆 丰硕</span>
            <button type="button" class="mini-btn" id="btn-bp-minus">−</button>
            <strong style="font-size:14px">${bCnt} 片</strong>
            <button type="button" class="mini-btn" id="btn-bp-plus">+</button>
            ${rem > 0 ? `
              <span class="ctrl-label" style="margin-left:8px">剩余 ${rem} 格零头给：</span>
              <div class="seg-control" id="seg-rem-target">
                <button class="seg-btn ${state.remainderTarget === 'bountiful' ? 'active' : ''}" data-rt="bountiful">🏆 丰硕</button>
                <button class="seg-btn ${state.remainderTarget === 'exotic' ? 'active' : ''}" data-rt="exotic">🌈 奇异</button>
              </div>` : ''}
          </div>`;
      }
    }
    subSlot.innerHTML = subHtml;

    // 绑定次级参数事件
    subSlot.querySelectorAll('[data-ek]').forEach(b => {
      b.addEventListener('click', () => { state.exoticK = b.dataset.ek; state.cropCheckedRows = {}; renderCropPlanner(); });
    });
    const rngBoth = document.getElementById('rng-both-bountiful');
    const inpBoth = document.getElementById('inp-both-bplots');
    if (rngBoth) {
      rngBoth.addEventListener('input', () => {
        state.bothBountifulPlots = parseInt(rngBoth.value, 10);
        renderCropPlanner();
      });
    }
    if (inpBoth) {
      inpBoth.addEventListener('focus', () => inpBoth.select());
      inpBoth.addEventListener('input', () => {
        const clean = inpBoth.value.replace(/[^\d]/g, '');
        if (inpBoth.value !== clean) inpBoth.value = clean;
        if (clean) {
          state.bothBountifulPlots = Math.max(4, Math.min(state.cropMaxPlots - 4, parseInt(clean, 10)));
          if (rngBoth) rngBoth.value = String(state.bothBountifulPlots);
          recomputeCropGridsOnly();
        }
      });
    }
    const bpM = document.getElementById('btn-bp-minus');
    const bpP = document.getElementById('btn-bp-plus');
    if (bpM) bpM.addEventListener('click', () => { state.bothBountifulPatches = Math.max(0, state.bothBountifulPatches - 1); renderCropPlanner(); });
    if (bpP) bpP.addEventListener('click', () => {
      const fullCnt = Math.floor(state.cropMaxPlots / (state.cropPatchR * state.cropPatchC));
      state.bothBountifulPatches = Math.min(fullCnt, state.bothBountifulPatches + 1);
      renderCropPlanner();
    });
    subSlot.querySelectorAll('[data-rt]').forEach(b => {
      b.addEventListener('click', () => { state.remainderTarget = b.dataset.rt; renderCropPlanner(); });
    });

    // 4. 渲染醒目可点选作物选择区（全真实裁剪图标 + 清晰勾选框）
    const pickSlot = document.getElementById('crop-pickers-slot');
    let pickHtml = '';

    if (state.cropGoal === 'bountiful' || state.cropGoal === 'both') {
      const curCrop = getCrop(state.cropSingleId);
      pickHtml += renderCropPickerGrid(
        'picker-bountiful',
        `🏆 选择丰硕区纯种作物（当前：<strong>${curCrop.name}</strong>）`,
        '👆 点击下方卡片单选切换',
        true,
        [state.cropSingleId],
        'data-pick-single'
      );
    }

    if (state.cropGoal === 'exotic' || state.cropGoal === 'both') {
      const k = parseInt(state.exoticK, 10);
      const sel = state.cropExoticSelected[state.exoticK];
      pickHtml += renderCropPickerGrid(
        'picker-exotic',
        `🌈 选择奇异区 ${k} 种混种作物（已选 <strong>${sel.length}/${k}</strong> 种）`,
        '👆 点击卡片多选 / 取消勾选',
        false,
        sel,
        'data-pick-exotic'
      );
    }

    if (state.cropGoal === 'fruitking') {
      if (!state.fkSelectedIds || state.fkSelectedIds.length === 0) state.fkSelectedIds = ['wheat'];
      pickHtml += renderCropPickerGrid(
        'picker-fruitking',
        `👑 选择梦幻果王作物（支持多选，已选 <strong>${state.fkSelectedIds.length}</strong> 种）`,
        '👆 点击卡片多选，下方逐个填母株数',
        false,
        state.fkSelectedIds,
        'data-pick-fk'
      );

      // 每种所选果王作物的独立丰硕/奇异母株数录入卡
      pickHtml += `
        <div class="fk-mothers-panel">
          <div class="crop-picker-head" style="margin-bottom:0">
            <div class="crop-picker-title">👑 已选果王作物的母株数量设置（分别填入各作物的成熟丰硕 &amp; 成熟奇异母株）</div>
            <span class="panel-note">每种至少各填 1 株即可生成满框 2×2 阵</span>
          </div>
          <div class="fk-mothers-grid">
            ${state.fkSelectedIds.map(cid => {
              const c = getCrop(cid);
              const cnt = getFkCounts(cid);
              return `
                <div class="fk-mother-card">
                  <div class="fk-mother-head">
                    <span class="fk-mother-crop">
                      <img class="crop-icon-md" src="${c.icon}" alt="${c.name}" />
                      <span>${c.name}</span>
                      <span class="${c.days === 1 ? 'badge-d1' : 'badge-d2'}">${c.days}天</span>
                    </span>
                    ${state.fkSelectedIds.length > 1 ? `<button type="button" class="fk-mother-remove" data-fk-remove="${cid}" title="移除该作物">✕</button>` : ''}
                  </div>
                  <div class="fk-mother-inputs">
                    <div class="fk-mini-field field-b">
                      <span class="fk-mini-label">🟣 丰硕母株</span>
                      <div class="mini-stepper">
                        <button type="button" class="mini-btn" data-fk-step="${cid}:b:-1">−</button>
                        <input type="text" inputmode="numeric" class="clean-num-input" value="${cnt.b}" data-fk-inp="${cid}:b" />
                        <button type="button" class="mini-btn" data-fk-step="${cid}:b:1">+</button>
                      </div>
                    </div>
                    <div class="fk-mini-field field-e">
                      <span class="fk-mini-label">✨ 奇异母株</span>
                      <div class="mini-stepper">
                        <button type="button" class="mini-btn" data-fk-step="${cid}:e:-1">−</button>
                        <input type="text" inputmode="numeric" class="clean-num-input" value="${cnt.e}" data-fk-inp="${cid}:e" />
                        <button type="button" class="mini-btn" data-fk-step="${cid}:e:1">+</button>
                      </div>
                    </div>
                  </div>
                </div>`;
            }).join('')}
          </div>
        </div>`;
    }

    pickSlot.innerHTML = pickHtml;

    pickSlot.querySelectorAll('[data-pick-single]').forEach(b => {
      b.addEventListener('click', () => { state.cropSingleId = b.dataset.pickSingle; renderCropPlanner(); });
    });
    pickSlot.querySelectorAll('[data-pick-exotic]').forEach(b => {
      b.addEventListener('click', () => {
        const cid = b.dataset.pickExotic;
        const k = parseInt(state.exoticK, 10);
        const arr = state.cropExoticSelected[state.exoticK];
        const idx = arr.indexOf(cid);
        if (idx >= 0) { if (arr.length <= 2) return showToast('至少保留 2 种作物'); arr.splice(idx, 1); }
        else { if (arr.length >= k) arr.shift(); arr.push(cid); }
        renderCropPlanner();
      });
    });
    pickSlot.querySelectorAll('[data-pick-fk]').forEach(b => {
      b.addEventListener('click', () => {
        const cid = b.dataset.pickFk;
        const idx = state.fkSelectedIds.indexOf(cid);
        if (idx >= 0) {
          if (state.fkSelectedIds.length <= 1) return showToast('至少保留 1 种果王作物');
          state.fkSelectedIds.splice(idx, 1);
        } else {
          state.fkSelectedIds.push(cid);
          getFkCounts(cid);
        }
        state.cropCheckedRows = {};
        renderCropPlanner();
      });
    });
    pickSlot.querySelectorAll('[data-fk-remove]').forEach(b => {
      b.addEventListener('click', () => {
        const cid = b.dataset.fkRemove;
        if (state.fkSelectedIds.length <= 1) return;
        state.fkSelectedIds = state.fkSelectedIds.filter(x => x !== cid);
        state.cropCheckedRows = {};
        renderCropPlanner();
      });
    });
    pickSlot.querySelectorAll('[data-fk-step]').forEach(b => {
      b.addEventListener('click', () => {
        const [cid, which, d] = b.dataset.fkStep.split(':');
        const cnt = getFkCounts(cid);
        cnt[which] = Math.max(0, Math.min(40, (cnt[which] || 0) + parseInt(d, 10)));
        const inp = pickSlot.querySelector(`input[data-fk-inp="${cid}:${which}"]`);
        if (inp) inp.value = String(cnt[which]);
        recomputeCropGridsOnly();
      });
    });
    pickSlot.querySelectorAll('input[data-fk-inp]').forEach(inp => {
      inp.addEventListener('focus', () => inp.select());
      inp.addEventListener('input', () => {
        const [cid, which] = inp.dataset.fkInp.split(':');
        const clean = inp.value.replace(/[^\d]/g, '');
        if (inp.value !== clean) inp.value = clean;
        const cnt = getFkCounts(cid);
        cnt[which] = clean === '' ? 0 : Math.min(40, parseInt(clean, 10));
        recomputeCropGridsOnly();
      });
      inp.addEventListener('blur', () => {
        const [cid, which] = inp.dataset.fkInp.split(':');
        inp.value = String(getFkCounts(cid)[which] || 0);
      });
    });

    recomputeCropGridsOnly();
  }

  function recomputeCropGridsOnly() {
    const fkItems = (state.fkSelectedIds || ['wheat']).map(cid => {
      const c = getCrop(cid);
      const cnt = getFkCounts(cid);
      return { cropId: cid, cropName: c.name, nBountiful: cnt.b, nExotic: cnt.e };
    });

    const plan = planCrops({
      maxPlots: state.cropMaxPlots,
      goal: state.cropGoal,
      layoutMode: state.cropLayoutMode,
      patchR: state.cropPatchR,
      patchC: state.cropPatchC,
      bountifulCropId: state.cropSingleId,
      exoticK: state.exoticK,
      exoticSelectedIds: state.cropExoticSelected[state.exoticK],
      bothBountifulPlots: state.bothBountifulPlots,
      bothBountifulPatches: state.bothBountifulPatches,
      remainderTarget: state.remainderTarget,
      fkItems,
    });
    state.currentCropPlan = plan;
    saveLocal();

    const s = plan.summary;
    const totalBoxes = s.totalFkBoxes || 0;
    const dimNote = state.cropLayoutMode === 'patch' ? formatDimPair(state.cropPatchC, state.cropPatchR) : '纯自由不限';
    const plotsSub = plan.overCap
      ? `<span style="color:var(--danger);font-weight:800">⚠️ 超上限 ${s.totalPlots - plan.maxPlots} 格</span>`
      : `共 ${plan.patches.length} 片（${dimNote}${plan.unusedPlots > 0 ? ` · 余 ${plan.unusedPlots} 格` : ''}）`;

    document.getElementById('crop-kpi-row').innerHTML = `
      <div class="kpi-card ${plan.overCap ? 'c-rose' : 'c-emerald'}">
        <div class="kpi-val ${plan.overCap ? 'rose' : 'emerald'}">${s.totalPlots} / ${plan.maxPlots} 格</div>
        <div class="kpi-label">${plotsSub}</div>
      </div>
      <div class="kpi-card c-amber">
        <div class="kpi-val amber">${plan.goal === 'fruitking' ? `${totalBoxes} 个框` : `${s.totalFull8} 格`}</div>
        <div class="kpi-label">${plan.goal === 'fruitking' ? `${fkItems.length} 种作物合计合法 2×2 梦幻果王框` : `满 8/8 核心格（另含 7/8 核心 ${s.totalNear7} 格）`}</div>
      </div>
      <div class="kpi-card c-violet">
        <div class="kpi-val violet">${s.totalPremium} 袋</div>
        <div class="kpi-label">${plan.goal === 'fruitking' ? '普通幼苗全撒「精品提质肥」' : '全场建议「精品提质肥」（内圈核心）'}</div>
      </div>
      <div class="kpi-card c-sky">
        <div class="kpi-val sky">${s.totalBountifulFert} 袋</div>
        <div class="kpi-label">${plan.goal === 'fruitking' ? '成熟母株无需再施肥' : '全场建议「硕果累累肥」（外圈增产）'}</div>
      </div>`;

    const container = document.getElementById('crop-patches-container');
    container.innerHTML = plan.patches.map((p, pi) => {
      const ev = p.eval;
      const checked = state.cropCheckedRows[pi] || new Set();
      const sel = state.cropSelectedCell[pi] || null;
      const cardCls = p.isRemainder ? 'crop-remainder' : `crop-${p.mode}`;

      if (!p.grid || p.grid.length === 0) {
        return `
          <article class="zone-card ${cardCls}">
            <div class="zone-header">
              <div class="zone-title-wrap">
                <span class="meta-pill">${p.badge}</span>
                <span class="zone-title">${p.title}</span>
              </div>
            </div>
            <div class="zone-subbar"><span>⚠️ ${p.note}</span></div>
          </article>`;
      }

      const colHeads = `<tr><th></th>${Array.from({ length: ev.W }, (_, c) => `<th class="grid-col-head">${colLabel(c)}</th>`).join('')}</tr>`;
      const bodyRows = p.grid.map((row, rIdx) => {
        const done = checked.has(rIdx);
        const tds = row.map((cell, cIdx) => {
          if (!cell) return `<td><div class="crop-cell empty-slot"></div></td>`;
          const crop = getCrop(cell.cropId);
          const m = ev.meta[rIdx][cIdx];
          const isSel = sel && sel.r === rIdx && sel.c === cIdx;
          let tagHtml = '', cellSub = '', extraCls = '';
          if (p.mode === 'fruitking') {
            if (cell.role === 'bountiful') { tagHtml = '<span class="fert-tag mother-b">丰</span>'; cellSub = '母株'; }
            else if (cell.role === 'exotic') { tagHtml = '<span class="fert-tag mother-e">奇</span>'; cellSub = '母株'; }
            else { tagHtml = '<span class="fert-tag premium">精</span>'; cellSub = '幼苗'; extraCls = 'fert-premium'; }
          } else {
            tagHtml = m.fert === 'premium' ? '<span class="fert-tag premium">精</span>' : '<span class="fert-tag bountiful">硕</span>';
            if (m.fert === 'premium') extraCls = 'fert-premium';
            cellSub = p.mode === 'bountiful' ? `${m.same}/8` : `${m.diffKindCount}种`;
          }
          return `
            <td>
              <div class="crop-cell ${extraCls} ${isSel ? 'selected' : ''}"
                   title="${crop.name}（${cellSub}）"
                   style="background:${crop.bg};border-color:${crop.border};color:${crop.color}"
                   data-cp="${pi}" data-r="${rIdx}" data-c="${cIdx}">
                ${tagHtml}
                <img class="crop-cell-icon" src="${crop.icon}" alt="${crop.name}" />
                <span class="crop-cell-sub">${cellSub}</span>
              </div>
            </td>`;
        }).join('');
        return `
          <tr class="${done ? 'grid-row-done' : ''}">
            <th class="grid-row-head" data-cp-row="${pi}" data-r="${rIdx}" title="点击勾选第 ${rIdx + 1} 行">
              <span class="row-check">${done ? '✓' : (rIdx + 1)}</span>
            </th>
            ${tds}
          </tr>`;
      }).join('');

      const breakdownHtml = Object.entries(ev.cropBreakdown).map(([cid, info]) => {
        const c = getCrop(cid);
        return `<span class="crop-stat-chip"><img class="crop-icon-sm" src="${c.icon}" alt="${c.name}" />${c.name} <strong>${info.total}</strong>（精${info.premium}/硕${info.bountiful}）</span>`;
      }).join('');

      let insp = '👆 紫标 <strong>「精」=精品提质肥</strong> ｜ 蓝标 <strong>「硕」=硕果累累肥</strong>；点击格子看邻域详情，点击行号逐行打勾';
      if (sel && p.grid[sel.r] && p.grid[sel.r][sel.c]) {
        const cell = p.grid[sel.r][sel.c];
        const crop = getCrop(cell.cropId);
        const m = ev.meta[sel.r][sel.c];
        const coord = `${colLabel(sel.c)}${sel.r + 1}`;
        insp = p.mode === 'fruitking'
          ? `📍 <strong>${coord} · ${crop.name}</strong>：${cell.role === 'seedling' ? '普通幼苗（撒精品提质肥）' : '已成熟果王母株（不施肥）'}`
          : `📍 <strong>${coord} · ${crop.name}</strong>：8 邻域同类 <strong>${m.same}</strong> / 异类 <strong>${m.diff}</strong>（含 <strong>${m.diffKindCount}</strong> 种异类）｜ 推荐：<strong>${m.fert === 'premium' ? '精品提质肥' : '硕果累累肥'}</strong>`;
      }

      return `
        <article class="zone-card ${cardCls}">
          <div class="zone-header">
            <div class="zone-title-wrap">
              <span class="meta-pill">${p.badge}</span>
              <span class="zone-title">${p.title}</span>
            </div>
            <div class="zone-pills">
              <span class="meta-pill">占地 ${ev.H}×${ev.W}</span>
              <span class="meta-pill">已种 ${checked.size}/${ev.H}行</span>
              ${checked.size > 0 ? `<button class="btn btn-soft-emerald btn-xs" data-cp-clear="${pi}">清勾</button>` : ''}
            </div>
          </div>
          <div class="zone-subbar"><span>💡 ${p.note}</span></div>
          <div class="patches-wrap" style="align-items:center">
            <table class="grid-table">
              <thead>${colHeads}</thead>
              <tbody>${bodyRows}</tbody>
            </table>
            <div class="crop-breakdown-strip">${breakdownHtml}</div>
            <div class="inspector-bar">${insp}</div>
          </div>
        </article>`;
    }).join('');

    container.querySelectorAll('[data-cp-row]').forEach(th => {
      th.addEventListener('click', () => {
        const pi = parseInt(th.dataset.cpRow, 10), r = parseInt(th.dataset.r, 10);
        if (!state.cropCheckedRows[pi]) state.cropCheckedRows[pi] = new Set();
        if (state.cropCheckedRows[pi].has(r)) state.cropCheckedRows[pi].delete(r);
        else state.cropCheckedRows[pi].add(r);
        recomputeCropGridsOnly();
      });
    });
    container.querySelectorAll('[data-cp-clear]').forEach(b => {
      b.addEventListener('click', () => { state.cropCheckedRows[parseInt(b.dataset.cpClear, 10)] = new Set(); recomputeCropGridsOnly(); });
    });
    container.querySelectorAll('.crop-cell:not(.empty-slot)').forEach(el => {
      el.addEventListener('click', () => {
        const pi = parseInt(el.dataset.cp, 10), r = parseInt(el.dataset.r, 10), c = parseInt(el.dataset.c, 10);
        const prev = state.cropSelectedCell[pi];
        state.cropSelectedCell[pi] = (prev && prev.r === r && prev.c === c) ? null : { r, c };
        recomputeCropGridsOnly();
      });
    });
  }

  function renderCropRefTable() {
    document.querySelectorAll('#seg-crop-filter .seg-btn').forEach(b => b.classList.toggle('active', b.dataset.val === state.cropRefFilter));
    document.getElementById('crop-tips-strip').innerHTML = CROP_TIPS.map(t => `<div class="crop-tip-item">🌿 ${t}</div>`).join('');
    const filtered = CROP_LIST.filter(c => {
      const f = state.cropRefFilter;
      if (f === 'all') return true;
      if (f === 'd1') return c.days === 1;
      if (f === 'd2') return c.days === 2;
      return c.type === f;
    });
    document.getElementById('crop-ref-tbody').innerHTML = filtered.map(c => `
      <tr>
        <td><span style="display:inline-flex;align-items:center;gap:8px;font-weight:800"><img class="crop-icon-table" src="${c.icon}" alt="${c.name}" />${c.name}</span></td>
        <td><span class="${c.days === 1 ? 'badge-d1' : 'badge-d2'}">${c.days} 天熟 · ${c.harvests} 茬</span></td>
        <td>${c.type}株</td>
        <td><strong>${c.colorGroup}</strong></td>
        <td style="color:var(--text-sub);font-size:12.5px">${c.recipes}</td>
      </tr>`).join('');
  }

  // ==================== 2x 高清 PNG 导出（支持多片鲜花 & 多片农田！） ====================

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function exportFlowerPNG() {
    const sp = getSpecies(state.speciesId);
    const plan = state.currentPlan;
    if (!plan || !plan.zones.length) return showToast('当前没有可导出的花区');

    const items = [];
    plan.zones.forEach((z, zi) => {
      z.patches.forEach((p, pi) => {
        const { grid, ev } = getPatchDisplayed(sp, z, p);
        items.push({ z, zi, p, pi, grid, ev, gridW: 36 + ev.W * 58, gridH: 26 + ev.H * 58 });
      });
    });

    const scale = 2, cellSize = 52, gap = 6, padX = 36, headerH = 98, cardHeadH = 56, cardPad = 26, cardGap = 20;
    const totalRolls = items.reduce((s, d) => s + d.ev.totalRolls, 0);
    const canvasW = Math.max(700, ...items.map(d => d.gridW + 64)) + padX * 2;
    const canvasH = headerH + items.reduce((s, d) => s + cardHeadH + d.gridH + cardPad + cardGap, 24) + 34;

    const canvas = document.createElement('canvas');
    canvas.width = canvasW * scale;
    canvas.height = canvasH * scale;
    const ctx = canvas.getContext('2d');
    ctx.scale(scale, scale);

    ctx.fillStyle = '#F4F6FA';
    ctx.fillRect(0, 0, canvasW, canvasH);

    const hGrad = ctx.createLinearGradient(padX, 18, canvasW - padX, 86);
    hGrad.addColorStop(0, '#E25484');
    hGrad.addColorStop(1, '#6C56CF');
    roundRect(ctx, padX, 18, canvasW - padX * 2, 68, 16);
    ctx.fillStyle = hGrad;
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 20px "Microsoft YaHei", sans-serif';
    ctx.fillText(`🌸 星布谷地 · ${sp.name}杂交最优蓝图`, padX + 20, 48);
    ctx.font = '12.5px "Microsoft YaHei", sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.fillText(`合计 ${totalRolls} 次判定 ｜ 共 ${items.length} 片花圃 ｜ ${state.flowerLayoutMode === 'patch' ? formatDimPair(state.flowerPatchC, state.flowerPatchR) : '纯自由最大期望'} ｜ 务必找4好友浇满水！`, padX + 20, 72);

    function drawFlower(cx, cy, colorKey) {
      const pal = COLOR_HEX[colorKey] || COLOR_HEX.white;
      const pts = [[0, -8], [7.6, -2.5], [4.8, 6.4], [-4.8, 6.4], [-7.6, -2.5]];
      ctx.fillStyle = pal.petal; ctx.strokeStyle = pal.stroke; ctx.lineWidth = 1.5;
      for (const [dx, dy] of pts) { ctx.beginPath(); ctx.arc(cx + dx, cy + dy, 5.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
      ctx.fillStyle = pal.center; ctx.beginPath(); ctx.arc(cx, cy, 4.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }

    let y = headerH + 6;
    for (const d of items) {
      const { z, zi, p, pi, grid, ev, gridW, gridH } = d;
      const r = z.recipe;
      const boxH = cardHeadH + gridH + cardPad;
      roundRect(ctx, padX, y, canvasW - padX * 2, boxH, 15);
      ctx.fillStyle = '#FFFFFF'; ctx.fill();
      ctx.strokeStyle = '#DCE2EE'; ctx.lineWidth = 1.5; ctx.stroke();

      const isSelf = z.mode === 'self';
      const sub = z.patches.length > 1 ? ` [第${pi + 1}/${z.patches.length}片]` : '';
      const title = isSelf
        ? `第${zi + 1}优先 · ${p.nA}朵${z.flowerA.short}（自交）→「${r.outName}」${sub}`
        : `第${zi + 1}优先 · ${p.nA}朵${z.flowerA.short} + ${p.nB}朵${z.flowerB.short} →「${r.outName}」${sub}`;
      ctx.fillStyle = '#1E2430'; ctx.font = 'bold 14.5px "Microsoft YaHei", sans-serif';
      ctx.fillText(title, padX + 18, y + 31);

      const pill = `${ev.H}×${ev.W} ｜ ${ev.totalRolls} 次判定`;
      ctx.font = 'bold 12px "Microsoft YaHei", sans-serif';
      const pw = ctx.measureText(pill).width + 22;
      roundRect(ctx, canvasW - padX - pw - 16, y + 14, pw, 26, 13);
      ctx.fillStyle = r.outTier === 'S' ? '#D98512' : (r.outTier === 'A' ? '#7848CC' : '#257AC4');
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(pill, canvasW - padX - pw - 5, y + 31);

      const startX = Math.floor((canvasW - gridW) / 2) + 28;
      const startY = y + cardHeadH + 16;

      ctx.fillStyle = '#8B95A6'; ctx.font = 'bold 11.5px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center';
      for (let c = 0; c < ev.W; c++) ctx.fillText(colLabel(c), startX + c * (cellSize + gap) + cellSize / 2, startY - 7);

      for (let rr = 0; rr < ev.H; rr++) {
        const cy = startY + rr * (cellSize + gap);
        ctx.fillStyle = '#576275'; ctx.textAlign = 'right';
        ctx.fillText(String(rr + 1), startX - 9, cy + cellSize / 2 + 4);
        for (let cc = 0; cc < ev.W; cc++) {
          const cx = startX + cc * (cellSize + gap);
          const cell = grid[rr][cc];
          roundRect(ctx, cx, cy, cellSize, cellSize, 11);
          if (!cell) {
            ctx.fillStyle = '#F2F5FA'; ctx.fill();
            ctx.setLineDash([4, 3]); ctx.strokeStyle = '#C7D1E0'; ctx.lineWidth = 1.3; ctx.stroke(); ctx.setLineDash([]);
            ctx.fillStyle = '#9AA7BA'; ctx.textAlign = 'center'; ctx.font = 'bold 15px sans-serif';
            ctx.fillText('·', cx + cellSize / 2, cy + cellSize / 2 + 5);
          } else {
            const f = cell === 'A' ? z.flowerA : z.flowerB;
            const pal = COLOR_HEX[f.color] || COLOR_HEX.white;
            ctx.fillStyle = pal.cellBg; ctx.fill();
            ctx.strokeStyle = ev.cellBuried[rr][cc] ? '#D63A49' : pal.cellBorder; ctx.lineWidth = 1.7; ctx.stroke();
            drawFlower(cx + cellSize / 2, cy + cellSize / 2, f.color);
            const rolls = ev.cellRolls[rr][cc], bur = ev.cellBuried[rr][cc];
            ctx.beginPath(); ctx.arc(cx + cellSize - 4, cy + 4, 10, 0, Math.PI * 2);
            ctx.fillStyle = bur ? '#D63A49' : pal.badge; ctx.fill();
            ctx.fillStyle = '#FFFFFF'; ctx.textAlign = 'center'; ctx.font = 'bold 10.5px sans-serif';
            ctx.fillText(bur ? '闷' : String(rolls), cx + cellSize - 4, cy + 8);
          }
        }
      }
      ctx.textAlign = 'left';
      y += boxH + cardGap;
    }

    ctx.fillStyle = '#16734E'; ctx.font = 'bold 11.5px "Microsoft YaHei", sans-serif';
    ctx.fillText(`🌱 重要：每片外围 1 圈请预留可出芽地面（草地/幼苗图标沙土路），新芽会直接刷在外围！ ｜ ${SITE_META ? SITE_META.footerNote : ''}`, padX, canvasH - 14);

    const a = document.createElement('a');
    a.download = `星布谷地_${sp.name}_${totalRolls}次.png`;
    a.href = canvas.toDataURL('image/png');
    a.click();
    showToast('✅ 已保存高清 PNG 鲜花蓝图！');
  }

  function exportCropPNG() {
    const plan = state.currentCropPlan;
    if (!plan || !plan.patches.length) return;
    const validPatches = plan.patches.filter(p => p.grid && p.grid.length > 0);
    if (!validPatches.length) return showToast('当前没有可导出的农田阵型');
    const scale = 2, cellSize = 52, gap = 6, padX = 34, headerH = 94, cardHeadH = 52, cardPad = 24, cardGap = 18;
    const items = validPatches.map(p => ({ p, ev: p.eval, gridW: 34 + p.eval.W * (cellSize + gap), gridH: 24 + p.eval.H * (cellSize + gap) }));
    const canvasW = Math.max(700, ...items.map(d => d.gridW + 64)) + padX * 2;
    const canvasH = headerH + items.reduce((s, d) => s + cardHeadH + d.gridH + cardPad + cardGap, 24) + 32;

    const canvas = document.createElement('canvas');
    canvas.width = canvasW * scale;
    canvas.height = canvasH * scale;
    const ctx = canvas.getContext('2d');
    ctx.scale(scale, scale);

    ctx.fillStyle = '#F4F6FA'; ctx.fillRect(0, 0, canvasW, canvasH);
    const hGrad = ctx.createLinearGradient(padX, 18, canvasW - padX, 82);
    hGrad.addColorStop(0, '#1E8E62'); hGrad.addColorStop(1, '#257AC4');
    roundRect(ctx, padX, 18, canvasW - padX * 2, 64, 15);
    ctx.fillStyle = hGrad; ctx.fill();

    ctx.fillStyle = '#FFFFFF'; ctx.font = 'bold 19px "Microsoft YaHei", sans-serif';
    ctx.fillText(`🌾 星布谷地 · 农田最优排阵（总上限 ${plan.maxPlots} 格 · 共 ${plan.patches.length} 片）`, padX + 20, 46);
    ctx.font = '12.5px "Microsoft YaHei", sans-serif'; ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.fillText(`全场精品提质肥 ${plan.summary.totalPremium} 袋 ｜ 硕果累累肥 ${plan.summary.totalBountifulFert} 袋 ｜ 满 8/8 核心 ${plan.summary.totalFull8} 格`, padX + 20, 69);

    let y = headerH + 6;
    for (const d of items) {
      const { p, ev, gridW, gridH } = d;
      const boxH = cardHeadH + gridH + cardPad;
      roundRect(ctx, padX, y, canvasW - padX * 2, boxH, 14);
      ctx.fillStyle = '#FFFFFF'; ctx.fill(); ctx.strokeStyle = '#DCE2EE'; ctx.lineWidth = 1.5; ctx.stroke();

      ctx.fillStyle = '#1E2430'; ctx.font = 'bold 14.5px "Microsoft YaHei", sans-serif';
      ctx.fillText(`${p.badge}  ${p.title}`, padX + 18, y + 30);

      const startX = Math.floor((canvasW - gridW) / 2) + 26;
      const startY = y + cardHeadH + 14;
      ctx.fillStyle = '#8B95A6'; ctx.font = 'bold 11.5px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center';
      for (let c = 0; c < ev.W; c++) ctx.fillText(colLabel(c), startX + c * (cellSize + gap) + cellSize / 2, startY - 6);

      for (let r = 0; r < ev.H; r++) {
        const cy = startY + r * (cellSize + gap);
        ctx.fillStyle = '#576275'; ctx.textAlign = 'right';
        ctx.fillText(String(r + 1), startX - 8, cy + cellSize / 2 + 4);
        for (let c = 0; c < ev.W; c++) {
          const cell = p.grid[r][c];
          if (!cell) continue;
          const cx = startX + c * (cellSize + gap);
          const crop = getCrop(cell.cropId);
          const m = ev.meta[r][c];
          roundRect(ctx, cx, cy, cellSize, cellSize, 10);
          ctx.fillStyle = crop.bg; ctx.fill();
          ctx.strokeStyle = m.fert === 'premium' ? '#7848CC' : crop.border;
          ctx.lineWidth = m.fert === 'premium' ? 2.1 : 1.5; ctx.stroke();

          const img = CROP_IMG_CACHE[crop.id];
          if (img && img.complete && img.naturalWidth > 0) {
            ctx.drawImage(img, cx + 10, cy + 10, cellSize - 20, cellSize - 20);
          } else {
            ctx.fillStyle = crop.color; ctx.textAlign = 'center'; ctx.font = 'bold 14px "Microsoft YaHei", sans-serif';
            ctx.fillText(crop.short, cx + cellSize / 2, cy + cellSize / 2 + 5);
          }

          let tag = m.fert === 'premium' ? '精' : '硕';
          let bg = m.fert === 'premium' ? '#7848CC' : '#257AC4';
          if (p.mode === 'fruitking') {
            if (cell.role === 'bountiful') { tag = '丰'; bg = '#D98512'; }
            else if (cell.role === 'exotic') { tag = '奇'; bg = '#D64576'; }
          }
          ctx.beginPath(); ctx.arc(cx + cellSize - 4, cy + 4, 9.5, 0, Math.PI * 2);
          ctx.fillStyle = bg; ctx.fill();
          ctx.fillStyle = '#FFFFFF'; ctx.font = 'bold 10px "Microsoft YaHei", sans-serif';
          ctx.fillText(tag, cx + cellSize - 4, cy + 7.5);
        }
      }
      ctx.textAlign = 'left';
      y += boxH + cardGap;
    }

    ctx.fillStyle = '#576275'; ctx.font = '11.5px "Microsoft YaHei", sans-serif';
    ctx.fillText(`图例：紫「精」=精品提质肥 ｜ 蓝「硕」=硕果累累肥 ｜ ${SITE_META ? SITE_META.footerNote : ''}`, padX, canvasH - 14);

    const a = document.createElement('a');
    a.download = `星布谷地_农田排阵_${plan.maxPlots}格.png`;
    a.href = canvas.toDataURL('image/png');
    a.click();
    showToast('✅ 已保存高清 PNG 农田蓝图！');
  }

  // ==================== 全局静态事件绑定 ====================

  function bindEvents() {
    document.querySelectorAll('.nav-tab').forEach(b => b.addEventListener('click', () => switchTab(b.dataset.tab)));

    // Tab 1 全岛开关
    document.getElementById('chk-current-island-active').addEventListener('change', e => {
      const sp = getSpecies(state.speciesId);
      state.activeSpeciesMap[sp.id] = e.target.checked;
      document.getElementById('lbl-current-island-active').textContent = e.target.checked ? '全岛在种中' : '已铺砖封地';
      saveLocal(); updateIslandBadge(); renderSpeciesSelectorBar();
    });

    // Tab 1 花圃布局方式切换
    document.querySelectorAll('#seg-flower-layout .seg-btn').forEach(b => {
      b.addEventListener('click', () => {
        state.flowerLayoutMode = b.dataset.val;
        document.querySelectorAll('#seg-flower-layout .seg-btn').forEach(x => x.classList.toggle('active', x.dataset.val === state.flowerLayoutMode));
        document.getElementById('flower-patch-options').classList.toggle('hidden', state.flowerLayoutMode !== 'patch');
        clearSpeciesManualGrids(state.speciesId);
        recomputeFlowers();
      });
    });

    document.querySelectorAll('[data-flw-preset]').forEach(b => {
      b.addEventListener('click', () => {
        const [r, c] = b.dataset.flwPreset.split('x').map(Number);
        state.flowerPatchR = r; state.flowerPatchC = c;
        document.getElementById('inp-flw-pr').value = String(r);
        document.getElementById('inp-flw-pc').value = String(c);
        state.customPatchCounts = {};
        syncFlowerPresetButtons();
        clearSpeciesManualGrids(state.speciesId);
        recomputeFlowers();
      });
    });

    const inpFR = document.getElementById('inp-flw-pr');
    const inpFC = document.getElementById('inp-flw-pc');
    [inpFR, inpFC].forEach(el => el.addEventListener('focus', () => el.select()));
    function bindOptionalDimInput(el, maxVal, onChange) {
      el.addEventListener('input', () => {
        const clean = el.value.replace(/[^\d]/g, '');
        if (el.value !== clean) el.value = clean;
        if (clean === '') { onChange(null); return; }
        const v = parseInt(clean, 10);
        if (v >= 2) onChange(Math.min(maxVal, v));
      });
      el.addEventListener('blur', () => {
        const clean = el.value.replace(/[^\d]/g, '');
        if (clean === '') { onChange(null); el.value = ''; return; }
        const v = Math.max(2, Math.min(maxVal, parseInt(clean, 10)));
        el.value = String(v);
        onChange(v);
      });
    }
    bindOptionalDimInput(inpFR, 24, (val) => {
      state.flowerPatchR = val;
      state.customPatchCounts = {};
      syncFlowerPresetButtons();
      clearSpeciesManualGrids(state.speciesId);
      recomputeFlowers();
    });
    bindOptionalDimInput(inpFC, 24, (val) => {
      state.flowerPatchC = val;
      state.customPatchCounts = {};
      syncFlowerPresetButtons();
      clearSpeciesManualGrids(state.speciesId);
      recomputeFlowers();
    });

    document.querySelectorAll('#seg-opt-style .seg-btn').forEach(b => {
      b.addEventListener('click', () => {
        state.optStyle = b.dataset.val;
        document.querySelectorAll('#seg-opt-style .seg-btn').forEach(x => x.classList.toggle('active', x.dataset.val === state.optStyle));
        clearSpeciesManualGrids(state.speciesId);
        recomputeFlowers();
      });
    });
    document.getElementById('chk-optional').addEventListener('change', e => { state.includeOptional = e.target.checked; clearSpeciesManualGrids(state.speciesId); recomputeFlowers(); });
    document.getElementById('chk-antileak').addEventListener('change', e => { state.strictAntiLeak = e.target.checked; clearSpeciesManualGrids(state.speciesId); recomputeFlowers(); });
    document.getElementById('chk-hole-heat').addEventListener('change', e => { state.showHoleHeat = e.target.checked; saveLocal(); if (state.currentPlan) renderFlowerSummaryAndZones(getSpecies(state.speciesId), state.currentPlan); });

    document.getElementById('btn-reset-species').addEventListener('click', () => {
      const sp = getSpecies(state.speciesId);
      const init = {};
      for (const f of sp.flowers) init[f.id] = f.defaultCount || 0;
      state.countsBySpecies[sp.id] = init;
      state.customPatchCounts = {};
      clearSpeciesManualGrids(sp.id);
      renderFlowerControls();
      recomputeFlowers();
      showToast('↺ 已恢复该花种默认配置');
    });

    // Tab 2 视图切换
    document.querySelectorAll('#seg-island-view .seg-btn').forEach(b => {
      b.addEventListener('click', () => { state.islandView = b.dataset.val; saveLocal(); renderIslandDashboard(); });
    });

    // Tab 3 4 大期望卡片
    document.querySelectorAll('#crop-goal-cards .goal-card').forEach(b => {
      b.addEventListener('click', () => {
        state.cropGoal = b.dataset.goal;
        state.cropCheckedRows = {};
        state.cropSelectedCell = {};
        renderCropPlanner();
      });
    });

    // Tab 3 总耕地数上限（绝不被单片规格篡改！）
    const inpMaxP = document.getElementById('inp-crop-maxplots');
    inpMaxP.addEventListener('focus', () => inpMaxP.select());
    inpMaxP.addEventListener('input', () => {
      const clean = inpMaxP.value.replace(/[^\d]/g, '');
      if (inpMaxP.value !== clean) inpMaxP.value = clean;
      if (clean) {
        state.cropMaxPlots = Math.max(4, Math.min(120, parseInt(clean, 10)));
        renderCropPlanner();
      }
    });
    inpMaxP.addEventListener('blur', () => { inpMaxP.value = String(state.cropMaxPlots); });
    document.getElementById('btn-cap-minus').addEventListener('click', () => { state.cropMaxPlots = Math.max(4, state.cropMaxPlots - 1); renderCropPlanner(); });
    document.getElementById('btn-cap-plus').addEventListener('click', () => { state.cropMaxPlots = Math.min(120, state.cropMaxPlots + 1); renderCropPlanner(); });

    // Tab 3 布局方式（纯自由 vs 单片铺设）
    document.querySelectorAll('#seg-crop-layout .seg-btn').forEach(b => {
      b.addEventListener('click', () => {
        state.cropLayoutMode = b.dataset.val;
        state.cropCheckedRows = {};
        renderCropPlanner();
      });
    });
    document.querySelectorAll('[data-crop-preset]').forEach(b => {
      b.addEventListener('click', () => {
        const [r, c] = b.dataset.cropPreset.split('x').map(Number);
        // 严格只改单片规格，绝不改 cropMaxPlots 总上限！
        state.cropPatchR = r; state.cropPatchC = c;
        state.cropCheckedRows = {};
        renderCropPlanner();
      });
    });
    const inpCR = document.getElementById('inp-crop-pr');
    const inpCC = document.getElementById('inp-crop-pc');
    [inpCR, inpCC].forEach(el => el.addEventListener('focus', () => el.select()));
    bindOptionalDimInput(inpCR, 30, (val) => { state.cropPatchR = val; state.cropCheckedRows = {}; renderCropPlanner(); });
    bindOptionalDimInput(inpCC, 30, (val) => { state.cropPatchC = val; state.cropCheckedRows = {}; renderCropPlanner(); });

    document.querySelectorAll('#seg-crop-filter .seg-btn').forEach(b => {
      b.addEventListener('click', () => { state.cropRefFilter = b.dataset.val; renderCropRefTable(); });
    });

    // 导出与弹窗
    document.getElementById('btn-export-flower-png').addEventListener('click', exportFlowerPNG);
    document.getElementById('btn-export-crop-png').addEventListener('click', exportCropPNG);
    document.getElementById('btn-rules').addEventListener('click', () => document.getElementById('modal-rules').classList.remove('hidden'));
    document.getElementById('btn-changelog').addEventListener('click', () => document.getElementById('modal-changelog').classList.remove('hidden'));
    document.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => document.getElementById(b.dataset.close).classList.add('hidden')));
    document.querySelectorAll('.modal-backdrop').forEach(bd => bd.addEventListener('click', e => { if (e.target === bd) bd.classList.add('hidden'); }));
  }

  async function boot() {
    try { await loadAllJSON(); }
    catch (_) {
      document.getElementById('tab-crops').classList.add('hidden');
      document.getElementById('tab-flowers').classList.add('hidden');
      document.getElementById('tab-island').classList.add('hidden');
      document.getElementById('boot-error').classList.remove('hidden');
      return;
    }
    loadLocal();
    applySiteMeta();
    bindEvents();
    for (const sp of FLOWER_SPECIES) getSpeciesCounts(sp);
    switchTab('crops');
  }

  boot();
})();
