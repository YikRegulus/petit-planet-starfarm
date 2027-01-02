'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const engine = require(path.join(ROOT, 'src', 'domain', 'recipe_engine.js'));
const cropsData = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'crops.json'), 'utf8'));
const recipesData = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'recipes.json'), 'utf8'));
const CROPS = cropsData.crops;
const RECIPES = recipesData.recipes;
const GROUPS = recipesData.ingredientGroups;
const CROP_MAP = Object.fromEntries(CROPS.map(c => [c.id, c]));

test('evaluateRecipeAgainstBag merges duplicate slots and respects purpleOnlyCrops', () => {
  const riceRecipe = {
    id: 'test-dup',
    name: '双份水稻测试',
    ingredients: [
      { name: '稻米', quality: 'normal' },
      { name: '稻米', quality: 'normal' },
    ],
  };
  const groupFixture = {
    ...GROUPS,
    稻米: { crops: ['rice'], others: [] },
  };
  const evMiss = engine.evaluateRecipeAgainstBag(riceRecipe, { bagCrops: { rice: { n: 1, p: 0, g: 0 } }, ingredientGroups: groupFixture });
  assert.equal(evMiss.hasFarmIngs, true);
  assert.equal(evMiss.allFarmReady, false);
  assert.equal(evMiss.missingFarmSlots, 1);
  assert.equal(evMiss.slotResults[0].qty, 2);

  const evOk = engine.evaluateRecipeAgainstBag(riceRecipe, { bagCrops: { rice: { n: 2, p: 0, g: 0 } }, ingredientGroups: groupFixture });
  assert.equal(evOk.allFarmReady, true);

  const purpleFruit = {
    id: 'test-purple-fruit',
    name: '紫水果测试',
    ingredients: [{ name: '水果', quality: 'purple' }],
  };
  const evFruit = engine.evaluateRecipeAgainstBag(purpleFruit, { bagCrops: {}, ingredientGroups: GROUPS });
  assert.equal(evFruit.slotResults[0].others.length, 0);
  assert.ok(evFruit.slotResults[0].crops.includes('dragonfruit'));

  const nonFarm = {
    id: 'test-nonfarm',
    name: '素荤测试',
    ingredients: [{ name: '素菜/荤菜', quality: 'normal' }],
  };
  const evNonFarm = engine.evaluateRecipeAgainstBag(nonFarm, { bagCrops: {}, ingredientGroups: GROUPS });
  assert.equal(evNonFarm.hasFarmIngs, false);
  assert.equal(evNonFarm.allFarmReady, true);
});

test('computeCropShortages handles both pinned mode and auto purple scan mode', () => {
  const autoScan = engine.computeCropShortages({
    recipeList: RECIPES,
    cropList: CROPS,
    ingredientGroups: GROUPS,
    bagCrops: {},
    pinnedRecipeIds: [],
  });
  assert.equal(autoScan.isPinnedMode, false);
  assert.ok(autoScan.shortages.length > 0);
  assert.ok(autoScan.shortages.every(s => s.quality === 'purple'));

  // 选一道含有农田泛类槽（如 谷物 或 水果）的菜谱
  const targetRecipe = RECIPES.find(r => (r.ingredients || []).some(i => (GROUPS[i.name]?.crops || []).length > 1));
  assert.ok(targetRecipe);
  const pinnedRes = engine.computeCropShortages({
    recipeList: RECIPES,
    cropList: CROPS,
    ingredientGroups: GROUPS,
    bagCrops: {},
    pinnedRecipeIds: [targetRecipe.id],
  });
  assert.equal(pinnedRes.isPinnedMode, true);
  assert.equal(pinnedRes.pinnedCount, 1);
  assert.ok(pinnedRes.shortages.length > 0);
});

