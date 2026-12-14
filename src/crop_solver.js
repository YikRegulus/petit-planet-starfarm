/**
 * 《星布谷地》（Petit Planet）农田变异最优排阵求解引擎 v2.2
 *
 * 升级特性：
 * 1. 默认总耕地上限 90 格、默认按单片耕地铺设（6×5 = 30 格/片 → 默认 3 片）
 * 2. 四大种植期望：'bountiful'(只要丰硕) | 'exotic'(只要奇异) | 'both'(丰硕+奇异都要) | 'fruitking'(多作物梦幻果王)
 * 3. 所有布局方式（含梦幻果王）的 宽(列) 与 高(行) 均可留空，留空即默认为「不限」：
 *    - 宽与高都留空 → 纯自由最优阵
 *    - 仅填宽或仅填高 → 单边严格约束、另一边不限自由延展
 *    - 宽与高都填写 → 按单片 R×C 多片铺设 + 零头独立最优重排
 * 4. 梦幻果王支持同时选择多种作物，按所选作物分别录入各自的丰硕/奇异母株数，并完整支持自定义布局约束
 */

const CROP_DIRS8 = [
  [-1, -1], [-1, 0], [-1, 1],
  [ 0, -1],          [ 0, 1],
  [ 1, -1], [ 1, 0], [ 1, 1],
];

function analyzeCropGrid(grid, mode) {
  const H = grid.length;
  const W = H > 0 ? grid[0].length : 0;
  const meta = Array.from({ length: H }, () => Array(W).fill(null));
  let totalPlots = 0;
  let full8 = 0;
  let near7 = 0;
  let premiumCount = 0;
  let bountifulFertCount = 0;
  const cropBreakdown = {};

  for (let r = 0; r < H; r++) {
    for (let c = 0; c < W; c++) {
      const cell = grid[r][c];
      if (!cell) continue;
      totalPlots++;

      let same = 0;
      let diff = 0;
      const diffKinds = new Set();

      for (const [dr, dc] of CROP_DIRS8) {
        const nr = r + dr, nc = c + dc;
        if (nr >= 0 && nr < H && nc >= 0 && nc < W && grid[nr][nc]) {
          const nb = grid[nr][nc];
          if (nb.cropId === cell.cropId) same++;
          else { diff++; diffKinds.add(nb.cropId); }
        }
      }

      let fert = 'bountiful';
      if (mode === 'bountiful') {
        if (same === 8) { full8++; fert = 'premium'; }
        else if (same === 7) { near7++; fert = 'premium'; }
      } else if (mode === 'exotic') {
        if (diff === 8 && same === 0) { full8++; fert = 'premium'; }
        else if (diff === 7 && same === 0) { near7++; fert = 'premium'; }
      } else if (mode === 'fruitking') {
        fert = cell.role === 'seedling' ? 'premium' : 'mother';
      }

      if (fert === 'premium') premiumCount++;
      else if (fert === 'bountiful') bountifulFertCount++;

      if (!cropBreakdown[cell.cropId]) {
        cropBreakdown[cell.cropId] = { total: 0, premium: 0, bountiful: 0 };
      }
      cropBreakdown[cell.cropId].total++;
      if (fert === 'premium') cropBreakdown[cell.cropId].premium++;
      else if (fert === 'bountiful') cropBreakdown[cell.cropId].bountiful++;

      meta[r][c] = { same, diff, diffKindCount: diffKinds.size, fert };
    }
  }

  return {
    H, W,
    totalPlots,
    full8,
    near7,
    coreCount: full8 + near7,
    premiumCount,
    bountifulFertCount,
    cropBreakdown,
    meta,
  };
}

function pickExoticCropAt(r, c, k, ids) {
  if (k === 4) return ids[(r % 2) * 2 + (c % 2)];
  if (k === 5) return ids[(r + 2 * c) % 5];
  return ids[(r % 3) * 3 + (c % 3)];
}

function formatBoundDesc(maxR, maxC) {
  if (maxR && maxC) return `限宽 ${maxC} × 高 ${maxR}`;
  if (maxC) return `限宽 ${maxC} × 高不限`;
  if (maxR) return `宽不限 × 限高 ${maxR}`;
  return '自由不限';
}

