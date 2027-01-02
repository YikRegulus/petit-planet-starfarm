#!/usr/bin/env node
/**
 * 《星布谷地》（Petit Planet）鲜花杂交 M6 统一命令行求解与校验工具
 *
 * 直接复用 src/solver.js 与 data/flowers.json（与网页端 100% 同源）。
 *
 * 子命令：
 *   list   列出全部花种与花色 ID/中文简称
 *   plan   按花种与库存自动分区排阵（支持 dual_align / max_exp / wbwb）
 *   solve  单区任意数量双色异色或同色自交求解
 *   eval   精确校验给定二维网格的 M6 期望产出、纯净度、同色干扰与闷死数
 */

'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const solver = require(path.join(ROOT, 'src', 'solver.js'));
const flowersData = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'flowers.json'), 'utf8'));
const SPECIES = flowersData.FLOWER_SPECIES || [];

function parseArgs(argv) {
  const cmd = argv[0] || 'help';
  const opts = {};
  for (let i = 1; i < argv.length; i++) {
    const tok = argv[i];
    if (!tok.startsWith('--')) continue;
    const eq = tok.indexOf('=');
    if (eq !== -1) {
      opts[tok.slice(2, eq)] = tok.slice(eq + 1);
    } else {
      const key = tok.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith('--')) { opts[key] = next; i++; }
      else opts[key] = true;
    }
  }
  return { cmd, opts };
}

function printHelp() {
  console.log(`
《星布谷地》鲜花杂交 M6 求解 CLI (petit-planet-starfarm/scripts/flower-cli.js)

用法：
  node flower-cli.js list [--json]
  node flower-cli.js plan  --species <id|中文名> --counts <k=v,...> [选项]
  node flower-cli.js solve --mode <cross|self|cross_strict> --a <数> [--b <数>] [选项]
  node flower-cli.js eval  --mode <cross|self|cross_strict> (--grid <行1/行2/...> | --file <路径>) [选项]

通用选项：
  --layout <free|patch>         布局模式（默认 free；指定 --width/--height 时自动切为 patch）
  --width <列数>                单片最大列数（宽）
  --height <行数>               单片最大行数（高）
  --style <dual_align|max_exp|wbwb>  偏好：dual_align=省地好浇水 AB 对齐双排（默认，余白自动封白口/切段至 4包2，防串粉退回 WBWB），max_exp=省花最大期望（竖摆独立 1v1，1:1 省白花一壶 2 对），wbwb=0 干扰单排直线
  --optional                    开启图鉴支线
  （严格防串粉已默认自动开启，同品质共用稀缺花色自动均分）
  --labelA / --labelB <字>      solve 打印简称
  --charA / --charB <字>        eval 解析字符
  --json                        输出纯 JSON
`.trim());
}

function findSpecies(query) {
  if (!query) return null;
  const q = String(query).trim().toLowerCase();
  return SPECIES.find(s => s.id.toLowerCase() === q || s.name.toLowerCase() === q || s.name.includes(query)) || null;
}

function parseCountsForSpecies(sp, raw) {
  const counts = {};
  for (const f of sp.flowers) counts[f.id] = 0;
  if (!raw) return counts;
  for (const p of String(raw).split(/[,，;\s]+/).filter(Boolean)) {
    const [kRaw, vRaw] = p.split(/[=:：]/);
    if (!kRaw || vRaw === undefined) continue;
    const k = kRaw.trim();
    const v = Math.max(0, parseInt(vRaw.trim(), 10) || 0);
    const flower = sp.flowers.find(f =>
      f.id.toLowerCase() === k.toLowerCase() || f.short === k || f.name === k || f.name.startsWith(k)
    );
    if (!flower) throw new Error(`花种「${sp.name}」中未找到花色「${k}」`);
    counts[flower.id] = v;
  }
  return counts;
}

function formatGrid(grid, labelA, labelB) {
  return grid.map(row => row.map(v => (!v ? '·' : (v === 'A' ? labelA : labelB))).join('  ')).join('\n');
}

function cmdList(opts) {
  if (opts.json) {
    console.log(JSON.stringify(SPECIES.map(s => ({
      id: s.id, name: s.name, category: s.category,
      flowers: s.flowers.map(f => ({ id: f.id, name: f.name, short: f.short, tier: f.tier })),
    })), null, 2));
    return;
  }
  for (const s of SPECIES) {
    console.log(`- ${s.id.padEnd(14)} ${s.name} [${s.category}] | ${s.flowers.map(f => `${f.id}(${f.short}/${f.tier})`).join(', ')}`);
  }
}

