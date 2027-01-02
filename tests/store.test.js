'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const { createStore } = require(path.join(ROOT, 'src', 'core', 'store.js'));

function makeMemoryAdapter(seed = {}) {
  const mem = {
    primary: seed.primary ?? null,
    session: seed.session ?? null,
    windowName: seed.windowName ?? null,
    legacy: seed.legacy ?? null,
    writes: [],
  };
  return {
    mem,
    readPrimary: () => mem.primary,
    readSession: () => mem.session,
    readWindowName: () => mem.windowName,
    readLegacy: () => mem.legacy,
    writeAll(payload) {
      mem.primary = payload;
      mem.session = payload;
      mem.windowName = payload;
      mem.writes.push(payload);
    },
  };
}

test('store saves and loads persisted state fields accurately', () => {
  const adapter = makeMemoryAdapter();
  const s1 = createStore(adapter);
  s1.state.activeTab = 'crops';
  s1.state.cropMaxPlots = 75;
  s1.state.pinnedRecipeIds = ['r1', 'r2'];
  s1.state.bagCrops = { wheat: { n: 3, p: 2, g: 1 } };
  s1.state.neighborFilter = 'hexia-h83'; // non-persisted UI state
  s1.save();

  const s2 = createStore(adapter);
  s2.load();
  assert.equal(s2.state.activeTab, 'crops');
  assert.equal(s2.state.cropMaxPlots, 75);
  assert.deepEqual(s2.state.pinnedRecipeIds, ['r1', 'r2']);
  assert.deepEqual(s2.state.bagCrops, { wheat: { n: 3, p: 2, g: 1 } });
  assert.equal(s2.state.neighborFilter, 'all');
});

test('store falls back from primary to session to window.name', () => {
  const payload = JSON.stringify({ speciesId: 'lily', optStyle: 'wbwbw' });
  const sSession = createStore(makeMemoryAdapter({ session: payload }));
  sSession.load();
  assert.equal(sSession.state.speciesId, 'lily');
  assert.equal(sSession.state.optStyle, 'max_exp');

  const payload2 = JSON.stringify({ speciesId: 'rose', optStyle: 'wbwb' });
  const sWin = createStore(makeMemoryAdapter({ windowName: payload2 }));
  sWin.load();
  assert.equal(sWin.state.speciesId, 'rose');
  assert.equal(sWin.state.optStyle, 'dual_align');
});

test('store migrates legacy v2.1 flower counts without overwriting v2.2 crop defaults', () => {
  const legacy = JSON.stringify({
    countsBySpecies: { iceflower: { white: 12, blue: 6 } },
    activeSpeciesMap: { iceflower: true },
    cropMaxPlots: 36, // should NOT overwrite v2.2 default 90
  });
  const s = createStore(makeMemoryAdapter({ legacy }));
  s.load();
  assert.deepEqual(s.state.countsBySpecies.iceflower, { white: 12, blue: 6 });
  assert.equal(s.state.activeSpeciesMap.iceflower, true);
  assert.equal(s.state.cropMaxPlots, 90);
});

test('store helpers manage species counts, manual grids, and farm recommendations', () => {
  const adapter = makeMemoryAdapter();
  const s = createStore(adapter);
  const sp = {
    id: 'testsp',
    defaultActive: true,
    flowers: [{ id: 'w', defaultCount: 4 }, { id: 'b', defaultCount: 2 }],
  };
  s.initSpeciesCounts([sp]);
  assert.equal(s.speciesTotalFlowers(sp), 6);
  assert.equal(s.isSpeciesActiveOnIsland(sp), true);

  s.state.manualGrids['testsp:r1:0'] = [['A']];
  s.state.patchRotations['testsp:r1:0'] = true;
  s.state.pickedCell['testsp:r1:0'] = { r: 0, c: 0 };
  s.clearSpeciesManualGrids('testsp');
  assert.equal(Object.keys(s.state.manualGrids).length, 0);
  assert.equal(Object.keys(s.state.patchRotations).length, 0);
  assert.deepEqual(s.state.pickedCell, {});

  s.applyFarmRecommendation({ goal: 'both', singleId: 'rice', exoticK: 5, exoticIds: ['wheat', 'rice', 'chili', 'garlic', 'corn'] });
  assert.equal(s.state.cropGoal, 'both');
  assert.equal(s.state.cropSingleId, 'rice');
  assert.equal(s.state.exoticK, '5');
  assert.equal(s.state.cropExoticSelected['5'].length, 5);
  assert.ok(adapter.mem.writes.length >= 1);
});