/**
 * 纯种丰硕最优阵（支持 maxR / maxC 任一维或双维留空=不限）
 */
function solveBountifulCrop(totalPlots, cropId, maxR = null, maxC = null) {
  const N = Math.max(1, Math.min(120, Math.floor(totalPlots || 1)));
  if (N <= 3) {
    let g;
    if (maxC && maxC < N) {
      const W = Math.max(1, maxC);
      const H = Math.ceil(N / W);
      g = Array.from({ length: H }, () => Array(W).fill(null));
      let rem = N;
      for (let r = 0; r < H && rem > 0; r++) {
        for (let c = 0; c < W && rem > 0; c++) { g[r][c] = { cropId, role: 'crop' }; rem--; }
      }
    } else {
      g = [Array.from({ length: N }, () => ({ cropId, role: 'crop' }))];
    }
    const ev = analyzeCropGrid(g, 'bountiful');
    return {
      mode: 'bountiful',
      title: `零头丰硕补种（${N} 格）`,
      grid: g,
      eval: ev,
      note: `剩余 ${N} 格不足 3×3，统一撒硕果累累肥增产补库存`,
    };
  }

  let bestGrid = null;
  let bestScore = -1;
  const hUpper = maxR ? Math.min(maxR, N) : Math.min(60, Math.max(Math.ceil(Math.sqrt(N)) + 5, maxC ? Math.ceil((N + 4) / Math.max(1, maxC)) + 2 : 18));
  const wUpper = maxC ? Math.min(maxC, N) : Math.min(60, Math.max(Math.ceil(Math.sqrt(N)) + 6, maxR ? Math.ceil((N + 4) / Math.max(1, maxR)) + 2 : 20));

  for (let H = 2; H <= hUpper; H++) {
    for (let W = 2; W <= wUpper; W++) {
      const area = H * W;
      if (area < N || area > N + 4) continue;
      const missing = area - N;
      const corners = [[0, 0], [0, W - 1], [H - 1, 0], [H - 1, W - 1]];
      const gCut = Array.from({ length: H }, () =>
        Array.from({ length: W }, () => ({ cropId, role: 'crop' }))
      );
      for (let i = 0; i < missing; i++) {
        const [cr, cc] = corners[i];
        gCut[cr][cc] = null;
      }

      const ev = analyzeCropGrid(gCut, 'bountiful');
      let degSum = 0;
      for (let r = 0; r < H; r++) {
        for (let c = 0; c < W; c++) {
          if (ev.meta[r][c]) degSum += ev.meta[r][c].same;
        }
      }
      const sc = ev.full8 * 1000 + ev.near7 * 720 + degSum * 2 + (W >= H ? 15 : 0) - Math.abs(H - W) * 4;
      if (sc > bestScore) { bestScore = sc; bestGrid = gCut; }
    }
  }

  if (!bestGrid) {
    let W, H;
    if (maxC && !maxR) {
      W = Math.max(1, Math.min(maxC, N));
      H = Math.ceil(N / W);
    } else if (maxR && !maxC) {
      H = Math.max(1, Math.min(maxR, N));
      W = Math.ceil(N / H);
    } else if (maxR && maxC) {
      W = Math.max(1, maxC);
      H = Math.min(maxR, Math.ceil(N / W));
    } else {
      W = Math.max(2, Math.ceil(Math.sqrt(N)));
      H = Math.ceil(N / W);
    }
    const g = Array.from({ length: H }, () => Array(W).fill(null));
    let rem = Math.min(N, H * W);
    for (let r = 0; r < H && rem > 0; r++) {
      for (let c = 0; c < W && rem > 0; c++) { g[r][c] = { cropId, role: 'crop' }; rem--; }
    }
    bestGrid = g;
  }

  const evalRes = analyzeCropGrid(bestGrid, 'bountiful');
  const bDesc = (maxR || maxC) ? ` · ${formatBoundDesc(maxR, maxC)}` : '';
  return {
    mode: 'bountiful',
    title: `纯种丰硕最优阵（${evalRes.totalPlots} 格${bDesc}）`,
    grid: bestGrid,
    eval: evalRes,
    note: `满 8/8 核心 ${evalRes.full8} 格 + 7/8 核心 ${evalRes.near7} 格（内圈 ${evalRes.premiumCount} 格撒精品提质肥，外圈 ${evalRes.bountifulFertCount} 格撒硕果累累肥）`,
  };
}

