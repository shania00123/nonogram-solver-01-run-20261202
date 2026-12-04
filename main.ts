// Nonogram solver candidate: BP-guided decimation + exact DFS finisher.
// Deterministic: no clock, no randomness; all budgets are counters.
// Plain JavaScript (Node runs .ts by stripping types; none are used).
//
// Method: exact line solving by DP over block placements (forced cells),
// propagated over rows/columns. Belief propagation over the row/column
// factor graph (float-domain forward-backward marginals per line) guides
// batch decimation: the most confident unknown cells are assigned, each
// as a backtrackable decision, with line propagation after each. When few
// unknowns remain, an exact placement-branching DFS finishes the puzzle;
// if it proves the current decimation prefix unsatisfiable, chronological
// backtracking flips the last decision. Two deterministic attempts with
// different BP parameters run under counter budgets scaled by area.

import { readdirSync, readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const INPUT_DIR = process.argv[2] || "/input";
const OUTPUT_DIR = process.argv[3] || "/output";

// ---------------------------------------------------------------- parsing
function parsePuzzle(text) {
  const lines = text.split(/\r?\n/);
  let li = 0;
  while (li < lines.length && lines[li].trim() === "") li++;
  if (li >= lines.length) return null;
  const hw = lines[li++].trim().split(/[\s,]+/).filter(Boolean).map(Number);
  if (hw.length < 2 || !hw.every((v) => Number.isInteger(v) && v > 0)) return null;
  const W = hw[0];
  const H = hw[1];
  if (li < lines.length && lines[li].trim() === "") li++;
  const readClue = () => {
    if (li >= lines.length) return [];
    const toks = lines[li++].trim().split(/[\s,]+/).filter(Boolean);
    const out = [];
    for (const t of toks) {
      if (t === "-" || t === "0") continue;
      const v = Number(t);
      if (Number.isInteger(v) && v > 0) out.push(v);
    }
    return out;
  };
  const rowClues = [];
  for (let r = 0; r < H; r++) rowClues.push(readClue());
  if (li < lines.length && lines[li].trim() === "") li++;
  const colClues = [];
  for (let c = 0; c < W; c++) colClues.push(readClue());
  return { W, H, rowClues, colClues };
}

// ------------------------------------------------------------- line solver
const MAXS = 72 * 40 * 2;
const canBuf = new Uint8Array(MAXS);
const reachBuf = new Uint8Array(MAXS);
const zeroPrefBuf = new Int32Array(128);
const fillDiffBuf = new Int32Array(128);

function solveLineForced(cells, n, clues, forcedOut) {
  const k = clues.length;
  const B = k + 1;
  for (let i = 0; i < n; i++) zeroPrefBuf[i + 1] = zeroPrefBuf[i] + (cells[i] === 0 ? 1 : 0);
  const S = (n + 1) * B * 2;
  canBuf.fill(0, 0, S);
  const at = (i, b, ph) => (i * B + b) * 2 + ph;
  canBuf[at(n, k, 0)] = 1;
  canBuf[at(n, k, 1)] = 1;
  for (let i = n - 1; i >= 0; i--) {
    const notFilled = cells[i] !== 1;
    for (let b = 0; b < B; b++) {
      if (notFilled && canBuf[at(i + 1, b, 0)]) canBuf[at(i, b, 1)] = 1;
      let ok = 0;
      if (notFilled && canBuf[at(i + 1, b, 0)]) ok = 1;
      if (!ok && b < k) {
        const len = clues[b];
        if (i + len <= n && zeroPrefBuf[i + len] - zeroPrefBuf[i] === 0 && canBuf[at(i + len, b + 1, 1)]) ok = 1;
      }
      canBuf[at(i, b, 0)] = ok;
    }
  }
  if (!canBuf[at(0, 0, 0)]) return false;
  reachBuf.fill(0, 0, S);
  reachBuf[at(0, 0, 0)] = 1;
  fillDiffBuf.fill(0, 0, n + 1);
  const canEmpty = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const notFilled = cells[i] !== 1;
    for (let b = 0; b < B; b++) {
      for (let ph = 0; ph < 2; ph++) {
        if (!reachBuf[at(i, b, ph)]) continue;
        if (notFilled && canBuf[at(i + 1, b, 0)]) {
          reachBuf[at(i + 1, b, 0)] = 1;
          canEmpty[i] = 1;
        }
        if (ph === 0 && b < k) {
          const len = clues[b];
          if (i + len <= n && zeroPrefBuf[i + len] - zeroPrefBuf[i] === 0 && canBuf[at(i + len, b + 1, 1)]) {
            reachBuf[at(i + len, b + 1, 1)] = 1;
            fillDiffBuf[i]++;
            fillDiffBuf[i + len]--;
          }
        }
      }
    }
  }
  let fillRun = 0;
  for (let i = 0; i < n; i++) {
    fillRun += fillDiffBuf[i];
    const canFill = fillRun > 0;
    if (canFill && !canEmpty[i]) forcedOut[i] = 1;
    else if (canEmpty[i] && !canFill) forcedOut[i] = 0;
    else if (!canFill && !canEmpty[i]) return false;
    else forcedOut[i] = -1;
  }
  return true;
}

