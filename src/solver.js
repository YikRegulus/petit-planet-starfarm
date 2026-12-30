/**
 * 《星布谷地》（Petit Planet）鲜花杂交排阵引擎（极简版）
 *
 * 规则：
 * 1. 异色杂交只保留两种 1:1 零干扰排法：
 *    - 'wbwb'（默认）：连续单排 WBWB 交替条（条间空 1 行，省白花、0 干扰、整齐好浇）
 *    - 'pair1v1'：单独 1v1 两两配对（组间空 1 格，0 干扰、理论绝对上限 61.4%）
 * 2. 同色自交统一拆分：每 4 朵一组（2×2 方块），组间空 1 格隔离；
 *    余下 2 朵（1×2）或 3 朵（2×2 缺 1 角）再独立成 1 组（余 1 朵自动结余）。
 * 3. 底层评估：八格随机选 1 株未锁同种邻花并立即双锁（满 4 好友浇水有效率 61.4%，新色率 29.7%）。
 * 4. 全岛按实际子代品质共享每日上限：白(C) 10 / 蓝(B) 10 / 紫(A) 8 / 金(S) 6。
 */

'use strict';

const DIRS8 = [
  [-1, -1], [-1, 0], [-1, 1],
  [0, -1],           [0, 1],
  [1, -1],  [1, 0],  [1, 1],
];
const ORTH_IDX = [1, 3, 4, 6];

const M1_P_FULL = 0.614;
const M1_Q_NEW = 0.2971;
const DAILY_CAPS = { C: 10, B: 10, A: 8, S: 6 };