/**
 * 固定 R×C 单片纯种丰硕
 */
function buildFixedBountifulPatch(R, C, cropId) {
  const g = Array.from({ length: R }, () => Array.from({ length: C }, () => ({ cropId, role: 'crop' })));
  const ev = analyzeCropGrid(g, 'bountiful');
  return {
    mode: 'bountiful',
    title: `纯种丰硕单片（${R}×${C} = ${ev.totalPlots} 格）`,
    grid: g,
    eval: ev,
    note: `单片满 8/8 核心 ${ev.full8} 格（内圈 ${ev.premiumCount} 格精品肥，外圈 ${ev.bountifulFertCount} 格硕果肥）`,
  };
}

/**
 * 多色零同类奇异最优阵（支持 maxR / maxC 任一维或双维留空=不限）
 */
function solveExoticCrop(totalPlots, paletteMode, selectedIds, maxR = null, maxC = null) {
  const N = Math.max(1, Math.min(120, Math.floor(totalPlots || 1)));
  const k = paletteMode === '4' ? 4 : (paletteMode === '5' ? 5 : 9);
  const safeSel = selectedIds && selectedIds.length ? selectedIds : ['wheat', 'rice', 'chili', 'garlic'];
  const ids = safeSel.slice(0, k);
  while (ids.length < k) ids.push(safeSel[ids.length % safeSel.length]);

  if (N <= 3) {
    let g;
    if (maxC && maxC < N) {
      const W = Math.max(1, maxC);
      const H = Math.ceil(N / W);
      g = Array.from({ length: H }, () => Array(W).fill(null));
      let rem = N;
      for (let r = 0; r < H && rem > 0; r++) {
        for (let c = 0; c < W && rem > 0; c++) { g[r][c] = { cropId: pickExoticCropAt(r, c, k, ids), role: 'crop' }; rem--; }
      }
    } else {
      g = [Array.from({ length: N }, (_, c) => ({ cropId: ids[c % ids.length], role: 'crop' }))];
    }
    const ev = analyzeCropGrid(g, 'exotic');
    return {
      mode: 'exotic',
      title: `零头混种补格（${N} 格）`,
      grid: g,
      eval: ev,
      note: `剩余 ${N} 格按异种错开补种，建议撒硕果累累肥补库存`,
    };
  }

  let bestGrid = null;
  let bestScore = -1;
  const hUpper = maxR ? Math.min(maxR, N) : Math.min(60, Math.max(Math.ceil(Math.sqrt(N)) + 5, maxC ? Math.ceil((N + 4) / Math.max(1, maxC)) + 2 : 18));
  const wUpper = maxC ? Math.min(maxC, N) : Math.min(60, Math.max(Math.ceil(Math.sqrt(N)) + 6, maxR ? Math.ceil((N + 4) / Math.max(1, maxR)) + 2 : 20));

  for (let H = 2; H <= hUpper; H++) {
    for (let W = 2; W <= wUpper; W++) {
      const area = H * W;
      if (area < N || area > N + 4) continue;
      const missing = area - N;
      const corners = [[0, 0], [0, W - 1], [H - 1, 0], [H - 1, W - 1]];
      const g = Array.from({ length: H }, (_, r) =>
        Array.from({ length: W }, (_, c) => ({ cropId: pickExoticCropAt(r, c, k, ids), role: 'crop' }))
      );
      for (let i = 0; i < missing; i++) {
        const [cr, cc] = corners[i];
        g[cr][cc] = null;
      }

      const ev = analyzeCropGrid(g, 'exotic');
      const evenBonus = (k === 9 && missing === 0 && H % 3 === 0 && W % 3 === 0) ? 1100 : 0;
      const rectBonus = missing === 0 ? 120 : 0;
      const sc = ev.full8 * 1000 + ev.near7 * 450 + evenBonus + rectBonus + (W >= H ? 15 : 0) - Math.abs(H - W) * 6;
      if (sc > bestScore) { bestScore = sc; bestGrid = g; }
    }
  }

  if (!bestGrid) {
    let W, H;
    if (maxC && !maxR) {
      W = Math.max(1, Math.min(maxC, N));
      H = Math.ceil(N / W);
    } else if (maxR && !maxC) {
      H = Math.max(1, Math.min(maxR, N));
      W = Math.ceil(N / H);
    } else if (maxR && maxC) {
      W = Math.max(1, maxC);
      H = Math.min(maxR, Math.ceil(N / W));
    } else {
      W = Math.max(2, Math.ceil(Math.sqrt(N)));
      H = Math.ceil(N / W);
    }
    const g = Array.from({ length: H }, () => Array(W).fill(null));
    let rem = Math.min(N, H * W);
    for (let r = 0; r < H && rem > 0; r++) {
      for (let c = 0; c < W && rem > 0; c++) { g[r][c] = { cropId: pickExoticCropAt(r, c, k, ids), role: 'crop' }; rem--; }
    }
    bestGrid = g;
  }

  const evalRes = analyzeCropGrid(bestGrid, 'exotic');
  const labelMap = {
    4: '4 色 2×2 错位奇异阵',
    5: '5 色骑士步奇异阵（1天熟满邻）',
    9: '9 色 3×3 周期奇异阵（8种全异天花板）',
  };
  const bDesc = (maxR || maxC) ? ` · ${formatBoundDesc(maxR, maxC)}` : '';
  return {
    mode: 'exotic',
    title: `${labelMap[k]}（${evalRes.totalPlots} 格${bDesc}）`,
    grid: bestGrid,
    eval: evalRes,
    note: `满 8/8 全异内芯 ${evalRes.full8} 格 + 7/8 核心 ${evalRes.near7} 格（内圈 ${evalRes.premiumCount} 格精品肥，外圈 ${evalRes.bountifulFertCount} 格硕果肥；严禁速生肥！）`,
  };
}