function cmdPlan(opts) {
  const sp = findSpecies(opts.species);
  if (!sp) { console.error('错误：请通过 --species 指定有效花种。'); process.exit(1); }
  const counts = parseCountsForSpecies(sp, opts.counts);
  const maxC = opts.width ? parseInt(opts.width, 10) : null;
  const maxR = opts.height ? parseInt(opts.height, 10) : null;
  const layoutMode = opts.layout || ((maxR || maxC) ? 'patch' : 'free');
  const optStyle = opts.style || 'dual_align';
  const plan = solver.planSpecies(sp, counts, {
    layoutMode, patchR: maxR, patchC: maxC, optStyle,
    includeOptional: !!opts.optional,
    strictAntiLeak: true,
  });

  if (opts.json) { console.log(JSON.stringify(plan, null, 2)); return; }

  const isMaxExp = ['max_exp', 'wbwbw', 'pair1v1', '1v1', '5cell'].includes(optStyle);
  const styleLabel = isMaxExp
    ? '省花最大期望 (竖摆独立1v1)'
    : (optStyle === 'wbwb' ? '0 干扰单排直线 (WBWB)' : '省地好浇水 (AB对齐双排自适应)');
  console.log(`=== ${sp.name} 排阵结果（${layoutMode === 'free' ? '纯自由' : `约束 宽${maxC || '不限'}×高${maxR || '不限'}`} | ${styleLabel}）===`);
  console.log(`日均期望总产出：${plan.expectedChildren} 芽（新色 ~${plan.expectedNew}）｜ 按品质合计：白${plan.expectedByTier.C} / 蓝${plan.expectedByTier.B} / 紫${plan.expectedByTier.A} / 金${plan.expectedByTier.S}`);
  const remList = sp.flowers.filter(f => (plan.remaining[f.id] || 0) > 0).map(f => `${f.name}${plan.remaining[f.id]}`);
  if (remList.length) console.log(`结余：${remList.join('、')}`);
  console.log('');

  plan.zones.forEach((z, idx) => {
    const isSelf = z.mode === 'self';
    const title = isSelf
      ? `${z.nA}${z.flowerA.short}（自交）→ ${z.recipe.outName}`
      : `${z.nA}${z.flowerA.short} + ${z.nB}${z.flowerB.short} → ${z.recipe.outName}`;
    console.log(`【第 ${idx + 1} 区 · ${z.recipe.outTier}级】${title} ｜ 期望 ${z.expectedChildren} 芽（新色 ${z.expectedNew}）｜ 闷死 ${z.totalBuried}${z.trimmedInfo ? ` ｜ ${z.trimmedInfo}` : ''}`);
    z.patches.forEach((p, pi) => {
      const ev = p.eval;
      console.log(`  第 ${pi + 1} 片 (${ev.H}×${ev.W}, tag=${p.tag}, 期望=${ev.expectedChildren}芽, 纯净度=${ev.avgPurity}%, 干扰=${ev.invalidEdges}):`);
      console.log(formatGrid(p.grid, z.flowerA.short, isSelf ? z.flowerA.short : z.flowerB.short).split('\n').map(l => '    ' + l).join('\n'));
    });
    console.log('');
  });
}

function cmdSolve(opts) {
  const mode = opts.mode || 'cross';
  const nA = parseInt(opts.a, 10) || 0;
  const nB = mode === 'self' ? 0 : (parseInt(opts.b, 10) || 0);
  const maxC = opts.width ? parseInt(opts.width, 10) : null;
  const maxR = opts.height ? parseInt(opts.height, 10) : null;
  const optStyle = opts.style || 'dual_align';
  const labelA = opts.labelA || 'A';
  const labelB = opts.labelB || 'B';
  const sol = solver.solveZone({ nA, nB, mode, maxR, maxC, optStyle, allowRotate: true });
  if (!sol) { console.error('未能求出可行解。'); process.exit(1); }
  if (opts.json) { console.log(JSON.stringify(sol, null, 2)); return; }
  const ev = sol.eval;
  console.log(`模式: ${mode} | 阵型: ${sol.tag} | 占地: ${ev.H}×${ev.W} | 期望产出: ${ev.expectedChildren} 芽（新色 ${ev.expectedNew}） | 单稀缺产率: ${(ev.perRare * 100).toFixed(1)}% | 纯净度: ${ev.avgPurity}% | 干扰边: ${ev.invalidEdges} | 闷死: ${ev.buried}`);
  console.log(formatGrid(sol.grid, labelA, labelB));
}

function cmdEval(opts) {
  const mode = opts.mode || 'cross';
  const charA = opts.charA || 'A';
  const charB = opts.charB || 'B';
  let raw = '';
  if (opts.grid) raw = String(opts.grid).replace(/\//g, '\n');
  else if (opts.file) raw = fs.readFileSync(path.resolve(opts.file), 'utf8');
  else { console.error('请提供 --grid 或 --file。'); process.exit(1); }

  const lines = raw.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  let ca = charA, cb = charB;
  const bothPresent = lines.some(l => l.includes(charA)) && (mode === 'self' || lines.some(l => l.includes(charB)));
  if (!bothPresent) {
    const uniq = [...new Set(lines.join('').replace(/[·.\s#]/g, '').split(''))];
    if (uniq.length >= 1) ca = uniq[0];
    if (uniq.length >= 2) cb = uniq[1];
  }
  const maxW = Math.max(...lines.map(l => l.length));
  const grid = lines.map(l => {
    const row = Array(maxW).fill(null);
    for (let c = 0; c < l.length; c++) {
      const ch = l[c];
      if (ch === ca) row[c] = 'A';
      else if (mode !== 'self' && ch === cb) row[c] = 'B';
    }
    return row;
  });

  const ev = solver.evaluateGrid(grid, mode);
  if (opts.json) { console.log(JSON.stringify(ev, null, 2)); return; }
  console.log(`校验结果 (${mode}): 占地 ${ev.H}×${ev.W} | ${ca}=${ev.countA}${mode === 'self' ? '' : `, ${cb}=${ev.countB}`} | 期望产出=${ev.expectedChildren}芽 (新色~${ev.expectedNew}) | 单稀缺产率=${(ev.perRare * 100).toFixed(1)}% | 纯净度=${ev.avgPurity}% | 同色干扰边=${ev.invalidEdges} | 闷死=${ev.buried}`);
}

const { cmd, opts } = parseArgs(process.argv.slice(2));
if (cmd === 'list') cmdList(opts);
else if (cmd === 'plan') cmdPlan(opts);
else if (cmd === 'solve') cmdSolve(opts);
else if (cmd === 'eval') cmdEval(opts);
else printHelp();
