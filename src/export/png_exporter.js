/**
 * 《星布谷地》统一 2x HiDPI Canvas PNG 蓝图导出模块（挂载 window.Starfarm.exporter）
 */
(function (root) {
  'use strict';

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function exportBlueprintCanvas(config) {
    const {
      headerTitle,
      headerSubtitle,
      headerColors,
      headerHeight = 64,
      headerRadius = 15,
      headerTopGap = 94,
      padX = 34,
      cellSize = 52,
      gap = 6,
      cardHeadH = 52,
      cardPad = 24,
      cardGap = 18,
      rulerW = 34,
      rulerH = 24,
      rulerOffsetX = 26,
      rulerOffsetY = 14,
      footerText,
      footerColor = '#576275',
      cards,
      downloadName,
      toastMsg,
    } = config;

    const scale = 2;
    const step = cellSize + gap;
    const measured = cards.map(card => ({
      ...card,
      gridW: rulerW + card.W * step,
      gridH: rulerH + card.H * step,
    }));

    const canvasW = Math.max(700, ...measured.map(d => d.gridW + 64)) + padX * 2;
    const canvasH = headerTopGap + measured.reduce((s, d) => s + cardHeadH + d.gridH + cardPad + cardGap, 24) + 34;

    const canvas = document.createElement('canvas');
    canvas.width = canvasW * scale;
    canvas.height = canvasH * scale;
    const ctx = canvas.getContext('2d');
    ctx.scale(scale, scale);

    ctx.fillStyle = '#F4F6FA';
    ctx.fillRect(0, 0, canvasW, canvasH);

    const hGrad = ctx.createLinearGradient(padX, 18, canvasW - padX, 18 + headerHeight);
    hGrad.addColorStop(0, headerColors[0]);
    hGrad.addColorStop(1, headerColors[1]);
    roundRect(ctx, padX, 18, canvasW - padX * 2, headerHeight, headerRadius);
    ctx.fillStyle = hGrad;
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 19px "Microsoft YaHei", sans-serif';
    ctx.fillText(headerTitle, padX + 20, 47);
    ctx.font = '12.5px "Microsoft YaHei", sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.fillText(headerSubtitle, padX + 20, 70);

    const { colLabel } = root.Starfarm.kit;
    let y = headerTopGap + 6;
    for (const d of measured) {
      const boxH = cardHeadH + d.gridH + cardPad;
      roundRect(ctx, padX, y, canvasW - padX * 2, boxH, 14);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.strokeStyle = '#DCE2EE';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = '#1E2430';
      ctx.font = 'bold 14.5px "Microsoft YaHei", sans-serif';
      ctx.fillText(d.title, padX + 18, y + 30);

      if (d.pillText) {
        ctx.font = 'bold 12px "Microsoft YaHei", sans-serif';
        const pw = ctx.measureText(d.pillText).width + 22;
        roundRect(ctx, canvasW - padX - pw - 16, y + 14, pw, 26, 13);
        ctx.fillStyle = d.pillBg || '#257AC4';
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(d.pillText, canvasW - padX - pw - 5, y + 31);
      }

      const startX = Math.floor((canvasW - d.gridW) / 2) + rulerOffsetX;
      const startY = y + cardHeadH + rulerOffsetY;

      ctx.fillStyle = '#8B95A6';
      ctx.font = 'bold 11.5px "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      for (let c = 0; c < d.W; c++) {
        ctx.fillText(colLabel(c), startX + c * step + cellSize / 2, startY - 6);
      }

      for (let r = 0; r < d.H; r++) {
        const cy = startY + r * step;
        ctx.fillStyle = '#576275';
        ctx.textAlign = 'right';
        ctx.fillText(String(r + 1), startX - 8, cy + cellSize / 2 + 4);
        for (let c = 0; c < d.W; c++) {
          const cx = startX + c * step;
          d.drawCell(ctx, r, c, cx, cy, cellSize);
        }
      }
      ctx.textAlign = 'left';
      y += boxH + cardGap;
    }

    ctx.fillStyle = footerColor;
    ctx.font = '11.5px "Microsoft YaHei", sans-serif';
    ctx.fillText(footerText, padX, canvasH - 14);

    const a = document.createElement('a');
    a.download = downloadName;
    a.href = canvas.toDataURL('image/png');
    a.click();
    root.Starfarm.shell.showToast(toastMsg);
  }

  function drawFlowerIcon(ctx, cx, cy, colorHexMap, colorKey) {
    const pal = colorHexMap[colorKey] || colorHexMap.white;
    const pts = [[0, -8], [7.6, -2.5], [4.8, 6.4], [-4.8, 6.4], [-7.6, -2.5]];
    ctx.fillStyle = pal.petal;
    ctx.strokeStyle = pal.stroke;
    ctx.lineWidth = 1.5;
    for (const [dx, dy] of pts) {
      ctx.beginPath();
      ctx.arc(cx + dx, cy + dy, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.fillStyle = pal.center;
    ctx.beginPath();
    ctx.arc(cx, cy, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  function exportFlowerPNG() {
    const data = root.Starfarm.data;
    const store = root.Starfarm.store;
    const flw = root.Starfarm.features.flowers;
    const sp = data.getSpecies(store.state.speciesId);
    const plan = store.state.currentPlan;
    if (!plan || !plan.zones.length) return root.Starfarm.shell.showToast('当前没有可导出的花区');

    const colorHexMap = data.getColorHex();
    const meta = data.getSiteMeta();
    const cards = [];
    let totalExp = 0;
    let totalNew = 0;

    plan.zones.forEach((z, zi) => {
      z.patches.forEach((p, pi) => {
        const { grid, ev } = flw.getPatchDisplayed(sp, z, p);
        totalExp += ev.expectedChildren;
        totalNew += ev.expectedNew;
        const r = z.recipe;
        const isSelf = z.mode === 'self';
        const sub = z.patches.length > 1 ? ` [第${pi + 1}/${z.patches.length}片]` : '';
        const title = isSelf
          ? `第${zi + 1}优先 · ${p.nA}朵${z.flowerA.short}（自交）→「${r.outName}」${sub}`
          : `第${zi + 1}优先 · ${p.nA}朵${z.flowerA.short} + ${p.nB}朵${z.flowerB.short} →「${r.outName}」${sub}`;
        const pillBg = r.outTier === 'S' ? '#D98512' : (r.outTier === 'A' ? '#7848CC' : '#257AC4');

        cards.push({
          title,
          pillText: `${ev.H}×${ev.W} ｜ ~${ev.expectedChildren.toFixed(1)}芽`,
          pillBg,
          H: ev.H,
          W: ev.W,
          drawCell(ctx, rr, cc, cx, cy, cellSize) {
            const cell = grid[rr][cc];
            roundRect(ctx, cx, cy, cellSize, cellSize, 11);
            if (!cell) {
              ctx.fillStyle = '#F2F5FA';
              ctx.fill();
              ctx.setLineDash([4, 3]);
              ctx.strokeStyle = '#C7D1E0';
              ctx.lineWidth = 1.3;
              ctx.stroke();
              ctx.setLineDash([]);
              ctx.fillStyle = '#9AA7BA';
              ctx.textAlign = 'center';
              ctx.font = 'bold 15px sans-serif';
              ctx.fillText('·', cx + cellSize / 2, cy + cellSize / 2 + 5);
              return;
            }
            const f = flw.resolveZoneFlower(z, cell);
            const pal = colorHexMap[f.color] || colorHexMap.white;
            ctx.fillStyle = pal.cellBg;
            ctx.fill();
            ctx.strokeStyle = ev.cellBuried[rr][cc] ? '#D63A49' : pal.cellBorder;
            ctx.lineWidth = 1.7;
            ctx.stroke();
            drawFlowerIcon(ctx, cx + cellSize / 2, cy + cellSize / 2, colorHexMap, f.color);
            const bur = ev.cellBuried[rr][cc];
            const vn = ev.cellValid[rr][cc];
            const inv = ev.cellInvalid[rr][cc];
            const pur = ev.cellPurity[rr][cc];
            const bTxt = bur ? '闷' : (vn + inv === 0 ? '孤' : (inv === 0 ? '✓' : String(pur)));
            ctx.beginPath();
            ctx.arc(cx + cellSize - 4, cy + 4, 10, 0, Math.PI * 2);
            ctx.fillStyle = (bur || (inv > 0 && pur < 65)) ? '#D63A49' : pal.badge;
            ctx.fill();
            ctx.fillStyle = '#FFFFFF';
            ctx.textAlign = 'center';
            ctx.font = 'bold 10px sans-serif';
            ctx.fillText(bTxt, cx + cellSize - 4, cy + 8);
          },
        });
      });
    });

    exportBlueprintCanvas({
      headerTitle: `🌸 星布谷地 · ${sp.name}杂交最优蓝图`,
      headerSubtitle: `日均期望 ${totalExp.toFixed(1)} 芽（新色~${totalNew.toFixed(1)}） ｜ 共 ${cards.length} 片花圃 ｜ 务必找4好友浇满水！`,
      headerColors: ['#E25484', '#6C56CF'],
      headerHeight: 68,
      headerRadius: 16,
      headerTopGap: 98,
      padX: 36,
      cardHeadH: 56,
      cardPad: 26,
      cardGap: 20,
      rulerW: 36,
      rulerH: 26,
      rulerOffsetX: 28,
      rulerOffsetY: 16,
      footerText: `🌱 重要：每片外围 1 圈请预留可出芽地面（草地/幼苗图标沙土路），严禁 2/3 排 AABB ｜ ${meta ? meta.footerNote : ''}`,
      footerColor: '#16734E',
      cards,
      downloadName: `星布谷地_${sp.name}_期望${totalExp.toFixed(1)}芽.png`,
      toastMsg: '✅ 已保存高清 PNG 鲜花蓝图！',
    });
  }

  function exportCropPNG() {
    const data = root.Starfarm.data;
    const store = root.Starfarm.store;
    const auraToneMeta = (root.Starfarm.cropSolver && root.Starfarm.cropSolver.AURA_TONE_META) || {};
    data.preloadCropImages();
    const plan = store.state.currentCropPlan;
    if (!plan || !plan.patches.length) return;
    const validPatches = plan.patches.filter(p => p.grid && p.grid.length > 0);
    if (!validPatches.length) return root.Starfarm.shell.showToast('当前没有可导出的农田阵型');

    const meta = data.getSiteMeta();
    const cards = validPatches.map(p => ({
      title: `${p.badge}  ${p.title}`,
      H: p.eval.H,
      W: p.eval.W,
      drawCell(ctx, r, c, cx, cy, cellSize) {
        const cell = p.grid[r][c];
        if (!cell) return;
        if (cell.role === 'blocked') {
          roundRect(ctx, cx, cy, cellSize, cellSize, 10);
          ctx.fillStyle = '#ECEDF0';
          ctx.fill();
          ctx.strokeStyle = '#B8BEC8';
          ctx.lineWidth = 1.5;
          ctx.setLineDash([4, 3]);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.fillStyle = '#6B7280';
          ctx.textAlign = 'center';
          ctx.font = 'bold 16px "Microsoft YaHei", sans-serif';
          ctx.fillText('×', cx + cellSize / 2, cy + cellSize / 2 + 2);
          ctx.font = 'bold 9px "Microsoft YaHei", sans-serif';
          ctx.fillText('不可种', cx + cellSize / 2, cy + cellSize - 8);
          return;
        }
        if (cell.role === 'flower') {
          const tm = auraToneMeta[cell.tone] || { bg: '#FFF2F6', border: '#F5B5C6', color: '#C74265', short: '花' };
          roundRect(ctx, cx, cy, cellSize, cellSize, 10);
          ctx.fillStyle = tm.bg;
          ctx.fill();
          ctx.strokeStyle = tm.border;
          ctx.lineWidth = 1.5;
          ctx.setLineDash([4, 3]);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.fillStyle = tm.color;
          ctx.textAlign = 'center';
          ctx.font = 'bold 12px "Microsoft YaHei", sans-serif';
          ctx.fillText(tm.short, cx + cellSize / 2, cy + cellSize / 2 + 4);
          return;
        }
        const crop = data.getCrop(cell.cropId);
        const m = p.eval.meta[r][c];
        roundRect(ctx, cx, cy, cellSize, cellSize, 10);
        ctx.fillStyle = crop.bg;
        ctx.fill();
        ctx.strokeStyle = m.fert === 'premium' ? '#7848CC' : crop.border;
        ctx.lineWidth = m.fert === 'premium' ? 2.1 : 1.5;
        ctx.stroke();

        const img = data.getCropImage(crop.id);
        if (img && img.complete && img.naturalWidth > 0) {
          ctx.drawImage(img, cx + 10, cy + 10, cellSize - 20, cellSize - 20);
        } else {
          ctx.fillStyle = crop.color;
          ctx.textAlign = 'center';
          ctx.font = 'bold 14px "Microsoft YaHei", sans-serif';
          ctx.fillText(crop.short, cx + cellSize / 2, cy + cellSize / 2 + 5);
        }

        let tag = m.fert === 'premium' ? '精' : '硕';
        let bg = m.fert === 'premium' ? '#7848CC' : '#257AC4';
        if (p.mode === 'fruitking') {
          if (cell.role === 'bountiful') { tag = '丰'; bg = '#D98512'; }
          else if (cell.role === 'exotic') { tag = '奇'; bg = '#D64576'; }
        }
        ctx.beginPath();
        ctx.arc(cx + cellSize - 4, cy + 4, 10.5, 0, Math.PI * 2);
        ctx.fillStyle = bg;
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.textAlign = 'center';
        ctx.font = 'bold 9.5px "Microsoft YaHei", sans-serif';
        ctx.fillText(tag, cx + cellSize - 4, cy + 7.5);
      },
    }));

    const headSummary = plan.goal === 'fruitking'
      ? `独立果王 ${plan.summary.totalFkUnits || 0} 组（2+1 L形）｜ 耕地 ${plan.summary.totalPlots}/${plan.maxPlots} 格 ｜ 围花 ${plan.summary.totalFkFlowers || 0} 朵（不占耕地）`
      : `全场精品提质肥 ${plan.summary.totalPremium} 袋 ｜ 硕果累累肥 ${plan.summary.totalBountifulFert} 袋 ｜ 满 8/8 核心 ${plan.summary.totalFull8} 格`;

    exportBlueprintCanvas({
      headerTitle: `🌾 星布谷地 · 农田最优排阵（总上限 ${plan.maxPlots} 格 · 共 ${plan.patches.length} 片）`,
      headerSubtitle: headSummary,
      headerColors: ['#1E8E62', '#257AC4'],
      footerText: plan.goal === 'fruitking'
        ? `图例：丰/奇=成熟母株 ｜ 精=精品提质肥 ｜ ×=不可种植路面 ｜ 同色树/灌木/带果作物亦可替代鲜花 ｜ ${meta ? meta.footerNote : ''}`
        : `图例：紫「精」=精品提质肥 ｜ 蓝「硕」=硕果累累肥 ｜ ${meta ? meta.footerNote : ''}`,
      cards,
      downloadName: `星布谷地_农田排阵_${plan.maxPlots}格.png`,
      toastMsg: '✅ 已保存高清 PNG 农田蓝图！',
    });
  }

  root.Starfarm = root.Starfarm || {};
  root.Starfarm.exporter = {
    roundRect,
    exportBlueprintCanvas,
    exportFlowerPNG,
    exportCropPNG,
  };
})(typeof window !== 'undefined' ? window : globalThis);
