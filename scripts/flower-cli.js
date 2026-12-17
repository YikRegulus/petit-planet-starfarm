#!/usr/bin/env node
/**
 * 《星布谷地》（Petit Planet）鲜花杂交统一命令行求解与校验工具
 *
 * 直接复用 src/solver.js 与 data/flowers.json（与网页端 100% 同源，永不漂移），
 * 供玩家命令行与任意 AI Agent（Antigravity / Claude Code / Codex / Cursor 等）统一调用。
 *
 * 子命令：
 *   list   列出全部花种、花色 ID/中文简称与杂交配方
 *   plan   按花种与库存自动分区排阵（支持纯自由 / 单片限宽限高 / 支线裁剪 / 共用母本混排 / 深度寻优）
 *   solve  单区任意数量双色异色或同色自交求解（支持 --deep 大花田深度 SA）
 *   eval   精确校验给定二维网格的判定次数、闷死株数、最大抢洞热力与花株计数
 *
 * 示例：
 *   node petit-planet-starfarm/scripts/flower-cli.js list
 *   node petit-planet-starfarm/scripts/flower-cli.js plan --species 冰凌花 --counts 白=48,橙=46,奶黄=4 --style max --deep
 *   node petit-planet-starfarm/scripts/flower-cli.js plan --species iceflower --counts white=40,orange=12,red=30 --layout patch --width 6 --optional
 *   node petit-planet-starfarm/scripts/flower-cli.js solve --mode cross --a 4 --b 18 --labelA 黄 --labelB 白
 *   node petit-planet-starfarm/scripts/flower-cli.js eval --mode cross --grid "BBBBB/BA.AB/BBBBB/BABAB/B.B.B"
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
  const pos = [];
  for (let i = 1; i < argv.length; i++) {
    const tok = argv[i];
    if (tok.startsWith('--')) {
      const eq = tok.indexOf('=');
      if (eq !== -1) {
        opts[tok.slice(2, eq)] = tok.slice(eq + 1);
      } else {
        const key = tok.slice(2);
        const next = argv[i + 1];
        if (next && !next.startsWith('--')) {
          opts[key] = next;
          i++;
        } else {
          opts[key] = true;
        }
      }
    } else {
      pos.push(tok);
    }
  }
  return { cmd, opts, pos };
}

function printHelp() {
  console.log(`
《星布谷地》鲜花杂交统一求解 CLI (petit-planet-starfarm/scripts/flower-cli.js)

用法：
  node flower-cli.js list [--json]
  node flower-cli.js plan  --species <id|中文名> --counts <k=v,...> [选项]
  node flower-cli.js solve --mode <cross|self|cross_strict> --a <数> [--b <数>] [选项]
  node flower-cli.js eval  --mode <cross|self|cross_strict> (--grid <行1/行2/...> | --file <路径>) [选项]

通用选项：
  --layout <free|patch>   布局模式（默认 free；指定 --width 或 --height 时自动切为 patch）
  --width <列数>          单片/单边最大列数（宽）
  --height <行数>         单片/单边最大行数（高）
  --style <max|neat|fusion> 排阵偏好：max=极限判定（默认），neat=强化规整防抢洞（自交固定 2×K），fusion=融合择优（7包1岛式升级+交替双排+dead/zero约束，判定优先兼顾防抢洞）
  --optional              开启图鉴支线（自动按较少花上限裁剪溢出花）
  --strict                开启严格防串粉模式（禁止带自交高阶亲本 8 邻域相邻）
  --mix-hub               开启同花种「共用母本混排」（仅对无串粉同母本配方生效）
  --deep                  深度寻优：对 >75 株大花区也运行多框高步数 SA + 堆叠双排对比
  --labelA <字>           solve 打印时 A 花显示简称（默认 A）
  --labelB <字>           solve 打印时 B 花显示简称（默认 B）
  --charA <字>            eval 解析网格时 A 花字符（默认 A）
  --charB <字>            eval 解析网格时 B 花字符（默认 B）
  --json                  以纯 JSON 输出完整结果，方便程序/Agent 解析
`.trim());
}

function findSpecies(query) {
  if (!query) return null;
  const q = String(query).trim().toLowerCase();
  return SPECIES.find(s =>
    s.id.toLowerCase() === q ||
    s.name.toLowerCase() === q ||
    s.name.includes(query)
  ) || null;
}

function parseCountsForSpecies(sp, raw) {
  const counts = {};
  for (const f of sp.flowers) counts[f.id] = 0;
  if (!raw) return counts;
  const pairs = String(raw).split(/[,，;\s]+/).filter(Boolean);
  for (const p of pairs) {
    const [kRaw, vRaw] = p.split(/[=:：]/);
    if (!kRaw || vRaw === undefined) continue;
    const k = kRaw.trim();
    const v = Math.max(0, parseInt(vRaw.trim(), 10) || 0);
    const flower = sp.flowers.find(f =>
      f.id.toLowerCase() === k.toLowerCase() ||
      f.short === k ||
      f.name === k ||
      f.name.startsWith(k)
    );
    if (!flower) {
      throw new Error(`花种「${sp.name}」中未找到花色「${k}」，可选：${sp.flowers.map(f => `${f.id}(${f.short})`).join(', ')}`);
    }
    counts[flower.id] = v;
  }
  return counts;
}

function formatGrid(grid, labelA, labelB) {
  return grid.map(row =>
    row.map(v => {
      if (!v) return '·';
      if (v === 'A') return labelA;
      if (v === 'B') return labelB;
      return v;
    }).join('  ')
  ).join('\n');
}

function formatHubGrid(grid, hubLabel, partners) {
  const symMap = { H: hubLabel };
  for (const pm of partners) symMap[pm.sym] = pm.flower.short;
  return grid.map(row =>
    row.map(v => (v ? (symMap[v] || v) : '·')).join('  ')
  ).join('\n');
}

/**
 * 深度求解单区：在 solveZone 基础上，对大花田（含 >75 株）追加多框高步数 SA 搜索，保证 0 闷死且不低于标准解
 */
