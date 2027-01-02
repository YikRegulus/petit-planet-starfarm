/**
 * 《星布谷地》Tab 1：鲜花杂交最优排阵工作台（挂载 window.Starfarm.features.flowers）
 */
(function (root) {
  'use strict';

  const getData = () => root.Starfarm.data;
  const getStore = () => root.Starfarm.store;
  const getKit = () => root.Starfarm.kit;
  const getShell = () => root.Starfarm.shell;
  const getSolver = () => root.Starfarm.flowerSolver;

  function resolveZoneFlower(z, cellSym) {
    if (!cellSym) return null;
    return cellSym === 'A' ? z.flowerA : z.flowerB;
  }

  function getPatchDisplayed(sp, z, p) {
    const store = getStore();
    const solver = getSolver();
    const pk = store.patchKey(sp.id, z.recipe.id, p.patchIdx);
    const isManual = !!store.state.manualGrids[pk];
    if (!isManual && !store.state.patchRotations[pk] && p.eval) {
      return { pk, grid: p.grid, ev: p.eval, isManual: false };
    }
    let grid = isManual ? store.state.manualGrids[pk] : p.grid;
    if (!isManual && store.state.patchRotations[pk]) grid = solver.rotateGrid90(grid);
    const ev = solver.evaluateGrid(grid, z.mode);
    return { pk, grid, ev, isManual };
  }

  function buildPatchDisplayCache(sp, plan) {
    const cache = new Map();
    let realExpChildren = 0;
    let realExpNew = 0;
    let realInvalid = 0;
    let warnInvalid = 0;
    let totalPatchCount = 0;
    for (const z of plan.zones) {
      for (const p of z.patches) {
        const disp = getPatchDisplayed(sp, z, p);
        cache.set(disp.pk, disp);
        realExpChildren += disp.ev.expectedChildren;
        realExpNew += disp.ev.expectedNew;
        realInvalid += disp.ev.invalidEdges;
        if (p.tag !== 'dual_align' || disp.isManual) warnInvalid += disp.ev.invalidEdges;
        totalPatchCount++;
      }
    }
    return { cache, realExpChildren, realExpNew, realInvalid, warnInvalid, totalPatchCount };
  }

  function updateMobileSummary(cachedExpChildren) {
    const flwSum = document.getElementById('mobile-flower-summary');
    const flwFoot = document.getElementById('flower-sheet-footer-meta');
    if (!flwSum && !flwFoot) return;
    const store = getStore();
    const data = getData();
    if (!data.isLoaded('flowers')) return;
    const sp = data.getSpecies(store.state.speciesId);
    const total = store.speciesTotalFlowers(sp);
    const layoutShort = store.state.flowerLayoutMode === 'patch'
      ? getKit().formatDimPair(store.state.flowerPatchC, store.state.flowerPatchR)
      : '纯自由';
    const islandTxt = sp.id === 'custom' ? '自由计算' : (store.isSpeciesActiveOnIsland(sp) ? '在种中' : '已封地');
    const expC = typeof cachedExpChildren === 'number'
      ? cachedExpChildren
      : (store.state.currentPlan
        ? store.state.currentPlan.zones.reduce((s, z) => s + z.patches.reduce((ps, p) => ps + getPatchDisplayed(sp, z, p).ev.expectedChildren, 0), 0)
        : 0);
    if (flwSum) {
      flwSum.innerHTML = `<span class="mwb-title">${sp.icon} ${sp.name} · ${total} 株</span><span class="mwb-meta">${layoutShort} · 期望 ${expC.toFixed(1)} 芽 · ${islandTxt}</span>`;
    }
    if (flwFoot) flwFoot.textContent = `${sp.name} · ${total}株 · ~${expC.toFixed(1)}芽`;
  }

  function renderSpeciesSelectorBar() {
    const data = getData();
    const store = getStore();
    const species = data.getFlowerSpecies();
    const groups = [
      { label: '五大冲金', items: species.filter(s => s.category === 'gold') },
      { label: '星海紫花', items: species.filter(s => s.category === 'starsea_purple') },
      { label: '星球常驻', items: species.filter(s => s.category === 'planet') },
      { label: '自由计算', items: species.filter(s => s.category === 'custom') },
    ];
    const wrap = document.getElementById('species-selector-bar');
    wrap.innerHTML = groups.map(g => `
      <div class="sp-group-row">
        <span class="sp-group-label">${g.label}</span>
        ${g.items.map(sp => {
          const active = sp.id === store.state.speciesId;
          const onIsland = store.isSpeciesActiveOnIsland(sp) && store.speciesTotalFlowers(sp) > 0;
          return `
            <button class="sp-chip ${active ? 'active' : ''}" data-pick-sp="${sp.id}">
              <span>${sp.icon}</span><span>${sp.name}</span>
              ${onIsland ? '<span class="chip-dot" title="全岛在种中"></span>' : ''}
            </button>`;
        }).join('')}
      </div>`).join('');

    wrap.querySelectorAll('[data-pick-sp]').forEach(btn => {
      btn.addEventListener('click', () => {
        const st = store.state;
        st.speciesId = btn.dataset.pickSp;
        st.patchRotations = {};
        st.editModePatches = {};
        st.pickedCell = {};
        st.selectedCell = {};
        st.checkedRows = {};
        renderSpeciesSelectorBar();
        renderFlowerControls();
        recomputeFlowers();
      });
    });
  }

  function syncFlowerPresetButtons() {
    const st = getStore().state;
    const cur = (st.flowerPatchR && st.flowerPatchC) ? `${st.flowerPatchR}x${st.flowerPatchC}` : '';
    document.querySelectorAll('[data-flw-preset]').forEach(b => {
      b.classList.toggle('active-preset', cur !== '' && b.dataset.flwPreset === cur);
    });
  }

  function updateFlowerCardVisual(fid, val, sp) {
    const card = document.querySelector(`.flower-input-card[data-card-fid="${fid}"]`);
    if (!card) return;
    const f = sp.flowers.find(x => x.id === fid);
    const t = getData().getTierMeta()[f.tier];
    card.classList.toggle('has-value', val > 0);
    card.style.borderColor = val > 0 ? t.border : 'var(--border)';
  }

  function renderFlowerFlowchart(sp) {
    const tierMeta = getData().getTierMeta();
    const colorHex = getData().getColorHex();
    document.getElementById('flow-title').textContent = `${sp.icon} ${sp.name} · 杂交合成路线`;
    document.getElementById('flowchart-canvas').innerHTML = sp.flowchart.map(row => `
      <div class="flow-row">
        ${row.map(item => {
          if (item.arrow) return `<span class="flow-arrow">${item.arrow}</span>`;
          const t = tierMeta[item.tier] || tierMeta.C;
          const col = colorHex[item.color] || colorHex.white;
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
  }

  function renderFlowerControls() {
    const data = getData();
    const store = getStore();
    const kit = getKit();
    const st = store.state;
    const sp = data.getSpecies(st.speciesId);
    const counts = store.getSpeciesCounts(sp);
    const tierMeta = data.getTierMeta();
    const colorHex = data.getColorHex();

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
      const on = store.isSpeciesActiveOnIsland(sp);
      chkIsland.checked = on;
      lblIsland.textContent = on ? '全岛在种中' : '已铺砖封地';
    }

    renderFlowerFlowchart(sp);

    const grid = document.getElementById('flower-inputs-grid');
    grid.innerHTML = sp.flowers.map(f => {
      const t = tierMeta[f.tier];
      const val = counts[f.id] || 0;
      return `
        <div class="flower-input-card ${val > 0 ? 'has-value' : ''}" data-card-fid="${f.id}" style="border-color:${val > 0 ? t.border : 'var(--border)'}">
          <div class="flower-input-top">
            <span class="flower-label">${kit.flowerSVG(colorHex, f.color, 20)}<span>${f.name}</span></span>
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

    const applyFlowerCountInput = (fid, nextVal) => {
      const prevVal = counts[fid] || 0;
      const prevTot = store.speciesTotalFlowers(sp);
      counts[fid] = nextVal;
      if (sp.id !== 'custom' && prevTot === 0 && nextVal > 0 && st.activeSpeciesMap[sp.id] === undefined) {
        st.activeSpeciesMap[sp.id] = true;
        chkIsland.checked = true;
        lblIsland.textContent = '全岛在种中';
      }
      const fMeta = sp.flowers.find(x => x.id === fid);
      if (fMeta && fMeta.role === 'optional' && prevVal === 0 && nextVal > 0 && !st.includeOptional) {
        st.includeOptional = true;
        document.getElementById('chk-optional').checked = true;
      }
      store.clearSpeciesManualGrids(sp.id);
      updateFlowerCardVisual(fid, nextVal, sp);
      store.save();
      recomputeFlowers();
    };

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
      const fid = inp.dataset.inputFid;
      kit.bindNumericInput(inp, {
        min: 0,
        max: 200,
        syncOnChange: true,
        onEmpty: () => applyFlowerCountInput(fid, 0),
        onChange: next => applyFlowerCountInput(fid, next),
        getResetValue: () => { store.save(); return counts[fid] || 0; },
      });
    });

    kit.syncSegActive('#seg-flower-layout', st.flowerLayoutMode);
    document.getElementById('flower-patch-options').classList.toggle('hidden', st.flowerLayoutMode !== 'patch');
    document.getElementById('inp-flw-pr').value = st.flowerPatchR ? String(st.flowerPatchR) : '';
    document.getElementById('inp-flw-pc').value = st.flowerPatchC ? String(st.flowerPatchC) : '';
    syncFlowerPresetButtons();

    kit.syncSegActive('#seg-opt-style', st.optStyle);
    document.getElementById('wrap-optional-toggle').classList.toggle('hidden', !sp.recipes.some(r => r.optional));
    document.getElementById('chk-optional').checked = st.includeOptional;
  }

  function buildFlowerInspector(z, grid, ev, sel, isEdit, picked) {
    const colLabel = getKit().colLabel;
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

  function renderFlowerKpi(sp, plan, stats, isExactFlowerPatch, flwDimText) {
    const tierMeta = getData().getTierMeta();
    const totalUsedAll = sp.flowers.reduce((s, f) => s + (plan.used[f.id] || 0), 0);
    const totalInputAll = sp.flowers.reduce((s, f) => s + (plan.counts[f.id] || 0), 0);
    const topGoal = plan.zones.length > 0
      ? `${plan.zones[0].recipe.outName}（${tierMeta[plan.zones[0].recipe.outTier].short}）`
      : '暂无有效分区';

    document.getElementById('flower-kpi-row').innerHTML = `
      <div class="kpi-card c-rose">
        <span class="kpi-label">日均期望产出</span>
        <span class="kpi-val rose">${stats.realExpChildren.toFixed(1)} 芽<span class="kpi-sub">新色~${stats.realExpNew.toFixed(1)}</span></span>
      </div>
      <div class="kpi-card c-emerald">
        <span class="kpi-label">排阵分区</span>
        <span class="kpi-val emerald">${isExactFlowerPatch ? `${stats.totalPatchCount} 片 (${flwDimText})` : `${plan.zones.length} 个区`}</span>
      </div>
      <div class="kpi-card c-sky">
        <span class="kpi-label">已排花株</span>
        <span class="kpi-val sky">${totalUsedAll} / ${totalInputAll} 朵</span>
      </div>
      <div class="kpi-card c-amber">
        <span class="kpi-label">最高目标</span>
        <span class="kpi-val amber">${topGoal}</span>
      </div>`;
  }

  function renderFlowerStatusBar(sp, plan, stats, isExactFlowerPatch, flwDimText) {
    const st = getStore().state;
    const bar = document.getElementById('flower-status-bar');
    if (plan.zones.length === 0) {
      bar.className = 'info-banner warn';
      bar.innerHTML = '⚠️ 当前花株数量不足以构成合法杂交（纯自交至少 2 株；异色杂交需双方各 ≥1 株），请在上方填入花株数量。';
      return;
    }
    const remParts = sp.flowers.filter(f => (plan.remaining[f.id] || 0) > 0).map(f => `${f.name} 结余 ${plan.remaining[f.id]} 朵`);
    const hasOpt = plan.zones.some(z => z.recipe.optional);
    bar.className = (hasOpt || stats.warnInvalid > 0) ? 'info-banner warn' : 'info-banner';
    const parts = [];
    if (isExactFlowerPatch) {
      parts.push(`当前按 <strong>${flwDimText} 单片花圃</strong> 铺设，共拆为 <strong>${stats.totalPatchCount} 片</strong>独立花圃`);
    } else if (st.flowerLayoutMode === 'patch') {
      parts.push(`当前为 <strong>${flwDimText}</strong> 约束布局（留空维度默认不限），共 ${plan.zones.length} 个花区`);
    } else {
      const styleLabel = st.optStyle === 'max_exp' ? '省花最大期望 (竖摆1v1)' : '省地好浇水 (AB对齐双排)';
      parts.push(`当前为 <strong>${styleLabel}</strong> 模式，共 ${plan.zones.length} 个花区`);
    }
    if (stats.warnInvalid > 0) {
      parts.push(`⚠️ 存在 <strong>${stats.warnInvalid} 处同色干扰</strong>（会稀释配对成功率）`);
    } else if (stats.realInvalid > 0 && st.optStyle === 'dual_align') {
      parts.push('✅ AB 对齐双排（充裕花自动封口/切段 · 6 格水壶满浇）');
    } else {
      parts.push('✅ 0 同色干扰');
    }
    parts.push(remParts.length ? `未用结余：${remParts.join('、')}` : '全部输入花株已 100% 用完');
    if (hasOpt) parts.push('<strong>⚠ 已开启图鉴支线，出花后请撤掉防抢每日 10 蓝上限</strong>');
    bar.innerHTML = `${(hasOpt || stats.warnInvalid > 0) ? '⚠️' : '✅'} ${parts.join(' ｜ ')}`;
  }

  function renderFlowerPatchHTML(z, p, pi, disp) {
    const st = getStore().state;
    const kit = getKit();
    const colorHex = getData().getColorHex();
    const r = z.recipe;
    const isSelf = z.mode === 'self';
    const { pk, grid, ev, isManual } = disp;
    const isEdit = !!st.editModePatches[pk];
    const picked = st.pickedCell[pk] || null;
    const sel = st.selectedCell[pk] || null;
    const checkedSet = st.checkedRows[pk] || new Set();

    let leakPill = '';
    if (z.hasLeakRisk) {
      leakPill = ev.selfLeakRolls === 0
        ? '<span class="meta-pill leak-safe">🛡️ 0 串粉</span>'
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

    const colHeads = `<tr><th></th>${Array.from({ length: ev.W }, (_, c) => `<th class="grid-col-head">${kit.colLabel(c)}</th>`).join('')}</tr>`;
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
        const pal = colorHex[f.color] || colorHex.white;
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
              ${kit.flowerSVG(colorHex, f.color, 28)}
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
            <span class="panel-note" data-pk-row-count="${pk}">已摆 ${checkedSet.size}/${ev.H}行</span>
            <button class="btn btn-soft-rose btn-xs ${checkedSet.size > 0 ? '' : 'hidden'}" data-pk-clear="${pk}">清勾</button>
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
        <div class="inspector-bar">${buildFlowerInspector(z, grid, ev, sel, isEdit, picked)}</div>
      </div>`;
  }

  function renderFlowerZoneHTML(sp, z, idx, displayCache, isExactFlowerPatch) {
    const store = getStore();
    const r = z.recipe;
    const tier = getData().getTierMeta()[r.outTier];
    const isSelf = z.mode === 'self';
    let zoneExpC = 0;
    let zoneExpN = 0;
    let zoneBuried = 0;
    const patchesHtml = z.patches.map((p, pi) => {
      const disp = displayCache.get(store.patchKey(sp.id, r.id, p.patchIdx));
      zoneExpC += disp.ev.expectedChildren;
      zoneExpN += disp.ev.expectedNew;
      zoneBuried += disp.ev.buried;
      return renderFlowerPatchHTML(z, p, pi, disp);
    }).join('');

    const titleText = isSelf
      ? `${z.nA} 朵${z.flowerA.short}（纯自交）→ 冲「${r.outName}」`
      : `${z.nA} 朵${z.flowerA.short} + ${z.nB} 朵${z.flowerB.short} → 冲「${r.outName}」`;

    const patchCtrlHtml = isExactFlowerPatch ? `
      <div class="ctrl-row" style="gap:6px">
        <span class="ctrl-label">拆片数：</span>
        <button class="mini-btn" data-patch-cnt-delta="-1" data-rid="${r.id}" ${z.patches.length <= z.minPatches ? 'disabled style="opacity:0.4;cursor:not-allowed"' : ''}>−</button>
        <strong style="font-size:13px">${z.patches.length} 片</strong>
        <button class="mini-btn" data-patch-cnt-delta="1" data-rid="${r.id}" ${z.patches.length >= z.maxValidPatches ? 'disabled style="opacity:0.4;cursor:not-allowed"' : ''}>+</button>
        <span class="panel-note">(最少 ${z.minPatches} 片)</span>
      </div>` : '';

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
  }

  function updatePatchInspectDOM(patchCard, z, disp, sel, isEdit, picked) {
    if (!patchCard || !disp) return;
    const isSelf = z.mode === 'self';
    const grid = disp.grid;
    patchCard.querySelectorAll('.flower-cell').forEach(cellEl => {
      const rIdx = parseInt(cellEl.dataset.r, 10);
      const cIdx = parseInt(cellEl.dataset.c, 10);
      const cell = grid[rIdx] && grid[rIdx][cIdx];
      const isPicked = isEdit && picked && picked.r === rIdx && picked.c === cIdx;
      const isSel = !isEdit && sel && sel.r === rIdx && sel.c === cIdx;
      const inRange = !isEdit && sel && Math.abs(sel.r - rIdx) <= 1 && Math.abs(sel.c - cIdx) <= 1 && !isSel;
      let isPartner = false;
      if (inRange && sel && grid[sel.r] && grid[sel.r][sel.c] && cell) {
        isPartner = isSelf ? (cell === 'A') : (cell !== grid[sel.r][sel.c]);
      }
      cellEl.classList.toggle('swap-picked', !!isPicked);
      cellEl.classList.toggle('selected', !!isSel);
      cellEl.classList.toggle('in-range', !!(inRange && (!isPartner || !cell)));
      cellEl.classList.toggle('in-range-partner', !!(inRange && isPartner && cell));
    });
    const inspEl = patchCard.querySelector('.inspector-bar');
    if (inspEl) inspEl.innerHTML = buildFlowerInspector(z, grid, disp.ev, sel, isEdit, picked);
  }

  function updatePatchRowCheckDOM(patchCard, pk, totalRows) {
    if (!patchCard) return;
    const checkedSet = getStore().state.checkedRows[pk] || new Set();
    patchCard.querySelectorAll('th[data-row-pk]').forEach(th => {
      const rIdx = parseInt(th.dataset.r, 10);
      const done = checkedSet.has(rIdx);
      const tr = th.closest('tr');
      if (tr) tr.classList.toggle('grid-row-done', done);
      const chk = th.querySelector('.row-check');
      if (chk) chk.textContent = done ? '✓' : String(rIdx + 1);
    });
    const cntEl = patchCard.querySelector(`[data-pk-row-count="${pk}"]`);
    if (cntEl) cntEl.textContent = `已摆 ${checkedSet.size}/${totalRows}行`;
    const clrBtn = patchCard.querySelector(`[data-pk-clear="${pk}"]`);
    if (clrBtn) clrBtn.classList.toggle('hidden', checkedSet.size === 0);
  }

  function bindFlowerZonesEvents(container, sp, plan, displayCache) {
    const store = getStore();
    const st = store.state;
    const findZoneByPk = pk => {
      const parts = pk.split(':');
      return plan.zones.find(x => x.recipe.id === parts[1]) || null;
    };

    container.querySelectorAll('[data-patch-cnt-delta]').forEach(btn => {
      btn.addEventListener('click', () => {
        const rid = btn.dataset.rid;
        const delta = parseInt(btn.dataset.patchCntDelta, 10);
        const z = plan.zones.find(x => x.recipe.id === rid);
        if (!z) return;
        st.customPatchCounts[`${sp.id}:${rid}`] = Math.max(z.minPatches, Math.min(z.maxValidPatches, z.patches.length + delta));
        store.clearSpeciesManualGrids(sp.id);
        recomputeFlowers();
      });
    });

    container.querySelectorAll('[data-pk-inspect]').forEach(b => {
      b.addEventListener('click', () => { st.editModePatches[b.dataset.pkInspect] = false; st.pickedCell[b.dataset.pkInspect] = null; renderFlowerSummaryAndZones(sp, plan); });
    });
    container.querySelectorAll('[data-pk-edit]').forEach(b => {
      b.addEventListener('click', () => { st.editModePatches[b.dataset.pkEdit] = true; st.selectedCell[b.dataset.pkEdit] = null; st.pickedCell[b.dataset.pkEdit] = null; renderFlowerSummaryAndZones(sp, plan); });
    });
    container.querySelectorAll('[data-pk-revert]').forEach(b => {
      b.addEventListener('click', () => { delete st.manualGrids[b.dataset.pkRevert]; st.pickedCell[b.dataset.pkRevert] = null; renderFlowerSummaryAndZones(sp, plan); getShell().showToast('↺ 已还原为最优阵型'); });
    });
    container.querySelectorAll('[data-pk-rotate]').forEach(b => {
      b.addEventListener('click', () => {
        const pk = b.dataset.pkRotate;
        const disp = displayCache.get(pk);
        if (disp && st.flowerLayoutMode === 'patch') {
          if ((st.flowerPatchR && disp.ev.W > st.flowerPatchR) || (st.flowerPatchC && disp.ev.H > st.flowerPatchC)) {
            getShell().showToast('⚠️ 旋转后超出当前单片尺寸限制');
            return;
          }
        }
        if (st.manualGrids[pk]) st.manualGrids[pk] = getSolver().rotateGrid90(st.manualGrids[pk]);
        else st.patchRotations[pk] = !st.patchRotations[pk];
        st.checkedRows[pk] = new Set();
        st.selectedCell[pk] = null;
        st.pickedCell[pk] = null;
        renderFlowerSummaryAndZones(sp, plan);
      });
    });
    container.querySelectorAll('[data-pk-clear]').forEach(b => {
      b.addEventListener('click', () => {
        const pk = b.dataset.pkClear;
        const disp = displayCache.get(pk);
        st.checkedRows[pk] = new Set();
        const card = b.closest('.patch-subcard');
        if (card && disp) updatePatchRowCheckDOM(card, pk, disp.ev.H);
        else renderFlowerSummaryAndZones(sp, plan);
      });
    });
    container.querySelectorAll('[data-row-pk]').forEach(th => {
      th.addEventListener('click', () => {
        const pk = th.dataset.rowPk;
        const rIdx = parseInt(th.dataset.r, 10);
        if (!st.checkedRows[pk]) st.checkedRows[pk] = new Set();
        if (st.checkedRows[pk].has(rIdx)) st.checkedRows[pk].delete(rIdx);
        else st.checkedRows[pk].add(rIdx);
        const disp = displayCache.get(pk);
        const card = th.closest('.patch-subcard');
        if (card && disp) updatePatchRowCheckDOM(card, pk, disp.ev.H);
        else renderFlowerSummaryAndZones(sp, plan);
      });
    });
    container.querySelectorAll('.flower-cell').forEach(el => {
      el.addEventListener('click', () => {
        const pk = el.dataset.pk;
        const rIdx = parseInt(el.dataset.r, 10);
        const cIdx = parseInt(el.dataset.c, 10);
        const disp = displayCache.get(pk);
        const z = findZoneByPk(pk);
        const card = el.closest('.patch-subcard');
        if (st.editModePatches[pk]) {
          const prev = st.pickedCell[pk];
          if (!prev) {
            st.pickedCell[pk] = { r: rIdx, c: cIdx };
            if (card && disp && z) updatePatchInspectDOM(card, z, disp, null, true, st.pickedCell[pk]);
            else renderFlowerSummaryAndZones(sp, plan);
            return;
          }
          if (prev.r === rIdx && prev.c === cIdx) {
            st.pickedCell[pk] = null;
            if (card && disp && z) updatePatchInspectDOM(card, z, disp, null, true, null);
            else renderFlowerSummaryAndZones(sp, plan);
            return;
          }
          if (!disp) return;
          const g = disp.grid.map(row => row.slice());
          const tmp = g[prev.r][prev.c]; g[prev.r][prev.c] = g[rIdx][cIdx]; g[rIdx][cIdx] = tmp;
          st.manualGrids[pk] = g;
          st.pickedCell[pk] = null;
          renderFlowerSummaryAndZones(sp, plan);
        } else {
          const prev = st.selectedCell[pk];
          st.selectedCell[pk] = (prev && prev.r === rIdx && prev.c === cIdx) ? null : { r: rIdx, c: cIdx };
          if (card && disp && z) updatePatchInspectDOM(card, z, disp, st.selectedCell[pk], false, null);
          else renderFlowerSummaryAndZones(sp, plan);
        }
      });
    });
  }

  function renderFlowerSummaryAndZones(sp, plan) {
    const st = getStore().state;
    const stats = buildPatchDisplayCache(sp, plan);
    const isExactFlowerPatch = st.flowerLayoutMode === 'patch' && st.flowerPatchR && st.flowerPatchC;
    const flwDimText = getKit().formatDimPair(st.flowerPatchC, st.flowerPatchR);

    renderFlowerKpi(sp, plan, stats, isExactFlowerPatch, flwDimText);
    renderFlowerStatusBar(sp, plan, stats, isExactFlowerPatch, flwDimText);

    const container = document.getElementById('zones-container');
    if (!plan.zones.length) {
      container.innerHTML = '<div class="empty-box"><h3>🌸 填入花株数量即可自动生成最优排阵</h3><p>异色支持「省地好浇水」与「省花最大期望」两档；同色自动 4 朵一组隔离</p></div>';
      updateMobileSummary(0);
      return;
    }

    container.innerHTML = plan.zones.map((z, idx) => renderFlowerZoneHTML(sp, z, idx, stats.cache, isExactFlowerPatch)).join('');
    bindFlowerZonesEvents(container, sp, plan, stats.cache);
    updateMobileSummary(stats.realExpChildren);
    requestAnimationFrame(getShell().syncScrollHints);
  }

  function recomputeFlowers() {
    const store = getStore();
    const st = store.state;
    const sp = getData().getSpecies(st.speciesId);
    const counts = store.getSpeciesCounts(sp);

    const perRecipePatchCounts = {};
    for (const r of sp.recipes) {
      const k = `${sp.id}:${r.id}`;
      if (st.customPatchCounts[k]) perRecipePatchCounts[r.id] = st.customPatchCounts[k];
    }

    const plan = getSolver().planSpecies(sp, counts, {
      layoutMode: st.flowerLayoutMode,
      patchR: st.flowerPatchR,
      patchC: st.flowerPatchC,
      customPatchCounts: perRecipePatchCounts,
      optStyle: st.optStyle,
      includeOptional: st.includeOptional,
      strictAntiLeak: true,
    });

    st.currentPlan = plan;
    store.save();
    getShell().updateIslandBadge();
    renderSpeciesSelectorBar();
    renderFlowerSummaryAndZones(sp, plan);
  }

  function render() {
    renderSpeciesSelectorBar();
    renderFlowerControls();
    recomputeFlowers();
  }

  function bindEvents() {
    const store = getStore();
    const kit = getKit();
    const st = store.state;

    document.getElementById('chk-current-island-active').addEventListener('change', e => {
      const sp = getData().getSpecies(st.speciesId);
      st.activeSpeciesMap[sp.id] = e.target.checked;
      document.getElementById('lbl-current-island-active').textContent = e.target.checked ? '全岛在种中' : '已铺砖封地';
      store.save();
      getShell().updateIslandBadge();
      renderSpeciesSelectorBar();
    });

    document.querySelectorAll('#seg-flower-layout .seg-btn').forEach(b => {
      b.addEventListener('click', () => {
        st.flowerLayoutMode = b.dataset.val;
        kit.syncSegActive('#seg-flower-layout', st.flowerLayoutMode);
        document.getElementById('flower-patch-options').classList.toggle('hidden', st.flowerLayoutMode !== 'patch');
        store.clearSpeciesManualGrids(st.speciesId);
        recomputeFlowers();
      });
    });

    document.querySelectorAll('[data-flw-preset]').forEach(b => {
      b.addEventListener('click', () => {
        const [r, c] = b.dataset.flwPreset.split('x').map(Number);
        st.flowerPatchR = r;
        st.flowerPatchC = c;
        document.getElementById('inp-flw-pr').value = String(r);
        document.getElementById('inp-flw-pc').value = String(c);
        st.customPatchCounts = {};
        syncFlowerPresetButtons();
        store.clearSpeciesManualGrids(st.speciesId);
        recomputeFlowers();
      });
    });

    kit.bindOptionalDimInput(document.getElementById('inp-flw-pr'), 24, val => {
      st.flowerPatchR = val;
      st.customPatchCounts = {};
      syncFlowerPresetButtons();
      store.clearSpeciesManualGrids(st.speciesId);
      recomputeFlowers();
    });
    kit.bindOptionalDimInput(document.getElementById('inp-flw-pc'), 24, val => {
      st.flowerPatchC = val;
      st.customPatchCounts = {};
      syncFlowerPresetButtons();
      store.clearSpeciesManualGrids(st.speciesId);
      recomputeFlowers();
    });

    document.querySelectorAll('#seg-opt-style .seg-btn').forEach(b => {
      b.addEventListener('click', () => {
        st.optStyle = b.dataset.val;
        kit.syncSegActive('#seg-opt-style', st.optStyle);
        store.clearSpeciesManualGrids(st.speciesId);
        recomputeFlowers();
      });
    });

    document.getElementById('chk-optional').addEventListener('change', e => {
      st.includeOptional = e.target.checked;
      store.clearSpeciesManualGrids(st.speciesId);
      recomputeFlowers();
    });

    document.getElementById('btn-reset-species').addEventListener('click', () => {
      const sp = getData().getSpecies(st.speciesId);
      st.flowerLayoutMode = 'free';
      st.flowerPatchR = 3;
      st.flowerPatchC = 6;
      st.customPatchCounts = {};
      st.optStyle = 'dual_align';
      st.includeOptional = false;
      store.clearSpeciesManualGrids(sp.id);
      for (const k of Object.keys(st.patchRotations)) if (k.startsWith(sp.id + ':')) delete st.patchRotations[k];
      for (const k of Object.keys(st.editModePatches)) if (k.startsWith(sp.id + ':')) delete st.editModePatches[k];
      st.selectedCell = {};
      renderFlowerControls();
      recomputeFlowers();
      store.save();
      getShell().showToast('↺ 已恢复默认布局与偏好（保留已录入的花卉数量）');
    });

    document.getElementById('btn-export-flower-png').addEventListener('click', async () => {
      await getData().ensureExporter();
      root.Starfarm.exporter.exportFlowerPNG();
    });
  }

  root.Starfarm = root.Starfarm || {};
  root.Starfarm.features = root.Starfarm.features || {};
  root.Starfarm.features.flowers = {
    render,
    bindEvents,
    updateMobileSummary,
    getPatchDisplayed,
    resolveZoneFlower,
  };
})(typeof window !== 'undefined' ? window : globalThis);