test('buildFarmRecommendations produces expected strategies by missing quality mix', () => {
  const mk = (cropId, quality, deficit = 2) => ({ cropId, quality, deficit, recipes: new Set(['测试菜']) });

  // 缺金 + 缺紫母株
  const recGold = engine.buildFarmRecommendations({
    shortages: [mk('wheat', 'gold'), mk('rice', 'gold')],
    bagCrops: {},
    cropList: CROPS,
    cropMaxPlots: 90,
  });
  assert.equal(recGold[0].payload.goal, 'fruitking');
  assert.equal(recGold[1].payload.goal, 'bountiful');

  // 缺 5 种 1 天熟紫 -> exoticK=5
  const rec5 = engine.buildFarmRecommendations({
    shortages: ['wheat', 'rice', 'chili', 'garlic', 'dragonfruit'].map(id => mk(id, 'purple')),
    bagCrops: {},
    cropList: CROPS,
    cropMaxPlots: 90,
  });
  assert.equal(rec5[0].payload.goal, 'both');
  assert.equal(rec5[0].payload.exoticK, 5);
  assert.equal(rec5[1].payload.goal, 'exotic');

  // 仅缺 1 种紫 -> bountiful
  const rec1 = engine.buildFarmRecommendations({
    shortages: [mk('wheat', 'purple')],
    bagCrops: {},
    cropList: CROPS,
    cropMaxPlots: 90,
  });
  assert.equal(rec1.length, 1);
  assert.equal(rec1[0].payload.goal, 'bountiful');

  // 仅缺普通 -> bountiful
  const recNorm = engine.buildFarmRecommendations({
    shortages: [mk('wheat', 'normal')],
    bagCrops: {},
    cropList: CROPS,
    cropMaxPlots: 90,
  });
  assert.equal(recNorm.length, 1);
  assert.equal(recNorm[0].payload.goal, 'bountiful');
});

test('matchesRecipeFilters filters by dishType, level, quality, buff, status, and expanded search', () => {
  const sample = RECIPES.find(r => r.quality === 'gold' && r.level === 9 && r.dishType);
  assert.ok(sample);
  const evMiss = engine.evaluateRecipeAgainstBag(sample, { bagCrops: {}, ingredientGroups: GROUPS });

  assert.equal(engine.matchesRecipeFilters(sample, evMiss, { dishType: sample.dishType, level: 'banquet', quality: 'gold' }, {
    ingredientGroups: GROUPS, cropMap: CROP_MAP, pinnedSet: new Set(),
  }), true);

  assert.equal(engine.matchesRecipeFilters(sample, evMiss, { quality: 'normal' }, {
    ingredientGroups: GROUPS, cropMap: CROP_MAP, pinnedSet: new Set(),
  }), false);

  assert.equal(engine.matchesRecipeFilters(sample, evMiss, { search: sample.name }, {
    ingredientGroups: GROUPS, cropMap: CROP_MAP, pinnedSet: new Set(),
  }), true);

  assert.equal(engine.matchesRecipeFilters(sample, evMiss, { status: 'pinned' }, {
    ingredientGroups: GROUPS, cropMap: CROP_MAP, pinnedSet: new Set([sample.id]),
  }), true);

  assert.equal(engine.matchesRecipeFilters(sample, evMiss, { status: 'pinned' }, {
    ingredientGroups: GROUPS, cropMap: CROP_MAP, pinnedSet: new Set(),
  }), false);

  const searchIndex = engine.buildRecipeSearchIndex(RECIPES, { ingredientGroups: GROUPS, cropMap: CROP_MAP });
  assert.equal(searchIndex.size, RECIPES.length);
  for (const kw of ['甜瓜', '外婆', '翻土', '不存在的关键词xyz']) {
    const withIdx = RECIPES.filter(r => engine.matchesRecipeFilters(r, evMiss, { search: kw }, {
      ingredientGroups: GROUPS, cropMap: CROP_MAP, pinnedSet: new Set(), searchIndex,
    })).map(r => r.id);
    const withoutIdx = RECIPES.filter(r => engine.matchesRecipeFilters(r, evMiss, { search: kw }, {
      ingredientGroups: GROUPS, cropMap: CROP_MAP, pinnedSet: new Set(),
    })).map(r => r.id);
    assert.deepEqual(withIdx, withoutIdx, `searchIndex mismatch for keyword "${kw}"`);
  }
});
