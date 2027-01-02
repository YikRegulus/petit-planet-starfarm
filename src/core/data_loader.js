/**
 * 《星布谷地》数据与模块按需加载器（在线 fetch / 离线 file:// bundle.js 双 Adapter + 经典 <script> 懒加载）
 * 挂载 window.Starfarm.data
 */
(function (root) {
  'use strict';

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

  const FEATURE_SCRIPTS = {
    flowers: ['src/solver.js', 'src/features/flowers.js'],
    island: ['src/solver.js', 'src/features/flowers.js', 'src/features/island.js'],
    crops: ['src/crop_solver.js', 'src/features/crops.js'],
    recipes: ['src/domain/recipe_engine.js', 'src/features/recipes.js'],
    neighbors: ['src/features/neighbors.js'],
    exporter: ['src/export/png_exporter.js'],
  };

  const loadedModules = { meta: false, flowers: false, crops: false, recipes: false, neighbors: false };
  const pendingLoads = {};
  const loadedScripts = {};
  const pendingScripts = {};
  const pendingFeatures = {};
  let bundleLoaded = false;

  let SITE_META = null;
  let TIER_META = {};
  let COLOR_HEX = {};
  let FLOWER_SPECIES = [];
  let CROP_LIST = [];
  let CROP_MAP = {};
  let CROP_TIPS = [];
  let CROP_AURA_SYSTEM = null;
  let RECIPE_LIST = [];
  let RECIPE_TIPS = [];
  let INGREDIENT_GROUPS = {};
  let RECIPE_MIRACLE = null;
  let NEIGHBORS_RULES = [];
  let NEIGHBORS_LIST = [];
  let NEIGHBOR_REGIONS = [];
  let NEIGHBOR_GIFTLOOP = null;
  const CROP_IMG_CACHE = {};

  function isScriptAlreadyProvided(src) {
    const sf = root.Starfarm;
    if (!sf) return false;
    if (src === 'src/solver.js') return !!sf.flowerSolver;
    if (src === 'src/crop_solver.js') return !!sf.cropSolver;
    if (src === 'src/domain/recipe_engine.js') return !!sf.recipeEngine;
    if (src === 'src/export/png_exporter.js') return !!sf.exporter;
    const feat = sf.features;
    if (!feat) return false;
    if (src === 'src/features/flowers.js') return !!feat.flowers;
    if (src === 'src/features/island.js') return !!feat.island;
    if (src === 'src/features/crops.js') return !!feat.crops;
    if (src === 'src/features/recipes.js') return !!feat.recipes;
    if (src === 'src/features/neighbors.js') return !!feat.neighbors;
    return false;
  }

  function loadScriptOnce(src) {
    if (loadedScripts[src] || isScriptAlreadyProvided(src)) {
      loadedScripts[src] = true;
      return Promise.resolve();
    }
    if (pendingScripts[src]) return pendingScripts[src];
    pendingScripts[src] = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.async = false;
      s.onload = () => {
        loadedScripts[src] = true;
        resolve();
      };
      s.onerror = () => reject(new Error('Script load failed: ' + src));
      document.head.appendChild(s);
    }).finally(() => { delete pendingScripts[src]; });
    return pendingScripts[src];
  }

  function ensureTabStyle(tab) {
    const link = document.querySelector(`link[data-tab-css="${tab}"]`);
    if (link && link.media !== 'all') link.media = 'all';
  }

  function ensureFeature(name) {
    const list = FEATURE_SCRIPTS[name];
    if (!list || !list.length) return Promise.resolve();
    if (list.every(src => loadedScripts[src] || isScriptAlreadyProvided(src))) return Promise.resolve();
    if (pendingFeatures[name]) return pendingFeatures[name];
    pendingFeatures[name] = (async () => {
      for (const src of list) {
        await loadScriptOnce(src);
      }
    })().finally(() => { delete pendingFeatures[name]; });
    return pendingFeatures[name];
  }

  function ensureExporter() {
    return ensureFeature('exporter');
  }

  function loadOfflineBundle() {
    if (root.__STARFARM_DATA__) return Promise.resolve(root.__STARFARM_DATA__);
    if (root.__STARFARM_BUNDLE_PROMISE__) return root.__STARFARM_BUNDLE_PROMISE__;
    root.__STARFARM_BUNDLE_PROMISE__ = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = './data/bundle.js';
      s.onload = () => {
        if (root.__STARFARM_DATA__) resolve(root.__STARFARM_DATA__);
        else reject(new Error('Offline bundle empty'));
      };
      s.onerror = () => reject(new Error('Offline bundle load failed'));
      document.head.appendChild(s);
    });
    return root.__STARFARM_BUNDLE_PROMISE__;
  }

  function applyModuleData(name, data) {
    if (loadedModules[name] || !data) return;
    if (name === 'meta') {
      SITE_META = data;
    } else if (name === 'flowers') {
      TIER_META = data.TIER_META;
      COLOR_HEX = data.COLOR_HEX;
      FLOWER_SPECIES = data.FLOWER_SPECIES;
      if (root.Starfarm && root.Starfarm.store) {
        root.Starfarm.store.initSpeciesCounts(FLOWER_SPECIES);
      }
    } else if (name === 'crops') {
      CROP_LIST = data.crops;
      CROP_MAP = {};
      for (const c of CROP_LIST) CROP_MAP[c.id] = c;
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
    if (root.location.protocol === 'file:') {
      return (pendingLoads[name] = loadAllFromBundle().finally(() => { delete pendingLoads[name]; }));
    }
    const prefetchMap = root.__STARFARM_PREFETCH__;
    const prefetched = prefetchMap && prefetchMap[name];
    if (prefetched && prefetchMap) delete prefetchMap[name];
    const req = prefetched || fetch(DATA_FILES[name], { cache: 'no-cache' }).then(res => {
      if (!res.ok) throw new Error('JSON load failed: ' + name);
      return res.json();
    });
    pendingLoads[name] = req
      .then(data => applyModuleData(name, data))
      .catch(() => loadAllFromBundle())
      .finally(() => { delete pendingLoads[name]; });
    return pendingLoads[name];
  }

  function preloadCropImages() {
    const inlineIcons = root.__STARFARM_ICONS__ || null;
    for (const c of CROP_LIST) {
      if (!c.icon || CROP_IMG_CACHE[c.id]) continue;
      const img = new Image();
      img.src = (inlineIcons && inlineIcons[c.id]) ? inlineIcons[c.id] : c.icon;
      CROP_IMG_CACHE[c.id] = img;
    }
  }

  async function ensureTab(tab) {
    const deps = TAB_DEPS[tab] || ['meta'];
    const need = deps.filter(d => !loadedModules[d]);
    if (need.length) await Promise.all(need.map(loadModule));
    if (tab === 'crops' || tab === 'recipes') preloadCropImages();
  }

  function scheduleIdlePrefetch(onLoaded) {
    const run = () => {
      const restData = Object.keys(DATA_FILES).filter(k => !loadedModules[k]);
      const restFeatures = ['island', 'crops', 'recipes', 'neighbors', 'exporter'];
      Promise.all([
        ...restData.map(loadModule),
        ...restFeatures.map(f => ensureFeature(f).catch(() => {})),
      ]).then(() => {
        if (typeof onLoaded === 'function') onLoaded();
      }).catch(() => {});
    };
    if (typeof root.requestIdleCallback === 'function') {
      root.requestIdleCallback(run, { timeout: 1500 });
    } else {
      setTimeout(run, 600);
    }
  }

  root.Starfarm = root.Starfarm || {};
  root.Starfarm.data = {
    ensureTab,
    ensureTabStyle,
    ensureFeature,
    ensureExporter,
    scheduleIdlePrefetch,
    preloadCropImages,
    getCropImage: id => CROP_IMG_CACHE[id] || null,
    isLoaded: name => !!loadedModules[name],
    getSiteMeta: () => SITE_META,
    getTierMeta: () => TIER_META,
    getColorHex: () => COLOR_HEX,
    getFlowerSpecies: () => FLOWER_SPECIES,
    getSpecies: id => FLOWER_SPECIES.find(s => s.id === id) || FLOWER_SPECIES[0],
    getCropList: () => CROP_LIST,
    getCrop: id => CROP_MAP[id] || CROP_LIST[0],
    getCropMap: () => CROP_MAP,
    getCropTips: () => CROP_TIPS,
    getCropAuraSystem: () => CROP_AURA_SYSTEM,
    getRecipeList: () => RECIPE_LIST,
    getRecipeTips: () => RECIPE_TIPS,
    getIngredientGroups: () => INGREDIENT_GROUPS,
    getRecipeMiracle: () => RECIPE_MIRACLE,
    getNeighborsRules: () => NEIGHBORS_RULES,
    getNeighborsList: () => NEIGHBORS_LIST,
    getNeighborRegions: () => NEIGHBOR_REGIONS,
    getNeighborGiftLoop: () => NEIGHBOR_GIFTLOOP,
  };
})(typeof window !== 'undefined' ? window : globalThis);