const lineBuf = new Int8Array(128);
const forcedBuf = new Int8Array(128);

function propagate(grid, W, H, rowClues, colClues, initRows, initCols) {
  const rowDirty = new Uint8Array(H);
  const colDirty = new Uint8Array(W);
  if (initRows) { for (const r of initRows) rowDirty[r] = 1; } else rowDirty.fill(1);
  if (initCols) { for (const c of initCols) colDirty[c] = 1; } else colDirty.fill(1);
  let progressed = true;
  while (progressed) {
    progressed = false;
    for (let r = 0; r < H; r++) {
      if (!rowDirty[r]) continue;
      rowDirty[r] = 0;
      for (let c = 0; c < W; c++) lineBuf[c] = grid[r * W + c];
      if (!solveLineForced(lineBuf, W, rowClues[r], forcedBuf)) return false;
      for (let c = 0; c < W; c++) {
        const f = forcedBuf[c];
        if (f !== -1 && grid[r * W + c] === -1) {
          grid[r * W + c] = f;
          colDirty[c] = 1;
          progressed = true;
        }
      }
    }
    for (let c = 0; c < W; c++) {
      if (!colDirty[c]) continue;
      colDirty[c] = 0;
      for (let r = 0; r < H; r++) lineBuf[r] = grid[r * W + c];
      if (!solveLineForced(lineBuf, H, colClues[c], forcedBuf)) return false;
      for (let r = 0; r < H; r++) {
        const f = forcedBuf[r];
        if (f !== -1 && grid[r * W + c] === -1) {
          grid[r * W + c] = f;
          rowDirty[r] = 1;
          progressed = true;
        }
      }
    }
  }
  return true;
}

// ------------------------------------------------- BP line automaton/marginals
// Per-layer automaton: ready(b) = blocks <b done, may start block b;
// done(b) = block b-1 just finished, next cell must be empty;
// inside(b,m) = inside block b with m cells remaining including current.
function buildLine(clues) {
  const k = clues.length;
  const id = new Map();
  let S = 0;
  const ready = (b) => { const key = "r" + b; if (!id.has(key)) id.set(key, S++); return id.get(key); };
  const done = (b) => { const key = "d" + b; if (!id.has(key)) id.set(key, S++); return id.get(key); };
  const inside = (b, m) => { const key = "i" + b + "," + m; if (!id.has(key)) id.set(key, S++); return id.get(key); };
  const trans = [];
  for (let b = 0; b <= k; b++) {
    trans.push({ from: ready(b), to: ready(b), fill: 0 });
    trans.push({ from: done(b), to: ready(b), fill: 0 });
    if (b < k) {
      const L = clues[b];
      if (L === 1) trans.push({ from: ready(b), to: done(b + 1), fill: 1 });
      else trans.push({ from: ready(b), to: inside(b, L - 1), fill: 1 });
      for (let m = 1; m < L; m++) {
        if (m === 1) trans.push({ from: inside(b, 1), to: done(b + 1), fill: 1 });
        else trans.push({ from: inside(b, m), to: inside(b, m - 1), fill: 1 });
      }
    }
  }
  return { S, trans, start: ready(0), accept: [ready(k), done(k)] };
}

const alphaAll = new Float64Array(129 * 400);
const betaAll = new Float64Array(129 * 400);
const w1a = new Float64Array(128);
const w0a = new Float64Array(128);

