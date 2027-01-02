'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const cropSolver = require(path.join(ROOT, 'src', 'crop_solver.js'));
const cropsData = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'crops.json'), 'utf8'));
const CROPS = cropsData.crops;

function assertNoSameNeighbor(grid) {
  const dirs = cropSolver.CROP_DIRS8;
  const H = grid.length;
  const W = grid[0].length;
  for (let r = 0; r < H; r++) {
    for (let c = 0; c < W; c++) {
      const cell = grid[r][c];
      if (!cell || cell.role === 'blocked' || cell.role === 'flower') continue;
      for (const [dr, dc] of dirs) {
        const nr = r + dr, nc = c + dc;
        if (nr >= 0 && nr < H && nc >= 0 && nc < W && grid[nr][nc]) {
          assert.notEqual(grid[nr][nc].cropId, cell.cropId, `same crop adjacent at (${r},${c}) and (${nr},${nc})`);
        }
      }
    }
  }
}

test('analyzeCropGrid classifies bountiful, exotic, and fruitking cells accurately', () => {
  const bGrid = Array.from({ length: 3 }, () => Array.from({ length: 3 }, () => ({ cropId: 'wheat', role: 'crop' })));
  const bEv = cropSolver.analyzeCropGrid(bGrid, 'bountiful');
  assert.equal(bEv.totalPlots, 9);
  assert.equal(bEv.full8, 1);
  assert.equal(bEv.premiumCount, 1);
  assert.equal(bEv.bountifulFertCount, 8);

  const fkGrid = [
    [{ cropId: '__flower__', role: 'flower' }, { cropId: 'wheat', role: 'bountiful' }, { cropId: 'wheat', role: 'exotic' }],
    [null, { cropId: 'wheat', role: 'seedling' }, { cropId: 'wheat', role: 'blocked' }],
  ];
  const fkEv = cropSolver.analyzeCropGrid(fkGrid, 'fruitking');
  assert.equal(fkEv.totalPlots, 3);
  assert.equal(fkEv.flowerCount, 1);
  assert.equal(fkEv.blockedCount, 1);
  assert.equal(fkEv.premiumCount, 1);
});

test('planCrops handles bountiful multi-patch, remainder, free, and small plots', () => {
  const p90 = cropSolver.planCrops({ maxPlots: 90, goal: 'bountiful', layoutMode: 'patch', patchR: 5, patchC: 6, bountifulCropId: 'wheat' });
  assert.equal(p90.patches.length, 3);
  assert.equal(p90.summary.totalPlots, 90);
  assert.equal(p90.remainderPlots, 0);

  const p70 = cropSolver.planCrops({ maxPlots: 70, goal: 'bountiful', layoutMode: 'patch', patchR: 5, patchC: 6, bountifulCropId: 'wheat' });
  assert.equal(p70.patches.length, 3);
  assert.equal(p70.remainderPlots, 10);
  assert.equal(p70.patches[2].isRemainder, true);
  assert.equal(p70.summary.totalPlots, 70);

  const pFree = cropSolver.planCrops({ maxPlots: 30, goal: 'bountiful', layoutMode: 'free', bountifulCropId: 'rice' });
  assert.equal(pFree.patches.length, 1);
  assert.equal(pFree.summary.totalPlots, 30);

  const pSingleDim = cropSolver.planCrops({ maxPlots: 30, goal: 'bountiful', layoutMode: 'patch', patchR: null, patchC: 5, bountifulCropId: 'wheat' });
  assert.equal(pSingleDim.isExactMultiPatch, false);
  assert.ok(pSingleDim.patches[0].eval.W <= 5);

  const pSmall = cropSolver.solveBountifulCrop(3, 'wheat');
  assert.equal(pSmall.eval.totalPlots, 3);
});

test('planCrops handles exotic 4/5/9 palettes with zero same-crop neighbors', () => {
  const ids9 = CROPS.slice(0, 9).map(c => c.id);
  for (const k of ['4', '5', '9']) {
    const res = cropSolver.planCrops({
      maxPlots: 36,
      goal: 'exotic',
      layoutMode: 'free',
      exoticK: k,
      exoticSelectedIds: ids9,
    });
    assert.equal(res.summary.totalPlots, 36);
    assertNoSameNeighbor(res.patches[0].grid);
  }
});

test('planCrops handles both goal in free and multi-patch modes', () => {
  const freeBoth = cropSolver.planCrops({ maxPlots: 60, goal: 'both', layoutMode: 'free', bothBountifulPlots: 20, exoticK: '9' });
  assert.equal(freeBoth.patches.length, 2);
  assert.equal(freeBoth.summary.totalPlots, 60);

  const patchBoth = cropSolver.planCrops({
    maxPlots: 70, goal: 'both', layoutMode: 'patch', patchR: 5, patchC: 6, bothBountifulPatches: 1, remainderTarget: 'exotic',
  });
  assert.equal(patchBoth.patches.length, 3);
  assert.equal(patchBoth.summary.totalPlots, 70);
  assert.equal(patchBoth.patches[2].mode, 'exotic');
});

test('planCrops handles multi-crop fruitking tone clustering, 6-flower yellow mist, leftovers, and remainder', () => {
  const fkItems = [
    { cropId: 'garlic', cropName: '大蒜', days: 1, nBountiful: 3, nExotic: 2, auraTone: '黄', auraName: '黄雾', auraPrice: 270 },
    { cropId: 'wheat', cropName: '小麦', days: 1, nBountiful: 2, nExotic: 2, auraTone: '绿/青', auraName: '青云', auraPrice: 270 },
  ];

  const iso = cropSolver.planCrops({ maxPlots: 90, goal: 'fruitking', fkItems, fkAuraEnabled: true, fkFlowerShare: 'isolated', fkRemainderMode: 'bountiful' });
  assert.equal(iso.summary.totalFkUnits, 4);
  assert.equal(iso.summary.leftoverMothers.length, 1);
  assert.equal(iso.summary.leftoverMothers[0].leftB, 1);
  assert.ok(iso.summary.totalFkFlowers > 0);
  // 黄雾 2 组独立 6 花 = 12 朵；小麦 2 组独立 4 花 = 8 朵；共 20 朵
  assert.equal(iso.summary.totalFkFlowers, 20);
  assert.ok(iso.patches.some(p => p.isRemainder && p.mode === 'bountiful'));

  const shared = cropSolver.planCrops({ maxPlots: 90, goal: 'fruitking', layoutMode: 'free', fkItems, fkAuraEnabled: true, fkFlowerShare: 'shared', fkRemainderMode: 'none' });
  assert.equal(shared.summary.totalFkUnits, 4);
  assert.equal(shared.summary.totalFkFlowers, 16);
  assert.ok(shared.summary.totalFkFlowers < iso.summary.totalFkFlowers);

  const none = cropSolver.planCrops({ maxPlots: 90, goal: 'fruitking', fkItems, fkAuraEnabled: false });
  assert.equal(none.summary.totalFkFlowers, 0);

  const insufficient = cropSolver.planCrops({
    maxPlots: 90, goal: 'fruitking', fkItems: [{ cropId: 'wheat', cropName: '小麦', days: 1, nBountiful: 1, nExotic: 0 }],
  });
  assert.equal(insufficient.summary.totalFkUnits, 0);
  assert.equal(insufficient.patches.length, 1);

  const over = cropSolver.planCrops({
    maxPlots: 6, goal: 'fruitking', fkItems: [{ cropId: 'wheat', cropName: '小麦', days: 1, nBountiful: 3, nExotic: 3 }],
  });
  assert.equal(over.overCap, true);
});
