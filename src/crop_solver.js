/**
 * 《星布谷地》（Petit Planet）农田变异最优排阵求解引擎 v3.0
 *
 * UMD 深度模块：浏览器挂载 window.Starfarm.cropSolver，Node 支持 module.exports，零全局污染。
 */
(function (root, factory) {
  const api = factory();
  if (typeof root !== 'undefined' && root) {
    root.Starfarm = root.Starfarm || {};
    root.Starfarm.cropSolver = api;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const CROP_DIRS8 = [
    [-1, -1], [-1, 0], [-1, 1],
    [ 0, -1],          [ 0, 1],
    [ 1, -1], [ 1, 0], [ 1, 1],
  ];

  const AURA_TONE_ORDER = ['绿/青', '青', '蓝', '紫', '黄', '红', 'none'];
  const AURA_TONE_META = {
    '绿/青': {
      label: '绿/青色花带', short: '绿/青', emoji: '🌿',
      bg: '#EAF7EE', border: '#7BC594', color: '#1F7A44', badge: '#2D8C54',
      flowers: '绿向日葵 / 青百合 / 青月季 / 青雏菊（绿或青均可，不浇水）',
    },
    '青': {
      label: '纯青色花带（禁绿）', short: '纯青', emoji: '🩵',
      bg: '#E6F8FA', border: '#54C2CE', color: '#0E7382', badge: '#148EA0',
      flowers: '仅纯青色：青月季 / 青百合 / 青雏菊（严禁用绿向日葵！不浇水）',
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

  const SIX_FLOWER_AURA_KEYS = new Set(['garlic:黄雾', 'carrot:黄雾']);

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
          const nr = r + dr;
          const nc = c + dc;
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

  function buildFallbackRectGrid(N, maxR, maxC, fillCell) {
    let W;
    let H;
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
      for (let c = 0; c < W && rem > 0; c++) {
        g[r][c] = fillCell(r, c);
        rem--;
      }
    }
    return g;
  }

  function solveRectangularCropGrid({ totalPlots, mode, fillCell, fillSmallRow, scoreCandidate, maxR = null, maxC = null, smallMeta, fullMeta }) {
    const N = Math.max(1, Math.min(120, Math.floor(totalPlots || 1)));
    if (N <= 3) {
      let g;
      if (maxC && maxC < N) {
        const W = Math.max(1, maxC);
        const H = Math.ceil(N / W);
        g = Array.from({ length: H }, () => Array(W).fill(null));
        let rem = N;
        for (let r = 0; r < H && rem > 0; r++) {
          for (let c = 0; c < W && rem > 0; c++) { g[r][c] = fillCell(r, c); rem--; }
        }
      } else {
        g = [Array.from({ length: N }, (_, c) => fillSmallRow(c))];
      }
      const ev = analyzeCropGrid(g, mode);
      return { mode, title: smallMeta.title(N), grid: g, eval: ev, note: smallMeta.note(N) };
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
          Array.from({ length: W }, (_, c) => fillCell(r, c))
        );
        for (let i = 0; i < missing; i++) {
          const [cr, cc] = corners[i];
          g[cr][cc] = null;
        }
        const ev = analyzeCropGrid(g, mode);
        const sc = scoreCandidate({ H, W, missing, ev });
        if (sc > bestScore) { bestScore = sc; bestGrid = g; }
      }
    }

    if (!bestGrid) {
      bestGrid = buildFallbackRectGrid(N, maxR, maxC, fillCell);
    }

    const evalRes = analyzeCropGrid(bestGrid, mode);
    const bDesc = (maxR || maxC) ? ` · ${formatBoundDesc(maxR, maxC)}` : '';
    return {
      mode,
      title: fullMeta.title(evalRes, bDesc),
      grid: bestGrid,
      eval: evalRes,
      note: fullMeta.note(evalRes),
    };
  }

  function solveBountifulCrop(totalPlots, cropId, maxR = null, maxC = null) {
    return solveRectangularCropGrid({
      totalPlots,
      mode: 'bountiful',
      maxR,
      maxC,
      fillCell: () => ({ cropId, role: 'crop' }),
      fillSmallRow: () => ({ cropId, role: 'crop' }),
      scoreCandidate({ H, W, ev }) {
        let degSum = 0;
        for (let r = 0; r < H; r++) {
          for (let c = 0; c < W; c++) {
            if (ev.meta[r][c]) degSum += ev.meta[r][c].same;
          }
        }
        return ev.full8 * 1000 + ev.near7 * 720 + degSum * 2 + (W >= H ? 15 : 0) - Math.abs(H - W) * 4;
      },
      smallMeta: {
        title: N => `零头丰硕补种（${N} 格）`,
        note: N => `剩余 ${N} 格不足 3×3，统一撒硕果累累肥增产补库存`,
      },
      fullMeta: {
        title: (ev, bDesc) => `纯种丰硕最优阵（${ev.totalPlots} 格${bDesc}）`,
        note: ev => `满 8/8 核心 ${ev.full8} 格 + 7/8 核心 ${ev.near7} 格（内圈 ${ev.premiumCount} 格撒精品提质肥，外圈 ${ev.bountifulFertCount} 格撒硕果累累肥）`,
      },
    });
  }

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

  function normalizeExoticIds(paletteMode, selectedIds) {
    const k = paletteMode === '4' ? 4 : (paletteMode === '5' ? 5 : 9);
    const safeSel = selectedIds && selectedIds.length ? selectedIds : ['wheat', 'rice', 'chili', 'garlic'];
    const ids = safeSel.slice(0, k);
    while (ids.length < k) ids.push(safeSel[ids.length % safeSel.length]);
    return { k, ids };
  }

  function solveExoticCrop(totalPlots, paletteMode, selectedIds, maxR = null, maxC = null) {
    const { k, ids } = normalizeExoticIds(paletteMode, selectedIds);
    const labelMap = {
      4: '4 色 2×2 错位奇异阵',
      5: '5 色骑士步奇异阵（1天熟满邻）',
      9: '9 色 3×3 周期奇异阵（8种全异天花板）',
    };
    return solveRectangularCropGrid({
      totalPlots,
      mode: 'exotic',
      maxR,
      maxC,
      fillCell: (r, c) => ({ cropId: pickExoticCropAt(r, c, k, ids), role: 'crop' }),
      fillSmallRow: c => ({ cropId: ids[c % ids.length], role: 'crop' }),
      scoreCandidate({ H, W, missing, ev }) {
        const evenBonus = (k === 9 && missing === 0 && H % 3 === 0 && W % 3 === 0) ? 1100 : 0;
        const rectBonus = missing === 0 ? 120 : 0;
        return ev.full8 * 1000 + ev.near7 * 450 + evenBonus + rectBonus + (W >= H ? 15 : 0) - Math.abs(H - W) * 6;
      },
      smallMeta: {
        title: N => `零头混种补格（${N} 格）`,
        note: N => `剩余 ${N} 格按异种错开补种，建议撒硕果累累肥补库存`,
      },
      fullMeta: {
        title: (ev, bDesc) => `${labelMap[k]}（${ev.totalPlots} 格${bDesc}）`,
        note: ev => `满 8/8 全异内芯 ${ev.full8} 格 + 7/8 核心 ${ev.near7} 格（内圈 ${ev.premiumCount} 格精品肥，外圈 ${ev.bountifulFertCount} 格硕果肥；严禁速生肥！）`,
      },
    });
  }

  function buildFixedExoticPatch(R, C, paletteMode, selectedIds) {
    const { k, ids } = normalizeExoticIds(paletteMode, selectedIds);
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

  function normalizeFruitKingUnits(fkItems, fkAuraEnabled) {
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
      const rawCount = Number(item.auraCount);
      const validCount = (rawCount === 2 || rawCount === 4 || rawCount === 6) ? rawCount : 0;
      const needFlowers = tone === 'none'
        ? 0
        : (validCount || (SIX_FLOWER_AURA_KEYS.has(`${item.cropId}:${auraName}`) ? 6 : 4));
      const auraNote = tone === 'none' ? '' : (item.auraNote || '');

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
          auraNote,
        });
      }
    }
    return { units, leftoverMothers, missingItems };
  }

  function shared2Width(k) {
    if (k <= 0) return 0;
    if (k === 1) return 3;
    return k % 2 === 0 ? (k / 2) * 6 - 1 : Math.floor(k / 2) * 6 + 3;
  }

  function chunkList(arr, size) {
    const out = [];
    for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
    return out;
  }

  function layoutFruitKingToneGrid(grpUnits, tone, mode, patchC) {
    const tm = AURA_TONE_META[tone] || AURA_TONE_META.none;
    const makeFlowerCell = () => ({ cropId: '__flower__', role: 'flower', tone, flowerLabel: tm.short, flowersHint: tm.flowers });
    const makeBlockedCell = cid => ({ cropId: cid, role: 'blocked' });
    const makeCropCell = (u, role) => ({
      cropId: u.cropId,
      role,
      auraName: u.auraName,
      tone,
      needFlowers: u.needFlowers,
      auraNote: u.auraNote || '',
    });

    if (mode === 'none') {
      const perRow = (patchC && patchC >= 2)
        ? Math.max(1, Math.floor((patchC + 1) / 3))
        : (grpUnits.length >= 8 ? 4 : Math.min(4, grpUnits.length));
      const rowChunks = chunkList(grpUnits, perRow);
      const W = Math.max(...rowChunks.map(ch => ch.length * 3 - 1));
      const gridRows = [];
      rowChunks.forEach((chunk, rIdx) => {
        if (rIdx > 0) gridRows.push(Array(W).fill(null));
        const rA = Array(W).fill(null);
        const rB = Array(W).fill(null);
        chunk.forEach((u, ui) => {
          const x0 = ui * 3;
          rA[x0] = makeCropCell(u, 'bountiful');
          rA[x0 + 1] = makeCropCell(u, 'exotic');
          rB[x0] = makeCropCell(u, 'seedling');
          rB[x0 + 1] = makeBlockedCell(u.cropId);
        });
        gridRows.push(rA, rB);
      });
      return gridRows;
    }

    const units46 = grpUnits.filter(u => u.needFlowers >= 4);
    const units2 = grpUnits.filter(u => u.needFlowers === 2);
    const rowBlocks = [];

    if (units46.length > 0) {
      let perRow46;
      if (patchC && patchC >= 2) {
        perRow46 = mode === 'isolated'
          ? Math.max(1, Math.floor(patchC / 4))
          : Math.max(1, Math.floor((patchC - 1) / 3));
      } else {
        perRow46 = mode === 'isolated'
          ? (units46.length >= 6 ? 3 : Math.min(3, units46.length))
          : (units46.length >= 8 ? 4 : Math.min(4, units46.length));
      }
      for (const chunk of chunkList(units46, perRow46)) {
        rowBlocks.push({
          kind: 'u46',
          chunk,
          width: mode === 'isolated' ? chunk.length * 4 : chunk.length * 3 + 1,
        });
      }
    }

    if (units2.length > 0) {
      let perRow2;
      if (mode === 'isolated') {
        perRow2 = (patchC && patchC >= 2)
          ? Math.max(1, Math.floor((patchC + 1) / 4))
          : (units2.length >= 6 ? 3 : Math.min(3, units2.length));
      } else {
        if (patchC && patchC >= 2) {
          perRow2 = 1;
          for (let k = 1; k <= units2.length; k++) {
            if (shared2Width(k) <= patchC) perRow2 = k;
            else break;
          }
          if (perRow2 >= 3 && perRow2 % 2 === 1 && units2.length > perRow2) {
            perRow2 -= 1;
          }
        } else {
          perRow2 = units2.length >= 4 ? 4 : units2.length;
        }
      }
      for (const chunk of chunkList(units2, perRow2)) {
        rowBlocks.push({
          kind: 'u2',
          chunk,
          width: mode === 'isolated' ? chunk.length * 4 - 1 : shared2Width(chunk.length),
        });
      }
    }

    const W = Math.max(...rowBlocks.map(b => b.width));
    const gridRows = [];

    rowBlocks.forEach((blk, bIdx) => {
      if (bIdx > 0) gridRows.push(Array(W).fill(null));
      const { kind, chunk } = blk;

      if (kind === 'u46') {
        if (chunk.some(u => u.needFlowers === 6)) {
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
          const x0 = mode === 'isolated' ? (ui * 4 + 1) : (ui * 3 + 1);
          rA[x0] = makeCropCell(u, 'bountiful');
          rA[x0 + 1] = makeCropCell(u, 'exotic');
          rB[x0] = makeCropCell(u, 'seedling');
          rB[x0 + 1] = makeBlockedCell(u.cropId);
          rA[x0 - 1] = makeFlowerCell();
          rB[x0 - 1] = makeFlowerCell();
          rA[x0 + 2] = makeFlowerCell();
          rB[x0 + 2] = makeFlowerCell();
        });
        gridRows.push(rA, rB);
        return;
      }

      const rA = Array(W).fill(null);
      const rB = Array(W).fill(null);
      if (mode === 'isolated') {
        chunk.forEach((u, ui) => {
          const x0 = ui * 4 + 1;
          rA[x0 - 1] = makeFlowerCell();
          rB[x0 - 1] = makeFlowerCell();
          rA[x0] = makeCropCell(u, 'bountiful');
          rA[x0 + 1] = makeCropCell(u, 'exotic');
          rB[x0] = makeCropCell(u, 'seedling');
          rB[x0 + 1] = makeBlockedCell(u.cropId);
        });
      } else {
        for (let i = 0; i < chunk.length; i += 2) {
          const base = (i / 2) * 6;
          if (i + 1 < chunk.length) {
            const uL = chunk[i];
            const uR = chunk[i + 1];
            // 左组水平镜像，使两组的丰/苗同时紧贴中间共享花列
            rA[base] = makeCropCell(uL, 'exotic');
            rA[base + 1] = makeCropCell(uL, 'bountiful');
            rB[base] = makeBlockedCell(uL.cropId);
            rB[base + 1] = makeCropCell(uL, 'seedling');
            rA[base + 2] = makeFlowerCell();
            rB[base + 2] = makeFlowerCell();
            rA[base + 3] = makeCropCell(uR, 'bountiful');
            rA[base + 4] = makeCropCell(uR, 'exotic');
            rB[base + 3] = makeCropCell(uR, 'seedling');
            rB[base + 4] = makeBlockedCell(uR.cropId);
          } else {
            const uL = chunk[i];
            rA[base] = makeFlowerCell();
            rB[base] = makeFlowerCell();
            rA[base + 1] = makeCropCell(uL, 'bountiful');
            rA[base + 2] = makeCropCell(uL, 'exotic');
            rB[base + 1] = makeCropCell(uL, 'seedling');
            rB[base + 2] = makeBlockedCell(uL.cropId);
          }
        }
      }
      gridRows.push(rA, rB);
    });

    return gridRows;
  }

  function formatFruitKingPatch(grpUnits, tone, mode, gridRows) {
    const tm = AURA_TONE_META[tone] || AURA_TONE_META.none;
    const ev = analyzeCropGrid(gridRows, 'fruitking');
    const cnt2 = grpUnits.filter(u => u.needFlowers === 2).length;
    const cnt4 = grpUnits.filter(u => u.needFlowers === 4).length;
    const cnt6 = grpUnits.filter(u => u.needFlowers === 6).length;
    const countTags = [];
    if (cnt2 > 0) countTags.push(`×2×${cnt2}组`);
    if (cnt4 > 0) countTags.push(`×4×${cnt4}组`);
    if (cnt6 > 0) countTags.push(`×6×${cnt6}组`);
    const auraTargets = [...new Set(grpUnits.map(u => u.auraName ? `★${u.auraName}` : '').filter(Boolean))];
    const cropStats = new Map();
    for (const u of grpUnits) cropStats.set(u.cropName, (cropStats.get(u.cropName) || 0) + 1);
    const summaryText = [...cropStats.entries()].map(([n, c]) => `${n} ${c}组`).join(' · ');
    const specialNotes = [...new Set(
      grpUnits
        .filter(u => u.auraNote)
        .map(u => `${u.cropName}·${u.auraName}：${u.auraNote}`)
    )];

    const noteParts = [
      `含 ${summaryText}（占 ${ev.totalPlots} 格耕地，2+1 独立 L 形）`,
      '第 4 格请涂「不可种植路面」严禁种花，普苗撒精品提质肥',
    ];
    if (tone !== 'none') {
      noteParts.push(
        `围花推荐：${tm.flowers}（共 ${ev.flowerCount} 朵，${mode === 'isolated' ? '独立零共享' : '共享花带省花'}${countTags.length ? `；${countTags.join(' + ')}` : ''}；也可用同色树/灌木/带果作物替代）`
      );
    }
    if (specialNotes.length > 0) {
      noteParts.push(`⚠ ${specialNotes.join('；')}`);
    }

    return {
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
    };
  }

  function buildFruitKingTonePatches(fkItems, options = {}) {
    const { fkAuraEnabled = true, fkFlowerShare = 'isolated', patchC = null } = options;
    const effFlowerMode = fkAuraEnabled ? fkFlowerShare : 'none';
    const { units, leftoverMothers, missingItems } = normalizeFruitKingUnits(fkItems, fkAuraEnabled);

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
          note: '当前所选作物至少需要「丰硕 ≥ 1 且 奇异 ≥ 1」才能组成独立 2+1 L 形果王组',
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

    const patches = [];
    for (const tone of AURA_TONE_ORDER) {
      if (!groupsMap.has(tone)) continue;
      const grpUnits = groupsMap.get(tone);
      const mode = tone === 'none' ? 'none' : effFlowerMode;
      const gridRows = layoutFruitKingToneGrid(grpUnits, tone, mode, patchC);
      patches.push(formatFruitKingPatch(grpUnits, tone, mode, gridRows));
    }

    return { patches, leftoverMothers, missingItems };
  }

  function planFruitKingGoal(ctx) {
    const items = (Array.isArray(ctx.fkItems) && ctx.fkItems.length > 0)
      ? ctx.fkItems
      : [{ cropId: ctx.bountifulCropId, cropName: ctx.bountifulCropId, days: 1, nBountiful: ctx.fkBountiful, nExotic: ctx.fkExotic }];

    const fkRes = buildFruitKingTonePatches(items, {
      fkAuraEnabled: ctx.fkAuraEnabled,
      fkFlowerShare: ctx.fkFlowerShare,
      patchC: ctx.effC,
    });
    const patches = fkRes.patches.slice();
    const fkPlotsUsed = patches.reduce((s, p) => s + p.eval.totalPlots, 0);
    const remPlots = ctx.totalCap - fkPlotsUsed;
    if (ctx.fkRemainderMode !== 'none' && remPlots >= 4) {
      const remPatch = ctx.fkRemainderMode === 'exotic'
        ? solveExoticCrop(remPlots, ctx.exoticK, ctx.exoticSelectedIds, ctx.effR, ctx.effC)
        : solveBountifulCrop(remPlots, ctx.bountifulCropId, ctx.effR, ctx.effC);
      patches.push({
        ...remPatch,
        title: `余地补种 ${remPatch.eval.totalPlots} 格 · ${ctx.fkRemainderMode === 'exotic' ? '奇异母株区' : '纯种丰硕母株区'}`,
        badge: ctx.fkRemainderMode === 'exotic' ? '🌈 余地刷奇异' : '🏆 余地刷丰硕',
        isRemainder: true,
        note: `${remPatch.note} ｜ 与果王区请留 ≥1 格间隔（防止第 1 天混种邻域带入次日成熟判定！）`,
      });
    }
    return { patches, leftoverMothers: fkRes.leftoverMothers };
  }

  function planFlexibleLayout(ctx) {
    const bTag = (ctx.effR || ctx.effC) ? `📐 ${formatBoundDesc(ctx.effR, ctx.effC)}` : '✨ 纯自由最大期望';
    if (ctx.goal === 'bountiful') {
      return [{ ...solveBountifulCrop(ctx.totalCap, ctx.bountifulCropId, ctx.effR, ctx.effC), badge: bTag }];
    }
    if (ctx.goal === 'exotic') {
      return [{ ...solveExoticCrop(ctx.totalCap, ctx.exoticK, ctx.exoticSelectedIds, ctx.effR, ctx.effC), badge: bTag }];
    }
    const bPlots = Math.max(4, Math.min(ctx.totalCap - 4, Math.floor(ctx.bothBountifulPlots || 30)));
    const ePlots = ctx.totalCap - bPlots;
    return [
      { ...solveExoticCrop(ePlots, ctx.exoticK, ctx.exoticSelectedIds, ctx.effR, ctx.effC), badge: `🌈 奇异主区（${ePlots} 格）` },
      { ...solveBountifulCrop(bPlots, ctx.bountifulCropId, ctx.effR, ctx.effC), badge: `🏆 丰硕主区（${bPlots} 格）` },
    ];
  }

  function planExactMultiPatch(ctx) {
    const { effR, effC, totalCap, goal, bountifulCropId, exoticK, exoticSelectedIds, bothBountifulPatches, remainderTarget } = ctx;
    const fullCount = Math.floor(totalCap / (effR * effC));
    const remainder = totalCap % (effR * effC);
    const patches = [];

    if (goal === 'bountiful') {
      for (let i = 0; i < fullCount; i++) {
        patches.push({ ...buildFixedBountifulPatch(effR, effC, bountifulCropId), title: `第 ${i + 1} 片 ${effC}×${effR} · 纯种丰硕`, badge: `🧩 单片 ${i + 1}/${fullCount}` });
      }
      if (remainder > 0) {
        patches.push({
          ...solveBountifulCrop(remainder, bountifulCropId),
          title: fullCount === 0 ? `单区最优阵（${remainder} 格，小于单片 ${effC}×${effR}）` : `剩余零头 ${remainder} 格 · 独立最优重排（纯种丰硕）`,
          badge: fullCount === 0 ? '✨ 单区重排' : '✨ 零头重排',
          isRemainder: true,
        });
      }
    } else if (goal === 'exotic') {
      for (let i = 0; i < fullCount; i++) {
        patches.push({ ...buildFixedExoticPatch(effR, effC, exoticK, exoticSelectedIds), title: `第 ${i + 1} 片 ${effC}×${effR} · ${exoticK} 色奇异`, badge: `🧩 单片 ${i + 1}/${fullCount}` });
      }
      if (remainder > 0) {
        patches.push({
          ...solveExoticCrop(remainder, exoticK, exoticSelectedIds),
          title: fullCount === 0 ? `单区最优阵（${remainder} 格，小于单片 ${effC}×${effR}）` : `剩余零头 ${remainder} 格 · 独立最优重排（奇异混种）`,
          badge: fullCount === 0 ? '✨ 单区重排' : '✨ 零头重排',
          isRemainder: true,
        });
      }
    } else {
      const bCnt = Math.max(0, Math.min(fullCount, Math.floor(bothBountifulPatches)));
      const eCnt = fullCount - bCnt;
      for (let i = 0; i < eCnt; i++) {
        patches.push({ ...buildFixedExoticPatch(effR, effC, exoticK, exoticSelectedIds), title: `奇异第 ${i + 1} 片（${effC}×${effR}）`, badge: '🌈 奇异单片' });
      }
      for (let i = 0; i < bCnt; i++) {
        patches.push({ ...buildFixedBountifulPatch(effR, effC, bountifulCropId), title: `丰硕第 ${i + 1} 片（${effC}×${effR}）`, badge: '🏆 丰硕单片' });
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
    return patches;
  }

  function summarizeCropPatches(patches, leftoverMothers) {
    let totalPlots = 0;
    let totalFull8 = 0;
    let totalNear7 = 0;
    let totalPremium = 0;
    let totalBountifulFert = 0;
    let totalFkUnits = 0;
    let totalFkFlowers = 0;
    let totalFkBlocked = 0;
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
    return {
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
    };
  }

  function planCrops(options) {
    const opts = options || {};
    const goal = opts.goal || 'bountiful';
    const layoutMode = opts.layoutMode || 'patch';
    const totalCap = Math.max(4, Math.min(120, Math.floor(opts.maxPlots || 90)));
    const effR = (layoutMode === 'patch' && opts.patchR !== null && opts.patchR !== '' && opts.patchR !== undefined && Number(opts.patchR) >= 2)
      ? Math.min(30, Math.floor(Number(opts.patchR))) : null;
    const effC = (layoutMode === 'patch' && opts.patchC !== null && opts.patchC !== '' && opts.patchC !== undefined && Number(opts.patchC) >= 2)
      ? Math.min(30, Math.floor(Number(opts.patchC))) : null;

    const isExactMultiPatch = layoutMode === 'patch' && effR !== null && effC !== null;
    const ctx = {
      totalCap,
      effR,
      effC,
      goal,
      bountifulCropId: opts.bountifulCropId || 'wheat',
      exoticK: opts.exoticK || '9',
      exoticSelectedIds: opts.exoticSelectedIds || ['potato', 'pineapple', 'melon', 'carrot', 'corn', 'cucumber', 'cabbage', 'strawberry', 'eggplant'],
      bothBountifulPlots: opts.bothBountifulPlots ?? 30,
      bothBountifulPatches: opts.bothBountifulPatches ?? 1,
      remainderTarget: opts.remainderTarget || 'bountiful',
      fkItems: opts.fkItems || null,
      fkAuraEnabled: opts.fkAuraEnabled !== undefined ? opts.fkAuraEnabled : true,
      fkFlowerShare: opts.fkFlowerShare || 'isolated',
      fkRemainderMode: opts.fkRemainderMode || 'none',
      fkBountiful: opts.fkBountiful ?? 4,
      fkExotic: opts.fkExotic ?? 3,
    };

    let patches = [];
    let leftoverMothers = [];
    if (goal === 'fruitking') {
      const fk = planFruitKingGoal(ctx);
      patches = fk.patches;
      leftoverMothers = fk.leftoverMothers;
    } else if (!isExactMultiPatch) {
      patches = planFlexibleLayout(ctx);
    } else {
      patches = planExactMultiPatch(ctx);
    }

    const summary = summarizeCropPatches(patches, leftoverMothers);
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
      overCap: summary.totalPlots > totalCap,
      unusedPlots: Math.max(0, totalCap - summary.totalPlots),
      patches,
      summary,
    };
  }

  return {
    CROP_DIRS8,
    AURA_TONE_ORDER,
    AURA_TONE_META,
    SIX_FLOWER_AURA_KEYS,
    analyzeCropGrid,
    solveBountifulCrop,
    buildFixedBountifulPatch,
    solveExoticCrop,
    buildFixedExoticPatch,
    buildFruitKingTonePatches,
    planCrops,
  };
});
