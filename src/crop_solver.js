/**
 * 《星布谷地》（Petit Planet）农田变异最优排阵求解引擎 v3.0
 *
 * 升级特性（结合 2026-12-28 实机录屏 + 焕彩梦幻果王机制）：
 * 1. 梦幻果王采用「2+1 独立 L 形」（1 成熟丰硕 + 1 成熟奇异 + 1 同种普通苗 + 第 4 格不可种植路面）
 *    —— 基于锁亲本推断（每对丰+奇每日仅判 1 次），90 格上限可达 30 组独立开奖（vs 旧版 2×3 仅 15 组 / 3×3 仅 10 组）
 * 2. 焕彩梦幻果王自动按目标色系（绿/青 → 蓝 → 紫 → 黄 → 红）聚类围花，杜绝异色互相污染；
 *    支持「独立花圈（防锁花，常规 4 朵 / 黄雾 6 朵）」与「共享花带（省花）」与「不围花」三档
 * 3. 不可种植路面（×）与围花均不计入耕地上限，仅真实作物占格
 * 4. 支持果王余地自动刷丰硕/奇异母株（与果王区至少留 1 格间隔）
 */

const CROP_DIRS8 = [
  [-1, -1], [-1, 0], [-1, 1],
  [ 0, -1],          [ 0, 1],
  [ 1, -1], [ 1, 0], [ 1, 1],
];

const AURA_TONE_ORDER = ['绿/青', '蓝', '紫', '黄', '红', 'none'];
const AURA_TONE_META = {
  '绿/青': {
    label: '绿/青色花带', short: '青花', emoji: '🌿',
    bg: '#EAF7EE', border: '#7BC594', color: '#1F7A44', badge: '#2D8C54',
    flowers: '青百合 / 青月季 / 青雏菊（不浇水）',
  },
  '蓝': {
    label: '蓝色花带', short: '蓝花', emoji: '💠',
    bg: '#EAF3FD', border: '#7EB0EB', color: '#1E5FA8', badge: '#2C74C4',
    flowers: '蓝月季 / 蓝百子莲（不浇水）',
  },
  '紫': {
    label: '紫色花带', short: '紫花', emoji: '💜',
    bg: '#F3ECFC', border: '#B28DE2', color: '#6432A8', badge: '#7844C2',
    flowers: '紫霞月季 / 紫帝王花（不浇水）',
  },
  '黄': {
    label: '黄色花带', short: '黄花', emoji: '🌼',
    bg: '#FFF9E2', border: '#E8C55B', color: '#996A00', badge: '#C48A06',
    flowers: '黄向日葵 / 黄雏菊 / 奶黄花（不浇水）',
  },
  '红': {
    label: '红色花带', short: '红花', emoji: '🌺',
    bg: '#FDECEF', border: '#EA8C9E', color: '#A82644', badge: '#C73858',
    flowers: '红朱顶红 / 红帝王花（不浇水）',
  },
  'none': {
    label: '无围花（普通梦幻果王）', short: '无花', emoji: '👑',
    bg: '#FFF7E6', border: '#E8C57B', color: '#9A6300', badge: '#C98512',
    flowers: '不围花（组间留空防跨组锁亲本）',
  },
};

const SIX_FLOWER_AURA_KEYS = new Set(['garlic:黄雾', 'cabbage:黄雾', 'carrot:黄雾']);

function isCropPlantCell(cell) {
  return !!cell && cell.role !== 'blocked' && cell.role !== 'flower';
}

