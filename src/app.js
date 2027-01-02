/**
 * 《星布谷地》沐雪种星工作台 v2.1 —— 主应用逻辑
 * 架构：纯静态前端 + 独立 data/*.json 热更新 + 本地 localStorage 双向联动存档
 */

(function () {
  const STORAGE_KEY = 'petit_planet_workbench_v22';
  const LEGACY_STORAGE_KEY = 'petit_planet_workbench_v21';
  const WINDOW_NAME_PREFIX = '__STARFARM_V22__:';

  let SITE_META = null;
  let TIER_META = {};
  let COLOR_HEX = {};
  let FLOWER_SPECIES = [];
  let CROP_LIST = [];
  let CROP_TIPS = [];
  let RECIPE_LIST = [];
  let RECIPE_TIPS = [];
  let INGREDIENT_GROUPS = {};
  let NEIGHBORS_RULES = [];
  let NEIGHBORS_LIST = [];
  let NEIGHBOR_REGIONS = [];
  let CROP_AURA_SYSTEM = null;
  let RECIPE_MIRACLE = null;
  let NEIGHBOR_GIFTLOOP = null;
  let neighborFilter = 'all';
  let selectedNeighborId = null;
  const CROP_IMG_CACHE = {};

  const state = {
    activeTab: 'flowers',          // 'flowers' | 'crops' | 'recipes' | 'island' | 'neighbors'
    speciesId: 'iceflower',
    countsBySpecies: {},           // speciesId -> { flowerId: number }
    activeSpeciesMap: {},          // speciesId -> boolean (true=正在种, false=已封地)

    // 鲜花布局方式（flowerPatchR / flowerPatchC 允许为 null = 不限）
    flowerLayoutMode: 'free',      // 'free' | 'patch'
    flowerPatchR: 3,
    flowerPatchC: 6,
    customPatchCounts: {},         // `${speciesId}:${recipeId}` -> number
    optStyle: 'dual_align',        // 'dual_align'（省地好浇水） | 'max_exp'（省花最大期望）
    includeOptional: false,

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
    fkAuraMode: 'isolated',        // 'isolated' | 'shared' | 'none'
    fkAuraByCrop: {},              // cropId -> auraIndex (0..3) | -1(普通)
    fkRemainderMode: 'none',       // 'none' | 'bountiful' | 'exotic'
    cropCheckedRows: {},           // patchIdx -> Set(r)
    cropSelectedCell: {},          // patchIdx -> { r, c }
    cropRefFilter: 'all',
    currentCropPlan: null,

    // 菜谱图鉴 & 背包素材库存 & 缺料推荐
    bagCrops: {},                  // cropId -> { n, p, g }
    pinnedRecipeIds: [],           // string[]
    recipeSearch: '',
    recipeDishTypeFilter: 'all',
    recipeLevelFilter: 'all',      // 'all' | 'simple' | 'sign' | 'banquet' | 'secret' | 'feast' | 'assorted'
    recipeQualityFilter: 'all',    // 'all' | 'normal' | 'purple' | 'gold'
    recipeStatusFilter: 'all',     // 'all' | 'ready' | 'missing' | 'pinned'
    recipeBuffFilter: 'all',

    // v2.4 布局与折叠抽屉状态（默认均收起，聚焦核心画面）
    cropSidebarCollapsed: false,
    flowerSidebarCollapsed: false,
    cropRefOpen: false,
    flowerFlowOpen: false,
    giftLoopOpen: false,
    rulesOpen: false,
    miracleOpen: false,
    bagDrawerOpen: false,
    gapDrawerOpen: false,
    mobileRecipeFilterOpen: false,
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
    if (!state.countsBySpecies[sp.id] || typeof state.countsBySpecies[sp.id] !== 'object') {
      const init = {};
      for (const f of sp.flowers) init[f.id] = sp.defaultActive ? (f.defaultCount || 0) : 0;
      if (sp.id === 'custom') {
        for (const f of sp.flowers) init[f.id] = f.defaultCount || 0;
      }
      state.countsBySpecies[sp.id] = init;
    } else {
      const cur = state.countsBySpecies[sp.id];
      for (const f of sp.flowers) {
        if (typeof cur[f.id] !== 'number' || Number.isNaN(cur[f.id])) {
          cur[f.id] = 0;
        }
      }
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
    for (const k of Object.keys(state.patchRotations)) {
      if (k.startsWith(spId + ':')) delete state.patchRotations[k];
    }
    state.pickedCell = {};
  }

  // ==================== 持久化 ====================

  function saveLocal() {
    const payload = JSON.stringify({
      activeTab: state.activeTab,
      speciesId: state.speciesId,
      countsBySpecies: state.countsBySpecies,
      activeSpeciesMap: state.activeSpeciesMap,
      flowerLayoutMode: state.flowerLayoutMode,
      flowerPatchR: state.flowerPatchR,
      flowerPatchC: state.flowerPatchC,
      customPatchCounts: state.customPatchCounts,
      optStyle: state.optStyle,
      includeOptional: state.includeOptional,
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
      fkAuraMode: state.fkAuraMode,
      fkAuraByCrop: state.fkAuraByCrop,
      fkRemainderMode: state.fkRemainderMode,
      bagCrops: state.bagCrops,
      pinnedRecipeIds: state.pinnedRecipeIds,
    });
    try { localStorage.setItem(STORAGE_KEY, payload); } catch (_) {}
    try { sessionStorage.setItem(STORAGE_KEY, payload); } catch (_) {}
    try { window.name = WINDOW_NAME_PREFIX + payload; } catch (_) {}
  }

  function loadLocal() {
    try {
      let raw = null;
      try { raw = localStorage.getItem(STORAGE_KEY); } catch (_) {}
      if (!raw) {
        try { raw = sessionStorage.getItem(STORAGE_KEY); } catch (_) {}
      }
      if (!raw && typeof window.name === 'string' && window.name.startsWith(WINDOW_NAME_PREFIX)) {
        raw = window.name.slice(WINDOW_NAME_PREFIX.length);
      }
      if (!raw) {
        // 若存在 v2.1 存档，温和迁移鲜花数量与在种开关，农田保留全新 v2.2 默认值（90 格 / 3 片 6×5）
        let legacy = null;
        try { legacy = localStorage.getItem(LEGACY_STORAGE_KEY); } catch (_) {}
        if (legacy) {
          const ld = JSON.parse(legacy);
          if (ld.countsBySpecies) state.countsBySpecies = ld.countsBySpecies;
          if (ld.activeSpeciesMap) state.activeSpeciesMap = ld.activeSpeciesMap;
        }
        return;
      }
      const d = JSON.parse(raw);
      const keys = [
        'activeTab', 'speciesId', 'countsBySpecies', 'activeSpeciesMap',
        'flowerLayoutMode', 'flowerPatchR', 'flowerPatchC', 'customPatchCounts',
        'optStyle', 'includeOptional', 'islandView',
        'cropGoal', 'cropMaxPlots', 'cropLayoutMode', 'cropPatchR', 'cropPatchC',
        'cropSingleId', 'exoticK', 'cropExoticSelected', 'bothBountifulPlots', 'bothBountifulPatches',
        'remainderTarget', 'fkSelectedIds', 'fkCountsByCrop',
        'fkAuraMode', 'fkAuraByCrop', 'fkRemainderMode',
        'bagCrops', 'pinnedRecipeIds',
      ];
      for (const k of keys) {
        if (d[k] !== undefined) state[k] = d[k];
      }
      // 旧存档兼容：max_exp/wbwbw/5cell/pair1v1/1v1 -> max_exp，其余旧值（含旧 wbwb）统一升级为 dual_align
      if (
        state.optStyle === 'max_exp' ||
        state.optStyle === 'wbwbw' ||
        state.optStyle === '5cell' ||
        state.optStyle === 'pair1v1' ||
        state.optStyle === '1v1'
      ) state.optStyle = 'max_exp';
      else state.optStyle = 'dual_align';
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

  const DATA_FILES = {
    meta: './data/site_meta.json',
    flowers: './data/flowers.json',
    crops: './data/crops.json',
    recipes: './data/recipes.json',
    neighbors: './data/neighbors.json',
  };
  const TAB_DEPS = {
    flowers: ['meta', 'flowers'],
    island: ['meta', 'flowers'],
    crops: ['meta', 'crops'],
    recipes: ['meta', 'crops', 'recipes'],
    neighbors: ['meta', 'neighbors'],
  };
  const loadedModules = { meta: false, flowers: false, crops: false, recipes: false, neighbors: false };
  const pendingLoads = {};
  let bundleLoaded = false;

  function applyModuleData(name, data) {
    if (loadedModules[name] || !data) return;
    if (name === 'meta') {
      SITE_META = data;
    } else if (name === 'flowers') {
      TIER_META = data.TIER_META;
      COLOR_HEX = data.COLOR_HEX;
      FLOWER_SPECIES = data.FLOWER_SPECIES;
      for (const sp of FLOWER_SPECIES) getSpeciesCounts(sp);
    } else if (name === 'crops') {
      CROP_LIST = data.crops;
      CROP_TIPS = data.tips || [];
      CROP_AURA_SYSTEM = data.auraSystem || null;
    } else if (name === 'recipes') {
      RECIPE_LIST = data.recipes || [];
      RECIPE_TIPS = data.tips || [];
      INGREDIENT_GROUPS = data.ingredientGroups || {};
      RECIPE_MIRACLE = data.miracleFeast || null;
    } else if (name === 'neighbors') {
      NEIGHBORS_RULES = data.rules || [];
      NEIGHBORS_LIST = data.neighbors || [];
      NEIGHBOR_REGIONS = data.starRegions || [];
      NEIGHBOR_GIFTLOOP = data.giftLoop || null;
    }
    loadedModules[name] = true;
  }

  function applyLoadedData(meta, flwData, crpData, recData, nbrData) {
    applyModuleData('meta', meta);
    applyModuleData('flowers', flwData);
    applyModuleData('crops', crpData);
    applyModuleData('recipes', recData);
    applyModuleData('neighbors', nbrData);
    bundleLoaded = true;
  }

  async function loadAllFromBundle() {
    if (bundleLoaded) return;
    const b = await loadOfflineBundle();
    applyLoadedData(b.site_meta, b.flowers, b.crops, b.recipes, b.neighbors);
  }

  function loadModule(name) {
    if (loadedModules[name]) return Promise.resolve();
    if (pendingLoads[name]) return pendingLoads[name];
    if (window.location.protocol === 'file:') {
      return (pendingLoads[name] = loadAllFromBundle().finally(() => { delete pendingLoads[name]; }));
    }
    pendingLoads[name] = fetch(DATA_FILES[name], { cache: 'no-cache' })
      .then(res => {
        if (!res.ok) throw new Error('JSON load failed: ' + name);
        return res.json();
      })
      .then(data => applyModuleData(name, data))
      .catch(() => loadAllFromBundle())
      .finally(() => { delete pendingLoads[name]; });
    return pendingLoads[name];
  }

  async function ensureTabData(tab) {
    const deps = TAB_DEPS[tab] || ['meta'];
    const need = deps.filter(d => !loadedModules[d]);
    if (need.length) await Promise.all(need.map(loadModule));
    if (tab === 'crops' || tab === 'recipes') preloadCropImages();
  }

  function scheduleIdlePrefetch() {
    const run = () => {
      const rest = Object.keys(DATA_FILES).filter(k => !loadedModules[k]);
      if (!rest.length) return;
      Promise.all(rest.map(loadModule)).then(() => {
        if (loadedModules.flowers) updateIslandBadge();
      }).catch(() => {});
    };
    if (typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(run, { timeout: 1500 });
    } else {
      setTimeout(run, 600);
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

  // ==================== 顶栏 Tab 切换 & 折叠抽屉同步 ====================

  function syncWorkbenchUI() {
    const cw = document.getElementById('crop-workbench');
    if (cw) cw.classList.toggle('sidebar-collapsed', !!state.cropSidebarCollapsed);
    const expCrop = document.getElementById('btn-expand-crop-sidebar');
    if (expCrop) expCrop.classList.toggle('hidden', !state.cropSidebarCollapsed);

    const fw = document.getElementById('flower-workbench');
    if (fw) fw.classList.toggle('sidebar-collapsed', !!state.flowerSidebarCollapsed);
    const expFlw = document.getElementById('btn-expand-flower-sidebar');
    if (expFlw) expFlw.classList.toggle('hidden', !state.flowerSidebarCollapsed);

    const cropRefDrawer = document.getElementById('crop-ref-drawer');
    const btnCropRef = document.getElementById('btn-toggle-crop-ref');
    if (cropRefDrawer && btnCropRef) {
      cropRefDrawer.classList.toggle('hidden', !state.cropRefOpen);
      btnCropRef.classList.toggle('is-open', !!state.cropRefOpen);
      btnCropRef.textContent = state.cropRefOpen ? `📒 收起全 ${CROP_LIST.length} 作物速查表 ▴` : `📒 展开全 ${CROP_LIST.length} 作物速查表 ▾`;
    }

    const giftLoopBody = document.getElementById('neighbor-giftloop-body');
    const btnGiftLoop = document.getElementById('btn-toggle-giftloop');
    if (giftLoopBody && btnGiftLoop) {
      giftLoopBody.classList.toggle('hidden', !state.giftLoopOpen);
      btnGiftLoop.classList.toggle('is-open', !!state.giftLoopOpen);
      btnGiftLoop.textContent = state.giftLoopOpen ? '🔁 收起家具循环 ▴' : '🔁 家具互换循环 ▾';
    }

    const rulesBox = document.getElementById('neighbor-rules');
    const btnRules = document.getElementById('btn-toggle-rules');
    if (rulesBox && btnRules) {
      rulesBox.classList.toggle('hidden', !state.rulesOpen);
      btnRules.classList.toggle('is-open', !!state.rulesOpen);
      btnRules.textContent = state.rulesOpen ? '📋 收起送礼规则 ▴' : '📋 送礼规则 ▾';
    }

    const miracleBody = document.getElementById('miracle-body');
    const btnMiracle = document.getElementById('btn-toggle-miracle');
    if (miracleBody && btnMiracle) {
      miracleBody.classList.toggle('hidden', !state.miracleOpen);
      btnMiracle.classList.toggle('is-open', !!state.miracleOpen);
      btnMiracle.textContent = state.miracleOpen ? '收起量产方案 ▴' : '展开量产方案 ▾';
    }

    const flwFlowDrawer = document.getElementById('flower-flow-drawer');
    const btnFlwFlow = document.getElementById('btn-toggle-flower-flow');
    if (flwFlowDrawer && btnFlwFlow) {
      flwFlowDrawer.classList.toggle('hidden', !state.flowerFlowOpen);
      btnFlwFlow.classList.toggle('is-open', !!state.flowerFlowOpen);
      btnFlwFlow.textContent = state.flowerFlowOpen ? '🔀 收起杂交合成路线 ▴' : '🔀 展开杂交合成路线 ▾';
    }

    const drawerBag = document.getElementById('drawer-bag');
    const btnBag = document.getElementById('btn-toggle-bag');
    if (drawerBag && btnBag) {
      drawerBag.classList.toggle('hidden', !state.bagDrawerOpen);
      btnBag.classList.toggle('is-open', !!state.bagDrawerOpen);
      btnBag.textContent = state.bagDrawerOpen ? '🎒 收起背包库存 ▴' : '🎒 录入背包库存 ▾';
    }

    const drawerGap = document.getElementById('drawer-gap');
    const btnGap = document.getElementById('btn-toggle-gap');
    if (drawerGap && btnGap) {
      drawerGap.classList.toggle('hidden', !state.gapDrawerOpen);
      btnGap.classList.toggle('is-open', !!state.gapDrawerOpen);
      btnGap.textContent = state.gapDrawerOpen ? '🚜 收起缺料推荐 ▴' : '🚜 缺料诊断与推荐种田 ▾';
    }

    const sidebar = document.getElementById('recipe-sidebar');
    const btnMobFilter = document.getElementById('btn-toggle-mobile-recipe-filters');
    if (sidebar && btnMobFilter) {
      const activeExtraCount = [
        state.recipeDishTypeFilter !== 'all',
        state.recipeLevelFilter !== 'all',
        state.recipeQualityFilter !== 'all',
        state.recipeStatusFilter !== 'all',
        state.recipeBuffFilter !== 'all',
      ].filter(Boolean).length;
      // 桌面端侧栏常驻显示；手机/平板侧栏由「更多筛选」切换 .is-open
      sidebar.classList.toggle('is-open', !!state.mobileRecipeFilterOpen);
      btnMobFilter.classList.toggle('is-open', !!state.mobileRecipeFilterOpen);
      const countTxt = activeExtraCount > 0 ? ` (${activeExtraCount})` : '';
      btnMobFilter.textContent = state.mobileRecipeFilterOpen ? `🎛️ 收起筛选${countTxt} ▴` : `🎛️ 更多筛选${countTxt} ▾`;
    }
  }

  let activeMobileSheet = null; // 'flower' | 'crop' | null

  function openMobileSheet(which) {
    if (window.innerWidth > 768) return;
    closeMobileSheet();
    const el = document.getElementById(which === 'flower' ? 'flower-split-left' : 'crop-split-left');
    const backdrop = document.getElementById('mobile-sheet-backdrop');
    if (!el || !backdrop) return;
    activeMobileSheet = which;
    el.classList.add('mobile-sheet-open');
    backdrop.classList.remove('hidden');
    document.body.classList.add('sheet-open');
    const closeBtn = el.querySelector('.sheet-close-btn');
    if (closeBtn) closeBtn.focus({ preventScroll: true });
  }

  function closeMobileSheet() {
    if (!activeMobileSheet) return;
    const flw = document.getElementById('flower-split-left');
    const crp = document.getElementById('crop-split-left');
    const backdrop = document.getElementById('mobile-sheet-backdrop');
    if (flw) flw.classList.remove('mobile-sheet-open');
    if (crp) crp.classList.remove('mobile-sheet-open');
    if (backdrop) backdrop.classList.add('hidden');
    document.body.classList.remove('sheet-open');
    activeMobileSheet = null;
  }

  function updateMobileSummaryBars() {
    // 1. 鲜花摘要条 + 抽屉底栏
    const flwSum = document.getElementById('mobile-flower-summary');
    const flwFoot = document.getElementById('flower-sheet-footer-meta');
    if (flwSum || flwFoot) {
      const sp = getSpecies(state.speciesId);
      const total = speciesTotalFlowers(sp);
      const layoutShort = state.flowerLayoutMode === 'patch' ? formatDimPair(state.flowerPatchC, state.flowerPatchR) : '纯自由';
      const islandTxt = sp.id === 'custom' ? '自由计算' : (isSpeciesActiveOnIsland(sp) ? '在种中' : '已封地');
      const expC = state.currentPlan
        ? state.currentPlan.zones.reduce((s, z) => s + z.patches.reduce((ps, p) => ps + getPatchDisplayed(sp, z, p).ev.expectedChildren, 0), 0)
        : 0;
      if (flwSum) {
        flwSum.innerHTML = `<span class="mwb-title">${sp.icon} ${sp.name} · ${total} 株</span><span class="mwb-meta">${layoutShort} · 期望 ${expC.toFixed(1)} 芽 · ${islandTxt}</span>`;
      }
      if (flwFoot) flwFoot.textContent = `${sp.name} · ${total}株 · ~${expC.toFixed(1)}芽`;
    }

    // 2. 农田摘要条 + 抽屉底栏
    const crpSum = document.getElementById('mobile-crop-summary');
    const crpFoot = document.getElementById('crop-sheet-footer-meta');
    if (crpSum || crpFoot) {
      const goalLabels = {
        bountiful: '🏆 只要丰硕',
        exotic: '🌈 只要奇异',
        both: '⚖️ 丰硕+奇异',
        fruitking: '👑 梦幻果王',
      };
      const goalTxt = goalLabels[state.cropGoal] || '农田排阵';
      const dimTxt = state.cropLayoutMode === 'patch' ? formatDimPair(state.cropPatchC, state.cropPatchR) : '纯自由';
      const curCrop = getCrop(state.cropSingleId);
      const cropName = curCrop ? curCrop.name : '';
      let cropDesc = '';
      if (state.cropGoal === 'bountiful') {
        cropDesc = cropName;
      } else if (state.cropGoal === 'exotic') {
        cropDesc = `${state.exoticK}色混种`;
      } else if (state.cropGoal === 'both') {
        cropDesc = `${cropName}+${state.exoticK}色`;
      } else {
        cropDesc = `${(state.fkSelectedIds || []).length}种果王`;
      }
      if (crpSum) {
        crpSum.innerHTML = `<span class="mwb-title">${goalTxt} · ${state.cropMaxPlots}格</span><span class="mwb-meta">${dimTxt} · ${cropDesc}</span>`;
      }
      if (crpFoot) crpFoot.textContent = `${state.cropMaxPlots}格 · ${cropDesc}`;
    }
  }

  function updateHScrollEdges(el) {
    const canLeft = el.scrollLeft > 4;
    const canRight = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
    el.classList.toggle('can-scroll-left', canLeft);
    el.classList.toggle('can-scroll-right', canRight);
  }

  function syncScrollHints() {
    document.querySelectorAll('.grid-scroll-wrap').forEach(el => {
      const scrollable = el.scrollWidth > el.clientWidth + 4;
      el.classList.toggle('is-scrollable', scrollable);
      const prev = el.previousElementSibling;
      if (prev && prev.classList.contains('grid-scroll-hint')) {
        prev.classList.toggle('hidden', !scrollable);
      }
      if (scrollable) {
        updateHScrollEdges(el);
        if (!el.dataset.hintBound) {
          el.dataset.hintBound = '1';
          el.addEventListener('scroll', () => updateHScrollEdges(el), { passive: true });
        }
      } else {
        el.classList.remove('can-scroll-left', 'can-scroll-right');
      }
    });

    ['seg-recipe-dishtype', 'seg-crop-filter'].forEach(id => {
      const el = document.getElementById(id);
      if (!el) return;
      const scrollable = el.scrollWidth > el.clientWidth + 4;
      el.classList.toggle('is-scrollable', scrollable);
      if (scrollable) {
        updateHScrollEdges(el);
        if (!el.dataset.hintBound) {
          el.dataset.hintBound = '1';
          el.addEventListener('scroll', () => updateHScrollEdges(el), { passive: true });
        }
      } else {
        el.classList.remove('can-scroll-left', 'can-scroll-right');
      }
    });
  }

  function updateMobileJumpFab() {
    const fab = document.getElementById('mobile-jump-fab');
    if (!fab) return;
    const isTablet = window.innerWidth >= 769 && window.innerWidth <= 1023;
    const isTargetTab = state.activeTab === 'crops' || state.activeTab === 'flowers';
    if (!isTablet || !isTargetTab) {
      fab.classList.add('hidden');
      return;
    }
    fab.classList.remove('hidden');
    const targetId = state.activeTab === 'crops' ? 'crop-split-right' : 'flower-split-right';
    const targetEl = document.getElementById(targetId);
    if (!targetEl) return;
    const rect = targetEl.getBoundingClientRect();
    fab.textContent = rect.top > 150 ? '↓ 看排阵蓝图' : '↑ 调参数';
  }

  let switchTabSeq = 0;

  async function switchTab(tab) {
    closeMobileSheet();
    const seq = ++switchTabSeq;
    state.activeTab = tab;
    document.querySelectorAll('.nav-tab').forEach(b => {
      const on = b.dataset.tab === tab;
      b.classList.toggle('active', on);
      if (on) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    });
    document.querySelectorAll('.mobile-nav-tab').forEach(b => {
      const on = b.dataset.tab === tab;
      b.classList.toggle('active', on);
      if (on) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    });
    document.getElementById('tab-flowers').classList.toggle('hidden', tab !== 'flowers');
    document.getElementById('tab-island').classList.toggle('hidden', tab !== 'island');
    document.getElementById('tab-crops').classList.toggle('hidden', tab !== 'crops');
    document.getElementById('tab-recipes').classList.toggle('hidden', tab !== 'recipes');
    document.getElementById('tab-neighbors').classList.toggle('hidden', tab !== 'neighbors');

    await ensureTabData(tab);
    if (seq !== switchTabSeq) return;

    if (tab === 'flowers') {
      renderSpeciesSelectorBar();
      renderFlowerControls();
      recomputeFlowers();
    } else if (tab === 'island') {
      renderIslandDashboard();
    } else if (tab === 'crops') {
      renderCropPlanner();
      renderCropRefTable();
    } else if (tab === 'recipes') {
      renderRecipesTab();
    } else if (tab === 'neighbors') {
      renderNeighborsTab();
    }
    syncWorkbenchUI();
    updateMobileSummaryBars();
    updateMobileJumpFab();
    requestAnimationFrame(syncScrollHints);
    // 切换 Tab 后统一回到页面顶部（否则桌面端会沿用旧页面的滚动位置 / 被滚动锚定带到新页面底部）
    window.scrollTo({ top: 0, behavior: 'instant' });
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
    saveLocal();
    if (loadedModules.flowers) updateIslandBadge();
  }

  function updateIslandBadge() {
    let cnt = 0;
    for (const sp of FLOWER_SPECIES) {
      if (sp.id === 'custom') continue;
      if (isSpeciesActiveOnIsland(sp) && speciesTotalFlowers(sp) > 0) cnt++;
    }
    document.getElementById('island-active-badge').textContent = String(cnt);
    const mobBadge = document.getElementById('mobile-island-badge');
    if (mobBadge) {
      mobBadge.textContent = String(cnt);
      mobBadge.classList.toggle('hidden', cnt === 0);
    }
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
    const islandRow = wrapToggle ? wrapToggle.closest('.ctrl-row') : null;
    if (sp.id === 'custom') {
      if (islandRow) islandRow.classList.add('hidden');
      else wrapToggle.classList.add('hidden');
    } else {
      if (islandRow) islandRow.classList.remove('hidden');
      else wrapToggle.classList.remove('hidden');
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

    function applyFlowerCountInput(fid, nextVal) {
      const prevVal = counts[fid] || 0;
      const prevTot = speciesTotalFlowers(sp);
      counts[fid] = nextVal;
      if (sp.id !== 'custom' && prevTot === 0 && nextVal > 0 && state.activeSpeciesMap[sp.id] === undefined) {
        state.activeSpeciesMap[sp.id] = true;
        const chkEl = document.getElementById('chk-current-island-active');
        const lblEl = document.getElementById('lbl-current-island-active');
        if (chkEl) chkEl.checked = true;
        if (lblEl) lblEl.textContent = '全岛在种中';
      }
      const fMeta = sp.flowers.find(x => x.id === fid);
      if (fMeta && fMeta.role === 'optional' && prevVal === 0 && nextVal > 0 && !state.includeOptional) {
        state.includeOptional = true;
        document.getElementById('chk-optional').checked = true;
      }
      clearSpeciesManualGrids(sp.id);
      updateFlowerCardVisual(fid, nextVal, sp);
      saveLocal();
      recomputeFlowers();
    }

    grid.querySelectorAll('.stepper-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const fid = btn.dataset.fid;
        const next = Math.max(0, Math.min(200, (counts[fid] || 0) + parseInt(btn.dataset.step, 10)));
        const inp = grid.querySelector(`input[data-input-fid="${fid}"]`);
        if (inp) inp.value = String(next);
        applyFlowerCountInput(fid, next);
      });
    });

    grid.querySelectorAll('input[data-input-fid]').forEach(inp => {
      inp.addEventListener('focus', () => inp.select());
      const syncFromInput = () => {
        const fid = inp.dataset.inputFid;
        const clean = inp.value.replace(/[^\d]/g, '');
        if (inp.value !== clean) inp.value = clean;
        const next = clean === '' ? 0 : Math.min(200, parseInt(clean, 10));
        applyFlowerCountInput(fid, next);
      };
      inp.addEventListener('input', syncFromInput);
      inp.addEventListener('change', syncFromInput);
      inp.addEventListener('blur', () => {
        const fid = inp.dataset.inputFid;
        inp.value = String(counts[fid] || 0);
        saveLocal();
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

  function resolveZoneFlower(z, cellSym) {
    if (!cellSym) return null;
    if (z.isHubMix) {
      if (cellSym === 'H') return z.hubFlower;
      const pm = z.partners.find(p => p.sym === cellSym);
      return pm ? pm.flower : z.hubFlower;
    }
    return cellSym === 'A' ? z.flowerA : z.flowerB;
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
      strictAntiLeak: true,
    });

    state.currentPlan = plan;
    saveLocal();
    updateIslandBadge();
    renderSpeciesSelectorBar();
    renderFlowerSummaryAndZones(sp, plan);
  }

  function renderFlowerSummaryAndZones(sp, plan) {
    let realExpChildren = 0;
    let realExpNew = 0;
    let realInvalid = 0;
    let warnInvalid = 0;
    let totalPatchCount = 0;
    for (const z of plan.zones) {
      for (const p of z.patches) {
        const { ev, isManual } = getPatchDisplayed(sp, z, p);
        realExpChildren += ev.expectedChildren;
        realExpNew += ev.expectedNew;
        realInvalid += ev.invalidEdges;
        if (p.tag !== 'dual_align' || isManual) warnInvalid += ev.invalidEdges;
        totalPatchCount++;
      }
    }

    const totalUsedAll = sp.flowers.reduce((s, f) => s + (plan.used[f.id] || 0), 0);
    const totalInputAll = sp.flowers.reduce((s, f) => s + (plan.counts[f.id] || 0), 0);
    const topGoal = plan.zones.length > 0
      ? `${plan.zones[0].recipe.outName}（${TIER_META[plan.zones[0].recipe.outTier].short}）`
      : '暂无有效分区';

    const isExactFlowerPatch = state.flowerLayoutMode === 'patch' && state.flowerPatchR && state.flowerPatchC;
    const flwDimText = formatDimPair(state.flowerPatchC, state.flowerPatchR);
    document.getElementById('flower-kpi-row').innerHTML = `
      <div class="kpi-card c-rose">
        <span class="kpi-label">日均期望产出</span>
        <span class="kpi-val rose">${realExpChildren.toFixed(1)} 芽<span class="kpi-sub">新色~${realExpNew.toFixed(1)}</span></span>
      </div>
      <div class="kpi-card c-emerald">
        <span class="kpi-label">排阵分区</span>
        <span class="kpi-val emerald">${isExactFlowerPatch ? `${totalPatchCount} 片 (${flwDimText})` : `${plan.zones.length} 个区`}</span>
      </div>
      <div class="kpi-card c-sky">
        <span class="kpi-label">已排花株</span>
        <span class="kpi-val sky">${totalUsedAll} / ${totalInputAll} 朵</span>
      </div>
      <div class="kpi-card c-amber">
        <span class="kpi-label">最高目标</span>
        <span class="kpi-val amber">${topGoal}</span>
      </div>`;

    const bar = document.getElementById('flower-status-bar');
    if (plan.zones.length === 0) {
      bar.className = 'info-banner warn';
      bar.innerHTML = '⚠️ 当前花株数量不足以构成合法杂交（纯自交至少 2 株；异色杂交需双方各 ≥1 株），请在上方填入花株数量。';
    } else {
      const remParts = sp.flowers.filter(f => (plan.remaining[f.id] || 0) > 0).map(f => `${f.name} 结余 ${plan.remaining[f.id]} 朵`);
      const hasOpt = plan.zones.some(z => z.recipe.optional);
      bar.className = (hasOpt || warnInvalid > 0) ? 'info-banner warn' : 'info-banner';
      const parts = [];
      if (isExactFlowerPatch) {
        parts.push(`当前按 <strong>${flwDimText} 单片花圃</strong> 铺设，共拆为 <strong>${totalPatchCount} 片</strong>独立花圃`);
      } else if (state.flowerLayoutMode === 'patch') {
        parts.push(`当前为 <strong>${flwDimText}</strong> 约束布局（留空维度默认不限），共 ${plan.zones.length} 个花区`);
      } else {
        const styleLabel = state.optStyle === 'max_exp' ? '省花最大期望 (竖摆1v1)' : '省地好浇水 (AB对齐双排)';
        parts.push(`当前为 <strong>${styleLabel}</strong> 模式，共 ${plan.zones.length} 个花区`);
      }
      if (warnInvalid > 0) {
        parts.push(`⚠️ 存在 <strong>${warnInvalid} 处同色干扰</strong>（会稀释配对成功率）`);
      } else if (realInvalid > 0 && state.optStyle === 'dual_align') {
        parts.push('✅ AB 对齐双排（余白自动封口/切段 · 6 格水壶满浇）');
      } else {
        parts.push('✅ 0 同色干扰');
      }
      parts.push(remParts.length ? `未用结余：${remParts.join('、')}` : '全部输入花株已 100% 用完');
      if (hasOpt) parts.push('<strong>⚠ 已开启图鉴支线，出花后请撤掉防抢每日 10 蓝上限</strong>');
      bar.innerHTML = `${(hasOpt || warnInvalid > 0) ? '⚠️' : '✅'} ${parts.join(' ｜ ')}`;
    }

    const container = document.getElementById('zones-container');
    if (!plan.zones.length) {
      container.innerHTML = `<div class="empty-box"><h3>🌸 填入花株数量即可自动生成最优排阵</h3><p>异色支持「省地好浇水」与「省花最大期望」两档；同色自动 4 朵一组隔离</p></div>`;
      updateMobileSummaryBars();
      return;
    }

    container.innerHTML = plan.zones.map((z, idx) => {
      const r = z.recipe;
      const tier = TIER_META[r.outTier];
      const isSelf = z.mode === 'self';
      const zoneExpC = z.patches.reduce((s, p) => s + getPatchDisplayed(sp, z, p).ev.expectedChildren, 0);
      const zoneExpN = z.patches.reduce((s, p) => s + getPatchDisplayed(sp, z, p).ev.expectedNew, 0);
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
            : `<span class="meta-pill leak-warn">⚡ 顺带自交 ${r.selfLeakOut}：${ev.selfLeakRolls} 边</span>`;
        }
        const invalidPill = (ev.invalidEdges > 0 && p.tag === 'dual_align' && !isManual)
          ? `<span class="meta-pill leak-safe">💧 对齐双排 · 纯净度 ${ev.avgPurity}%</span>`
          : (ev.invalidEdges > 0
            ? `<span class="meta-pill leak-warn">⚠ 同色干扰 ${ev.invalidEdges} 处</span>`
            : `<span class="meta-pill leak-safe">✓ 纯净度 ${ev.avgPurity}%</span>`);

        const pTitle = z.patches.length > 1
          ? `第 ${pi + 1} 片：${isSelf ? `${p.nA} 朵${z.flowerA.short}` : `${p.nA} 朵${z.flowerA.short} + ${p.nB} 朵${z.flowerB.short}`}`
          : `稀缺产率 ${(ev.perRare * 100).toFixed(1)}%`;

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
              return `<td><div class="flower-cell empty ${isSel ? 'selected' : ''} ${isPicked ? 'swap-picked' : ''} ${inRange ? 'in-range' : ''}" data-pk="${pk}" data-r="${rIdx}" data-c="${cIdx}">·</div></td>`;
            }
            const f = resolveZoneFlower(z, cell);
            const pal = COLOR_HEX[f.color] || COLOR_HEX.white;
            const buried = ev.cellBuried[rIdx][cIdx];
            const validN = ev.cellValid[rIdx][cIdx];
            const invalidN = ev.cellInvalid[rIdx][cIdx];
            const pur = ev.cellPurity[rIdx][cIdx];
            const badgeText = buried ? '闷' : (validN + invalidN === 0 ? '孤' : (invalidN === 0 ? '✓' : String(pur)));
            const badgeWarn = buried || (invalidN > 0 && pur < 65);
            return `
              <td>
                <div class="flower-cell ${buried ? 'buried' : ''} ${isSel ? 'selected' : ''} ${isPicked ? 'swap-picked' : ''} ${inRange ? (isPartner ? 'in-range-partner' : 'in-range') : ''}"
                     style="background:${pal.cellBg};border-color:${pal.cellBorder}" data-pk="${pk}" data-r="${rIdx}" data-c="${cIdx}">
                  ${flowerSVG(f.color, 28)}
                  <span class="cell-badge ${badgeWarn ? 'buried-badge' : ''}" style="background:${badgeWarn ? '#D63A49' : pal.badge}">${badgeText}</span>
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
                <span class="meta-pill rolls-${r.outTier}">期望 ${ev.expectedChildren.toFixed(1)} 芽（新色 ${ev.expectedNew.toFixed(1)}）</span>
                ${invalidPill}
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

            <div class="grid-scroll-hint hidden" aria-hidden="true">↔ 左右滑动查看完整排阵</div>
            <div class="grid-scroll-wrap" tabindex="0" role="region" aria-label="花圃排阵蓝图网格">
              <div class="grid-scroll-inner">
                <div class="grid-outer-frame">
                  <span class="outer-ring-tag">🌱 四周虚线外围请预留 1 格可出芽地面（草地 / 幼苗图标沙土路，正交空位优先落芽）</span>
                  <table class="grid-table">
                    <thead>${colHeads}</thead>
                    <tbody>${bodyRows}</tbody>
                  </table>
                </div>
              </div>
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
              <span class="meta-pill rolls-${r.outTier}">合计期望 ${zoneExpC.toFixed(1)} 芽（新色 ${zoneExpN.toFixed(1)}）</span>
            </div>
          </div>
          <div class="zone-subbar">
            <span>${r.warn ? `⚠️ ${r.warn}` : `💡 ${r.note || '独立纯净花区'}`}${z.trimmedInfo ? ` ｜ 🎯 <strong>${z.trimmedInfo}</strong>` : ''}${zoneBuried > 0 ? ` ｜ <strong style="color:var(--danger)">⚠ 有 ${zoneBuried} 株闷死</strong>` : ' ｜ ✅ 0 株闷死'}</span>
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
        const parts = pk.split(':');
        const z = plan.zones.find(x => x.recipe.id === parts[1]);
        const p = z && z.patches[parseInt(parts[2], 10)];
        if (p && state.flowerLayoutMode === 'patch') {
          const { ev } = getPatchDisplayed(sp, z, p);
          if ((state.flowerPatchR && ev.W > state.flowerPatchR) || (state.flowerPatchC && ev.H > state.flowerPatchC)) {
            showToast('⚠️ 旋转后超出当前单片尺寸限制');
            return;
          }
        }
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
    updateMobileSummaryBars();
    requestAnimationFrame(syncScrollHints);
  }

  function buildFlowerInspector(z, grid, ev, sel, isEdit, picked) {
    if (isEdit) {
      if (!picked) return '✋ <strong>手动挪花模式</strong>：点任意一格抓起，再点目标格立即互换/挪动，实时重算预期产出与同色干扰';
      const coord = `${colLabel(picked.c)}${picked.r + 1}`;
      const pv = grid[picked.r][picked.c];
      const pf = resolveZoneFlower(z, pv);
      return `✋ 已抓起 <strong>${coord}（${pf ? pf.name : '空位'}）</strong> → 点目标格互换（再点自身取消）`;
    }
    if (!sel) return '👆 点任意花朵看<strong>有效邻花纯净度</strong>；角标 <code>✓</code>=零干扰、数字=纯净度%、<code>闷</code>=无空位；点行号<strong>逐行打勾</strong>';
    const { r, c } = sel;
    const coord = `${colLabel(c)}${r + 1}`;
    const v = grid[r][c];
    if (!v) {
      const adj = ev.cellAdjacent[r][c];
      return `📍 空位 <strong>${coord}</strong>：周围相邻 <strong>${adj} 株</strong>花，可作为新花苞落点（正交空位优先）`;
    }
    const f = resolveZoneFlower(z, v);
    if (ev.cellBuried[r][c]) return `⚠️ <strong>${coord} · ${f.name}</strong>：周围 8 格全满（<strong>0 空地闷死</strong>），无法出芽！请用「✋ 挪花」腾出空位。`;
    const validN = ev.cellValid[r][c];
    const invalidN = ev.cellInvalid[r][c];
    const pur = ev.cellPurity[r][c];
    return `🌸 <strong>${coord} · ${f.name}</strong>：有效邻花占比 <strong>${pur}%</strong>（${validN} 有效 / ${invalidN} 同色干扰）｜ 周围可用空地 <strong>${ev.cellEmpties[r][c]} 格</strong>`;
  }

  // ==================== TAB 2：全岛花圃总控台（全 13 花种直接填数 + 双向同步） ====================

  function computeSpeciesSummaryForIsland(sp) {
    const cnt = getSpeciesCounts(sp);
    const totalFlowers = Object.values(cnt).reduce((a, b) => a + (b || 0), 0);
    if (totalFlowers === 0) {
      return { totalFlowers: 0, expectedChildren: 0, expectedNew: 0, expectedByTier: { C: 0, B: 0, A: 0, S: 0 }, zoneCount: 0 };
    }
    const plan = planSpecies(sp, cnt, {
      layoutMode: state.flowerLayoutMode,
      patchR: state.flowerPatchR,
      patchC: state.flowerPatchC,
      optStyle: state.optStyle,
      includeOptional: sp.flowers.some(f => f.role === 'optional' && (cnt[f.id] || 0) > 0),
      strictAntiLeak: true,
    });
    const expectedByTier = { C: 0, B: 0, A: 0, S: 0 };
    let expectedChildren = 0, expectedNew = 0;
    for (const z of plan.zones) {
      for (const p of z.patches) {
        const ev = getPatchDisplayed(sp, z, p).ev;
        expectedChildren += ev.expectedChildren;
        expectedNew += ev.expectedNew;
        expectedByTier[z.recipe.outTier] += ev.expectedNew;
        expectedByTier[z.flowerA.tier] += ev.expectedCopyA;
        if (z.mode !== 'self') expectedByTier[z.flowerB.tier] += ev.expectedCopyB;
      }
    }
    return {
      totalFlowers,
      expectedChildren,
      expectedNew,
      expectedByTier,
      zoneCount: plan.zones.length,
    };
  }

  function renderIslandCapsOnly() {
    const allReal = FLOWER_SPECIES.filter(s => s.id !== 'custom');
    const sumTier = { C: 0, B: 0, A: 0, S: 0 };
    let hasPlanetBlue = false, hasGoldBlue = false;

    for (const sp of allReal) {
      const info = computeSpeciesSummaryForIsland(sp);
      const footStat = document.querySelector(`[data-island-stat="${sp.id}"]`);
      if (footStat) {
        footStat.innerHTML = info.expectedChildren > 0
          ? `<strong>期望 ${info.expectedChildren.toFixed(1)} 芽</strong>（白${info.expectedByTier.C.toFixed(1)} / 蓝${info.expectedByTier.B.toFixed(1)} / 紫${info.expectedByTier.A.toFixed(1)} / 金${info.expectedByTier.S.toFixed(1)}）`
          : `暂无有效配对（已填 ${info.totalFlowers} 株）`;
      }
      if (!isSpeciesActiveOnIsland(sp) || info.totalFlowers === 0) continue;
      for (const t of ['C', 'B', 'A', 'S']) sumTier[t] += info.expectedByTier[t] || 0;
      if (sp.category === 'planet' && info.expectedByTier.B > 0.05) hasPlanetBlue = true;
      if (sp.category === 'gold' && info.expectedByTier.B > 0.05) hasGoldBlue = true;
    }

    const whitePct = Math.min(100, Math.round((sumTier.C / 10) * 100));
    const bluePct = Math.min(100, Math.round((sumTier.B / 10) * 100));
    const purplePct = Math.min(100, Math.round((sumTier.A / 8) * 100));
    const goldPct = Math.min(100, Math.round((sumTier.S / 6) * 100));

    document.getElementById('island-cap-cards').innerHTML = `
      <div class="cap-card">
        <div class="cap-card-top"><span>⚪ 白品上限 10/日</span><span>~${sumTier.C.toFixed(1)} / 10 芽</span></div>
        <div class="cap-track"><div class="cap-fill" style="width:${whitePct}%;background:#8C857B"></div></div>
        <div class="cap-sub">基础亲本复制共享 10/日（占 ${whitePct}%）</div>
      </div>
      <div class="cap-card cap-B">
        <div class="cap-card-top"><span style="color:var(--sky)">🔵 蓝品上限 10/日</span><span>~${sumTier.B.toFixed(1)} / 10 芽</span></div>
        <div class="cap-track"><div class="cap-fill" style="width:${bluePct}%;background:var(--sky)"></div></div>
        <div class="cap-sub">新色+复制合并计入（占 ${bluePct}%）</div>
      </div>
      <div class="cap-card cap-A">
        <div class="cap-card-top"><span style="color:var(--violet)">🟣 紫品上限 8/日</span><span>~${sumTier.A.toFixed(1)} / 8 芽</span></div>
        <div class="cap-track"><div class="cap-fill" style="width:${purplePct}%;background:var(--violet)"></div></div>
        <div class="cap-sub">新色+复制合并计入（占 ${purplePct}%）</div>
      </div>
      <div class="cap-card cap-S">
        <div class="cap-card-top"><span style="color:var(--amber)">🟡 金品上限 6/日</span><span>~${sumTier.S.toFixed(1)} / 6 芽</span></div>
        <div class="cap-track"><div class="cap-fill" style="width:${goldPct}%;background:var(--amber)"></div></div>
        <div class="cap-sub">最高优先！满额直接取消（占 ${goldPct}%）</div>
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
          <span data-island-stat="${sp.id}">${info.expectedChildren > 0 ? `<strong>期望 ${info.expectedChildren.toFixed(1)} 芽</strong>（白${info.expectedByTier.C.toFixed(1)} / 蓝${info.expectedByTier.B.toFixed(1)} / 紫${info.expectedByTier.A.toFixed(1)} / 金${info.expectedByTier.S.toFixed(1)}）` : `暂无有效配对（已填 ${info.totalFlowers} 株）`}</span>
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
        : `<div class="empty-box"><h3>当前没有正在种的花种</h3><p>切换到「🌱 在种置顶 + 全展开」即可直接给 14 种花填入数量并开启</p></div>`;
    } else if (state.islandView === 'grouped') {
      const groups = [
        { id: 'gold', label: '✨ 五大冲金星海花', items: allReal.filter(s => s.category === 'gold') },
        { id: 'starsea_purple', label: '🌌 其余星海紫花（2 种）', items: allReal.filter(s => s.category === 'starsea_purple') },
        { id: 'planet', label: '🏡 七大星球常驻花（7 种）', items: allReal.filter(s => s.category === 'planet') },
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
                <img class="crop-icon-md" src="${c.icon}" alt="${c.name}" width="30" height="30" loading="lazy" decoding="async" />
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

    if (state.cropGoal === 'exotic' || state.cropGoal === 'both' || (state.cropGoal === 'fruitking' && state.fkRemainderMode === 'exotic')) {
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

    if (state.cropGoal === 'fruitking') {
      subHtml += `
        <div class="ctrl-row" style="margin-top:2px">
          <span class="ctrl-label">🌸 焕彩围花：</span>
          <div class="seg-control seg-wrap" id="seg-fk-aura">
            <button type="button" class="seg-btn ${state.fkAuraMode === 'isolated' ? 'active' : ''}" data-fk-aura="isolated" title="每组独占正交色花（常规 4 朵 / 黄雾 6 朵），0 花共享防锁花">🌸 独立花圈 (防锁花)</button>
            <button type="button" class="seg-btn ${state.fkAuraMode === 'shared' ? 'active' : ''}" data-fk-aura="shared" title="相邻同色组共享中间 2 朵花，更省花紧凑">🌿 共享花带 (省花)</button>
            <button type="button" class="seg-btn ${state.fkAuraMode === 'none' ? 'active' : ''}" data-fk-aura="none" title="不围花，组间空 1 格防跨组锁亲本">🚫 不围花</button>
          </div>
        </div>
        <div class="ctrl-row">
          <span class="ctrl-label">🌾 剩余耕地：</span>
          <div class="seg-control seg-wrap" id="seg-fk-rem">
            <button type="button" class="seg-btn ${state.fkRemainderMode === 'none' ? 'active' : ''}" data-fk-rem="none">留空仅看果王</button>
            <button type="button" class="seg-btn ${state.fkRemainderMode === 'bountiful' ? 'active' : ''}" data-fk-rem="bountiful">余地刷丰硕</button>
            <button type="button" class="seg-btn ${state.fkRemainderMode === 'exotic' ? 'active' : ''}" data-fk-rem="exotic">余地刷奇异</button>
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
    subSlot.querySelectorAll('[data-fk-aura]').forEach(b => {
      b.addEventListener('click', () => { state.fkAuraMode = b.dataset.fkAura; state.cropCheckedRows = {}; renderCropPlanner(); });
    });
    subSlot.querySelectorAll('[data-fk-rem]').forEach(b => {
      b.addEventListener('click', () => { state.fkRemainderMode = b.dataset.fkRem; state.cropCheckedRows = {}; renderCropPlanner(); });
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
        '👆 点击卡片多选，下方逐个填母株数与目标焕彩',
        false,
        state.fkSelectedIds,
        'data-pick-fk'
      );

      // 每种所选果王作物的独立丰硕/奇异母株数与目标焕彩录入卡
      pickHtml += `
        <div class="fk-mothers-panel">
          <div class="crop-picker-head" style="margin-bottom:0">
            <div class="crop-picker-title">👑 各作物母株与目标焕彩（独立 2+1 L 形 / 默认选 ★ 最高价焕彩）</div>
            <span class="panel-note">每对 1丰+1奇 组成 1 组独立果王</span>
          </div>
          <div class="fk-mothers-grid">
            ${state.fkSelectedIds.map(cid => {
              const c = getCrop(cid);
              const cnt = getFkCounts(cid);
              const auraArr = Array.isArray(c.aura) ? c.aura : [];
              const selIdx = state.fkAuraByCrop[cid] !== undefined ? state.fkAuraByCrop[cid] : (auraArr.length ? auraArr.length - 1 : -1);
              const toneColors = (CROP_AURA_SYSTEM && CROP_AURA_SYSTEM.toneColors) || {};
              const auraPills = auraArr.map((a, ai) => {
                const tm = (typeof AURA_TONE_META !== 'undefined' && AURA_TONE_META[a.tone]) || { bg: '#FFF3D6', border: '#E5B952', color: '#9A6300' };
                const six = (typeof SIX_FLOWER_AURA_KEYS !== 'undefined' && SIX_FLOWER_AURA_KEYS.has(`${cid}:${a.name}`)) ? '·6花' : '';
                const isAct = selIdx === ai;
                return `<button type="button" class="fk-aura-pill ${isAct ? 'active' : ''}" data-fk-aura-pick="${cid}:${ai}" style="--tone-bg:${tm.bg};--tone-border:${tm.border};--tone-color:${tm.color}" title="${a.name}（${a.tone}系花 · 售价 ${a.price} 碎钱${six ? ' · 建议 6 朵花' : ''}）"><span class="fk-aura-dot" style="background:${toneColors[a.tone] || tm.border}"></span>${ai === auraArr.length - 1 ? '★' : ''}${a.name}${six}</button>`;
              }).join('');
              const noneAct = selIdx === -1;
              return `
                <div class="fk-mother-card">
                  <div class="fk-mother-head">
                    <span class="fk-mother-crop">
                      <img class="crop-icon-md" src="${c.icon}" alt="${c.name}" width="30" height="30" loading="lazy" decoding="async" />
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
                  ${auraArr.length && state.fkAuraMode !== 'none' ? `
                  <div class="fk-aura-row">
                    <span class="fk-aura-label">焕彩：</span>
                    ${auraPills}
                    <button type="button" class="fk-aura-pill ${noneAct ? 'active' : ''}" data-fk-aura-pick="${cid}:-1">普通</button>
                  </div>` : ''}
                </div>`;
            }).join('')}
          </div>
        </div>`;

      if (state.fkRemainderMode === 'bountiful') {
        const curCrop = getCrop(state.cropSingleId);
        pickHtml += renderCropPickerGrid(
          'picker-bountiful',
          `🏆 选择余地丰硕作物（当前：<strong>${curCrop.name}</strong>）`,
          '👆 剩余耕地自动排纯种丰硕方阵',
          true,
          [state.cropSingleId],
          'data-pick-single'
        );
      } else if (state.fkRemainderMode === 'exotic') {
        const k = parseInt(state.exoticK, 10);
        const sel = state.cropExoticSelected[state.exoticK];
        pickHtml += renderCropPickerGrid(
          'picker-exotic',
          `🌈 选择余地奇异 ${k} 种混种（已选 <strong>${sel.length}/${k}</strong> 种）`,
          '👆 剩余耕地自动排异种奇异阵',
          false,
          sel,
          'data-pick-exotic'
        );
      }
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
    pickSlot.querySelectorAll('[data-fk-aura-pick]').forEach(b => {
      b.addEventListener('click', () => {
        const [cid, idxStr] = b.dataset.fkAuraPick.split(':');
        state.fkAuraByCrop[cid] = parseInt(idxStr, 10);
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
      const auraArr = Array.isArray(c.aura) ? c.aura : [];
      const selIdx = state.fkAuraByCrop[cid] !== undefined ? state.fkAuraByCrop[cid] : (auraArr.length ? auraArr.length - 1 : -1);
      const auraObj = (selIdx >= 0 && auraArr[selIdx]) ? auraArr[selIdx] : null;
      return {
        cropId: cid,
        cropName: c.name,
        days: c.days || 1,
        nBountiful: cnt.b,
        nExotic: cnt.e,
        auraTone: auraObj ? auraObj.tone : 'none',
        auraName: auraObj ? auraObj.name : '',
        auraPrice: auraObj ? auraObj.price : 0,
      };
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
      fkAuraEnabled: state.fkAuraMode !== 'none',
      fkFlowerShare: state.fkAuraMode === 'shared' ? 'shared' : 'isolated',
      fkRemainderMode: state.fkRemainderMode,
    });
    state.currentCropPlan = plan;
    saveLocal();

    const s = plan.summary;
    const totalUnits = s.totalFkUnits || s.totalFkBoxes || 0;
    if (plan.goal === 'fruitking') {
      document.getElementById('crop-kpi-row').innerHTML = `
        <div class="kpi-card ${plan.overCap ? 'c-rose' : 'c-emerald'}">
          <span class="kpi-label">已排耕地（不含花与×）</span>
          <span class="kpi-val ${plan.overCap ? 'rose' : 'emerald'}">${s.totalPlots}/${plan.maxPlots} 格<span class="kpi-sub">${plan.overCap ? `超${s.totalPlots - plan.maxPlots}格` : `余${plan.unusedPlots}格`}</span></span>
        </div>
        <div class="kpi-card c-amber">
          <span class="kpi-label">独立果王组</span>
          <span class="kpi-val amber">${totalUnits} 组<span class="kpi-sub">3格/组 · L形</span></span>
        </div>
        <div class="kpi-card c-violet">
          <span class="kpi-label">精品提质肥</span>
          <span class="kpi-val violet">${s.totalPremium} 袋</span>
        </div>
        <div class="kpi-card c-sky">
          <span class="kpi-label">焕彩围花（不占耕地）</span>
          <span class="kpi-val sky">${s.totalFkFlowers || 0} 朵<span class="kpi-sub">${state.fkAuraMode === 'none' ? '未启用' : (state.fkAuraMode === 'isolated' ? '防锁花' : '共享省花')}</span></span>
        </div>`;
    } else {
      document.getElementById('crop-kpi-row').innerHTML = `
        <div class="kpi-card ${plan.overCap ? 'c-rose' : 'c-emerald'}">
          <span class="kpi-label">已排耕地</span>
          <span class="kpi-val ${plan.overCap ? 'rose' : 'emerald'}">${s.totalPlots}/${plan.maxPlots} 格<span class="kpi-sub">${plan.overCap ? `超${s.totalPlots - plan.maxPlots}格` : `${plan.patches.length}片`}</span></span>
        </div>
        <div class="kpi-card c-amber">
          <span class="kpi-label">满8/8核心</span>
          <span class="kpi-val amber">${s.totalFull8} 格${s.totalNear7 > 0 ? `<span class="kpi-sub">+${s.totalNear7}个7/8</span>` : ''}</span>
        </div>
        <div class="kpi-card c-violet">
          <span class="kpi-label">精品提质肥</span>
          <span class="kpi-val violet">${s.totalPremium} 袋</span>
        </div>
        <div class="kpi-card c-sky">
          <span class="kpi-label">硕果累累肥</span>
          <span class="kpi-val sky">${s.totalBountifulFert} 袋</span>
        </div>`;
    }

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
          if (cell.role === 'blocked') {
            return `
              <td>
                <div class="crop-cell fk-blocked" title="第 4 格请留空并涂「不可种植路面」，严禁种花或防杂交花苞占位"
                     data-cp="${pi}" data-r="${rIdx}" data-c="${cIdx}">
                  <span class="fk-blocked-x">×</span>
                  <span class="crop-cell-sub">不可种</span>
                </div>
              </td>`;
          }
          if (cell.role === 'flower') {
            const tm = (typeof AURA_TONE_META !== 'undefined' && AURA_TONE_META[cell.tone]) || { emoji: '🌸', bg: '#FFF2F6', border: '#F5B5C6', color: '#C74265', short: '围花', flowers: '不需浇水' };
            return `
              <td>
                <div class="crop-cell fk-flower" title="${tm.flowers}"
                     style="background:${tm.bg};border-color:${tm.border};color:${tm.color}"
                     data-cp="${pi}" data-r="${rIdx}" data-c="${cIdx}">
                  <span class="fk-flower-ico">${tm.emoji}</span>
                  <span class="crop-cell-sub">${tm.short}</span>
                </div>
              </td>`;
          }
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
                <img class="crop-cell-icon" src="${crop.icon}" alt="${crop.name}" width="32" height="32" loading="lazy" decoding="async" />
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
        return `<span class="crop-stat-chip"><img class="crop-icon-sm" src="${c.icon}" alt="${c.name}" width="20" height="20" loading="lazy" decoding="async" />${c.name} <strong>${info.total}</strong>（精${info.premium}/硕${info.bountiful}）</span>`;
      }).join('') + (p.flowerCount > 0 ? `<span class="crop-stat-chip">🌸 围花 <strong>${p.flowerCount}</strong> 朵（不占耕地）</span>` : '') + (p.blockedCount > 0 ? `<span class="crop-stat-chip">× 不可种路面 <strong>${p.blockedCount}</strong> 格</span>` : '');

      let insp = p.mode === 'fruitking'
        ? '👆 <strong>「丰 / 奇」=成熟母株（不摘）</strong> ｜ <strong>「精」=普通苗撒精品提质肥</strong> ｜ <strong>「×」=涂不可种植路面</strong>；点击格子看详情'
        : '👆 紫标 <strong>「精」=精品提质肥</strong> ｜ 蓝标 <strong>「硕」=硕果累累肥</strong>；点击格子看邻域详情，点击行号逐行打勾';
      if (sel && p.grid[sel.r] && p.grid[sel.r][sel.c]) {
        const cell = p.grid[sel.r][sel.c];
        const coord = `${colLabel(sel.c)}${sel.r + 1}`;
        if (cell.role === 'blocked') {
          insp = `📍 <strong>${coord} · 不可种植路面（第 4 格）</strong>：请留空并涂不可种植路面，严禁种花或防杂交花苞占位（果王 06:00 合体占 2×2）`;
        } else if (cell.role === 'flower') {
          insp = `📍 <strong>${coord} · 焕彩围花（${cell.flowerLabel}）</strong>：推荐 ${cell.flowersHint}｜不占耕地、不需浇水、只看颜色不看品质`;
        } else {
          const crop = getCrop(cell.cropId);
          const m = ev.meta[sel.r][sel.c];
          if (p.mode === 'fruitking') {
            if (cell.role === 'seedling') insp = `📍 <strong>${coord} · ${crop.name}</strong>：普通幼苗（撒精品提质肥并浇水，严禁速生肥）`;
            else insp = `📍 <strong>${coord} · ${crop.name}</strong>：已成熟果王母株（保持不摘可跨日复用）`;
          } else {
            insp = `📍 <strong>${coord} · ${crop.name}</strong>：8 邻域同类 <strong>${m.same}</strong> / 异类 <strong>${m.diff}</strong>（含 <strong>${m.diffKindCount}</strong> 种异类）｜ 推荐：<strong>${m.fert === 'premium' ? '精品提质肥' : '硕果累累肥'}</strong>`;
          }
        }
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
            <div class="grid-scroll-hint hidden" aria-hidden="true">↔ 左右滑动查看完整排阵</div>
            <div class="grid-scroll-wrap" tabindex="0" role="region" aria-label="农田排阵蓝图网格">
              <div class="grid-scroll-inner">
                <table class="grid-table">
                  <thead>${colHeads}</thead>
                  <tbody>${bodyRows}</tbody>
                </table>
              </div>
            </div>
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
    updateMobileSummaryBars();
    requestAnimationFrame(syncScrollHints);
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
    document.getElementById('crop-ref-tbody').innerHTML = filtered.map(c => {
      const p = c.price || {};
      const seedCls = c.seedSource === '友邻事件' ? 'seed-friend' : (c.seedSource === '格连商店' ? 'seed-shop' : 'seed-isle');
      const auraTxt = (p.auraMin != null && p.auraMax != null)
        ? (p.auraMin === p.auraMax ? `${p.auraMin}` : `${p.auraMin}~${p.auraMax}`) : '—';
      return `
      <tr>
        <td data-label="作物"><span style="display:inline-flex;align-items:center;gap:8px;font-weight:800"><img class="crop-icon-table" src="${c.icon}" alt="${c.name}" width="26" height="26" loading="lazy" decoding="async" />${c.name}</span></td>
        <td data-label="熟期与茬数"><span class="${c.days === 1 ? 'badge-d1' : 'badge-d2'}">${c.days} 天熟 · ${c.harvests} 茬</span></td>
        <td data-label="植株分类">${c.type}株</td>
        <td data-label="菜谱颜色"><strong>${c.colorGroup}</strong></td>
        <td data-label="种子来源"><span class="seed-badge ${seedCls}">${c.seedSource || '—'}</span>${c.seedNote ? `<span class="seed-note">${c.seedNote.replace(' · ', '<br>')}</span>` : ''}</td>
        <td data-label="单颗基础售价"><span class="price-cell"><em>普通</em><b>${p.normal != null ? p.normal : '—'}</b><em>果王</em><b class="p-king">${p.king != null ? p.king : '—'}</b><em>焕彩</em><b class="p-aura">${auraTxt}</b></span></td>
        <td data-label="核心菜谱刚需" style="color:var(--text-sub);font-size:12.5px">${c.recipes}</td>
      </tr>`; }).join('');
    renderCropAuraTable(filtered);
  }

  function renderCropAuraTable(list) {
    const sys = CROP_AURA_SYSTEM;
    const tbody = document.getElementById('crop-aura-tbody');
    if (!tbody) return;
    const toneColors = (sys && sys.toneColors) || {};
    const toneNames = (sys && sys.toneNames) || {};
    const ruleEl = document.getElementById('crop-aura-rule');
    if (ruleEl && sys) {
      ruleEl.innerHTML = `${sys.unlock ? `<b>${sys.unlock}</b> · ` : ''}${sys.rule || ''}${sys.example ? `<span class="aura-example">🌰 示例：${sys.example}</span>` : ''}`;
    }
    const legendEl = document.getElementById('crop-aura-legend');
    if (legendEl && sys) {
      legendEl.innerHTML = Object.keys(toneNames).map(tone => `
        <span class="aura-tone-chip"><i style="background:${toneColors[tone] || '#999'}"></i><b>${tone}系</b><span>${toneNames[tone].join(' / ')}</span></span>`).join('');
    }
    tbody.innerHTML = (list || []).map(c => {
      const cells = (c.aura || []).map((a, i) => {
        const col = toneColors[a.tone] || '#999';
        return `<td data-label="焕彩 ${i + 1}${i === 3 ? ' ★' : ''}">
          <span class="aura-cell${i === 3 ? ' top' : ''}" style="--aura-col:${col}">
            <b>${a.name}</b><em>${a.tone}系</em><i>${a.price}</i>
          </span></td>`;
      }).join('');
      return `<tr>
        <td data-label="作物"><span style="display:inline-flex;align-items:center;gap:8px;font-weight:800"><img class="crop-icon-table" src="${c.icon}" alt="${c.name}" width="26" height="26" loading="lazy" decoding="async" />${c.name}</span></td>
        ${cells}
      </tr>`;
    }).join('');
  }

  // ==================== TAB 3：菜谱攻略 · 背包素材库存 · 缺料推荐种田 ====================

  function getBag(cropId) {
    if (!state.bagCrops[cropId]) state.bagCrops[cropId] = { n: 0, p: 0, g: 0 };
    return state.bagCrops[cropId];
  }

  function getBagQty(cropId, quality) {
    const b = getBag(cropId);
    if (quality === 'gold') return b.g || 0;
    if (quality === 'purple') return b.p || 0;
    return b.n || 0;
  }

  function qualityShortLabel(q) {
    if (q === 'gold') return '金';
    if (q === 'purple') return '紫';
    return '普';
  }

  function evaluateRecipeAgainstBag(recipe) {
    // 合并相同 (name, quality) 食材槽，如 稻米+稻米 -> 需 2 份
    const grouped = [];
    const idxMap = {};
    for (const ing of (recipe.ingredients || [])) {
      const k = `${ing.name}:${ing.quality}`;
      if (idxMap[k] !== undefined) {
        grouped[idxMap[k]].qty++;
      } else {
        idxMap[k] = grouped.length;
        grouped.push({ name: ing.name, quality: ing.quality, qty: 1 });
      }
    }

    let hasFarmIngs = false;
    let missingFarmSlots = 0;
    const slotResults = grouped.map(slot => {
      const grp = INGREDIENT_GROUPS[slot.name] || { crops: [], others: [] };
      const crops = grp.crops || [];
      const others = (slot.quality !== 'normal' && grp.purpleOnlyCrops) ? [] : (grp.others || []);
      const isFarmable = crops.length > 0 && slot.name !== '素菜/荤菜';

      if (!isFarmable) {
        return { ...slot, crops, others, grp, isFarmable: false, satisfied: true, totalStock: 0 };
      }

      hasFarmIngs = true;
      let totalStock = 0;
      for (const cid of crops) totalStock += getBagQty(cid, slot.quality);
      const satisfied = totalStock >= slot.qty;
      if (!satisfied) missingFarmSlots++;
      return { ...slot, crops, others, grp, isFarmable: true, satisfied, totalStock };
    });

    return {
      hasFarmIngs,
      missingFarmSlots,
      allFarmReady: missingFarmSlots === 0,
      slotResults,
    };
  }

  function updateBagSummaryPill() {
    let totalN = 0, totalP = 0, totalG = 0, kinds = 0;
    for (const c of CROP_LIST) {
      const b = getBag(c.id);
      const sum = (b.n || 0) + (b.p || 0) + (b.g || 0);
      if (sum > 0) kinds++;
      totalN += b.n || 0;
      totalP += b.p || 0;
      totalG += b.g || 0;
    }
    const pinnedCount = (state.pinnedRecipeIds || []).length;
    const dock = document.getElementById('recipe-dock-summary');
    if (dock) {
      dock.textContent = `🎒 背包已录 ${kinds}/${CROP_LIST.length} 种（普${totalN}·紫${totalP}·金${totalG}）｜ ⭐ 备菜 ${pinnedCount} 道`;
    }
  }

  function renderBagInventoryGrid() {
    const grid = document.getElementById('bag-crops-grid');
    updateBagSummaryPill();
    if (!state.bagDrawerOpen) return;

    grid.innerHTML = CROP_LIST.map(c => {
      const b = getBag(c.id);
      const hasStock = (b.n || 0) + (b.p || 0) + (b.g || 0) > 0;
      return `
        <div class="bag-crop-card ${hasStock ? 'has-stock' : ''}" data-bag-card="${c.id}">
          <div class="bag-crop-head">
            <span class="bag-crop-name">
              <img class="crop-icon-sm" src="${c.icon}" alt="${c.name}" width="20" height="20" loading="lazy" decoding="async" />
              <span>${c.name}</span>
            </span>
            <span class="${c.days === 1 ? 'badge-d1' : 'badge-d2'}" style="font-size:10px;padding:1px 6px">${c.days}天</span>
          </div>
          <div class="bag-tier-row">
            <label class="bag-tier-box t-normal" title="${c.name}普通品质库存">
              <span class="bag-tier-lbl">普通</span>
              <input type="text" inputmode="numeric" class="bag-tier-inp" value="${b.n || 0}" data-bag-inp="${c.id}:n" />
            </label>
            <label class="bag-tier-box t-purple" title="${c.name}紫品质（丰硕/奇异）库存">
              <span class="bag-tier-lbl">🟣紫</span>
              <input type="text" inputmode="numeric" class="bag-tier-inp" value="${b.p || 0}" data-bag-inp="${c.id}:p" />
            </label>
            <label class="bag-tier-box t-gold" title="${c.name}金品质（梦幻果王）库存">
              <span class="bag-tier-lbl">🟡金</span>
              <input type="text" inputmode="numeric" class="bag-tier-inp" value="${b.g || 0}" data-bag-inp="${c.id}:g" />
            </label>
          </div>
        </div>`;
    }).join('');

    grid.querySelectorAll('input[data-bag-inp]').forEach(inp => {
      inp.addEventListener('focus', () => inp.select());
      inp.addEventListener('input', () => {
        const [cid, tier] = inp.dataset.bagInp.split(':');
        const clean = inp.value.replace(/[^\d]/g, '');
        if (inp.value !== clean) inp.value = clean;
        const val = clean === '' ? 0 : Math.min(999, parseInt(clean, 10));
        const b = getBag(cid);
        b[tier] = val;
        const card = grid.querySelector(`[data-bag-card="${cid}"]`);
        if (card) card.classList.toggle('has-stock', (b.n || 0) + (b.p || 0) + (b.g || 0) > 0);
        saveLocal();
        updateBagSummaryPill();
        renderRecipeGapAndRecommendations();
        renderRecipesGridOnly();
      });
      inp.addEventListener('blur', () => {
        const [cid, tier] = inp.dataset.bagInp.split(':');
        inp.value = String(getBag(cid)[tier] || 0);
      });
    });
  }

  function computeCropShortages() {
    const pinnedSet = new Set(state.pinnedRecipeIds || []);
    const pinnedRecipes = RECIPE_LIST.filter(r => pinnedSet.has(r.id));
    const isPinnedMode = pinnedRecipes.length > 0;

    // shortage entries: key = `${cropId}:${quality}` -> { cropId, quality, need, have, deficit, recipes: Set }
    const map = {};
    const addNeed = (cid, q, amount, rName) => {
      const k = `${cid}:${q}`;
      if (!map[k]) {
        map[k] = { cropId: cid, quality: q, need: 0, have: getBagQty(cid, q), deficit: 0, recipes: new Set() };
      }
      map[k].need += amount;
      if (rName) map[k].recipes.add(rName);
    };

    if (isPinnedMode) {
      // 模式 A：按玩家勾选的 ⭐ 备菜清单精确核算总缺口
      const catDemands = {}; // `${slotName}:${quality}` -> { crops, qty, recipes }
      for (const r of pinnedRecipes) {
        const ev = evaluateRecipeAgainstBag(r);
        for (const s of ev.slotResults) {
          if (!s.isFarmable) continue;
          if (s.crops.length === 1) {
            addNeed(s.crops[0], s.quality, s.qty, r.name);
          } else {
            const ck = `${s.name}:${s.quality}`;
            if (!catDemands[ck]) catDemands[ck] = { name: s.name, quality: s.quality, crops: s.crops, qty: 0, recipes: new Set() };
            catDemands[ck].qty += s.qty;
            catDemands[ck].recipes.add(r.name);
          }
        }
      }
      // 泛类槽先扣除该类可用作物总库存，不足部分按「1天熟优先」折算到代表作物
      for (const cd of Object.values(catDemands)) {
        let poolHave = 0;
        for (const cid of cd.crops) poolHave += getBagQty(cid, cd.quality);
        if (poolHave < cd.qty) {
          const sortedCrops = cd.crops.slice().sort((a, b) => getCrop(a).days - getCrop(b).days);
          const pick = sortedCrops[0];
          const k = `${pick}:${cd.quality}`;
          if (!map[k]) {
            map[k] = { cropId: pick, quality: cd.quality, need: 0, have: getBagQty(pick, cd.quality), deficit: 0, recipes: new Set() };
          }
          map[k].need += (cd.qty - poolHave);
          for (const rn of cd.recipes) map[k].recipes.add(`${rn}(${cd.name})`);
        }
      }
      for (const entry of Object.values(map)) {
        entry.deficit = Math.max(0, entry.need - entry.have);
      }
    } else {
      // 模式 B：未勾选清单时，自动统计全菜谱对 17 种作物「紫品质」刚需，标出当前紫库存为 0 的缺口！
      const purpleUse = {};
      for (const r of RECIPE_LIST) {
        if (r.level === 'assorted' || r.level === 'feast') continue;
        for (const ing of (r.ingredients || [])) {
          if (ing.quality !== 'purple') continue;
          const grp = INGREDIENT_GROUPS[ing.name];
          if (!grp || !grp.crops || grp.crops.length === 0) continue;
          // 优先统计专属或 1~2 种窄口径紫色刚需（以及谷物）
          const targets = grp.crops.length <= 3 ? grp.crops : [];
          for (const cid of targets) {
            if (!purpleUse[cid]) purpleUse[cid] = new Set();
            purpleUse[cid].add(r.name);
          }
        }
      }
      for (const c of CROP_LIST) {
        const haveP = getBagQty(c.id, 'purple');
        const usedBy = purpleUse[c.id] || new Set();
        if (haveP === 0 && usedBy.size > 0) {
          map[`${c.id}:purple`] = {
            cropId: c.id,
            quality: 'purple',
            need: Math.min(5, usedBy.size),
            have: 0,
            deficit: Math.min(5, usedBy.size),
            recipes: usedBy,
          };
        }
      }
    }

    const list = Object.values(map).filter(x => x.deficit > 0);
    const qWeight = { gold: 3, purple: 2, normal: 1 };
    list.sort((a, b) => (qWeight[b.quality] - qWeight[a.quality]) || (b.recipes.size - a.recipes.size) || (b.deficit - a.deficit));

    return { isPinnedMode, pinnedCount: pinnedRecipes.length, shortages: list };
  }

  function applyFarmRecommendation(rec) {
    state.cropGoal = rec.goal;
    if (rec.singleId) state.cropSingleId = rec.singleId;
    if (rec.exoticK && rec.exoticIds) {
      state.exoticK = String(rec.exoticK);
      state.cropExoticSelected[state.exoticK] = rec.exoticIds.slice(0, Number(rec.exoticK));
    }
    if (rec.fkIds && rec.fkIds.length) {
      state.fkSelectedIds = rec.fkIds.slice();
      for (const cid of state.fkSelectedIds) getFkCounts(cid);
    }
    state.cropCheckedRows = {};
    state.cropSelectedCell = {};
    saveLocal();
    switchTab('crops');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    showToast(`✅ 已一键套用「${rec.title}」到农田排阵！`);
  }

  function renderRecipeGapAndRecommendations() {
    const slot = document.getElementById('recipe-gap-panel');
    const { isPinnedMode, pinnedCount, shortages } = computeCropShortages();

    const goldMissing = shortages.filter(x => x.quality === 'gold');
    const purpleMissing = shortages.filter(x => x.quality === 'purple');
    const normalMissing = shortages.filter(x => x.quality === 'normal');

    if (shortages.length === 0) {
      slot.innerHTML = `
        <div class="info-banner" style="margin-bottom:0">
          ✅ ${isPinnedMode
            ? `你勾选的 <strong>${pinnedCount} 道备菜清单</strong>所需农田作物素材已全部满足！可直接进游戏开煮，或再勾选 9 级金菜 / 紫菜规划下一轮种植。`
            : `当前背包 ${CROP_LIST.length} 种作物的紫色高频菜谱素材已基本备齐！你可以勾选下方具体想做的菜（⭐ 加入备菜清单）进行精准缺料核算。`}
        </div>`;
      return;
    }

    const summaryText = isPinnedMode
      ? `已选 <strong>${pinnedCount} 道备菜清单</strong> ｜ 共检出 <strong>${shortages.length} 项作物缺口</strong>（🟡缺金 ${goldMissing.length} · 🟣缺紫 ${purpleMissing.length} · 🟢缺普 ${normalMissing.length}）`
      : `当前未选备菜清单，已自动扫描全菜谱高频紫菜缺口：背包有 <strong>${purpleMissing.length} 种</strong>紫色刚需作物库存为 0（按关联紫菜数排序）`;

    const chipsHtml = shortages.slice(0, 16).map(item => {
      const c = getCrop(item.cropId);
      const qTxt = item.quality === 'gold' ? '缺金(果王)' : (item.quality === 'purple' ? '缺紫(丰/奇)' : '缺普通');
      const rSample = Array.from(item.recipes).slice(0, 2).join('、') + (item.recipes.size > 2 ? ` 等${item.recipes.size}道` : '');
      return `
        <span class="gap-chip q-${item.quality}" title="关联菜谱：${Array.from(item.recipes).join('、')}">
          <img class="crop-icon-sm" src="${c.icon}" alt="${c.name}" width="20" height="20" loading="lazy" decoding="async" />
          <span>${c.name}</span>
          <strong>${qTxt} ×${item.deficit}</strong>
          <span style="font-size:10.5px;opacity:0.78">(${rSample})</span>
        </span>`;
    }).join('');

    // 生成智能农田推荐方案（可直接一键套用到 Tab 1！）
    const recs = [];

    if (goldMissing.length > 0) {
      const fkIds = goldMissing.map(x => x.cropId).slice(0, 6);
      const lackMotherNames = fkIds.filter(cid => getBagQty(cid, 'purple') < 2).map(cid => getCrop(cid).name);
      recs.push({
        cls: 'rec-gold',
        title: `👑 梦幻果王专项冲击（${fkIds.length} 种金食材）`,
        badge: '冲 9 级金菜首选',
        desc: `清单缺 ${fkIds.map(id => getCrop(id).name).join('、')} 的金色果王食材。一键切入「多作物梦幻果王」按各自已有的丰硕+奇异母株排满 2×2 框！` +
          (lackMotherNames.length ? ` （提示：${lackMotherNames.slice(0, 4).join('、')} 紫库存较少，若还没攒齐 1丰+1奇母株，建议先用下方方案刷紫母株）` : ''),
        cropIds: fkIds,
        actionLabel: '👑 一键套用到「冲击梦幻果王」→',
        btnCls: 'btn-coral',
        payload: { title: '多作物梦幻果王', goal: 'fruitking', fkIds },
      });
    }

    // 收集所有急需刷紫的作物（含缺紫的，以及缺金但尚未凑齐紫母株的）
    const purplePoolIds = [];
    for (const x of purpleMissing) {
      if (!purplePoolIds.includes(x.cropId)) purplePoolIds.push(x.cropId);
    }
    for (const x of goldMissing) {
      if (getBagQty(x.cropId, 'purple') < 2 && !purplePoolIds.includes(x.cropId)) purplePoolIds.push(x.cropId);
    }

    if (purplePoolIds.length >= 4) {
      const topSingle = purplePoolIds[0];
      const allDay1 = purplePoolIds.every(id => getCrop(id).days === 1);
      let k = 9;
      if (allDay1 && purplePoolIds.length <= 5) k = 5;
      else if (purplePoolIds.length <= 5) k = 4;
      // 补足到 k 种（若缺 6~8 种则补进其余高频 2 天熟紫作物凑满 9 色 3×3 天花板！）
      const exoticIds = purplePoolIds.slice(0, k);
      const fallbackOrder = ['potato', 'pineapple', 'melon', 'carrot', 'cucumber', 'cabbage', 'strawberry', 'eggplant', 'tomato', 'blueberry', 'wheat', 'rice', 'chili', 'garlic', 'dragonfruit', 'corn'];
      for (const fid of fallbackOrder) {
        if (exoticIds.length >= k) break;
        if (!exoticIds.includes(fid)) exoticIds.push(fid);
      }

      recs.push({
        cls: 'rec-both',
        title: `⚖️ 丰硕 + ${k} 色奇异双区齐刷（缺多种紫菜最优解）`,
        badge: '综合紫产最高',
        desc: `当前缺 ${purplePoolIds.length} 种紫色作物：推荐把需求最高的「<strong>${getCrop(topSingle).name}</strong>」单开纯种丰硕片，其余片铺「<strong>${k} 色零同类奇异阵</strong>」同步补齐多品种紫品质（内圈精品提质肥 + 外圈硕果肥，严禁速生肥！）。`,
        cropIds: exoticIds,
        actionLabel: `⚖️ 一键套用「丰硕 + ${k}色奇异」→`,
        btnCls: 'btn-emerald',
        payload: { title: `丰硕(${getCrop(topSingle).name}) + ${k}色奇异`, goal: 'both', singleId: topSingle, exoticK: k, exoticIds },
      });

      recs.push({
        cls: 'rec-purple',
        title: `🌈 全场 ${k} 色奇异混种阵（广撒网补齐紫图鉴/菜谱）`,
        badge: '多品种同时出紫',
        desc: `把 ${state.cropMaxPlots} 格全铺成 ${k} 色零同类混种（优先覆盖最缺的 ${purplePoolIds.slice(0, k).map(id => getCrop(id).name).join('、')}），每茬同时刷多种紫菜紫果！`,
        cropIds: exoticIds,
        actionLabel: `🌈 一键套用「${k}色奇异混种」→`,
        btnCls: 'btn-soft-emerald',
        payload: { title: `${k}色奇异混种`, goal: 'exotic', exoticK: k, exoticIds },
      });
    } else if (purplePoolIds.length >= 1) {
      const topSingle = purplePoolIds[0];
      recs.push({
        cls: 'rec-purple',
        title: `🏆 纯种丰硕定点冲紫：主攻「${getCrop(topSingle).name}」`,
        badge: '单品出紫最快',
        desc: `目前仅集中缺 ${purplePoolIds.map(id => getCrop(id).name).join('、')} 的紫色素材，单开纯种丰硕紧密连片（内圈 7/8～8/8 撒精品提质肥）定向出紫效率最高！`,
        cropIds: purplePoolIds,
        actionLabel: `🏆 一键套用「纯种丰硕 · ${getCrop(topSingle).name}」→`,
        btnCls: 'btn-emerald',
        payload: { title: `纯种丰硕 · ${getCrop(topSingle).name}`, goal: 'bountiful', singleId: topSingle },
      });
    } else if (normalMissing.length > 0) {
      const topNorm = normalMissing[0].cropId;
      recs.push({
        cls: 'rec-purple',
        title: `🌾 普通基础作物增产补库：优先种「${getCrop(topNorm).name}」`,
        badge: '全撒硕果肥即可',
        desc: `当前仅缺普通品质作物（${normalMissing.slice(0, 6).map(x => getCrop(x.cropId).name).join('、')}），无需消耗精品提质肥，种下后统一撒硕果累累肥快速补库存！`,
        cropIds: normalMissing.map(x => x.cropId).slice(0, 6),
        actionLabel: `🌾 一键套用到农田补种「${getCrop(topNorm).name}」→`,
        btnCls: 'btn-emerald',
        payload: { title: `补种 ${getCrop(topNorm).name}`, goal: 'bountiful', singleId: topNorm },
      });
    }

    slot.innerHTML = `
      <div class="gap-summary-bar">
        <span>📊 ${summaryText}</span>
        <span class="panel-note">点击下方方案按钮可直接跳转并填好「农田排阵」</span>
      </div>
      <div class="gap-chips-wrap">${chipsHtml}</div>
      <div class="farm-rec-grid">
        ${recs.map((rec, idx) => `
          <div class="farm-rec-card ${rec.cls}">
            <div class="farm-rec-title">
              <span>${rec.title}</span>
              <span class="meta-pill" style="font-size:11px">${rec.badge}</span>
            </div>
            <div class="farm-rec-desc">${rec.desc}</div>
            <div class="farm-rec-crops">
              ${rec.cropIds.map(cid => {
                const c = getCrop(cid);
                return `<span class="usable-crop-pill"><img class="crop-icon-sm" style="width:16px;height:16px" src="${c.icon}" alt="${c.name}" width="16" height="16" loading="lazy" decoding="async" />${c.name}</span>`;
              }).join('')}
            </div>
            <div class="farm-rec-actions">
              <button type="button" class="btn ${rec.btnCls} btn-sm" data-apply-rec="${idx}">${rec.actionLabel}</button>
            </div>
          </div>`).join('')}
      </div>`;

    slot.querySelectorAll('[data-apply-rec]').forEach(btn => {
      btn.addEventListener('click', () => {
        const rec = recs[parseInt(btn.dataset.applyRec, 10)];
        if (rec) applyFarmRecommendation(rec.payload);
      });
    });
  }

  function matchesRecipeFilters(recipe, evalRes) {
    if (state.recipeDishTypeFilter !== 'all' && recipe.dishType !== state.recipeDishTypeFilter) return false;
    const lv = state.recipeLevelFilter;
    if (lv === 'simple' && !(typeof recipe.level === 'number' && recipe.level <= 4)) return false;
    if (lv === 'sign' && !(typeof recipe.level === 'number' && recipe.level >= 5 && recipe.level <= 7)) return false;
    if (lv === 'banquet' && !(typeof recipe.level === 'number' && recipe.level >= 8 && recipe.level <= 9)) return false;
    if (lv === 'secret' && recipe.level !== 'secret') return false;
    if (lv === 'feast' && recipe.level !== 'feast') return false;
    if (lv === 'assorted' && recipe.level !== 'assorted') return false;

    if (state.recipeQualityFilter !== 'all' && recipe.quality !== state.recipeQualityFilter) return false;
    if (state.recipeBuffFilter !== 'all' && recipe.buffType !== state.recipeBuffFilter) return false;

    const isPinned = (state.pinnedRecipeIds || []).includes(recipe.id);
    if (state.recipeStatusFilter === 'ready' && !(evalRes.hasFarmIngs && evalRes.allFarmReady)) return false;
    if (state.recipeStatusFilter === 'missing' && !(evalRes.hasFarmIngs && !evalRes.allFarmReady)) return false;
    if (state.recipeStatusFilter === 'pinned' && !isPinned) return false;

    const q = (state.recipeSearch || '').trim().toLowerCase();
    if (q) {
      const hay = [
        recipe.name,
        recipe.dishType || '',
        recipe.meatType || '',
        recipe.levelLabel,
        recipe.tool,
        recipe.buff,
        recipe.buffValue || '',
        recipe.source,
        recipe.note,
        ...(recipe.ingredients || []).map(i => {
          const grp = INGREDIENT_GROUPS[i.name];
          const cropNames = grp ? (grp.crops || []).map(cid => getCrop(cid).name).join(' ') : '';
          const otherNames = grp ? (grp.others || []).join(' ') : '';
          return `${i.name} ${cropNames} ${otherNames}`;
        }),
      ].join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  }

  function renderRecipesGridOnly() {
    document.getElementById('recipe-tips-strip').innerHTML = RECIPE_TIPS.map(t => `<div class="crop-tip-item">🍳 ${t}</div>`).join('');
    const tipsCount = document.getElementById('recipe-tips-count');
    if (tipsCount) tipsCount.textContent = RECIPE_TIPS.length ? `(${RECIPE_TIPS.length})` : '';
    document.querySelectorAll('#seg-recipe-dishtype .seg-btn').forEach(b => b.classList.toggle('active', b.dataset.val === state.recipeDishTypeFilter));
    document.querySelectorAll('#seg-recipe-level .seg-btn').forEach(b => b.classList.toggle('active', b.dataset.val === state.recipeLevelFilter));
    document.querySelectorAll('#seg-recipe-quality .seg-btn').forEach(b => b.classList.toggle('active', b.dataset.val === state.recipeQualityFilter));
    document.querySelectorAll('#seg-recipe-status .seg-btn').forEach(b => b.classList.toggle('active', b.dataset.val === state.recipeStatusFilter));
    document.getElementById('sel-recipe-buff').value = state.recipeBuffFilter;
    syncWorkbenchUI();

    const pinnedSet = new Set(state.pinnedRecipeIds || []);
    const matched = [];
    for (const r of RECIPE_LIST) {
      const ev = evaluateRecipeAgainstBag(r);
      if (matchesRecipeFilters(r, ev)) matched.push({ r, ev });
    }

    document.getElementById('recipe-count-badge').textContent = `${matched.length} / ${RECIPE_LIST.length}`;
    const grid = document.getElementById('recipes-grid');
    if (matched.length === 0) {
      grid.innerHTML = `<div class="empty-box" style="grid-column:1/-1"><h3>🍳 没有符合筛选条件的菜谱</h3><p>试试清空搜索词或切换上方等级/状态筛选条件</p></div>`;
      return;
    }

    grid.innerHTML = matched.map(({ r, ev }) => {
      const isPinned = pinnedSet.has(r.id);
      const qLabel = r.quality === 'gold' ? '🟡 金菜' : (r.quality === 'purple' ? '🟣 紫菜' : '普通');
      const meatCls = r.meatType === '素菜' ? 'veg' : (r.meatType === '荤菜' ? 'meat' : (r.meatType === '荤素' ? 'mix' : ''));

      const ingsHtml = ev.slotResults.length > 0 ? ev.slotResults.map(s => {
        const qTag = s.quality === 'gold' ? '【金】' : (s.quality === 'purple' ? '【紫】' : '');
        const qtyTag = s.qty > 1 ? ` ×${s.qty}` : '';
        let statusHtml = '<span class="ing-status-nonfarm">钓鱼/采集/商店</span>';
        if (s.isFarmable) {
          statusHtml = s.satisfied
            ? `<span class="ing-status-ok">✅ 背包已有 ${s.totalStock}</span>`
            : `<span class="ing-status-miss">⚠️ 缺 ${s.qty - s.totalStock}（有${s.totalStock}）</span>`;
        }

        // 展开每格全部可用具体食材（农田作物带真实裁剪图标 + 背包数量；非农田项带文字徽章）
        const cropPills = (s.crops || []).map(cid => {
          const c = getCrop(cid);
          const have = getBagQty(cid, s.quality);
          const cls = s.isFarmable ? (have >= s.qty ? 'has-it' : (have > 0 ? '' : 'lack-it')) : '';
          return `<span class="usable-crop-pill ${cls}"><img class="crop-icon-sm" style="width:16px;height:16px" src="${c.icon}" alt="${c.name}" width="16" height="16" loading="lazy" decoding="async" />${c.name}${s.isFarmable ? `(${qualityShortLabel(s.quality)}:${have})` : ''}</span>`;
        }).join('');
        const otherPills = (s.others || []).map(o => `<span class="usable-other-pill">${o}</span>`).join('');
        const purpleWarn = (s.quality !== 'normal' && s.grp && s.grp.purpleOnlyCrops && (s.grp.others || []).length > 0)
          ? `<span style="font-size:10px;color:var(--violet);font-weight:700">※仅地里作物可变${qualityShortLabel(s.quality)}，果树不可</span>` : '';

        return `
          <div class="ing-slot-box iq-${s.quality}">
            <div class="ing-slot-top">
              <span>${s.name}${qTag}${qtyTag}</span>
              ${statusHtml}
            </div>
            <div class="ing-usable-row">${cropPills}${otherPills}${purpleWarn}</div>
          </div>`;
      }).join('') : `<div class="ing-slot-box"><div class="ing-slot-top"><span>${r.note || '大宴席系列菜谱'}</span></div></div>`;

      return `
        <article class="recipe-card rq-${r.quality} ${isPinned ? 'is-pinned' : ''}">
          <div class="recipe-card-head">
            <div class="recipe-title-col">
              <div class="recipe-title-row">
                <span class="recipe-name">${r.name}</span>
                <span class="q-badge q-${r.quality}">${qLabel}</span>
                ${r.dishType ? `<span class="meta-pill" style="font-size:10.5px;padding:1px 7px;background:var(--coral-soft);color:var(--coral)">${r.dishType}</span>` : ''}
                ${r.meatType ? `<span class="meta-pill meat-pill meat-${meatCls}" title="菜肴荤素类型（决定部分菜品分类）">${r.meatType}</span>` : ''}
                <span class="meta-pill" style="font-size:10.5px;padding:1px 7px">${r.levelLabel}</span>
              </div>
              <div class="recipe-meta-row">
                <span>🍳 ${r.tool}</span>
                ${r.stamina > 0 ? `<span class="stamina-badge">⚡ +${r.stamina} 力气</span>` : ''}
                ${r.buff ? `<span class="buff-badge">✨ ${r.buff}${r.buffValue ? ` · ${r.buffValue}` : ''}</span>` : ''}
                ${r.source ? `<span class="meta-pill" style="font-size:10.5px;padding:1px 7px">🎁 ${r.source}</span>` : ''}
              </div>
            </div>
            <button type="button" class="pin-btn ${isPinned ? 'pinned' : ''}" data-pin-recipe="${r.id}">
              ${isPinned ? '★ 已备菜' : '☆ 备菜'}
            </button>
          </div>
          <div class="recipe-ings-list">${ingsHtml}</div>
          ${r.note && ev.slotResults.length > 0 ? `<div class="recipe-note-foot">💡 ${r.note}</div>` : ''}
        </article>`;
    }).join('');

    grid.querySelectorAll('[data-pin-recipe]').forEach(btn => {
      btn.addEventListener('click', () => {
        const rid = btn.dataset.pinRecipe;
        if (!state.pinnedRecipeIds) state.pinnedRecipeIds = [];
        const idx = state.pinnedRecipeIds.indexOf(rid);
        if (idx >= 0) state.pinnedRecipeIds.splice(idx, 1);
        else state.pinnedRecipeIds.push(rid);
        saveLocal();
        updateBagSummaryPill();
        renderRecipeGapAndRecommendations();
        renderRecipesGridOnly();
      });
    });
  }

  function renderMiracleFeast() {
    const box = document.getElementById('miracle-body');
    if (!box) return;
    const m = RECIPE_MIRACLE;
    if (!m) { box.innerHTML = '<div class="empty-box" style="padding:12px">暂无奇迹盛宴量产数据。</div>'; return; }
    const rulesHtml = (m.rules || []).map(t => `<div class="crop-tip-item">🎉 ${t}</div>`).join('');
    const rows = (m.items || []).map(it => `
      <tr>
        <td data-label="奇迹盛宴"><b>${it.feast}</b></td>
        <td data-label="菜肴分类"><span class="meta-pill" style="background:var(--coral-soft);color:var(--coral)">${it.category}</span></td>
        <td data-label="最省料基底菜"><b>${it.base}</b></td>
        <td data-label="基底菜配方">${it.formula}</td>
        <td data-label="厨具">${it.tool}</td>
        <td data-label="备选基底菜">${it.alt || '—'}</td>
      </tr>`).join('');
    box.innerHTML = `
      <div class="crop-tips-strip miracle-tips">${rulesHtml}</div>
      <div class="table-scroll" tabindex="0" role="region" aria-label="奇迹盛宴量产方案">
        <table class="frost-table miracle-table">
          <thead><tr><th>奇迹盛宴</th><th>菜肴分类</th><th>最省料基底菜</th><th>基底菜配方</th><th>厨具</th><th>备选基底菜</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
      ${m.source ? `<p class="miracle-source">数据来源：${m.source}</p>` : ''}`;
  }

  function renderRecipesTab() {
    renderBagInventoryGrid();
    renderRecipeGapAndRecommendations();
    renderRecipesGridOnly();
    renderMiracleFeast();
    updateBagSummaryPill();
    syncWorkbenchUI();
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
    const totalExp = items.reduce((s, d) => s + d.ev.expectedChildren, 0);
    const totalNew = items.reduce((s, d) => s + d.ev.expectedNew, 0);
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
    ctx.fillText(`日均期望 ${totalExp.toFixed(1)} 芽（新色~${totalNew.toFixed(1)}） ｜ 共 ${items.length} 片花圃 ｜ 务必找4好友浇满水！`, padX + 20, 72);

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

      const pill = `${ev.H}×${ev.W} ｜ ~${ev.expectedChildren.toFixed(1)}芽`;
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
            const f = resolveZoneFlower(z, cell);
            const pal = COLOR_HEX[f.color] || COLOR_HEX.white;
            ctx.fillStyle = pal.cellBg; ctx.fill();
            ctx.strokeStyle = ev.cellBuried[rr][cc] ? '#D63A49' : pal.cellBorder; ctx.lineWidth = 1.7; ctx.stroke();
            drawFlower(cx + cellSize / 2, cy + cellSize / 2, f.color);
            const bur = ev.cellBuried[rr][cc];
            const vn = ev.cellValid[rr][cc], inv = ev.cellInvalid[rr][cc], pur = ev.cellPurity[rr][cc];
            const bTxt = bur ? '闷' : (vn + inv === 0 ? '孤' : (inv === 0 ? '✓' : String(pur)));
            ctx.beginPath(); ctx.arc(cx + cellSize - 4, cy + 4, 10, 0, Math.PI * 2);
            ctx.fillStyle = (bur || (inv > 0 && pur < 65)) ? '#D63A49' : pal.badge; ctx.fill();
            ctx.fillStyle = '#FFFFFF'; ctx.textAlign = 'center'; ctx.font = 'bold 10px sans-serif';
            ctx.fillText(bTxt, cx + cellSize - 4, cy + 8);
          }
        }
      }
      ctx.textAlign = 'left';
      y += boxH + cardGap;
    }

    ctx.fillStyle = '#16734E'; ctx.font = 'bold 11.5px "Microsoft YaHei", sans-serif';
    ctx.fillText(`🌱 重要：每片外围 1 圈请预留可出芽地面（草地/幼苗图标沙土路），严禁 2/3 排 AABB ｜ ${SITE_META ? SITE_META.footerNote : ''}`, padX, canvasH - 14);

    const a = document.createElement('a');
    a.download = `星布谷地_${sp.name}_期望${totalExp.toFixed(1)}芽.png`;
    a.href = canvas.toDataURL('image/png');
    a.click();
    showToast('✅ 已保存高清 PNG 鲜花蓝图！');
  }

  function exportCropPNG() {
    preloadCropImages();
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
    const headSummary = plan.goal === 'fruitking'
      ? `独立果王 ${plan.summary.totalFkUnits || 0} 组（2+1 L形）｜ 耕地 ${plan.summary.totalPlots}/${plan.maxPlots} 格 ｜ 围花 ${plan.summary.totalFkFlowers || 0} 朵（不占耕地）`
      : `全场精品提质肥 ${plan.summary.totalPremium} 袋 ｜ 硕果累累肥 ${plan.summary.totalBountifulFert} 袋 ｜ 满 8/8 核心 ${plan.summary.totalFull8} 格`;
    ctx.fillText(headSummary, padX + 20, 69);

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
          if (cell.role === 'blocked') {
            roundRect(ctx, cx, cy, cellSize, cellSize, 10);
            ctx.fillStyle = '#ECEDF0'; ctx.fill();
            ctx.strokeStyle = '#B8BEC8'; ctx.lineWidth = 1.5; ctx.setLineDash([4, 3]); ctx.stroke(); ctx.setLineDash([]);
            ctx.fillStyle = '#6B7280'; ctx.textAlign = 'center'; ctx.font = 'bold 16px "Microsoft YaHei", sans-serif';
            ctx.fillText('×', cx + cellSize / 2, cy + cellSize / 2 + 2);
            ctx.font = 'bold 9px "Microsoft YaHei", sans-serif';
            ctx.fillText('不可种', cx + cellSize / 2, cy + cellSize - 8);
            continue;
          }
          if (cell.role === 'flower') {
            const tm = (typeof AURA_TONE_META !== 'undefined' && AURA_TONE_META[cell.tone]) || { bg: '#FFF2F6', border: '#F5B5C6', color: '#C74265', short: '花' };
            roundRect(ctx, cx, cy, cellSize, cellSize, 10);
            ctx.fillStyle = tm.bg; ctx.fill();
            ctx.strokeStyle = tm.border; ctx.lineWidth = 1.5; ctx.setLineDash([4, 3]); ctx.stroke(); ctx.setLineDash([]);
            ctx.fillStyle = tm.color; ctx.textAlign = 'center'; ctx.font = 'bold 12px "Microsoft YaHei", sans-serif';
            ctx.fillText(tm.short, cx + cellSize / 2, cy + cellSize / 2 + 4);
            continue;
          }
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
          ctx.beginPath(); ctx.arc(cx + cellSize - 4, cy + 4, 10.5, 0, Math.PI * 2);
          ctx.fillStyle = bg; ctx.fill();
          ctx.fillStyle = '#FFFFFF'; ctx.font = 'bold 9.5px "Microsoft YaHei", sans-serif';
          ctx.fillText(tag, cx + cellSize - 4, cy + 7.5);
        }
      }
      ctx.textAlign = 'left';
      y += boxH + cardGap;
    }

    ctx.fillStyle = '#576275'; ctx.font = '11.5px "Microsoft YaHei", sans-serif';
    ctx.fillText(plan.goal === 'fruitking'
      ? `图例：丰/奇=成熟母株 ｜ 精=精品提质肥 ｜ ×=不可种植路面 ｜ 色花不占耕地不需浇水 ｜ ${SITE_META ? SITE_META.footerNote : ''}`
      : `图例：紫「精」=精品提质肥 ｜ 蓝「硕」=硕果累累肥 ｜ ${SITE_META ? SITE_META.footerNote : ''}`, padX, canvasH - 14);

    const a = document.createElement('a');
    a.download = `星布谷地_农田排阵_${plan.maxPlots}格.png`;
    a.href = canvas.toDataURL('image/png');
    a.click();
    showToast('✅ 已保存高清 PNG 农田蓝图！');
  }

  // ==================== TAB 5：友邻图鉴 ====================

  function nbrEsc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function nbrChips(arr, kind) {
    if (!Array.isArray(arr) || !arr.length) return '<span class="nbr-chip-empty">—</span>';
    return arr.map(x => `<span class="nbr-chip nbr-chip-${kind}">${nbrEsc(x)}</span>`).join('');
  }

  function nbrBadgeClass(system) {
    if (system === '禾夏') return 'nbr-sys-hexia';
    if (system === '塔法') return 'nbr-sys-tafa';
    return 'nbr-sys-nuosen';
  }

  function renderNeighborRules() {
    const box = document.getElementById('neighbor-rules');
    if (!box) return;
    box.innerHTML = NEIGHBORS_RULES.map(r => `
      <div class="nbr-rule-card">
        <div class="nbr-rule-icon">${nbrEsc(r.icon)}</div>
        <div class="nbr-rule-title">${nbrEsc(r.title)}</div>
        <div class="nbr-rule-body">${nbrEsc(r.body)}</div>
      </div>`).join('');
  }

  // 星海旅行技能 → 对应采集资源（技能库用起来）
  const STAR_SKILL_MAP = {
    '伐木': '🪵 树木/原木', '敲矿': '⛏️ 矿石', '捕虫': '🦋 昆虫',
    '钓鱼': '🐟 河鱼/海鱼', '赶海': '🦀 海岸生物', '收获': '🌾 作物/鲜花'
  };
  function nbrSkillChips(n) {
    if (!n.skills || !n.skills.length) return '<span class="nbr-chip-empty">暂无技能数据</span>';
    return n.skills.map(s => {
      const key = (s.name || '').replace(/(高手|爱好者)$/, '');
      const gather = STAR_SKILL_MAP[key] || '';
      return `<span class="nbr-skill-chip ${s.pro ? 'pro' : ''}">${s.pro ? '★ ' : ''}${nbrEsc(s.name)}${gather ? `<em>${gather}</em>` : ''}</span>`;
    }).join('');
  }

  function renderNeighborPicker() {
    const box = document.getElementById('neighbor-picker');
    if (!box) return;
    const list = NEIGHBORS_LIST.filter(n => neighborFilter === 'all' || n.regionKey === neighborFilter);
    if (!list.length) { box.innerHTML = '<div class="nbr-empty">该星域暂无友邻数据。</div>'; return; }
    // 过滤后若当前选中项不在列表，自动切到第一位
    if (!list.some(n => n.id === selectedNeighborId)) selectedNeighborId = list[0].id;
    box.innerHTML = list.map(n => `
      <button type="button" class="nbr-pick ${nbrBadgeClass(n.system)} ${n.id === selectedNeighborId ? 'active' : ''}" data-id="${nbrEsc(n.id)}" data-region="${nbrEsc(n.regionKey || '')}" aria-pressed="${n.id === selectedNeighborId}" title="${nbrEsc(n.name)} · 所属星系：${nbrEsc(n.system)} · 初次偶遇：${nbrEsc(n.region)}">
        <span class="nbr-pick-img"><img src="${nbrEsc(n.avatar)}" alt="${nbrEsc(n.name)}" width="200" height="200" loading="lazy" decoding="async"></span>
        <span class="nbr-pick-name">${nbrEsc(n.name)}</span>
      </button>`).join('');
  }

  function renderNeighborDetail() {
    const box = document.getElementById('neighbor-detail');
    if (!box) return;
    const n = NEIGHBORS_LIST.find(x => x.id === selectedNeighborId) || NEIGHBORS_LIST[0];
    if (!n) { box.innerHTML = ''; return; }
    const freeRow = (n.gift && n.gift.free && n.gift.free.length)
      ? `<div class="nbr-gift-row"><span class="nbr-gift-label nbr-gift-free">🆓 零成本直送</span><div class="nbr-chips">${nbrChips(n.gift.free, 'free')}</div></div>`
      : '';
    const loopRow = (() => {
      const g = NEIGHBOR_GIFTLOOP;
      if (!g || !g.byNeighbor) return '';
      const x = g.byNeighbor.find(y => y.id === n.id);
      if (!x) return '';
      return `<div class="nbr-gift-row"><span class="nbr-gift-label nbr-gift-loop">🔁 互换家具循环</span><div class="nbr-chips">
          <span class="nbr-chip nbr-chip-favor"><em class="gl-tag gl-a">A</em>${nbrEsc(x.a)}</span>
          <span class="nbr-chip nbr-chip-favor"><em class="gl-tag gl-b">B</em>${nbrEsc(x.b)}</span>
        </div></div>${x.alt ? `<div class="giftloop-item-note">💡 ${nbrEsc(x.alt)}</div>` : ''}`;
    })();
    const abilityRows = (n.abilityLevels && n.abilityLevels.length)
      ? n.abilityLevels.map(a => `<div class="nbr-ability-item"><span class="nbr-ability-lv">${nbrEsc(a.lv)}</span><div><b>${nbrEsc(a.name)}</b><span>${nbrEsc(a.desc)}</span></div></div>`).join('')
      : `<div class="nbr-sec-body">${nbrEsc(n.ability && n.ability.desc)}</div>`;
    box.innerHTML = `
      <section class="section-card accent-sky nbr-detail ${nbrBadgeClass(n.system)}">
        <div class="nbr-detail-head">
          <div class="nbr-detail-portrait"><img src="${nbrEsc(n.avatarCard)}" alt="${nbrEsc(n.name)}" width="280" height="400" decoding="async"></div>
          <div class="nbr-detail-id">
            <div class="nbr-detail-title-row">
              <h2 class="nbr-detail-name">${nbrEsc(n.name)}</h2>
              <span class="nbr-detail-gender">${nbrEsc(n.gender || '')}</span>
            </div>
            <div class="nbr-detail-en">${nbrEsc(n.en || '')} · ${nbrEsc(n.job)}</div>
            <div class="nbr-origin-row">
              <span class="nbr-origin-badge nbr-origin-system ${nbrBadgeClass(n.system)}"><em>所属星系</em><b>${nbrEsc(n.system)}</b></span>
              <span class="nbr-origin-badge nbr-origin-region" data-region="${nbrEsc(n.regionKey || '')}"><em>初次偶遇星域</em><b>${nbrEsc(n.region)}</b></span>
              <span class="nbr-origin-badge nbr-origin-birthday"><em>生日</em><b>🎂 ${nbrEsc(n.birthday)}</b></span>
            </div>
            <div class="nbr-signature">“${nbrEsc(n.signature)}”</div>
          </div>
          <div class="nbr-detail-quick" aria-hidden="true">
            <div class="nbr-q"><b>${(n.like || []).length}</b><span>喜爱</span></div>
            <div class="nbr-q"><b>${(n.favor || []).length}</b><span>好感</span></div>
            <div class="nbr-q nbr-q-warn"><b>${(n.hate || []).length}</b><span>雷区</span></div>
            <div class="nbr-q nbr-q-skill"><b>${(n.skills || []).length}</b><span>星海技能</span></div>
          </div>
        </div>

        <div class="nbr-detail-grid">
          <div class="nbr-col">
            <div class="nbr-section">
              <div class="nbr-sec-title"><span class="nbr-sec-ico">📍</span> 获取方式</div>
              <div class="nbr-sec-body">${nbrEsc(n.wayGet)}</div>
            </div>
            <div class="nbr-section">
              <div class="nbr-sec-title"><span class="nbr-sec-ico">🗺️</span> 星海旅行擅长 <span class="nbr-level">技能库</span></div>
              <div class="nbr-skill-chips">${nbrSkillChips(n)}</div>
            </div>
            <div class="nbr-section">
              <div class="nbr-sec-title"><span class="nbr-sec-ico">⭐</span> 亲密度能力</div>
              <div class="nbr-ability-list">${abilityRows}</div>
            </div>
            <div class="nbr-section">
              <div class="nbr-sec-title"><span class="nbr-sec-ico">✨</span> 独特功能</div>
              <div class="nbr-sec-body">${nbrEsc(n.unique)}</div>
            </div>
          </div>
          <div class="nbr-col">
            <div class="nbr-section">
              <div class="nbr-sec-title"><span class="nbr-sec-ico">💚</span> 喜好 · 好感 · 雷区</div>
              <div class="nbr-pref-row"><span class="nbr-pref-label">喜爱</span><div class="nbr-chips">${nbrChips(n.like, 'like')}</div></div>
              <div class="nbr-pref-row"><span class="nbr-pref-label">好感</span><div class="nbr-chips">${nbrChips(n.favor, 'favor')}</div></div>
              <div class="nbr-pref-row"><span class="nbr-pref-label">反感</span><div class="nbr-chips">${nbrChips(n.hate, 'hate')}</div></div>
            </div>
            <div class="nbr-section nbr-sec-gift">
              <div class="nbr-sec-title"><span class="nbr-sec-ico">🎁</span> 送礼推荐</div>
              ${freeRow}
              <div class="nbr-gift-row"><span class="nbr-gift-label nbr-gift-dish">🍲 命中菜肴</span><div class="nbr-chips">${nbrChips(n.gift && n.gift.dish, 'dish')}</div></div>
              ${loopRow}
              <div class="nbr-gift-tip">${nbrEsc(n.gift && n.gift.tip)}</div>
            </div>
            <div class="nbr-house"><span>🏠 房屋升级材料</span> ${nbrEsc(n.house)}</div>
          </div>
        </div>
      </section>`;
  }

  function renderRegionSeg() {
    const seg = document.getElementById('seg-neighbor-region');
    if (!seg) return;
    const total = NEIGHBORS_LIST.length;
    seg.querySelectorAll('.seg-btn').forEach(b => {
      const val = b.dataset.val;
      if (val === 'all') { b.textContent = `全部 ${total} 位`; return; }
      const r = NEIGHBOR_REGIONS.find(x => x.key === val);
      const cnt = NEIGHBORS_LIST.filter(n => n.regionKey === val).length;
      b.textContent = `${r ? r.short : val} · ${cnt}`;
    });
  }

  function renderNeighborGiftLoop() {
    const box = document.getElementById('neighbor-giftloop-body');
    if (!box) return;
    const g = NEIGHBOR_GIFTLOOP;
    if (!g) { box.innerHTML = '<div class="nbr-empty">暂无送礼循环数据。</div>'; return; }
    const tipsHtml = (g.tips || []).map(t => `
      <div class="giftloop-tip"><span class="giftloop-tip-ico">${t.icon || '✨'}</span><div><b>${nbrEsc(t.title)}</b><span>${nbrEsc(t.body)}</span></div></div>`).join('');
    const daysHtml = (g.days || []).map(day => `
      <div class="giftloop-day giftloop-day-${nbrEsc(day.key)}">
        <div class="giftloop-day-head"><span class="giftloop-day-key">${nbrEsc(day.key)}</span><b>${nbrEsc(day.label)} 备货清单</b></div>
        <div class="giftloop-items">
          ${(day.items || []).map(it => `
            <div class="giftloop-item">
              <div class="giftloop-item-main"><b>${nbrEsc(it.item)}</b><span class="giftloop-qty">×${it.qty}</span></div>
              <div class="giftloop-who">${(it.who || []).map(w => `<span class="nbr-chip nbr-chip-favor">${nbrEsc(w)}</span>`).join('')}</div>
              ${it.note ? `<div class="giftloop-item-note">💡 ${nbrEsc(it.note)}</div>` : ''}
            </div>`).join('')}
        </div>
      </div>`).join('');
    const s = g.schedule || {};
    const wk = s.weekdays || [];
    const schedRow = (label, arr) => `<tr><td data-label="周次"><b>${label}</b></td>${(arr || []).map((k, i) => `<td data-label="${wk[i] || ('第' + (i + 1) + '天')}"><span class="giftloop-badge giftloop-${nbrEsc(k)}">${nbrEsc(k)} 日</span></td>`).join('')}</tr>`;
    const byNbr = (g.byNeighbor || []).map(x => `
      <tr>
        <td data-label="友邻"><b>${nbrEsc(x.name)}</b></td>
        <td data-label="A 日"><span class="giftloop-badge giftloop-A">A</span> ${nbrEsc(x.a)}</td>
        <td data-label="B 日"><span class="giftloop-badge giftloop-B">B</span> ${nbrEsc(x.b)}${x.alt ? `<span class="seed-note">${nbrEsc(x.alt)}</span>` : ''}</td>
      </tr>`).join('');
    box.innerHTML = `
      <div class="giftloop-tips">${tipsHtml}</div>
      <p class="giftloop-position">⚠️ ${nbrEsc(g.positioning)}<span class="giftloop-cost">🪵 ${nbrEsc(g.costNote)}</span></p>
      <h3 class="giftloop-sub">📦 A 日 / B 日 当天备货清单</h3>
      <div class="giftloop-days">${daysHtml}</div>
      <h3 class="giftloop-sub">🗓️ 两周排班 <em>${nbrEsc(s.rule || '')}</em></h3>
      <div class="table-scroll">
        <table class="frost-table giftloop-table">
          <thead><tr><th>周次</th>${wk.map(d => `<th>${d}</th>`).join('')}</tr></thead>
          <tbody>${schedRow('第 1 周', s.week1)}${schedRow('第 2 周', s.week2)}</tbody>
        </table>
      </div>
      <h3 class="giftloop-sub">🔍 按友邻查：A 日 / B 日 送什么</h3>
      <div class="table-scroll">
        <table class="frost-table giftloop-table">
          <thead><tr><th>友邻</th><th>A 日礼物</th><th>B 日礼物</th></tr></thead>
          <tbody>${byNbr}</tbody>
        </table>
      </div>
      ${g.source ? `<p class="miracle-source">数据来源：${nbrEsc(g.source)}</p>` : ''}`;
  }

  function renderNeighborsTab() {
    renderRegionSeg();
    renderNeighborRules();
    renderNeighborGiftLoop();
    renderNeighborPicker();
    renderNeighborDetail();
    syncWorkbenchUI();
  }

  function selectNeighbor(id) {
    if (selectedNeighborId === id) return;
    selectedNeighborId = id;
    renderNeighborPicker();
    renderNeighborDetail();
  }

  // ==================== 全局静态事件绑定 ====================

  function bindEvents() {
    document.querySelectorAll('.nav-tab').forEach(b => b.addEventListener('click', () => switchTab(b.dataset.tab)));
    document.querySelectorAll('.mobile-nav-tab').forEach(b => b.addEventListener('click', () => switchTab(b.dataset.tab)));

    document.querySelectorAll('#seg-neighbor-region .seg-btn').forEach(b => b.addEventListener('click', () => {
      neighborFilter = b.dataset.val;
      document.querySelectorAll('#seg-neighbor-region .seg-btn').forEach(x => x.classList.toggle('active', x === b));
      renderNeighborPicker();
      renderNeighborDetail();
    }));

    document.getElementById('neighbor-picker').addEventListener('click', e => {
      const btn = e.target.closest('.nbr-pick');
      if (btn) selectNeighbor(btn.dataset.id);
    });

    // 桌面两栏侧边栏收起/展开 & 默认折叠抽屉开关
    document.getElementById('btn-collapse-crop-sidebar').addEventListener('click', () => { state.cropSidebarCollapsed = true; syncWorkbenchUI(); });
    document.getElementById('btn-expand-crop-sidebar').addEventListener('click', () => { state.cropSidebarCollapsed = false; syncWorkbenchUI(); });
    document.getElementById('btn-collapse-flower-sidebar').addEventListener('click', () => { state.flowerSidebarCollapsed = true; syncWorkbenchUI(); });
    document.getElementById('btn-expand-flower-sidebar').addEventListener('click', () => { state.flowerSidebarCollapsed = false; syncWorkbenchUI(); });
    document.getElementById('btn-toggle-crop-ref').addEventListener('click', () => { state.cropRefOpen = !state.cropRefOpen; syncWorkbenchUI(); if (state.cropRefOpen) requestAnimationFrame(syncScrollHints); });
    document.getElementById('btn-toggle-flower-flow').addEventListener('click', () => { state.flowerFlowOpen = !state.flowerFlowOpen; syncWorkbenchUI(); });
    document.getElementById('btn-toggle-mobile-recipe-filters').addEventListener('click', () => {
      state.mobileRecipeFilterOpen = !state.mobileRecipeFilterOpen;
      syncWorkbenchUI();
      if (state.mobileRecipeFilterOpen) {
        const sb = document.getElementById('recipe-sidebar');
        if (sb) requestAnimationFrame(() => sb.scrollIntoView({ behavior: 'smooth', block: 'start' }));
      }
    });
    const btnCloseRecipeSide = document.getElementById('btn-close-recipe-sidebar');
    if (btnCloseRecipeSide) btnCloseRecipeSide.addEventListener('click', () => { state.mobileRecipeFilterOpen = false; syncWorkbenchUI(); });
    const btnResetRecipeFilters = document.getElementById('btn-reset-recipe-filters');
    if (btnResetRecipeFilters) btnResetRecipeFilters.addEventListener('click', () => {
      state.recipeSearch = '';
      state.recipeDishTypeFilter = 'all';
      state.recipeLevelFilter = 'all';
      state.recipeQualityFilter = 'all';
      state.recipeStatusFilter = 'all';
      state.recipeBuffFilter = 'all';
      const inp = document.getElementById('inp-recipe-search');
      if (inp) inp.value = '';
      const clr = document.getElementById('btn-clear-recipe-search');
      if (clr) clr.classList.add('hidden');
      renderRecipesGridOnly();
    });
    const btnGiftLoop = document.getElementById('btn-toggle-giftloop');
    if (btnGiftLoop) btnGiftLoop.addEventListener('click', () => { state.giftLoopOpen = !state.giftLoopOpen; syncWorkbenchUI(); });
    const btnRules = document.getElementById('btn-toggle-rules');
    if (btnRules) btnRules.addEventListener('click', () => { state.rulesOpen = !state.rulesOpen; syncWorkbenchUI(); });
    const btnMiracle = document.getElementById('btn-toggle-miracle');
    if (btnMiracle) btnMiracle.addEventListener('click', () => { state.miracleOpen = !state.miracleOpen; syncWorkbenchUI(); });

    // 手机端 Bottom Sheet 开关
    const btnOpenFlwSheet = document.getElementById('btn-open-flower-sheet');
    if (btnOpenFlwSheet) btnOpenFlwSheet.addEventListener('click', () => openMobileSheet('flower'));
    const btnOpenCrpSheet = document.getElementById('btn-open-crop-sheet');
    if (btnOpenCrpSheet) btnOpenCrpSheet.addEventListener('click', () => openMobileSheet('crop'));
    document.querySelectorAll('[data-close-sheet]').forEach(b => b.addEventListener('click', closeMobileSheet));
    const sheetBackdrop = document.getElementById('mobile-sheet-backdrop');
    if (sheetBackdrop) sheetBackdrop.addEventListener('click', closeMobileSheet);
    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return;
      if (activeMobileSheet) { closeMobileSheet(); return; }
      document.querySelectorAll('.modal-backdrop:not(.hidden)').forEach(m => m.classList.add('hidden'));
    });

    // 手机端/平板端右下角智能跳转浮标
    document.getElementById('mobile-jump-fab').addEventListener('click', () => {
      const targetId = state.activeTab === 'crops' ? 'crop-split-right' : 'flower-split-right';
      const targetEl = document.getElementById(targetId);
      if (targetEl && targetEl.getBoundingClientRect().top > 150) {
        targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    });
    window.addEventListener('scroll', updateMobileJumpFab, { passive: true });
    window.addEventListener('resize', () => {
      if (window.innerWidth > 768) closeMobileSheet();
      updateMobileJumpFab();
      syncScrollHints();
    }, { passive: true });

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

    document.getElementById('btn-reset-species').addEventListener('click', () => {
      const sp = getSpecies(state.speciesId);
      // 恢复默认：仅重置布局 / 偏好 / 图鉴支线开关与手动挪花，已录入的花卉数量保持不变
      state.flowerLayoutMode = 'free';
      state.flowerPatchR = 3;
      state.flowerPatchC = 6;
      state.customPatchCounts = {};
      state.optStyle = 'dual_align';
      state.includeOptional = false;
      clearSpeciesManualGrids(sp.id);
      for (const k of Object.keys(state.patchRotations)) if (k.startsWith(sp.id + ':')) delete state.patchRotations[k];
      for (const k of Object.keys(state.editModePatches)) if (k.startsWith(sp.id + ':')) delete state.editModePatches[k];
      state.selectedCell = {};
      renderFlowerControls();
      recomputeFlowers();
      saveLocal();
      showToast('↺ 已恢复默认布局与偏好（保留已录入的花卉数量）');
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
      b.addEventListener('click', () => {
        state.cropRefFilter = b.dataset.val;
        renderCropRefTable();
        if (window.innerWidth <= 768) {
          b.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
        }
      });
    });

    // Tab 3 菜谱攻略 & 背包素材 & 缺料推荐事件
    document.getElementById('btn-toggle-bag').addEventListener('click', () => {
      state.bagDrawerOpen = !state.bagDrawerOpen;
      if (state.bagDrawerOpen) renderBagInventoryGrid();
      syncWorkbenchUI();
    });
    document.getElementById('btn-toggle-gap').addEventListener('click', () => {
      state.gapDrawerOpen = !state.gapDrawerOpen;
      if (state.gapDrawerOpen) renderRecipeGapAndRecommendations();
      syncWorkbenchUI();
    });
    document.getElementById('btn-clear-bag').addEventListener('click', () => {
      state.bagCrops = {};
      saveLocal();
      renderRecipesTab();
      showToast('已清空背包作物库存');
    });
    document.getElementById('btn-pin-purple-core').addEventListener('click', () => {
      const coreNames = ['外婆菜饭', '时蔬烧烤派对', '三色果米糕', '三色蔬焗饭', '鱼蔬大拉面', '握鱼大手卷', '火龙果芒酪酪', '蓝莓厚乳松饼'];
      state.pinnedRecipeIds = RECIPE_LIST.filter(r => coreNames.includes(r.name)).map(r => r.id);
      state.gapDrawerOpen = true;
      saveLocal();
      updateBagSummaryPill();
      syncWorkbenchUI();
      renderRecipeGapAndRecommendations();
      renderRecipesGridOnly();
      showToast(`⭐ 已一键勾选 ${state.pinnedRecipeIds.length} 道常用紫菜刚需`);
    });
    document.getElementById('btn-pin-lv9-gold').addEventListener('click', () => {
      state.pinnedRecipeIds = RECIPE_LIST.filter(r => r.level === 9).map(r => r.id);
      state.gapDrawerOpen = true;
      saveLocal();
      updateBagSummaryPill();
      syncWorkbenchUI();
      renderRecipeGapAndRecommendations();
      renderRecipesGridOnly();
      showToast(`👑 已一键勾选全部 ${state.pinnedRecipeIds.length} 道 9 级梦幻金菜`);
    });
    document.getElementById('btn-clear-pins').addEventListener('click', () => {
      state.pinnedRecipeIds = [];
      saveLocal();
      updateBagSummaryPill();
      renderRecipeGapAndRecommendations();
      renderRecipesGridOnly();
      showToast('已清空备菜清单');
    });

    const inpRecSearch = document.getElementById('inp-recipe-search');
    const btnClearSearch = document.getElementById('btn-clear-recipe-search');
    inpRecSearch.addEventListener('input', () => {
      state.recipeSearch = inpRecSearch.value;
      btnClearSearch.classList.toggle('hidden', !state.recipeSearch);
      renderRecipesGridOnly();
    });
    btnClearSearch.addEventListener('click', () => {
      state.recipeSearch = '';
      inpRecSearch.value = '';
      btnClearSearch.classList.add('hidden');
      renderRecipesGridOnly();
    });
    document.querySelectorAll('#seg-recipe-dishtype .seg-btn').forEach(b => {
      b.addEventListener('click', () => {
        state.recipeDishTypeFilter = b.dataset.val;
        renderRecipesGridOnly();
        if (window.innerWidth <= 768) {
          b.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
        }
      });
    });
    document.querySelectorAll('#seg-recipe-level .seg-btn').forEach(b => {
      b.addEventListener('click', () => { state.recipeLevelFilter = b.dataset.val; renderRecipesGridOnly(); });
    });
    document.querySelectorAll('#seg-recipe-quality .seg-btn').forEach(b => {
      b.addEventListener('click', () => { state.recipeQualityFilter = b.dataset.val; renderRecipesGridOnly(); });
    });
    document.querySelectorAll('#seg-recipe-status .seg-btn').forEach(b => {
      b.addEventListener('click', () => { state.recipeStatusFilter = b.dataset.val; renderRecipesGridOnly(); });
    });
    document.getElementById('sel-recipe-buff').addEventListener('change', e => {
      state.recipeBuffFilter = e.target.value;
      renderRecipesGridOnly();
    });

    // 导出与弹窗
    document.getElementById('btn-export-flower-png').addEventListener('click', exportFlowerPNG);
    document.getElementById('btn-export-crop-png').addEventListener('click', exportCropPNG);
    document.getElementById('btn-rules').addEventListener('click', () => document.getElementById('modal-rules').classList.remove('hidden'));
    document.getElementById('btn-changelog').addEventListener('click', () => document.getElementById('modal-changelog').classList.remove('hidden'));
    document.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => document.getElementById(b.dataset.close).classList.add('hidden')));
    document.querySelectorAll('.modal-backdrop').forEach(bd => bd.addEventListener('click', e => { if (e.target === bd) bd.classList.add('hidden'); }));
    // 页面关闭/刷新兜底存盘
    window.addEventListener('pagehide', saveLocal);
    window.addEventListener('beforeunload', saveLocal);
  }

  async function boot() {
    loadLocal();
    const validTabs = ['flowers', 'crops', 'recipes', 'island', 'neighbors'];
    const initialTab = validTabs.includes(state.activeTab) ? state.activeTab : 'flowers';
    try { await ensureTabData(initialTab); }
    catch (_) {
      document.getElementById('tab-crops').classList.add('hidden');
      document.getElementById('tab-flowers').classList.add('hidden');
      document.getElementById('tab-recipes').classList.add('hidden');
      document.getElementById('tab-island').classList.add('hidden');
      document.getElementById('tab-neighbors').classList.add('hidden');
      document.getElementById('boot-error').classList.remove('hidden');
      return;
    }
    applySiteMeta();
    bindEvents();
    await switchTab(initialTab);
    scheduleIdlePrefetch();
  }

  boot();
})();