/**
 * 固定 R×C 单片多色奇异
 */
function buildFixedExoticPatch(R, C, paletteMode, selectedIds) {
  const k = paletteMode === '4' ? 4 : (paletteMode === '5' ? 5 : 9);
  const safeSel = selectedIds && selectedIds.length ? selectedIds : ['wheat', 'rice', 'chili', 'garlic'];
  const ids = safeSel.slice(0, k);
  while (ids.length < k) ids.push(safeSel[ids.length % safeSel.length]);
  const g = Array.from({ length: R }, (_, r) =>
    Array.from({ length: C }, (_, c) => ({ cropId: pickExoticCropAt(r, c, k, ids), role: 'crop' }))
  );
  const ev = analyzeCropGrid(g, 'exotic');
  return {
    mode: 'exotic',
    title: `${k} 色奇异单片（${R}×${C} = ${ev.totalPlots} 格）`,
    grid: g,
    eval: ev,
    note: `单片满 8/8 全异内芯 ${ev.full8} 格（内圈 ${ev.premiumCount} 格精品肥，外圈 ${ev.bountifulFertCount} 格硕果肥）`,
  };
}

/**
 * 统计单个梦幻果王网格的合法 2×2 框数与各角色株数
 */
function evaluateFruitKingGrid(grid) {
  let validBoxes = 0, seedlings = 0, mothersB = 0, mothersE = 0;
  const H = grid.length;
  const W = H > 0 ? grid[0].length : 0;
  for (let r = 0; r < H; r++) {
    for (let c = 0; c < W; c++) {
      const cell = grid[r][c];
      if (!cell) continue;
      if (cell.role === 'seedling') seedlings++;
      else if (cell.role === 'bountiful') mothersB++;
      else if (cell.role === 'exotic') mothersE++;
    }
  }
  for (let r = 0; r < H - 1; r++) {
    for (let c = 0; c < W - 1; c++) {
      const win = [grid[r][c], grid[r][c + 1], grid[r + 1][c], grid[r + 1][c + 1]];
      if (win.some(x => !x)) continue;
      if (win.filter(x => x.role === 'bountiful').length === 1 &&
          win.filter(x => x.role === 'exotic').length === 1 &&
          win.filter(x => x.role === 'seedling').length === 2) {
        validBoxes++;
      }
    }
  }
  return { validBoxes, seedlings, mothersB, mothersE };
}

