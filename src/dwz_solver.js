/**
 * dongwanzhi 金花杂交规划器 —— 原始求解核心（抽取自 https://dongwanzhi.com/ 页面内联脚本）
 * 含官方 presets 预设表（bidir 3101 条）。此文件为原站点算法忠实副本，仅做封装：
 *  - 将 window.FLOWER_PRESETS 改为模块内局部变量
 *  - 暴露标准化 API：solveCross / solveSelf，返回 o/w 字符网格（A=较少方, B=较多方）
 * 抽取校验：20+28=184、4+28=56(3x15 岛式)、neat 20+28=168、自交20=92(2x10)
 */
(function (root) {
"use strict";
const _PRESETS_PACKED = root.__DWZ_PRESETS_PACKED__ || (typeof require === "function" ? require("./dwz_presets.js") : {});
const _B64_DEC = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_";
const _B64_MAP = new Int16Array(128).fill(-1);
for (let _i = 0; _i < _B64_DEC.length; _i++) _B64_MAP[_B64_DEC.charCodeAt(_i)] = _i;
const _presetCache = Object.create(null);
function _decodePreset(str) {
  const p1 = str.indexOf(";");
  const p2 = str.indexOf(";", p1 + 1);
  const sStr = str.slice(0, p1);
  const oStr = str.slice(p1 + 1, p2);
  const wStr = str.slice(p2 + 1);
  const dec = (s) => {
    const out = [];
    for (let i = 0; i < s.length; i += 2) out.push([_B64_MAP[s.charCodeAt(i)], _B64_MAP[s.charCodeAt(i + 1)]]);
    return out;
  };
  const obj = {};
  if (sStr !== "") obj.s = parseInt(sStr, 10);
  obj.o = dec(oStr);
  obj.w = dec(wStr);
  return obj;
}
const _bidirProxy = new Proxy(Object.create(null), {
  get(_, prop) {
    if (typeof prop !== "string") return undefined;
    if (_presetCache[prop]) return _presetCache[prop];
    const raw = _PRESETS_PACKED[prop];
    if (!raw) return undefined;
    return (_presetCache[prop] = _decodePreset(raw));
  },
  has(_, prop) { return typeof prop === "string" && Object.prototype.hasOwnProperty.call(_PRESETS_PACKED, prop); },
  ownKeys() { return Reflect.ownKeys(_PRESETS_PACKED); },
  getOwnPropertyDescriptor(_, prop) {
    if (!Object.prototype.hasOwnProperty.call(_PRESETS_PACKED, prop)) return undefined;
    return { enumerable: true, configurable: true, value: this.get(_, prop) };
  }
});
const FLOWER_PRESETS = { bidir: _bidirProxy };
const _0x1a0 = [[-1,-1],[-1,0],[-1,1],[0,-1],[0,1],[1,-1],[1,0],[1,1]];
const _0x1a1 = [0, 7, 11, 15, 19, 22, 27, 31, 35, 39, 43, 47, 51, 55, 59, 63];
let _0x1ae = { R: 0, C: 0, mode: 'perZone' };
let rushGold = false;
let beta3x = false;
let neatMode = false;
let splitBig = false;
function _0x1bd(r, c) { return (r + 200) * 1000 + (c + 200); }
function _0x1c0(nMain) {
if (nMain <= 0) return 0;
if (nMain < _0x1a1.length) return _0x1a1[nMain];
return nMain * 4 + 3;
}
function _0x1c1(nMain, cpr) {
const O = [];
let r = 0, rem = nMain;
while (rem > 0) {
const take = Math.min(rem, cpr);
let c = 0;
for (let i = 0; i < take; i++) {
O.push([r, c]);
c += (i % 2 === 1) ? 2 : 1;
}
rem -= take;
r += 2;
}
return O;
}
function _0x1c2(nMain, cols) {
const O = [];
for (let i = 0; i < nMain; i++) O.push([2 * Math.floor(i / cols), 2 * (i % cols)]);
return O;
}
function _0x1c3(nMain) {
const O = [];
for (let i = 0; i < nMain; i++) O.push([i % 2, 2 * Math.floor(i / 2)]);
return O;
}
function _0x1c4(O, W) {
const oSet = new Set(O.map(p => _0x1bd(p[0], p[1])));
const wSet = new Set(W.map(p => _0x1bd(p[0], p[1])));
const emptyAdj = new Set();
let oSc = 0, wSc = 0, dead = 0, zeroO = 0;
for (let i = 0; i < O.length; i++) {
const [x, y] = O[i];
let hasE = false, wc = 0;
for (let d = 0; d < 8; d++) {
const nk = _0x1bd(x + _0x1a0[d][0], y + _0x1a0[d][1]);
if (wSet.has(nk)) wc++;
else if (!oSet.has(nk)) { hasE = true; emptyAdj.add(nk); }
}
if (wc === 0) zeroO++;
if (hasE) oSc += wc;
else if (wc > 0) dead++;
}
for (let i = 0; i < W.length; i++) {
const [x, y] = W[i];
let hasE = false, oc = 0;
for (let d = 0; d < 8; d++) {
const nk = _0x1bd(x + _0x1a0[d][0], y + _0x1a0[d][1]);
if (oSet.has(nk)) oc++;
else if (!wSet.has(nk)) { hasE = true; emptyAdj.add(nk); }
}
if (hasE) wSc += oc;
else if (oc > 0) dead++;
}
return (oSc + wSc) - dead * 20 - zeroO * 3 + emptyAdj.size * 0.001;
}
function _0x1c5(Oin, W) {
const O = Oin.map(p => [p[0], p[1]]);
const wSet = new Set(W.map(p => _0x1bd(p[0], p[1])));
let curF = _0x1c4(O, W);
for (let pass = 0; pass < 2; pass++) {
let improved = false;
const oSet = new Set(O.map(p => _0x1bd(p[0], p[1])));
const candMap = new Map();
for (let i = 0; i < W.length; i++) {
const [wx, wy] = W[i];
for (let d = 0; d < 8; d++) {
const nx = wx + _0x1a0[d][0], ny = wy + _0x1a0[d][1];
const nk = _0x1bd(nx, ny);
if (!oSet.has(nk) && !wSet.has(nk)) candMap.set(nk, (candMap.get(nk) || 0) + 1);
}
}
const cands = [];
candMap.forEach((v, nk) => cands.push([Math.floor(nk / 1000) - 200, (nk % 1000) - 200, v, nk]));
cands.sort((a, b) => b[2] - a[2]);
const topCands = cands.slice(0, 18);
const order = O.map((p, idx) => {
let wc = 0;
for (let d = 0; d < 8; d++) if (wSet.has(_0x1bd(p[0] + _0x1a0[d][0], p[1] + _0x1a0[d][1]))) wc++;
return [idx, wc];
}).sort((a, b) => a[1] - b[1]);
for (let k = 0; k < Math.min(order.length, 16); k++) {
const idx = order[k][0];
const old = O[idx];
const oldK = _0x1bd(old[0], old[1]);
let bestP = null, bestF = curF;
for (let c = 0; c < topCands.length; c++) {
const [nx, ny, , nk] = topCands[c];
if (oSet.has(nk)) continue;
O[idx] = [nx, ny];
const nf = _0x1c4(O, W);
if (nf > bestF + 0.05) { bestF = nf; bestP = [nx, ny, nk]; }
}
if (bestP) {
oSet.delete(oldK); oSet.add(bestP[2]);
O[idx] = [bestP[0], bestP[1]];
curF = bestF;
improved = true;
} else {
O[idx] = old;
}
}
if (!improved) break;
}
return O;
}
function _0x1c6(O, nW) {
const oSet = new Set(O.map(p => _0x1bd(p[0], p[1])));
const occ = new Set(oSet);
const cnt = new Map();
for (let i = 0; i < O.length; i++) {
const [x, y] = O[i];
for (let d = 0; d < 8; d++) {
const nk = _0x1bd(x + _0x1a0[d][0], y + _0x1a0[d][1]);
if (!oSet.has(nk)) cnt.set(nk, (cnt.get(nk) || 0) + 1);
}
}
const cands = [];
cnt.forEach((v, nk) => cands.push([Math.floor(nk / 1000) - 200, (nk % 1000) - 200, v, nk]));
cands.sort((a, b) => b[2] - a[2]);
const W = [];
for (let step = 0; step < nW; step++) {
let bestIdx = -1, bestVal = -1e9, checked = 0;
for (let i = 0; i < cands.length; i++) {
const c = cands[i];
if (occ.has(c[3])) continue;
W.push([c[0], c[1]]);
const val = _0x1c4(O, W);
W.pop();
if (val > bestVal) { bestVal = val; bestIdx = i; }
checked++;
if (checked >= 22) break;
}
if (bestIdx === -1) break;
if (W.length > 0 && Math.floor(bestVal) <= Math.floor(_0x1c4(O, W))) break;
const chosen = cands[bestIdx];
W.push([chosen[0], chosen[1]]);
occ.add(chosen[3]);
}
return W;
}
function _0x1c7(nMain, nW) {
const presets = FLOWER_PRESETS && FLOWER_PRESETS.bidir;
if (presets && (nMain > 30 || nW > 60)) {
const k = Math.max(2, Math.ceil(nMain / 15), Math.ceil(nW / 50));
const o = [], w = [];
let rOff = 0;
let ok = true;
for (let i = 0; i < k; i++) {
const a = Math.floor(nMain / k) + (i < (nMain % k) ? 1 : 0);
const b = Math.floor(nW / k) + (i < (nW % k) ? 1 : 0);
const s = Math.min(a, b), l = Math.max(a, b);
const pr = presets[`${s}_${l}`];
if (!pr) { ok = false; break; }
const all = [...pr.o, ...pr.w];
let minR = 1e9, maxR = -1e9, minC = 1e9;
all.forEach(([r, c]) => { if (r < minR) minR = r; if (r > maxR) maxR = r; if (c < minC) minC = c; });
const oo = a <= b ? pr.o : pr.w;
const ww = a <= b ? pr.w : pr.o;
oo.forEach(([r, c]) => o.push([rOff + (r - minR), c - minC]));
ww.forEach(([r, c]) => w.push([rOff + (r - minR), c - minC]));
rOff += (maxR - minR + 1) + 2;
}
if (ok && o.length) return { o, w };
}
const candidatesO = [_0x1c1(nMain, 2), _0x1c3(nMain)];
const maxCols = Math.min(nMain, 7);
for (let cols = 1; cols <= maxCols; cols++) candidatesO.push(_0x1c2(nMain, cols));
const scored = [];
for (const O0 of candidatesO) {
const W = _0x1c6(O0, nW);
const f = _0x1c4(O0, W);
scored.push({ f, O: O0, W });
}
scored.sort((a, b) => b.f - a.f);
let bestF = -1e9, bestO = [], bestW = [];
for (let i = 0; i < Math.min(2, scored.length); i++) {
const O = _0x1c5(scored[i].O, scored[i].W);
const f = _0x1c4(O, scored[i].W);
if (f > bestF) { bestF = f; bestO = O; bestW = scored[i].W; }
}
return { o: bestO, w: bestW };
}
function _0x1c8(nMain, nW) {
const candidatesO = [];
for (const cpr of [2, 4, 6, 8, 10]) if (cpr <= nMain + 1) candidatesO.push(_0x1c1(nMain, cpr));
for (let cols = 2; cols <= Math.min(nMain, 8); cols++) candidatesO.push(_0x1c2(nMain, cols));
if (!candidatesO.length) candidatesO.push(_0x1c1(nMain, 2));
const scored = [];
for (const O0 of candidatesO) {
const W = _0x1c6(O0, nW);
const base = _0x1c4(O0, W);
const all = [...O0, ...W];
let minR = 1e9, maxR = -1e9, minC = 1e9, maxC = -1e9;
all.forEach(([r, c]) => { if (r < minR) minR = r; if (r > maxR) maxR = r; if (c < minC) minC = c; if (c > maxC) maxC = c; });
const f = Math.floor(base) - Math.abs((maxR - minR) - (maxC - minC)) * 0.002;
scored.push({ f, O: O0, W });
}
scored.sort((a, b) => b.f - a.f);
let bestF = -1e9, bestO = [], bestW = [];
for (let i = 0; i < Math.min(2, scored.length); i++) {
const O = _0x1c5(scored[i].O, scored[i].W);
const W = scored[i].W;
const base = _0x1c4(O, W);
const all = [...O, ...W];
let minR = 1e9, maxR = -1e9, minC = 1e9, maxC = -1e9;
all.forEach(([r, c]) => { if (r < minR) minR = r; if (r > maxR) maxR = r; if (c < minC) minC = c; if (c > maxC) maxC = c; });
const f = Math.floor(base) - Math.abs((maxR - minR) - (maxC - minC)) * 0.002;
if (f > bestF) { bestF = f; bestO = O; bestW = W; }
}
return { o: bestO, w: bestW };
}
function _0x1c9(raw) {
const oSet = new Set(raw.o.map(p => _0x1bd(p[0], p[1])));
const wSet = new Set(raw.w.map(p => _0x1bd(p[0], p[1])));
let score = 0, dead = 0, zero = 0;
for (const [x, y] of raw.o) {
let hasE = false, wc = 0;
for (let d = 0; d < 8; d++) {
const nk = _0x1bd(x + _0x1a0[d][0], y + _0x1a0[d][1]);
if (wSet.has(nk)) wc++;
else if (!oSet.has(nk)) hasE = true;
}
if (!hasE && wc > 0) dead++;
if (!hasE || wc === 0) zero++;
if (hasE) score += wc;
}
for (const [x, y] of raw.w) {
let hasE = false, oc = 0;
for (let d = 0; d < 8; d++) {
const nk = _0x1bd(x + _0x1a0[d][0], y + _0x1a0[d][1]);
if (oSet.has(nk)) oc++;
else if (!wSet.has(nk)) hasE = true;
}
if (!hasE && oc > 0) dead++;
if (!hasE || oc === 0) zero++;
if (hasE) score += oc;
}
return { score, dead, zero };
}
function _0x1ca(raw) {
const all = [...raw.o, ...raw.w];
if (!all.length) return { rows: 0, cols: 0 };
let minR = 1e9, maxR = -1e9, minC = 1e9, maxC = -1e9;
for (const [r, c] of all) {
if (r < minR) minR = r; if (r > maxR) maxR = r;
if (c < minC) minC = c; if (c > maxC) maxC = c;
}
return { rows: maxR - minR + 1, cols: maxC - minC + 1 };
}
function _0x1cb(raw) {
return {
o: raw.o.map(([r, c]) => [c, -r]),
w: raw.w.map(([r, c]) => [c, -r])
};
}
function _0x1cc(O, nW, maxR, maxC) {
const oSet = new Set(O.map(p => _0x1bd(p[0], p[1])));
const occ = new Set(oSet);
const cnt = new Map();
for (let i = 0; i < O.length; i++) {
const [x, y] = O[i];
for (let d = 0; d < 8; d++) {
const nx = x + _0x1a0[d][0], ny = y + _0x1a0[d][1];
if (nx < 0 || nx >= maxR || ny < 0 || ny >= maxC) continue;
const nk = _0x1bd(nx, ny);
if (!oSet.has(nk)) cnt.set(nk, (cnt.get(nk) || 0) + 1);
}
}
const cands = [];
cnt.forEach((v, nk) => cands.push([Math.floor(nk / 1000) - 200, (nk % 1000) - 200, v, nk]));
cands.sort((a, b) => b[2] - a[2]);
const W = [];
for (let step = 0; step < nW; step++) {
let bestIdx = -1, bestVal = -1e9, checked = 0;
for (let i = 0; i < cands.length; i++) {
const c = cands[i];
if (occ.has(c[3])) continue;
W.push([c[0], c[1]]);
const val = _0x1c4(O, W);
W.pop();
if (val > bestVal) { bestVal = val; bestIdx = i; }
checked++;
if (checked >= 22) break;
}
if (bestIdx === -1) break;
if (W.length > 0 && Math.floor(bestVal) <= Math.floor(_0x1c4(O, W))) break;
const chosen = cands[bestIdx];
W.push([chosen[0], chosen[1]]);
occ.add(chosen[3]);
}
return W;
}
function _0x1cd(Oin, W, maxR, maxC) {
const O = Oin.map(p => [p[0], p[1]]);
const wSet = new Set(W.map(p => _0x1bd(p[0], p[1])));
let curF = _0x1c4(O, W);
for (let pass = 0; pass < 2; pass++) {
let improved = false;
const oSet = new Set(O.map(p => _0x1bd(p[0], p[1])));
const candMap = new Map();
for (let i = 0; i < W.length; i++) {
const [wx, wy] = W[i];
for (let d = 0; d < 8; d++) {
const nx = wx + _0x1a0[d][0], ny = wy + _0x1a0[d][1];
if (nx < 0 || nx >= maxR || ny < 0 || ny >= maxC) continue;
const nk = _0x1bd(nx, ny);
if (!oSet.has(nk) && !wSet.has(nk)) candMap.set(nk, (candMap.get(nk) || 0) + 1);
}
}
const cands = [];
candMap.forEach((v, nk) => cands.push([Math.floor(nk / 1000) - 200, (nk % 1000) - 200, v, nk]));
cands.sort((a, b) => b[2] - a[2]);
const topCands = cands.slice(0, 18);
const order = O.map((p, idx) => {
let wc = 0;
for (let d = 0; d < 8; d++) if (wSet.has(_0x1bd(p[0] + _0x1a0[d][0], p[1] + _0x1a0[d][1]))) wc++;
return [idx, wc];
}).sort((a, b) => a[1] - b[1]);
for (let k = 0; k < Math.min(order.length, 16); k++) {
const idx = order[k][0];
const old = O[idx];
const oldK = _0x1bd(old[0], old[1]);
let bestP = null, bestF = curF;
for (let c = 0; c < topCands.length; c++) {
const [nx, ny, , nk] = topCands[c];
if (oSet.has(nk)) continue;
O[idx] = [nx, ny];
const nf = _0x1c4(O, W);
if (nf > bestF + 0.05) { bestF = nf; bestP = [nx, ny, nk]; }
}
if (bestP) {
oSet.delete(oldK); oSet.add(bestP[2]);
O[idx] = [bestP[0], bestP[1]];
curF = bestF;
improved = true;
} else {
O[idx] = old;
}
}
if (!improved) break;
}
return O;
}
function _0x1ce(Oin, Win) {
let O = Oin.map(p => [p[0], p[1]]);
let W = Win.map(p => [p[0], p[1]]);
for (let iter = 0; iter < 12; iter++) {
const oSet = new Set(O.map(p => _0x1bd(p[0], p[1])));
const wSet = new Set(W.map(p => _0x1bd(p[0], p[1])));
const nextO = [], nextW = [];
for (const [x, y] of O) {
let hasE = false, wc = 0;
for (let d = 0; d < 8; d++) {
const nk = _0x1bd(x + _0x1a0[d][0], y + _0x1a0[d][1]);
if (wSet.has(nk)) wc++;
else if (!oSet.has(nk)) hasE = true;
}
if (hasE && wc > 0) nextO.push([x, y]);
}
for (const [x, y] of W) {
let hasE = false, oc = 0;
for (let d = 0; d < 8; d++) {
const nk = _0x1bd(x + _0x1a0[d][0], y + _0x1a0[d][1]);
if (oSet.has(nk)) oc++;
else if (!wSet.has(nk)) hasE = true;
}
if (hasE && oc > 0) nextW.push([x, y]);
}
if (nextO.length === O.length && nextW.length === W.length) break;
O = nextO; W = nextW;
}
return { o: O, w: W };
}
function _0x1cf(nMain, nW, maxR, maxC) {
const R = maxR > 0 ? maxR : 999;
const C = maxC > 0 ? maxC : 999;
const maxRowsEff = Math.min(R, Math.max(nMain + nW + 2, 12));
const maxColsEff = Math.min(C, Math.max(nMain + nW + 2, 12));
const candidatesO = [];
if (R === 1) {
const o = [];
for (let c = 0; c < maxColsEff && o.length < nMain; c += 2) o.push([0, c]);
candidatesO.push(o);
}
if (C === 1) {
const o = [];
for (let r = 0; r < maxRowsEff && o.length < nMain; r += 2) o.push([r, 0]);
candidatesO.push(o);
}
for (const rOff of [0, 1]) {
for (const cOff of [0, 1]) {
const oH = [];
for (let r = rOff; r < maxRowsEff && oH.length < nMain; r += 2) {
let c = cOff, idx = 0;
while (c < maxColsEff && oH.length < nMain) {
oH.push([r, c]);
c += (idx % 2 === 1) ? 2 : 1;
idx++;
}
}
if (oH.length) candidatesO.push(oH);
const oV = [];
for (let c = cOff; c < maxColsEff && oV.length < nMain; c += 2) {
let r = rOff, idx = 0;
while (r < maxRowsEff && oV.length < nMain) {
oV.push([r, c]);
r += (idx % 2 === 1) ? 2 : 1;
idx++;
}
}
if (oV.length) candidatesO.push(oV);
const oSR = [];
for (let r = rOff; r < maxRowsEff && oSR.length < nMain; r += 2) {
for (let c = cOff; c < maxColsEff && oSR.length < nMain; c += 2) oSR.push([r, c]);
}
if (oSR.length) candidatesO.push(oSR);
const oSC = [];
for (let c = cOff; c < maxColsEff && oSC.length < nMain; c += 2) {
for (let r = rOff; r < maxRowsEff && oSC.length < nMain; r += 2) oSC.push([r, c]);
}
if (oSC.length) candidatesO.push(oSC);
}
}
if (R === 2) {
const o = [];
for (let c = 0; c < maxColsEff && o.length < nMain; c++) o.push([0, c]);
candidatesO.push(o);
}
if (C === 2) {
const o = [];
for (let r = 0; r < maxRowsEff && o.length < nMain; r++) o.push([r, 0]);
candidatesO.push(o);
}
const scored = [];
for (const O0 of candidatesO) {
const W = _0x1cc(O0, nW, R, C);
const cleaned = _0x1ce(O0, W);
const f = _0x1c4(cleaned.o, cleaned.w);
scored.push({ f, O: cleaned.o, W: cleaned.w });
}
scored.sort((a, b) => b.f - a.f);
let bestF = -1e9, bestRes = { o: [], w: [] };
for (let i = 0; i < Math.min(3, scored.length); i++) {
if (!scored[i].O.length || !scored[i].W.length) continue;
const O1 = _0x1cd(scored[i].O, scored[i].W, R, C);
const res = _0x1ce(O1, scored[i].W);
const f = _0x1c4(res.o, res.w);
if (f > bestF) { bestF = f; bestRes = res; }
}
return bestRes;
}
function _0x1d0(rawIn, nLarge) {
if (!rawIn || rawIn.w.length >= nLarge) return rawIn;
const o = rawIn.o.map(p => [p[0], p[1]]);
const w = rawIn.w.map(p => [p[0], p[1]]);
const oSet = new Set(o.map(p => _0x1bd(p[0], p[1])));
const wSet = new Set(w.map(p => _0x1bd(p[0], p[1])));
const evalStrict = () => {
let sc = 0, dead = 0, zero = 0, boxed = 0, shared7 = 0;
const ex7 = new Map(), ea = new Set();
for (const [x, y] of o) {
let c = 0, e = [];
for (const [dx, dy] of _0x1a0) {
const nk = _0x1bd(x + dx, y + dy);
if (wSet.has(nk)) c++;
else if (!oSet.has(nk)) { e.push(nk); ea.add(nk); }
}
if (e.length) {
sc += c;
if (c === 0) zero++;
if (e.length === 1 && c >= 7) ex7.set(e[0], (ex7.get(e[0]) || 0) + 1);
} else { if (c > 0) dead++; zero++; }
}
for (const [x, y] of w) {
let c = 0, e = 0;
for (const [dx, dy] of _0x1a0) {
const nk = _0x1bd(x + dx, y + dy);
if (oSet.has(nk)) c++;
else if (!wSet.has(nk)) { e++; ea.add(nk); }
}
if (e) { sc += c; if (c === 0) zero++; }
else { if (c > 0) dead++; zero++; }
}
ex7.forEach(v => { if (v >= 2) shared7 += v - 1; });
ea.forEach(k => {
const r = Math.floor(k / 1000) - 200, c = (k % 1000) - 200;
const occ = (a, b) => oSet.has(_0x1bd(a, b)) || wSet.has(_0x1bd(a, b));
if (occ(r - 1, c) && occ(r + 1, c) && occ(r, c - 1) && occ(r, c + 1)) boxed++;
});
return { sc, dead, zero, boxed, shared7 };
};
let cur = evalStrict();
while (w.length < nLarge) {
const cands = new Set();
for (const [x, y] of o) {
for (const [dx, dy] of _0x1a0) {
const nx = x + dx, ny = y + dy, nk = _0x1bd(nx, ny);
if (!oSet.has(nk) && !wSet.has(nk)) cands.add(nk);
}
}
let bestK = -1, bestSc = cur.sc;
cands.forEach(nk => {
const nx = Math.floor(nk / 1000) - 200, ny = (nk % 1000) - 200;
w.push([nx, ny]); wSet.add(nk);
const st = evalStrict();
w.pop(); wSet.delete(nk);
if (st.dead === 0 && st.zero === 0 && st.boxed <= cur.boxed && st.shared7 <= cur.shared7 && st.sc > bestSc) {
bestSc = st.sc;
bestK = nk;
}
});
if (bestK === -1) break;
const bx = Math.floor(bestK / 1000) - 200, by = (bestK % 1000) - 200;
w.push([bx, by]); wSet.add(bestK);
cur = evalStrict();
}
return { o, w };
}
function _0x1d1(nSmall, nLarge) {
const o = [], w = [];
let remS = nSmall, remL = nLarge, col = 0, isL = true;
while (remS > 0 || remL > 0) {
if (isL && remL > 0) {
const take = Math.min(2, remL);
for (let r = 0; r < take; r++) w.push([r, col]);
remL -= take; col++;
} else if (!isL && remS > 0) {
const take = Math.min(2, remS);
for (let r = 0; r < take; r++) o.push([r, col]);
remS -= take; col++;
}
isL = !isL;
if (isL && remL === 0 && remS > 0) isL = false;
if (!isL && remS === 0 && remL > 0) isL = true;
}
return { o, w };
}
function _0x1d2(nS, nL) {
const o = [], w = [];
const pairs = Math.floor(nS / 2);
const odd = nS % 2;
let remW = nL;
for (let p = 0; p < pairs; p++) {
const col = p * 2 + 1;
o.push([1, col], [2, col]);
}
if (odd) o.push([1, pairs * 2 + 1]);
const totalWCols = pairs + 1 + odd;
const wSpots = [];
for (let c = 0; c < totalWCols; c++) {
const col = c * 2;
wSpots.push([1, col]);
if (!(odd && c === totalWCols - 1)) wSpots.push([2, col]);
else wSpots.push([2, col]);
}
for (let c = 0; c < totalWCols; c++) {
const col = c * 2;
wSpots.push([0, col]);
if (!(odd && c === totalWCols - 1)) wSpots.push([3, col]);
}
if (odd) wSpots.push([2, pairs * 2 + 1]);
const seen = new Set();
for (const [r, c] of wSpots) {
if (remW <= 0) break;
const k = _0x1bd(r, c);
if (seen.has(k)) continue;
seen.add(k);
w.push([r, c]);
remW--;
}
return { o, w };
}
function _0x1d3(nSmall, nLarge) {
if (nSmall >= 2 && nLarge >= 7 * nSmall) return _0x1d4(nSmall);
if (nSmall < 2) return null;
let best = null, bestSc = -1;
const tryCand = (cand) => {
if (!cand || !cand.o.length) return;
const st = _0x1c9(cand);
if (st.dead === 0 && st.zero === 0 && st.score > bestSc) {
bestSc = st.score;
best = cand;
}
};
if (nLarge <= Math.floor(nSmall * 1.5) + 1) {
const estCols = Math.ceil(nSmall / 2) + Math.ceil(nLarge / 2);
const segs = estCols > 12 ? Math.ceil(estCols / 12) : 1;
if (segs === 1) {
tryCand(_0x1d1(nSmall, nLarge));
} else {
const o = [], w = [];
let rOff = 0, ok = true;
for (let i = 0; i < segs; i++) {
const a = Math.floor(nSmall / segs) + (i < nSmall % segs ? 1 : 0);
const b = Math.floor(nLarge / segs) + (i < nLarge % segs ? 1 : 0);
const seg = _0x1d1(a, b);
const st = _0x1c9(seg);
if (st.dead > 0 || st.zero > 0) { ok = false; break; }
seg.o.forEach(([r, c]) => o.push([rOff + r, c]));
seg.w.forEach(([r, c]) => w.push([rOff + r, c]));
rOff += 4;
}
if (ok && o.length) tryCand({ o, w });
}
}
const buildNeat24Segs = (ns, nl) => {
const minSegs = ns > 14 ? Math.ceil(ns / 14) : 1;
const trySegs = minSegs === 1 && ns > 10 ? [1, 2] : [minSegs];
let bRes = null, bSc = -1;
for (const segs of trySegs) {
const o = [], w = [];
let rOff = 0;
for (let i = 0; i < segs; i++) {
const a = Math.floor(ns / segs) + (i < ns % segs ? 1 : 0);
const b = Math.floor(nl / segs) + (i < nl % segs ? 1 : 0);
const seg = _0x1d2(a, b);
seg.o.forEach(([r, c]) => o.push([rOff + r, c]));
seg.w.forEach(([r, c]) => w.push([rOff + r, c]));
rOff += 6;
}
const st = _0x1c9({ o, w });
if (st.dead === 0 && st.zero === 0 && st.score > bSc) { bSc = st.score; bRes = { o, w }; }
}
return bRes;
};
tryCand(buildNeat24Segs(nSmall, nLarge));
if (nLarge >= 7 && best && best.w.length < nLarge) {
const maxK = Math.min(nSmall - 1, Math.floor((nLarge - 1) / 7));
for (let k = maxK; k >= 1; k--) {
const remO = nSmall - k, remW = nLarge - k * 7;
if (remO === 1) {
const rem = { o: [[1, 1]], w: [[0,0],[0,2],[1,0],[1,2],[2,0],[2,1],[2,2]].slice(0, remW) };
tryCand(_0x1d4(k, rem));
} else {
const tail = buildNeat24Segs(remO, remW);
if (tail) tryCand(_0x1d4(k, tail));
}
}
}
return best;
}
function _0x1d4(nSmall, remRaw = null) {
const o = [], w = [];
const perRow = nSmall <= 4 ? nSmall : (nSmall <= 8 ? 4 : 5);
const offsets = [[0,0],[0,2],[1,0],[1,2],[2,0],[2,1],[2,2]];
let maxR = -1;
for (let i = 0; i < nSmall; i++) {
const br = Math.floor(i / perRow) * 4;
const bc = (i % perRow) * 4;
o.push([br + 1, bc + 1]);
for (let k = 0; k < offsets.length; k++) {
w.push([br + offsets[k][0], bc + offsets[k][1]]);
}
if (br + 2 > maxR) maxR = br + 2;
}
if (remRaw && remRaw.o.length) {
const allR = [...remRaw.o, ...remRaw.w];
let rMin = 1e9, cMin = 1e9;
allR.forEach(([r, c]) => { if (r < rMin) rMin = r; if (c < cMin) cMin = c; });
const startR = maxR >= 0 ? maxR + 2 : 0;
remRaw.o.forEach(([r, c]) => o.push([startR + (r - rMin), c - cMin]));
remRaw.w.forEach(([r, c]) => w.push([startR + (r - rMin), c - cMin]));
}
return { o, w };
}
function _0x1d5(cfg, nA, nB, style = 'open') {
if (nA <= 0 || nB <= 0) {
return { ...cfg, nA, nB, style, emptyZone: true, score: 0, aScore: 0, bScore: 0, usedA: 0, usedB: 0, rows: 0, cols: 0, flowers: [] };
}
const swapped = nA > nB;
const nSmall = swapped ? nB : nA;
const nLarge = swapped ? nA : nB;
const smallColor = swapped ? cfg.colorB : cfg.colorA;
const largeColor = swapped ? cfg.colorA : cfg.colorB;
const limR = _0x1ae.R > 0 ? _0x1ae.R : 0;
const limC = _0x1ae.C > 0 ? _0x1ae.C : 0;
const hasBounds = limR > 0 || limC > 0;
const fits = (d) => (!limR || d.rows <= limR) && (!limC || d.cols <= limC);
if (!cfg._noSplit && !hasBounds && ((splitBig && (nSmall > 30 || nLarge > 60)) || nSmall > 60 || nLarge > 100)) {
const k = Math.max(2, Math.ceil(nSmall / 30), Math.ceil(nLarge / 60));
const flowers = [];
let rOff = 0, maxCols = 0, totalScore = 0, totalAScore = 0, totalBScore = 0, totalUsedA = 0, totalUsedB = 0;
const subCfg = { ...cfg, _noSplit: true };
const counts = [];
for (let i = 0; i < k; i++) {
const sa = Math.floor(nA / k) + (i < (nA % k) ? 1 : 0);
const sb = Math.floor(nB / k) + (i < (nB % k) ? 1 : 0);
const sub = _0x1d5(subCfg, sa, sb, style);
if (sub.emptyZone) continue;
counts.push([sub.usedA, sub.usedB]);
sub.flowers.forEach(f => flowers.push({ ...f, r: f.r + rOff }));
if (sub.cols > maxCols) maxCols = sub.cols;
rOff += sub.rows + 2;
totalScore += sub.score;
totalAScore += sub.aScore;
totalBScore += sub.bScore;
totalUsedA += sub.usedA;
totalUsedB += sub.usedB;
}
const totalRows = Math.max(0, rOff - 2);
const same = counts.length === k && counts.every(x => x[0] === counts[0][0] && x[1] === counts[0][1]);
return {
...cfg, nA, nB, style, bounded: false, isIslandUpgrade: false, emptyZone: flowers.length === 0, isSelf: false,
usedA: totalUsedA, usedB: totalUsedB, score: totalScore, aScore: totalAScore, bScore: totalBScore,
rows: totalRows, cols: maxCols, flowers,
splitInfo: { k: counts.length, same, a: counts[0] ? counts[0][0] : 0, b: counts[0] ? counts[0][1] : 0 }
};
}
const presets = FLOWER_PRESETS && FLOWER_PRESETS.bidir;
const lookupPresetPair = (a, b) => {
if (!presets || a <= 0 || b <= 0) return null;
const sw = a > b;
const s = sw ? b : a, l = sw ? a : b;
const lb = Math.min(l, _0x1c0(s));
const pr = presets[`${s}_${lb}`] || presets[`${s}_${l}`];
if (!pr) return null;
return sw ? { o: pr.w, w: pr.o } : pr;
};
let openRaw = lookupPresetPair(nSmall, nLarge) || _0x1c7(nSmall, nLarge);
if (!neatMode && openRaw.w.length < nLarge) openRaw = _0x1d0(openRaw, nLarge);
let raw = openRaw;
let isIslandUpgrade = false;
if (style === 'open' && !neatMode && nSmall >= 2 && nLarge >= 7) {
const baseScore = _0x1c9(openRaw).score;
const hasSurplusW = nLarge > openRaw.w.length;
let bestIsl = null, bestIslSc = baseScore;
const maxK = Math.min(nSmall, Math.floor(nLarge / 7));
for (let k = maxK; k >= 1; k--) {
const remO = nSmall - k;
const remW = nLarge - k * 7;
if (remO === 0) {
const isl = _0x1d4(k);
const sc = k * 14;
if (sc > bestIslSc || (sc === bestIslSc && hasSurplusW && !bestIsl)) {
if (!hasBounds || fits(_0x1ca(isl))) { bestIsl = isl; bestIslSc = sc; }
else if (fits(_0x1ca(_0x1cb(isl)))) { bestIsl = _0x1cb(isl); bestIslSc = sc; }
}
} else if (remW > 0) {
const remRaw = lookupPresetPair(remO, remW);
if (!remRaw) continue;
const combScore = k * 14 + _0x1c9(remRaw).score;
if (combScore > bestIslSc || (combScore === bestIslSc && hasSurplusW && !bestIsl)) {
const isl = _0x1d4(k, remRaw);
if (!hasBounds || fits(_0x1ca(isl))) { bestIsl = isl; bestIslSc = combScore; }
else if (fits(_0x1ca(_0x1cb(isl)))) { bestIsl = _0x1cb(isl); bestIslSc = combScore; }
}
}
}
if (bestIsl) {
raw = bestIsl;
isIslandUpgrade = true;
}
}
if (!isIslandUpgrade && nSmall >= 2) {
const neat = _0x1d3(nSmall, nLarge);
if (neat) {
const ns = _0x1c9(neat);
const os = _0x1c9(raw);
if (ns.dead === 0 && ns.zero === 0 && (neatMode || ns.score > os.score)) raw = neat;
}
}
if (!isIslandUpgrade && nSmall >= 2 && nLarge <= nSmall * 2) {
const alt = _0x1d1(nSmall, nLarge);
const as = _0x1c9(alt);
const os = _0x1c9(raw);
if (as.dead === 0 && as.zero === 0 && as.score >= os.score) {
if (!hasBounds || fits(_0x1ca(alt))) raw = alt;
else if (fits(_0x1ca(_0x1cb(alt)))) raw = _0x1cb(alt);
}
}
if (!isIslandUpgrade && !neatMode && raw.w.length < nLarge) {
raw = _0x1d0(raw, nLarge);
}
let bounded = false;
if (hasBounds) {
const d0 = _0x1ca(raw);
if (!fits(d0)) {
const rot = _0x1cb(raw);
if (fits(_0x1ca(rot))) {
raw = rot;
} else {
raw = _0x1cf(nSmall, nLarge, limR, limC);
bounded = true;
}
}
}
const all = [...raw.o, ...raw.w];
if (!all.length) {
return { ...cfg, nA, nB, style, bounded, emptyZone: true, isSelf: false, score: 0, aScore: 0, bScore: 0, usedA: 0, usedB: 0, rows: 0, cols: 0, flowers: [] };
}
let minR = 1e9, maxR = -1e9, minC = 1e9, maxC = -1e9;
all.forEach(([r, c]) => { if (r < minR) minR = r; if (r > maxR) maxR = r; if (c < minC) minC = c; if (c > maxC) maxC = c; });
const flowers = [
...raw.o.map(([r, c]) => ({ r: r - minR, c: c - minC, color: smallColor })),
...raw.w.map(([r, c]) => ({ r: r - minR, c: c - minC, color: largeColor }))
];
const posMap = new Map();
flowers.forEach(f => posMap.set(_0x1bd(f.r, f.c), f));
let aScore = 0, bScore = 0;
flowers.forEach(f => {
let hasE = false, opp = 0;
for (const [dr, dc] of _0x1a0) {
const nb = posMap.get(_0x1bd(f.r + dr, f.c + dc));
if (!nb) hasE = true;
else if (nb.color !== f.color) opp++;
}
f.alive = hasE;
f.count = hasE ? opp : 0;
if (f.color === cfg.colorA) aScore += f.count;
else bScore += f.count;
});
return {
...cfg, nA, nB, style, bounded, isIslandUpgrade, emptyZone: false, isSelf: false,
usedA: swapped ? raw.w.length : raw.o.length,
usedB: swapped ? raw.o.length : raw.w.length,
score: aScore + bScore, aScore, bScore,
rows: maxR - minR + 1, cols: maxC - minC + 1,
flowers
};
}
function _0x1d6(flowers) {
const posMap = new Map();
flowers.forEach(f => posMap.set(_0x1bd(f.r, f.c), f));
let total = 0;
flowers.forEach(f => {
let same = 0, hasE = false;
for (const [dr, dc] of _0x1a0) {
if (posMap.has(_0x1bd(f.r + dr, f.c + dc))) same++;
else hasE = true;
}
f.alive = hasE;
f.count = hasE ? same : 0;
total += f.count;
});
return total;
}
function _0x1d7(cfg, nA) {
if (nA < 2) {
return { ...cfg, nA, nB: 0, style: 'open', emptyZone: true, isSelf: true, score: 0, aScore: 0, bScore: 0, usedA: nA, usedB: 0, rows: 0, cols: 0, flowers: [] };
}
const limR = _0x1ae.R > 0 ? _0x1ae.R : 0;
const limC = _0x1ae.C > 0 ? _0x1ae.C : 0;
const hasBounds = limR > 0 || limC > 0;
let flowers = [];
let bounded = false;
const makeRibbon = (count, vertical) => {
const cols = Math.ceil(count / 2);
const fl = [];
for (let i = 0; i < count; i++) {
const r = Math.floor(i / cols), c = i % cols;
fl.push(vertical ? { r: c, c: r, color: cfg.colorA } : { r, c, color: cfg.colorA });
}
return fl;
};
const baseCols = Math.ceil(nA / 2);
if (!hasBounds || ((!limR || 2 <= limR) && (!limC || baseCols <= limC))) {
flowers = makeRibbon(nA, false);
} else if ((!limR || baseCols <= limR) && (!limC || 2 <= limC)) {
flowers = makeRibbon(nA, true);
} else {
bounded = true;
const R = limR || 999, C = limC || 999;
const flH = [];
let remH = nA;
for (let rBase = 0; rBase < R && remH > 0; rBase += 3) {
const bandRows = Math.min(2, R - rBase);
const take = Math.min(remH, bandRows * C);
if (bandRows === 1 && take < 2 && flH.length > 0) break;
const colsBand = Math.ceil(take / bandRows);
for (let i = 0; i < take; i++) {
flH.push({ r: rBase + Math.floor(i / colsBand), c: i % colsBand, color: cfg.colorA });
}
remH -= take;
}
const flV = [];
let remV = nA;
for (let cBase = 0; cBase < C && remV > 0; cBase += 3) {
const bandCols = Math.min(2, C - cBase);
const take = Math.min(remV, bandCols * R);
if (bandCols === 1 && take < 2 && flV.length > 0) break;
const rowsBand = Math.ceil(take / bandCols);
for (let i = 0; i < take; i++) {
flV.push({ r: i % rowsBand, c: cBase + Math.floor(i / rowsBand), color: cfg.colorA });
}
remV -= take;
}
const sH = _0x1d6(flH);
const sV = _0x1d6(flV);
flowers = (sV > sH || (sV === sH && flV.length > flH.length)) ? flV : flH;
}
if (flowers.length < 2) {
return { ...cfg, nA, nB: 0, style: 'open', bounded, emptyZone: true, isSelf: true, score: 0, aScore: 0, bScore: 0, usedA: 0, usedB: 0, rows: 0, cols: 0, flowers: [] };
}
const total = _0x1d6(flowers);
let maxR = 0, maxC = 0;
flowers.forEach(f => { if (f.r > maxR) maxR = f.r; if (f.c > maxC) maxC = f.c; });
return {
...cfg, nA, nB: 0, style: 'open', bounded, emptyZone: false, isSelf: true,
usedA: flowers.length, usedB: 0, score: total, aScore: total, bScore: 0,
rows: maxR + 1, cols: maxC + 1,
flowers
};
}


  function toGrid(res) {
    if (!res || res.emptyZone || !res.rows || !res.cols) return null;
    const g = Array.from({ length: res.rows }, () => Array(res.cols).fill(null));
    for (const f of res.flowers) {
      const v = (f.color === 'A' || f.color === 'B') ? f.color : null;
      if (v && f.r >= 0 && f.r < res.rows && f.c >= 0 && f.c < res.cols) g[f.r][f.c] = v;
    }
    // 归一化到最小行列（站点原始坐标一般已归一化，这里做保险）
    let minR = 1e9, minC = 1e9;
    for (let r = 0; r < g.length; r++) for (let c = 0; c < g[r].length; c++) {
      if (g[r][c]) { if (r < minR) minR = r; if (c < minC) minC = c; }
    }
    if (minR === 1e9) return null;
    const out = [];
    for (let r = minR; r < g.length; r++) {
      const row = [];
      for (let c = minC; c < g[r].length; c++) row.push(g[r][c]);
      out.push(row);
    }
    while (out.length && out[out.length - 1].every(v => !v)) out.pop();
    while (out.length && out[0].every(v => !v)) out.shift();
    return out;
  }

  function solveCross(nA, nB, opts) {
    opts = opts || {};
    _0x1ae = { R: opts.maxR || 0, C: opts.maxC || 0, mode: 'perZone' };
    neatMode = !!opts.neat;
    splitBig = !!opts.split;
    rushGold = !!opts.rush;
    beta3x = !!opts.beta;
    const r = _0x1d5({ colorA: 'A', colorB: 'B' }, nA, nB, opts.neat ? 'neat' : 'open');
    return {
      grid: toGrid(r), score: r.score, aScore: r.aScore, bScore: r.bScore,
      usedA: r.usedA, usedB: r.usedB, rows: r.rows, cols: r.cols,
      bounded: !!r.bounded, isIslandUpgrade: !!r.isIslandUpgrade,
      splitInfo: r.splitInfo || null, emptyZone: !!r.emptyZone,
    };
  }

  function solveSelf(nA, opts) {
    opts = opts || {};
    _0x1ae = { R: opts.maxR || 0, C: opts.maxC || 0, mode: 'perZone' };
    const r = _0x1d7({ colorA: 'A', colorB: 'B' }, nA, 'open');
    return {
      grid: toGrid(r), score: r.score, usedA: r.usedA, rows: r.rows, cols: r.cols,
      bounded: !!r.bounded, emptyZone: !!r.emptyZone,
    };
  }

  const API = { solveCross, solveSelf, cap: _0x1c0, presets: FLOWER_PRESETS.bidir };
  root.DWZ_SOLVER = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof window !== 'undefined' ? window : globalThis);