// Marginal log-odds per cell under placement distribution weighted by
// incoming log-odds L. Float forward-backward with per-layer scaling;
// scale factors cancel in the per-cell ratio.
function lineMarginalsFloat(L, known, n, line, out) {
  const { S, trans, start, accept } = line;
  for (let i = 0; i < n; i++) {
    if (known[i] === 1) { w1a[i] = 1; w0a[i] = 0; }
    else if (known[i] === 0) { w1a[i] = 0; w0a[i] = 1; }
    else { const p = 1 / (1 + Math.exp(-L[i])); w1a[i] = p; w0a[i] = 1 - p; }
  }
  for (let s = 0; s < S; s++) alphaAll[s] = 0;
  alphaAll[start] = 1;
  for (let i = 0; i < n; i++) {
    const cur = i * S, nxt = (i + 1) * S;
    for (let s = 0; s < S; s++) alphaAll[nxt + s] = 0;
    const w1 = w1a[i], w0 = w0a[i];
    for (const t of trans) {
      const a = alphaAll[cur + t.from];
      if (a === 0) continue;
      alphaAll[nxt + t.to] += a * (t.fill ? w1 : w0);
    }
    let sum = 0;
    for (let s = 0; s < S; s++) sum += alphaAll[nxt + s];
    if (sum === 0) return false;
    const inv = 1 / sum;
    for (let s = 0; s < S; s++) alphaAll[nxt + s] *= inv;
  }
  let acc = 0;
  for (const s of accept) acc += alphaAll[n * S + s];
  if (acc === 0) return false;
  for (let s = 0; s < S; s++) betaAll[n * S + s] = 0;
  for (const s of accept) betaAll[n * S + s] = 1;
  {
    let sum = 0;
    for (let s = 0; s < S; s++) sum += betaAll[n * S + s];
    const inv = 1 / sum;
    for (let s = 0; s < S; s++) betaAll[n * S + s] *= inv;
  }
  for (let i = n - 1; i >= 0; i--) {
    const cur = i * S, nxt = (i + 1) * S;
    for (let s = 0; s < S; s++) betaAll[cur + s] = 0;
    const w1 = w1a[i], w0 = w0a[i];
    for (const t of trans) {
      const b = betaAll[nxt + t.to];
      if (b === 0) continue;
      betaAll[cur + t.from] += b * (t.fill ? w1 : w0);
    }
    let sum = 0;
    for (let s = 0; s < S; s++) sum += betaAll[cur + s];
    if (sum === 0) return false;
    const inv = 1 / sum;
    for (let s = 0; s < S; s++) betaAll[cur + s] *= inv;
  }
  for (let i = 0; i < n; i++) {
    const cur = i * S, nxt = (i + 1) * S;
    let p1 = 0, p0 = 0;
    const w1 = w1a[i], w0 = w0a[i];
    for (const t of trans) {
      const a = alphaAll[cur + t.from];
      if (a === 0) continue;
      const b = betaAll[nxt + t.to];
      if (b === 0) continue;
      if (t.fill) p1 += a * w1 * b; else p0 += a * w0 * b;
    }
    if (p1 === 0 && p0 === 0) return false;
    out[i] = Math.log(p1 + 1e-300) - Math.log(p0 + 1e-300);
  }
  return true;
}

function runBP(grid, W, H, rowLines, colLines, A, B, iters, damp) {
  const L = new Float64Array(128);
  const known = new Int8Array(128);
  const out = new Float64Array(128);
  for (let it = 0; it < iters; it++) {
    let maxchg = 0;
    for (let r = 0; r < H; r++) {
      for (let c = 0; c < W; c++) { L[c] = B[r * W + c]; known[c] = grid[r * W + c]; }
      if (!lineMarginalsFloat(L, known, W, rowLines[r], out)) return false;
      for (let c = 0; c < W; c++) {
        if (grid[r * W + c] !== -1) { A[r * W + c] = 0; continue; }
        let ext = out[c] - B[r * W + c];
        if (ext > 30) ext = 30; else if (ext < -30) ext = -30;
        const nv = (1 - damp) * A[r * W + c] + damp * ext;
        const ch = Math.abs(nv - A[r * W + c]);
        if (ch > maxchg) maxchg = ch;
        A[r * W + c] = nv;
      }
    }
    for (let c = 0; c < W; c++) {
      for (let r = 0; r < H; r++) { L[r] = A[r * W + c]; known[r] = grid[r * W + c]; }
      if (!lineMarginalsFloat(L, known, H, colLines[c], out)) return false;
      for (let r = 0; r < H; r++) {
        if (grid[r * W + c] !== -1) { B[r * W + c] = 0; continue; }
        let ext = out[r] - A[r * W + c];
        if (ext > 30) ext = 30; else if (ext < -30) ext = -30;
        const nv = (1 - damp) * B[r * W + c] + damp * ext;
        const ch = Math.abs(nv - B[r * W + c]);
        if (ch > maxchg) maxchg = ch;
        B[r * W + c] = nv;
      }
    }
    if (maxchg < 1e-3) break;
  }
  return true;
}

