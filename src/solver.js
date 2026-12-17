/**
 * 《星布谷地》（Petit Planet）鲜花杂交数学最优排阵求解引擎
 *
 * 核心判定规则（定稿执行标准）：
 * 1. 每株浇水且非幼苗的花，若其 8 邻域存在 >=1 个空地，则对其 8 邻域内每株合法配方邻花各产生 1 次独立判定；
 * 2. 若 8 邻域全满（0 空地，即“闷死”），则该株自身失去全部向外判定资格（0 次）；
 * 3. 花田外边界视为空地（可出芽草地/幼苗图标路面）；
 * 4. 支持三种优化策略：
 *    - 'max'   : 极限判定模式（构造模板 + 确定性快速模拟退火，追求理论最高总判定）
 *    - 'neat'  : 规整防抢洞模式（强化版：优先无单洞/低拥挤长条与斜空带，重罚空位抢格拥挤度，判定略降换低抢洞风险）
 *    - 'fusion': 融合择优模式（借鉴 dongwanzhi：7 包 1 岛式升级 + 交替双排候选，dead/zero 双约束，
 *                 判定数优先的前提下做中等强度防抢洞；自交固定 2×K 双排长条）
 *    - 'strict': 防串粉模式（对自带同色自交的高阶异色配方，严格禁止该亲本 8 邻域相邻）
 */

const DIRS8 = [
  [-1, -1], [-1, 0], [-1, 1],
  [ 0, -1],          [ 0, 1],
  [ 1, -1], [ 1, 0], [ 1, 1],
];

// 融合择优模式：直接委托 dongwanzhi 原始求解器（src/dwz_solver.js，含官方 3101 条预设表）。
// 浏览器端由 <script> 注入 window.DWZ_SOLVER；Node/CLI 端用 require 加载。
function getDwzSolver() {
  if (typeof window !== 'undefined' && window.DWZ_SOLVER) return window.DWZ_SOLVER;
  if (typeof require === 'function') {
    try { return require('./dwz_solver.js'); } catch (_) {}
  }
  return null;
}

// 模板偏好奖励：max 单位=1e5，neat 单位=1e3；模板在两档中都显著加分，neat 更高
const TEMPLATE_BONUS_MAX = 150000;
const TEMPLATE_BONUS_NEAT = 15000;
// 纯自由模式下，选中模板后按约 50 株/片自动拆成多个独立花圃
const TEMPLATE_FREE_AUTO_SPLIT_TARGET = 50;

// 确定性伪随机数生成器（保证同样输入/分享链接100%复现同样阵型）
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

/**
 * 精确评估给定二维网格的有向判定次数与全部明细指标
 * @param {Array<Array<'A'|'B'|null>>} grid
 * @param {'self'|'cross'|'cross_strict'} mode
 */
function evaluateGrid(grid, mode) {
  const H = grid.length;
  const W = H > 0 ? grid[0].length : 0;
  const cellRolls = Array.from({ length: H }, () => Array(W).fill(0));
  const cellEmpties = Array.from({ length: H }, () => Array(W).fill(0));
  const cellBuried = Array.from({ length: H }, () => Array(W).fill(false));
  const holeLoad = Array.from({ length: H }, () => Array(W).fill(0));

  let totalRolls = 0;
  let rollsA = 0;
  let rollsB = 0;
  let buriedA = 0;
  let buriedB = 0;
  let countA = 0;
  let countB = 0;
  let edges = 0;
  let selfLeakRolls = 0;
  let singleEmptyCount = 0;
  let maxHoleLoad = 0;

  for (let r = 0; r < H; r++) {
    for (let c = 0; c < W; c++) {
      const v = grid[r][c];
      if (!v) {
        // 统计周围有多少株活跃花可能会往这个空洞里出芽（抢洞热力）
        let load = 0;
        for (const [dr, dc] of DIRS8) {
          const nr = r + dr, nc = c + dc;
          if (nr >= 0 && nr < H && nc >= 0 && nc < W && grid[nr][nc]) {
            load++;
          }
        }
        holeLoad[r][c] = load;
        if (load > maxHoleLoad) maxHoleLoad = load;
        continue;
      }

      if (v === 'A') countA++;
      else countB++;

      let empties = 0;
      let partners = 0;
      let sameA = 0;

      for (const [dr, dc] of DIRS8) {
        const nr = r + dr, nc = c + dc;
        if (nr < 0 || nr >= H || nc < 0 || nc >= W) {
          empties++;
        } else {
          const nv = grid[nr][nc];
          if (!nv) {
            empties++;
          } else if (mode === 'self') {
            if (nv === 'A') partners++;
          } else {
            if (nv !== v) partners++;
            if (v === 'A' && nv === 'A') sameA++;
          }
        }
      }

      cellEmpties[r][c] = empties;
      if (empties === 0) {
        cellBuried[r][c] = true;
        if (v === 'A') buriedA++;
        else buriedB++;
      } else {
        if (empties === 1) singleEmptyCount++;
        cellRolls[r][c] = partners;
        totalRolls += partners;
        if (v === 'A') {
          rollsA += partners;
          if (mode !== 'self') selfLeakRolls += sameA;
        } else {
          rollsB += partners;
        }
      }

      if (mode === 'self') {
        edges += partners; // will divide by 2
      } else if (v === 'A') {
        edges += partners;
      }
    }
  }

  if (mode === 'self') edges = Math.floor(edges / 2);

  return {
    H, W,
    totalRolls,
    rollsA,
    rollsB,
    edges,
    buriedA,
    buriedB,
    buried: buriedA + buriedB,
    countA,
    countB,
    selfLeakRolls,
    singleEmptyCount,
    maxHoleLoad,
    cellRolls,
    cellEmpties,
    cellBuried,
    holeLoad,
  };
}

/**
 * 规整防抢洞附加指标：统计高拥挤空位热度。
 * hotHoleCount = 周围 >=5 株花的空位数；holeStress = sum((load-4)^2) 仅对 load>=5 累加。
 */
function holeRiskStats(holeLoad) {
  let hotHoleCount = 0;
  let holeStress = 0;
  if (!holeLoad) return { hotHoleCount, holeStress };
  for (let r = 0; r < holeLoad.length; r++) {
    for (let c = 0; c < holeLoad[r].length; c++) {
      const load = holeLoad[r][c];
      if (load >= 5) {
        hotHoleCount++;
        holeStress += (load - 4) * (load - 4);
      }
    }
  }
  return { hotHoleCount, holeStress };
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
  for (let r = r0; r <= r1; r++) {
    out.push(grid[r].slice(c0, c1 + 1));
  }
  return out;
}

function rotateGrid90(grid) {
  const H = grid.length;
  if (!H) return [];
  const W = grid[0].length;
  const out = Array.from({ length: W }, () => Array(H).fill(null));
  for (let r = 0; r < H; r++) {
    for (let c = 0; c < W; c++) {
      out[c][H - 1 - r] = grid[r][c];
    }
  }
  return out;
}

function fitsBounds(grid, maxR, maxC) {
  const H = grid.length;
  const W = H > 0 ? grid[0].length : 0;
  if (maxR && H > maxR) return false;
  if (maxC && W > maxC) return false;
  return true;
}

/**
 * 构造模板 1：4 行规整长条（A 为稀有、B 为常见，例如 11橙+26白 -> 4×13 判定130次！）
 */
function buildCrossStrip4(nA, nB) {
  if (nA <= 0 || nB <= 0) return null;
  // 每 2 列单元（奇数列放 2 株 A，偶数列放 4 株 B），最末再补 1 列 B 封口
  const pairs = Math.ceil(nA / 2);
  const cols = pairs * 2 + 1;
  const grid = Array.from({ length: 4 }, () => Array(cols).fill(null));

  let remA = nA;
  let remB = nB;

  // 先放 B 的中心两行（Row 1, Row 2 的偶数列：每格接 4 个 A！）
  for (let c = 0; c < cols && remB > 0; c += 2) {
    if (remB > 0) { grid[1][c] = 'B'; remB--; }
    if (remB > 0) { grid[2][c] = 'B'; remB--; }
  }
  // 放 A（奇数列 Row 1, Row 2）
  for (let c = 1; c < cols && remA > 0; c += 2) {
    if (remA > 0) { grid[1][c] = 'A'; remA--; }
    if (remA > 0) { grid[2][c] = 'A'; remA--; }
  }
  // 放 B 的上下两行（Row 0, Row 3 的偶数列）——先优先填满中间能同时接 2 株 A 的列，再填两端
  const outerCols = [];
  for (let c = 2; c < cols - 2; c += 2) outerCols.push(c);
  outerCols.push(0);
  if (cols - 1 > 0) outerCols.push(cols - 1);

  for (const c of outerCols) {
    if (remB > 0 && !grid[0][c]) { grid[0][c] = 'B'; remB--; }
    if (remB > 0 && !grid[3][c]) { grid[3][c] = 'B'; remB--; }
  }

  // 若仍有剩余 B，在右侧隔开 1 空列安全排列（避免紧贴末列闷死原有花，且每 3 列留中空防自身闷死）
  if (remB > 0) {
    const extraCols = 1 + Math.ceil(remB / 3) + 2;
    const g2 = Array.from({ length: 4 }, (_, r) => [...grid[r], ...Array(extraCols).fill(null)]);
    for (let c = cols + 1; c < g2[0].length && remB > 0; c++) {
      const leaveMidGap = (c - (cols + 1)) % 3 === 1;
      for (let r = 0; r < 4 && remB > 0; r++) {
        if (leaveMidGap && (r === 1 || r === 2)) continue;
        g2[r][c] = 'B';
        remB--;
      }
    }
    return trimGrid(g2);
  }

  // 特殊细节：若最末列只有 1 个 A（在 Row 1），把末列 Row 2 的 B 挪到 Row 0 或保持最外不浪费
  const lastAcol = cols - 2;
  if (lastAcol >= 1 && grid[1][lastAcol] === 'A' && !grid[2][lastAcol]) {
    // 如果 (2, cols-1) 是 B 而 (0, cols-1) 空着，移到 (0, cols-1) 依然接 (1, lastAcol)
    if (grid[2][cols - 1] === 'B' && !grid[0][cols - 1]) {
      grid[0][cols - 1] = 'B';
      grid[2][cols - 1] = null;
    }
  }
  return trimGrid(grid);
}

/**
 * 构造模板 1B：高配比七围一串联阵（每株稀有 A 周围最多 7 株 B + 1 空位，达 14×nA 理论极限！）
 * 例如：1A+7B -> 3×3(14次)，2A+11B -> 3×5(28次)，3A+15B -> 3×7(42次)，4A+18B -> 5×5对称(56次)
 */
function buildCrossSevenRings(nA, nB) {
  if (nA <= 0 || nB <= 0) return [];
  const results = [];

  // 特例：4A + 18B 左右轴对称 5×5（仅需 18 株 B 即拉满 4×7×2 = 56 次理论上限，比 19 株省 1 株！）
  if (nA === 4 && nB === 18) {
    results.push([
      ['B', 'B', 'B', 'B', 'B'],
      ['B', 'A', null, 'A', 'B'],
      ['B', 'B', 'B', 'B', 'B'],
      ['B', 'A', 'B', 'A', 'B'],
      ['B', null, 'B', null, 'B'],
    ]);
  }

  // 变体 1：3 行单排七围一串联（宽 2*nA + 1，容量 4*nA + 3 株 B）
  if (nB <= 4 * nA + 3) {
    const cols = nA * 2 + 1;
    const g = Array.from({ length: 3 }, () => Array(cols).fill(null));
    for (let i = 0; i < nA; i++) g[1][i * 2 + 1] = 'A';
    const slots = [];
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < cols; c++) {
        if (g[r][c]) continue;
        // 保留每株 A 正下方 (2, 2i+1) 为空地，保证 0 闷死
        if (r === 2 && c % 2 === 1) continue;
        let adjA = 0;
        for (const [dr, dc] of DIRS8) {
          const nr = r + dr, nc = c + dc;
          if (nr >= 0 && nr < 3 && nc >= 0 && nc < cols && g[nr][nc] === 'A') adjA++;
        }
        slots.push({ r, c, adjA });
      }
    }
    slots.sort((x, y) => y.adjA - x.adjA || x.c - y.c || x.r - y.r);
    if (slots.length >= nB) {
      for (let i = 0; i < nB; i++) g[slots[i].r][slots[i].c] = 'B';
      results.push(trimGrid(g));
    }
  }

  // 变体 2：5 行双排镜像七围一（nA >= 4，共用中行空带，容量 7*m + 5 株 B）
  if (nA >= 4) {
    const m = Math.ceil(nA / 2);
    const cols = m * 2 + 1;
    if (nB <= 7 * m + 5) {
      const g = Array.from({ length: 5 }, () => Array(cols).fill(null));
      let remA = nA;
      for (let i = 0; i < m && remA > 0; i++) {
        g[1][i * 2 + 1] = 'A'; remA--;
        if (remA > 0) { g[3][i * 2 + 1] = 'A'; remA--; }
      }
      const slots = [];
      for (let r = 0; r < 5; r++) {
        for (let c = 0; c < cols; c++) {
          if (g[r][c]) continue;
          // 保留中行奇数列 (2, 2i+1) 为共用空地，上下两排 A 与中列 B 全部 0 闷死
          if (r === 2 && c % 2 === 1) continue;
          let adjA = 0;
          for (const [dr, dc] of DIRS8) {
            const nr = r + dr, nc = c + dc;
            if (nr >= 0 && nr < 5 && nc >= 0 && nc < cols && g[nr][nc] === 'A') adjA++;
          }
          slots.push({ r, c, adjA });
        }
      }
      slots.sort((x, y) => y.adjA - x.adjA || x.c - y.c || x.r - y.r);
      if (slots.length >= nB) {
        for (let i = 0; i < nB; i++) g[slots[i].r][slots[i].c] = 'B';
        results.push(trimGrid(g));
      }
    }
  }

  return results;
}

