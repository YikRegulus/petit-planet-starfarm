'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const solver = require(path.join(ROOT, 'src', 'solver.js'));
const flowersData = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'flowers.json'), 'utf8'));
const SPECIES = flowersData.FLOWER_SPECIES;
const CLI_PATH = path.join(ROOT, 'scripts', 'flower-cli.js');

function getSpecies(id) {
  const sp = SPECIES.find(s => s.id === id);
  assert.ok(sp, `species ${id} should exist`);
  return sp;
}

test('normalizeStyle maps all legacy aliases consistently', () => {
  for (const alias of ['max_exp', 'wbwbw', 'pair1v1', '1v1', '5cell']) {
    assert.equal(solver.normalizeStyle(alias), 'max_exp');
  }
  assert.equal(solver.normalizeStyle('wbwb'), 'wbwb');
  assert.equal(solver.normalizeStyle('dual_align'), 'dual_align');
  assert.equal(solver.normalizeStyle(undefined), 'dual_align');
  assert.equal(solver.normalizeStyle('unknown'), 'dual_align');
});

test('evaluateGrid is deterministic and captures cross / self / interference stats', () => {
  const grid1v1 = [['B', 'A']];
  const ev1 = solver.evaluateGrid(grid1v1, 'cross');
  const ev2 = solver.evaluateGrid(grid1v1, 'cross');
  assert.deepEqual(ev1, ev2);
  assert.equal(ev1.countA, 1);
  assert.equal(ev1.countB, 1);
  assert.equal(ev1.invalidEdges, 0);
  assert.equal(ev1.buried, 0);
  assert.equal(ev1.avgPurity, 100);
  assert.ok(ev1.expectedChildren > 0);
  assert.equal(ev1.expectedNew, +(ev1.expectedChildren * solver.M6_Q_NEW).toFixed(2));
  assert.equal(ev1.expectedCopyA, +(ev1.expectedChildren * (1 - solver.M6_Q_NEW) * 0.5).toFixed(2));
  assert.equal(ev1.expectedCopyB, +(ev1.expectedChildren * (1 - solver.M6_Q_NEW) * 0.5).toFixed(2));

  const gridAABB = [
    ['A', 'A', 'B', 'B'],
    ['A', 'A', 'B', 'B'],
  ];
  const evAABB = solver.evaluateGrid(gridAABB, 'cross');
  assert.ok(evAABB.invalidEdges > 0);
  assert.ok(evAABB.selfLeakRolls > 0);

  const gridSelf4 = [
    ['A', 'A'],
    ['A', 'A'],
  ];
  const evSelf = solver.evaluateGrid(gridSelf4, 'self');
  assert.equal(evSelf.countA, 4);
  assert.equal(evSelf.countB, 0);
  assert.equal(evSelf.invalidEdges, 0);
  assert.equal(evSelf.buried, 0);
  assert.equal(evSelf.expectedCopyB, 0);
  assert.ok(evSelf.expectedChildren > 0);

  const evSingle = solver.evaluateGrid([['A']], 'self');
  assert.equal(evSingle.expectedChildren, 0);

  const evStrict = solver.evaluateGrid([['B', 'A', 'B', 'A']], 'cross_strict');
  assert.equal(evStrict.invalidEdges, 0);
  assert.equal(evStrict.selfLeakRolls, 0);
  assert.equal(evStrict.avgPurity, 100);
});

test('evaluateGrid populates cellAdjacent counts for empty cells', () => {
  const grid = [
    ['A', null, 'B'],
    [null, 'A', null],
  ];
  const ev = solver.evaluateGrid(grid, 'cross');
  assert.equal(ev.cellAdjacent[0][1], 3);
  assert.equal(ev.cellAdjacent[1][0], 2);
  assert.equal(ev.cellAdjacent[1][2], 2);
  assert.equal(ev.cellAdjacent[0][0], null);
  assert.equal(ev.cellAdjacent[0][2], null);
  assert.equal(ev.cellAdjacent[1][1], null);
});