// ------------------------------------------------------- exact DFS finisher
function countPlacements(cells, n, line, cap) {
  const { S, trans, start, accept } = line;
  let cur = new Float64Array(S);
  let nxt = new Float64Array(S);
  cur[start] = 1;
  for (let i = 0; i < n; i++) {
    nxt.fill(0);
    for (const t of trans) {
      if (cur[t.from] === 0) continue;
      if (t.fill && cells[i] === 0) continue;
      if (!t.fill && cells[i] === 1) continue;
      nxt[t.to] = Math.min(cap + 1, nxt[t.to] + cur[t.from]);
    }
    const tmp = cur; cur = nxt; nxt = tmp;
  }
  let total = 0;
  for (const s of accept) total = Math.min(cap + 1, total + cur[s]);
  return total;
}

function enumPlacements(cells, n, line, cap) {
  const { trans, start, accept } = line;
  const acc = new Set(accept);
  const out = [];
  const curArr = new Int8Array(n);
  const byFrom = new Map();
  for (const t of trans) {
    if (!byFrom.has(t.from)) byFrom.set(t.from, []);
    byFrom.get(t.from).push(t);
  }
  function rec(i, state) {
    if (out.length >= cap) return;
    if (i === n) { if (acc.has(state)) out.push(Int8Array.from(curArr)); return; }
    for (const t of byFrom.get(state) || []) {
      if (t.fill && cells[i] === 0) continue;
      if (!t.fill && cells[i] === 1) continue;
      curArr[i] = t.fill ? 1 : 0;
      rec(i + 1, t.to);
      if (out.length >= cap) return;
    }
  }
  rec(0, start);
  return out;
}