function deepSolveZone({ nA, nB, mode, maxR = null, maxC = null, optStyle = 'max', allowRotate = true }) {
  let base = solver.solveZone({ nA, nB, mode, maxR, maxC, optStyle, allowRotate });
  if (!base) return null;

  let swapped = false;
  let a = nA, b = nB;
  if (mode === 'cross' && a > b) {
    swapped = true;
    [a, b] = [b, a];
  }
  const total = mode === 'self' ? a : (a + b);
  const targetArea = Math.ceil(total * (mode === 'cross_strict' ? 1.45 : 1.28));
  const sq = Math.max(2, Math.round(Math.sqrt(targetArea)));
  const hSet = new Set([sq - 2, sq - 1, sq, sq + 1, sq + 2]);
  if (maxR) hSet.add(maxR);
  if (maxC) {
    const hC = Math.max(2, Math.ceil(targetArea / maxC));
    hSet.add(hC); hSet.add(hC + 1); hSet.add(hC + 2);
  }

  const boxes = [];
  const seen = new Set();
  for (const h0 of hSet) {
    if (h0 < 2) continue;
    if (maxR && h0 > maxR) continue;
    const w0 = Math.max(2, Math.ceil(targetArea / h0));
    const w = (maxC && w0 > maxC) ? maxC : w0;
    if (h0 * w < total + 1) continue;
    const key = `${h0}x${w}`;
    if (!seen.has(key)) { seen.add(key); boxes.push([h0, w]); }
  }

  const trials = total <= 50 ? 8 : 5;
  const steps = total <= 50 ? 6000 : 16000;
  let best = base;

  for (const [h, w] of boxes.slice(0, 6)) {
    const seed = a * 1009 + b * 9173 + h * 37 + w * 13 + 997;
    let sg = solver.runFastSA(h, w, a, mode === 'self' ? 0 : b, mode, optStyle, trials, steps, seed);
    if (!sg) continue;
    const cands = [sg];
    if (allowRotate) cands.push(solver.rotateGrid90(sg));
    for (let cand of cands) {
      if (!solver.fitsBounds(cand, maxR, maxC)) continue;
      if (swapped) {
        cand = cand.map(row => row.map(v => (v === 'A' ? 'B' : (v === 'B' ? 'A' : null))));
      }
      const ev = solver.evaluateGrid(cand, mode);
      if (ev.countA !== nA || (mode !== 'self' && ev.countB !== nB)) continue;
      if (mode === 'cross_strict' && ev.selfLeakRolls > 0) continue;
      if (ev.buried === 0 && ev.totalRolls > best.eval.totalRolls) {
        best = { grid: cand, eval: ev, tag: 'sa_deep' };
      }
    }
  }
  return best;
}

function cmdList(opts) {
  if (opts.json) {
    console.log(JSON.stringify(SPECIES.map(s => ({
      id: s.id,
      name: s.name,
      category: s.category,
      flowers: s.flowers.map(f => ({ id: f.id, name: f.name, short: f.short, tier: f.tier, role: f.role })),
      recipes: s.recipes.map(r => ({ id: r.id, a: r.a, b: r.b, mode: r.mode, outName: r.outName, outTier: r.outTier, optional: !!r.optional })),
    })), null, 2));
    return;
  }
  for (const s of SPECIES) {
    const flw = s.flowers.map(f => `${f.id}(${f.short}/${f.tier})`).join(', ');
    console.log(`- ${s.id.padEnd(14)} ${s.name} [${s.category}] | 花色: ${flw}`);
  }
}