/**
 * 构造模板 1C：2D 堆叠双排夹心阵（规整易抄，中大规模异色配比高产，如 30白+46橙 -> 8×11 312次 0闷死）
 */
function buildCrossStackedStrips(nA, nB, maxR, maxC) {
  if (nA < 4 || nB < 4) return null;
  let best = null, bestSc = -1;
  const maxCols = Math.min(12, Math.max(2, nA));
  for (let aCols = 2; aCols <= maxCols; aCols++) {
    const W = aCols * 2 + 1;
    if (maxC && W > maxC) continue;
    const aRowsNeeded = Math.ceil(nA / aCols);
    const pairs = Math.ceil(aRowsNeeded / 2);
    for (const padTop of [0, 1]) {
      for (const padBot of [0, 1]) {
        const H = pairs * 3 - 1 + padTop + padBot;
        if (maxR && H > maxR) continue;
        const g = Array.from({ length: H }, () => Array(W).fill(null));
        let rA = nA;
        for (let r = padTop; r < H - padBot && rA > 0; r++) {
          if ((r - padTop) % 3 === 2) continue;
          for (let c = 1; c < W && rA > 0; c += 2) {
            g[r][c] = 'A'; rA--;
          }
        }
        if (rA > 0) continue;
        const bSlots = [];
        for (let r = 0; r < H; r++) {
          for (let c = 0; c < W; c += 2) {
            let adjA = 0;
            for (const [dr, dc] of DIRS8) {
              const nr = r + dr, nc = c + dc;
              if (nr >= 0 && nr < H && nc >= 0 && nc < W && g[nr][nc] === 'A') adjA++;
            }
            if (adjA > 0) bSlots.push({ r, c, adjA });
          }
        }
        bSlots.sort((x, y) => y.adjA - x.adjA || Math.abs(x.r - H / 2) - Math.abs(y.r - H / 2));
        if (bSlots.length < nB) continue;
        for (let i = 0; i < nB; i++) g[bSlots[i].r][bSlots[i].c] = 'B';
        const tg = trimGrid(g);
        if (!fitsBounds(tg, maxR, maxC)) continue;
        const ev = evaluateGrid(tg, 'cross');
        if (ev.countA === nA && ev.countB === nB && ev.buried === 0 && ev.totalRolls > bestSc) {
          bestSc = ev.totalRolls;
          best = tg;
        }
      }
    }
  }
  return best;
}

/**
 * 构造模板 2：3 行规整长条（适配最大行=3，例如 4橙+6白 -> 3×5 判定32次，1浅蓝+7白 -> 3×3 七围一14次！）
 */
function buildCrossStrip3(nA, nB) {
  if (nA <= 0 || nB <= 0) return null;

  // 特例：1 株稀有配多株常见 -> 经典七围一（3×3 留 1 角）
  if (nA === 1 && nB <= 7) {
    const g = Array.from({ length: 3 }, () => Array(3).fill(null));
    g[1][1] = 'A';
    const ring = [[0, 1], [1, 0], [1, 2], [2, 1], [0, 0], [0, 2], [2, 0]];
    for (let i = 0; i < nB; i++) {
      const [r, c] = ring[i];
      g[r][c] = 'B';
    }
    return trimGrid(g);
  }

  // 模式 3A：3 行 B-夹心条（顶底两行放 B，中行按 A · A · 或 A A · 放 A）
  const candidates = [];

  // 3A-1：中行隔空放 A（每株 A 上3+下3=6个B，且自带2空！）
  {
    const cols = Math.max(nA * 2 - 1, Math.ceil(nB / 2));
    const g = Array.from({ length: 3 }, () => Array(cols).fill(null));
    let rA = nA, rB = nB;
    for (let c = 0; c < cols && rA > 0; c += 2) {
      g[1][c] = 'A'; rA--;
    }
    for (let c = 0; c < cols && rB > 0; c++) {
      if (rB > 0) { g[0][c] = 'B'; rB--; }
      if (rB > 0) { g[2][c] = 'B'; rB--; }
    }
    // 剩余 B 填中行空位（但保留每株 A 至少 1 空：即不填紧挨两端全满的位置）
    if (rB > 0) {
      for (let c = 1; c < cols && rB > 0; c += 4) {
        g[1][c] = 'B'; rB--;
      }
    }
    if (rA === 0 && rB === 0) candidates.push(trimGrid(g));
  }

  // 3A-2：竖列 B 柱（类似参考图 4橙+6白 -> 3×5！B 占满 3 行竖列，A 占中间夹缝）
  {
    const bCols = Math.max(1, Math.floor(nB / 3));
    const cols = bCols * 2 + 1;
    const g = Array.from({ length: 3 }, () => Array(cols).fill(null));
    let rA = nA, rB = nB;
    for (let c = 1; c < cols && rB > 0; c += 2) {
      for (let r = 0; r < 3 && rB > 0; r++) {
        g[r][c] = 'B'; rB--;
      }
    }
    // 先把 A 放进中间行（Row 1）的偶数列（紧夹两侧 B 柱，每株接 6 个 B！）
    for (let c = 2; c < cols - 1 && rA > 0; c += 2) {
      g[1][c] = 'A'; rA--;
    }
    // 再放两端 Row 1
    if (rA > 0) { g[1][0] = 'A'; rA--; }
    if (rA > 0 && cols - 1 > 0) { g[1][cols - 1] = 'A'; rA--; }
    // 再放中间偶数列 Row 0（因为 Row 2 空着，A 不闷死！）
    for (let c = 2; c < cols - 1 && rA > 0; c += 2) {
      g[0][c] = 'A'; rA--;
    }
    if (rA > 0) { g[0][0] = 'A'; rA--; }
    if (rA > 0 && cols - 1 > 0) { g[0][cols - 1] = 'A'; rA--; }
    // 剩余 B 若还有，放最后补列
    if (rA === 0 && rB === 0) candidates.push(trimGrid(g));
  }

  // 3A-3：3 行 A/B 交替横条（适合 1:1 比例，A 在 Row 0/2，B 在 Row 1 隔洞）
  {
    const cols = Math.max(Math.ceil(nA / 2), nB + Math.floor(nB / 2));
    const g = Array.from({ length: 3 }, () => Array(cols).fill(null));
    let rA = nA, rB = nB;
    for (let c = 0; c < cols && rB > 0; c++) {
      if (c % 3 === 1) continue; // 留洞防闷死
      g[1][c] = 'B'; rB--;
    }
    for (let c = 0; c < cols && rA > 0; c++) {
      if (rA > 0) { g[0][c] = 'A'; rA--; }
      if (rA > 0) { g[2][c] = 'A'; rA--; }
    }
    if (rA === 0 && rB === 0) candidates.push(trimGrid(g));
  }

  let best = null, bestSc = -1;
  for (const cand of candidates) {
    const ev = evaluateGrid(cand, 'cross');
    if (ev.countA === nA && ev.countB === nB && ev.totalRolls > bestSc) {
      bestSc = ev.totalRolls;
      best = cand;
    }
  }
  return best;
}

/**
 * 构造模板 3：大面积 1:1 交替横条 + 3×3 中心单洞（5.25 次/株理论极限！）
 */
function buildCrossAlternatingHoles(nA, nB, maxR, maxC) {
  const total = nA + nB;
  const estCells = Math.ceil(total * 1.18);
  let best = null, bestSc = -1;

  const maxHAlt = maxR || Math.min(40, Math.max(Math.ceil(Math.sqrt(estCells)) + 4, maxC ? Math.ceil(estCells / Math.max(2, maxC - 1)) + 3 : 0));
  for (let H = 2; H <= maxHAlt; H++) {
    const W = Math.ceil(estCells / H) + 2;
    if (maxC && W > maxC) continue;
    const g = Array.from({ length: H }, () => Array(W).fill(null));
    let rA = nA, rB = nB;
    // 奇数行放 A，偶数行放 B，(r%3===1 && c%3===1) 留空洞
    for (let r = 0; r < H; r++) {
      const target = r % 2 === 0 ? 'B' : 'A';
      for (let c = 0; c < W; c++) {
        if (r % 3 === 1 && c % 3 === 1) continue;
        if (target === 'A' && rA > 0) { g[r][c] = 'A'; rA--; }
        else if (target === 'B' && rB > 0) { g[r][c] = 'B'; rB--; }
      }
    }
    if (rA === 0 && rB === 0) {
      const tg = trimGrid(g);
      if (fitsBounds(tg, maxR, maxC)) {
        const ev = evaluateGrid(tg, 'cross');
        if (ev.totalRolls > bestSc) {
          bestSc = ev.totalRolls;
          best = tg;
        }
      }
    }
  }
  return best;
}

/**
 * 构造模板 4：防串粉严格棋盘（A 永不与 A 在 8 邻域相撞！）
 */
function buildCrossStrictChecker(nA, nB, maxR, maxC) {
  // A 仅放 (r%2===0 && c%2===0) —— 相邻 A 的切比雪夫距离 >= 2，100% 零串粉！
  let best = null, bestSc = -1;
  const maxRows = maxR || Math.min(40, Math.max(Math.ceil(Math.sqrt((nA + nB) * 1.6)) + 3, maxC ? Math.ceil(((nA + nB) * 1.8) / Math.max(2, maxC)) + 3 : 0));
  for (let H = 2; H <= maxRows; H++) {
    const aRows = Math.ceil(H / 2);
    const aCols = Math.ceil(nA / aRows);
    const W = Math.max(aCols * 2 - 1, Math.ceil((nA + nB) / H) + 1);
    if (maxC && W > maxC) continue;

    const g = Array.from({ length: H }, () => Array(W).fill(null));
    let rA = nA, rB = nB;

    // 放 A 在 (偶数行, 偶数列)
    for (let r = 0; r < H && rA > 0; r += 2) {
      for (let c = 0; c < W && rA > 0; c += 2) {
        g[r][c] = 'A'; rA--;
      }
    }
    if (rA > 0) continue;

    // 优先把 B 放进能同时接触最多 A 的空位（(奇行,奇列) 接 4 个 A > (偶行,奇列)/(奇行,偶列) 接 2 个 A）
    // 但保留每株 A 至少 1 个空位（例如预留每个 A 右下方或上方留空）
    const bSlots = [];
    for (let r = 0; r < H; r++) {
      for (let c = 0; c < W; c++) {
        if (g[r][c]) continue;
        let adjA = 0;
        for (const [dr, dc] of DIRS8) {
          const nr = r + dr, nc = c + dc;
          if (nr >= 0 && nr < H && nc >= 0 && nc < W && g[nr][nc] === 'A') adjA++;
        }
        bSlots.push({ r, c, adjA });
      }
    }
    bSlots.sort((x, y) => y.adjA - x.adjA);

    for (const s of bSlots) {
      if (rB <= 0) break;
      // 试放 B，检查是否会闷死任何周围的 A 或 B
      g[s.r][s.c] = 'B';
      const ev = evaluateGrid(g, 'cross_strict');
      if (ev.buried > 0) {
        g[s.r][s.c] = null;
      } else {
        rB--;
      }
    }
    // 若还有剩余 B，放入外围不闷死任何花的位置
    if (rB > 0) {
      for (const s of bSlots) {
        if (rB <= 0) break;
        if (!g[s.r][s.c]) { g[s.r][s.c] = 'B'; rB--; }
      }
    }
    if (rB > 0) continue;

    const tg = trimGrid(g);
    if (fitsBounds(tg, maxR, maxC)) {
      const ev = evaluateGrid(tg, 'cross_strict');
      if (ev.selfLeakRolls === 0 && ev.totalRolls > bestSc) {
        bestSc = ev.totalRolls;
        best = tg;
      }
    }
  }
  return best;
}

/**
 * 构造模板 5：纯同色自交（3×3 中心单洞 / A A A · 斜空带 / 2×K 双排 / 精准小阵）
 */