test('solveZone handles dual_align, max_exp, wbwb, cross_strict, self, and bounds', () => {
  const dual11 = solver.solveZone({ nA: 4, nB: 4, mode: 'cross', optStyle: 'dual_align' });
  assert.equal(dual11.tag, 'dual_align');
  assert.equal(dual11.eval.buried, 0);
  assert.equal(dual11.eval.countA, 4);
  assert.equal(dual11.eval.countB, 4);

  const dual15 = solver.solveZone({ nA: 4, nB: 6, mode: 'cross', optStyle: 'dual_align' });
  assert.equal(dual15.tag, 'dual_align');
  assert.equal(dual15.eval.buried, 0);
  assert.equal(dual15.eval.countA, 4);

  const dual21 = solver.solveZone({ nA: 5, nB: 10, mode: 'cross', optStyle: 'dual_align' });
  assert.equal(dual21.tag, 'dual_align');
  assert.equal(dual21.eval.buried, 0);
  assert.equal(dual21.eval.countA, 5);

  const dualRow1 = solver.solveZone({ nA: 3, nB: 3, mode: 'cross', maxR: 1, optStyle: 'dual_align' });
  assert.equal(dualRow1.eval.H, 1);
  assert.equal(dualRow1.eval.invalidEdges, 0);

  const maxExp = solver.solveZone({ nA: 6, nB: 6, mode: 'cross', optStyle: 'max_exp' });
  assert.equal(maxExp.tag, 'max_exp');
  assert.equal(maxExp.eval.invalidEdges, 0);
  assert.equal(maxExp.eval.buried, 0);

  const wbwb = solver.solveZone({ nA: 4, nB: 4, mode: 'cross', optStyle: 'wbwb' });
  assert.equal(wbwb.tag, 'wbwb');
  assert.equal(wbwb.eval.invalidEdges, 0);
  assert.equal(wbwb.eval.buried, 0);

  const strict = solver.solveZone({ nA: 4, nB: 4, mode: 'cross_strict', optStyle: 'dual_align' });
  assert.equal(strict.tag, 'wbwb');
  assert.equal(strict.eval.selfLeakRolls, 0);
  assert.equal(strict.eval.invalidEdges, 0);

  for (const [nA, expectedUsed] of [[4, 4], [5, 4], [6, 6], [7, 7], [8, 8]]) {
    const s = solver.solveZone({ nA, mode: 'self' });
    assert.ok(s, `self solve should succeed for nA=${nA}`);
    assert.equal(s.eval.countA, expectedUsed);
    assert.equal(s.eval.buried, 0);
  }

  const bounded = solver.solveZone({ nA: 6, nB: 6, mode: 'cross', maxR: 3, maxC: 6, optStyle: 'dual_align' });
  assert.ok(bounded.eval.H <= 3 && bounded.eval.W <= 6);
  const singleBound = solver.solveZone({ nA: 6, nB: 6, mode: 'cross', maxR: null, maxC: 4, optStyle: 'max_exp' });
  assert.ok(singleBound.eval.W <= 4);
});

test('solveZoneMultiPatch respects patch bounds and clamps customPatchCount', () => {
  const res = solver.solveZoneMultiPatch({ nA: 8, nB: 8, mode: 'cross', patchR: 3, patchC: 6, optStyle: 'dual_align' });
  assert.ok(res.patches.length >= res.minPatches);
  for (const p of res.patches) {
    assert.ok(p.eval.H <= 3 && p.eval.W <= 6);
  }

  const clampedHigh = solver.solveZoneMultiPatch({
    nA: 4, nB: 4, mode: 'cross', patchR: 3, patchC: 6, optStyle: 'dual_align', customPatchCount: 99,
  });
  assert.ok(clampedHigh.patches.length <= clampedHigh.maxValidPatches);

  const clampedLow = solver.solveZoneMultiPatch({
    nA: 8, nB: 8, mode: 'cross', patchR: 3, patchC: 6, optStyle: 'dual_align', customPatchCount: 1,
  });
  assert.equal(clampedLow.patches.length, clampedLow.minPatches);
});

