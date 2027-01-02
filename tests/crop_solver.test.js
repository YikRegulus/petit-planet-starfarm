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

test('crops.json contains all 68 verified aura entries with exact counts and special tones', () => {
  assert.equal(CROPS.length, 17);
  let total = 0, c2 = 0, c4 = 0, c6 = 0, pureCyan = 0;
  const byKey = new Map();
  for (const crop of CROPS) {
    assert.equal(crop.aura.length, 4, `${crop.id} should have 4 aura entries`);
    for (const a of crop.aura) {
      total++;
      assert.ok([2, 4, 6].includes(a.count), `invalid count on ${crop.id}:${a.name}: ${a.count}`);
      assert.ok(cropSolver.AURA_TONE_META[a.tone], `unknown tone on ${crop.id}:${a.name}: ${a.tone}`);
      if (a.count === 2) c2++;
      else if (a.count === 4) c4++;
      else if (a.count === 6) c6++;
      if (a.tone === '青') pureCyan++;
      byKey.set(`${crop.id}:${a.name}`, a);
    }
  }
  assert.equal(total, 68);
  assert.equal(c2, 48);
  assert.equal(c4, 18);
  assert.equal(c6, 2);
  assert.equal(pureCyan, 1);

  assert.equal(byKey.get('tomato:芝粉').count, 4);
  assert.equal(byKey.get('chili:芝粉').count, 4);
  assert.equal(byKey.get('potato:瑰黄').count, 4);
  assert.equal(byKey.get('garlic:黄雾').count, 6);
  assert.equal(byKey.get('carrot:黄雾').count, 6);
  assert.equal(byKey.get('cabbage:黄雾').count, 4);
  assert.equal(byKey.get('cabbage:黄雾').note, '另一口径×6');
  assert.equal(byKey.get('melon:湖青').tone, '青');
  assert.equal(byKey.get('melon:湖青').count, 2);
  assert.equal(byKey.get('melon:湖青').note, '仅纯青，禁绿');
});

function assertFruitKingInvariants(grid, mode, expectedUnits) {
  const H = grid.length;
  const W = grid[0].length;
  const cropGroup = Array.from({ length: H }, () => Array(W).fill(-1));
  const groups = [];

  for (let r = 0; r < H - 1; r++) {
    for (let c = 0; c < W - 1; c++) {
      const cells = [
        [r, c, grid[r][c]],
        [r, c + 1, grid[r][c + 1]],
        [r + 1, c, grid[r + 1][c]],
        [r + 1, c + 1, grid[r + 1][c + 1]],
      ];
      if (!cells.every(([, , x]) => x && x.role !== 'flower')) continue;
      const roles = new Set(cells.map(([, , x]) => x.role));
      if (roles.has('bountiful') && roles.has('exotic') && roles.has('seedling') && roles.has('blocked')) {
        const gid = groups.length;
        const seedCell = cells.find(([, , x]) => x.role === 'seedling');
        groups.push({ r, c, needFlowers: seedCell[2].needFlowers, seedling: [seedCell[0], seedCell[1]], cropCells: [] });
        for (const [rr, cc, x] of cells) {
          if (x.role !== 'blocked') {
            assert.equal(cropGroup[rr][cc], -1, `overlapping group at (${rr},${cc})`);
            cropGroup[rr][cc] = gid;
            groups[gid].cropCells.push([rr, cc]);
          }
        }
      }
    }
  }

  assert.equal(groups.length, expectedUnits, `expected ${expectedUnits} fruitking groups, got ${groups.length}`);

  // 任意两组作物格 8 邻域零接触（防跨组锁亲本）
  for (let r = 0; r < H; r++) {
    for (let c = 0; c < W; c++) {
      const gid = cropGroup[r][c];
      if (gid < 0) continue;
      for (const [dr, dc] of cropSolver.CROP_DIRS8) {
        const nr = r + dr, nc = c + dc;
        if (nr >= 0 && nr < H && nc >= 0 && nc < W && cropGroup[nr][nc] >= 0) {
          assert.equal(cropGroup[nr][nc], gid, `cross-group crop adjacency at (${r},${c}) and (${nr},${nc})`);
        }
      }
    }
  }

  // 每组外框正交/8 邻接花数严格等于 needFlowers
  const flowerUsers = new Map();
  for (let gid = 0; gid < groups.length; gid++) {
    const g = groups[gid];
    const adjFlowers = new Set();
    for (let dr = -1; dr <= 2; dr++) {
      for (let dc = -1; dc <= 2; dc++) {
        if (dr >= 0 && dr <= 1 && dc >= 0 && dc <= 1) continue;
        const nr = g.r + dr, nc = g.c + dc;
        if (nr >= 0 && nr < H && nc >= 0 && nc < W && grid[nr][nc] && grid[nr][nc].role === 'flower') {
          const key = `${nr},${nc}`;
          adjFlowers.add(key);
          if (!flowerUsers.has(key)) flowerUsers.set(key, new Set());
          flowerUsers.get(key).add(gid);
        }
      }
    }
    if (mode !== 'none') {
      assert.equal(adjFlowers.size, g.needFlowers, `group ${gid} expected ${g.needFlowers} adjacent flowers, got ${adjFlowers.size}`);
      if (g.needFlowers === 2) {
        let seedAdj = 0;
        const [sr, sc] = g.seedling;
        for (const [dr, dc] of cropSolver.CROP_DIRS8) {
          const nr = sr + dr, nc = sc + dc;
          if (nr >= 0 && nr < H && nc >= 0 && nc < W && grid[nr][nc] && grid[nr][nc].role === 'flower') seedAdj++;
        }
        assert.equal(seedAdj, 2, `×2 group ${gid} seedling should touch both flowers, got ${seedAdj}`);
      }
    } else {
      assert.equal(adjFlowers.size, 0);
    }
  }

  if (mode === 'isolated') {
    for (const [fkey, users] of flowerUsers.entries()) {
      assert.equal(users.size, 1, `isolated flower ${fkey} should serve exactly 1 group, got ${users.size}`);
    }
  }
}