function buildSelfTemplates(nA, maxR, maxC) {
  const cands = [];
  if (nA <= 1) return cands;

  // 经典小规模精确最优阵
  if (nA === 20) {
    cands.push([
      [null, 'A', 'A', 'A', null],
      ['A',  'A', 'A', 'A', 'A'],
      ['A',  'A', null,'A', 'A'],
      ['A',  'A', 'A', 'A', 'A'],
      [null, 'A', 'A', 'A', null],
    ]);
  }
  if (nA === 40) {
    cands.push([
      [null, 'A', 'A', 'A', 'A', 'A', null],
      ['A',  'A', 'A', 'A', 'A', 'A', 'A'],
      ['A',  'A', 'A', null,'A', 'A', 'A'],
      ['A',  'A', null,null,null,'A', 'A'],
      ['A',  'A', 'A', null,'A', 'A', 'A'],
      ['A',  'A', 'A', 'A', 'A', 'A', 'A'],
      [null, 'A', 'A', 'A', 'A', 'A', null],
    ]);
  }

  // 模板 A：3×3 中心单洞平铺（7.00 次/株极限）
  const est = Math.ceil(nA * 1.15);
  const hLim = maxR ? Math.min(maxR, 40) : Math.min(40, Math.max(Math.ceil(Math.sqrt(est)) + 4, maxC ? Math.ceil(est / Math.max(2, maxC - 1)) + 3 : 0));
  for (let H = 2; H <= hLim; H++) {
    const W = Math.ceil(est / H) + 2;
    if (maxC && W > maxC) continue;
    const g = Array.from({ length: H }, () => Array(W).fill(null));
    let rem = nA;
    for (let r = 0; r < H && rem > 0; r++) {
      for (let c = 0; c < W && rem > 0; c++) {
        if (r % 3 === 1 && c % 3 === 1) continue;
        g[r][c] = 'A'; rem--;
      }
    }
    if (rem === 0) cands.push(trimGrid(g));
  }

  // 模板 B：A A A · 四周期斜空带（每株严格 >=2 空，防抢洞首选！）
  const est2 = Math.ceil(nA * 1.35);
  const hLim2 = maxR ? Math.min(maxR, 40) : Math.min(40, Math.max(Math.ceil(Math.sqrt(est2)) + 4, maxC ? Math.ceil(est2 / Math.max(2, maxC - 1)) + 3 : 0));
  for (let H = 2; H <= hLim2; H++) {
    const W = Math.ceil(est2 / H) + 2;
    if (maxC && W > maxC) continue;
    const g = Array.from({ length: H }, () => Array(W).fill(null));
    let rem = nA;
    for (let r = 0; r < H && rem > 0; r++) {
      for (let c = 0; c < W && rem > 0; c++) {
        if ((r + c) % 4 === 3) continue;
        g[r][c] = 'A'; rem--;
      }
    }
    if (rem === 0) cands.push(trimGrid(g));
  }

  // 模板 C：2×K 双排长条（适配 maxR=2）
  const cols2 = Math.ceil(nA / 2);
  if (!maxC || cols2 <= maxC) {
    const g2 = Array.from({ length: 2 }, () => Array(cols2).fill(null));
    let rem = nA;
    for (let c = 0; c < cols2 && rem > 0; c++) {
      if (rem > 0) { g2[0][c] = 'A'; rem--; }
      if (rem > 0) { g2[1][c] = 'A'; rem--; }
    }
    cands.push(trimGrid(g2));
  }

  return cands;
}

/**
 * 增量式快速模拟退火求解器（O(1) 局部邻居更新，毫秒级寻优！）
 */
function runFastSA(H, W, nA, nB, mode, optStyle, trials, steps, seed) {
  const N = H * W;
  if (nA + nB > N) return null;
  const rng = mulberry32(seed);

  // 预计算每个格子的 8 邻域索引及是否贴外边界
  const nbs = new Array(N);
  const onBorder = new Uint8Array(N);
  for (let r = 0; r < H; r++) {
    for (let c = 0; c < W; c++) {
      const idx = r * W + c;
      const list = [];
      let b = 0;
      for (const [dr, dc] of DIRS8) {
        const nr = r + dr, nc = c + dc;
        if (nr >= 0 && nr < H && nc >= 0 && nc < W) {
          list.push(nr * W + nc);
        } else {
          b = 1;
        }
      }
      nbs[idx] = list;
      onBorder[idx] = b;
    }
  }

  const strictMode = mode === 'cross_strict';
  const selfMode = mode === 'self';
  const neatBias = optStyle === 'neat';

  function cellScore(g, idx) {
    const v = g[idx];
    if (v === 0) {
      if (!neatBias) return 0;
      let load = 0;
      const list = nbs[idx];
      for (let i = 0; i < list.length; i++) if (g[list[i]] !== 0) load++;
      return load >= 5 ? -((load - 4) * (load - 4) * 10 + 120) : 0;
    }
    let empties = onBorder[idx] ? 3 : 0; // 贴外边界至少保证有外空
    let partners = 0;
    let sameA = 0;
    const list = nbs[idx];
    for (let i = 0; i < list.length; i++) {
      const nv = g[list[i]];
      if (nv === 0) empties++;
      else if (selfMode) {
        if (nv === 1) partners++;
      } else {
        if (nv !== v) partners++;
        if (v === 1 && nv === 1) sameA++;
      }
    }
    if (empties === 0) return -35; // 严惩闷死
    let sc = partners * 100;
    if (strictMode && v === 1 && sameA > 0) sc -= sameA * 5000;
    if (neatBias && empties === 1) sc -= 80;
    return sc;
  }

  let bestObj = -1e12;
  const bestRawG = new Uint8Array(N);
  let hasBest = false;
  const seen = new Int32Array(N);
  const aff = new Int32Array(24);
  let stamp = 1;

  function evalDeltaMove(g, a, b) {
    stamp++;
    let affLen = 0;
    seen[a] = stamp; aff[affLen++] = a;
    if (seen[b] !== stamp) { seen[b] = stamp; aff[affLen++] = b; }
    const na = nbs[a];
    for (let i = 0; i < na.length; i++) {
      const x = na[i];
      if (seen[x] !== stamp) { seen[x] = stamp; aff[affLen++] = x; }
    }
    const nb = nbs[b];
    for (let i = 0; i < nb.length; i++) {
      const x = nb[i];
      if (seen[x] !== stamp) { seen[x] = stamp; aff[affLen++] = x; }
    }
    let oldS = 0;
    for (let i = 0; i < affLen; i++) oldS += cellScore(g, aff[i]);
    const va = g[a], vb = g[b];
    g[a] = vb; g[b] = va;
    let newS = 0;
    for (let i = 0; i < affLen; i++) newS += cellScore(g, aff[i]);
    g[a] = va; g[b] = vb;
    return newS - oldS;
  }

  for (let tr = 0; tr < trials; tr++) {
    const g = new Uint8Array(N);
    // 随机洗牌初始化
    const perm = Array.from({ length: N }, (_, i) => i);
    for (let i = N - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = perm[i]; perm[i] = perm[j]; perm[j] = tmp;
    }
    const posA = perm.slice(0, nA);
    const posB = perm.slice(nA, nA + nB);
    const posE = perm.slice(nA + nB);
    for (let i = 0; i < nA; i++) g[posA[i]] = 1;
    for (let i = 0; i < nB; i++) g[posB[i]] = 2;

    let curObj = 0;
    for (let i = 0; i < N; i++) curObj += cellScore(g, i);

    if (curObj > bestObj) {
      bestObj = curObj;
      bestRawG.set(g);
      hasBest = true;
    }

    const hasEmpty = posE.length > 0;
    const canSwapAB = !selfMode && nA > 0 && nB > 0;

    for (let st = 0; st < steps; st++) {
      const progress = st / steps;
      const T = 260 * Math.pow(1 - progress, 1.5) + 1.5;

      const doMove = hasEmpty && (!canSwapAB || rng() < 0.65);
      if (doMove) {
        const pickA = selfMode || rng() < (nA / (nA + nB));
        const arr = pickA ? posA : posB;
        const ai = Math.floor(rng() * arr.length);
        const ei = Math.floor(rng() * posE.length);
        const a = arr[ai], b = posE[ei];

        const delta = evalDeltaMove(g, a, b);
        if (delta >= 0 || rng() < Math.exp(delta / T)) {
          g[b] = g[a]; g[a] = 0;
          curObj += delta;
          arr[ai] = b;
          posE[ei] = a;
          if (curObj > bestObj) {
            bestObj = curObj;
            bestRawG.set(g);
            hasBest = true;
          }
        }
      } else if (canSwapAB) {
        const ai = Math.floor(rng() * nA);
        const bi = Math.floor(rng() * nB);
        const a = posA[ai], b = posB[bi];

        const delta = evalDeltaMove(g, a, b);
        if (delta >= 0 || rng() < Math.exp(delta / T)) {
          g[a] = 2; g[b] = 1;
          curObj += delta;
          posA[ai] = b;
          posB[bi] = a;
          if (curObj > bestObj) {
            bestObj = curObj;
            bestRawG.set(g);
            hasBest = true;
          }
        }
      }
    }
  }

  if (!hasBest) return null;

  // 仅对全局最优解做一次确定性局部贪心爬山精炼（零内存分配、极快且消除未收敛抖动）
  const g = bestRawG;
  const pA = [], pB = [], pE = [];
  for (let i = 0; i < N; i++) {
    if (g[i] === 1) pA.push(i);
    else if (g[i] === 2) pB.push(i);
    else pE.push(i);
  }
  const canSwapAB = !selfMode && pA.length > 0 && pB.length > 0;
  for (let pass = 0; pass < 3; pass++) {
    let improved = false;
    if (pE.length > 0) {
      for (let ai = 0; ai < pA.length; ai++) {
        for (let ei = 0; ei < pE.length; ei++) {
          const d = evalDeltaMove(g, pA[ai], pE[ei]);
          if (d > 0) {
            const a = pA[ai], b = pE[ei];
            g[b] = 1; g[a] = 0;
            pA[ai] = b; pE[ei] = a;
            improved = true;
          }
        }
      }
      for (let bi = 0; bi < pB.length; bi++) {
        for (let ei = 0; ei < pE.length; ei++) {
          const d = evalDeltaMove(g, pB[bi], pE[ei]);
          if (d > 0) {
            const a = pB[bi], b = pE[ei];
            g[b] = 2; g[a] = 0;
            pB[bi] = b; pE[ei] = a;
            improved = true;
          }
        }
      }
    }
    if (canSwapAB) {
      for (let ai = 0; ai < pA.length; ai++) {
        for (let bi = 0; bi < pB.length; bi++) {
          const d = evalDeltaMove(g, pA[ai], pB[bi]);
          if (d > 0) {
            const a = pA[ai], b = pB[bi];
            g[a] = 2; g[b] = 1;
            pA[ai] = b; pB[bi] = a;
            improved = true;
          }
        }
      }
    }
    if (!improved) break;
  }

  const mat = Array.from({ length: H }, (_, r) =>
    Array.from({ length: W }, (_, c) => {
      const v = g[r * W + c];
      return v === 1 ? 'A' : (v === 2 ? 'B' : null);
    })
  );
  return trimGrid(mat);
}

/**
 * 检测布局中的「隔断」（整行/整列全空白带），沿隔断把网格自动切成多个独立花圃片。
 * 隔断两侧的花互不相邻（8 邻域被整行/整列空白完全隔开），因此分片前后判定数严格守恒。
 * 无隔断时返回 null —— 调用方维持单片，不改变任何既有行为。
 * @returns {Array<{grid, eval, nA, nB, tag}>|null} 切出的片（>=2），或 null
 */
function splitGridByGaps(grid, mode, tag) {
  if (!grid || grid.length < 2) return null;
  const H = grid.length;
  const W = grid[0].length;
  if (!W) return null;

  // 1) 按整行空白带切成若干「行带」
  const rowBands = [];
  let rs = 0;
  for (let r = 0; r < H; r++) {
    if (grid[r].every(v => !v)) {
      if (r > rs) rowBands.push([rs, r]);
      rs = r + 1;
    }
  }
  if (rs < H) rowBands.push([rs, H]);

  // 2) 每个行带内再按整列空白带切分（列是否在带内全空，需按该行带单独判断）
  const pieces = [];
  for (const [r0, r1] of rowBands) {
    const band = grid.slice(r0, r1);
    const colBands = [];
    let cs = 0;
    for (let c = 0; c < W; c++) {
      if (band.every(row => !row[c])) {
        if (c > cs) colBands.push([cs, c]);
        cs = c + 1;
      }
    }
    if (cs < W) colBands.push([cs, W]);
    for (const [c0, c1] of colBands) {
      const sub = trimGrid(band.map(row => row.slice(c0, c1)));
      if (!sub || !sub.length) continue;
      const ev = evaluateGrid(sub, mode);
      if (!ev || (ev.countA + ev.countB) === 0) continue;
      pieces.push({
        grid: sub,
        eval: ev,
        nA: ev.countA,
        nB: ev.countB,
        tag: tag || 'gap_split',
      });
    }
  }
  return pieces.length >= 2 ? pieces : null;
}

/**
 * 求解单个花区的最优阵型（融合构造模板 + 模拟退火，严格遵守 maxR × maxC 限制）
 */