// Returns solved grid, null (proved unsatisfiable under current grid),
// or "budget" when the node budget runs out.
function dfsFinish(grid, W, H, rowClues, colClues, rowLines, colLines, A, B, nodeBudget) {
  const nodes = { n: nodeBudget };
  function rec(g, initR, initC) {
    if (nodes.n-- <= 0) return "budget";
    if (!propagate(g, W, H, rowClues, colClues, initR, initC)) return null;
    // Pick a branching line cheaply: count placements only for the lines
    // with the fewest unknown cells (any line's full placement set, or a
    // single cell of it, is a complete branching choice).
    let best = null;
    const cells = new Int8Array(128);
    const candLines = [];
    for (let r = 0; r < H; r++) {
      let unk = 0;
      for (let c = 0; c < W; c++) if (g[r * W + c] === -1) unk++;
      if (unk) candLines.push({ isRow: true, idx: r, unk });
    }
    for (let c = 0; c < W; c++) {
      let unk = 0;
      for (let r = 0; r < H; r++) if (g[r * W + c] === -1) unk++;
      if (unk) candLines.push({ isRow: false, idx: c, unk });
    }
    candLines.sort((a, b) => a.unk - b.unk || (a.isRow === b.isRow ? a.idx - b.idx : a.isRow ? -1 : 1));
    for (const cand of candLines.slice(0, 10)) {
      const n = cand.isRow ? W : H;
      if (cand.isRow) for (let c = 0; c < W; c++) cells[c] = g[cand.idx * W + c];
      else for (let r = 0; r < H; r++) cells[r] = g[r * W + cand.idx];
      const line = cand.isRow ? rowLines[cand.idx] : colLines[cand.idx];
      const cnt = countPlacements(cells, n, line, 64);
      if (cnt === 0) return null;
      if (cnt > 1 && (!best || cnt < best.cnt)) best = { isRow: cand.isRow, idx: cand.idx, cnt, cells: Int8Array.from(cells.subarray(0, n)), n, line };
      if (best && best.cnt === 2) break;
    }
    if (!best && candLines.length) {
      // All counted lines have a unique placement but propagation left
      // unknowns (should not happen); branch on a cell of the first line.
      const cand = candLines[0];
      const n = cand.isRow ? W : H;
      if (cand.isRow) for (let c = 0; c < W; c++) cells[c] = g[cand.idx * W + c];
      else for (let r = 0; r < H; r++) cells[r] = g[r * W + cand.idx];
      best = { isRow: cand.isRow, idx: cand.idx, cnt: 65, cells: Int8Array.from(cells.subarray(0, n)), n, line: cand.isRow ? rowLines[cand.idx] : colLines[cand.idx] };
    }
    if (!best) {
      for (let i = 0; i < g.length; i++) if (g[i] === -1) return null;
      return g;
    }
    if (best.cnt > 64) {
      let cellI = -1;
      for (let i = 0; i < best.n; i++) if (best.cells[i] === -1) { cellI = i; break; }
      if (cellI === -1) return null;
      const pos = best.isRow ? best.idx * W + cellI : cellI * W + best.idx;
      const bel = A[pos] + B[pos];
      const order = bel >= 0 ? [1, 0] : [0, 1];
      for (const v of order) {
        const next = Int8Array.from(g);
        next[pos] = v;
        const res = rec(next, [Math.floor(pos / W)], [pos % W]);
        if (res === "budget") return "budget";
        if (res) return res;
      }
      return null;
    }
    const placements = enumPlacements(best.cells, best.n, best.line, 64);
    if (!placements.length) return null;
    const scored = placements.map((p) => {
      let s = 0;
      for (let i = 0; i < best.n; i++) {
        const pos = best.isRow ? best.idx * W + i : i * W + best.idx;
        const bel = A[pos] + B[pos];
        s += p[i] === 1 ? bel : -bel;
      }
      return { p, s };
    }).sort((a, b) => b.s - a.s);
    for (const { p } of scored) {
      const next = Int8Array.from(g);
      const dR = [];
      const dC = [];
      for (let i = 0; i < best.n; i++) {
        const pos = best.isRow ? best.idx * W + i : i * W + best.idx;
        if (next[pos] === -1) {
          next[pos] = p[i];
          if (best.isRow) dC.push(i); else dR.push(i);
        }
      }
      const res = rec(next, best.isRow ? [] : dR, best.isRow ? dC : []);
      if (res === "budget") return "budget";
      if (res) return res;
    }
    return null;
  }
  return rec(Int8Array.from(grid), null, null);
}

// ------------------------------------------------------------- BP decimation
function solveAttempt(puzzle, rowLines, colLines, opts) {
  const { W, H, rowClues, colClues } = puzzle;
  let grid = new Int8Array(W * H).fill(-1);
  if (!propagate(grid, W, H, rowClues, colClues)) return null;
  const A = new Float64Array(W * H);
  const B = new Float64Array(W * H);
  const stack = [];
  let dec = 0;
  let bpRuns = 0;
  let bt = 0;
  let dfsNodesUsed = 0;
  const unk = () => { let u = 0; for (const v of grid) if (v === -1) u++; return u; };
  function backtrack() {
    for (;;) {
      while (stack.length && stack[stack.length - 1].flipped) stack.pop();
      if (!stack.length) return false;
      const s = stack.pop();
      grid = Int8Array.from(s.snap);
      grid[s.pos] = 1 - s.val;
      stack.push({ snap: s.snap, pos: s.pos, val: s.val, flipped: true });
      bt++;
      if (propagate(grid, W, H, rowClues, colClues, [Math.floor(s.pos / W)], [s.pos % W])) return true;
    }
  }
  while (true) {
    if (dec > opts.maxDec || bpRuns > opts.maxBpRuns || bt > opts.maxBt) return null;
    const u = unk();
    if (u === 0) return grid;
    if (u <= opts.dfsThresh && dfsNodesUsed < opts.maxDfsNodes) {
      const budget = Math.min(opts.dfsNodesPerCall, opts.maxDfsNodes - dfsNodesUsed);
      const res = dfsFinish(grid, W, H, rowClues, colClues, rowLines, colLines, A, B, budget);
      dfsNodesUsed += budget;
      if (res && res !== "budget") return res;
      if (res === null) {
        if (!backtrack()) return null;
        continue;
      }
    }
    bpRuns++;
    if (!runBP(grid, W, H, rowLines, colLines, A, B, opts.bpIters, opts.damp)) {
      if (!backtrack()) return null;
      continue;
    }
    const cand = [];
    for (let i = 0; i < W * H; i++) if (grid[i] === -1) cand.push(i);
    cand.sort((a, b) => Math.abs(A[b] + B[b]) - Math.abs(A[a] + B[a]) || a - b);
    let batch = cand.filter((i) => Math.abs(A[i] + B[i]) >= opts.thr).slice(0, opts.batch);
    if (batch.length === 0) batch = [cand[0]];
    for (const pos of batch) {
      if (grid[pos] !== -1) continue;
      const val = (A[pos] + B[pos]) >= 0 ? 1 : 0;
      stack.push({ snap: Int8Array.from(grid), pos, val, flipped: false });
      grid[pos] = val;
      dec++;
      if (!propagate(grid, W, H, rowClues, colClues, [Math.floor(pos / W)], [pos % W])) {
        if (!backtrack()) return null;
        break;
      }
    }
  }
}

