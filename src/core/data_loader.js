/**
 * 《星布谷地》数据加载与只读数据仓库模块（在线 fetch / 离线 file:// bundle.js 双 Adapter）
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

  const loadedModules = { meta: false, flowers: false, crops: false, recipes: false, neighbors: false };
  const pendingLoads = {};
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

  function loadOfflineBundle() {
    return new Promise((resolve, reject) => {
      if (root.__STARFARM_DATA__) return resolve(root.__STARFARM_DATA__);
      const s = document.createElement('script');
      s.src = './data/bundle.js';
      s.onload = () => {
        if (root.__STARFARM_DATA__) resolve(root.__STARFARM_DATA__);
        else reject(new Error('Offline bundle empty'));
      };
      s.onerror = () => reject(new Error('Offline bundle load failed'));
      document.head.appendChild(s);
    });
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
      const rest = Object.keys(DATA_FILES).filter(k => !loadedModules[k]);
      if (!rest.length) return;
      Promise.all(rest.map(loadModule)).then(() => {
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
