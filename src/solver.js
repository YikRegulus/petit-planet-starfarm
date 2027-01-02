/**
 * 《星布谷地》（Petit Planet）鲜花杂交排阵引擎（M6 混合锁实证版）
 *
 * UMD 深度模块：浏览器挂载 window.Starfarm.flowerSolver，Node 支持 module.exports，零全局污染。
 */
(function (root, factory) {
  const api = factory();
  if (typeof root !== 'undefined' && root) {
    root.Starfarm = root.Starfarm || {};
    root.Starfarm.flowerSolver = api;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const DIRS8 = [
    [-1, -1], [-1, 0], [-1, 1],
    [0, -1],           [0, 1],
    [1, -1],  [1, 0],  [1, 1],
  ];
  const ORTH_IDX = [1, 3, 4, 6];

  const M6_P_FULL = 0.56;
  const M6_Q_NEW = 0.281;
  const M1_P_FULL = M6_P_FULL;
  const M1_Q_NEW = M6_Q_NEW;
  const DAILY_CAPS = { C: 10, B: 10, A: 8, S: 6 };

  function normalizeStyle(optStyle) {
    if (
      optStyle === 'max_exp' ||
      optStyle === 'wbwbw' ||
      optStyle === 'pair1v1' ||
      optStyle === '1v1' ||
      optStyle === '5cell'
    ) {
      return 'max_exp';
    }
    if (optStyle === 'wbwb') return 'wbwb';
    return 'dual_align';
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

  function analyzeGridTopology(trimmed, mode) {
    const H = trimmed.length;
    const W = H > 0 ? trimmed[0].length : 0;
    const cellEmpties = makeGrid(H, W);
    const cellBuried = Array.from({ length: H }, () => Array(W).fill(false));
    const cellValid = makeGrid(H, W);
    const cellInvalid = makeGrid(H, W);
    const cellPurity = makeGrid(H, W);
    const cellAdjacent = makeGrid(H, W);

    const idMap = Array.from({ length: H }, () => Array(W).fill(-1));
    const fList = [];
    let countA = 0;
    let countB = 0;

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
    let buriedA = 0;
    let buriedB = 0;
    let invalidEdges2 = 0;
    let selfLeakEdges2 = 0;
    let puritySum = 0;
    let purityCnt = 0;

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
      const aids = [];
      const aval = [];
      const oe = [];
      const de = [];
      let valid = 0;
      let invalid = 0;
      let empties = 0;

      for (let di = 0; di < 8; di++) {
        const [dr, dc] = DIRS8[di];
        const nr = r + dr;
        const nc = c + dc;
        if (nr < 0 || nr >= H || nc < 0 || nc >= W || !trimmed[nr][nc]) {
          empties++;
          const eid = getEmpId(nr, nc);
          if (ORTH_IDX.includes(di)) oe.push(eid);
          else de.push(eid);
        } else {
          const nv = trimmed[nr][nc];
          const isOk = mode === 'self' ? nv === 'A' : nv !== v;
          aids.push(idMap[nr][nc]);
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
        cellPurity[r][c] = Math.round((valid / totAdj) * 100);
        if (empties > 0) {
          puritySum += (valid / totAdj) * 100;
          purityCnt++;
        }
      }
    }

    for (let r = 0; r < H; r++) {
      for (let c = 0; c < W; c++) {
        if (trimmed[r][c]) continue;
        let adj = 0;
        for (let di = 0; di < 8; di++) {
          const [dr, dc] = DIRS8[di];
          const nr = r + dr;
          const nc = c + dc;
          if (nr >= 0 && nr < H && nc >= 0 && nc < W && trimmed[nr][nc]) adj++;
        }
        cellAdjacent[r][c] = adj;
      }
    }

    return {
      H, W, nF, countA, countB,
      buriedA, buriedB,
      invalidEdges2, selfLeakEdges2,
      puritySum, purityCnt,
      adjIds, adjValid, orthEmp, diagEmp,
      nEmp: empIndex.size,
      cellEmpties, cellBuried, cellValid, cellInvalid, cellPurity, cellAdjacent,
    };
  }

  function simulateM6Rollouts(topo, mode, pFull, reps) {
    const { nF, countA, countB, nEmp, adjIds, adjValid, orthEmp, diagEmp, H, W } = topo;
    if (nF === 0 || !(mode === 'self' ? countA >= 2 : (countA >= 1 && countB >= 1))) return 0;

    const seed = (Math.min(H, W) * 313 + Math.max(H, W) * 997 + nF * 17 + countA * 7 + (mode === 'self' ? 3 : 1)) | 0;
    const rng = mulberry32(seed);
    const used = new Uint8Array(nF);
    const occ = new Uint8Array(nEmp);
    const order = Array.from({ length: nF }, (_, i) => i);
    let totChildren = 0;

    for (let rep = 0; rep < reps; rep++) {
      used.fill(0);
      occ.fill(0);
      for (let i = nF - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        const tmp = order[i];
        order[i] = order[j];
        order[j] = tmp;
      }
      for (let oi = 0; oi < nF; oi++) {
        const u = order[oi];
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
        if (!aval[pick]) continue; // 无效配方：只锁发起者 u，不锁 v
        used[v] = 1;               // 有效配方：无论成败双锁
        if (rng() >= pFull) continue;

        const oe = orthEmp[u];
        const avail = [];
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
    return totChildren;
  }

  function evaluateGrid(grid, mode = 'cross', opts = {}) {
    const trimmed = grid && grid.length ? grid : [];
    const pFull = opts.pFull !== undefined ? opts.pFull : M6_P_FULL;
    const qNew = opts.qNew !== undefined ? opts.qNew : M6_Q_NEW;
    const reps = opts.reps || 300;

    const topo = analyzeGridTopology(trimmed, mode);
    const totChildren = simulateM6Rollouts(topo, mode, pFull, reps);

    const expectedChildren = +(totChildren / reps).toFixed(2);
    const expectedNew = +(expectedChildren * qNew).toFixed(2);
    const copyTotal = expectedChildren * (1 - qNew);
    const expectedCopyA = mode === 'self' ? +copyTotal.toFixed(2) : +(copyTotal * 0.5).toFixed(2);
    const expectedCopyB = mode === 'self' ? 0 : +(copyTotal * 0.5).toFixed(2);
    const rareDenom = mode === 'self' ? topo.countA : Math.min(topo.countA, topo.countB);
    const perRare = rareDenom > 0 ? +(expectedChildren / rareDenom).toFixed(3) : 0;

    return {
      H: topo.H,
      W: topo.W,
      countA: topo.countA,
      countB: topo.countB,
      buriedA: topo.buriedA,
      buriedB: topo.buriedB,
      buried: topo.buriedA + topo.buriedB,
      invalidEdges: Math.floor(topo.invalidEdges2 / 2),
      selfLeakRolls: Math.floor(topo.selfLeakEdges2 / 2),
      avgPurity: topo.purityCnt > 0 ? Math.round(topo.puritySum / topo.purityCnt) : 0,
      expectedChildren,
      expectedNew,
      expectedCopyA,
      expectedCopyB,
      perRare,
      cellEmpties: topo.cellEmpties,
      cellBuried: topo.cellBuried,
      cellValid: topo.cellValid,
      cellInvalid: topo.cellInvalid,
      cellPurity: topo.cellPurity,
      cellAdjacent: topo.cellAdjacent,
    };
  }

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

  function distributeEvenFirst(cap, slots, capPerSlot) {
    const S = Math.max(1, slots);
    const evenBase = Math.floor(cap / (2 * S)) * 2;
    const takes = Array(S).fill(Math.min(evenBase, capPerSlot));
    let left = cap - takes.reduce((s, v) => s + v, 0);

    while (left >= 2) {
      let progressed = false;
      for (let i = 0; i < S && left >= 2; i++) {
        if (takes[i] + 2 <= capPerSlot) {
          takes[i] += 2;
          left -= 2;
          progressed = true;
        }
      }
      if (!progressed) break;
    }
    while (left > 0) {
      let minI = -1;
      let minV = Infinity;
      for (let i = 0; i < S; i++) {
        if (takes[i] + 1 <= capPerSlot && takes[i] < minV) {
          minV = takes[i];
          minI = i;
        }
      }
      if (minI === -1) break;
      takes[minI] += 1;
      left -= 1;
    }
    return takes;
  }

  function buildDualAlignCross(nRare, nCommon, maxC, maxR) {
    if (nRare < 1 || nCommon < 1) return [];
    if (maxR === 1) return buildWbwbCross(nRare, nCommon, maxC);
    if (nRare === 1) {
      if (nCommon >= 2 && (!maxC || maxC >= 3)) return [['B', 'A', 'B']];
      return [['B', 'A']];
    }

    const extra = Math.min(nCommon - nRare, nRare);
    if (extra === 0 || (maxC && maxC < 3)) {
      const cap = nRare;
      const stripMaxW = maxC ? maxC : 12;
      if (stripMaxW < 2) return [];

      const S = Math.ceil(cap / stripMaxW);
      const takes = distributeEvenFirst(cap, S, stripMaxW);

      const rows = [];
      for (let i = 0; i < S; i++) {
        if (i > 0) rows.push([]);
        const take = takes[i];
        if (take <= 0) continue;
        if (take === 1) {
          rows.push(['B', 'A']);
        } else if (take % 2 === 1 && (!maxC || take + 1 <= maxC)) {
          const row0 = [];
          const row1 = [];
          for (let c = 0; c < take - 1; c++) {
            const ch = (c % 2 === 0 ? 'B' : 'A');
            row0.push(ch);
            row1.push(ch);
          }
          row0.push(null, 'B');
          row1.push(null, 'A');
          rows.push(row0, row1);
        } else {
          const row0 = [];
          const row1 = [];
          for (let c = 0; c < take; c++) {
            if (take % 2 === 1 && c === take - 1) {
              row0.push('B');
              row1.push('A');
            } else {
              const ch = (c % 2 === 0 ? 'B' : 'A');
              row0.push(ch);
              row1.push(ch);
            }
          }
          rows.push(row0, row1);
        }
      }
      const maxW = Math.max(...rows.map(r => r.length));
      return trimGrid(rows.map(r => r.concat(Array(maxW - r.length).fill(null))));
    }

    const nA_even = Math.floor(nRare / 2) * 2;
    const hasOddA = (nRare % 2 === 1);
    const totalM = nA_even / 2;
    const stripMaxW = maxC ? maxC : 13;
    const maxM = Math.floor((stripMaxW - 1) / 2);

    const standaloneBab = hasOddA;
    const extraForEven = hasOddA ? (extra - 1) : extra;

    const colsM = totalM;
    const minK = colsM > 0 ? Math.ceil(colsM / maxM) : 0;
    const affordK = Math.floor(extraForEven / 2);

    const packDualBlocks = blocks => {
      if (!blocks.length) return [];
      const sumWidths = blocks.reduce((s, b) => s + b[0].length + 1, 0) - 1;
      const targetW = maxC ? maxC : Math.min(15, sumWidths);
      return trimGrid(packBlocks(blocks, targetW));
    };

    if (colsM > 0 && affordK >= minK && minK > 0) {
      const maxK = Math.min(colsM, Math.max(minK, affordK));
      let fallbackGrid = [];
      for (let K = maxK; K >= minK; K--) {
        const blocks = [];
        const baseM = Math.floor(colsM / K);
        const remM = colsM % K;
        for (let i = 0; i < K; i++) {
          const m = baseM + (i < remM ? 1 : 0);
          const r0 = [];
          const r1 = [];
          for (let c = 0; c < m; c++) {
            r0.push('B', 'A');
            r1.push('B', 'A');
          }
          r0.push('B');
          r1.push('B');
          blocks.push([r0, r1]);
        }
        if (standaloneBab) blocks.push([['B', 'A', 'B']]);
        const g = packDualBlocks(blocks);
        fallbackGrid = g;
        if (!maxR || g.length <= maxR) return g;
      }
      return fallbackGrid;
    }

    const blocks = [];
    if (colsM > 0) {
      const sw = maxC ? maxC : 12;
      const S = Math.ceil(nA_even / sw);
      const takes = distributeEvenFirst(nA_even, S, sw);
      let remEx = extraForEven;
      for (let i = 0; i < S; i++) {
        const t = takes[i];
        if (t <= 0) continue;
        const r0 = [];
        const r1 = [];
        for (let c = 0; c < t; c++) {
          const ch = (c % 2 === 0 ? 'B' : 'A');
          r0.push(ch);
          r1.push(ch);
        }
        if (remEx >= 2 && (!maxC || t + 1 <= maxC)) {
          r0.push('B');
          r1.push('B');
          remEx -= 2;
        } else if (remEx >= 1 && (!maxC || t + 1 <= maxC)) {
          r0.push('B');
          r1.push(null);
          remEx -= 1;
        }
        blocks.push([r0, r1]);
      }
    }
    if (standaloneBab) blocks.push([['B', 'A', 'B']]);
    return packDualBlocks(blocks);
  }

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

  function buildVertical1v1Cross(nA, nB, maxC, maxR) {
    let cap = Math.min(nA, nB);
    if (cap < 1) return [];
    if (maxR === 1) {
      const perRow = (maxC && maxC >= 2) ? Math.max(1, Math.floor((maxC + 1) / 3)) : cap;
      const take = Math.min(cap, perRow);
      const row = [];
      for (let i = 0; i < take; i++) {
        if (i > 0) row.push(null);
        row.push('B', 'A');
      }
      return [row];
    }

    const maxPerBand = (maxC && maxC >= 1) ? Math.floor((maxC + 1) / 2) : null;
    const maxBands = (maxR && maxR >= 2) ? Math.floor((maxR + 1) / 3) : null;
    if (maxPerBand !== null && maxBands !== null) {
      cap = Math.min(cap, maxPerBand * maxBands);
    }
    if (cap < 1) return [];

    let S;
    if (maxPerBand !== null) {
      S = Math.ceil(cap / maxPerBand);
      if (maxBands !== null) S = Math.min(S, maxBands);
    } else {
      let ideal = Math.max(2, Math.ceil(Math.sqrt(cap * 1.5)));
      if (ideal % 2 === 1 && cap >= 4) ideal += 1;
      ideal = Math.min(ideal, 10);
      S = Math.ceil(cap / ideal);
    }

    const takes = distributeEvenFirst(cap, S, maxPerBand !== null ? maxPerBand : 999);
    const rows = [];
    for (let i = 0; i < S; i++) {
      const t = takes[i];
      if (t <= 0) continue;
      if (rows.length > 0) rows.push([]);
      const r0 = [];
      const r1 = [];
      for (let k = 0; k < t; k++) {
        if (k > 0) { r0.push(null); r1.push(null); }
        r0.push('B');
        r1.push('A');
      }
      rows.push(r0, r1);
    }
    const maxW = Math.max(...rows.map(r => r.length));
    return trimGrid(rows.map(r => r.concat(Array(maxW - r.length).fill(null))));
  }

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
    if (rem === 2) blocks.push([['A', 'A']]);
    else if (rem === 3) blocks.push(singleRowOnly ? [['A', 'A', 'A']] : [['A', 'A'], ['A', null]]);
    if (!blocks.length) return [];

    const bw = singleRowOnly ? 4 : 2;
    const targetW = maxC && maxC >= bw
      ? maxC
      : Math.max(bw, Math.ceil(Math.sqrt(blocks.length * 1.2)) * (bw + 1) - 1);
    return trimGrid(packBlocks(blocks, targetW));
  }

  function solveZone({ nA, nB = 0, mode = 'cross', maxR = null, maxC = null, optStyle = 'dual_align', allowRotate = true }) {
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
        const ax = x.eval.H * x.eval.W;
        const ay = y.eval.H * y.eval.W;
        if (ax !== ay) return ax - ay;
        return (y.eval.W >= y.eval.H ? 1 : 0) - (x.eval.W >= x.eval.H ? 1 : 0);
      });
      return valid[0];
    }

    if (nA < 1 || nB < 1) return null;
    const swapped = nA > nB;
    const a = swapped ? nB : nA;
    const b = swapped ? nA : nB;

    let buildFn;
    let tag;
    let requireZeroInvalid = true;
    if (style === 'max_exp') {
      buildFn = buildVertical1v1Cross;
      tag = 'max_exp';
    } else if (style === 'wbwb' || mode === 'cross_strict') {
      buildFn = buildWbwbCross;
      tag = 'wbwb';
    } else {
      buildFn = buildDualAlignCross;
      tag = 'dual_align';
      requireZeroInvalid = false;
    }

    const rawCands = [{ tag, grid: buildFn(a, b, maxC, maxR) }];
    if (allowRotate && maxR) rawCands.push({ tag, grid: buildFn(a, b, maxR, maxC) });
    if (tag === 'dual_align' && b > a && (maxR || maxC)) {
      rawCands.push({ tag, grid: buildFn(a, a, maxC, maxR) });
      if (allowRotate && maxR) rawCands.push({ tag, grid: buildFn(a, a, maxR, maxC) });
    }

    const valid = [];
    for (const c of rawCands) {
      if (!c.grid || !c.grid.length) continue;
      const orientations = allowRotate ? [c.grid, rotateGrid90(c.grid)] : [c.grid];
      for (const g0 of orientations) {
        if (!fitsBounds(g0, maxR, maxC)) continue;
        const g = swapped ? swapAB(g0) : g0;
        const ev = evaluateGrid(g, mode);
        if (ev.buried > 0 || (requireZeroInvalid && ev.invalidEdges > 0)) continue;
        valid.push({ grid: g, eval: ev, tag: c.tag });
      }
    }

    if (!valid.length) {
      const kMax = Math.min(a, Math.floor(((maxR || 2) * (maxC || 2)) / 2));
      for (let k = kMax; k >= 1; k--) {
        const fb = buildFn(k, k, maxC, maxR);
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
      const tx = x.eval.countA + x.eval.countB;
      const ty = y.eval.countA + y.eval.countB;
      if (ty !== tx) return ty - tx;
      const ax = x.eval.H * x.eval.W;
      const ay = y.eval.H * y.eval.W;
      if (ax !== ay) return ax - ay;
      return (y.eval.W >= y.eval.H ? 1 : 0) - (x.eval.W >= x.eval.H ? 1 : 0);
    });
    return valid[0];
  }

  function calcPatchCapacity(R, C, mode, optStyle = 'dual_align') {
    if (!R || !C) return 9999;
    const style = normalizeStyle(optStyle);
    if (mode === 'self') {
      const perRow = Math.max(1, Math.floor((C + 1) / 3));
      const rows = Math.max(1, Math.floor((R + 1) / 3));
      const perRowRot = Math.max(1, Math.floor((R + 1) / 3));
      const rowsRot = Math.max(1, Math.floor((C + 1) / 3));
      return Math.max(2, Math.max(perRow * rows * 4, perRowRot * rowsRot * 4));
    }
    if (style === 'max_exp') {
      const capDir = (rows, cols) => rows === 1
        ? Math.floor((cols + 1) / 3) * 2
        : Math.floor((rows + 1) / 3) * Math.floor((cols + 1) / 2) * 2;
      return Math.max(2, Math.max(capDir(R, C), capDir(C, R)));
    }
    if (style === 'dual_align' && mode !== 'cross_strict') {
      const capDual = (rows, cols) => {
        if (cols < 2) return 0;
        return rows === 1 ? Math.floor(cols / 2) * 2 : Math.floor((rows + 1) / 3) * cols * 2;
      };
      return Math.max(2, Math.max(capDual(R, C), capDual(C, R)));
    }
    const p1 = Math.floor((R + 1) / 2) * Math.floor(C / 2);
    const p2 = Math.floor((C + 1) / 2) * Math.floor(R / 2);
    return Math.max(2, Math.max(p1, p2) * 2);
  }

  function solveZoneMultiPatch({ nA, nB = 0, mode = 'cross', patchR = null, patchC = null, optStyle = 'dual_align', customPatchCount = null }) {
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

  function splitEvenly(total, caps) {
    const n = caps.length;
    const alloc = Array(n).fill(0);
    let left = Math.max(0, Math.floor(total));
    while (left > 0) {
      let minVal = Infinity;
      let pickIdx = -1;
      for (let i = 0; i < n; i++) {
        if (alloc[i] < caps[i] && alloc[i] < minVal) {
          minVal = alloc[i];
          pickIdx = i;
        }
      }
      if (pickIdx === -1) break;
      alloc[pickIdx]++;
      left--;
    }
    return alloc;
  }

  function computeTierSharedCaps(viable, rem, flowerMap, style) {
    const usedByMap = {};
    for (const r of viable) {
      if (!usedByMap[r.a]) usedByMap[r.a] = [];
      usedByMap[r.a].push(r);
      if (r.mode !== 'self' && r.b !== r.a) {
        if (!usedByMap[r.b]) usedByMap[r.b] = [];
        usedByMap[r.b].push(r);
      }
    }

    const tierAllocCap = {};
    const splitNote = {};
    for (const [fId, group] of Object.entries(usedByMap)) {
      if (group.length < 2) continue;
      const totalF = rem[fId] || 0;
      const hasSelf = group.some(g => g.mode === 'self');
      const caps = group.map(r => {
        if (r.mode === 'self') return totalF;
        const other = r.a === fId ? r.b : r.a;
        const oRem = rem[other] || 0;
        const allow2x = (style === 'dual_align' && !hasSelf && flowerMap[fId].tier === 'C');
        return allow2x ? (oRem * 2) : oRem;
      });
      const sumCaps = caps.reduce((s, c) => s + c, 0);
      const alloc = splitEvenly(Math.min(totalF, sumCaps), caps);

      for (let j = 0; j < group.length; j++) {
        if (group[j].mode !== 'self') continue;
        if (alloc[j] === 1 || (alloc[j] >= 5 && alloc[j] % 4 === 1)) {
          for (let i = 0; i < group.length; i++) {
            if (group[i].mode !== 'self' && alloc[i] < caps[i]) {
              alloc[j]--;
              alloc[i]++;
              break;
            }
          }
        }
      }

      const fShort = flowerMap[fId].short;
      group.forEach((r, idx) => {
        if (!tierAllocCap[r.id]) tierAllocCap[r.id] = {};
        tierAllocCap[r.id][fId] = alloc[idx];
        const msg = `同阶均分${fShort}花（共 ${totalF} 朵 → 本区 ${alloc[idx]} 朵）`;
        splitNote[r.id] = splitNote[r.id] ? `${splitNote[r.id]}；${msg}` : msg;
      });
    }
    return { tierAllocCap, splitNote };
  }

  function calcLowerSharedNeed(activeRecipes, tierOrder, curTierIdx, sharedId, rem) {
    let need = 0;
    for (let ti = curTierIdx + 1; ti < tierOrder.length; ti++) {
      for (const lr of activeRecipes) {
        if (lr.outTier !== tierOrder[ti] || lr.mode === 'self') continue;
        if (lr.a === sharedId) need += (rem[lr.b] || 0);
        else if (lr.b === sharedId) need += (rem[lr.a] || 0);
      }
    }
    return need;
  }

  function resolveCrossAllocation(ctx) {
    const { r, fA, fB, rem, tierAllocCap, splitNote, sharedFlower, style, activeRecipes, tierOrder, tier } = ctx;
    const hasSplitA = !!(tierAllocCap[r.id] && tierAllocCap[r.id][r.a] !== undefined);
    const hasSplitB = !!(tierAllocCap[r.id] && tierAllocCap[r.id][r.b] !== undefined);
    const availA = hasSplitA ? Math.min(rem[r.a] || 0, tierAllocCap[r.id][r.a]) : (rem[r.a] || 0);
    const availB = hasSplitB ? Math.min(rem[r.b] || 0, tierAllocCap[r.id][r.b]) : (rem[r.b] || 0);
    if (availA < 1 || availB < 1) return null;

    let allocA = availA;
    let allocB = availB;
    let trimmedInfo = splitNote[r.id] || null;
    if (!hasSplitA && !hasSplitB && sharedFlower) {
      const curIdx = tierOrder.indexOf(tier);
      if (r.a === sharedFlower.id) {
        const lowerNeed = style === 'dual_align' ? calcLowerSharedNeed(activeRecipes, tierOrder, curIdx, sharedFlower.id, rem) : 0;
        const capA = style === 'dual_align' ? Math.min(availB * 2, Math.max(availB, availA - lowerNeed)) : availB;
        if (availA > capA) {
          allocA = capA;
          trimmedInfo = style === 'dual_align'
            ? `${fA.short}花按 ${capA > availB ? '封白口/切段' : '1:1'} 截配（留余给低阶区）`
            : `${fA.short}花按 1:1 截配（留余给低阶区）`;
        }
      } else if (r.b === sharedFlower.id) {
        const lowerNeed = style === 'dual_align' ? calcLowerSharedNeed(activeRecipes, tierOrder, curIdx, sharedFlower.id, rem) : 0;
        const capB = style === 'dual_align' ? Math.min(availA * 2, Math.max(availA, availB - lowerNeed)) : availA;
        if (availB > capB) {
          allocB = capB;
          trimmedInfo = style === 'dual_align'
            ? `${fB.short}花按 ${capB > availA ? '封白口/切段' : '1:1'} 截配（留余给低阶区）`
            : `${fB.short}花按 1:1 截配（留余给低阶区）`;
        }
      }
    }
    return { allocA, allocB, trimmedInfo };
  }

  function recordZoneStats(params) {
    const { r, fA, fB, mode, multi, rem, used, expectedByTier, flowersByTier, trimmedInfo, hasLeakRisk } = params;
    let usedA = 0;
    let usedB = 0;
    let expC = 0;
    let expN = 0;
    let buried = 0;
    for (const p of multi.patches) {
      usedA += p.eval.countA;
      usedB += mode === 'self' ? 0 : p.eval.countB;
      expC += p.eval.expectedChildren;
      expN += p.eval.expectedNew;
      buried += p.eval.buried;
      expectedByTier[r.outTier] += p.eval.expectedNew;
      expectedByTier[fA.tier] += p.eval.expectedCopyA;
      if (mode !== 'self') expectedByTier[fB.tier] += p.eval.expectedCopyB;
    }
    rem[r.a] -= usedA;
    used[r.a] += usedA;
    if (mode !== 'self') {
      rem[r.b] -= usedB;
      used[r.b] += usedB;
    }
    flowersByTier[r.outTier] = (flowersByTier[r.outTier] || 0) + usedA + usedB;

    return {
      expC,
      expN,
      zone: {
        recipe: r,
        flowerA: fA,
        flowerB: mode === 'self' ? fA : fB,
        mode,
        hasLeakRisk,
        nA: usedA,
        nB: mode === 'self' ? 0 : usedB,
        patches: multi.patches,
        minPatches: multi.minPatches,
        maxValidPatches: multi.maxValidPatches,
        expectedChildren: +expC.toFixed(2),
        expectedNew: +expN.toFixed(2),
        totalBuried: buried,
        trimmedInfo,
      },
    };
  }

  function planSpecies(species, counts, opts = {}) {
    const layoutMode = opts.layoutMode || 'free';
    const patchR = layoutMode === 'patch' ? (opts.patchR || null) : null;
    const patchC = layoutMode === 'patch' ? (opts.patchC || null) : null;
    const customPatchCounts = opts.customPatchCounts || {};
    const style = normalizeStyle(opts.optStyle);
    const includeOptional = !!opts.includeOptional;
    const strictAntiLeak = opts.strictAntiLeak !== false;

    const flowerMap = {};
    const rem = {};
    const used = {};
    for (const f of species.flowers) {
      flowerMap[f.id] = f;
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
    const tierOrder = ['S', 'A', 'B'];

    for (const tier of tierOrder) {
      const viable = activeRecipes.filter(r => {
        if (r.outTier !== tier || !flowerMap[r.a] || !flowerMap[r.b]) return false;
        return r.mode === 'self' ? (rem[r.a] || 0) >= 2 : ((rem[r.a] || 0) >= 1 && (rem[r.b] || 0) >= 1);
      });
      if (!viable.length) continue;

      const { tierAllocCap, splitNote } = computeTierSharedCaps(viable, rem, flowerMap, style);

      for (const r of viable) {
        const fA = flowerMap[r.a];
        const fB = flowerMap[r.b];
        if (!fA || !fB) continue;

        if (r.mode === 'self') {
          const capA = (tierAllocCap[r.id] && tierAllocCap[r.id][r.a] !== undefined) ? tierAllocCap[r.id][r.a] : (rem[r.a] || 0);
          const availA = Math.min(rem[r.a] || 0, capA);
          if (availA < 2) continue;
          const multi = solveZoneMultiPatch({ nA: availA, nB: 0, mode: 'self', patchR, patchC, optStyle: style, customPatchCount: customPatchCounts[r.id] || null });
          if (!multi.patches.length) continue;
          const res = recordZoneStats({ r, fA, fB: fA, mode: 'self', multi, rem, used, expectedByTier, flowersByTier, trimmedInfo: splitNote[r.id] || null, hasLeakRisk: false });
          totalExpectedChildren += res.expC;
          totalExpectedNew += res.expN;
          zones.push(res.zone);
          continue;
        }

        const alloc = resolveCrossAllocation({ r, fA, fB, rem, tierAllocCap, splitNote, sharedFlower, style, activeRecipes, tierOrder, tier });
        if (!alloc) continue;
        const hasLeakRisk = !!r.selfLeakOf;
        const mode = (hasLeakRisk && strictAntiLeak) ? 'cross_strict' : 'cross';
        const multi = solveZoneMultiPatch({ nA: alloc.allocA, nB: alloc.allocB, mode, patchR, patchC, optStyle: style, customPatchCount: customPatchCounts[r.id] || null });
        if (!multi.patches.length) continue;
        const res = recordZoneStats({ r, fA, fB, mode, multi, rem, used, expectedByTier, flowersByTier, trimmedInfo: alloc.trimmedInfo, hasLeakRisk });
        totalExpectedChildren += res.expC;
        totalExpectedNew += res.expN;
        zones.push(res.zone);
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

  return {
    DIRS8,
    M6_P_FULL,
    M6_Q_NEW,
    M1_P_FULL,
    M1_Q_NEW,
    DAILY_CAPS,
    normalizeStyle,
    evaluateGrid,
    trimGrid,
    rotateGrid90,
    fitsBounds,
    solveZone,
    solveZoneMultiPatch,
    planSpecies,
  };
});