/**
 * 将一段交替母株序列排版成一个水平夹心网格（母株行上下夹幼苗行，中间幼苗行共享）
 */
function buildFruitKingStripGrid(cropId, motherRows) {
  const W = Math.max(...motherRows.map(r => r.length));
  const H = motherRows.length * 2 + 1;
  const grid = Array.from({ length: H }, () => Array(W).fill(null));
  for (let mr = 0; mr < motherRows.length; mr++) {
    const rowData = motherRows[mr];
    const rMid = mr * 2 + 1;
    for (let c = 0; c < rowData.length; c++) {
      grid[rMid][c] = { cropId, role: rowData[c] };
      grid[rMid - 1][c] = { cropId, role: 'seedling' };
      grid[rMid + 1][c] = { cropId, role: 'seedling' };
    }
  }
  return grid;
}

/**
 * 将交替母株序列按最大行宽 maxCols 均匀切分为多行（确保每行 >= 2 株，不留无用单株行）
 */
function splitSeqIntoRows(seq, maxCols) {
  const len = seq.length;
  if (len <= maxCols) return [seq];
  const numRows = Math.ceil(len / maxCols);
  const rows = [];
  let idx = 0;
  for (let i = 0; i < numRows; i++) {
    const leftRows = numRows - i;
    const take = Math.ceil((len - idx) / leftRows);
    rows.push(seq.slice(idx, idx + take));
    idx += take;
  }
  return rows;
}

/**
 * 单作物梦幻果王最优求解（支持自由布局、单边限宽/限高、以及按单片 R×C 拆分为多片）
 * 返回 patch 对象数组（通常 1 片，若指定 R×C 且母株多于单片容量则自动拆多片）
 */