function solveZone({ nA, nB, mode, maxR = null, maxC = null, optStyle = 'max', allowRotate = true }) {
  // 融合择优：完全采用 dongwanzhi 站点原始求解器（预设表 + 严格补齐 + 7 包 1 岛式升级 + dead/zero 口径）。
  // 站点没有「严格防串粉」维度；cross_strict 仍交由自有实现处理，其余一律委托站点。
  // 站点未加载时回退到下面的自有求解，保证离线/CLI 不崩。
  if (optStyle === 'fusion' && mode !== 'cross_strict') {
    const dwz = getDwzSolver();
    if (dwz) {
      const dwzOpts = { maxR: maxR || 0, maxC: maxC || 0 };
      const res = mode === 'self' ? dwz.solveSelf(nA, dwzOpts) : dwz.solveCross(nA, nB, dwzOpts);
      if (res && res.grid && res.grid.length) {
        return {
          grid: res.grid,
          eval: evaluateGrid(res.grid, mode),
          tag: res.isIslandUpgrade ? 'dwz_island' : (mode === 'self' ? 'dwz_self' : 'dwz_cross'),
          dwzScore: res.score,
        };
      }
    }
  }

  // 归一化：异色模式下若未开启防串粉且 nA > nB，先交换求解再换回，保证 A 总是较少的一方
  let swapped = false;
  let a = nA, b = nB;
  if (mode === 'cross' && a > b) {
    swapped = true;
    [a, b] = [b, a];
  }
  const total = mode === 'self' ? a : (a + b);
  if (total === 0 || (mode === 'self' && a < 2) || (mode !== 'self' && (a < 1 || b < 1))) {
    return null;
  }

  // 自交 + 规整防抢洞/融合择优：固定采用 2×K 双排长条（dongwanzhi 在所有模式对自交都固定双排长条）
  if (mode === 'self' && (optStyle === 'neat' || optStyle === 'fusion')) {
    const cols2 = Math.ceil(a / 2);
    const g2 = Array.from({ length: 2 }, () => Array(cols2).fill(null));
    let rem = a;
    for (let c = 0; c < cols2 && rem > 0; c++) {
      if (rem > 0) { g2[0][c] = 'A'; rem--; }
      if (rem > 0) { g2[1][c] = 'A'; rem--; }
    }
    const strip = trimGrid(g2);
    if (fitsBounds(strip, maxR, maxC)) {
      return { grid: strip, eval: evaluateGrid(strip, mode), tag: 'tpl_self' };
    }
    if (allowRotate) {
      const rot = rotateGrid90(strip);
      if (fitsBounds(rot, maxR, maxC)) {
        return { grid: rot, eval: evaluateGrid(rot, mode), tag: 'tpl_self_rot' };
      }
    }
    return null;
  }

  const candidates = [];
  const pushCand = (g, tag) => {
    if (!g || !g.length) return;
    if (fitsBounds(g, maxR, maxC)) candidates.push({ grid: g, tag });
    if (allowRotate) {
      const rg = rotateGrid90(g);
      if (fitsBounds(rg, maxR, maxC)) candidates.push({ grid: rg, tag: tag + '_rot' });
    }
  };

  // 1. 先生成全部高速构造模板
  if (mode === 'self') {
    for (const g of buildSelfTemplates(a, maxR, maxC)) pushCand(g, 'tpl_self');
    if (allowRotate && (maxR || maxC)) {
      for (const g of buildSelfTemplates(a, maxC, maxR)) pushCand(g, 'tpl_self_r');
    }
  } else if (mode === 'cross_strict') {
    pushCand(buildCrossStrictChecker(a, b, maxR, maxC), 'tpl_strict');
    if (allowRotate && (maxR || maxC)) {
      pushCand(buildCrossStrictChecker(a, b, maxC, maxR), 'tpl_strict_r');
    }
  } else {
    for (const g of buildCrossSevenRings(a, b)) pushCand(g, 'tpl_seven');
    pushCand(buildCrossStackedStrips(a, b, maxR, maxC), 'tpl_stacked');
    if (allowRotate && (maxR || maxC)) {
      pushCand(buildCrossStackedStrips(a, b, maxC, maxR), 'tpl_stacked_r');
    }
    pushCand(buildCrossStrip4(a, b), 'tpl_strip4');
    pushCand(buildCrossStrip3(a, b), 'tpl_strip3');
    pushCand(buildCrossAlternatingHoles(a, b, maxR, maxC), 'tpl_alt');
  }

  // 2. 在非超大花田时运行快速确定性 SA 精炼（探索正方形/紧凑矩形的更高极限，如 11+26 的 7×7=132 次！）
  if (total <= 75) {
    const boxes = [];
    const targetArea = Math.ceil(total * (mode === 'cross_strict' ? 1.45 : 1.28));
    const sq = Math.max(2, Math.round(Math.sqrt(targetArea)));
    const candidateH = new Set([sq, sq - 1, sq + 1, 3, 4, 5, 6, 7]);
    if (maxR) candidateH.add(maxR);
    if (maxC) {
      const hFromC = Math.max(2, Math.ceil(targetArea / maxC));
      candidateH.add(hFromC);
      candidateH.add(hFromC + 1);
      candidateH.add(hFromC + 2);
    }

    for (const h0 of candidateH) {
      if (h0 < 2) continue;
      if (maxR && h0 > maxR) continue;
      const w0 = Math.max(2, Math.ceil(targetArea / h0));
      if (maxC && w0 > maxC) {
        if (h0 * maxC >= total + 1) boxes.push([h0, maxC]);
      } else {
        boxes.push([h0, w0]);
      }
    }

    // 控制总耗时在 ~25ms 内
    const uniqBoxes = [];
    const seenBox = new Set();
    for (const [h, w] of boxes) {
      const key = `${h}x${w}`;
      if (!seenBox.has(key) && h * w >= total + 1 && h * w <= Math.max(total * 2.2, total + 14)) {
        seenBox.add(key);
        uniqBoxes.push([h, w]);
      }
    }
    const maxBoxes = optStyle === 'neat' ? 2 : 5;
    const trials = total <= 30 ? 8 : (total <= 50 ? 6 : 4);
    const steps = total <= 30 ? 2200 : (total <= 50 ? 2800 : 2200);

    // 优先尝试最接近正方形和贴合限界的盒子
    uniqBoxes.sort((x, y) => Math.abs(x[0] - x[1]) - Math.abs(y[0] - y[1]));
    for (const [h, w] of uniqBoxes.slice(0, maxBoxes)) {
      const seed = a * 1009 + b * 9173 + h * 37 + w * 13 + (optStyle === 'neat' ? 7 : 0);
      const saStyle = optStyle === 'fusion' ? 'max' : optStyle;
      const sg = runFastSA(h, w, a, mode === 'self' ? 0 : b, mode, saStyle, trials, steps, seed);
      if (sg) pushCand(sg, 'sa');
    }
    // 极限判定 / 融合择优 模式严格包含规整防抢洞的 SA 候选池（融合保留两档候选以便择优）
    if (optStyle === 'max' || optStyle === 'fusion') {
      for (const [h, w] of uniqBoxes.slice(0, 2)) {
        const seedNeat = a * 1009 + b * 9173 + h * 37 + w * 13 + 7;
        const sgNeat = runFastSA(h, w, a, mode === 'self' ? 0 : b, mode, 'neat', trials, steps, seedNeat);
        if (sgNeat) pushCand(sgNeat, 'sa_neat');
      }
    }
  }

  if (candidates.length === 0) {
    // 兜底：若尺寸受限（含单边限制或极小方框），直接按限界框求解
    let fbH = maxR, fbW = maxC;
    if (fbH && !fbW) fbW = Math.max(2, Math.ceil((total + 4) / fbH));
    else if (!fbH && fbW) fbH = Math.max(2, Math.ceil((total + 4) / fbW));
    if (fbH && fbW && fbH * fbW >= total) {
      const sg = runFastSA(fbH, fbW, a, mode === 'self' ? 0 : b, mode, optStyle, 6, 2200, a * 31 + b * 17);
      if (sg && fitsBounds(sg, maxR, maxC)) candidates.push({ grid: sg, tag: 'sa_tight' });
    }
  }
  if (candidates.length === 0) return null;

  // 3. 综合打分选出最优阵型
  function rankCandidate(cand) {
    const ev = evaluateGrid(cand.grid, mode);
    if (ev.countA !== a || (mode !== 'self' && ev.countB !== b)) return -1e15;
    if (optStyle === 'neat') {
      const { hotHoleCount, holeStress } = holeRiskStats(ev.holeLoad);
      let score = ev.totalRolls * 1000;
      if (mode === 'cross_strict') score -= ev.selfLeakRolls * 50000;
      score -= ev.buried * 300;
      // 规整防抢洞模式（强化版）：大幅提高高抢洞拥挤度、单空地花株与规整模板的权重
      if (cand.tag.startsWith('tpl_')) score += TEMPLATE_BONUS_NEAT;
      score -= ev.singleEmptyCount * 800;
      score -= ev.maxHoleLoad * 900;
      score -= hotHoleCount * 1200;
      score -= holeStress * 100;
      if (ev.W >= ev.H) score += 20;
      return score;
    } else if (optStyle === 'fusion') {
      // 融合择优：判定数为第一目标（dongwanzhi 的严格统计口径），
      // 叠加 dead(闷死) / zero(存活但无搭档) 双惩罚 + 中等强度防抢洞，
      // 权重介于 max 与 neat 之间，追求「高判定且尽量不闷死/不抢洞」。
      const { hotHoleCount, holeStress } = holeRiskStats(ev.holeLoad);
      let zero = 0; // 存活但 8 邻域没有任何异色/同色搭档，对判定无贡献
      for (let r = 0; r < ev.H; r++) {
        for (let c = 0; c < ev.W; c++) {
          if (ev.cellEmpties[r][c] > 0 && ev.cellRolls[r][c] === 0) zero++;
        }
      }
      let score = ev.totalRolls * 100000;
      if (mode === 'cross_strict') score -= ev.selfLeakRolls * 5000000;
      score -= ev.buried * 9000;      // dead × 20%（折算到 1e5 判定单位）
      score -= zero * 2500;           // zero × 2.5%
      if (cand.tag.startsWith('tpl_') || cand.tag.startsWith('fusion_')) score += TEMPLATE_BONUS_MAX * 0.6;
      score -= ev.singleEmptyCount * 700;
      score -= ev.maxHoleLoad * 900;
      score -= hotHoleCount * 1400;
      score -= holeStress * 120;
      score -= ev.H * ev.W * 2;
      if (ev.W >= ev.H) score += 20;
      return score;
    } else {
      // 极限判定模式：严格以 totalRolls 为第一目标（防串粉模式下先保 0 串粉），次要指标绝不反超判定数
      let score = ev.totalRolls * 100000;
      if (mode === 'cross_strict') score -= ev.selfLeakRolls * 5000000;
      score -= ev.buried * 300;
      if (cand.tag.startsWith('tpl_')) score += TEMPLATE_BONUS_MAX;
      score -= ev.H * ev.W * 2;
      score -= ev.maxHoleLoad * 15;
      if (ev.W >= ev.H) score += 20;
      return score;
    }
  }

  let bestCand = null;
  let bestScore = -1e18;
  for (const cand of candidates) {
    const sc = rankCandidate(cand);
    if (sc > bestScore) {
      bestScore = sc;
      bestCand = cand;
    }
  }

  let finalGrid = bestCand.grid;
  if (swapped) {
    finalGrid = finalGrid.map(row => row.map(v => (v === 'A' ? 'B' : (v === 'B' ? 'A' : null))));
  }
  const evalRes = evaluateGrid(finalGrid, mode);
  return {
    grid: finalGrid,
    eval: evalRes,
    tag: bestCand.tag,
  };
}

/**
 * 估算单株稀有花 A 配多少株常见花 B 时的理论判定上限（用于多阶共享亲本的边际收益分配）
 */
function estCrossRolls(nA, nB) {
  if (nA <= 0 || nB <= 0) return 0;
  // nA = 固定配对花数量, nB = 正在分配的共享花数量
  if (nA === 1) return Math.min(7, nB) * 2;
  if (nA === 2) {
    // 2株稀花配8株白即达24次(双排夹心零废花)，多余白花优先让给其他区避免出现0判定废花
    if (nB <= 4) return nB * 4;
    return Math.min(24, 16 + (nB - 4) * 2);
  }
  const satB = Math.ceil(nA * 2.8) + 4;
  const effB = Math.min(nB, satB);
  const cap = Math.min(nA * 13.5, effB * 13.5);
  return cap * (1 - Math.exp(-effB / (nA * 1.05)));
}

/**
 * 计算单片 patchR × patchC 在 0 闷死前提下的推荐最大装花量
 */
function calcPatchCapacity(patchR, patchC, mode, optStyle = 'max') {
  const area = patchR * patchC;
  // 自交 + 规整防抢洞/融合择优：固定 2×K 双排长条，每片最多能放 2 × max(R,C) 株
  if (mode === 'self' && (optStyle === 'neat' || optStyle === 'fusion') && patchR >= 2 && patchC >= 2) {
    return Math.max(2, 2 * Math.max(patchR, patchC));
  }
  if (patchR <= 2 || patchC <= 2) {
    return mode === 'cross_strict' ? Math.max(2, Math.floor(area * 0.85)) : area;
  }
  const inner = (patchR - 2) * (patchC - 2);
  if (mode === 'cross_strict') {
    return Math.max(2, area - Math.max(2, Math.ceil(inner * 0.5)));
  }
  // 例如 3×6 (area=18, inner=4) -> 16 株；6×6 (area=36, inner=16) -> 29 株
  return Math.max(2, area - Math.max(1, Math.ceil(inner / 2.2)));
}

/**
 * 将 (nA, nB) 按「前片优先塞满高判定 + 余量成末片」拆分到多片独立 patchR × patchC 花圃
 */