function analyzeCropGrid(grid, mode) {
  const H = grid.length;
  const W = H > 0 ? grid[0].length : 0;
  const meta = Array.from({ length: H }, () => Array(W).fill(null));
  let totalPlots = 0;
  let full8 = 0;
  let near7 = 0;
  let premiumCount = 0;
  let bountifulFertCount = 0;
  let blockedCount = 0;
  let flowerCount = 0;
  const cropBreakdown = {};

  for (let r = 0; r < H; r++) {
    for (let c = 0; c < W; c++) {
      const cell = grid[r][c];
      if (!cell) continue;
      if (cell.role === 'blocked') {
        blockedCount++;
        meta[r][c] = { same: 0, diff: 0, diffKindCount: 0, fert: 'blocked' };
        continue;
      }
      if (cell.role === 'flower') {
        flowerCount++;
        meta[r][c] = { same: 0, diff: 0, diffKindCount: 0, fert: 'flower' };
        continue;
      }
      totalPlots++;

      let same = 0;
      let diff = 0;
      const diffKinds = new Set();

      for (const [dr, dc] of CROP_DIRS8) {
        const nr = r + dr, nc = c + dc;
        if (nr >= 0 && nr < H && nc >= 0 && nc < W && isCropPlantCell(grid[nr][nc])) {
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
    blockedCount,
    flowerCount,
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
 * 按焕彩色系聚类排布独立梦幻果王单元（2+1 独立 L 形：3 格耕地 + 第 4 格不可种植路面）
 * 支持三种围花策略：
 * - 'isolated'：独立花圈（防锁花，常规 4 朵正交花 / 黄雾 6 朵正交花，0 花共享、0 跨组串框）
 * - 'shared'：共享花带（相邻同色组共享中间 2 朵花，省花紧凑）
 * - 'none'：不围花（每组 2×2，横竖组间各空 1 格防跨组锁亲本）
 */
function buildFruitKingTonePatches(fkItems, options = {}) {
  const {
    fkAuraEnabled = true,
    fkFlowerShare = 'isolated',   // 'isolated' | 'shared'
    patchC = null,
  } = options;

  const effFlowerMode = fkAuraEnabled ? fkFlowerShare : 'none';
  const units = [];
  const leftoverMothers = [];
  const missingItems = [];

  for (const item of fkItems) {
    const nb = Math.max(0, Math.min(40, Math.floor(item.nBountiful || 0)));
    const ne = Math.max(0, Math.min(40, Math.floor(item.nExotic || 0)));
    const pairs = Math.min(nb, ne);
    if (pairs < 1) {
      missingItems.push({ cropId: item.cropId, cropName: item.cropName || item.cropId, nb, ne });
      continue;
    }
    if (nb > pairs || ne > pairs) {
      leftoverMothers.push({
        cropId: item.cropId,
        cropName: item.cropName || item.cropId,
        leftB: nb - pairs,
        leftE: ne - pairs,
      });
    }
    const tone = (fkAuraEnabled && item.auraTone && AURA_TONE_META[item.auraTone]) ? item.auraTone : 'none';
    const auraName = tone === 'none' ? '普通' : (item.auraName || '');
    const needFlowers = tone === 'none'
      ? 0
      : (SIX_FLOWER_AURA_KEYS.has(`${item.cropId}:${auraName}`) ? 6 : 4);

    for (let i = 0; i < pairs; i++) {
      units.push({
        cropId: item.cropId,
        cropName: item.cropName || item.cropId,
        days: item.days || 1,
        plots: 3,
        tone,
        auraName,
        auraPrice: item.auraPrice || 0,
        needFlowers,
      });
    }
  }

  const patches = [];
  if (!units.length) {
    return {
      patches: missingItems.length ? [{
        mode: 'fruitking',
        title: '梦幻果王（母株不足）',
        badge: '⚠️ 需丰硕+奇异各 ≥ 1',
        grid: [],
        eval: analyzeCropGrid([], 'fruitking'),
        validBoxes: 0,
        unitCount: 0,
        flowerCount: 0,
        blockedCount: 0,
        note: `当前所选作物至少需要「丰硕 ≥ 1 且 奇异 ≥ 1」才能组成独立 2+1 L 形果王组`,
      }] : [],
      leftoverMothers,
      missingItems,
    };
  }

  const groupsMap = new Map();
  for (const u of units) {
    if (!groupsMap.has(u.tone)) groupsMap.set(u.tone, []);
    groupsMap.get(u.tone).push(u);
  }

  for (const tone of AURA_TONE_ORDER) {
    if (!groupsMap.has(tone)) continue;
    const grpUnits = groupsMap.get(tone);
    const tm = AURA_TONE_META[tone] || AURA_TONE_META.none;
    const mode = tone === 'none' ? 'none' : effFlowerMode;

    // 计算每排最多放几组
    let perRow;
    if (patchC && patchC >= 2) {
      if (mode === 'isolated') perRow = Math.max(1, Math.floor(patchC / 4));
      else if (mode === 'shared') perRow = Math.max(1, Math.floor((patchC - 1) / 3));
      else perRow = Math.max(1, Math.floor((patchC + 1) / 3));
    } else {
      if (mode === 'isolated') perRow = grpUnits.length >= 6 ? 3 : Math.min(3, grpUnits.length);
      else if (mode === 'shared') perRow = grpUnits.length >= 8 ? 4 : Math.min(4, grpUnits.length);
      else perRow = grpUnits.length >= 8 ? 4 : Math.min(4, grpUnits.length);
    }

    const rowChunks = [];
    for (let i = 0; i < grpUnits.length; i += perRow) {
      rowChunks.push(grpUnits.slice(i, i + perRow));
    }

    // 计算网格总宽度
    const maxUnitsInRow = Math.max(...rowChunks.map(ch => ch.length));
    let W;
    if (mode === 'isolated') W = maxUnitsInRow * 4;
    else if (mode === 'shared') W = maxUnitsInRow * 3 + 1;
    else W = maxUnitsInRow * 3 - 1;

    const makeFlowerCell = () => ({ cropId: '__flower__', role: 'flower', tone, flowerLabel: tm.short, flowersHint: tm.flowers });
    const makeBlockedCell = (cid) => ({ cropId: cid, role: 'blocked' });

    const gridRows = [];
    rowChunks.forEach((chunk, rIdx) => {
      if (rIdx > 0) gridRows.push(Array(W).fill(null));
      const hasSix = mode !== 'none' && chunk.some(u => u.needFlowers === 6);
      if (hasSix) {
        const topRow = Array(W).fill(null);
        chunk.forEach((u, ui) => {
          if (u.needFlowers !== 6) return;
          const x0 = mode === 'isolated' ? (ui * 4 + 1) : (ui * 3 + 1);
          topRow[x0] = makeFlowerCell();
          topRow[x0 + 1] = makeFlowerCell();
        });
        gridRows.push(topRow);
      }

      const rA = Array(W).fill(null);
      const rB = Array(W).fill(null);
      chunk.forEach((u, ui) => {
        const x0 = mode === 'isolated' ? (ui * 4 + 1) : (ui * 3 + (mode === 'shared' ? 1 : 0));
        rA[x0] = { cropId: u.cropId, role: 'bountiful', auraName: u.auraName, tone };
        rA[x0 + 1] = { cropId: u.cropId, role: 'exotic', auraName: u.auraName, tone };
        rB[x0] = { cropId: u.cropId, role: 'seedling', auraName: u.auraName, tone };
        rB[x0 + 1] = makeBlockedCell(u.cropId);

        if (mode === 'isolated') {
          rA[x0 - 1] = makeFlowerCell();
          rA[x0 + 2] = makeFlowerCell();
          rB[x0 - 1] = makeFlowerCell();
          rB[x0 + 2] = makeFlowerCell();
        } else if (mode === 'shared') {
          rA[x0 - 1] = makeFlowerCell();
          rB[x0 - 1] = makeFlowerCell();
          rA[x0 + 2] = makeFlowerCell();
          rB[x0 + 2] = makeFlowerCell();
        }
      });
      gridRows.push(rA, rB);
    });

    const ev = analyzeCropGrid(gridRows, 'fruitking');
    const sixCnt = grpUnits.filter(u => u.needFlowers === 6).length;
    const auraTargets = [...new Set(grpUnits.map(u => u.auraName ? `★${u.auraName}` : '').filter(Boolean))];

    const cropStats = new Map();
    for (const u of grpUnits) cropStats.set(u.cropName, (cropStats.get(u.cropName) || 0) + 1);
    const summaryText = [...cropStats.entries()].map(([n, c]) => `${n} ${c}组`).join(' · ');

    const noteParts = [
      `含 ${summaryText}（占 ${ev.totalPlots} 格耕地，2+1 独立 L 形）`,
      '第 4 格请涂「不可种植路面」严禁种花，普苗撒精品提质肥',
    ];
    if (tone !== 'none') {
      noteParts.push(`围花推荐：${tm.flowers}（${ev.flowerCount} 朵${mode === 'isolated' ? '，独立零共享' : '，共享花带省花'}${sixCnt > 0 ? `，含 ${sixCnt} 组黄雾 6 花位` : ''}）`);
    }

    patches.push({
      mode: 'fruitking',
      tone,
      flowerShareMode: mode,
      title: `${tm.label} · ${grpUnits.length} 组独立果王${auraTargets.length ? `（冲 ${auraTargets.join('/')}）` : ''}`,
      badge: `${tm.emoji} ${tone === 'none' ? '普通果王' : tm.label} · ${grpUnits.length}组`,
      grid: gridRows,
      eval: ev,
      validBoxes: grpUnits.length,
      unitCount: grpUnits.length,
      flowerCount: ev.flowerCount,
      blockedCount: ev.blockedCount,
      isRemainder: false,
      note: noteParts.join(' ｜ '),
    });
  }

  return { patches, leftoverMothers, missingItems };
}

/**
 * 统一农田总规划入口 v3.0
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
    bothBountifulPlots = 30,
    bothBountifulPatches = 1,
    remainderTarget = 'bountiful',
    // 多作物梦幻果王 v3.0：[{ cropId, cropName, days, nBountiful, nExotic, auraTone, auraName, auraPrice }, ...]
    fkItems = null,
    fkAuraEnabled = true,
    fkFlowerShare = 'isolated',      // 'isolated' | 'shared'
    fkRemainderMode = 'none',        // 'none' | 'bountiful' | 'exotic'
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
  let leftoverMothers = [];

  if (goal === 'fruitking') {
    const items = (Array.isArray(fkItems) && fkItems.length > 0)
      ? fkItems
      : [{ cropId: bountifulCropId, cropName: bountifulCropId, days: 1, nBountiful: fkBountiful, nExotic: fkExotic }];

    const fkRes = buildFruitKingTonePatches(items, {
      fkAuraEnabled,
      fkFlowerShare,
      patchC: effC,
    });
    patches.push(...fkRes.patches);
    leftoverMothers = fkRes.leftoverMothers;

    const fkPlotsUsed = patches.reduce((s, p) => s + p.eval.totalPlots, 0);
    const remPlots = totalCap - fkPlotsUsed;
    if (fkRemainderMode !== 'none' && remPlots >= 4) {
      const remPatch = fkRemainderMode === 'exotic'
        ? solveExoticCrop(remPlots, exoticK, exoticSelectedIds, effR, effC)
        : solveBountifulCrop(remPlots, bountifulCropId, effR, effC);
      patches.push({
        ...remPatch,
        title: `余地补种 ${remPatch.eval.totalPlots} 格 · ${fkRemainderMode === 'exotic' ? '奇异母株区' : '纯种丰硕母株区'}`,
        badge: fkRemainderMode === 'exotic' ? '🌈 余地刷奇异' : '🏆 余地刷丰硕',
        isRemainder: true,
        note: `${remPatch.note} ｜ 与果王区请留 ≥1 格间隔（防止第 1 天混种邻域带入次日成熟判定！）`,
      });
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
  let totalPlots = 0, totalFull8 = 0, totalNear7 = 0, totalPremium = 0, totalBountifulFert = 0;
  let totalFkUnits = 0, totalFkFlowers = 0, totalFkBlocked = 0;
  const totalBreakdown = {};
  for (const p of patches) {
    const ev = p.eval;
    totalPlots += ev.totalPlots;
    totalFull8 += ev.full8;
    totalNear7 += ev.near7;
    totalPremium += ev.premiumCount;
    totalBountifulFert += ev.bountifulFertCount;
    totalFkFlowers += ev.flowerCount || 0;
    totalFkBlocked += ev.blockedCount || 0;
    if (p.unitCount) totalFkUnits += p.unitCount;
    else if (p.validBoxes) totalFkUnits += p.validBoxes;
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
      totalFkBoxes: totalFkUnits,
      totalFkUnits,
      totalFkFlowers,
      totalFkBlocked,
      leftoverMothers,
      totalBreakdown,
    },
  };
}