test('planSpecies prioritizes higher tiers, splits shared parents, and supports strictAntiLeak & optional', () => {
  const sp = getSpecies('iceflower');
  const counts = {};
  for (const f of sp.flowers) counts[f.id] = 0;
  // Use first white + first blue + any A-tier recipe parents
  const sRecipe = sp.recipes.find(r => r.outTier === 'S' && !r.optional);
  const bRecipe = sp.recipes.find(r => r.outTier === 'B' && !r.optional);
  if (sRecipe) {
    counts[sRecipe.a] = (counts[sRecipe.a] || 0) + 4;
    if (sRecipe.mode !== 'self') counts[sRecipe.b] = (counts[sRecipe.b] || 0) + 4;
  }
  if (bRecipe) {
    counts[bRecipe.a] = (counts[bRecipe.a] || 0) + 4;
    if (bRecipe.mode !== 'self') counts[bRecipe.b] = (counts[bRecipe.b] || 0) + 4;
  }

  const plan = solver.planSpecies(sp, counts, { layoutMode: 'free', optStyle: 'dual_align', strictAntiLeak: true });
  assert.ok(plan.zones.length >= 1);
  if (sRecipe) assert.equal(plan.zones[0].recipe.outTier, 'S');
  assert.ok(plan.expectedChildren > 0);

  // Species with optional recipe & selfLeakOf check across real catalog
  const optSp = SPECIES.find(s => s.recipes.some(r => r.optional));
  if (optSp) {
    const optCounts = {};
    for (const f of optSp.flowers) optCounts[f.id] = 4;
    const withoutOpt = solver.planSpecies(optSp, optCounts, { includeOptional: false });
    const withOpt = solver.planSpecies(optSp, optCounts, { includeOptional: true });
    assert.ok(withoutOpt.zones.every(z => !z.recipe.optional));
    assert.ok(withOpt.zones.length >= withoutOpt.zones.length);
  }

  const leakSp = SPECIES.find(s => s.recipes.some(r => r.selfLeakOf && !r.optional));
  if (leakSp) {
    const leakRec = leakSp.recipes.find(r => r.selfLeakOf && !r.optional);
    const lCounts = {};
    for (const f of leakSp.flowers) lCounts[f.id] = 0;
    lCounts[leakRec.a] = 4;
    lCounts[leakRec.b] = 4;
    const leakPlan = solver.planSpecies(leakSp, lCounts, { strictAntiLeak: true, optStyle: 'dual_align' });
    const z = leakPlan.zones.find(x => x.recipe.id === leakRec.id);
    if (z) {
      assert.equal(z.mode, 'cross_strict');
      for (const p of z.patches) assert.equal(p.eval.selfLeakRolls, 0);
    }
  }
});

test('flower-cli list/plan/solve/eval JSON outputs match solver', () => {
  const run = args => JSON.parse(execFileSync(process.execPath, [CLI_PATH, ...args], { encoding: 'utf8' }));

  const list = run(['list', '--json']);
  assert.equal(list.length, SPECIES.length);

  const solved = run(['solve', '--mode', 'cross', '--a', '4', '--b', '4', '--style', 'max_exp', '--json']);
  const direct = solver.solveZone({ nA: 4, nB: 4, mode: 'cross', optStyle: 'max_exp' });
  assert.equal(solved.tag, direct.tag);
  assert.equal(solved.eval.expectedChildren, direct.eval.expectedChildren);

  const evalRes = run(['eval', '--mode', 'cross', '--grid', 'WBWB', '--json']);
  assert.equal(evalRes.countA, 2);
  assert.equal(evalRes.countB, 2);
  assert.equal(evalRes.invalidEdges, 0);

  const sp = getSpecies('iceflower');
  const firstR = sp.recipes.find(r => r.mode !== 'self' && !r.optional);
  const fA = sp.flowers.find(f => f.id === firstR.a);
  const fB = sp.flowers.find(f => f.id === firstR.b);
  const planRes = run(['plan', '--species', sp.id, '--counts', `${fA.id}=4,${fB.id}=4`, '--json']);
  const directPlan = solver.planSpecies(sp, { [fA.id]: 4, [fB.id]: 4 }, { layoutMode: 'free', optStyle: 'dual_align', strictAntiLeak: true });
  assert.equal(planRes.expectedChildren, directPlan.expectedChildren);
});
