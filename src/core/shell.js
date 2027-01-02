/**
 * 《星布谷地》全站壳层交互模块（顶栏/底栏 Tab、表驱动抽屉、Bottom Sheet、批量滚动提示、Toast、Modal）
 * 挂载 window.Starfarm.shell
 */
(function (root) {
  'use strict';

  let activeMobileSheet = null; // 'flower' | 'crop' | null
  let switchTabSeq = 0;
  let scrollTicking = false;
  const tabHandlers = {};
  const boundFeatures = new Set();

  function getStore() { return root.Starfarm.store; }
  function getData() { return root.Starfarm.data; }

  function showToast(msg) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.add('hidden'), 2400);
  }

  function applySiteMeta() {
    const meta = getData().getSiteMeta();
    if (!meta) return;
    document.title = meta.siteName;
    document.getElementById('site-title').textContent = meta.siteName;
    document.getElementById('site-subtitle').textContent = meta.subtitle;
    document.getElementById('data-version-badge').textContent = meta.dataVersion;
    document.getElementById('footer-signature').textContent = meta.footerNote;
    document.getElementById('footer-version').textContent = `${meta.gameVersion} ｜ 数据更新：${meta.dataVersion}`;
    document.getElementById('changelog-body').innerHTML = (meta.changelog || []).map(entry => `
      <div class="rule-card">
        <h4>📅 ${entry.date} · ${entry.title}</h4>
        <ul>${entry.items.map(it => `<li>${it}</li>`).join('')}</ul>
      </div>`).join('');
  }

  function getDrawerConfigs() {
    const cropCount = getData().getCropList().length || 17;
    return [
      { key: 'cropRefOpen',    panelId: 'crop-ref-drawer',       btnId: 'btn-toggle-crop-ref',    openText: `📒 收起全 ${cropCount} 作物速查表 ▴`, closedText: `📒 展开全 ${cropCount} 作物速查表 ▾` },
      { key: 'giftLoopOpen',   panelId: 'neighbor-giftloop-body', btnId: 'btn-toggle-giftloop',    openText: '🔁 收起家具循环 ▴', closedText: '🔁 家具互换循环 ▾' },
      { key: 'rulesOpen',      panelId: 'neighbor-rules',         btnId: 'btn-toggle-rules',       openText: '📋 收起送礼规则 ▴', closedText: '📋 送礼规则 ▾' },
      { key: 'miracleOpen',    panelId: 'miracle-body',           btnId: 'btn-toggle-miracle',     openText: '收起量产方案 ▴', closedText: '展开量产方案 ▾' },
      { key: 'flowerFlowOpen', panelId: 'flower-flow-drawer',     btnId: 'btn-toggle-flower-flow', openText: '🔀 收起杂交合成路线 ▴', closedText: '🔀 展开杂交合成路线 ▾' },
      { key: 'bagDrawerOpen',  panelId: 'drawer-bag',             btnId: 'btn-toggle-bag',         openText: '🎒 收起背包库存 ▴', closedText: '🎒 录入背包库存 ▾' },
      { key: 'gapDrawerOpen',  panelId: 'drawer-gap',             btnId: 'btn-toggle-gap',         openText: '🚜 收起缺料推荐 ▴', closedText: '🚜 缺料诊断与推荐种田 ▾' },
    ];
  }

  function syncWorkbenchUI() {
    const state = getStore().state;

    const sidebars = [
      { wrapId: 'crop-workbench',   expandId: 'btn-expand-crop-sidebar',   key: 'cropSidebarCollapsed' },
      { wrapId: 'flower-workbench', expandId: 'btn-expand-flower-sidebar', key: 'flowerSidebarCollapsed' },
    ];
    for (const s of sidebars) {
      const wrap = document.getElementById(s.wrapId);
      if (wrap) wrap.classList.toggle('sidebar-collapsed', !!state[s.key]);
      const exp = document.getElementById(s.expandId);
      if (exp) exp.classList.toggle('hidden', !state[s.key]);
    }

    for (const d of getDrawerConfigs()) {
      const panel = document.getElementById(d.panelId);
      const btn = document.getElementById(d.btnId);
      if (!panel || !btn) continue;
      const open = !!state[d.key];
      panel.classList.toggle('hidden', !open);
      btn.classList.toggle('is-open', open);
      btn.textContent = open ? d.openText : d.closedText;
    }

    const sidebar = document.getElementById('recipe-sidebar');
    const btnMobFilter = document.getElementById('btn-toggle-mobile-recipe-filters');
    if (sidebar && btnMobFilter) {
      const activeExtraCount = [
        state.recipeDishTypeFilter !== 'all',
        state.recipeLevelFilter !== 'all',
        state.recipeQualityFilter !== 'all',
        state.recipeStatusFilter !== 'all',
        state.recipeBuffFilter !== 'all',
      ].filter(Boolean).length;
      sidebar.classList.toggle('is-open', !!state.mobileRecipeFilterOpen);
      btnMobFilter.classList.toggle('is-open', !!state.mobileRecipeFilterOpen);
      const countTxt = activeExtraCount > 0 ? ` (${activeExtraCount})` : '';
      btnMobFilter.textContent = state.mobileRecipeFilterOpen ? `🎛️ 收起筛选${countTxt} ▴` : `🎛️ 更多筛选${countTxt} ▾`;
    }
  }

  function openMobileSheet(which) {
    if (root.innerWidth > 768) return;
    closeMobileSheet();
    const el = document.getElementById(which === 'flower' ? 'flower-split-left' : 'crop-split-left');
    const backdrop = document.getElementById('mobile-sheet-backdrop');
    if (!el || !backdrop) return;
    activeMobileSheet = which;
    el.classList.add('mobile-sheet-open');
    backdrop.classList.remove('hidden');
    document.body.classList.add('sheet-open');
    const closeBtn = el.querySelector('.sheet-close-btn');
    if (closeBtn) closeBtn.focus({ preventScroll: true });
  }

  function closeMobileSheet() {
    if (!activeMobileSheet) return;
    const flw = document.getElementById('flower-split-left');
    const crp = document.getElementById('crop-split-left');
    const backdrop = document.getElementById('mobile-sheet-backdrop');
    if (flw) flw.classList.remove('mobile-sheet-open');
    if (crp) crp.classList.remove('mobile-sheet-open');
    if (backdrop) backdrop.classList.add('hidden');
    document.body.classList.remove('sheet-open');
    activeMobileSheet = null;
  }

  function updateHScrollEdges(el) {
    const canLeft = el.scrollLeft > 4;
    const canRight = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
    el.classList.toggle('can-scroll-left', canLeft);
    el.classList.toggle('can-scroll-right', canRight);
  }

  function syncScrollHints() {
    const targets = [];
    document.querySelectorAll('.grid-scroll-wrap').forEach(el => {
      const prev = el.previousElementSibling;
      const hint = prev && prev.classList.contains('grid-scroll-hint') ? prev : null;
      targets.push({ el, hint });
    });
    ['seg-recipe-dishtype', 'seg-crop-filter'].forEach(id => {
      const el = document.getElementById(id);
      if (el) targets.push({ el, hint: null });
    });

    // 批量读（避免读写交替造成 forced synchronous layout）
    const snapshots = targets.map(({ el, hint }) => {
      const scrollable = el.scrollWidth > el.clientWidth + 4;
      const canLeft = scrollable && el.scrollLeft > 4;
      const canRight = scrollable && (el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
      return { el, hint, scrollable, canLeft, canRight };
    });

    // 批量写
    for (const s of snapshots) {
      s.el.classList.toggle('is-scrollable', s.scrollable);
      if (s.hint) s.hint.classList.toggle('hidden', !s.scrollable);
      if (s.scrollable) {
        s.el.classList.toggle('can-scroll-left', s.canLeft);
        s.el.classList.toggle('can-scroll-right', s.canRight);
        if (!s.el.dataset.hintBound) {
          s.el.dataset.hintBound = '1';
          s.el.addEventListener('scroll', () => updateHScrollEdges(s.el), { passive: true });
        }
      } else {
        s.el.classList.remove('can-scroll-left', 'can-scroll-right');
      }
    }
  }

  function updateMobileJumpFab() {
    const fab = document.getElementById('mobile-jump-fab');
    if (!fab) return;
    const state = getStore().state;
    const isTablet = root.innerWidth >= 769 && root.innerWidth <= 1023;
    const isTargetTab = state.activeTab === 'crops' || state.activeTab === 'flowers';
    if (!isTablet || !isTargetTab) {
      fab.classList.add('hidden');
      return;
    }
    fab.classList.remove('hidden');
    const targetId = state.activeTab === 'crops' ? 'crop-split-right' : 'flower-split-right';
    const targetEl = document.getElementById(targetId);
    if (!targetEl) return;
    const rect = targetEl.getBoundingClientRect();
    fab.textContent = rect.top > 150 ? '↓ 看排阵蓝图' : '↑ 调参数';
  }

  function onScrollThrottled() {
    if (scrollTicking) return;
    scrollTicking = true;
    requestAnimationFrame(() => {
      scrollTicking = false;
      updateMobileJumpFab();
    });
  }

  function updateIslandBadge() {
    const store = getStore();
    const species = getData().getFlowerSpecies();
    let cnt = 0;
    for (const sp of species) {
      if (sp.id === 'custom') continue;
      if (store.isSpeciesActiveOnIsland(sp) && store.speciesTotalFlowers(sp) > 0) cnt++;
    }
    const badge = document.getElementById('island-active-badge');
    if (badge) badge.textContent = String(cnt);
    const mobBadge = document.getElementById('mobile-island-badge');
    if (mobBadge) {
      mobBadge.textContent = String(cnt);
      mobBadge.classList.toggle('hidden', cnt === 0);
    }
  }

  function updateMobileSummaryBars() {
    for (const h of Object.values(tabHandlers)) {
      if (h && typeof h.updateMobileSummary === 'function') h.updateMobileSummary();
    }
  }

  function registerTab(name, handlers) {
    tabHandlers[name] = handlers;
  }

  function ensureTabBound(tab) {
    if (boundFeatures.has(tab)) return;
    const feat = root.Starfarm.features && root.Starfarm.features[tab];
    if (!feat) return;
    boundFeatures.add(tab);
    registerTab(tab, feat);
    if (typeof feat.bindEvents === 'function') feat.bindEvents();
  }

  async function switchTab(tab) {
    closeMobileSheet();
    const seq = ++switchTabSeq;
    const store = getStore();
    const data = getData();
    store.state.activeTab = tab;

    data.ensureTabStyle(tab);
    const bootStyle = document.getElementById('sf-boot-style');
    if (bootStyle && bootStyle.parentNode) bootStyle.parentNode.removeChild(bootStyle);

    document.querySelectorAll('.nav-tab, .mobile-nav-tab').forEach(b => {
      const on = b.dataset.tab === tab;
      b.classList.toggle('active', on);
      if (on) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    });
    for (const id of ['flowers', 'island', 'crops', 'recipes', 'neighbors']) {
      const el = document.getElementById(`tab-${id}`);
      if (el) el.classList.toggle('hidden', tab !== id);
    }

    await Promise.all([data.ensureTab(tab), data.ensureFeature(tab)]);
    if (seq !== switchTabSeq) return;

    ensureTabBound(tab);
    const handler = tabHandlers[tab];
    if (handler && typeof handler.render === 'function') handler.render();

    syncWorkbenchUI();
    updateMobileSummaryBars();
    updateMobileJumpFab();
    requestAnimationFrame(syncScrollHints);
    root.scrollTo({ top: 0, behavior: 'instant' });
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
    store.save();
    if (data.isLoaded('flowers')) updateIslandBadge();
  }

  function bindGlobalEvents() {
    const store = getStore();
    const state = store.state;

    document.querySelectorAll('.nav-tab, .mobile-nav-tab').forEach(b => {
      b.addEventListener('click', () => switchTab(b.dataset.tab));
    });

    const sidebarToggles = [
      { id: 'btn-collapse-crop-sidebar', key: 'cropSidebarCollapsed', val: true },
      { id: 'btn-expand-crop-sidebar', key: 'cropSidebarCollapsed', val: false },
      { id: 'btn-collapse-flower-sidebar', key: 'flowerSidebarCollapsed', val: true },
      { id: 'btn-expand-flower-sidebar', key: 'flowerSidebarCollapsed', val: false },
    ];
    for (const t of sidebarToggles) {
      const el = document.getElementById(t.id);
      if (el) el.addEventListener('click', () => { state[t.key] = t.val; syncWorkbenchUI(); });
    }

    const simpleDrawers = [
      { id: 'btn-toggle-crop-ref', key: 'cropRefOpen', afterOpen: () => requestAnimationFrame(syncScrollHints) },
      { id: 'btn-toggle-flower-flow', key: 'flowerFlowOpen' },
      { id: 'btn-toggle-giftloop', key: 'giftLoopOpen' },
      { id: 'btn-toggle-rules', key: 'rulesOpen' },
      { id: 'btn-toggle-miracle', key: 'miracleOpen' },
    ];
    for (const d of simpleDrawers) {
      const el = document.getElementById(d.id);
      if (!el) continue;
      el.addEventListener('click', () => {
        state[d.key] = !state[d.key];
        syncWorkbenchUI();
        if (state[d.key] && d.afterOpen) d.afterOpen();
      });
    }

    const btnOpenFlwSheet = document.getElementById('btn-open-flower-sheet');
    if (btnOpenFlwSheet) btnOpenFlwSheet.addEventListener('click', () => openMobileSheet('flower'));
    const btnOpenCrpSheet = document.getElementById('btn-open-crop-sheet');
    if (btnOpenCrpSheet) btnOpenCrpSheet.addEventListener('click', () => openMobileSheet('crop'));
    document.querySelectorAll('[data-close-sheet]').forEach(b => b.addEventListener('click', closeMobileSheet));
    const sheetBackdrop = document.getElementById('mobile-sheet-backdrop');
    if (sheetBackdrop) sheetBackdrop.addEventListener('click', closeMobileSheet);

    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return;
      if (activeMobileSheet) { closeMobileSheet(); return; }
      document.querySelectorAll('.modal-backdrop:not(.hidden)').forEach(m => m.classList.add('hidden'));
    });

    const fab = document.getElementById('mobile-jump-fab');
    if (fab) {
      fab.addEventListener('click', () => {
        const targetId = state.activeTab === 'crops' ? 'crop-split-right' : 'flower-split-right';
        const targetEl = document.getElementById(targetId);
        if (targetEl && targetEl.getBoundingClientRect().top > 150) {
          targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
        } else {
          root.scrollTo({ top: 0, behavior: 'smooth' });
        }
      });
    }

    root.addEventListener('scroll', onScrollThrottled, { passive: true });
    root.addEventListener('resize', () => {
      if (root.innerWidth > 768) closeMobileSheet();
      updateMobileJumpFab();
      syncScrollHints();
    }, { passive: true });

    const btnRules = document.getElementById('btn-rules');
    if (btnRules) btnRules.addEventListener('click', () => document.getElementById('modal-rules').classList.remove('hidden'));
    const btnLog = document.getElementById('btn-changelog');
    if (btnLog) btnLog.addEventListener('click', () => document.getElementById('modal-changelog').classList.remove('hidden'));
    document.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => document.getElementById(b.dataset.close).classList.add('hidden')));
    document.querySelectorAll('.modal-backdrop').forEach(bd => bd.addEventListener('click', e => { if (e.target === bd) bd.classList.add('hidden'); }));

    root.addEventListener('pagehide', () => store.save());
    root.addEventListener('beforeunload', () => store.save());
  }

  root.Starfarm = root.Starfarm || {};
  root.Starfarm.shell = {
    showToast,
    applySiteMeta,
    syncWorkbenchUI,
    openMobileSheet,
    closeMobileSheet,
    syncScrollHints,
    updateMobileJumpFab,
    updateIslandBadge,
    updateMobileSummaryBars,
    registerTab,
    switchTab,
    bindGlobalEvents,
  };
})(typeof window !== 'undefined' ? window : globalThis);
