/**
 * 《星布谷地》菜谱纯业务深度模块（无 DOM 依赖，双端 UMD：浏览器挂载 window.Starfarm.recipeEngine，Node 支持 module.exports）
 */
(function (root, factory) {
  const api = factory();
  if (typeof root !== 'undefined' && root) {
    root.Starfarm = root.Starfarm || {};
    root.Starfarm.recipeEngine = api;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  function getBagEntry(bagCrops, cropId) {
    const entry = bagCrops && bagCrops[cropId];
    return entry || { n: 0, p: 0, g: 0 };
  }

  function getBagQty(bagCrops, cropId, quality) {
    const b = getBagEntry(bagCrops, cropId);
    if (quality === 'gold') return b.g || 0;
    if (quality === 'purple') return b.p || 0;
    return b.n || 0;
  }

  function qualityShortLabel(quality) {
    if (quality === 'gold') return '金';
    if (quality === 'purple') return '紫';
    return '普';
  }

  function evaluateRecipeAgainstBag(recipe, ctx) {
    const bagCrops = (ctx && ctx.bagCrops) || {};
    const ingredientGroups = (ctx && ctx.ingredientGroups) || {};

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
      const grp = ingredientGroups[slot.name] || { crops: [], others: [] };
      const crops = grp.crops || [];
      const others = (slot.quality !== 'normal' && grp.purpleOnlyCrops) ? [] : (grp.others || []);
      const isFarmable = crops.length > 0 && slot.name !== '素菜/荤菜';

      if (!isFarmable) {
        return { ...slot, crops, others, grp, isFarmable: false, satisfied: true, totalStock: 0 };
      }

      hasFarmIngs = true;
      let totalStock = 0;
      for (const cid of crops) totalStock += getBagQty(bagCrops, cid, slot.quality);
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

  function makeCropLookup(cropList) {
    const map = {};
    for (const c of (cropList || [])) map[c.id] = c;
    return id => map[id] || (cropList && cropList[0]) || { id, name: id, days: 1 };
  }

  function computeCropShortages(params) {
    const recipeList = (params && params.recipeList) || [];
    const cropList = (params && params.cropList) || [];
    const ingredientGroups = (params && params.ingredientGroups) || {};
    const bagCrops = (params && params.bagCrops) || {};
    const pinnedRecipeIds = (params && params.pinnedRecipeIds) || [];
    const getCrop = makeCropLookup(cropList);

    const pinnedSet = new Set(pinnedRecipeIds);
    const pinnedRecipes = recipeList.filter(r => pinnedSet.has(r.id));
    const isPinnedMode = pinnedRecipes.length > 0;

    // shortage entries: key = `${cropId}:${quality}` -> { cropId, quality, need, have, deficit, recipes: Set }
    const map = {};
    const addNeed = (cid, q, amount, rName) => {
      const k = `${cid}:${q}`;
      if (!map[k]) {
        map[k] = { cropId: cid, quality: q, need: 0, have: getBagQty(bagCrops, cid, q), deficit: 0, recipes: new Set() };
      }
      map[k].need += amount;
      if (rName) map[k].recipes.add(rName);
    };

    if (isPinnedMode) {
      // 模式 A：按玩家勾选的 ⭐ 备菜清单精确核算总缺口
      const catDemands = {}; // `${slotName}:${quality}` -> { name, quality, crops, qty, recipes }
      for (const r of pinnedRecipes) {
        const ev = evaluateRecipeAgainstBag(r, { bagCrops, ingredientGroups });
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
        for (const cid of cd.crops) poolHave += getBagQty(bagCrops, cid, cd.quality);
        if (poolHave < cd.qty) {
          const sortedCrops = cd.crops.slice().sort((a, b) => getCrop(a).days - getCrop(b).days);
          const pick = sortedCrops[0];
          const k = `${pick}:${cd.quality}`;
          if (!map[k]) {
            map[k] = { cropId: pick, quality: cd.quality, need: 0, have: getBagQty(bagCrops, pick, cd.quality), deficit: 0, recipes: new Set() };
          }
          map[k].need += (cd.qty - poolHave);
          for (const rn of cd.recipes) map[k].recipes.add(`${rn}(${cd.name})`);
        }
      }
      for (const entry of Object.values(map)) {
        entry.deficit = Math.max(0, entry.need - entry.have);
      }
    } else {
      // 模式 B：未勾选清单时，自动统计全菜谱对作物的「紫品质」刚需，标出当前紫库存为 0 的缺口
      const purpleUse = {};
      for (const r of recipeList) {
        if (r.level === 'assorted' || r.level === 'feast') continue;
        for (const ing of (r.ingredients || [])) {
          if (ing.quality !== 'purple') continue;
          const grp = ingredientGroups[ing.name];
          if (!grp || !grp.crops || grp.crops.length === 0) continue;
          const targets = grp.crops.length <= 3 ? grp.crops : [];
          for (const cid of targets) {
            if (!purpleUse[cid]) purpleUse[cid] = new Set();
            purpleUse[cid].add(r.name);
          }
        }
      }
      for (const c of cropList) {
        const haveP = getBagQty(bagCrops, c.id, 'purple');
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

  function buildFarmRecommendations(params) {
    const shortages = (params && params.shortages) || [];
    const bagCrops = (params && params.bagCrops) || {};
    const cropList = (params && params.cropList) || [];
    const cropMaxPlots = (params && params.cropMaxPlots) || 90;
    const getCrop = makeCropLookup(cropList);

    const goldMissing = shortages.filter(x => x.quality === 'gold');
    const purpleMissing = shortages.filter(x => x.quality === 'purple');
    const normalMissing = shortages.filter(x => x.quality === 'normal');

    const recs = [];

    if (goldMissing.length > 0) {
      const fkIds = goldMissing.map(x => x.cropId).slice(0, 6);
      const lackMotherNames = fkIds.filter(cid => getBagQty(bagCrops, cid, 'purple') < 2).map(cid => getCrop(cid).name);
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

    const purplePoolIds = [];
    for (const x of purpleMissing) {
      if (!purplePoolIds.includes(x.cropId)) purplePoolIds.push(x.cropId);
    }
    for (const x of goldMissing) {
      if (getBagQty(bagCrops, x.cropId, 'purple') < 2 && !purplePoolIds.includes(x.cropId)) purplePoolIds.push(x.cropId);
    }

    if (purplePoolIds.length >= 4) {
      const topSingle = purplePoolIds[0];
      const allDay1 = purplePoolIds.every(id => getCrop(id).days === 1);
      let k = 9;
      if (allDay1 && purplePoolIds.length <= 5) k = 5;
      else if (purplePoolIds.length <= 5) k = 4;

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
        desc: `把 ${cropMaxPlots} 格全铺成 ${k} 色零同类混种（优先覆盖最缺的 ${purplePoolIds.slice(0, k).map(id => getCrop(id).name).join('、')}），每茬同时刷多种紫菜紫果！`,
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

    return recs;
  }

  function buildRecipeSearchIndex(recipeList, ctx) {
    const ingredientGroups = (ctx && ctx.ingredientGroups) || {};
    const cropMap = (ctx && ctx.cropMap) || {};
    const index = new Map();
    for (const recipe of (recipeList || [])) {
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
          const grp = ingredientGroups[i.name];
          const cropNames = grp ? (grp.crops || []).map(cid => (cropMap[cid] ? cropMap[cid].name : cid)).join(' ') : '';
          const otherNames = grp ? (grp.others || []).join(' ') : '';
          return `${i.name} ${cropNames} ${otherNames}`;
        }),
      ].join(' ').toLowerCase();
      index.set(recipe.id, hay);
    }
    return index;
  }

  function matchesRecipeFilters(recipe, evalRes, filters, ctx) {
    const f = filters || {};
    const ingredientGroups = (ctx && ctx.ingredientGroups) || {};
    const cropMap = (ctx && ctx.cropMap) || {};
    const pinnedSet = (ctx && ctx.pinnedSet) || new Set();
    const searchIndex = ctx && ctx.searchIndex;

    if (f.dishType && f.dishType !== 'all' && recipe.dishType !== f.dishType) return false;
    const lv = f.level || 'all';
    if (lv === 'simple' && !(typeof recipe.level === 'number' && recipe.level <= 4)) return false;
    if (lv === 'sign' && !(typeof recipe.level === 'number' && recipe.level >= 5 && recipe.level <= 7)) return false;
    if (lv === 'banquet' && !(typeof recipe.level === 'number' && recipe.level >= 8 && recipe.level <= 9)) return false;
    if (lv === 'secret' && recipe.level !== 'secret') return false;
    if (lv === 'feast' && recipe.level !== 'feast') return false;
    if (lv === 'assorted' && recipe.level !== 'assorted') return false;

    if (f.quality && f.quality !== 'all' && recipe.quality !== f.quality) return false;
    if (f.buff && f.buff !== 'all' && recipe.buffType !== f.buff) return false;

    const isPinned = pinnedSet.has(recipe.id);
    if (f.status === 'ready' && !(evalRes.hasFarmIngs && evalRes.allFarmReady)) return false;
    if (f.status === 'missing' && !(evalRes.hasFarmIngs && !evalRes.allFarmReady)) return false;
    if (f.status === 'pinned' && !isPinned) return false;

    const q = (f.search || '').trim().toLowerCase();
    if (q) {
      const hay = searchIndex && searchIndex.has(recipe.id)
        ? searchIndex.get(recipe.id)
        : [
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
            const grp = ingredientGroups[i.name];
            const cropNames = grp ? (grp.crops || []).map(cid => (cropMap[cid] ? cropMap[cid].name : cid)).join(' ') : '';
            const otherNames = grp ? (grp.others || []).join(' ') : '';
            return `${i.name} ${cropNames} ${otherNames}`;
          }),
        ].join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  }

  return {
    getBagEntry,
    getBagQty,
    qualityShortLabel,
    evaluateRecipeAgainstBag,
    computeCropShortages,
    buildFarmRecommendations,
    buildRecipeSearchIndex,
    matchesRecipeFilters,
  };
});
