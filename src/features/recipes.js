/**
 * 《星布谷地》Tab 4：菜谱攻略 · 背包素材库存 · 缺料推荐种田（挂载 window.Starfarm.features.recipes）
 */
(function (root) {
  'use strict';

  const getData = () => root.Starfarm.data;
  const getStore = () => root.Starfarm.store;
  const getKit = () => root.Starfarm.kit;
  const getShell = () => root.Starfarm.shell;
  const getEngine = () => root.Starfarm.recipeEngine;

  let recipeSearchIndex = null;
  let indexedRecipeList = null;
  let tipsRendered = false;
  let searchDebounceTimer = null;
  let bagDebounceTimer = null;

  function ensureSearchIndex() {
    const data = getData();
    const list = data.getRecipeList();
    if (!recipeSearchIndex || indexedRecipeList !== list) {
      recipeSearchIndex = getEngine().buildRecipeSearchIndex(list, {
        ingredientGroups: data.getIngredientGroups(),
        cropMap: data.getCropMap(),
      });
      indexedRecipeList = list;
    }
    return recipeSearchIndex;
  }

  function updateBagSummaryPill() {
    const store = getStore();
    const crops = getData().getCropList();
    let totalN = 0;
    let totalP = 0;
    let totalG = 0;
    let kinds = 0;
    for (const c of crops) {
      const b = store.getBag(c.id);
      if ((b.n || 0) + (b.p || 0) + (b.g || 0) > 0) kinds++;
      totalN += b.n || 0;
      totalP += b.p || 0;
      totalG += b.g || 0;
    }
    const pinnedCount = (store.state.pinnedRecipeIds || []).length;
    const dock = document.getElementById('recipe-dock-summary');
    if (dock) {
      dock.textContent = `🎒 背包已录 ${kinds}/${crops.length} 种（普${totalN}·紫${totalP}·金${totalG}）｜ ⭐ 备菜 ${pinnedCount} 道`;
    }
  }

  function renderBagInventoryGrid() {
    const store = getStore();
    const grid = document.getElementById('bag-crops-grid');
    updateBagSummaryPill();
    if (!store.state.bagDrawerOpen) return;

    grid.innerHTML = getData().getCropList().map(c => {
      const b = store.getBag(c.id);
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
      const [cid, tier] = inp.dataset.bagInp.split(':');
      const applyVal = val => {
        const b = store.getBag(cid);
        b[tier] = val;
        const card = grid.querySelector(`[data-bag-card="${cid}"]`);
        if (card) card.classList.toggle('has-stock', (b.n || 0) + (b.p || 0) + (b.g || 0) > 0);
        store.save();
        updateBagSummaryPill();
        clearTimeout(bagDebounceTimer);
        bagDebounceTimer = setTimeout(() => {
          renderRecipeGapAndRecommendations();
          renderRecipesGridOnly();
        }, 120);
      };
      getKit().bindNumericInput(inp, {
        min: 0,
        max: 999,
        onEmpty: () => applyVal(0),
        onChange: applyVal,
        getResetValue: () => store.getBag(cid)[tier] || 0,
      });
    });
  }

  function renderRecipeGapAndRecommendations() {
    const slot = document.getElementById('recipe-gap-panel');
    const data = getData();
    const store = getStore();
    const engine = getEngine();
    const cropList = data.getCropList();
    const { isPinnedMode, pinnedCount, shortages } = engine.computeCropShortages({
      recipeList: data.getRecipeList(),
      cropList,
      ingredientGroups: data.getIngredientGroups(),
      bagCrops: store.state.bagCrops,
      pinnedRecipeIds: store.state.pinnedRecipeIds,
    });

    if (shortages.length === 0) {
      slot.innerHTML = `
        <div class="info-banner" style="margin-bottom:0">
          ✅ ${isPinnedMode
            ? `你勾选的 <strong>${pinnedCount} 道备菜清单</strong>所需农田作物素材已全部满足！可直接进游戏开煮，或再勾选 9 级金菜 / 紫菜规划下一轮种植。`
            : `当前背包 ${cropList.length} 种作物的紫色高频菜谱素材已基本备齐！你可以勾选下方具体想做的菜（⭐ 加入备菜清单）进行精准缺料核算。`}
        </div>`;
      return;
    }

    const goldMissing = shortages.filter(x => x.quality === 'gold');
    const purpleMissing = shortages.filter(x => x.quality === 'purple');
    const normalMissing = shortages.filter(x => x.quality === 'normal');

    const summaryText = isPinnedMode
      ? `已选 <strong>${pinnedCount} 道备菜清单</strong> ｜ 共检出 <strong>${shortages.length} 项作物缺口</strong>（🟡缺金 ${goldMissing.length} · 🟣缺紫 ${purpleMissing.length} · 🟢缺普 ${normalMissing.length}）`
      : `当前未选备菜清单，已自动扫描全菜谱高频紫菜缺口：背包有 <strong>${purpleMissing.length} 种</strong>紫色刚需作物库存为 0（按关联紫菜数排序）`;

    const chipsHtml = shortages.slice(0, 16).map(item => {
      const c = data.getCrop(item.cropId);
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

    const recs = engine.buildFarmRecommendations({
      shortages,
      bagCrops: store.state.bagCrops,
      cropList,
      cropMaxPlots: store.state.cropMaxPlots,
    });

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
                const c = data.getCrop(cid);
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
        if (!rec) return;
        store.applyFarmRecommendation(rec.payload);
        getShell().switchTab('crops');
        root.scrollTo({ top: 0, behavior: 'smooth' });
        getShell().showToast(`✅ 已一键套用「${rec.payload.title}」到农田排阵！`);
      });
    });
  }

  function renderIngSlotHTML(s) {
    const data = getData();
    const store = getStore();
    const qLbl = getEngine().qualityShortLabel(s.quality);
    const qTag = s.quality === 'gold' ? '【金】' : (s.quality === 'purple' ? '【紫】' : '');
    const qtyTag = s.qty > 1 ? ` ×${s.qty}` : '';
    let statusHtml = '<span class="ing-status-nonfarm">钓鱼/采集/商店</span>';
    if (s.isFarmable) {
      statusHtml = s.satisfied
        ? `<span class="ing-status-ok">✅ 背包已有 ${s.totalStock}</span>`
        : `<span class="ing-status-miss">⚠️ 缺 ${s.qty - s.totalStock}（有${s.totalStock}）</span>`;
    }

    const cropPills = (s.crops || []).map(cid => {
      const c = data.getCrop(cid);
      const have = store.getBagQty(cid, s.quality);
      const cls = s.isFarmable ? (have >= s.qty ? 'has-it' : (have > 0 ? '' : 'lack-it')) : '';
      return `<span class="usable-crop-pill ${cls}"><img class="crop-icon-sm" style="width:16px;height:16px" src="${c.icon}" alt="${c.name}" width="16" height="16" loading="lazy" decoding="async" />${c.name}${s.isFarmable ? `(${qLbl}:${have})` : ''}</span>`;
    }).join('');
    const otherPills = (s.others || []).map(o => `<span class="usable-other-pill">${o}</span>`).join('');
    const purpleWarn = (s.quality !== 'normal' && s.grp && s.grp.purpleOnlyCrops && (s.grp.others || []).length > 0)
      ? `<span style="font-size:10px;color:var(--violet);font-weight:700">※仅地里作物可变${qLbl}，果树不可</span>` : '';

    return `
      <div class="ing-slot-box iq-${s.quality}">
        <div class="ing-slot-top">
          <span>${s.name}${qTag}${qtyTag}</span>
          ${statusHtml}
        </div>
        <div class="ing-usable-row">${cropPills}${otherPills}${purpleWarn}</div>
      </div>`;
  }

  function renderRecipeCardHTML(r, ev, isPinned) {
    const qLabel = r.quality === 'gold' ? '🟡 金菜' : (r.quality === 'purple' ? '🟣 紫菜' : '普通');
    const meatCls = r.meatType === '素菜' ? 'veg' : (r.meatType === '荤菜' ? 'meat' : (r.meatType === '荤素' ? 'mix' : ''));
    const ingsHtml = ev.slotResults.length > 0
      ? ev.slotResults.map(renderIngSlotHTML).join('')
      : `<div class="ing-slot-box"><div class="ing-slot-top"><span>${r.note || '大宴席系列菜谱'}</span></div></div>`;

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
  }

  function renderRecipesGridOnly() {
    const data = getData();
    const store = getStore();
    const st = store.state;
    const kit = getKit();
    const engine = getEngine();

    if (!tipsRendered) {
      const tips = data.getRecipeTips();
      document.getElementById('recipe-tips-strip').innerHTML = tips.map(t => `<div class="crop-tip-item">🍳 ${t}</div>`).join('');
      const tipsCount = document.getElementById('recipe-tips-count');
      if (tipsCount) tipsCount.textContent = tips.length ? `(${tips.length})` : '';
      tipsRendered = true;
    }

    kit.syncSegActive('#seg-recipe-dishtype', st.recipeDishTypeFilter);
    kit.syncSegActive('#seg-recipe-level', st.recipeLevelFilter);
    kit.syncSegActive('#seg-recipe-quality', st.recipeQualityFilter);
    kit.syncSegActive('#seg-recipe-status', st.recipeStatusFilter);
    document.getElementById('sel-recipe-buff').value = st.recipeBuffFilter;
    getShell().syncWorkbenchUI();

    const recipeList = data.getRecipeList();
    const ingredientGroups = data.getIngredientGroups();
    const cropMap = data.getCropMap();
    const pinnedSet = new Set(st.pinnedRecipeIds || []);
    const searchIndex = ensureSearchIndex();
    const filters = {
      dishType: st.recipeDishTypeFilter,
      level: st.recipeLevelFilter,
      quality: st.recipeQualityFilter,
      status: st.recipeStatusFilter,
      buff: st.recipeBuffFilter,
      search: st.recipeSearch,
    };

    const matched = [];
    for (const r of recipeList) {
      const ev = engine.evaluateRecipeAgainstBag(r, { bagCrops: st.bagCrops, ingredientGroups });
      if (engine.matchesRecipeFilters(r, ev, filters, { ingredientGroups, cropMap, pinnedSet, searchIndex })) {
        matched.push({ r, ev });
      }
    }

    document.getElementById('recipe-count-badge').textContent = `${matched.length} / ${recipeList.length}`;
    const grid = document.getElementById('recipes-grid');
    if (matched.length === 0) {
      grid.innerHTML = '<div class="empty-box" style="grid-column:1/-1"><h3>🍳 没有符合筛选条件的菜谱</h3><p>试试清空搜索词或切换上方等级/状态筛选条件</p></div>';
      return;
    }

    grid.innerHTML = matched.map(({ r, ev }) => renderRecipeCardHTML(r, ev, pinnedSet.has(r.id))).join('');
  }

  function renderMiracleFeast() {
    const box = document.getElementById('miracle-body');
    if (!box) return;
    const m = getData().getRecipeMiracle();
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

  function render() {
    renderBagInventoryGrid();
    renderRecipeGapAndRecommendations();
    renderRecipesGridOnly();
    renderMiracleFeast();
    updateBagSummaryPill();
    getShell().syncWorkbenchUI();
  }

  function bindEvents() {
    const store = getStore();
    const st = store.state;
    const shell = getShell();
    const data = getData();

    document.getElementById('btn-toggle-mobile-recipe-filters').addEventListener('click', () => {
      st.mobileRecipeFilterOpen = !st.mobileRecipeFilterOpen;
      shell.syncWorkbenchUI();
      if (st.mobileRecipeFilterOpen) {
        const sb = document.getElementById('recipe-sidebar');
        if (sb) requestAnimationFrame(() => sb.scrollIntoView({ behavior: 'smooth', block: 'start' }));
      }
    });
    const btnCloseSide = document.getElementById('btn-close-recipe-sidebar');
    if (btnCloseSide) btnCloseSide.addEventListener('click', () => { st.mobileRecipeFilterOpen = false; shell.syncWorkbenchUI(); });
    const btnResetFilters = document.getElementById('btn-reset-recipe-filters');
    if (btnResetFilters) {
      btnResetFilters.addEventListener('click', () => {
        st.recipeSearch = '';
        st.recipeDishTypeFilter = 'all';
        st.recipeLevelFilter = 'all';
        st.recipeQualityFilter = 'all';
        st.recipeStatusFilter = 'all';
        st.recipeBuffFilter = 'all';
        const inp = document.getElementById('inp-recipe-search');
        if (inp) inp.value = '';
        const clr = document.getElementById('btn-clear-recipe-search');
        if (clr) clr.classList.add('hidden');
        renderRecipesGridOnly();
      });
    }

    document.getElementById('btn-toggle-bag').addEventListener('click', () => {
      st.bagDrawerOpen = !st.bagDrawerOpen;
      if (st.bagDrawerOpen) renderBagInventoryGrid();
      shell.syncWorkbenchUI();
    });
    document.getElementById('btn-toggle-gap').addEventListener('click', () => {
      st.gapDrawerOpen = !st.gapDrawerOpen;
      if (st.gapDrawerOpen) renderRecipeGapAndRecommendations();
      shell.syncWorkbenchUI();
    });
    document.getElementById('btn-clear-bag').addEventListener('click', () => {
      st.bagCrops = {};
      store.save();
      render();
      shell.showToast('已清空背包作物库存');
    });

    const applyPinPreset = (filterFn, msgFn) => {
      st.pinnedRecipeIds = data.getRecipeList().filter(filterFn).map(r => r.id);
      st.gapDrawerOpen = true;
      store.save();
      updateBagSummaryPill();
      shell.syncWorkbenchUI();
      renderRecipeGapAndRecommendations();
      renderRecipesGridOnly();
      shell.showToast(msgFn(st.pinnedRecipeIds.length));
    };

    document.getElementById('btn-pin-purple-core').addEventListener('click', () => {
      const coreNames = ['外婆菜饭', '时蔬烧烤派对', '三色果米糕', '三色蔬焗饭', '鱼蔬大拉面', '握鱼大手卷', '火龙果芒酪酪', '蓝莓厚乳松饼'];
      applyPinPreset(r => coreNames.includes(r.name), n => `⭐ 已一键勾选 ${n} 道常用紫菜刚需`);
    });
    document.getElementById('btn-pin-lv9-gold').addEventListener('click', () => {
      applyPinPreset(r => r.level === 9, n => `👑 已一键勾选全部 ${n} 道 9 级梦幻金菜`);
    });
    document.getElementById('btn-clear-pins').addEventListener('click', () => {
      st.pinnedRecipeIds = [];
      store.save();
      updateBagSummaryPill();
      renderRecipeGapAndRecommendations();
      renderRecipesGridOnly();
      shell.showToast('已清空备菜清单');
    });

    const inpRecSearch = document.getElementById('inp-recipe-search');
    const btnClearSearch = document.getElementById('btn-clear-recipe-search');
    inpRecSearch.addEventListener('input', () => {
      st.recipeSearch = inpRecSearch.value;
      btnClearSearch.classList.toggle('hidden', !st.recipeSearch);
      clearTimeout(searchDebounceTimer);
      searchDebounceTimer = setTimeout(renderRecipesGridOnly, 100);
    });
    btnClearSearch.addEventListener('click', () => {
      clearTimeout(searchDebounceTimer);
      st.recipeSearch = '';
      inpRecSearch.value = '';
      btnClearSearch.classList.add('hidden');
      renderRecipesGridOnly();
    });

    const recipesGridEl = document.getElementById('recipes-grid');
    if (recipesGridEl) {
      recipesGridEl.addEventListener('click', e => {
        const btn = e.target.closest('[data-pin-recipe]');
        if (!btn) return;
        const rid = btn.dataset.pinRecipe;
        if (!st.pinnedRecipeIds) st.pinnedRecipeIds = [];
        const idx = st.pinnedRecipeIds.indexOf(rid);
        if (idx >= 0) st.pinnedRecipeIds.splice(idx, 1);
        else st.pinnedRecipeIds.push(rid);
        store.save();
        updateBagSummaryPill();
        renderRecipeGapAndRecommendations();
        renderRecipesGridOnly();
      });
    }

    document.querySelectorAll('#seg-recipe-dishtype .seg-btn').forEach(b => {
      b.addEventListener('click', () => {
        st.recipeDishTypeFilter = b.dataset.val;
        renderRecipesGridOnly();
        if (root.innerWidth <= 768) {
          b.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
        }
      });
    });
    document.querySelectorAll('#seg-recipe-level .seg-btn').forEach(b => {
      b.addEventListener('click', () => { st.recipeLevelFilter = b.dataset.val; renderRecipesGridOnly(); });
    });
    document.querySelectorAll('#seg-recipe-quality .seg-btn').forEach(b => {
      b.addEventListener('click', () => { st.recipeQualityFilter = b.dataset.val; renderRecipesGridOnly(); });
    });
    document.querySelectorAll('#seg-recipe-status .seg-btn').forEach(b => {
      b.addEventListener('click', () => { st.recipeStatusFilter = b.dataset.val; renderRecipesGridOnly(); });
    });
    document.getElementById('sel-recipe-buff').addEventListener('change', e => {
      st.recipeBuffFilter = e.target.value;
      renderRecipesGridOnly();
    });
  }

  root.Starfarm = root.Starfarm || {};
  root.Starfarm.features = root.Starfarm.features || {};
  root.Starfarm.features.recipes = { render, bindEvents };
})(typeof window !== 'undefined' ? window : globalThis);