function normalizeStyle(optStyle) {
  if (optStyle === 'pair1v1' || optStyle === '1v1') return 'pair1v1';
  return 'wbwb';
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeGrid(H, W) {
  return Array.from({ length: H }, () => Array(W).fill(null));
}

function trimGrid(grid) {
  const H = grid.length;
  if (!H) return [];
  const W = grid[0].length;
  let r0 = H, r1 = -1, c0 = W, c1 = -1;
  for (let r = 0; r < H; r++) {
    for (let c = 0; c < W; c++) {
      if (grid[r][c]) {
        if (r < r0) r0 = r;
        if (r > r1) r1 = r;
        if (c < c0) c0 = c;
        if (c > c1) c1 = c;
      }
    }
  }
  if (r1 < r0) return [];
  const out = [];
  for (let r = r0; r <= r1; r++) out.push(grid[r].slice(c0, c1 + 1));
  return out;
}

function rotateGrid90(grid) {
  const H = grid.length;
  if (!H) return [];
  const W = grid[0].length;
  const out = makeGrid(W, H);
  for (let r = 0; r < H; r++) {
    for (let c = 0; c < W; c++) out[c][H - 1 - r] = grid[r][c];
  }
  return out;
}

function swapAB(grid) {
  return grid.map(row => row.map(v => (v === 'A' ? 'B' : (v === 'B' ? 'A' : null))));
}

function fitsBounds(grid, maxR, maxC) {
  if (!grid || !grid.length) return false;
  const H = grid.length;
  const W = grid[0].length;
  if (maxR && H > maxR) return false;
  if (maxC && W > maxC) return false;
  return true;
}

/**
 * 单田确定性评估（行列扫描 row_major + 正交空位优先）
 */
function evaluateGrid(grid, mode = 'cross', opts = {}) {
  const trimmed = grid && grid.length ? grid : [];
  const H = trimmed.length;
  const W = H > 0 ? trimmed[0].length : 0;
  const pFull = opts.pFull !== undefined ? opts.pFull : M1_P_FULL;
  const qNew = opts.qNew !== undefined ? opts.qNew : M1_Q_NEW;
  const reps = opts.reps || 300;

  const cellEmpties = makeGrid(H, W);
  const cellBuried = Array.from({ length: H }, () => Array(W).fill(false));
  const cellValid = makeGrid(H, W);
  const cellInvalid = makeGrid(H, W);
  const cellPurity = makeGrid(H, W);
  const cellAdjacent = makeGrid(H, W);

  const idMap = Array.from({ length: H }, () => Array(W).fill(-1));
  const fList = [];
  let countA = 0, countB = 0;

  for (let r = 0; r < H; r++) {
    for (let c = 0; c < W; c++) {
      const v = trimmed[r][c];
      if (!v) continue;
      idMap[r][c] = fList.length;
      fList.push({ r, c, v });
      if (v === 'A') countA++;
      else if (v === 'B') countB++;
    }
  }

  const nF = fList.length;
  const adjIds = Array.from({ length: nF }, () => []);
  const adjValid = Array.from({ length: nF }, () => []);
  const orthEmp = Array.from({ length: nF }, () => []);
  const diagEmp = Array.from({ length: nF }, () => []);
  let buriedA = 0, buriedB = 0;
  let invalidEdges2 = 0;
  let selfLeakEdges2 = 0;
  let puritySum = 0, purityCnt = 0;

  const empIndex = new Map();
  const getEmpId = (r, c) => {
    const k = `${r},${c}`;
    let id = empIndex.get(k);
    if (id === undefined) {
      id = empIndex.size;
      empIndex.set(k, id);
    }
    return id;
  };

  for (let u = 0; u < nF; u++) {
    const { r, c, v } = fList[u];
    const aids = [], aval = [], oe = [], de = [];
    let valid = 0, invalid = 0, empties = 0;

    for (let di = 0; di < 8; di++) {
      const [dr, dc] = DIRS8[di];
      const nr = r + dr, nc = c + dc;
      if (nr < 0 || nr >= H || nc < 0 || nc >= W || !trimmed[nr][nc]) {
        empties++;
        const eid = getEmpId(nr, nc);
        if (ORTH_IDX.includes(di)) oe.push(eid);
        else de.push(eid);
      } else {
        const nv = trimmed[nr][nc];
        const nid = idMap[nr][nc];
        const isOk = mode === 'self' ? nv === 'A' : nv !== v;
        aids.push(nid);
        aval.push(isOk);
        if (isOk) valid++;
        else {
          invalid++;
          if (v === 'A' && nv === 'A') selfLeakEdges2++;
        }
      }
    }

    adjIds[u] = aids;
    adjValid[u] = aval;
    orthEmp[u] = oe;
    diagEmp[u] = de;
    cellEmpties[r][c] = empties;
    cellValid[r][c] = valid;
    cellInvalid[r][c] = invalid;
    invalidEdges2 += invalid;

    if (empties === 0) {
      cellBuried[r][c] = true;
      if (v === 'A') buriedA++;
      else buriedB++;
    }
    const totAdj = valid + invalid;
    if (totAdj > 0) {
      const pur = Math.round((valid / totAdj) * 100);
      cellPurity[r][c] = pur;
      if (empties > 0) {
        puritySum += (valid / totAdj) * 100;
        purityCnt++;
      }
    }
  }

  let seed = (H * 313 + W * 997 + nF * 17 + countA * 7 + (mode === 'self' ? 3 : 1)) | 0;
  for (let u = 0; u < Math.min(nF, 24); u++) {
    seed = ((seed * 31) + fList[u].r * 13 + fList[u].c * 7 + (fList[u].v === 'A' ? 1 : 2)) | 0;
  }
  const rng = mulberry32(seed);
  const nEmp = empIndex.size;

  let totChildren = 0;
  if (nF > 0 && (mode === 'self' ? countA >= 2 : (countA >= 1 && countB >= 1))) {
    const used = new Uint8Array(nF);
    const occ = new Uint8Array(nEmp);
    for (let rep = 0; rep < reps; rep++) {
      used.fill(0);
      occ.fill(0);
      for (let u = 0; u < nF; u++) {
        if (used[u]) continue;
        const aids = adjIds[u];
        const aval = adjValid[u];
        const optsArr = [];
        for (let i = 0; i < aids.length; i++) {
          if (!used[aids[i]]) optsArr.push(i);
        }
        if (!optsArr.length) continue;
        const pick = optsArr[Math.floor(rng() * optsArr.length)];
        const v = aids[pick];
        used[u] = 1;
        used[v] = 1;
        if (!aval[pick]) continue;
        if (rng() >= pFull) continue;

        const oe = orthEmp[u];
        let avail = [];
        for (let j = 0; j < oe.length; j++) if (!occ[oe[j]]) avail.push(oe[j]);
        if (!avail.length) {
          const de = diagEmp[u];
          for (let j = 0; j < de.length; j++) if (!occ[de[j]]) avail.push(de[j]);
        }
        if (!avail.length) continue;
        occ[avail[Math.floor(rng() * avail.length)]] = 1;
        totChildren++;
      }
    }
  }

  const expectedChildren = +(totChildren / reps).toFixed(2);
  const expectedNew = +(expectedChildren * qNew).toFixed(2);
  const copyTotal = expectedChildren * (1 - qNew);
  const expectedCopyA = mode === 'self' ? +copyTotal.toFixed(2) : +(copyTotal * 0.5).toFixed(2);
  const expectedCopyB = mode === 'self' ? 0 : +(copyTotal * 0.5).toFixed(2);
  const rareDenom = mode === 'self' ? countA : Math.min(countA, countB);
  const perRare = rareDenom > 0 ? +(expectedChildren / rareDenom).toFixed(3) : 0;

  return {
    H, W,
    countA, countB,
    buriedA, buriedB,
    buried: buriedA + buriedB,
    invalidEdges: Math.floor(invalidEdges2 / 2),
    selfLeakRolls: Math.floor(selfLeakEdges2 / 2),
    avgPurity: purityCnt > 0 ? Math.round(puritySum / purityCnt) : 0,
    expectedChildren,
    expectedNew,
    expectedCopyA,
    expectedCopyB,
    perRare,
    cellEmpties,
    cellBuried,
    cellValid,
    cellInvalid,
    cellPurity,
    cellAdjacent,
  };
}

// ==============================================================================
// 三大极简确定性构造器
// ==============================================================================

/** 把若干独立小块按 targetWidth 平铺（块间严格空 1 行 / 1 列隔离） */
function packBlocks(blocks, targetWidth) {
  if (!blocks.length) return [];
  const rows = [];
  let curRowBlocks = [];
  let curW = 0;
  let curH = 0;

  const flush = () => {
    if (!curRowBlocks.length) return;
    if (rows.length > 0) rows.push([null]);
    const totalW = curRowBlocks.reduce((s, b, i) => s + b[0].length + (i > 0 ? 1 : 0), 0);
    const band = makeGrid(curH, totalW);
    let col = 0;
    for (const b of curRowBlocks) {
      for (let r = 0; r < b.length; r++) {
        for (let c = 0; c < b[r].length; c++) band[r][col + c] = b[r][c];
      }
      col += b[0].length + 1;
    }
    rows.push(...band);
    curRowBlocks = [];
    curW = 0;
    curH = 0;
  };

  for (const b of blocks) {
    const bw = b[0].length;
    const bh = b.length;
    const addW = curRowBlocks.length > 0 ? bw + 1 : bw;
    if (curRowBlocks.length > 0 && curW + addW > targetWidth) flush();
    curRowBlocks.push(b);
    curW += (curRowBlocks.length > 1 ? bw + 1 : bw);
    if (bh > curH) curH = bh;
  }
  flush();

  const maxW = Math.max(...rows.map(r => r.length));
  return rows.map(r => r.concat(Array(maxW - r.length).fill(null)));
}

/**
 * 1. 异色 · 规整直线 (WBWB)：单排交替 B A B A ...（条间空 1 行，1:1 省花、0 同色干扰）
 */
function buildWbwbCross(nA, nB, maxC) {
  const cap = Math.min(nA, nB);
  if (cap < 1) return [];
  const stripMaxW = maxC ? maxC : 20;
  const maxPairsPerRow = Math.floor(stripMaxW / 2);
  if (maxPairsPerRow < 1) return [];

  const S = Math.ceil(cap / maxPairsPerRow);
  const base = Math.floor(cap / S);
  const remMod = cap % S;
  const rows = [];
  for (let i = 0; i < S; i++) {
    if (i > 0) rows.push([]);
    const take = base + (i < remMod ? 1 : 0);
    const row = [];
    for (let k = 0; k < take; k++) row.push('B', 'A');
    rows.push(row);
  }
  const maxW = Math.max(...rows.map(r => r.length));
  return trimGrid(rows.map(r => r.concat(Array(maxW - r.length).fill(null))));
}

/**
 * 2. 异色 · 单独 1v1 配对：每 2 朵一组 ['A','B']，组间空 1 格（1:1、0 干扰、理论绝对上限）
 */
function buildPair1v1Cross(nA, nB, maxC) {
  const cap = Math.min(nA, nB);
  if (cap < 1) return [];
  const blocks = Array.from({ length: cap }, () => [['A', 'B']]);
  const perRow = maxC && maxC >= 2
    ? Math.max(1, Math.floor((maxC + 1) / 3))
    : Math.max(1, Math.ceil(Math.sqrt(cap * 0.75)));
  const targetW = maxC && maxC >= 2 ? maxC : (perRow * 3 - 1);
  return trimGrid(packBlocks(blocks, targetW));
}

/**
 * 3. 同色自交 · 4 朵一组（2×2 方块），组间空 1 格隔离；
 *    余下 2 朵（1×2）或 3 朵（2×2 缺 1 角）再独立成 1 组（余 1 朵无法自交自动结余）
 */
function buildSelfGroup4(nA, maxC, maxR) {
  if (nA < 2) return [];
  const usable = (nA % 4 === 1) ? (nA - 1) : nA;
  const full4 = Math.floor(usable / 4);
  const rem = usable % 4;
  const singleRowOnly = maxR === 1;

  const blocks = [];
  for (let i = 0; i < full4; i++) {
    blocks.push(singleRowOnly ? [['A', 'A', 'A', 'A']] : [['A', 'A'], ['A', 'A']]);
  }
  if (rem === 2) {
    blocks.push([['A', 'A']]);
  } else if (rem === 3) {
    blocks.push(singleRowOnly ? [['A', 'A', 'A']] : [['A', 'A'], ['A', null]]);
  }
  if (!blocks.length) return [];

  const bw = singleRowOnly ? 4 : 2;
  const targetW = maxC && maxC >= bw
    ? maxC
    : Math.max(bw, Math.ceil(Math.sqrt(blocks.length * 1.2)) * (bw + 1) - 1);
  return trimGrid(packBlocks(blocks, targetW));
}

/**
 * 单区求解入口
 */
function solveZone({ nA, nB = 0, mode = 'cross', maxR = null, maxC = null, optStyle = 'wbwb', allowRotate = true }) {
  const style = normalizeStyle(optStyle);

  if (mode === 'self') {
    if (nA < 2) return null;
    const cands = [{ tag: 'self_4', grid: buildSelfGroup4(nA, maxC, maxR) }];
    if (allowRotate && maxC && maxR) {
      cands.push({ tag: 'self_4', grid: buildSelfGroup4(nA, maxR, maxC) });
    }
    const valid = [];
    for (const c of cands) {
      if (!c.grid || !c.grid.length) continue;
      const orientations = allowRotate ? [c.grid, rotateGrid90(c.grid)] : [c.grid];
      for (const g of orientations) {
        if (!fitsBounds(g, maxR, maxC)) continue;
        const ev = evaluateGrid(g, 'self');
        if (ev.countA < 2 || ev.buried > 0) continue;
        valid.push({ grid: g, eval: ev, tag: c.tag });
      }
    }
    if (!valid.length) return null;
    valid.sort((x, y) => {
      if (y.eval.countA !== x.eval.countA) return y.eval.countA - x.eval.countA;
      const ax = x.eval.H * x.eval.W, ay = y.eval.H * y.eval.W;
      if (ax !== ay) return ax - ay;
      const lx = x.eval.W >= x.eval.H ? 1 : 0;
      const ly = y.eval.W >= y.eval.H ? 1 : 0;
      return ly - lx;
    });
    return valid[0];
  }

  // 异色杂交：归一化使 a <= b
  if (nA < 1 || nB < 1) return null;
  const swapped = nA > nB;
  const a = swapped ? nB : nA;
  const b = swapped ? nA : nB;

  const buildFn = style === 'pair1v1' ? buildPair1v1Cross : buildWbwbCross;
  const tag = style === 'pair1v1' ? '1v1' : 'wbwb';
  const rawCands = [{ tag, grid: buildFn(a, b, maxC) }];
  if (allowRotate && maxR) {
    rawCands.push({ tag, grid: buildFn(a, b, maxR) });
  }

  const valid = [];
  for (const c of rawCands) {
    if (!c.grid || !c.grid.length) continue;
    const orientations = allowRotate ? [c.grid, rotateGrid90(c.grid)] : [c.grid];
    for (const g0 of orientations) {
      if (!fitsBounds(g0, maxR, maxC)) continue;
      const g = swapped ? swapAB(g0) : g0;
      const ev = evaluateGrid(g, mode);
      if (ev.buried > 0 || ev.invalidEdges > 0) continue;
      valid.push({ grid: g, eval: ev, tag: c.tag });
    }
  }

  if (!valid.length) {
    // 极限窄边界兜底：按边界放最多 1:1 对
    const kMax = Math.min(a, Math.floor(((maxR || 2) * (maxC || 2)) / 2));
    for (let k = kMax; k >= 1; k--) {
      const fb = buildFn(k, k, maxC);
      if (fb.length && fitsBounds(fb, maxR, maxC)) {
        const g = swapped ? swapAB(fb) : fb;
        return { grid: g, eval: evaluateGrid(g, mode), tag };
      }
    }
    return null;
  }

  valid.sort((x, y) => {
    const px = Math.min(x.eval.countA, x.eval.countB);
    const py = Math.min(y.eval.countA, y.eval.countB);
    if (py !== px) return py - px;
    const ax = x.eval.H * x.eval.W, ay = y.eval.H * y.eval.W;
    if (ax !== ay) return ax - ay;
    const lx = x.eval.W >= x.eval.H ? 1 : 0;
    const ly = y.eval.W >= y.eval.H ? 1 : 0;
    return ly - lx;
  });

  return valid[0];
}

/** 按实际块几何精确估算单片花圃容量 */
function calcPatchCapacity(R, C, mode, optStyle = 'wbwb') {
  if (!R || !C) return 9999;
  const style = normalizeStyle(optStyle);
  if (mode === 'self') {
    const perRow = Math.max(1, Math.floor((C + 1) / 3));
    const rows = Math.max(1, Math.floor((R + 1) / 3));
    const capA = perRow * rows * 4;
    const perRowRot = Math.max(1, Math.floor((R + 1) / 3));
    const rowsRot = Math.max(1, Math.floor((C + 1) / 3));
    return Math.max(2, Math.max(capA, perRowRot * rowsRot * 4));
  }
  if (style === 'pair1v1') {
    const n1 = Math.max(1, Math.floor((C + 1) / 3)) * Math.max(1, Math.floor((R + 1) / 2));
    const n2 = Math.max(1, Math.floor((R + 1) / 3)) * Math.max(1, Math.floor((C + 1) / 2));
    return Math.max(2, Math.max(n1, n2) * 2);
  }
  // wbwb: 条间空 1 行，每条最多 floor(W/2) 对
  const p1 = Math.floor((R + 1) / 2) * Math.floor(C / 2);
  const p2 = Math.floor((C + 1) / 2) * Math.floor(R / 2);
  return Math.max(2, Math.max(p1, p2) * 2);
}

/** 多片拆片求解 */
function solveZoneMultiPatch({ nA, nB = 0, mode = 'cross', patchR = null, patchC = null, optStyle = 'wbwb', customPatchCount = null }) {
  const style = normalizeStyle(optStyle);
  const total = mode === 'self' ? nA : (nA + nB);
  if (total <= 0) return { patches: [], minPatches: 1, maxValidPatches: 1 };

  if (!patchR || !patchC) {
    const sol = solveZone({ nA, nB, mode, maxR: patchR, maxC: patchC, optStyle: style });
    if (!sol) return { patches: [], minPatches: 1, maxValidPatches: 1 };
    return {
      patches: [{ patchIdx: 0, nA: sol.eval.countA, nB: sol.eval.countB, grid: sol.grid, eval: sol.eval, tag: sol.tag }],
      minPatches: 1,
      maxValidPatches: 1,
    };
  }

  const cap = calcPatchCapacity(patchR, patchC, mode, style);
  const minPatches = Math.max(1, Math.ceil(total / cap));
  const maxValidPatches = Math.max(minPatches, Math.min(mode === 'self' ? Math.floor(nA / 2) : Math.min(nA, nB), 16));
  const k = customPatchCount ? Math.max(minPatches, Math.min(maxValidPatches, customPatchCount)) : minPatches;

  const patches = [];
  for (let i = 0; i < k; i++) {
    const aPart = Math.floor(nA / k) + (i < (nA % k) ? 1 : 0);
    const bPart = mode === 'self' ? 0 : (Math.floor(nB / k) + (i < (nB % k) ? 1 : 0));
    if ((mode === 'self' && aPart < 2) || (mode !== 'self' && (aPart < 1 || bPart < 1))) continue;
    const sol = solveZone({ nA: aPart, nB: bPart, mode, maxR: patchR, maxC: patchC, optStyle: style });
    if (!sol) continue;
    patches.push({
      patchIdx: patches.length,
      nA: sol.eval.countA,
      nB: sol.eval.countB,
      grid: sol.grid,
      eval: sol.eval,
      tag: sol.tag,
    });
  }
  return { patches, minPatches, maxValidPatches };
}

/**
 * 全花种自动分区与公共花分配（统一 1:1 截配，留余给低阶区）
 */
function planSpecies(species, counts, opts = {}) {
  const layoutMode = opts.layoutMode || 'free';
  const patchR = layoutMode === 'patch' ? (opts.patchR || null) : null;
  const patchC = layoutMode === 'patch' ? (opts.patchC || null) : null;
  const customPatchCounts = opts.customPatchCounts || {};
  const style = normalizeStyle(opts.optStyle);
  const includeOptional = !!opts.includeOptional;
  const strictAntiLeak = !!opts.strictAntiLeak;

  const flowerMap = {};
  for (const f of species.flowers) flowerMap[f.id] = f;

  const rem = {};
  const used = {};
  for (const f of species.flowers) {
    rem[f.id] = Math.max(0, counts[f.id] || 0);
    used[f.id] = 0;
  }

  const zones = [];
  const expectedByTier = { C: 0, B: 0, A: 0, S: 0 };
  const flowersByTier = { B: 0, A: 0, S: 0 };
  let totalExpectedChildren = 0;
  let totalExpectedNew = 0;

  const sharedFlower = species.flowers.find(f => f.role === 'shared');
  const activeRecipes = species.recipes.filter(r => !r.optional || includeOptional);

  for (const r of activeRecipes) {
    const fA = flowerMap[r.a];
    const fB = flowerMap[r.b];
    if (!fA || !fB) continue;

    if (r.mode === 'self') {
      const availA = rem[r.a] || 0;
      if (availA < 2) continue;
      const multi = solveZoneMultiPatch({
        nA: availA,
        nB: 0,
        mode: 'self',
        patchR,
        patchC,
        optStyle: style,
        customPatchCount: customPatchCounts[r.id] || null,
      });
      if (!multi.patches.length) continue;

      let usedA = 0, expC = 0, expN = 0, buried = 0;
      for (const p of multi.patches) {
        usedA += p.eval.countA;
        expC += p.eval.expectedChildren;
        expN += p.eval.expectedNew;
        buried += p.eval.buried;
        expectedByTier[r.outTier] += p.eval.expectedNew;
        expectedByTier[fA.tier] += p.eval.expectedCopyA;
      }
      rem[r.a] -= usedA;
      used[r.a] += usedA;
      totalExpectedChildren += expC;
      totalExpectedNew += expN;
      flowersByTier[r.outTier] = (flowersByTier[r.outTier] || 0) + usedA;

      zones.push({
        recipe: r,
        flowerA: fA,
        flowerB: fA,
        mode: 'self',
        hasLeakRisk: false,
        nA: usedA,
        nB: 0,
        patches: multi.patches,
        minPatches: multi.minPatches,
        maxValidPatches: multi.maxValidPatches,
        expectedChildren: +expC.toFixed(2),
        expectedNew: +expN.toFixed(2),
        totalBuried: buried,
        trimmedInfo: null,
      });
    } else {
      const availA = rem[r.a] || 0;
      const availB = rem[r.b] || 0;
      if (availA < 1 || availB < 1) continue;

      let allocA = availA, allocB = availB;
      let trimmedInfo = null;
      if (sharedFlower && r.a === sharedFlower.id && availA > availB) {
        allocA = availB;
        trimmedInfo = `${fA.short}花按 1:1 截配（留余给低阶区）`;
      } else if (sharedFlower && r.b === sharedFlower.id && availB > availA) {
        allocB = availA;
        trimmedInfo = `${fB.short}花按 1:1 截配（留余给低阶区）`;
      }

      const hasLeakRisk = !!r.selfLeakOf;
      const mode = (hasLeakRisk && strictAntiLeak) ? 'cross_strict' : 'cross';
      const multi = solveZoneMultiPatch({
        nA: allocA,
        nB: allocB,
        mode,
        patchR,
        patchC,
        optStyle: style,
        customPatchCount: customPatchCounts[r.id] || null,
      });
      if (!multi.patches.length) continue;

      let usedA = 0, usedB = 0, expC = 0, expN = 0, buried = 0;
      for (const p of multi.patches) {
        usedA += p.eval.countA;
        usedB += p.eval.countB;
        expC += p.eval.expectedChildren;
        expN += p.eval.expectedNew;
        buried += p.eval.buried;
        expectedByTier[r.outTier] += p.eval.expectedNew;
        expectedByTier[fA.tier] += p.eval.expectedCopyA;
        expectedByTier[fB.tier] += p.eval.expectedCopyB;
      }
      rem[r.a] -= usedA;
      rem[r.b] -= usedB;
      used[r.a] += usedA;
      used[r.b] += usedB;
      totalExpectedChildren += expC;
      totalExpectedNew += expN;
      flowersByTier[r.outTier] = (flowersByTier[r.outTier] || 0) + usedA + usedB;

      zones.push({
        recipe: r,
        flowerA: fA,
        flowerB: fB,
        mode,
        hasLeakRisk,
        nA: usedA,
        nB: usedB,
        patches: multi.patches,
        minPatches: multi.minPatches,
        maxValidPatches: multi.maxValidPatches,
        expectedChildren: +expC.toFixed(2),
        expectedNew: +expN.toFixed(2),
        totalBuried: buried,
        trimmedInfo,
      });
    }
  }

  for (const k of ['C', 'B', 'A', 'S']) expectedByTier[k] = +expectedByTier[k].toFixed(2);
  const finalRemaining = {};
  for (const f of species.flowers) finalRemaining[f.id] = Math.max(0, (counts[f.id] || 0) - (used[f.id] || 0));

  return {
    zones,
    expectedChildren: +totalExpectedChildren.toFixed(2),
    expectedNew: +totalExpectedNew.toFixed(2),
    expectedByTier,
    flowersByTier,
    used,
    remaining: finalRemaining,
    counts,
    layoutMode,
    patchR,
    patchC,
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    DIRS8,
    M1_P_FULL,
    M1_Q_NEW,
    DAILY_CAPS,
    evaluateGrid,
    trimGrid,
    rotateGrid90,
    fitsBounds,
    solveZone,
    solveZoneMultiPatch,
    planSpecies,
  };
}