function solveZoneMultiPatch({ nA, nB, mode, patchR, patchC, customPatchCount = null, optStyle = 'max' }) {
  const isSelf = mode === 'self';
  const total = isSelf ? nA : (nA + nB);
  if (total === 0 || (isSelf && nA < 2) || (!isSelf && (nA < 1 || nB < 1))) return null;

  const cap = calcPatchCapacity(patchR, patchC, mode, optStyle);
  const maxValidPatches = isSelf ? Math.floor(nA / 2) : Math.min(nA, nB);
  const minPatches = Math.min(maxValidPatches, Math.max(1, Math.ceil(total / cap)));
  let numPatches = customPatchCount ? Math.max(minPatches, Math.min(maxValidPatches, customPatchCount)) : minPatches;
  if (numPatches < 1) numPatches = 1;

  // 生成每片的 (pA, pB) 分配：优先把前 numPatches-1 片塞满至目标容量，同时保证末片不落单（A>=1,B>=1 或 A>=2）
  const splits = [];
  if (numPatches === 1) {
    splits.push({ a: nA, b: isSelf ? 0 : nB });
  } else if (isSelf) {
    // 若用户未手动增大片数：前片塞满至 cap；若手动调大片数：尽量饱满均匀分布
    const targetPerPatch = customPatchCount && customPatchCount > minPatches
      ? Math.ceil(nA / numPatches)
      : cap;
    let rem = nA;
    for (let i = 0; i < numPatches; i++) {
      const leftPatches = numPatches - i - 1;
      const minReserve = leftPatches * 2;
      const take = i === numPatches - 1 ? rem : Math.max(2, Math.min(targetPerPatch, rem - minReserve));
      splits.push({ a: take, b: 0 });
      rem -= take;
    }
  } else {
    const targetTotal = customPatchCount && customPatchCount > minPatches
      ? Math.ceil(total / numPatches)
      : cap;
    let remA = nA, remB = nB;
    for (let i = 0; i < numPatches; i++) {
      const leftPatches = numPatches - i - 1;
      if (i === numPatches - 1) {
        splits.push({ a: remA, b: remB });
        break;
      }
      const maxTotalHere = Math.min(targetTotal, (remA + remB) - leftPatches * 2);
      const ratioA = remA / (remA + remB);
      let takeA = Math.round(maxTotalHere * ratioA);
      takeA = Math.max(1, Math.min(takeA, remA - leftPatches));
      let takeB = maxTotalHere - takeA;
      takeB = Math.max(1, Math.min(takeB, remB - leftPatches));
      // 补足到 maxTotalHere
      while (takeA + takeB < maxTotalHere) {
        if (remB - takeB > leftPatches && (takeB / (takeA || 1)) <= (nB / nA)) takeB++;
        else if (remA - takeA > leftPatches) takeA++;
        else if (remB - takeB > leftPatches) takeB++;
        else break;
      }
      splits.push({ a: takeA, b: takeB });
      remA -= takeA;
      remB -= takeB;
    }
  }

  // 逐片独立求解（严格限制在 patchR × patchC 内，允许内部旋转匹配）
  const patches = [];
  for (let i = 0; i < splits.length; i++) {
    const sp = splits[i];
    const solved = solveZone({
      nA: sp.a,
      nB: sp.b,
      mode,
      maxR: patchR,
      maxC: patchC,
      optStyle,
      allowRotate: true,
    });
    if (!solved) continue;
    patches.push({
      patchIdx: i,
      nA: sp.a,
      nB: sp.b,
      grid: solved.grid,
      eval: solved.eval,
      tag: solved.tag,
    });
  }

  return {
    patches,
    minPatches,
    maxValidPatches,
    numPatches: patches.length,
    cap,
  };
}

/**
 * 融合择优（dongwanzhi 规整布局）专用多片拆分。
 * 思路：保持站点原始规整阵型不动，只把总花数「均匀摊分」到 k 片——每片配比≈整体配比，
 * 逐片交给站点求解；站点在花数落在其单片容量内时 0 丢花且保持规整。
 * 从最小可行 k 向上搜索，找到第一个「所有片都不丢花」的方案即为最优拆分；
 * 余量（摊分余数）自然分散到前几片，不会堆积成失衡的末片。
 * 若用户指定片数 customPatchCount，则固定该片数摊分。
 */
function solveFusionMultiPatch({ nA, nB, mode, patchR, patchC, customPatchCount = null }) {
  const dwz = getDwzSolver();
  if (!dwz) return null;
  const isSelf = mode === 'self';
  const total = isSelf ? nA : (nA + nB);
  if (total === 0 || (isSelf && nA < 2) || (!isSelf && (nA < 1 || nB < 1))) return null;

  const minValid = isSelf ? 2 : 1;
  const maxValid = isSelf ? Math.floor(nA / 2) : Math.min(nA, nB);
  if (maxValid < minValid) return null;

  // 按比例把 (nA,nB) 摊分到 k 片：第 i 片取 floor(x*(i+1)/k)-floor(x*i/k)，余数自然摊到各片
  function spread(k) {
    if (isSelf) {
      const out = [];
      for (let i = 0; i < k; i++) {
        out.push(Math.floor(nA * (i + 1) / k) - Math.floor(nA * i / k));
      }
      return out.map(a => ({ a, b: 0 }));
    }
    const out = [];
    for (let i = 0; i < k; i++) {
      out.push({
        a: Math.floor(nA * (i + 1) / k) - Math.floor(nA * i / k),
        b: Math.floor(nB * (i + 1) / k) - Math.floor(nB * i / k),
      });
    }
    return out;
  }

  // 求解一组拆分：逐片交站点，要求每片 0 丢花；返回 patches 或 null
  function solveSpread(splits) {
    const patches = [];
    for (let i = 0; i < splits.length; i++) {
      const sp = splits[i];
      if (sp.a < minValid || (!isSelf && sp.b < 1)) return null;
      const res = isSelf
        ? dwz.solveSelf(sp.a, { maxR: patchR, maxC: patchC })
        : dwz.solveCross(sp.a, sp.b, { maxR: patchR, maxC: patchC });
      if (!res || !res.grid || !res.grid.length) return null;
      // 单片丢花 => 该拆分方案不成立（换更大 k 重试）
      if ((isSelf ? sp.a : sp.a + sp.b) > (isSelf ? res.usedA : res.usedA + res.usedB)) return null;
      const ev = evaluateGrid(res.grid, mode);
      patches.push({
        patchIdx: i,
        nA: isSelf ? sp.a : res.usedA,
        nB: isSelf ? 0 : res.usedB,
        grid: res.grid,
        eval: ev,
        tag: res.isIslandUpgrade ? 'dwz_island' : (isSelf ? 'dwz_self' : 'dwz_cross'),
      });
    }
    return patches;
  }

  // 若用户指定片数，固定它；否则从最小片数向上搜索最小不丢花方案
  let chosenK = null;
  let chosenPatches = null;
  if (customPatchCount && customPatchCount >= minValid && customPatchCount <= maxValid) {
    const patches = solveSpread(spread(customPatchCount));
    if (patches) { chosenK = customPatchCount; chosenPatches = patches; }
  }
  if (!chosenPatches) {
    // 从最小可行片数向上搜索，取第一个「所有片都不丢花」的方案即为最优拆分：
    // 铺的地块最少、余数已摊分到各片，且每片都保持站点规整布局。
    for (let k = minValid; k <= maxValid; k++) {
      const patches = solveSpread(spread(k));
      if (patches) { chosenK = k; chosenPatches = patches; break; }
    }
  }
  if (!chosenPatches) return null;

  return {
    patches: chosenPatches,
    minPatches: chosenK,        // 默认即最优拆分（最少不丢花片数）
    maxValidPatches: maxValid,  // 允许手动增加片数摊薄拥挤（底层会重新均匀摊分且保证不丢花）
    numPatches: chosenPatches.length,
    cap: Math.ceil(total / chosenK),
  };
}

/**
 * 纯自由模式选中模板后，把模板阵型按配比均匀拆成约 50 株/片的独立花圃模板。
 * 每片都重新走 solveZone，保留模板奖励与相同的偏好模式；每片边界按空地独立计算判定。
 */
function buildTemplateAutoSplitPatches({ nA, nB, mode, maxR = null, maxC = null, optStyle = 'max' }) {
  const isSelf = mode === 'self';
  const total = isSelf ? nA : (nA + nB);
  if (total <= TEMPLATE_FREE_AUTO_SPLIT_TARGET) return null;

  const maxValid = isSelf ? Math.floor(nA / 2) : Math.min(nA, nB);
  const numPatches = Math.min(maxValid, Math.ceil(total / TEMPLATE_FREE_AUTO_SPLIT_TARGET));
  if (numPatches < 2) return null;

  const splits = [];
  const bTotal = isSelf ? 0 : nB;
  const qA = Math.floor(nA / numPatches);
  const rA = nA % numPatches;
  const qB = Math.floor(bTotal / numPatches);
  const rB = bTotal % numPatches;
  for (let i = 0; i < numPatches; i++) {
    splits.push({
      a: qA + (i < rA ? 1 : 0),
      b: qB + (i < rB ? 1 : 0),
    });
  }

  const patches = [];
  for (let i = 0; i < splits.length; i++) {
    const sp = splits[i];
    if (isSelf && sp.a < 2) return null;
    if (!isSelf && (sp.a < 1 || sp.b < 1)) return null;
    const solved = solveZone({
      nA: sp.a,
      nB: isSelf ? 0 : sp.b,
      mode,
      maxR,
      maxC,
      optStyle,
      allowRotate: true,
    });
    if (!solved) return null;
    patches.push({
      patchIdx: i,
      nA: sp.a,
      nB: sp.b,
      grid: solved.grid,
      eval: solved.eval,
      tag: solved.tag,
      autoSplit: true,
    });
  }
  return patches;
}

/**
 * 数量刚好是若干组「7 包 1」时的精确模板分组：
 * 每组由 1 株中心花 + 周围 7 株搭档组成（3×3 角落留空，中心不闷死），
 * 组与组拆成独立花圃，互不抢洞、互不干扰。支持 (1,7) 与反过来 (7,1) 的配方配比。
 */
function buildExactTemplateUnitPatches({ nA, nB, mode }) {
  if (mode !== 'cross' && mode !== 'cross_strict') return null;
  if (nA <= 0 || nB <= 0) return null;

  let unitA = 0, unitB = 0, groups = 0, centerSym = null;
  if (nB === nA * 7) {
    unitA = 1; unitB = 7; groups = nA; centerSym = 'A';
  } else if (nA === nB * 7) {
    unitA = 7; unitB = 1; groups = nB; centerSym = 'B';
  } else {
    return null;
  }
  if (groups < 2) return null;

  // 3×3 七围一：中心放单株，周围 8 格中留一个角为空，其余 7 格放搭档。
  const template = Array.from({ length: 3 }, () => Array(3).fill(null));
  const partnerSym = centerSym === 'A' ? 'B' : 'A';
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      if (r === 0 && c === 0) continue; // 角落留空供出芽
      template[r][c] = (r === 1 && c === 1) ? centerSym : partnerSym;
    }
  }
  const probe = evaluateGrid(template, mode);
  if (probe.countA !== unitA || probe.countB !== unitB) return null;
  if (mode === 'cross_strict' && probe.selfLeakRolls > 0) return null;

  const patches = [];
  for (let i = 0; i < groups; i++) {
    const grid = template.map(row => row.slice());
    patches.push({
      patchIdx: i,
      nA: unitA,
      nB: unitB,
      grid,
      eval: evaluateGrid(grid, mode),
      tag: 'tpl_strip3',
      autoSplit: true,
    });
  }
  return patches;
}

/**
 * 图鉴支线异色配对：按较少一方数量 nSmall，计算另一方最多有效株数（每株小边花拉满 7 邻=14 次判定，再多纯溢出）
 */
function calcMaxUsefulCrossPartner(nSmall) {
  if (nSmall <= 0) return 0;
  if (nSmall === 4) return 18; // 5×5 对称阵仅需 18 株即可拉满 4×7×2 = 56 次理论上限
  if (nSmall <= 3) return 4 * nSmall + 3; // 1->7, 2->11, 3->15
  return Math.min(4 * nSmall + 3, Math.ceil(nSmall * 3.5) + 5);
}

/**
 * 清理支线花区中 0 异色邻花的纯溢出花株（绝不降低总判定，只省格提效）
 */
function pruneZeroPartnerCells(grid, mode, targetSymbol) {
  const otherSymbol = targetSymbol === 'A' ? 'B' : 'A';
  let cur = grid.map(row => row.slice());
  let removed = 0;
  const H = cur.length;
  const W = H > 0 ? cur[0].length : 0;
  for (let r = 0; r < H; r++) {
    for (let c = 0; c < W; c++) {
      if (cur[r][c] !== targetSymbol) continue;
      let hasPartner = false;
      for (const [dr, dc] of DIRS8) {
        const nr = r + dr, nc = c + dc;
        if (nr >= 0 && nr < H && nc >= 0 && nc < W && cur[nr][nc] === otherSymbol) {
          hasPartner = true;
          break;
        }
      }
      if (!hasPartner) {
        cur[r][c] = null;
        removed++;
      }
    }
  }
  if (removed > 0) cur = trimGrid(cur);
  return { grid: cur, removed, eval: evaluateGrid(cur, mode) };
}

