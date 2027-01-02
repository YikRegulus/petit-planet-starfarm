/**
 * 《星布谷地》种星工作台 —— 启动装配入口（零构建经典 script defer + 按需懒加载架构）
 */
(function (root) {
  'use strict';

  const VALID_TABS = ['flowers', 'crops', 'recipes', 'island', 'neighbors'];

  function showBootError() {
    for (const id of VALID_TABS) {
      const el = document.getElementById(`tab-${id}`);
      if (el) el.classList.add('hidden');
    }
    const errEl = document.getElementById('boot-error');
    if (errEl) errEl.classList.remove('hidden');
  }

  async function boot() {
    const sf = root.Starfarm;
    const { store, data, shell } = sf;

    store.load();
    const candidateTab = root.__STARFARM_INIT_TAB__ || store.state.activeTab;
    const initialTab = VALID_TABS.includes(candidateTab) ? candidateTab : 'flowers';

    try {
      await Promise.all([data.ensureTab(initialTab), data.ensureFeature(initialTab)]);
    } catch (_) {
      showBootError();
      return;
    }

    shell.applySiteMeta();
    shell.bindGlobalEvents();
    await shell.switchTab(initialTab);
    data.scheduleIdlePrefetch(() => {
      if (data.isLoaded('flowers')) shell.updateIslandBadge();
    });
  }

  boot();
})(typeof window !== 'undefined' ? window : globalThis);
