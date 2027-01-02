/**
 * 《星布谷地》Tab 3：农田排阵 & 全 17 作物速查表（挂载 window.Starfarm.features.crops）
 */
(function (root) {
  'use strict';

  const getData = () => root.Starfarm.data;
  const getStore = () => root.Starfarm.store;
  const getKit = () => root.Starfarm.kit;
  const getShell = () => root.Starfarm.shell;
  const getCropSolver = () => root.Starfarm.cropSolver;

  function updateMobileSummary() {
    const crpSum = document.getElementById('mobile-crop-summary');
    const crpFoot = document.getElementById('crop-sheet-footer-meta');
    if (!crpSum && !crpFoot) return;
    const data = getData();
    if (!data.isLoaded('crops')) return;
    const st = getStore().state;
    const goalLabels = {
      bountiful: '🏆 只要丰硕',
      exotic: '🌈 只要奇异',
      both: '⚖️ 丰硕+奇异',
      fruitking: '👑 梦幻果王',
    };
    const goalTxt = goalLabels[st.cropGoal] || '农田排阵';
    const dimTxt = st.cropLayoutMode === 'patch' ? getKit().formatDimPair(st.cropPatchC, st.cropPatchR) : '纯自由';
    const curCrop = data.getCrop(st.cropSingleId);
    const cropName = curCrop ? curCrop.name : '';
    let cropDesc = '';
    if (st.cropGoal === 'bountiful') cropDesc = cropName;
    else if (st.cropGoal === 'exotic') cropDesc = `${st.exoticK}色混种`;
    else if (st.cropGoal === 'both') cropDesc = `${cropName}+${st.exoticK}色`;
    else cropDesc = `${(st.fkSelectedIds || []).length}种果王`;

    if (crpSum) crpSum.innerHTML = `<span class="mwb-title">${goalTxt} · ${st.cropMaxPlots}格</span><span class="mwb-meta">${dimTxt} · ${cropDesc}</span>`;
    if (crpFoot) crpFoot.textContent = `${st.cropMaxPlots}格 · ${cropDesc}`;
  }

  function renderCropPickerGrid(panelCls, titleHtml, hintText, isSingle, selectedIds, dataAttr) {
    return `
      <div class="crop-picker-panel ${panelCls}">
        <div class="crop-picker-head">
          <div class="crop-picker-title">${titleHtml}</div>
          <span class="crop-picker-hint">${hintText}</span>
        </div>
        <div class="crop-picker-grid">
          ${getData().getCropList().map(c => {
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

  function syncCropTopControls() {
    const st = getStore().state;
    const kit = getKit();
    document.querySelectorAll('#crop-goal-cards .goal-card').forEach(b => b.classList.toggle('active', b.dataset.goal === st.cropGoal));

    const inpMax = document.getElementById('inp-crop-maxplots');
    if (document.activeElement !== inpMax) inpMax.value = String(st.cropMaxPlots);
    const segLayout = document.getElementById('seg-crop-layout');
    segLayout.classList.remove('hidden');
    kit.syncSegActive(segLayout, st.cropLayoutMode);

    document.getElementById('crop-patch-options').classList.toggle('hidden', st.cropLayoutMode !== 'patch');
    const inpPR = document.getElementById('inp-crop-pr');
    const inpPC = document.getElementById('inp-crop-pc');
    if (document.activeElement !== inpPR) inpPR.value = st.cropPatchR ? String(st.cropPatchR) : '';
    if (document.activeElement !== inpPC) inpPC.value = st.cropPatchC ? String(st.cropPatchC) : '';
    const curPreset = (st.cropPatchR && st.cropPatchC) ? `${st.cropPatchR}x${st.cropPatchC}` : '';
    document.querySelectorAll('[data-crop-preset]').forEach(b => b.classList.toggle('active-preset', curPreset !== '' && b.dataset.cropPreset === curPreset));
  }

  function renderCropSubparams(isExactCropPatch) {
    const st = getStore().state;
    const subSlot = document.getElementById('crop-subparams-slot');
    let subHtml = '';

    if (st.cropGoal === 'exotic' || st.cropGoal === 'both' || (st.cropGoal === 'fruitking' && st.fkRemainderMode === 'exotic')) {
      subHtml += `
        <div class="ctrl-row" style="margin-top:2px">
          <span class="ctrl-label">🌈 奇异混种色数：</span>
          <div class="seg-control" id="seg-exotic-k">
            <button class="seg-btn ${st.exoticK === '4' ? 'active' : ''}" data-ek="4">4 色错位</button>
            <button class="seg-btn ${st.exoticK === '5' ? 'active' : ''}" data-ek="5">5 色骑士步(1天熟)</button>
            <button class="seg-btn ${st.exoticK === '9' ? 'active' : ''}" data-ek="9">9 色周期(2天熟天花板)</button>
          </div>
        </div>`;
    }

    if (st.cropGoal === 'fruitking') {
      subHtml += `
        <div class="ctrl-row" style="margin-top:2px">
          <span class="ctrl-label">🌸 焕彩围花：</span>
          <div class="seg-control seg-wrap" id="seg-fk-aura">
            <button type="button" class="seg-btn ${st.fkAuraMode === 'isolated' ? 'active' : ''}" data-fk-aura="isolated" title="每组严格按精确株数（×2 / ×4 / ×6）独占色株，0 花共享防锁花与防串档">🌸 独立花圈 (防锁花)</button>
            <button type="button" class="seg-btn ${st.fkAuraMode === 'shared' ? 'active' : ''}" data-fk-aura="shared" title="同色同档位省花排布：×2 两两镜像共享中列 2 朵，×4/×6 相邻共享侧列 2 朵，严格防串档">🌿 共享花带 (省花)</button>
            <button type="button" class="seg-btn ${st.fkAuraMode === 'none' ? 'active' : ''}" data-fk-aura="none" title="不围花，组间空 1 格防跨组锁亲本">🚫 不围花</button>
          </div>
        </div>
        <div class="ctrl-row">
          <span class="ctrl-label">🌾 剩余耕地：</span>
          <div class="seg-control seg-wrap" id="seg-fk-rem">
            <button type="button" class="seg-btn ${st.fkRemainderMode === 'none' ? 'active' : ''}" data-fk-rem="none">留空仅看果王</button>
            <button type="button" class="seg-btn ${st.fkRemainderMode === 'bountiful' ? 'active' : ''}" data-fk-rem="bountiful">余地刷丰硕</button>
            <button type="button" class="seg-btn ${st.fkRemainderMode === 'exotic' ? 'active' : ''}" data-fk-rem="exotic">余地刷奇异</button>
          </div>
        </div>`;
    }

    if (st.cropGoal === 'both') {
      if (!isExactCropPatch) {
        const bPlots = Math.max(4, Math.min(st.cropMaxPlots - 4, st.bothBountifulPlots));
        st.bothBountifulPlots = bPlots;
        const ePlots = st.cropMaxPlots - bPlots;
        const bDesc = st.cropLayoutMode === 'patch' ? ` · ${getKit().formatDimPair(st.cropPatchC, st.cropPatchR)}` : '';
        subHtml += `
          <div class="both-split-bar">
            <span class="ctrl-label" style="color:var(--coral)">⚖️ 双区耕地分配（总上限 ${st.cropMaxPlots} 格${bDesc}）：</span>
            <span style="font-size:13px;font-weight:800;color:var(--emerald)">🌈 奇异 ${ePlots} 格</span>
            <input type="range" id="rng-both-bountiful" min="4" max="${Math.max(4, st.cropMaxPlots - 4)}" value="${bPlots}" />
            <span style="font-size:13px;font-weight:800;color:var(--violet)">🏆 丰硕</span>
            <label class="compact-input-wrap">
              <input id="inp-both-bplots" type="text" inputmode="numeric" class="clean-num-input" value="${bPlots}" />
              <span>格</span>
            </label>
          </div>`;
      } else {
        const area = st.cropPatchR * st.cropPatchC;
        const fullCnt = Math.floor(st.cropMaxPlots / area);
        const rem = st.cropMaxPlots % area;
        const bCnt = Math.max(0, Math.min(fullCnt, st.bothBountifulPatches));
        st.bothBountifulPatches = bCnt;
        const eCnt = fullCnt - bCnt;
        subHtml += `
          <div class="both-split-bar">
            <span class="ctrl-label" style="color:var(--coral)">⚖️ 单片分配（共 ${fullCnt} 片 ${st.cropPatchC}×${st.cropPatchR}${rem > 0 ? ` + 零头 ${rem} 格` : ''}）：</span>
            <span style="font-size:13px;font-weight:800;color:var(--emerald)">🌈 奇异 ${eCnt} 片</span>
            <span style="font-size:13px;font-weight:800;color:var(--violet)">🏆 丰硕</span>
            <button type="button" class="mini-btn" id="btn-bp-minus">−</button>
            <strong style="font-size:14px">${bCnt} 片</strong>
            <button type="button" class="mini-btn" id="btn-bp-plus">+</button>
            ${rem > 0 ? `
              <span class="ctrl-label" style="margin-left:8px">剩余 ${rem} 格零头给：</span>
              <div class="seg-control" id="seg-rem-target">
                <button class="seg-btn ${st.remainderTarget === 'bountiful' ? 'active' : ''}" data-rt="bountiful">🏆 丰硕</button>
                <button class="seg-btn ${st.remainderTarget === 'exotic' ? 'active' : ''}" data-rt="exotic">🌈 奇异</button>
              </div>` : ''}
          </div>`;
      }
    }

    subSlot.innerHTML = subHtml;
    bindCropSubparamsEvents(subSlot);
  }

  function bindCropSubparamsEvents(subSlot) {
    const st = getStore().state;
    subSlot.querySelectorAll('[data-ek]').forEach(b => {
      b.addEventListener('click', () => { st.exoticK = b.dataset.ek; st.cropCheckedRows = {}; renderCropPlanner(); });
    });
    subSlot.querySelectorAll('[data-fk-aura]').forEach(b => {
      b.addEventListener('click', () => { st.fkAuraMode = b.dataset.fkAura; st.cropCheckedRows = {}; renderCropPlanner(); });
    });
    subSlot.querySelectorAll('[data-fk-rem]').forEach(b => {
      b.addEventListener('click', () => { st.fkRemainderMode = b.dataset.fkRem; st.cropCheckedRows = {}; renderCropPlanner(); });
    });

    const rngBoth = document.getElementById('rng-both-bountiful');
    const inpBoth = document.getElementById('inp-both-bplots');
    if (rngBoth) {
      rngBoth.addEventListener('input', () => {
        st.bothBountifulPlots = parseInt(rngBoth.value, 10);
        renderCropPlanner();
      });
    }
    if (inpBoth) {
      getKit().bindNumericInput(inpBoth, {
        min: 4,
        max: Math.max(4, st.cropMaxPlots - 4),
        onChange: v => {
          st.bothBountifulPlots = v;
          if (rngBoth) rngBoth.value = String(v);
          recomputeCropGridsOnly();
        },
        getResetValue: () => st.bothBountifulPlots,
      });
    }

    const bpM = document.getElementById('btn-bp-minus');
    const bpP = document.getElementById('btn-bp-plus');
    if (bpM) bpM.addEventListener('click', () => { st.bothBountifulPatches = Math.max(0, st.bothBountifulPatches - 1); renderCropPlanner(); });
    if (bpP) {
      bpP.addEventListener('click', () => {
        const fullCnt = Math.floor(st.cropMaxPlots / (st.cropPatchR * st.cropPatchC));
        st.bothBountifulPatches = Math.min(fullCnt, st.bothBountifulPatches + 1);
        renderCropPlanner();
      });
    }
    subSlot.querySelectorAll('[data-rt]').forEach(b => {
      b.addEventListener('click', () => { st.remainderTarget = b.dataset.rt; renderCropPlanner(); });
    });
  }

  function renderFruitKingMothersHTML() {
    const data = getData();
    const store = getStore();
    const st = store.state;
    const solver = getCropSolver();
    const auraSys = data.getCropAuraSystem();
    const toneColors = (auraSys && auraSys.toneColors) || {};

    return `
      <div class="fk-mothers-panel">
        <div class="crop-picker-head" style="margin-bottom:0">
          <div class="crop-picker-title">👑 各作物母株与目标焕彩（独立 2+1 L 形 / 默认选 ★ 最高价焕彩）</div>
          <span class="panel-note">每对 1丰+1奇 组成 1 组独立果王</span>
        </div>
        <div class="fk-mothers-grid">
          ${st.fkSelectedIds.map(cid => {
            const c = data.getCrop(cid);
            const cnt = store.getFkCounts(cid);
            const auraArr = Array.isArray(c.aura) ? c.aura : [];
            const selIdx = st.fkAuraByCrop[cid] !== undefined ? st.fkAuraByCrop[cid] : (auraArr.length ? auraArr.length - 1 : -1);
            const auraPills = auraArr.map((a, ai) => {
              const tm = solver.AURA_TONE_META[a.tone] || { bg: '#FFF3D6', border: '#E5B952', color: '#9A6300' };
              const cntNum = a.count || 4;
              const pureTag = a.tone === '青' ? '(纯青)' : '';
              const isAct = selIdx === ai;
              const tip = `${a.name}（${a.tone === '青' ? '仅纯青·禁绿' : `${a.tone}系`} ×${cntNum} 株 · 售价 ${a.price} 碎钱${a.note ? ` · ${a.note}` : ''}）`;
              return `<button type="button" class="fk-aura-pill ${isAct ? 'active' : ''}" data-fk-aura-pick="${cid}:${ai}" style="--tone-bg:${tm.bg};--tone-border:${tm.border};--tone-color:${tm.color}" title="${tip}"><span class="fk-aura-dot" style="background:${toneColors[a.tone] || tm.border}"></span>${ai === auraArr.length - 1 ? '★' : ''}${a.name}${pureTag}×${cntNum}</button>`;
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
                  ${st.fkSelectedIds.length > 1 ? `<button type="button" class="fk-mother-remove" data-fk-remove="${cid}" title="移除该作物">✕</button>` : ''}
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
                ${auraArr.length && st.fkAuraMode !== 'none' ? `
                <div class="fk-aura-row">
                  <span class="fk-aura-label">焕彩：</span>
                  ${auraPills}
                  <button type="button" class="fk-aura-pill ${noneAct ? 'active' : ''}" data-fk-aura-pick="${cid}:-1">普通</button>
                </div>` : ''}
              </div>`;
          }).join('')}
        </div>
      </div>`;
  }

  function renderCropPickers() {
    const data = getData();
    const st = getStore().state;
    const pickSlot = document.getElementById('crop-pickers-slot');
    let pickHtml = '';

    if (st.cropGoal === 'bountiful' || st.cropGoal === 'both') {
      const curCrop = data.getCrop(st.cropSingleId);
      pickHtml += renderCropPickerGrid('picker-bountiful', `🏆 选择丰硕区纯种作物（当前：<strong>${curCrop.name}</strong>）`, '👆 点击下方卡片单选切换', true, [st.cropSingleId], 'data-pick-single');
    }
    if (st.cropGoal === 'exotic' || st.cropGoal === 'both') {
      const k = parseInt(st.exoticK, 10);
      const sel = st.cropExoticSelected[st.exoticK];
      pickHtml += renderCropPickerGrid('picker-exotic', `🌈 选择奇异区 ${k} 种混种作物（已选 <strong>${sel.length}/${k}</strong> 种）`, '👆 点击卡片多选 / 取消勾选', false, sel, 'data-pick-exotic');
    }
    if (st.cropGoal === 'fruitking') {
      if (!st.fkSelectedIds || st.fkSelectedIds.length === 0) st.fkSelectedIds = ['wheat'];
      pickHtml += renderCropPickerGrid('picker-fruitking', `👑 选择梦幻果王作物（支持多选，已选 <strong>${st.fkSelectedIds.length}</strong> 种）`, '👆 点击卡片多选，下方逐个填母株数与目标焕彩', false, st.fkSelectedIds, 'data-pick-fk');
      pickHtml += renderFruitKingMothersHTML();
      if (st.fkRemainderMode === 'bountiful') {
        const curCrop = data.getCrop(st.cropSingleId);
        pickHtml += renderCropPickerGrid('picker-bountiful', `🏆 选择余地丰硕作物（当前：<strong>${curCrop.name}</strong>）`, '👆 剩余耕地自动排纯种丰硕方阵', true, [st.cropSingleId], 'data-pick-single');
      } else if (st.fkRemainderMode === 'exotic') {
        const k = parseInt(st.exoticK, 10);
        const sel = st.cropExoticSelected[st.exoticK];
        pickHtml += renderCropPickerGrid('picker-exotic', `🌈 选择余地奇异 ${k} 种混种（已选 <strong>${sel.length}/${k}</strong> 种）`, '👆 剩余耕地自动排异种奇异阵', false, sel, 'data-pick-exotic');
      }
    }

    pickSlot.innerHTML = pickHtml;
    bindCropPickersEvents(pickSlot);
  }

  function bindCropPickersEvents(pickSlot) {
    const store = getStore();
    const st = store.state;
    const shell = getShell();
    const kit = getKit();

    pickSlot.querySelectorAll('[data-pick-single]').forEach(b => {
      b.addEventListener('click', () => { st.cropSingleId = b.dataset.pickSingle; renderCropPlanner(); });
    });
    pickSlot.querySelectorAll('[data-pick-exotic]').forEach(b => {
      b.addEventListener('click', () => {
        const cid = b.dataset.pickExotic;
        const k = parseInt(st.exoticK, 10);
        const arr = st.cropExoticSelected[st.exoticK];
        const idx = arr.indexOf(cid);
        if (idx >= 0) { if (arr.length <= 2) return shell.showToast('至少保留 2 种作物'); arr.splice(idx, 1); }
        else { if (arr.length >= k) arr.shift(); arr.push(cid); }
        renderCropPlanner();
      });
    });
    pickSlot.querySelectorAll('[data-pick-fk]').forEach(b => {
      b.addEventListener('click', () => {
        const cid = b.dataset.pickFk;
        const idx = st.fkSelectedIds.indexOf(cid);
        if (idx >= 0) {
          if (st.fkSelectedIds.length <= 1) return shell.showToast('至少保留 1 种果王作物');
          st.fkSelectedIds.splice(idx, 1);
        } else {
          st.fkSelectedIds.push(cid);
          store.getFkCounts(cid);
        }
        st.cropCheckedRows = {};
        renderCropPlanner();
      });
    });
    pickSlot.querySelectorAll('[data-fk-aura-pick]').forEach(b => {
      b.addEventListener('click', () => {
        const [cid, idxStr] = b.dataset.fkAuraPick.split(':');
        st.fkAuraByCrop[cid] = parseInt(idxStr, 10);
        st.cropCheckedRows = {};
        renderCropPlanner();
      });
    });
    pickSlot.querySelectorAll('[data-fk-remove]').forEach(b => {
      b.addEventListener('click', () => {
        const cid = b.dataset.fkRemove;
        if (st.fkSelectedIds.length <= 1) return;
        st.fkSelectedIds = st.fkSelectedIds.filter(x => x !== cid);
        st.cropCheckedRows = {};
        renderCropPlanner();
      });
    });
    pickSlot.querySelectorAll('[data-fk-step]').forEach(b => {
      b.addEventListener('click', () => {
        const [cid, which, d] = b.dataset.fkStep.split(':');
        const cnt = store.getFkCounts(cid);
        cnt[which] = Math.max(0, Math.min(40, (cnt[which] || 0) + parseInt(d, 10)));
        const inp = pickSlot.querySelector(`input[data-fk-inp="${cid}:${which}"]`);
        if (inp) inp.value = String(cnt[which]);
        recomputeCropGridsOnly();
      });
    });
    pickSlot.querySelectorAll('input[data-fk-inp]').forEach(inp => {
      const [cid, which] = inp.dataset.fkInp.split(':');
      kit.bindNumericInput(inp, {
        min: 0,
        max: 40,
        onEmpty: () => { store.getFkCounts(cid)[which] = 0; recomputeCropGridsOnly(); },
        onChange: v => { store.getFkCounts(cid)[which] = v; recomputeCropGridsOnly(); },
        getResetValue: () => store.getFkCounts(cid)[which] || 0,
      });
    });
  }

  function buildFruitKingItems() {
    const data = getData();
    const store = getStore();
    const st = store.state;
    return (st.fkSelectedIds || ['wheat']).map(cid => {
      const c = data.getCrop(cid);
      const cnt = store.getFkCounts(cid);
      const auraArr = Array.isArray(c.aura) ? c.aura : [];
      const selIdx = st.fkAuraByCrop[cid] !== undefined ? st.fkAuraByCrop[cid] : (auraArr.length ? auraArr.length - 1 : -1);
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
        auraCount: auraObj ? (auraObj.count || 4) : 0,
        auraNote: auraObj ? (auraObj.note || '') : '',
      };
    });
  }

  function renderCropKpi(plan) {
    const st = getStore().state;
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
          <span class="kpi-val sky">${s.totalFkFlowers || 0} 朵<span class="kpi-sub">${st.fkAuraMode === 'none' ? '未启用' : (st.fkAuraMode === 'isolated' ? '防锁花' : '共享省花')}</span></span>
        </div>`;
      return;
    }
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

  function buildCropInspector(p, sel) {
    if (!sel || !p.grid[sel.r] || !p.grid[sel.r][sel.c]) {
      return p.mode === 'fruitking'
        ? '👆 <strong>「丰 / 奇」=成熟母株（不摘）</strong> ｜ <strong>「精」=普通苗撒精品提质肥</strong> ｜ <strong>「×」=涂不可种植路面</strong>；点击格子看详情'
        : '👆 紫标 <strong>「精」=精品提质肥</strong> ｜ 蓝标 <strong>「硕」=硕果累累肥</strong>；点击格子看邻域详情，点击行号逐行打勾';
    }
    const cell = p.grid[sel.r][sel.c];
    const coord = `${getKit().colLabel(sel.c)}${sel.r + 1}`;
    if (cell.role === 'blocked') {
      return `📍 <strong>${coord} · 不可种植路面（第 4 格）</strong>：请留空并涂不可种植路面，严禁种花或防杂交花苞占位（果王 06:00 合体占 2×2）`;
    }
    if (cell.role === 'flower') {
      return `📍 <strong>${coord} · 焕彩围花（${cell.flowerLabel}）</strong>：推荐 ${cell.flowersHint}｜不止鲜花，同色树/灌木/带果作物也可替代（看游戏内颜色标签）`;
    }
    const crop = getData().getCrop(cell.cropId);
    const m = p.eval.meta[sel.r][sel.c];
    if (p.mode === 'fruitking') {
      const auraInfo = (cell.auraName && cell.auraName !== '普通' && cell.needFlowers)
        ? ` ｜ 目标焕彩：<strong>${cell.auraName}</strong>（${cell.tone === '青' ? '仅纯青' : cell.tone}×${cell.needFlowers}${cell.auraNote ? ` · ${cell.auraNote}` : ''}）`
        : '';
      if (cell.role === 'seedling') return `📍 <strong>${coord} · ${crop.name}</strong>：普通幼苗（撒精品提质肥并浇水，严禁速生肥）${auraInfo}`;
      return `📍 <strong>${coord} · ${crop.name}</strong>：已成熟果王母株（保持不摘可跨日复用）${auraInfo}`;
    }
    return `📍 <strong>${coord} · ${crop.name}</strong>：8 邻域同类 <strong>${m.same}</strong> / 异类 <strong>${m.diff}</strong>（含 <strong>${m.diffKindCount}</strong> 种异类）｜ 推荐：<strong>${m.fert === 'premium' ? '精品提质肥' : '硕果累累肥'}</strong>`;
  }

  function renderCropPatchCardHTML(p, pi) {
    const data = getData();
    const st = getStore().state;
    const solver = getCropSolver();
    const ev = p.eval;
    const checked = st.cropCheckedRows[pi] || new Set();
    const sel = st.cropSelectedCell[pi] || null;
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

    const colHeads = `<tr><th></th>${Array.from({ length: ev.W }, (_, c) => `<th class="grid-col-head">${getKit().colLabel(c)}</th>`).join('')}</tr>`;
    const bodyRows = p.grid.map((row, rIdx) => {
      const done = checked.has(rIdx);
      const tds = row.map((cell, cIdx) => {
        if (!cell) return '<td><div class="crop-cell empty-slot"></div></td>';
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
          const tm = solver.AURA_TONE_META[cell.tone] || { emoji: '🌸', bg: '#FFF2F6', border: '#F5B5C6', color: '#C74265', short: '围花', flowers: '不需浇水' };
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
        const crop = data.getCrop(cell.cropId);
        const m = ev.meta[rIdx][cIdx];
        const isSel = sel && sel.r === rIdx && sel.c === cIdx;
        let tagHtml = '';
        let cellSub = '';
        let extraCls = '';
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
      const c = data.getCrop(cid);
      return `<span class="crop-stat-chip"><img class="crop-icon-sm" src="${c.icon}" alt="${c.name}" width="20" height="20" loading="lazy" decoding="async" />${c.name} <strong>${info.total}</strong>（精${info.premium}/硕${info.bountiful}）</span>`;
    }).join('')
      + (p.flowerCount > 0 ? `<span class="crop-stat-chip">🌸 围花 <strong>${p.flowerCount}</strong> 朵（不占耕地）</span>` : '')
      + (p.blockedCount > 0 ? `<span class="crop-stat-chip">× 不可种路面 <strong>${p.blockedCount}</strong> 格</span>` : '');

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
          <div class="inspector-bar">${buildCropInspector(p, sel)}</div>
        </div>
      </article>`;
  }

  function bindCropGridEvents(container) {
    const st = getStore().state;
    container.querySelectorAll('[data-cp-row]').forEach(th => {
      th.addEventListener('click', () => {
        const pi = parseInt(th.dataset.cpRow, 10);
        const r = parseInt(th.dataset.r, 10);
        if (!st.cropCheckedRows[pi]) st.cropCheckedRows[pi] = new Set();
        if (st.cropCheckedRows[pi].has(r)) st.cropCheckedRows[pi].delete(r);
        else st.cropCheckedRows[pi].add(r);
        recomputeCropGridsOnly();
      });
    });
    container.querySelectorAll('[data-cp-clear]').forEach(b => {
      b.addEventListener('click', () => { st.cropCheckedRows[parseInt(b.dataset.cpClear, 10)] = new Set(); recomputeCropGridsOnly(); });
    });
    container.querySelectorAll('.crop-cell:not(.empty-slot)').forEach(el => {
      el.addEventListener('click', () => {
        const pi = parseInt(el.dataset.cp, 10);
        const r = parseInt(el.dataset.r, 10);
        const c = parseInt(el.dataset.c, 10);
        const prev = st.cropSelectedCell[pi];
        st.cropSelectedCell[pi] = (prev && prev.r === r && prev.c === c) ? null : { r, c };
        recomputeCropGridsOnly();
      });
    });
  }

  function recomputeCropGridsOnly() {
    const store = getStore();
    const st = store.state;
    const plan = getCropSolver().planCrops({
      maxPlots: st.cropMaxPlots,
      goal: st.cropGoal,
      layoutMode: st.cropLayoutMode,
      patchR: st.cropPatchR,
      patchC: st.cropPatchC,
      bountifulCropId: st.cropSingleId,
      exoticK: st.exoticK,
      exoticSelectedIds: st.cropExoticSelected[st.exoticK],
      bothBountifulPlots: st.bothBountifulPlots,
      bothBountifulPatches: st.bothBountifulPatches,
      remainderTarget: st.remainderTarget,
      fkItems: buildFruitKingItems(),
      fkAuraEnabled: st.fkAuraMode !== 'none',
      fkFlowerShare: st.fkAuraMode === 'shared' ? 'shared' : 'isolated',
      fkRemainderMode: st.fkRemainderMode,
    });
    st.currentCropPlan = plan;
    store.save();

    renderCropKpi(plan);
    const container = document.getElementById('crop-patches-container');
    container.innerHTML = plan.patches.map((p, pi) => renderCropPatchCardHTML(p, pi)).join('');
    bindCropGridEvents(container);
    updateMobileSummary();
    requestAnimationFrame(getShell().syncScrollHints);
  }

  function renderCropPlanner() {
    const st = getStore().state;
    syncCropTopControls();
    const isExactCropPatch = st.cropLayoutMode === 'patch' && st.cropPatchR && st.cropPatchC;
    renderCropSubparams(isExactCropPatch);
    renderCropPickers();
    recomputeCropGridsOnly();
  }

  function renderCropAuraTable(list) {
    const sys = getData().getCropAuraSystem();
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
        const cntNum = a.count || 4;
        const toneTxt = a.tone === '青' ? '纯青' : a.tone;
        const isSpecial = a.tone === '青' || (i < 3 && cntNum === 4) || cntNum === 6;
        const noteHtml = a.note ? `<span class="aura-note-tag">${a.note}</span>` : '';
        const titleTxt = `${c.name}·${a.name}：${toneTxt}×${cntNum} 株 · 基础售价 ${a.price} 碎钱${a.note ? `（${a.note}）` : ''}`;
        return `<td data-label="焕彩 ${i + 1}${i === 3 ? ' ★' : ''}">
          <span class="aura-cell${i === 3 ? ' top' : ''}" style="--aura-col:${col}" title="${titleTxt}">
            <b>${a.name}</b><em class="${isSpecial ? 'aura-cnt-special' : ''}">${toneTxt}×${cntNum}</em><i>${a.price}</i>
          </span>${noteHtml}</td>`;
      }).join('');
      return `<tr>
        <td data-label="作物"><span style="display:inline-flex;align-items:center;gap:8px;font-weight:800"><img class="crop-icon-table" src="${c.icon}" alt="${c.name}" width="26" height="26" loading="lazy" decoding="async" />${c.name}</span></td>
        ${cells}
      </tr>`;
    }).join('');
  }

  function renderCropRefTable() {
    const data = getData();
    const f = getStore().state.cropRefFilter;
    getKit().syncSegActive('#seg-crop-filter', f);
    document.getElementById('crop-tips-strip').innerHTML = data.getCropTips().map(t => `<div class="crop-tip-item">🌿 ${t}</div>`).join('');
    const filtered = data.getCropList().filter(c => {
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
      </tr>`;
    }).join('');
    renderCropAuraTable(filtered);
  }

  function render() {
    renderCropPlanner();
    renderCropRefTable();
  }

  function bindEvents() {
    const store = getStore();
    const st = store.state;
    const kit = getKit();

    document.querySelectorAll('#crop-goal-cards .goal-card').forEach(b => {
      b.addEventListener('click', () => {
        st.cropGoal = b.dataset.goal;
        st.cropCheckedRows = {};
        st.cropSelectedCell = {};
        renderCropPlanner();
      });
    });

    kit.bindNumericInput(document.getElementById('inp-crop-maxplots'), {
      min: 4,
      max: 120,
      onChange: v => { st.cropMaxPlots = v; renderCropPlanner(); },
      getResetValue: () => st.cropMaxPlots,
    });
    document.getElementById('btn-cap-minus').addEventListener('click', () => { st.cropMaxPlots = Math.max(4, st.cropMaxPlots - 1); renderCropPlanner(); });
    document.getElementById('btn-cap-plus').addEventListener('click', () => { st.cropMaxPlots = Math.min(120, st.cropMaxPlots + 1); renderCropPlanner(); });

    document.querySelectorAll('#seg-crop-layout .seg-btn').forEach(b => {
      b.addEventListener('click', () => { st.cropLayoutMode = b.dataset.val; st.cropCheckedRows = {}; renderCropPlanner(); });
    });
    document.querySelectorAll('[data-crop-preset]').forEach(b => {
      b.addEventListener('click', () => {
        const [r, c] = b.dataset.cropPreset.split('x').map(Number);
        st.cropPatchR = r;
        st.cropPatchC = c;
        st.cropCheckedRows = {};
        renderCropPlanner();
      });
    });
    kit.bindOptionalDimInput(document.getElementById('inp-crop-pr'), 30, val => { st.cropPatchR = val; st.cropCheckedRows = {}; renderCropPlanner(); });
    kit.bindOptionalDimInput(document.getElementById('inp-crop-pc'), 30, val => { st.cropPatchC = val; st.cropCheckedRows = {}; renderCropPlanner(); });

    document.querySelectorAll('#seg-crop-filter .seg-btn').forEach(b => {
      b.addEventListener('click', () => {
        st.cropRefFilter = b.dataset.val;
        renderCropRefTable();
        if (root.innerWidth <= 768) {
          b.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
        }
      });
    });

    document.getElementById('btn-export-crop-png').addEventListener('click', async () => {
      await getData().ensureExporter();
      root.Starfarm.exporter.exportCropPNG();
    });
  }

  root.Starfarm = root.Starfarm || {};
  root.Starfarm.features = root.Starfarm.features || {};
  root.Starfarm.features.crops = { render, bindEvents, updateMobileSummary };
})(typeof window !== 'undefined' ? window : globalThis);