/**
 * 精确评估「共用母本混排」网格的有向判定次数与明细指标
 * 网格值：null（空位）、'H'（共用母本，如白冰凌花）、'P0'/'P1'/...（各无串粉搭档花）
 * @param {Array<Array<string|null>>} grid
 * @param {Array<{sym:string, id:string, recipe:object}>} partnersMeta
 */
function evaluateMixedGrid(grid, partnersMeta) {
  const H = grid.length;
  const W = H > 0 ? grid[0].length : 0;
  const cellRolls = Array.from({ length: H }, () => Array(W).fill(0));
  const cellEmpties = Array.from({ length: H }, () => Array(W).fill(0));
  const cellBuried = Array.from({ length: H }, () => Array(W).fill(false));
  const holeLoad = Array.from({ length: H }, () => Array(W).fill(0));

  const symToIdx = {};
  const rollsByPartner = partnersMeta.map(() => 0);
  const countsBySym = { H: 0 };
  for (let i = 0; i < partnersMeta.length; i++) {
    symToIdx[partnersMeta[i].sym] = i;
    countsBySym[partnersMeta[i].sym] = 0;
  }

  let totalRolls = 0;
  let buried = 0;
  let maxHoleLoad = 0;
  let singleEmptyCount = 0;

  for (let r = 0; r < H; r++) {
    for (let c = 0; c < W; c++) {
      const v = grid[r][c];
      if (!v) {
        let load = 0;
        for (const [dr, dc] of DIRS8) {
          const nr = r + dr, nc = c + dc;
          if (nr >= 0 && nr < H && nc >= 0 && nc < W && grid[nr][nc]) load++;
        }
        holeLoad[r][c] = load;
        if (load > maxHoleLoad) maxHoleLoad = load;
        continue;
      }

      countsBySym[v] = (countsBySym[v] || 0) + 1;
      let empties = 0;
      let rollsHere = 0;

      for (const [dr, dc] of DIRS8) {
        const nr = r + dr, nc = c + dc;
        if (nr < 0 || nr >= H || nc < 0 || nc >= W) {
          empties++;
        } else {
          const nv = grid[nr][nc];
          if (!nv) {
            empties++;
          } else if (v === 'H' && nv !== 'H') {
            rollsHere++;
          } else if (v !== 'H' && nv === 'H') {
            rollsHere++;
          }
        }
      }

      cellEmpties[r][c] = empties;
      if (empties === 0) {
        cellBuried[r][c] = true;
        buried++;
      } else {
        if (empties === 1) singleEmptyCount++;
        cellRolls[r][c] = rollsHere;
        totalRolls += rollsHere;
        if (v === 'H') {
          for (const [dr, dc] of DIRS8) {
            const nr = r + dr, nc = c + dc;
            if (nr >= 0 && nr < H && nc >= 0 && nc < W) {
              const nv = grid[nr][nc];
              if (nv && nv !== 'H') {
                const idx = symToIdx[nv];
                if (idx !== undefined) rollsByPartner[idx]++;
              }
            }
          }
        } else {
          const idx = symToIdx[v];
          if (idx !== undefined) rollsByPartner[idx] += rollsHere;
        }
      }
    }
  }

  const rollsByTier = { B: 0, A: 0, S: 0 };
  for (let i = 0; i < partnersMeta.length; i++) {
    const t = partnersMeta[i].recipe.outTier;
    rollsByTier[t] = (rollsByTier[t] || 0) + rollsByPartner[i];
  }

  return {
    H,
    W,
    totalRolls,
    rollsByPartner,
    rollsByTier,
    countsBySym,
    countH: countsBySym.H || 0,
    buried,
    cellRolls,
    cellEmpties,
    cellBuried,
    holeLoad,
    maxHoleLoad,
    singleEmptyCount,
    selfLeakRolls: 0,
  };
}

/**
 * 判断某个花种是否存在可安全「共用母本混排」的星形配方组
 * 条件：同一母本花 H 同时与 >=2 种搭档花异色杂交，且搭档花之间在全花种配方表中无互交、无自交串粉
 */
function findMixableHubGroup(species, activeCandidates, counts, strictAntiLeak) {
  const crossRecipes = activeCandidates.filter(r => r.mode !== 'self' && (counts[r.a] || 0) > 0 && (counts[r.b] || 0) > 0);
  if (crossRecipes.length < 2) return null;

  // 构建全花种的非法邻接集合（防止搭档之间意外互交或自交）
  const pairConflict = new Set();
  const selfConflict = new Set();
  for (const r of species.recipes) {
    if (r.mode === 'self') selfConflict.add(r.a);
    else {
      pairConflict.add(`${r.a}|${r.b}`);
      pairConflict.add(`${r.b}|${r.a}`);
    }
    if (r.selfLeakOf) selfConflict.add(r.selfLeakOf);
  }

  const byHub = {};
  for (const r of crossRecipes) {
    if (!byHub[r.a]) byHub[r.a] = [];
    if (!byHub[r.b]) byHub[r.b] = [];
    byHub[r.a].push({ recipe: r, partnerId: r.b });
    byHub[r.b].push({ recipe: r, partnerId: r.a });
  }

  let bestGroup = null;
  for (const [hubId, list] of Object.entries(byHub)) {
    if (list.length < 2) continue;
    // 按优先级从高到低挑选互不冲突的搭档
    const sorted = list.slice().sort((x, y) => y.recipe.priority - x.recipe.priority);
    const chosen = [];
    for (const item of sorted) {
      if (strictAntiLeak && selfConflict.has(item.partnerId)) continue;
      let conflict = false;
      for (const ex of chosen) {
        if (ex.partnerId === item.partnerId || pairConflict.has(`${ex.partnerId}|${item.partnerId}`)) {
          conflict = true;
          break;
        }
      }
      if (!conflict) chosen.push(item);
    }
    if (chosen.length >= 2) {
      const score = chosen.length * 1000 + (counts[hubId] || 0) + chosen.reduce((s, x) => s + (counts[x.partnerId] || 0), 0);
      if (!bestGroup || score > bestGroup.score) {
        bestGroup = { hubId, items: chosen, score };
      }
    }
  }
  return bestGroup;
}

/**
 * 构造规整的「母本横条 + 搭档行」初始混排网格
 */
function buildStripedHubGrid(H, W, nHub, partners) {
  const grid = Array.from({ length: H }, () => Array(W).fill(null));
  const hubSlots = [];
  const partSlots = [];

  for (let r = 0; r < H; r++) {
    if (r % 2 === 0) {
      for (let c = 0; c < W; c++) hubSlots.push([r, c]);
    } else {
      // 优先中间列（可吃满上下 6 朵母本），其次边列，并留出周期空位防闷死
      const inner = [];
      const outer = [];
      for (let c = 0; c < W; c++) {
        // 每 3 列留 1 空（如 0,1,_,3,4,_ 或 _,1,2,_,4,_）
        const isGap = (W >= 4 && (c % 3 === 2));
        if (isGap) continue;
        if (c > 0 && c < W - 1) inner.push([r, c]);
        else outer.push([r, c]);
      }
      for (const p of inner) partSlots.push(p);
      for (const p of outer) partSlots.push(p);
    }
  }

  let remH = nHub;
  for (const [r, c] of hubSlots) {
    if (remH <= 0) break;
    grid[r][c] = 'H';
    remH--;
  }

  const partQueue = [];
  for (const p of partners) {
    for (let i = 0; i < p.count; i++) partQueue.push(p.sym);
  }
  let qi = 0;
  for (const [r, c] of partSlots) {
    if (qi >= partQueue.length) break;
    grid[r][c] = partQueue[qi++];
  }

  // 若仍有剩余母本或搭档，填入任意剩余空位
  for (let r = 0; r < H && (remH > 0 || qi < partQueue.length); r++) {
    for (let c = 0; c < W && (remH > 0 || qi < partQueue.length); c++) {
      if (grid[r][c] !== null) continue;
      if (remH > 0) { grid[r][c] = 'H'; remH--; }
      else if (qi < partQueue.length) { grid[r][c] = partQueue[qi++]; }
    }
  }
  return grid;
}

/**
 * 求解单个「共用母本混排」区域（支持自由尺寸、单边限定、或单片 maxR×maxC）
 */
function solveHubMixedZone({ nHub, partners, maxR = null, maxC = null, optStyle = 'max', allowRotate = true }) {
  const totalP = partners.reduce((s, p) => s + p.count, 0);
  const total = nHub + totalP;
  if (nHub <= 0 || totalP <= 0) return null;

  const weights = partners.map(p => {
    if (p.recipe.outTier === 'S') return 12;
    if (p.recipe.outTier === 'A') return 2.5;
    return p.recipe.optional ? 0.2 : 1.0;
  });

  // 编码：-1 = 空位, 0 = 母本 H, 1..K = 搭档 P0..P(K-1)
  const symToCode = { H: 0 };
  const codeToSym = ['H'];
  const codeWeight = new Float64Array(partners.length + 1);
  for (let i = 0; i < partners.length; i++) {
    symToCode[partners[i].sym] = i + 1;
    codeToSym.push(partners[i].sym);
    codeWeight[i + 1] = weights[i];
  }

  // 生成候选矩形尺寸 (H, W)
  const dims = [];
  const seenDim = new Set();
  const addDim = (h, w) => {
    if (h < 2 || w < 2) return;
    if (h * w < total) return;
    if (maxR && h > maxR) return;
    if (maxC && w > maxC) return;
    const k = `${h}x${w}`;
    if (!seenDim.has(k)) { seenDim.add(k); dims.push([h, w]); }
  };

  const minArea = Math.ceil(total * 1.18) + 2;
  if (maxR && maxC) {
    addDim(maxR, maxC);
    if (allowRotate && maxR !== maxC && maxC <= maxR) addDim(maxC, maxR);
  } else if (maxC && !maxR) {
    const baseH = Math.max(3, Math.ceil(minArea / maxC));
    for (let dh = 0; dh <= 2; dh++) addDim(baseH + dh, maxC);
  } else if (maxR && !maxC) {
    const baseW = Math.max(3, Math.ceil(minArea / maxR));
    for (let dw = 0; dw <= 2; dw++) addDim(maxR, baseW + dw);
  } else {
    const side = Math.max(3, Math.round(Math.sqrt(minArea)));
    const widths = new Set([side, side + 1, side + 2, Math.max(3, side - 1), 6, 8, 9, 10]);
    for (const w of widths) {
      if (w < 3 || w > Math.max(14, side + 4)) continue;
      const h = Math.max(3, Math.ceil(minArea / w));
      addDim(h % 2 === 0 ? h + 1 : h, w);
      addDim(h, w);
    }
  }
  if (!dims.length && maxR && maxC && maxR * maxC >= total) addDim(maxR, maxC);
  if (!dims.length) {
    const s = Math.ceil(Math.sqrt(total * 1.25)) + 1;
    dims.push([s, s]);
  }

  const isNeat = optStyle === 'neat';
  const seedBase = (nHub * 977 + totalP * 131 + (isNeat ? 7 : 31)) >>> 0;
  const selectedDims = dims.slice(0, 4);
  // 若维度数少（如固定 6×13），把预算集中给该维度多跑几轮重启以逼近全局最优
  const restarts = isNeat ? 2 : (selectedDims.length <= 2 ? 8 : 4);
  const saSteps = isNeat ? 10000 : (selectedDims.length <= 2 ? 45000 : 28000);

  let bestGrid = null;
  let bestScore = -1e18;

  for (let di = 0; di < selectedDims.length; di++) {
    const [H, W] = selectedDims[di];
    const N = H * W;
    const rand = mulberry32(seedBase + di * 7919);

    // 预计算每格的 8 邻域索引与界外空位数，避免内循环边界判断
    const nbs = new Int32Array(N * 8);
    const nbLen = new Uint8Array(N);
    const outEmpties = new Uint8Array(N);
    for (let r = 0; r < H; r++) {
      for (let c = 0; c < W; c++) {
        const idx = r * W + c;
        let len = 0;
        let oe = 0;
        for (let d = 0; d < 8; d++) {
          const nr = r + DIRS8[d][0], nc = c + DIRS8[d][1];
          if (nr < 0 || nr >= H || nc < 0 || nc >= W) oe++;
          else nbs[idx * 8 + (len++)] = nr * W + nc;
        }
        nbLen[idx] = len;
        outEmpties[idx] = oe;
      }
    }

    // 单格精确贡献（用于 O(1) 局部增量评估）
    const cellScore = (arr, idx) => {
      const v = arr[idx];
      const base = idx * 8;
      const len = nbLen[idx];
      if (v === -1) {
        if (!isNeat) return 0;
        let load = 0;
        for (let i = 0; i < len; i++) if (arr[nbs[base + i]] !== -1) load++;
        // 高拥挤空位阶梯重罚：5邻≈-1.2，6邻≈-4.0，7邻≈-8.4，8邻≈-14.4
        if (load < 5) return 0;
        const excess = load - 4;
        return -(excess * excess * 0.8 + excess * 0.4);
      }
      let empties = outEmpties[idx];
      if (v === 0) {
        let localW = 0;
        for (let i = 0; i < len; i++) {
          const nv = arr[nbs[base + i]];
          if (nv === -1) empties++;
          else if (nv > 0) localW += codeWeight[nv];
        }
        if (empties === 0) return -2500;
        return localW - (isNeat && empties === 1 ? 0.5 : 0);
      } else {
        let nH = 0;
        for (let i = 0; i < len; i++) {
          const nv = arr[nbs[base + i]];
          if (nv === -1) empties++;
          else if (nv === 0) nH++;
        }
        if (empties === 0) return -2500;
        return nH * codeWeight[v] - (isNeat && empties === 1 ? 0.5 : 0);
      }
    };

    const stamp = new Int32Array(N);
    let stampGen = 0;
    const affected = new Int32Array(20);

    for (let rs = 0; rs < restarts; rs++) {
      const arr = new Int8Array(N).fill(-1);
      if (rs < 2 || isNeat) {
        const seedGrid = buildStripedHubGrid(H, W, nHub, partners);
        for (let r = 0; r < H; r++) {
          for (let c = 0; c < W; c++) {
            const sym = seedGrid[r][c];
            arr[r * W + c] = sym ? symToCode[sym] : -1;
          }
        }
        if (rs === 1) {
          for (let k = 0; k < Math.min(16, total); k++) {
            const i = Math.floor(rand() * N), j = Math.floor(rand() * N);
            const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
          }
        }
      } else {
        // 随机重启，跳出条带局部最优以发掘全局极限布局
        let p = 0;
        for (let k = 0; k < nHub && p < N; k++) arr[p++] = 0;
        for (let pi = 0; pi < partners.length; pi++) {
          for (let k = 0; k < partners[pi].count && p < N; k++) arr[p++] = pi + 1;
        }
        for (let i = N - 1; i > 0; i--) {
          const j = Math.floor(rand() * (i + 1));
          const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
        }
      }

      let curScore = -N * 0.002;
      for (let i = 0; i < N; i++) curScore += cellScore(arr, i);

      let localBestScore = curScore;
      let localBestArr = arr.slice();

      for (let s = 0; s < saSteps; s++) {
        const i = Math.floor(rand() * N);
        const j = Math.floor(rand() * N);
        if (arr[i] === arr[j]) continue;

        stampGen++;
        let aLen = 0;
        stamp[i] = stampGen; affected[aLen++] = i;
        if (stamp[j] !== stampGen) { stamp[j] = stampGen; affected[aLen++] = j; }
        const bi = i * 8, li = nbLen[i];
        for (let k = 0; k < li; k++) {
          const nb = nbs[bi + k];
          if (stamp[nb] !== stampGen) { stamp[nb] = stampGen; affected[aLen++] = nb; }
        }
        const bj = j * 8, lj = nbLen[j];
        for (let k = 0; k < lj; k++) {
          const nb = nbs[bj + k];
          if (stamp[nb] !== stampGen) { stamp[nb] = stampGen; affected[aLen++] = nb; }
        }

        let before = 0;
        for (let k = 0; k < aLen; k++) before += cellScore(arr, affected[k]);

        const tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;

        let after = 0;
        for (let k = 0; k < aLen; k++) after += cellScore(arr, affected[k]);

        const diff = after - before;
        if (diff >= 0) {
          curScore += diff;
          if (curScore > localBestScore) {
            localBestScore = curScore;
            localBestArr = arr.slice();
          }
        } else {
          const temp = 18 * Math.pow(0.015 / 18, s / saSteps);
          if (rand() < Math.exp(diff / temp)) {
            curScore += diff;
          } else {
            arr[j] = arr[i]; arr[i] = tmp;
          }
        }
      }

      if (localBestScore > bestScore) {
        bestScore = localBestScore;
        bestGrid = Array.from({ length: H }, (_, r) =>
          Array.from({ length: W }, (_, c) => {
            const v = localBestArr[r * W + c];
            return v === -1 ? null : codeToSym[v];
          })
        );
      }
    }
  }

  if (!bestGrid) return null;
  const trimmed = trimGrid(bestGrid);
  const finalEval = evaluateMixedGrid(trimmed, partners);
  return {
    grid: trimmed,
    eval: finalEval,
    tag: optStyle === 'neat' ? '共用母本·规整混排' : (optStyle === 'fusion' ? '共用母本·融合混排' : '共用母本·极限混排'),
  };
}

