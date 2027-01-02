/**
 * 《星布谷地》种星工作台 —— 启动装配入口（零构建经典 script defer 架构）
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
    const { store, data, shell, features } = sf;

    store.load();
    const initialTab = VALID_TABS.includes(store.state.activeTab) ? store.state.activeTab : 'flowers';

    try {
      await data.ensureTab(initialTab);
    } catch (_) {
      showBootError();
      return;
    }

    shell.applySiteMeta();

    for (const name of VALID_TABS) {
      if (features[name]) shell.registerTab(name, features[name]);
    }

    shell.bindGlobalEvents();
    for (const name of VALID_TABS) {
      if (features[name] && typeof features[name].bindEvents === 'function') {
        features[name].bindEvents();
      }
    }

    await shell.switchTab(initialTab);
    data.scheduleIdlePrefetch(() => {
      if (data.isLoaded('flowers')) shell.updateIslandBadge();
    });
  }

  boot();
})(typeof window !== 'undefined' ? window : globalThis);
