/**
 * 《星布谷地》Tab 2：全岛花圃总控台（挂载 window.Starfarm.features.island）
 */
(function (root) {
  'use strict';

  const getData = () => root.Starfarm.data;
  const getStore = () => root.Starfarm.store;
  const getKit = () => root.Starfarm.kit;
  const getShell = () => root.Starfarm.shell;
  const getSolver = () => root.Starfarm.flowerSolver;
  const getFlowersFeature = () => root.Starfarm.features.flowers;

  const speciesSummaryCache = new Map();

  function getSpeciesSummaryKey(sp, cnt, st) {
    const countsKey = sp.flowers.map(f => cnt[f.id] || 0).join(',');
    const manualFlags = [];
    const prefix = sp.id + ':';
    for (const k of Object.keys(st.manualGrids)) if (k.startsWith(prefix)) manualFlags.push('m:' + k);
    for (const k of Object.keys(st.patchRotations)) if (k.startsWith(prefix) && st.patchRotations[k]) manualFlags.push('r:' + k);
    return `${st.flowerLayoutMode}|${st.flowerPatchR}|${st.flowerPatchC}|${st.optStyle}|${countsKey}|${manualFlags.sort().join(',')}`;
  }

  function computeSpeciesSummaryForIsland(sp) {
    const store = getStore();
    const st = store.state;
    const cnt = store.getSpeciesCounts(sp);
    const cacheKey = getSpeciesSummaryKey(sp, cnt, st);
    const cached = speciesSummaryCache.get(sp.id);
    if (cached && cached.key === cacheKey) return cached.value;

    const totalFlowers = Object.values(cnt).reduce((a, b) => a + (b || 0), 0);
    if (totalFlowers === 0) {
      const empty = { totalFlowers: 0, expectedChildren: 0, expectedNew: 0, expectedByTier: { C: 0, B: 0, A: 0, S: 0 }, zoneCount: 0 };
      speciesSummaryCache.set(sp.id, { key: cacheKey, value: empty });
      return empty;
    }
    const plan = getSolver().planSpecies(sp, cnt, {
      layoutMode: st.flowerLayoutMode,
      patchR: st.flowerPatchR,
      patchC: st.flowerPatchC,
      optStyle: st.optStyle,
      includeOptional: sp.flowers.some(f => f.role === 'optional' && (cnt[f.id] || 0) > 0),
      strictAntiLeak: true,
    });
    const expectedByTier = { C: 0, B: 0, A: 0, S: 0 };
    let expectedChildren = 0;
    let expectedNew = 0;
    const flw = getFlowersFeature();
    for (const z of plan.zones) {
      for (const p of z.patches) {
        const pk = store.patchKey(sp.id, z.recipe.id, p.patchIdx);
        const ev = (!st.manualGrids[pk] && !st.patchRotations[pk] && p.eval)
          ? p.eval
          : flw.getPatchDisplayed(sp, z, p).ev;
        expectedChildren += ev.expectedChildren;
        expectedNew += ev.expectedNew;
        expectedByTier[z.recipe.outTier] += ev.expectedNew;
        expectedByTier[z.flowerA.tier] += ev.expectedCopyA;
        if (z.mode !== 'self') expectedByTier[z.flowerB.tier] += ev.expectedCopyB;
      }
    }
    const value = { totalFlowers, expectedChildren, expectedNew, expectedByTier, zoneCount: plan.zones.length };
    speciesSummaryCache.set(sp.id, { key: cacheKey, value });
    return value;
  }

  function renderIslandCapsOnly() {
    const store = getStore();
    const allReal = getData().getFlowerSpecies().filter(s => s.id !== 'custom');
    const sumTier = { C: 0, B: 0, A: 0, S: 0 };
    let hasPlanetBlue = false;
    let hasGoldBlue = false;

    for (const sp of allReal) {
      const info = computeSpeciesSummaryForIsland(sp);
      const footStat = document.querySelector(`[data-island-stat="${sp.id}"]`);
      if (footStat) {
        footStat.innerHTML = info.expectedChildren > 0
          ? `<strong>期望 ${info.expectedChildren.toFixed(1)} 芽</strong>（白${info.expectedByTier.C.toFixed(1)} / 蓝${info.expectedByTier.B.toFixed(1)} / 紫${info.expectedByTier.A.toFixed(1)} / 金${info.expectedByTier.S.toFixed(1)}）`
          : `暂无有效配对（已填 ${info.totalFlowers} 株）`;
      }
      if (!store.isSpeciesActiveOnIsland(sp) || info.totalFlowers === 0) continue;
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
    getShell().updateIslandBadge();
  }

  function renderIslandCardHTML(sp) {
    const store = getStore();
    const data = getData();
    const tierMeta = data.getTierMeta();
    const colorHex = data.getColorHex();
    const cnt = store.getSpeciesCounts(sp);
    const active = store.isSpeciesActiveOnIsland(sp);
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
            const col = colorHex[f.color] || colorHex.white;
            return `
              <div class="mini-flower-box ${v > 0 ? 'has-val' : ''}" data-mfb="${sp.id}:${f.id}">
                <div class="mini-flower-top">
                  <span style="display:inline-flex;align-items:center;gap:4px">
                    <span class="crop-dot" style="background:${col.petal};border:1px solid ${col.stroke}"></span>
                    ${f.short}
                  </span>
                  <span style="font-size:10px;color:${tierMeta[f.tier].color}">${tierMeta[f.tier].short}</span>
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

  function bindIslandCardEvents(slot) {
    const store = getStore();
    const st = store.state;
    const data = getData();
    const kit = getKit();

    slot.querySelectorAll('[data-toggle-grp]').forEach(b => {
      b.addEventListener('click', () => {
        const gid = b.dataset.toggleGrp;
        st.collapsedGroups[gid] = !st.collapsedGroups[gid];
        render();
      });
    });

    slot.querySelectorAll('[data-isl-toggle]').forEach(chk => {
      chk.addEventListener('change', () => {
        st.activeSpeciesMap[chk.dataset.islToggle] = chk.checked;
        store.save();
        render();
      });
    });

    slot.querySelectorAll('[data-isl-jump]').forEach(btn => {
      btn.addEventListener('click', () => {
        st.speciesId = btn.dataset.islJump;
        getShell().switchTab('flowers');
      });
    });

    const onIslandCountChange = (spId, fid, nextVal) => {
      const sp = data.getSpecies(spId);
      const cnt = store.getSpeciesCounts(sp);
      const prevTot = store.speciesTotalFlowers(sp);
      cnt[fid] = nextVal;
      store.clearSpeciesManualGrids(spId);
      if (prevTot === 0 && nextVal > 0 && st.activeSpeciesMap[spId] === undefined) {
        st.activeSpeciesMap[spId] = true;
        const cardEl = slot.querySelector(`[data-island-card="${spId}"]`);
        const chkEl = slot.querySelector(`[data-isl-toggle="${spId}"]`);
        if (cardEl) cardEl.classList.remove('sealed');
        if (chkEl) {
          chkEl.checked = true;
          const lbl = chkEl.parentElement && chkEl.parentElement.querySelector('span:last-child');
          if (lbl) lbl.textContent = '正在种';
        }
      }
      store.save();
      const box = slot.querySelector(`[data-mfb="${spId}:${fid}"]`);
      if (box) box.classList.toggle('has-val', nextVal > 0);
      renderIslandCapsOnly();
    };

    slot.querySelectorAll('[data-isl-step]').forEach(btn => {
      btn.addEventListener('click', () => {
        const spId = btn.dataset.sp;
        const fid = btn.dataset.fid;
        const cnt = store.getSpeciesCounts(data.getSpecies(spId));
        const next = Math.max(0, Math.min(200, (cnt[fid] || 0) + parseInt(btn.dataset.islStep, 10)));
        const inp = slot.querySelector(`input[data-isl-inp="${spId}:${fid}"]`);
        if (inp) inp.value = String(next);
        onIslandCountChange(spId, fid, next);
      });
    });

    slot.querySelectorAll('input[data-isl-inp]').forEach(inp => {
      const [spId, fid] = inp.dataset.islInp.split(':');
      kit.bindNumericInput(inp, {
        min: 0,
        max: 200,
        onEmpty: () => onIslandCountChange(spId, fid, 0),
        onChange: v => onIslandCountChange(spId, fid, v),
        getResetValue: () => store.getSpeciesCounts(data.getSpecies(spId))[fid] || 0,
      });
    });
  }

  function render() {
    const store = getStore();
    const st = store.state;
    getKit().syncSegActive('#seg-island-view', st.islandView);
    const allReal = getData().getFlowerSpecies().filter(s => s.id !== 'custom');
    const slot = document.getElementById('island-editor-sections');

    if (st.islandView === 'active_only') {
      const actives = allReal.filter(sp => store.isSpeciesActiveOnIsland(sp) && store.speciesTotalFlowers(sp) > 0);
      slot.innerHTML = actives.length
        ? `<div class="island-section-title"><span>🌱 当前正在种的花种（${actives.length} 种）</span></div><div class="island-grid">${actives.map(renderIslandCardHTML).join('')}</div>`
        : '<div class="empty-box"><h3>当前没有正在种的花种</h3><p>切换到「🌱 在种置顶 + 全展开」即可直接给 14 种花填入数量并开启</p></div>';
    } else if (st.islandView === 'grouped') {
      const groups = [
        { id: 'gold', label: '✨ 五大冲金星海花', items: allReal.filter(s => s.category === 'gold') },
        { id: 'starsea_purple', label: '🌌 其余星海紫花（2 种）', items: allReal.filter(s => s.category === 'starsea_purple') },
        { id: 'planet', label: '🏡 七大星球常驻花（7 种）', items: allReal.filter(s => s.category === 'planet') },
      ];
      slot.innerHTML = groups.map(g => {
        const collapsed = !!st.collapsedGroups[g.id];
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
      const actives = allReal.filter(sp => store.isSpeciesActiveOnIsland(sp) && store.speciesTotalFlowers(sp) > 0);
      const restGold = allReal.filter(sp => sp.category === 'gold' && !actives.includes(sp));
      const restOther = allReal.filter(sp => sp.category !== 'gold' && !actives.includes(sp));

      let html = '';
      if (actives.length) {
        html += `<div class="island-section-title"><span>🌱 当前全岛在种区（置顶 · ${actives.length} 种）</span><span class="panel-note">修改任意颜色数量即实时同步上限与排阵页</span></div>`;
        html += `<div class="island-grid">${actives.map(renderIslandCardHTML).join('')}</div>`;
      }
      if (restGold.length) {
        html += '<div class="island-section-title"><span>✨ 其他冲金星海花（直接填数即自动启用）</span></div>';
        html += `<div class="island-grid">${restGold.map(renderIslandCardHTML).join('')}</div>`;
      }
      if (restOther.length) {
        html += '<div class="island-section-title"><span>🌌 星海紫花 &amp; 🏡 星球常驻花（全展开直接填数）</span></div>';
        html += `<div class="island-grid">${restOther.map(renderIslandCardHTML).join('')}</div>`;
      }
      slot.innerHTML = html;
    }

    renderIslandCapsOnly();
    bindIslandCardEvents(slot);
  }

  function bindEvents() {
    document.querySelectorAll('#seg-island-view .seg-btn').forEach(b => {
      b.addEventListener('click', () => {
        getStore().state.islandView = b.dataset.val;
        getStore().save();
        render();
      });
    });
  }

  root.Starfarm = root.Starfarm || {};
  root.Starfarm.features = root.Starfarm.features || {};
  root.Starfarm.features.island = { render, bindEvents };
})(typeof window !== 'undefined' ? window : globalThis);
