/**
 * 《星布谷地》状态仓库与三层持久化模块（含可替换存储 Adapter Seam）
 * UMD：浏览器挂载 window.Starfarm.createStore / window.Starfarm.store，Node 支持 module.exports
 */
(function (root, factory) {
  const api = factory();
  if (typeof root !== 'undefined' && root) {
    root.Starfarm = root.Starfarm || {};
    root.Starfarm.createStore = api.createStore;
    root.Starfarm.STORAGE_KEY = api.STORAGE_KEY;
    root.Starfarm.LEGACY_STORAGE_KEY = api.LEGACY_STORAGE_KEY;
    root.Starfarm.store = api.createStore();
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const STORAGE_KEY = 'petit_planet_workbench_v22';
  const LEGACY_STORAGE_KEY = 'petit_planet_workbench_v21';
  const WINDOW_NAME_PREFIX = '__STARFARM_V22__:';

  const PERSIST_KEYS = [
    'activeTab', 'speciesId', 'countsBySpecies', 'activeSpeciesMap',
    'flowerLayoutMode', 'flowerPatchR', 'flowerPatchC', 'customPatchCounts',
    'optStyle', 'includeOptional', 'islandView',
    'cropGoal', 'cropMaxPlots', 'cropLayoutMode', 'cropPatchR', 'cropPatchC',
    'cropSingleId', 'exoticK', 'cropExoticSelected', 'bothBountifulPlots', 'bothBountifulPatches',
    'remainderTarget', 'fkSelectedIds', 'fkCountsByCrop',
    'fkAuraMode', 'fkAuraByCrop', 'fkRemainderMode',
    'bagCrops', 'pinnedRecipeIds',
  ];

  function createInitialState() {
    return {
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

      // 友邻图鉴界面状态（非持久化）
      neighborFilter: 'all',
      selectedNeighborId: null,

      // 布局与折叠抽屉状态（默认均收起，聚焦核心画面）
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
  }

  function createBrowserStorageAdapter() {
    return {
      readPrimary() {
        try { return typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null; } catch (_) { return null; }
      },
      readSession() {
        try { return typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(STORAGE_KEY) : null; } catch (_) { return null; }
      },
      readWindowName() {
        try {
          if (typeof window !== 'undefined' && typeof window.name === 'string' && window.name.startsWith(WINDOW_NAME_PREFIX)) {
            return window.name.slice(WINDOW_NAME_PREFIX.length);
          }
        } catch (_) {}
        return null;
      },
      readLegacy() {
        try { return typeof localStorage !== 'undefined' ? localStorage.getItem(LEGACY_STORAGE_KEY) : null; } catch (_) { return null; }
      },
      writeAll(payload) {
        try { if (typeof localStorage !== 'undefined') localStorage.setItem(STORAGE_KEY, payload); } catch (_) {}
        try { if (typeof sessionStorage !== 'undefined') sessionStorage.setItem(STORAGE_KEY, payload); } catch (_) {}
        try { if (typeof window !== 'undefined') window.name = WINDOW_NAME_PREFIX + payload; } catch (_) {}
      },
    };
  }

  function createStore(storageAdapter) {
    const adapter = storageAdapter || createBrowserStorageAdapter();
    const state = createInitialState();

    function save() {
      const obj = {};
      for (const k of PERSIST_KEYS) obj[k] = state[k];
      adapter.writeAll(JSON.stringify(obj));
    }

    function load() {
      try {
        let raw = adapter.readPrimary();
        if (!raw) raw = adapter.readSession();
        if (!raw) raw = adapter.readWindowName();
        if (!raw) {
          // 若存在 v2.1 存档，温和迁移鲜花数量与在种开关，农田保留全新 v2.2 默认值（90 格 / 3 片 6×5）
          const legacy = adapter.readLegacy();
          if (legacy) {
            const ld = JSON.parse(legacy);
            if (ld.countsBySpecies) state.countsBySpecies = ld.countsBySpecies;
            if (ld.activeSpeciesMap) state.activeSpeciesMap = ld.activeSpeciesMap;
          }
          return;
        }
        const d = JSON.parse(raw);
        for (const k of PERSIST_KEYS) {
          if (d[k] !== undefined) state[k] = d[k];
        }
        // UI 旧存档兼容：max_exp/wbwbw/5cell/pair1v1/1v1 -> max_exp，其余旧值（含旧 wbwb）统一升级为 dual_align
        if (
          state.optStyle === 'max_exp' ||
          state.optStyle === 'wbwbw' ||
          state.optStyle === '5cell' ||
          state.optStyle === 'pair1v1' ||
          state.optStyle === '1v1'
        ) {
          state.optStyle = 'max_exp';
        } else {
          state.optStyle = 'dual_align';
        }
      } catch (_) {}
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

    function initSpeciesCounts(speciesList) {
      for (const sp of (speciesList || [])) getSpeciesCounts(sp);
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

    function clearSpeciesManualGrids(spId) {
      for (const k of Object.keys(state.manualGrids)) {
        if (k.startsWith(spId + ':')) delete state.manualGrids[k];
      }
      for (const k of Object.keys(state.patchRotations)) {
        if (k.startsWith(spId + ':')) delete state.patchRotations[k];
      }
      state.pickedCell = {};
    }

    function patchKey(spId, recipeId, pIdx) {
      return `${spId}:${recipeId}:${pIdx}`;
    }

    function getFkCounts(cid) {
      if (!state.fkCountsByCrop[cid]) state.fkCountsByCrop[cid] = { b: 2, e: 2 };
      return state.fkCountsByCrop[cid];
    }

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
      save();
    }

    return {
      state,
      load,
      save,
      initSpeciesCounts,
      getSpeciesCounts,
      speciesTotalFlowers,
      isSpeciesActiveOnIsland,
      clearSpeciesManualGrids,
      patchKey,
      getFkCounts,
      getBag,
      getBagQty,
      applyFarmRecommendation,
    };
  }

  return {
    STORAGE_KEY,
    LEGACY_STORAGE_KEY,
    WINDOW_NAME_PREFIX,
    PERSIST_KEYS,
    createInitialState,
    createBrowserStorageAdapter,
    createStore,
  };
});
