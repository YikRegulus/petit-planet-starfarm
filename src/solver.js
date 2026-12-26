/**
 * 《星布谷地》（Petit Planet）鲜花杂交 M1 排阵求解引擎（精简版）
 *
 * 底层机制（基于 56 账号日 / 141 田 / 810 子代实证终审）：
 * 1. 每株花每天随机挑选周围 8 邻域中 1 株未锁定的同种邻花并立即锁定双方（无论配方无效或掷骰失败）；
 * 2. 有效配方满浇（4 好友）单次成功率 M1_P_FULL = 0.614，失败或无空位均不重抽；
 * 3. 纯净新色率 M1_Q_NEW = 0.2971，亲本复制 50/50 对称；
 * 4. 全岛按实际子代品质共享每日上限：白(C) 10 / 蓝(B) 10 / 紫(A) 8 / 金(S) 6，满额直接取消；
 * 5. 核心排阵准则：消灭无效同色相邻（严禁 2/3 排 AABB 高密度条带），外围预留 1 圈可出芽地面。
 *
 * 支持三种纯 M1 偏好（自动兼容旧存档值）：
 * - 'balanced'（默认，极限棋盘）：优先连续菱形棋盘 / 1v1 / 单排交替，100% 零同色干扰
 * - 'neat'（规整直线）：异色优先单排 WBWB 连续交替条（1:1 省白花、0 干扰），自交优先 2×K 双排长条
 * - 'water2x3'（省水 2×3）：纯方便 6 格水壶浇水，异色优先 4包2 独立 2×3 块 + 余量 WBWB 条，自交优先 2×K 双排长条
 */

'use strict';

const DIRS8 = [
  [-1, -1], [-1, 0], [-1, 1],
  [0, -1],           [0, 1],
  [1, -1],  [1, 0],  [1, 1],
];
const ORTH_IDX = [1, 3, 4, 6];
const DIAG_IDX = [0, 2, 5, 7];

const M1_P_FULL = 0.614;
const M1_Q_NEW = 0.2971;
const DAILY_CAPS = { C: 10, B: 10, A: 8, S: 6 };

