/**
 * 《星布谷地》Tab 5：友邻图鉴（挂载 window.Starfarm.features.neighbors）
 */
(function (root) {
  'use strict';

  const STAR_SKILL_MAP = {
    '伐木': '🪵 树木/原木',
    '敲矿': '⛏️ 矿石',
    '捕虫': '🦋 昆虫',
    '钓鱼': '🐟 河鱼/海鱼',
    '赶海': '🦀 海岸生物',
    '收获': '🌾 作物/鲜花',
  };

  const getData = () => root.Starfarm.data;
  const getStore = () => root.Starfarm.store;
  const esc = s => root.Starfarm.kit.escapeHtml(s);

  function nbrChips(arr, kind) {
    if (!Array.isArray(arr) || !arr.length) return '<span class="nbr-chip-empty">—</span>';
    return arr.map(x => `<span class="nbr-chip nbr-chip-${kind}">${esc(x)}</span>`).join('');
  }

  function nbrBadgeClass(system) {
    if (system === '禾夏') return 'nbr-sys-hexia';
    if (system === '塔法') return 'nbr-sys-tafa';
    return 'nbr-sys-nuosen';
  }

  function nbrSkillChips(n) {
    if (!n.skills || !n.skills.length) return '<span class="nbr-chip-empty">暂无技能数据</span>';
    return n.skills.map(s => {
      const key = (s.name || '').replace(/(高手|爱好者)$/, '');
      const gather = STAR_SKILL_MAP[key] || '';
      return `<span class="nbr-skill-chip ${s.pro ? 'pro' : ''}">${s.pro ? '★ ' : ''}${esc(s.name)}${gather ? `<em>${gather}</em>` : ''}</span>`;
    }).join('');
  }

  function renderNeighborRules() {
    const box = document.getElementById('neighbor-rules');
    if (!box) return;
    box.innerHTML = getData().getNeighborsRules().map(r => `
      <div class="nbr-rule-card">
        <div class="nbr-rule-icon">${esc(r.icon)}</div>
        <div class="nbr-rule-title">${esc(r.title)}</div>
        <div class="nbr-rule-body">${esc(r.body)}</div>
      </div>`).join('');
  }

  function renderNeighborPicker() {
    const box = document.getElementById('neighbor-picker');
    if (!box) return;
    const state = getStore().state;
    const list = getData().getNeighborsList().filter(n => state.neighborFilter === 'all' || n.regionKey === state.neighborFilter);
    if (!list.length) {
      box.innerHTML = '<div class="nbr-empty">该星域暂无友邻数据。</div>';
      return;
    }
    if (!list.some(n => n.id === state.selectedNeighborId)) state.selectedNeighborId = list[0].id;
    box.innerHTML = list.map(n => `
      <button type="button" class="nbr-pick ${nbrBadgeClass(n.system)} ${n.id === state.selectedNeighborId ? 'active' : ''}" data-id="${esc(n.id)}" data-region="${esc(n.regionKey || '')}" aria-pressed="${n.id === state.selectedNeighborId}" title="${esc(n.name)} · 所属星系：${esc(n.system)} · 初次偶遇：${esc(n.region)}">
        <span class="nbr-pick-img"><img src="${esc(n.avatar)}" alt="${esc(n.name)}" width="200" height="200" decoding="async"></span>
        <span class="nbr-pick-name">${esc(n.name)}</span>
      </button>`).join('');
  }

  function renderDetailHeaderHTML(n) {
    return `
      <div class="nbr-detail-head">
        <div class="nbr-detail-portrait"><img src="${esc(n.avatarCard)}" alt="${esc(n.name)}" width="280" height="400" fetchpriority="high" decoding="async"></div>
        <div class="nbr-detail-id">
          <div class="nbr-detail-title-row">
            <h2 class="nbr-detail-name">${esc(n.name)}</h2>
            <span class="nbr-detail-gender">${esc(n.gender || '')}</span>
          </div>
          <div class="nbr-detail-en">${esc(n.en || '')} · ${esc(n.job)}</div>
          <div class="nbr-origin-row">
            <span class="nbr-origin-badge nbr-origin-system ${nbrBadgeClass(n.system)}"><em>所属星系</em><b>${esc(n.system)}</b></span>
            <span class="nbr-origin-badge nbr-origin-region" data-region="${esc(n.regionKey || '')}"><em>初次偶遇星域</em><b>${esc(n.region)}</b></span>
            <span class="nbr-origin-badge nbr-origin-birthday"><em>生日</em><b>🎂 ${esc(n.birthday)}</b></span>
          </div>
          <div class="nbr-signature">“${esc(n.signature)}”</div>
        </div>
        <div class="nbr-detail-quick" aria-hidden="true">
          <div class="nbr-q"><b>${(n.like || []).length}</b><span>喜爱</span></div>
          <div class="nbr-q"><b>${(n.favor || []).length}</b><span>好感</span></div>
          <div class="nbr-q nbr-q-warn"><b>${(n.hate || []).length}</b><span>雷区</span></div>
          <div class="nbr-q nbr-q-skill"><b>${(n.skills || []).length}</b><span>星海技能</span></div>
        </div>
      </div>`;
  }

  function renderGiftLoopRowHTML(n) {
    const g = getData().getNeighborGiftLoop();
    if (!g || !g.byNeighbor) return '';
    const x = g.byNeighbor.find(y => y.id === n.id);
    if (!x) return '';
    return `<div class="nbr-gift-row"><span class="nbr-gift-label nbr-gift-loop">🔁 互换家具循环</span><div class="nbr-chips">
        <span class="nbr-chip nbr-chip-favor"><em class="gl-tag gl-a">A</em>${esc(x.a)}</span>
        <span class="nbr-chip nbr-chip-favor"><em class="gl-tag gl-b">B</em>${esc(x.b)}</span>
      </div></div>${x.alt ? `<div class="giftloop-item-note">💡 ${esc(x.alt)}</div>` : ''}`;
  }

  function renderNeighborDetail() {
    const box = document.getElementById('neighbor-detail');
    if (!box) return;
    const list = getData().getNeighborsList();
    const n = list.find(x => x.id === getStore().state.selectedNeighborId) || list[0];
    if (!n) { box.innerHTML = ''; return; }

    const freeRow = (n.gift && n.gift.free && n.gift.free.length)
      ? `<div class="nbr-gift-row"><span class="nbr-gift-label nbr-gift-free">🆓 零成本直送</span><div class="nbr-chips">${nbrChips(n.gift.free, 'free')}</div></div>`
      : '';
    const abilityRows = (n.abilityLevels && n.abilityLevels.length)
      ? n.abilityLevels.map(a => `<div class="nbr-ability-item"><span class="nbr-ability-lv">${esc(a.lv)}</span><div><b>${esc(a.name)}</b><span>${esc(a.desc)}</span></div></div>`).join('')
      : `<div class="nbr-sec-body">${esc(n.ability && n.ability.desc)}</div>`;

    box.innerHTML = `
      <section class="section-card accent-sky nbr-detail ${nbrBadgeClass(n.system)}">
        ${renderDetailHeaderHTML(n)}
        <div class="nbr-detail-grid">
          <div class="nbr-col">
            <div class="nbr-section">
              <div class="nbr-sec-title"><span class="nbr-sec-ico">📍</span> 获取方式</div>
              <div class="nbr-sec-body">${esc(n.wayGet)}</div>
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
              <div class="nbr-sec-body">${esc(n.unique)}</div>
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
              ${renderGiftLoopRowHTML(n)}
              <div class="nbr-gift-tip">${esc(n.gift && n.gift.tip)}</div>
            </div>
            <div class="nbr-house"><span>🏠 房屋升级材料</span> ${esc(n.house)}</div>
          </div>
        </div>
      </section>`;
  }

  function renderRegionSeg() {
    const seg = document.getElementById('seg-neighbor-region');
    if (!seg) return;
    const list = getData().getNeighborsList();
    const regions = getData().getNeighborRegions();
    seg.querySelectorAll('.seg-btn').forEach(b => {
      const val = b.dataset.val;
      if (val === 'all') { b.textContent = `全部 ${list.length} 位`; return; }
      const r = regions.find(x => x.key === val);
      const cnt = list.filter(n => n.regionKey === val).length;
      b.textContent = `${r ? r.short : val} · ${cnt}`;
    });
  }

  function renderNeighborGiftLoop() {
    const box = document.getElementById('neighbor-giftloop-body');
    if (!box) return;
    const g = getData().getNeighborGiftLoop();
    if (!g) { box.innerHTML = '<div class="nbr-empty">暂无送礼循环数据。</div>'; return; }

    const tipsHtml = (g.tips || []).map(t => `
      <div class="giftloop-tip"><span class="giftloop-tip-ico">${t.icon || '✨'}</span><div><b>${esc(t.title)}</b><span>${esc(t.body)}</span></div></div>`).join('');
    const daysHtml = (g.days || []).map(day => `
      <div class="giftloop-day giftloop-day-${esc(day.key)}">
        <div class="giftloop-day-head"><span class="giftloop-day-key">${esc(day.key)}</span><b>${esc(day.label)} 备货清单</b></div>
        <div class="giftloop-items">
          ${(day.items || []).map(it => `
            <div class="giftloop-item">
              <div class="giftloop-item-main"><b>${esc(it.item)}</b><span class="giftloop-qty">×${it.qty}</span></div>
              <div class="giftloop-who">${(it.who || []).map(w => `<span class="nbr-chip nbr-chip-favor">${esc(w)}</span>`).join('')}</div>
              ${it.note ? `<div class="giftloop-item-note">💡 ${esc(it.note)}</div>` : ''}
            </div>`).join('')}
        </div>
      </div>`).join('');
    const s = g.schedule || {};
    const wk = s.weekdays || [];
    const schedRow = (label, arr) => `<tr><td data-label="周次"><b>${label}</b></td>${(arr || []).map((k, i) => `<td data-label="${wk[i] || ('第' + (i + 1) + '天')}"><span class="giftloop-badge giftloop-${esc(k)}">${esc(k)} 日</span></td>`).join('')}</tr>`;
    const byNbr = (g.byNeighbor || []).map(x => `
      <tr>
        <td data-label="友邻"><b>${esc(x.name)}</b></td>
        <td data-label="A 日"><span class="giftloop-badge giftloop-A">A</span> ${esc(x.a)}</td>
        <td data-label="B 日"><span class="giftloop-badge giftloop-B">B</span> ${esc(x.b)}${x.alt ? `<span class="seed-note">${esc(x.alt)}</span>` : ''}</td>
      </tr>`).join('');

    box.innerHTML = `
      <div class="giftloop-tips">${tipsHtml}</div>
      <p class="giftloop-position">⚠️ ${esc(g.positioning)}<span class="giftloop-cost">🪵 ${esc(g.costNote)}</span></p>
      <h3 class="giftloop-sub">📦 A 日 / B 日 当天备货清单</h3>
      <div class="giftloop-days">${daysHtml}</div>
      <h3 class="giftloop-sub">🗓️ 两周排班 <em>${esc(s.rule || '')}</em></h3>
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
      ${g.source ? `<p class="miracle-source">数据来源：${esc(g.source)}</p>` : ''}`;
  }

  function render() {
    renderRegionSeg();
    renderNeighborRules();
    renderNeighborGiftLoop();
    renderNeighborPicker();
    renderNeighborDetail();
    root.Starfarm.shell.syncWorkbenchUI();
  }

  function selectNeighbor(id) {
    const state = getStore().state;
    if (state.selectedNeighborId === id) return;
    state.selectedNeighborId = id;
    renderNeighborPicker();
    renderNeighborDetail();
  }

  function bindEvents() {
    document.querySelectorAll('#seg-neighbor-region .seg-btn').forEach(b => b.addEventListener('click', () => {
      getStore().state.neighborFilter = b.dataset.val;
      document.querySelectorAll('#seg-neighbor-region .seg-btn').forEach(x => x.classList.toggle('active', x === b));
      renderNeighborPicker();
      renderNeighborDetail();
    }));

    const picker = document.getElementById('neighbor-picker');
    if (picker) {
      picker.addEventListener('click', e => {
        const btn = e.target.closest('.nbr-pick');
        if (btn) selectNeighbor(btn.dataset.id);
      });
    }
  }

  root.Starfarm = root.Starfarm || {};
  root.Starfarm.features = root.Starfarm.features || {};
  root.Starfarm.features.neighbors = { render, bindEvents };
})(typeof window !== 'undefined' ? window : globalThis);