/**
 * 为某个花种自动分配共享亲本（固定严格遵循 金 S > 紫 A > 蓝 B 高阶优先）并求解所有活跃花区
 * 支持 layoutMode = 'free'（纯自由最大期望）或 'patch'（单片 patchR × patchC 多片铺设）
 * 支持 mixSharedHub = true（将共用同一母本且无串粉冲突的多条异色配方合并混排）
 */
function planSpecies(species, rawCounts, options = {}) {
  const {
    layoutMode = 'free',       // 'free' | 'patch'
    patchR = 3,
    patchC = 6,
    customPatchCounts = {},    // { [recipeId]: number }
    optStyle = 'max',          // 'max' | 'neat' | 'fusion'
    includeOptional = false,
    strictAntiLeak = false,
    mixSharedHub = false,
  } = options;

  const counts = { ...rawCounts };
  const flowerMap = Object.fromEntries(species.flowers.map(f => [f.id, f]));

  let recipes = species.recipes
    .filter(r => !r.optional || includeOptional)
    .slice()
    .sort((x, y) => y.priority - x.priority);

  if (species.id === 'custom') {
    if ((counts.flowerB || 0) > 0) recipes = recipes.filter(r => r.mode !== 'self');
    else recipes = recipes.filter(r => r.mode === 'self');
  }

  const remaining = { ...counts };
  const activeCandidates = [];
  for (const r of recipes) {
    if (r.mode === 'self') activeCandidates.push(r);
    else if ((counts[r.a] || 0) > 0 && (counts[r.b] || 0) > 0) activeCandidates.push(r);
  }

  // 检测是否具备共用母本混排条件
  const mixGroup = findMixableHubGroup(species, activeCandidates, counts, strictAntiLeak);
  const canMixHub = !!mixGroup;

  const zones = [];
  const consumedRecipeIds = new Set();

  if (mixSharedHub && mixGroup) {
    const hubId = mixGroup.hubId;
    const hubFlower = flowerMap[hubId];
    const nHubTotal = remaining[hubId] || 0;
    const partnersMeta = mixGroup.items.map((it, idx) => ({
      sym: `P${idx}`,
      id: it.partnerId,
      flower: flowerMap[it.partnerId],
      recipe: it.recipe,
      count: remaining[it.partnerId] || 0,
    })).filter(p => p.count > 0);

    if (nHubTotal > 0 && partnersMeta.length >= 2) {
      const effR = (layoutMode === 'patch' && patchR && patchR >= 2) ? Math.floor(patchR) : null;
      const effC = (layoutMode === 'patch' && patchC && patchC >= 2) ? Math.floor(patchC) : null;

      // 多片拆片（仅当宽高同时指定且单块放不下时拆分）
      const totalAll = nHubTotal + partnersMeta.reduce((s, p) => s + p.count, 0);
      let patchSpecs = [];
      let minPatches = 1;
      let maxValidPatches = 1;

      if (layoutMode === 'patch' && effR && effC) {
        const cap = Math.max(2, Math.floor(effR * effC * 0.86));
        minPatches = Math.max(1, Math.ceil(totalAll / cap));
        maxValidPatches = Math.max(minPatches, Math.min(nHubTotal, partnersMeta.reduce((s, p) => s + p.count, 0), 12));
        const mixRid = `hub_mix_${hubId}`;
        const customCnt = customPatchCounts[mixRid];
        const numPatches = customCnt ? Math.max(minPatches, Math.min(maxValidPatches, customCnt)) : minPatches;

        let remH = nHubTotal;
        const remP = partnersMeta.map(p => p.count);
        for (let pi = 0; pi < numPatches; pi++) {
          const left = numPatches - pi - 1;
          if (left === 0) {
            patchSpecs.push({ nHub: remH, pCounts: remP.slice() });
            break;
          }
          const takeH = Math.max(1, Math.min(remH - left, Math.round(remH / (left + 1))));
          const takeP = remP.map(c => Math.round(c / (left + 1)));
          // 保证每片至少有 1 朵搭档
          if (takeP.reduce((a, b) => a + b, 0) === 0) {
            const nonZeroIdx = remP.findIndex(c => c > 0);
            if (nonZeroIdx >= 0) takeP[nonZeroIdx] = 1;
          }
          patchSpecs.push({ nHub: takeH, pCounts: takeP });
          remH -= takeH;
          for (let k = 0; k < remP.length; k++) remP[k] -= takeP[k];
        }
      } else {
        patchSpecs.push({ nHub: nHubTotal, pCounts: partnersMeta.map(p => p.count) });
      }

      const patches = [];
      for (let pi = 0; pi < patchSpecs.length; pi++) {
        const spec = patchSpecs[pi];
        const pList = partnersMeta.map((pm, idx) => ({ ...pm, count: spec.pCounts[idx] })).filter(p => p.count > 0);
        if (spec.nHub <= 0 || pList.length === 0) continue;
        const solved = solveHubMixedZone({
          nHub: spec.nHub,
          partners: partnersMeta.map((pm, idx) => ({ ...pm, count: spec.pCounts[idx] })),
          maxR: effR,
          maxC: effC,
          optStyle,
          allowRotate: true,
        });
        if (!solved) continue;
        patches.push({
          patchIdx: pi,
          nH: spec.nHub,
          partnerCounts: spec.pCounts,
          nA: spec.nHub,
          nB: spec.pCounts.reduce((a, b) => a + b, 0),
          grid: solved.grid,
          eval: solved.eval,
          tag: solved.tag,
        });
      }

      if (patches.length > 0) {
        const topRecipe = partnersMeta[0].recipe;
        const mixRecipe = {
          id: `hub_mix_${hubId}`,
          a: hubId,
          b: partnersMeta[0].id,
          outName: partnersMeta.map(p => p.recipe.outName.replace(species.name, '') || p.recipe.outName).join(' + '),
          outTier: topRecipe.outTier,
          outColor: topRecipe.outColor,
          mode: 'hub_mix',
          priority: topRecipe.priority + 10,
          note: `共用「${hubFlower.name}」同区混排：同一排母本同时向多阶无串粉搭档输出判定，效率远超拆区`,
          optional: partnersMeta.every(p => p.recipe.optional),
        };
        const zoneTotalRolls = patches.reduce((s, p) => s + p.eval.totalRolls, 0);
        const zoneBuried = patches.reduce((s, p) => s + p.eval.buried, 0);

        zones.push({
          recipe: mixRecipe,
          mode: 'hub_mix',
          isHubMix: true,
          hubFlower,
          partners: partnersMeta,
          flowerA: hubFlower,
          flowerB: partnersMeta[0].flower,
          nH: nHubTotal,
          nA: nHubTotal,
          nB: partnersMeta.reduce((s, p) => s + p.count, 0),
          patches,
          minPatches,
          maxValidPatches,
          totalRolls: zoneTotalRolls,
          totalBuried: zoneBuried,
          hasLeakRisk: false,
          trimmedInfo: null,
          grid: patches[0].grid,
          eval: patches[0].eval,
        });

        remaining[hubId] = 0;
        for (const p of partnersMeta) {
          remaining[p.id] = 0;
          consumedRecipeIds.add(p.recipe.id);
        }
      }
    }
  }

  const leftCandidates = activeCandidates.filter(r => !consumedRecipeIds.has(r.id));

  const alloc = {};
  for (const r of leftCandidates) alloc[r.id] = { a: 0, b: 0 };

  const sharedIds = new Set();
  const usageCount = {};
  for (const r of leftCandidates) {
    if (r.mode === 'self') usageCount[r.a] = (usageCount[r.a] || 0) + 1;
    else {
      usageCount[r.a] = (usageCount[r.a] || 0) + 1;
      usageCount[r.b] = (usageCount[r.b] || 0) + 1;
    }
  }
  for (const [fid, cnt] of Object.entries(usageCount)) {
    if (cnt > 1) sharedIds.add(fid);
  }

  for (const r of leftCandidates) {
    if (r.mode === 'self') {
      if (!sharedIds.has(r.a) && (remaining[r.a] || 0) >= 2) {
        alloc[r.id].a = remaining[r.a];
        remaining[r.a] = 0;
      }
    } else {
      if (!sharedIds.has(r.a) && (remaining[r.a] || 0) > 0) {
        alloc[r.id].a = remaining[r.a];
        remaining[r.a] = 0;
      }
      if (!sharedIds.has(r.b) && (remaining[r.b] || 0) > 0) {
        alloc[r.id].b = remaining[r.b];
        remaining[r.b] = 0;
      }
    }
  }

  for (const fid of sharedIds) {
    const fObj = flowerMap[fid];
    if (!fObj || fObj.tier === 'C') continue;
    const consumers = leftCandidates.filter(r => r.a === fid || r.b === fid);
    const crossConsumers = consumers.filter(r => r.mode !== 'self' && (alloc[r.id].b > 0 || (remaining[r.b === fid ? r.a : r.b] || 0) > 0));
    const selfConsumer = consumers.find(r => r.mode === 'self');
    if (crossConsumers.length > 0) {
      const cr = crossConsumers[0];
      const partnerId = cr.a === fid ? cr.b : cr.a;
      const partnerAvail = (cr.a === fid ? alloc[cr.id].b : alloc[cr.id].a) + (remaining[partnerId] || 0);
      const take = selfConsumer ? Math.min(remaining[fid], Math.max(partnerAvail, 1)) : remaining[fid];
      if (cr.a === fid) alloc[cr.id].a += take;
      else alloc[cr.id].b += take;
      remaining[fid] -= take;
    }
    if (selfConsumer && remaining[fid] >= 2) {
      alloc[selfConsumer.id].a += remaining[fid];
      remaining[fid] = 0;
    }
  }

  const tierWeight = (r) => {
    if (r.outTier === 'S') return 10000;
    if (r.outTier === 'A') return 300;
    if (r.outTier === 'B') return r.optional ? 1 : 20;
    return 1;
  };

  for (const fid of sharedIds) {
    let rem = remaining[fid] || 0;
    if (rem <= 0) continue;

    const consumers = leftCandidates.filter(r => {
      if (r.mode === 'self') return false;
      if (r.a !== fid && r.b !== fid) return false;
      const otherId = r.a === fid ? r.b : r.a;
      const otherCur = (r.a === fid ? alloc[r.id].b : alloc[r.id].a) + (remaining[otherId] || 0);
      return otherCur > 0;
    });

    while (rem > 0 && consumers.length > 0) {
      let bestR = null;
      let bestGain = -1;
      for (const r of consumers) {
        const isA = r.a === fid;
        const curSelf = isA ? alloc[r.id].a : alloc[r.id].b;
        const otherId = isA ? r.b : r.a;
        const curOther = (isA ? alloc[r.id].b : alloc[r.id].a) || Math.min(remaining[otherId] || 0, 100);
        if (curOther <= 0) continue;
        const marginal = estCrossRolls(curOther, curSelf + 1) - estCrossRolls(curOther, curSelf);
        if (marginal <= 0.05) continue;
        const score = marginal * tierWeight(r) + r.priority * 0.01;
        if (score > bestGain) { bestGain = score; bestR = r; }
      }
      if (!bestR) break;
      if (bestR.a === fid) alloc[bestR.id].a++;
      else alloc[bestR.id].b++;
      rem--;
    }
    remaining[fid] = rem;
  }

  for (const r of leftCandidates) {
    if (r.mode !== 'self') {
      if (alloc[r.id].a === 0 && (remaining[r.a] || 0) > 0 && alloc[r.id].b > 0) {
        alloc[r.id].a = remaining[r.a]; remaining[r.a] = 0;
      }
      if (alloc[r.id].b === 0 && (remaining[r.b] || 0) > 0 && alloc[r.id].a > 0) {
        alloc[r.id].b = remaining[r.b]; remaining[r.b] = 0;
      }
    }
  }

  for (const r of leftCandidates) {
    const al = alloc[r.id];
    const isSelf = r.mode === 'self';
    if (isSelf && al.a < 2) continue;
    if (!isSelf && (al.a < 1 || al.b < 1)) continue;

    let solveMode = isSelf ? 'self' : 'cross';
    let aKey = r.a, bKey = r.b;
    let nA = al.a, nB = isSelf ? 0 : al.b;

    const hasLeakRisk = !isSelf && r.selfLeakOf;
    if (hasLeakRisk && strictAntiLeak) {
      solveMode = 'cross_strict';
      if (r.selfLeakOf === r.b) {
        [aKey, bKey] = [bKey, aKey];
        [nA, nB] = [nB, nA];
      }
    }

    // 异色杂交最大有效配比 7:1（自有规则）。融合择优完全采用站点规则（含其严格补齐/容量表），
    // 不做本项目的 7:1 截断与后续剪枝，避免破坏站点求解结果。
    let trimMeta = null;
    if (!isSelf && optStyle !== 'fusion') {
      const aSmaller = nA <= nB;
      const nSmall = aSmaller ? nA : nB;
      const nLarge = aSmaller ? nB : nA;
      const capLarge = nSmall * 7;
      trimMeta = {
        aSmaller,
        nSmall,
        origLarge: nLarge,
        largeSym: aSmaller ? 'B' : 'A',
        smallKey: aSmaller ? aKey : bKey,
        largeKey: aSmaller ? bKey : aKey,
      };
      if (nLarge > capLarge) {
        if (aSmaller) nB = capLarge;
        else nA = capLarge;
      }
    }

    let patches = [];
    let minPatches = 1;
    let maxValidPatches = 1;
    let autoSplit = false;

    const effR = (layoutMode === 'patch' && patchR && patchR >= 2) ? Math.floor(patchR) : null;
    const effC = (layoutMode === 'patch' && patchC && patchC >= 2) ? Math.floor(patchC) : null;

    if (layoutMode === 'patch' && effR && effC) {
      // 规整防抢洞(fusion)：保留站点规整布局，均匀摊分到最小可行片数，余量再分配到各片
      // 其余偏好：沿用原「前片塞满 + 末片余量」拆分
      const mp = optStyle === 'fusion'
        ? solveFusionMultiPatch({
            nA,
            nB,
            mode: solveMode,
            patchR: effR,
            patchC: effC,
            customPatchCount: customPatchCounts[r.id] || null,
          })
        : solveZoneMultiPatch({
            nA,
            nB,
            mode: solveMode,
            patchR: effR,
            patchC: effC,
            customPatchCount: customPatchCounts[r.id] || null,
            optStyle,
          });
      if (!mp || !mp.patches.length) continue;
      patches = mp.patches;
      minPatches = mp.minPatches;
      maxValidPatches = mp.maxValidPatches;
      // fusion 逐片已按站点实际株数记账，重算总数（不再走后续自有 7:1 截断/剪枝）
      if (optStyle === 'fusion') {
        nA = patches.reduce((s, p) => s + p.nA, 0);
        nB = patches.reduce((s, p) => s + p.nB, 0);
      }
    } else {
      // 纯自由模式，或仅限定宽/仅限定高（另一维留空=不限），直接按单区最优求解！
      const solved = solveZone({
        nA,
        nB,
        mode: solveMode,
        maxR: effR,
        maxC: effC,
        optStyle,
        allowRotate: true,
      });
      if (!solved) continue;
      // 融合择优：站点解可能用少于输入的花（容量表截断 + 严格补齐），按网格实际株数记账
      if (optStyle === 'fusion') {
        nA = solved.eval.countA;
        nB = solved.eval.countB;
      }
      if (layoutMode === 'free' && optStyle !== 'fusion') {
        // 精确数量的「7 包 1」多组阵容：优先使用互相隔离的模板分组，即使单区 SA 判定相同
        const exactPatches = buildExactTemplateUnitPatches({
          nA,
          nB: isSelf ? 0 : nB,
          mode: solveMode,
        });
        if (exactPatches && exactPatches.length > 1) {
          patches = exactPatches;
          autoSplit = true;
          minPatches = patches.length;
          maxValidPatches = patches.length;
        } else if (solved.tag.startsWith('tpl_')) {
          const splitPatches = buildTemplateAutoSplitPatches({
            nA,
            nB,
            mode: solveMode,
            optStyle,
          });
          if (splitPatches && splitPatches.length > 1) {
            patches = splitPatches;
            autoSplit = true;
            minPatches = patches.length;
            maxValidPatches = patches.length;
          }
        }
      }
      if (!patches.length) {
        // 隔断自动分片：布局若被整行/整列空白带分成多个互不连通的块，切成独立花圃片。
        // 隔断两侧 8 邻域完全隔离，判定严格守恒；每片重新计分与花数，UI 按多片分别渲染。
        const gapPieces = splitGridByGaps(solved.grid, solveMode, solved.tag);
        if (gapPieces && gapPieces.length > 1) {
          patches = gapPieces.map((p, i) => ({ patchIdx: i, ...p }));
          autoSplit = true;
          minPatches = patches.length;
          maxValidPatches = patches.length;
          nA = patches.reduce((s, p) => s + p.nA, 0);
          nB = patches.reduce((s, p) => s + p.nB, 0);
        } else {
          patches = [{
            patchIdx: 0,
            nA,
            nB,
            grid: solved.grid,
            eval: solved.eval,
            tag: solved.tag,
          }];
        }
      }
    }

    // 清理 0 邻花后残留的无效花株（同样不强行种无判定花）
    let trimmedInfo = null;
    if (trimMeta) {
      for (const p of patches) {
        const pr = pruneZeroPartnerCells(p.grid, solveMode, trimMeta.largeSym);
        if (pr.removed > 0 && pr.grid.length > 0) {
          p.grid = pr.grid;
          p.eval = pr.eval;
          p.nA = pr.eval.countA;
          p.nB = pr.eval.countB;
        }
      }
      nA = patches.reduce((s, p) => s + p.nA, 0);
      nB = patches.reduce((s, p) => s + p.nB, 0);
      const usedLarge = trimMeta.aSmaller ? nB : nA;
      const trimmedCount = trimMeta.origLarge - usedLarge;
      if (trimmedCount > 0) {
        const smallName = flowerMap[trimMeta.smallKey].short;
        const largeName = flowerMap[trimMeta.largeKey].short;
        trimmedInfo = `异色杂交最高 7:1，按 ${trimMeta.nSmall} 朵${smallName}仅需 ${usedLarge} 朵${largeName}，已自动忽略 ${trimmedCount} 朵溢出花`;
      }
    }

    const zoneTotalRolls = patches.reduce((s, p) => s + p.eval.totalRolls, 0);
    const zoneBuried = patches.reduce((s, p) => s + p.eval.buried, 0);

    zones.push({
      recipe: r,
      mode: solveMode,
      flowerA: flowerMap[aKey],
      flowerB: isSelf ? null : flowerMap[bKey],
      nA,
      nB,
      patches,
      minPatches,
      maxValidPatches,
      autoSplit,
      totalRolls: zoneTotalRolls,
      totalBuried: zoneBuried,
      hasLeakRisk,
      trimmedInfo,
      // 保留向后兼容主网格引用（第 1 片）
      grid: patches[0].grid,
      eval: patches[0].eval,
    });
  }

  let totalRolls = 0;
  const rollsByTier = { B: 0, A: 0, S: 0 };
  const flowersByTier = { B: 0, A: 0, S: 0 };
  const used = {};
  for (const f of species.flowers) used[f.id] = 0;
  for (const z of zones) {
    totalRolls += z.totalRolls;
    if (z.isHubMix) {
      used[z.hubFlower.id] = (used[z.hubFlower.id] || 0) + z.nH;
      for (const p of z.patches) {
        for (const t of ['B', 'A', 'S']) {
          rollsByTier[t] = (rollsByTier[t] || 0) + (p.eval.rollsByTier[t] || 0);
        }
      }
      for (const pm of z.partners) {
        used[pm.id] = (used[pm.id] || 0) + pm.count;
        flowersByTier[pm.recipe.outTier] = (flowersByTier[pm.recipe.outTier] || 0) + pm.count;
      }
      // 母本花株按判定占比折算计入各阶（用于全岛上限估算）
      const zTierSum = z.patches.reduce((s, p) => s + p.eval.totalRolls, 0) || 1;
      for (const t of ['B', 'A', 'S']) {
        const tRolls = z.patches.reduce((s, p) => s + (p.eval.rollsByTier[t] || 0), 0);
        if (tRolls > 0) flowersByTier[t] = (flowersByTier[t] || 0) + Math.round(z.nH * (tRolls / zTierSum));
      }
    } else {
      rollsByTier[z.recipe.outTier] = (rollsByTier[z.recipe.outTier] || 0) + z.totalRolls;
      flowersByTier[z.recipe.outTier] = (flowersByTier[z.recipe.outTier] || 0) + z.nA + z.nB;
      used[z.flowerA.id] = (used[z.flowerA.id] || 0) + z.nA;
      if (z.flowerB) used[z.flowerB.id] = (used[z.flowerB.id] || 0) + z.nB;
    }
  }

  const finalRemaining = {};
  for (const f of species.flowers) {
    finalRemaining[f.id] = Math.max(0, (counts[f.id] || 0) - (used[f.id] || 0));
  }

  return {
    zones,
    totalRolls,
    rollsByTier,
    flowersByTier,
    used,
    remaining: finalRemaining,
    counts,
    layoutMode,
    patchR,
    patchC,
    canMixHub,
    mixSharedHub: !!(mixSharedHub && canMixHub),
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    DIRS8,
    evaluateGrid,
    evaluateHubMixGrid: typeof evaluateHubMixGrid === 'function' ? evaluateHubMixGrid : undefined,
    trimGrid,
    rotateGrid90,
    fitsBounds,
    buildCrossSevenRings,
    buildCrossStackedStrips,
    buildCrossStrip4,
    buildCrossStrip3,
    buildCrossAlternatingHoles,
    buildCrossStrictChecker,
    buildSelfTemplates,
    runFastSA,
    solveZone,
    solveZoneMultiPatch,
    estCrossRolls,
    calcPatchCapacity,
    calcMaxUsefulCrossPartner,
    pruneZeroPartnerCells,
    planSpecies,
  };
}