function solveFruitKingForCrop(cropId, nBountiful, nExotic, options = {}) {
  const {
    layoutMode = 'free',
    patchR = null,
    patchC = null,
    cropName = cropId,
  } = options;

  const nb = Math.max(0, Math.min(40, Math.floor(nBountiful || 0)));
  const ne = Math.max(0, Math.min(40, Math.floor(nExotic || 0)));
  if (nb < 1 || ne < 1) {
    return [{
      mode: 'fruitking',
      cropId,
      title: `${cropName} · 梦幻果王（母株不足）`,
      badge: '⚠️ 需丰硕+奇异各 ≥ 1',
      grid: [],
      eval: analyzeCropGrid([], 'fruitking'),
      validBoxes: 0,
      seedlings: 0,
      mothersB: nb,
      mothersE: ne,
      note: `${cropName} 当前丰硕 ${nb} 株、奇异 ${ne} 株，至少各需 1 株才能拼出 2×2 梦幻果王判定框`,
    }];
  }

  // 生成最长纯交替序列 丰-奇-丰-奇...（相邻必异，每段相邻对=2个2×2合法框）
  const seq = [];
  let rb = nb, re = ne, turnB = rb >= re;
  while (rb > 0 || re > 0) {
    if (turnB && rb > 0) { seq.push('bountiful'); rb--; }
    else if (!turnB && re > 0) { seq.push('exotic'); re--; }
    else if (rb > 0) { seq.push('bountiful'); rb--; }
    else { seq.push('exotic'); re--; }
    turnB = !turnB;
  }
  const maxPairsLen = Math.min(nb, ne) * 2 + (nb !== ne ? 1 : 0);
  const usedSeq = seq.slice(0, maxPairsLen);

  const effR = (layoutMode === 'patch' && patchR && patchR >= 2) ? Math.floor(patchR) : null;
  const effC = (layoutMode === 'patch' && patchC && patchC >= 2) ? Math.floor(patchC) : null;

  const grids = [];

  // 特例：限高为 2（2 行专用竖对阵：[苗, 丰, 苗, 奇, 苗] / [苗, 奇, 苗, 丰, 苗]）
  if (effR === 2) {
    const pairsCount = Math.min(nb, ne);
    const maxPairsPerPatch = effC ? Math.max(1, Math.floor((effC - 1) / 2)) : pairsCount;
    let remPairs = pairsCount;
    while (remPairs > 0) {
      const k = Math.min(remPairs, maxPairsPerPatch);
      const W = 2 * k + 1;
      const g = Array.from({ length: 2 }, () => Array(W).fill(null));
      for (let c = 0; c < W; c++) {
        if (c % 2 === 0) {
          g[0][c] = { cropId, role: 'seedling' };
          g[1][c] = { cropId, role: 'seedling' };
        } else {
          const pIdx = (c - 1) / 2;
          g[0][c] = { cropId, role: pIdx % 2 === 0 ? 'bountiful' : 'exotic' };
          g[1][c] = { cropId, role: pIdx % 2 === 0 ? 'exotic' : 'bountiful' };
        }
      }
      grids.push(g);
      remPairs -= k;
    }
  } else if (usedSeq.length === 2 && (!effC || effC >= 3) && (!effR || effR >= 2)) {
    // 1 丰 + 1 奇 经典紧凑 2×3（6 格 2 框）
    grids.push([
      [{ cropId, role: 'seedling' }, { cropId, role: usedSeq[0] }, { cropId, role: 'seedling' }],
      [{ cropId, role: 'seedling' }, { cropId, role: usedSeq[1] }, { cropId, role: 'seedling' }],
    ]);
  } else if (effR && effC) {
    // 宽高均指定：按单片 R×C 拆分为多片，每片最多放 floor((effR-1)/2) 条母株行、每行 <= effC 株
    const mRowsPerPatch = Math.max(1, Math.floor((effR - 1) / 2));
    const maxCols = Math.max(2, effC);
    const allRows = splitSeqIntoRows(usedSeq, maxCols);
    for (let i = 0; i < allRows.length; i += mRowsPerPatch) {
      grids.push(buildFruitKingStripGrid(cropId, allRows.slice(i, i + mRowsPerPatch)));
    }
  } else if (effC && !effR) {
    // 仅限宽、高不限：在宽度 <= effC 内竖向堆叠共享幼苗行！
    const maxCols = Math.max(2, effC);
    const rows = splitSeqIntoRows(usedSeq, maxCols);
    grids.push(buildFruitKingStripGrid(cropId, rows));
  } else if (effR && !effC) {
    // 仅限高、宽不限：最多 floor((effR-1)/2) 条母株行，横向展开
    const maxMRows = Math.max(1, Math.floor((effR - 1) / 2));
    const targetMRows = usedSeq.length >= 10 ? Math.min(maxMRows, Math.ceil(usedSeq.length / 6)) : 1;
    const colsPerRow = Math.ceil(usedSeq.length / targetMRows);
    const rows = splitSeqIntoRows(usedSeq, Math.max(2, colsPerRow));
    grids.push(buildFruitKingStripGrid(cropId, rows));
  } else {
    // 纯自由最大期望（宽高均不限）
    const colsPerRow = usedSeq.length >= 10 ? Math.min(9, Math.ceil(usedSeq.length / 2)) : usedSeq.length;
    const rows = splitSeqIntoRows(usedSeq, Math.max(2, colsPerRow));
    grids.push(buildFruitKingStripGrid(cropId, rows));
  }

  const bDesc = (effR || effC) ? ` · ${formatBoundDesc(effR, effC)}` : '';
  return grids.map((g, idx) => {
    const fkEval = evaluateFruitKingGrid(g);
    const ev = analyzeCropGrid(g, 'fruitking');
    const multiTag = grids.length > 1 ? `（第 ${idx + 1}/${grids.length} 片）` : '';
    return {
      mode: 'fruitking',
      cropId,
      title: `${cropName} · 梦幻果王阵${multiTag}（${fkEval.validBoxes} 个合法 2×2 框${bDesc}）`,
      badge: `👑 ${cropName}果王${grids.length > 1 ? ` #${idx + 1}` : ''}`,
      grid: g,
      eval: ev,
      validBoxes: fkEval.validBoxes,
      seedlings: fkEval.seedlings,
      mothersB: fkEval.mothersB,
      mothersE: fkEval.mothersE,
      isRemainder: false,
      note: `占 ${ev.totalPlots} 格（${ev.H}×${ev.W}）：${fkEval.mothersB} 丰硕 + ${fkEval.mothersE} 奇异母株 + ${fkEval.seedlings} 普通苗（普通苗全撒精品提质肥！）`,
    };
  });
}