function solvePuzzle(puzzle) {
  const { W, H, rowClues, colClues } = puzzle;
  const rowLines = rowClues.map(buildLine);
  const colLines = colClues.map(buildLine);
  const area = W * H;
  const scale = area <= 700 ? 0.6 : 1;
  const attempts = [
    { bpIters: 5, damp: 0.7, thr: 2, batch: 24, dfsThresh: 300, dfsNodesPerCall: 8000, maxBpRuns: Math.round(70 * scale), maxDec: 6000, maxBt: 80, maxDfsNodes: 40000 },
    { bpIters: 12, damp: 0.6, thr: 3, batch: 12, dfsThresh: 160, dfsNodesPerCall: 8000, maxBpRuns: Math.round(40 * scale), maxDec: 6000, maxBt: 120, maxDfsNodes: 30000 },
    { bpIters: 8, damp: 0.5, thr: 4, batch: 8, dfsThresh: 220, dfsNodesPerCall: 8000, maxBpRuns: Math.round(40 * scale), maxDec: 6000, maxBt: 120, maxDfsNodes: 30000 },
  ];
  for (const opts of attempts) {
    const grid = solveAttempt(puzzle, rowLines, colLines, opts);
    if (grid) {
      let text = "";
      for (let r = 0; r < H; r++) {
        for (let c = 0; c < W; c++) text += grid[r * W + c] === 1 ? "#" : ".";
        text += "\n";
      }
      return { text, solved: true };
    }
  }
  return { text: null, solved: false };
}

// ------------------------------------------------------------------- main
function main() {
  let ids = [];
  try {
    ids = readdirSync(INPUT_DIR, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .sort();
  } catch {
    return;
  }
  const jobs = [];
  for (const id of ids) {
    let text = null;
    try {
      text = readFileSync(join(INPUT_DIR, id, "puzzle.txt"), "utf8");
    } catch {
      continue;
    }
    const puzzle = parsePuzzle(text);
    if (puzzle) jobs.push({ id, puzzle });
  }
  // Phase 1: format-valid fallback for every instance.
  jobs.sort((a, b) => a.puzzle.W * a.puzzle.H - b.puzzle.W * b.puzzle.H || (a.id < b.id ? -1 : 1));
  for (const job of jobs) {
    const { W, H, rowClues, colClues } = job.puzzle;
    const grid = new Int8Array(W * H).fill(-1);
    propagate(grid, W, H, rowClues, colClues);
    let text = "";
    for (let r = 0; r < H; r++) {
      for (let c = 0; c < W; c++) text += grid[r * W + c] === 1 ? "#" : ".";
      text += "\n";
    }
    const dir = join(OUTPUT_DIR, job.id);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "solution.txt"), text, "utf8");
  }
  // Phase 2: solve smallest first; overwrite on success.
  for (const job of jobs) {
    const { text, solved } = solvePuzzle(job.puzzle);
    if (solved) writeFileSync(join(OUTPUT_DIR, job.id, "solution.txt"), text, "utf8");
  }
}

main();