test('planCrops handles exact ×2/×4/×6 counts, pure cyan separation, and shared ×2 mirroring', () => {
  // 纯 ×2 组（1~5 组）在 isolated 与 shared 下满足全部不变量
  for (let n = 1; n <= 5; n++) {
    const items = [{ cropId: 'wheat', cropName: '小麦', days: 1, nBountiful: n, nExotic: n, auraTone: '绿/青', auraName: '湖青', auraCount: 2, auraPrice: 225 }];
    const iso = cropSolver.planCrops({ maxPlots: 90, goal: 'fruitking', layoutMode: 'free', fkItems: items, fkAuraEnabled: true, fkFlowerShare: 'isolated' });
    assertFruitKingInvariants(iso.patches[0].grid, 'isolated', n);
    assert.equal(iso.summary.totalFkFlowers, n * 2);

    const sh = cropSolver.planCrops({ maxPlots: 90, goal: 'fruitking', layoutMode: 'free', fkItems: items, fkAuraEnabled: true, fkFlowerShare: 'shared' });
    assertFruitKingInvariants(sh.patches[0].grid, 'shared', n);
    const expectedShared = Math.ceil(n / 2) * 2;
    assert.equal(sh.summary.totalFkFlowers, expectedShared, `shared ×2 for n=${n}`);
  }

  // patchC=10 放 4 组 ×2，应按 2+2 对排仅用 4 花（避免 3+1 浪费成 6 花）
  const sh10 = cropSolver.planCrops({
    maxPlots: 90, goal: 'fruitking', layoutMode: 'patch', patchC: 10,
    fkItems: [{ cropId: 'wheat', cropName: '小麦', days: 1, nBountiful: 4, nExotic: 4, auraTone: '绿/青', auraName: '湖青', auraCount: 2 }],
    fkAuraEnabled: true, fkFlowerShare: 'shared',
  });
  assertFruitKingInvariants(sh10.patches[0].grid, 'shared', 4);
  assert.ok(sh10.patches[0].eval.W <= 10);
  assert.equal(sh10.summary.totalFkFlowers, 4);

  // 同色混合 ×6 + ×4 + ×2（黄色：大蒜黄雾×6 + 卷心菜黄雾×4 + 草莓瑰黄×2）
  const yellowMix = [
    { cropId: 'garlic', cropName: '大蒜', days: 1, nBountiful: 1, nExotic: 1, auraTone: '黄', auraName: '黄雾', auraCount: 6 },
    { cropId: 'cabbage', cropName: '卷心菜', days: 2, nBountiful: 1, nExotic: 1, auraTone: '黄', auraName: '黄雾', auraCount: 4, auraNote: '另一口径×6' },
    { cropId: 'strawberry', cropName: '草莓', days: 2, nBountiful: 2, nExotic: 2, auraTone: '黄', auraName: '瑰黄', auraCount: 2 },
  ];
  const ymIso = cropSolver.planCrops({ maxPlots: 90, goal: 'fruitking', layoutMode: 'free', fkItems: yellowMix, fkAuraEnabled: true, fkFlowerShare: 'isolated' });
  assertFruitKingInvariants(ymIso.patches[0].grid, 'isolated', 4);
  assert.equal(ymIso.summary.totalFkFlowers, 6 + 4 + 4);
  assert.ok(ymIso.patches[0].note.includes('另一口径×6'));

  const ymSh = cropSolver.planCrops({ maxPlots: 90, goal: 'fruitking', layoutMode: 'free', fkItems: yellowMix, fkAuraEnabled: true, fkFlowerShare: 'shared' });
  assertFruitKingInvariants(ymSh.patches[0].grid, 'shared', 4);
  assert.equal(ymSh.summary.totalFkFlowers, 6 + 2 + 2);

  // 甜瓜·湖青必须独立聚为「青」色带，不可与小麦·湖青「绿/青」合并
  const cyanSplit = [
    { cropId: 'wheat', cropName: '小麦', days: 1, nBountiful: 1, nExotic: 1, auraTone: '绿/青', auraName: '湖青', auraCount: 2 },
    { cropId: 'melon', cropName: '甜瓜', days: 2, nBountiful: 1, nExotic: 1, auraTone: '青', auraName: '湖青', auraCount: 2, auraNote: '仅纯青，禁绿' },
  ];
  const cs = cropSolver.planCrops({ maxPlots: 90, goal: 'fruitking', layoutMode: 'free', fkItems: cyanSplit, fkAuraEnabled: true, fkFlowerShare: 'isolated' });
  assert.equal(cs.patches.length, 2);
  assert.deepEqual(cs.patches.map(p => p.tone), ['绿/青', '青']);
  assertFruitKingInvariants(cs.patches[0].grid, 'isolated', 1);
  assertFruitKingInvariants(cs.patches[1].grid, 'isolated', 1);
  assert.ok(cs.patches[1].note.includes('仅纯青，禁绿'));

  // 3 个基础 ×4 例外（番茄芝粉 / 辣椒芝粉 / 土豆瑰黄）
  const base4 = [
    { cropId: 'tomato', cropName: '番茄', days: 2, nBountiful: 1, nExotic: 1, auraTone: '红', auraName: '芝粉', auraCount: 4 },
    { cropId: 'chili', cropName: '辣椒', days: 1, nBountiful: 1, nExotic: 1, auraTone: '红', auraName: '芝粉', auraCount: 4 },
    { cropId: 'potato', cropName: '土豆', days: 2, nBountiful: 1, nExotic: 1, auraTone: '黄', auraName: '瑰黄', auraCount: 4 },
  ];
  const b4 = cropSolver.planCrops({ maxPlots: 90, goal: 'fruitking', layoutMode: 'free', fkItems: base4, fkAuraEnabled: true, fkFlowerShare: 'isolated' });
  assert.equal(b4.patches.length, 2);
  assert.equal(b4.summary.totalFkFlowers, 12);
  b4.patches.forEach(p => assertFruitKingInvariants(p.grid, 'isolated', p.unitCount));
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