/**
 * 统一农田总规划入口 v2.2
 */
function planCrops(options) {
  const {
    maxPlots = 90,
    goal = 'bountiful',              // 'bountiful' | 'exotic' | 'both' | 'fruitking'
    layoutMode = 'patch',            // 'free' | 'patch'
    patchR = 5,                      // null 表示不限
    patchC = 6,                      // null 表示不限
    bountifulCropId = 'wheat',
    exoticK = '9',
    exoticSelectedIds = ['potato', 'pineapple', 'melon', 'carrot', 'corn', 'cucumber', 'cabbage', 'strawberry', 'eggplant'],
    bothBountifulPlots = 30,         // 自由/单边受限模式下丰硕占格数
    bothBountifulPatches = 1,        // 双边单片模式下的丰硕片数
    remainderTarget = 'bountiful',   // 'bountiful' | 'exotic'
    // 多作物梦幻果王：[{ cropId, cropName, nBountiful, nExotic }, ...]
    fkItems = null,
    // 兼容旧单作物参数
    fkBountiful = 4,
    fkExotic = 3,
  } = options;

  const totalCap = Math.max(4, Math.min(120, Math.floor(maxPlots || 90)));
  const effR = (layoutMode === 'patch' && patchR !== null && patchR !== '' && Number(patchR) >= 2)
    ? Math.min(30, Math.floor(Number(patchR))) : null;
  const effC = (layoutMode === 'patch' && patchC !== null && patchC !== '' && Number(patchC) >= 2)
    ? Math.min(30, Math.floor(Number(patchC))) : null;

  const isExactMultiPatch = layoutMode === 'patch' && effR !== null && effC !== null;
  const patches = [];

  if (goal === 'fruitking') {
    const items = (Array.isArray(fkItems) && fkItems.length > 0)
      ? fkItems
      : [{ cropId: bountifulCropId, cropName: bountifulCropId, nBountiful: fkBountiful, nExotic: fkExotic }];

    for (const item of items) {
      const cropPatches = solveFruitKingForCrop(item.cropId, item.nBountiful, item.nExotic, {
        layoutMode,
        patchR: effR,
        patchC: effC,
        cropName: item.cropName || item.cropId,
      });
      patches.push(...cropPatches);
    }
  } else if (!isExactMultiPatch) {
    // 情况 A：纯自由布局（effR=null, effC=null）或 仅限定单边（宽/高其一留空=不限）
    const bTag = (effR || effC) ? `📐 ${formatBoundDesc(effR, effC)}` : '✨ 纯自由最大期望';
    if (goal === 'bountiful') {
      const b = solveBountifulCrop(totalCap, bountifulCropId, effR, effC);
      patches.push({ ...b, badge: bTag });
    } else if (goal === 'exotic') {
      const e = solveExoticCrop(totalCap, exoticK, exoticSelectedIds, effR, effC);
      patches.push({ ...e, badge: bTag });
    } else {
      const bPlots = Math.max(4, Math.min(totalCap - 4, Math.floor(bothBountifulPlots || 30)));
      const ePlots = totalCap - bPlots;
      const e = solveExoticCrop(ePlots, exoticK, exoticSelectedIds, effR, effC);
      const b = solveBountifulCrop(bPlots, bountifulCropId, effR, effC);
      patches.push({ ...e, badge: `🌈 奇异主区（${ePlots} 格）` });
      patches.push({ ...b, badge: `🏆 丰硕主区（${bPlots} 格）` });
    }
  } else {
    // 情况 B：宽高均指定 → 按单片 effR × effC 一片一片铺满，多出来的零头单独最优重排！
    const patchArea = effR * effC;
    const fullCount = Math.floor(totalCap / patchArea);
    const remainder = totalCap % patchArea;

    if (goal === 'bountiful') {
      for (let i = 0; i < fullCount; i++) {
        const p = buildFixedBountifulPatch(effR, effC, bountifulCropId);
        patches.push({ ...p, title: `第 ${i + 1} 片 ${effC}×${effR} · 纯种丰硕`, badge: `🧩 单片 ${i + 1}/${fullCount}` });
      }
      if (remainder > 0) {
        const remP = solveBountifulCrop(remainder, bountifulCropId);
        patches.push({
          ...remP,
          title: fullCount === 0
            ? `单区最优阵（${remainder} 格，小于单片 ${effC}×${effR}）`
            : `剩余零头 ${remainder} 格 · 独立最优重排（纯种丰硕）`,
          badge: fullCount === 0 ? '✨ 单区重排' : '✨ 零头重排',
          isRemainder: true,
        });
      }
    } else if (goal === 'exotic') {
      for (let i = 0; i < fullCount; i++) {
        const p = buildFixedExoticPatch(effR, effC, exoticK, exoticSelectedIds);
        patches.push({ ...p, title: `第 ${i + 1} 片 ${effC}×${effR} · ${exoticK} 色奇异`, badge: `🧩 单片 ${i + 1}/${fullCount}` });
      }
      if (remainder > 0) {
        const remP = solveExoticCrop(remainder, exoticK, exoticSelectedIds);
        patches.push({
          ...remP,
          title: fullCount === 0
            ? `单区最优阵（${remainder} 格，小于单片 ${effC}×${effR}）`
            : `剩余零头 ${remainder} 格 · 独立最优重排（奇异混种）`,
          badge: fullCount === 0 ? '✨ 单区重排' : '✨ 零头重排',
          isRemainder: true,
        });
      }
    } else {
      const bCnt = Math.max(0, Math.min(fullCount, Math.floor(bothBountifulPatches)));
      const eCnt = fullCount - bCnt;
      for (let i = 0; i < eCnt; i++) {
        const p = buildFixedExoticPatch(effR, effC, exoticK, exoticSelectedIds);
        patches.push({ ...p, title: `奇异第 ${i + 1} 片（${effC}×${effR}）`, badge: '🌈 奇异单片' });
      }
      for (let i = 0; i < bCnt; i++) {
        const p = buildFixedBountifulPatch(effR, effC, bountifulCropId);
        patches.push({ ...p, title: `丰硕第 ${i + 1} 片（${effC}×${effR}）`, badge: '🏆 丰硕单片' });
      }
      if (remainder > 0) {
        const remP = remainderTarget === 'exotic'
          ? solveExoticCrop(remainder, exoticK, exoticSelectedIds)
          : solveBountifulCrop(remainder, bountifulCropId);
        patches.push({
          ...remP,
          title: `剩余零头 ${remainder} 格 · 独立最优重排（${remainderTarget === 'exotic' ? '奇异' : '丰硕'}）`,
          badge: '✨ 零头重排',
          isRemainder: true,
        });
      }
    }
  }

  // 全局汇总
  let totalPlots = 0, totalFull8 = 0, totalNear7 = 0, totalPremium = 0, totalBountifulFert = 0, totalFkBoxes = 0;
  const totalBreakdown = {};
  for (const p of patches) {
    const ev = p.eval;
    totalPlots += ev.totalPlots;
    totalFull8 += ev.full8;
    totalNear7 += ev.near7;
    totalPremium += ev.premiumCount;
    totalBountifulFert += ev.bountifulFertCount;
    if (p.validBoxes) totalFkBoxes += p.validBoxes;
    for (const [cid, info] of Object.entries(ev.cropBreakdown)) {
      if (!totalBreakdown[cid]) totalBreakdown[cid] = { total: 0, premium: 0, bountiful: 0 };
      totalBreakdown[cid].total += info.total;
      totalBreakdown[cid].premium += info.premium;
      totalBreakdown[cid].bountiful += info.bountiful;
    }
  }

  const fullPatchCount = isExactMultiPatch ? Math.floor(totalCap / (effR * effC)) : patches.length;
  const remainderPlots = isExactMultiPatch ? (totalCap % (effR * effC)) : 0;

  return {
    goal,
    layoutMode,
    maxPlots: totalCap,
    patchR: effR,
    patchC: effC,
    isExactMultiPatch,
    fullPatchCount,
    remainderPlots,
    overCap: totalPlots > totalCap,
    unusedPlots: Math.max(0, totalCap - totalPlots),
    patches,
    summary: {
      totalPlots,
      totalFull8,
      totalNear7,
      totalPremium,
      totalBountifulFert,
      totalFkBoxes,
      totalBreakdown,
    },
  };
}