function cmdPlan(opts) {
  const sp = findSpecies(opts.species);
  if (!sp) {
    console.error('错误：请通过 --species 指定有效花种（运行 `list` 查看全部花种）。');
    process.exit(1);
  }
  const counts = parseCountsForSpecies(sp, opts.counts);
  const maxC = opts.width ? parseInt(opts.width, 10) : null;
  const maxR = opts.height ? parseInt(opts.height, 10) : null;
  const layoutMode = opts.layout || ((maxR || maxC) ? 'patch' : 'free');
  const optStyle = opts.style === 'neat' ? 'neat' : (opts.style === 'fusion' ? 'fusion' : 'max');
  const includeOptional = !!opts.optional;
  const strictAntiLeak = !!opts.strict;
  const mixSharedHub = !!opts['mix-hub'];
  const deep = !!opts.deep;

  const plan = solver.planSpecies(sp, counts, {
    layoutMode,
    patchR: maxR,
    patchC: maxC,
    optStyle,
    includeOptional,
    strictAntiLeak,
    mixSharedHub,
  });

  // 若开启 --deep，对非混排的单区（尤其是 >75 株大区）做深度 SA 强化
  if (deep && !(layoutMode === 'patch' && maxR && maxC)) {
    let deltaTotal = 0;
    for (const z of plan.zones) {
      if (z.isHubMix || z.patches.length !== 1) continue;
      const better = deepSolveZone({
        nA: z.nA,
        nB: z.nB,
        mode: z.mode,
        maxR: layoutMode === 'patch' ? maxR : null,
        maxC: layoutMode === 'patch' ? maxC : null,
        optStyle,
        allowRotate: true,
      });
      if (better && better.eval.totalRolls > z.totalRolls) {
        deltaTotal += better.eval.totalRolls - z.totalRolls;
        z.patches[0].grid = better.grid;
        z.patches[0].eval = better.eval;
        z.patches[0].tag = better.tag;
        z.grid = better.grid;
        z.eval = better.eval;
        z.totalRolls = better.eval.totalRolls;
        z.totalBuried = better.eval.buried;
      }
    }
    plan.totalRolls += deltaTotal;
  }

  if (opts.json) {
    console.log(JSON.stringify(plan, null, 2));
    return;
  }

  const totalUsed = Object.values(plan.used).reduce((a, b) => a + b, 0);
  const avg = totalUsed > 0 ? (plan.totalRolls / totalUsed).toFixed(2) : '0.00';
  console.log(`=== ${sp.name} 排阵结果（${layoutMode === 'free' ? '纯自由' : `约束 宽${maxC || '不限'}×高${maxR || '不限'}`} | ${optStyle === 'max' ? '极限判定' : (optStyle === 'fusion' ? '融合择优' : '规整防抢洞')}${deep ? ' + 深度寻优' : ''}）===`);
  console.log(`总有效有向判定：${plan.totalRolls} 次（实种 ${totalUsed} 株，株均 ${avg} 次）`);
  console.log(`已用：${Object.entries(plan.used).filter(([, v]) => v > 0).map(([k, v]) => `${k}=${v}`).join(', ') || '无'}`);
  const remList = Object.entries(plan.remaining).filter(([, v]) => v > 0);
  console.log(`结余：${remList.length ? remList.map(([k, v]) => `${k}=${v}`).join(', ') : '全部用完'}`);
  console.log('');

  plan.zones.forEach((z, idx) => {
    if (z.isHubMix) {
      console.log(`【第 ${idx + 1} 区 · 共用母本混排】母本 ${z.nH} 朵${z.hubFlower.short} + ${z.partners.map(pm => `${pm.count} 朵${pm.flower.short}`).join(' + ')} → 合计 ${z.totalRolls} 次判定（闷死 ${z.totalBuried}）`);
      z.patches.forEach((p, pi) => {
        console.log(`  第 ${pi + 1} 片 (${p.eval.H}×${p.eval.W}, ${p.eval.totalRolls} 次, maxHoleLoad=${p.eval.maxHoleLoad}):`);
        console.log(formatHubGrid(p.grid, z.hubFlower.short, z.partners));
      });
    } else {
      const title = z.mode === 'self'
        ? `${z.nA} 朵${z.flowerA.short}（纯自交）→ ${z.recipe.outName}`
        : `${z.nA} 朵${z.flowerA.short} + ${z.nB} 朵${z.flowerB.short} → ${z.recipe.outName}`;
      console.log(`【第 ${idx + 1} 区 · ${z.recipe.outTier}级】${title} ｜ 合计 ${z.totalRolls} 次判定 ｜ 闷死 ${z.totalBuried}${z.trimmedInfo ? ` ｜ ${z.trimmedInfo}` : ''}`);
      z.patches.forEach((p, pi) => {
        console.log(`  第 ${pi + 1} 片 (${p.eval.H}×${p.eval.W}, ${p.eval.totalRolls} 次, tag=${p.tag}, maxHoleLoad=${p.eval.maxHoleLoad}):`);
        console.log(formatGrid(p.grid, z.flowerA.short, z.flowerB ? z.flowerB.short : 'B'));
      });
    }
    console.log('');
  });
}