function normalizeStyle(optStyle) {
  if (optStyle === 'water2x3' || optStyle === 'compact' || optStyle === 'max') return 'water2x3';
  if (optStyle === 'neat') return 'neat';
  return 'balanced';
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
 * M1 单田确定性评估（行列扫描 row_major + 正交空位优先，160 轮）
 */
function evaluateGrid(grid, mode = 'cross', opts = {}) {
  const trimmed = grid && grid.length ? grid : [];
  const H = trimmed.length;
  const W = H > 0 ? trimmed[0].length : 0;
  const pFull = opts.pFull || M1_P_FULL;
  const qNew = opts.qNew || M1_Q_NEW;
  const reps = opts.reps || 300;

  const cellEmpties = Array.from({ length: H }, () => Array(W).fill(0));
  const cellBuried = Array.from({ length: H }, () => Array(W).fill(false));
  const cellValid = Array.from({ length: H }, () => Array(W).fill(0));
  const cellInvalid = Array.from({ length: H }, () => Array(W).fill(0));
  const cellPurity = Array.from({ length: H }, () => Array(W).fill(0));
  const cellAdjacent = Array.from({ length: H }, () => Array(W).fill(0)); // 空位周围花数

  let countA = 0, countB = 0, buriedA = 0, buriedB = 0;
  let invalidEdges2 = 0, selfLeakEdges2 = 0;
  let puritySum = 0, purityCnt = 0;

  // 为模拟构建紧凑整数邻接表（仅存有花格，按行列顺序 row_major）
  const idMap = Array.from({ length: H }, () => Array(W).fill(-1));
  const fList = [];
  for (let r = 0; r < H; r++) {
    for (let c = 0; c < W; c++) {
      const v = trimmed[r][c];
      if (!v) {
        let adj = 0;
        for (const [dr, dc] of DIRS8) {
          const nr = r + dr, nc = c + dc;
          if (nr >= 0 && nr < H && nc >= 0 && nc < W && trimmed[nr][nc]) adj++;
        }
        cellAdjacent[r][c] = adj;
        continue;
      }
      idMap[r][c] = fList.length;
      fList.push({ r, c, v });
      if (v === 'A') countA++;
      else countB++;
    }
  }

  const nF = fList.length;
  const adjIds = new Array(nF);
  const adjValid = new Array(nF);
  const orthEmp = new Array(nF);
  const diagEmp = new Array(nF);
  // 用加 2 格空边编码空位整数 ID
  const ew = W + 4;
  const empCode = (nr, nc) => (nr + 2) * ew + (nc + 2);
  const empIndex = new Map();
  const getEmpId = (nr, nc) => {
    const k = empCode(nr, nc);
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

  // 确定性种子：相同布局始终得出完全一致的期望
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
        // M1 核心：一旦选中，无论配方是否有效、掷骰是否成功，立即锁定双方
        used[u] = 1;
        used[v] = 1;
        if (!aval[pick]) continue;
        if (rng() >= pFull) continue;

        // 正交空位优先，其次斜角空位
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
// M1 候选模板构造器（全部默认 0 闷死，尽量 0 同色干扰）
// ==============================================================================

/** 把若干独立小块按每行最多 perRow 个平铺（块间空 1 行/列） */
function packBlocks(blocks, targetWidth) {
  if (!blocks.length) return [];
  const rows = [];
  let curRowBlocks = [];
  let curW = 0;
  let curH = 0;

  const flush = () => {
    if (!curRowBlocks.length) return;
    if (rows.length > 0) rows.push(Array(1).fill(null));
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

function makeBlock2p1() { return [['B', 'A', 'B']]; }
function makeBlock1v1() { return [['A', 'B']]; }
function makeBlockSelfPair() { return [['A', 'A']]; }
function makeBlock4p2() {
  return [
    ['B', 'A', 'B'],
    ['B', 'A', 'B'],
  ];
}

/**
 * 构造单排连续交替条 B A B A ...（条间空 1 行，0 同色干扰、0 闷死）
 * 当 remB > remA 时，最多把 1 株多余 B 放在第 0 条末尾形成 B A B ... A B
 */
function buildAltStrips(remA, remB, stripMaxW) {
  if (remA < 1 || remB < remA || stripMaxW < 2) return [];
  let extra = Math.min(1, remB - remA);
  if (extra === 1 && Math.floor((stripMaxW - 1) / 2) < 1) extra = 0;

  const maxEvenA = Math.floor(stripMaxW / 2);
  const maxOddA = extra ? Math.floor((stripMaxW - 1) / 2) : maxEvenA;
  if (maxEvenA < 1) return [];

  const S = extra === 0
    ? Math.ceil(remA / maxEvenA)
    : (remA <= maxOddA ? 1 : 1 + Math.ceil((remA - maxOddA) / maxEvenA));

  const base = Math.floor(remA / S);
  const remMod = remA % S;
  const counts = Array.from({ length: S }, (_, i) => base + (i < remMod ? 1 : 0));
  if (extra === 1 && counts[0] > maxOddA) {
    counts[0]--;
    counts[S - 1]++;
  }

  const rows = [];
  for (let i = 0; i < S; i++) {
    if (i > 0) rows.push([]);
    const row = [];
    for (let k = 0; k < counts[i]; k++) row.push('B', 'A');
    if (i === 0 && extra === 1) row.push('B');
    rows.push(row);
  }
  const maxW = Math.max(...rows.map(r => r.length));
  return rows.map(r => r.concat(Array(maxW - r.length).fill(null)));
}

/** 构造 4包2 独立 2×3 块（BAB/BAB，一壶浇满 1 块）+ 余量连续单排 WBWB 交替条 */
function buildBlock4p2(nA, nB, maxC) {
  let remA = nA, remB = nB;
  const extraB = Math.max(0, remB - remA);
  const k42 = (!maxC || maxC >= 3)
    ? Math.min(Math.floor(remA / 2), Math.floor(extraB / 2))
    : 0;

  let topGrid = [];
  if (k42 > 0) {
    const blocks42 = Array.from({ length: k42 }, () => makeBlock4p2());
    // 自由模式每行排至多 5 块（如 10 块 2×3 精确输出 5×19）
    const perRow = maxC && maxC >= 3
      ? Math.max(1, Math.floor((maxC + 1) / 4))
      : (k42 <= 5 ? k42 : Math.min(5, Math.ceil(k42 / 2)));
    const targetW42 = maxC && maxC >= 3 ? maxC : (perRow * 4 - 1);
    topGrid = trimGrid(packBlocks(blocks42, targetW42));
    remA -= k42 * 2;
    remB -= k42 * 4;
  }

  const topW = topGrid.length ? topGrid[0].length : 0;
  let botGrid = [];
  if (remA > 0 && remB >= remA) {
    const stripMaxW = maxC ? maxC : Math.max(21, topW);
    botGrid = buildAltStrips(remA, remB, stripMaxW);
  }

  if (!topGrid.length && !botGrid.length) return [];
  if (!botGrid.length) return topGrid;
  if (!topGrid.length) return trimGrid(botGrid);

  const botW = botGrid[0].length;
  const totalW = Math.max(topW, botW);
  const pad = r => r.concat(Array(totalW - r.length).fill(null));
  return trimGrid([
    ...topGrid.map(pad),
    Array(totalW).fill(null),
    ...botGrid.map(pad),
  ]);
}

/** 构造 2包1(WBW) / 1v1(AB) 孤立块阵（默认 A=较少方, B=较多方） */
function buildIsolatedCross(nA, nB, kind, maxC) {
  let remA = nA, remB = nB;
  const blocks = [];
  if (kind === '2p1') {
    const k2 = Math.min(remA, Math.floor(remB / 2));
    for (let i = 0; i < k2; i++) blocks.push(makeBlock2p1());
    remA -= k2; remB -= k2 * 2;
  }
  const k1 = Math.min(remA, remB);
  for (let i = 0; i < k1; i++) blocks.push(makeBlock1v1());
  if (!blocks.length) return [];

  const targetW = maxC && maxC >= 2
    ? maxC
    : Math.max(blocks[0][0].length, Math.ceil(Math.sqrt(blocks.length)) * ((kind === '2p1' ? 3 : 2) + 1));
  return trimGrid(packBlocks(blocks, targetW));
}

/** 单排交替 ABAB（超宽自动折行，行间空 1 行，0 同色干扰） */
function buildSingleRowAlt(nA, nB, maxC) {
  const cap = Math.min(nA, nB);
  if (cap < 1) return [];
  const total = cap * 2;
  const cols = maxC ? Math.max(2, maxC - (maxC % 2)) : total;
  const grid = [];
  let left = cap;
  let rowIdx = 0;
  while (left > 0) {
    if (grid.length > 0) grid.push(Array(Math.min(cols, total)).fill(null));
    const takePairs = Math.min(left, Math.max(1, Math.floor(cols / 2)));
    const row = [];
    for (let i = 0; i < takePairs; i++) {
      if (rowIdx % 2 === 0) row.push('A', 'B');
      else row.push('B', 'A');
    }
    grid.push(row);
    left -= takePairs;
    rowIdx++;
  }
  const maxW = Math.max(...grid.map(r => r.length));
  return trimGrid(grid.map(r => r.concat(Array(maxW - r.length).fill(null))));
}

/** 棋盘格 AB（0 同色干扰，适配方形地块） */
function buildCheckerAB(nA, nB, maxC) {
  const cap = Math.min(nA, nB);
  if (cap < 1) return [];
  const pairsPerRow = maxC ? Math.max(1, Math.floor(maxC / 2)) : Math.max(2, Math.ceil(Math.sqrt(cap * 2)));
  const cols = pairsPerRow * 2;
  const rows = [];
  let remA = cap, remB = cap;
  let r = 0;
  while (remA > 0 || remB > 0) {
    const row = Array(cols).fill(null);
    for (let c = 0; c < cols; c++) {
      if (r % 2 === 0 && c % 2 === 0 && remA > 0) { row[c] = 'A'; remA--; }
      else if (r % 2 === 1 && c % 2 === 1 && remB > 0) { row[c] = 'B'; remB--; }
    }
    rows.push(row);
    r++;
  }
  return trimGrid(rows);
}

/**
 * 连续菱形棋盘 / 3 行菱形夹心（默认 nA <= nB，A=稀缺花, B=常见花）
 * 偶数行铺 B·B·B...，奇数行铺 ·A·A·...，0 同色干扰、0 闷死、整片规整
 */
function buildDiamondCheckers(nA, nB, maxR, maxC) {
  const out = [];
  if (nA < 1 || nB < 2) return out;

  const tryOne = (mRows, tag) => {
    const H = 2 * mRows + 1;
    if (maxR && H > maxR) return;
    const perRowA = Math.ceil(nA / mRows);
    const cols = 2 * perRowA + 1;
    if (maxC && cols > maxC) return;

    const grid = makeGrid(H, cols);
    // 放 A（奇数行、奇数列）
    let remA = nA;
    for (let r = 1; r < H && remA > 0; r += 2) {
      for (let c = 1; c < cols && remA > 0; c += 2) {
        grid[r][c] = 'A';
        remA--;
      }
    }
    // 收集所有 B 槽位（偶数行、偶数列），按邻接 A 数降序填充，确保每株 A 都有尽量多的 B 搭档
    const bSlots = [];
    for (let r = 0; r < H; r += 2) {
      for (let c = 0; c < cols; c += 2) {
        let degA = 0;
        for (const [dr, dc] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
          const nr = r + dr, nc = c + dc;
          if (nr >= 0 && nr < H && nc >= 0 && nc < cols && grid[nr][nc] === 'A') degA++;
        }
        if (degA > 0) bSlots.push({ r, c, degA });
      }
    }
    bSlots.sort((x, y) => {
      if (y.degA !== x.degA) return y.degA - x.degA;
      // 同度数优先靠中心，外观更对称
      const cx = (cols - 1) / 2, cy = (H - 1) / 2;
      return (Math.abs(x.r - cy) + Math.abs(x.c - cx)) - (Math.abs(y.r - cy) + Math.abs(y.c - cx));
    });
    const useB = Math.min(nB, bSlots.length);
    for (let i = 0; i < useB; i++) grid[bSlots[i].r][bSlots[i].c] = 'B';
    const trimmed = trimGrid(grid);
    if (trimmed.length) out.push({ tag, grid: trimmed });
  };

  // m = 1 (3行菱形夹心) ~ 4 (9行连续菱形棋盘)
  for (let m = 1; m <= 4; m++) {
    if (m > nA) break;
    tryOne(m, m === 1 ? 'diamond_strip' : 'diamond_grid');
  }

  // 若 nA 较大且无宽限制（或超过单条上限），额外生成 2 条折行的 3 行菱形夹心
  if (nA >= 8 && (!maxR || maxR >= 7)) {
    const a1 = Math.ceil(nA / 2);
    const a2 = nA - a1;
    const w1 = 2 * a1 + 1;
    if (!maxC || w1 <= maxC) {
      const bNeed1 = Math.min(Math.ceil(nB / 2), 2 * (a1 + 1));
      const bNeed2 = Math.min(nB - bNeed1, 2 * (a2 + 1));
      const makeBand = (ac, bc) => {
        const g = makeGrid(3, 2 * ac + 1);
        for (let i = 0; i < ac; i++) g[1][2 * i + 1] = 'A';
        const bs = [];
        for (let r = 0; r <= 2; r += 2) {
          for (let c = 0; c <= 2 * ac; c += 2) {
            let d = 0;
            if (c - 1 >= 0 && g[1][c - 1] === 'A') d++;
            if (c + 1 < 2 * ac && g[1][c + 1] === 'A') d++;
            bs.push({ r, c, d });
          }
        }
        bs.sort((x, y) => y.d - x.d);
        for (let i = 0; i < Math.min(bc, bs.length); i++) g[bs[i].r][bs[i].c] = 'B';
        return g;
      };
      if (bNeed1 >= 2 && bNeed2 >= 2) {
        const g1 = makeBand(a1, bNeed1);
        const g2 = makeBand(a2, bNeed2);
        const mw = Math.max(g1[0].length, g2[0].length);
        const pad = r => r.concat(Array(mw - r.length).fill(null));
        out.push({ tag: 'diamond_strip', grid: trimGrid([...g1.map(pad), Array(mw).fill(null), ...g2.map(pad)]) });
      }
    }
  }
  return out;
}

/** 424 整齐块（紧凑兜底，最多 4 行高） */
function buildCross424(nA, nB, maxC) {
  const aUse = nA;
  const maxB = aUse * 2 + 2;
  if (aUse < 2 || nB < aUse + 2) return [];
  const segPairs = maxC ? Math.max(2, Math.floor((maxC - 1) / 2)) : Math.max(2, Math.min(aUse, 14));
  const cols = segPairs * 2 + 1;
  const rows = makeGrid(4, cols);
  let remA = aUse, remB = Math.min(nB, maxB);
  for (let c = 0; c < cols; c++) {
    if (c % 2 === 1 && remA > 0) { rows[1][c] = 'A'; remA--; }
    if (c % 2 === 1 && remA > 0) { rows[2][c] = 'A'; remA--; }
  }
  for (let c = 0; c < cols; c++) {
    if (c % 2 === 0) {
      if (remB > 0) { rows[1][c] = 'B'; remB--; }
      if (remB > 0) { rows[2][c] = 'B'; remB--; }
    }
  }
  for (let c = 0; c < cols; c += 2) {
    if (remB > 0) { rows[0][c] = 'B'; remB--; }
    if (remB > 0) { rows[3][c] = 'B'; remB--; }
  }
  return remA === 0 ? trimGrid(rows) : [];
}

/** 自交 1v1 孤立对（M1 下产率最高：0.317/株） */
function buildSelfIsolated(nA, maxC) {
  const pairs = Math.floor(nA / 2);
  if (pairs < 1) return [];
  const blocks = Array.from({ length: pairs }, () => makeBlockSelfPair());
  const targetW = maxC && maxC >= 2 ? maxC : Math.max(2, Math.ceil(Math.sqrt(pairs * 6)) * 2);
  return trimGrid(packBlocks(blocks, targetW));
}

/** 自交 2×K 双排长条（超宽自动折行，带间空 1 行） */
function buildSelf2Row(nA, maxC) {
  if (nA < 2) return [];
  const wBand = maxC ? Math.max(1, maxC) : Math.ceil(nA / 2);
  const grid = [];
  let rem = nA;
  while (rem > 0) {
    if (grid.length > 0) grid.push(Array(wBand).fill(null));
    const take = Math.min(rem, wBand * 2);
    const cols = Math.min(wBand, Math.ceil(take / 2));
    const r0 = Array(cols).fill(null);
    const r1 = Array(cols).fill(null);
    let left = take;
    for (let c = 0; c < cols && left > 0; c++) { r0[c] = 'A'; left--; }
    for (let c = 0; c < cols && left > 0; c++) { r1[c] = 'A'; left--; }
    grid.push(r0);
    if (r1.some(Boolean)) grid.push(r1);
    rem -= take;
  }
  const maxW = Math.max(...grid.map(r => r.length));
  return trimGrid(grid.map(r => r.concat(Array(maxW - r.length).fill(null))));
}

/** 自交 1×K 单排长条（极窄边界兜底） */
function buildSelf1Row(nA, maxC) {
  if (nA < 2) return [];
  const w = maxC ? Math.max(2, maxC) : nA;
  const grid = [];
  let rem = nA;
  while (rem > 0) {
    if (grid.length > 0) grid.push(Array(w).fill(null));
    const take = Math.min(rem, w);
    grid.push(Array(take).fill('A'));
    rem -= take;
  }
  const maxW = Math.max(...grid.map(r => r.length));
  return trimGrid(grid.map(r => r.concat(Array(maxW - r.length).fill(null))));
}

/**
 * 单区最优求解（M1 引擎）
 */
function solveZone({ nA, nB = 0, mode = 'cross', maxR = null, maxC = null, optStyle = 'balanced', allowRotate = true }) {
  const style = normalizeStyle(optStyle);
  if (mode === 'self') {
    if (nA < 2) return null;
    const cands = [
      { tag: 'self_1v1', grid: buildSelfIsolated(nA, maxC) },
      { tag: 'self_2row', grid: buildSelf2Row(nA, maxC) },
      { tag: 'self_1row', grid: buildSelf1Row(nA, maxC) },
    ];
    if (allowRotate && maxC && maxR) {
      cands.push(
        { tag: 'self_1v1', grid: buildSelfIsolated(nA, maxR) },
        { tag: 'self_2row', grid: buildSelf2Row(nA, maxR) },
      );
    }
    const valid = [];
    for (const c of cands) {
      if (!c.grid || !c.grid.length) continue;
      const orientations = allowRotate ? [c.grid, rotateGrid90(c.grid)] : [c.grid];
      for (const g of orientations) {
        if (!fitsBounds(g, maxR, maxC)) continue;
        const ev = evaluateGrid(g, 'self');
        if (ev.countA !== nA || ev.buried > 0) continue;
        valid.push({ grid: g, eval: ev, tag: c.tag });
      }
    }
    if (!valid.length) return null;
    valid.sort((x, y) => {
      if (style === 'water2x3' || style === 'neat') {
        const px = x.tag === 'self_2row' ? 1 : 0;
        const py = y.tag === 'self_2row' ? 1 : 0;
        if (px !== py) return py - px;
      }
      if (Math.abs(y.eval.expectedChildren - x.eval.expectedChildren) > 0.05) {
        return y.eval.expectedChildren - x.eval.expectedChildren;
      }
      return (x.eval.H * x.eval.W) - (y.eval.H * y.eval.W);
    });
    return valid[0];
  }

  // 异色杂交：归一化使 a <= b
  if (nA < 1 || nB < 1) return null;
  const swapped = nA > nB;
  const a = swapped ? nB : nA;
  const b = swapped ? nA : nB;

  const wbwbB = (a === 1 && b >= 2 && (!maxC || maxC >= 3)) ? Math.min(b, 2) : Math.min(b, a);
  const rawCands = [
    ...buildDiamondCheckers(a, b, maxR, maxC),
    { tag: '2p1', grid: buildIsolatedCross(a, b, '2p1', maxC) },
    { tag: '1v1', grid: buildIsolatedCross(a, b, '1v1', maxC) },
    { tag: 'row_alt', grid: buildSingleRowAlt(a, b, maxC) },
    { tag: 'wbwb', grid: buildAltStrips(a, wbwbB, maxC || 20) },
    { tag: 'checker', grid: buildCheckerAB(a, b, maxC) },
  ];
  if (mode !== 'cross_strict') {
    rawCands.push({ tag: '4p2', grid: buildBlock4p2(a, b, maxC) });
    if (a >= 2 && b >= a + 2) {
      rawCands.push({ tag: '424', grid: buildCross424(a, b, maxC) });
    }
  }
  if (allowRotate && maxR) {
    const wbwbBRot = (a === 1 && b >= 2 && maxR >= 3) ? Math.min(b, 2) : Math.min(b, a);
    rawCands.push(
      ...buildDiamondCheckers(a, b, maxC, maxR),
      { tag: '2p1', grid: buildIsolatedCross(a, b, '2p1', maxR) },
      { tag: '1v1', grid: buildIsolatedCross(a, b, '1v1', maxR) },
      { tag: 'wbwb', grid: buildAltStrips(a, wbwbBRot, maxR) },
      { tag: 'checker', grid: buildCheckerAB(a, b, maxR) },
    );
    if (mode !== 'cross_strict') {
      rawCands.push({ tag: '4p2', grid: buildBlock4p2(a, b, maxR) });
    }
  }

  const valid = [];
  for (const c of rawCands) {
    if (!c.grid || !c.grid.length) continue;
    const orientations = allowRotate ? [c.grid, rotateGrid90(c.grid)] : [c.grid];
    for (const g0 of orientations) {
      if (!fitsBounds(g0, maxR, maxC)) continue;
      const g = swapped ? swapAB(g0) : g0;
      const ev = evaluateGrid(g, mode);
      if (ev.buried > 0) continue;
      if (mode === 'cross_strict' && ev.selfLeakRolls > 0) continue;
      valid.push({ grid: g, eval: ev, tag: c.tag });
    }
  }

  if (!valid.length) {
    // 极限窄边界兜底：按边界直接生成最大可放 1v1 / 单排交替
    const kMax = Math.min(a, Math.floor(((maxR || 4) * (maxC || 4)) / 2));
    if (kMax >= 1) {
      const fb = buildSingleRowAlt(kMax, kMax, maxC);
      if (fb.length && fitsBounds(fb, maxR, maxC)) {
        const g = swapped ? swapAB(fb) : fb;
        return { grid: g, eval: evaluateGrid(g, mode), tag: 'row_alt_fit' };
      }
    }
    return null;
  }

  // 2. 省水 2×3 模式优先选 4p2（2×3 独立块，一壶浇一块）；极限棋盘模式优先连续菱形棋盘（100% 零干扰）
  const neatRank = (tag) => {
    if (tag === 'diamond_grid') return 3;
    if (tag === 'diamond_strip') return 2;
    if (tag === 'checker' || tag === 'row_alt') return 1;
    return 0;
  };
  valid.sort((x, y) => {
    if (style === 'neat') {
      const px = x.tag === 'wbwb' ? 1 : 0;
      const py = y.tag === 'wbwb' ? 1 : 0;
      if (px !== py) return py - px;
      if (x.tag === 'wbwb' && y.tag === 'wbwb') {
        const lx = x.eval.W >= x.eval.H ? 1 : 0;
        const ly = y.eval.W >= y.eval.H ? 1 : 0;
        if (lx !== ly) return ly - lx;
      }
    }
    if (style === 'water2x3') {
      const px = x.tag === '4p2' ? 1 : 0;
      const py = y.tag === '4p2' ? 1 : 0;
      if (px !== py) return py - px;
      if (x.tag === '4p2' && y.tag === '4p2') {
        const lx = x.eval.W >= x.eval.H ? 1 : 0;
        const ly = y.eval.W >= y.eval.H ? 1 : 0;
        if (lx !== ly) return ly - lx;
      }
    }
    if (Math.abs(y.eval.expectedChildren - x.eval.expectedChildren) > 0.18) {
      return y.eval.expectedChildren - x.eval.expectedChildren;
    }
    if (x.eval.invalidEdges !== y.eval.invalidEdges) {
      return x.eval.invalidEdges - y.eval.invalidEdges;
    }
    const nx = neatRank(x.tag), ny = neatRank(y.tag);
    if (nx !== ny) return ny - nx;
    const ax = x.eval.H * x.eval.W, ay = y.eval.H * y.eval.W;
    if (ax !== ay) return ax - ay;
    // 自由模式同等面积下优先横向（W >= H）
    const lx = x.eval.W >= x.eval.H ? 1 : 0;
    const ly = y.eval.W >= y.eval.H ? 1 : 0;
    return ly - lx;
  });

  return valid[0];
}

/** 估算单片花圃可容纳的最大（无闷死）花株数 */
function calcPatchCapacity(R, C, mode) {
  if (!R || !C) return 9999;
  const area = R * C;
  if (mode === 'self') return Math.max(2, Math.floor(area * 0.66));
  return Math.max(2, Math.floor(area * 0.55));
}

/** 多片拆片求解 */
function solveZoneMultiPatch({ nA, nB = 0, mode = 'cross', patchR = null, patchC = null, optStyle = 'balanced', customPatchCount = null }) {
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

  const cap = calcPatchCapacity(patchR, patchC, mode);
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
 * 全花种自动分区与公共花分配（M1 引擎）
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

  // 共享基础花（如冰凌花白花）：balanced 按 2× 分配，compact 对最高阶区按 7× 分配
  const sharedFlower = species.flowers.find(f => f.role === 'shared');
  const activeRecipes = species.recipes.filter(r => !r.optional || includeOptional);

  for (const r of activeRecipes) {
    const fA = flowerMap[r.a];
    const fB = flowerMap[r.b];
    if (!fA || !fB) continue;

    if (r.mode === 'self') {
      const availA = rem[r.a] || 0;
      if (availA < 2) continue;
      const mode = 'self';
      const multi = solveZoneMultiPatch({
        nA: availA,
        nB: 0,
        mode,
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
        mode,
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

      // 判定哪个是共享池
      let allocA = availA, allocB = availB;
      let trimmedInfo = null;
      const maxShared = style === 'neat' ? availB : (style === 'water2x3' ? availB * 2 : (availB * 2 + 2));
      const maxSharedA = style === 'neat' ? availA : (style === 'water2x3' ? availA * 2 : (availA * 2 + 2));
      const trimMsg = (short) => {
        if (style === 'neat') return `${short}花按 1:1 截配（留余给低阶区）`;
        if (style === 'water2x3') return `${short}花按 2:1 截配（留余给低阶区）`;
        return `${short}花按满框配比截配（留余给低阶区）`;
      };
      if (sharedFlower && r.a === sharedFlower.id && availA > maxShared) {
        allocA = maxShared;
        trimmedInfo = trimMsg(fA.short);
      } else if (sharedFlower && r.b === sharedFlower.id && availB > maxSharedA) {
        allocB = maxSharedA;
        trimmedInfo = trimMsg(fB.short);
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