function cmdSolve(opts) {
  const mode = opts.mode || 'cross';
  const nA = parseInt(opts.a || '0', 10);
  const nB = mode === 'self' ? 0 : parseInt(opts.b || '0', 10);
  const maxC = opts.width ? parseInt(opts.width, 10) : null;
  const maxR = opts.height ? parseInt(opts.height, 10) : null;
  const optStyle = opts.style === 'neat' ? 'neat' : (opts.style === 'fusion' ? 'fusion' : 'max');
  const labelA = opts.labelA || 'A';
  const labelB = opts.labelB || 'B';

  const res = opts.deep
    ? deepSolveZone({ nA, nB, mode, maxR, maxC, optStyle, allowRotate: true })
    : solver.solveZone({ nA, nB, mode, maxR, maxC, optStyle, allowRotate: true });

  if (!res) {
    console.error('无合法解，请检查参数（--a / --b / --width / --height）。');
    process.exit(1);
  }

  if (opts.json) {
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  const ev = res.eval;
  console.log(`模式: ${mode} | 规模: ${ev.countA}${labelA}${mode === 'self' ? '' : '+' + ev.countB + labelB} | 占地: ${ev.H}×${ev.W} | 有效判定: ${ev.totalRolls} 次 (${labelA}${ev.rollsA}${mode === 'self' ? '' : '+' + labelB + ev.rollsB}) | 闷死: ${ev.buried} | 最大抢洞: ${ev.maxHoleLoad} | tag: ${res.tag}`);
  console.log(formatGrid(res.grid, labelA, labelB));
}

function cmdEval(opts) {
  const mode = opts.mode || 'cross';
  const charA = opts.charA || 'A';
  const charB = opts.charB || 'B';
  let raw = opts.grid;
  if (opts.file) raw = fs.readFileSync(path.resolve(opts.file), 'utf8');
  if (!raw) {
    console.error('错误：请提供 --grid "行1/行2/..." 或 --file <路径>。');
    process.exit(1);
  }

  const lines = String(raw).trim().split(/[\r\n/]+/).map(s => s.trim()).filter(Boolean);
  const grid = lines.map(line => {
    const tokens = /\s/.test(line) ? line.split(/\s+/) : Array.from(line);
    return tokens.map(t => {
      if (t === charA) return 'A';
      if (mode !== 'self' && t === charB) return 'B';
      if (t === '.' || t === '·' || t === '_' || t === '0') return null;
      return null;
    });
  });

  const maxW = Math.max(...grid.map(r => r.length));
  for (const r of grid) while (r.length < maxW) r.push(null);

  const ev = solver.evaluateGrid(grid, mode);
  if (opts.json) {
    console.log(JSON.stringify(ev, null, 2));
    return;
  }
  console.log(`校验结果 (${mode}): 占地 ${ev.H}×${ev.W} | ${charA}=${ev.countA}${mode === 'self' ? '' : `, ${charB}=${ev.countB}`} | 总有效判定=${ev.totalRolls} 次 (${charA}${ev.rollsA}${mode === 'self' ? '' : `+${charB}${ev.rollsB}`}) | 闷死=${ev.buried} | 串粉=${ev.selfLeakRolls} | 单空位花=${ev.singleEmptyCount} | 最大抢洞=${ev.maxHoleLoad}`);
}

const { cmd, opts } = parseArgs(process.argv.slice(2));
try {
  if (cmd === 'list') cmdList(opts);
  else if (cmd === 'plan') cmdPlan(opts);
  else if (cmd === 'solve') cmdSolve(opts);
  else if (cmd === 'eval') cmdEval(opts);
  else printHelp();
} catch (err) {
  console.error('执行失败:', err.message);
  process.exit(1);
}
