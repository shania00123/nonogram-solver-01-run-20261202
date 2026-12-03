// Nonogram solver for nonogram-solver-01-run-20261202.
// Plain JavaScript (Node 22 runs .ts by stripping types; none are used).
// Search is bounded by node budgets and an internal 42-second wall
// budget (the grader wall is 60 seconds for the whole set): every
// instance first receives a format-valid fallback answer, then search
// improves instances smallest-first inside per-instance deadlines, so
// the run always completes inside the wall even on a slower CPU.
//
// Method: exact line solving by dynamic programming over block placements
// (a cell is forced when every placement consistent with the line's clues
// and current cells agrees on it), propagated over rows and columns. The
// unknown cells then split into independent components (rows and columns
// linked by unknown cells); each component is solved on its own, smallest
// first, by depth-first search branching on the placements of the line
// with the fewest remaining placements. Any grid satisfying every clue is
// accepted, so the search stops at the first complete valid grid.

import { readdirSync, readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const INPUT_DIR = process.argv[2] || "/input";
const OUTPUT_DIR = process.argv[3] || "/output";

// ---------------------------------------------------------------- parsing
// puzzle.txt: first line holds width and height, then one line per row
// (top to bottom) with its block lengths, then one line per column (left
// to right). The parser tolerates blank lines, extra spaces, commas, and a
// lone 0 (or "-") for an empty clue, while keeping the line structure.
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
// Scratch buffers reused across calls (single-threaded, no reentrancy).
const MAXS = 72 * 40 * 2;
const canBuf = new Uint8Array(MAXS);
const reachBuf = new Uint8Array(MAXS);
const cntBuf = new Int32Array(MAXS);
const zeroPrefBuf = new Int32Array(128);
const fillDiffBuf = new Int32Array(128);

// For one line: cells[0..n) holds -1 unknown / 0 empty / 1 filled.
// State (i, b, phase): i cells processed, b blocks placed, phase 1 means a
// block has just finished and the next cell must be empty (or the end).
// Returns null on contradiction, else { forced, count } with forced[i] in
// {-1, 0, 1} and count capped at countCap+1 (countCap 0 skips counting).
function solveLine(cells, n, clues, countCap, forcedOut) {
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
  if (!canBuf[at(0, 0, 0)]) return null;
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
    else if (!canFill && !canEmpty[i]) return null;
    else forcedOut[i] = -1;
  }
  let count = 0;
  if (countCap > 0) {
    const cap = countCap + 1;
    cntBuf.fill(0, 0, S);
    cntBuf[at(0, 0, 0)] = 1;
    for (let i = 0; i < n; i++) {
      const notFilled = cells[i] !== 1;
      for (let b = 0; b < B; b++) {
        for (let ph = 0; ph < 2; ph++) {
          const v = cntBuf[at(i, b, ph)];
          if (!v) continue;
          if (notFilled) {
            const t = at(i + 1, b, 0);
            cntBuf[t] = Math.min(cap, cntBuf[t] + v);
          }
          if (ph === 0 && b < k) {
            const len = clues[b];
            if (i + len <= n && zeroPrefBuf[i + len] - zeroPrefBuf[i] === 0) {
              const t = at(i + len, b + 1, 1);
              cntBuf[t] = Math.min(cap, cntBuf[t] + v);
            }
          }
        }
      }
    }
    count = Math.min(cap, cntBuf[at(n, k, 0)] + cntBuf[at(n, k, 1)]);
  }
  return { count };
}

// Enumerate placements of a line consistent with cells, up to cap.
function enumeratePlacements(cells, n, clues, cap) {
  const k = clues.length;
  const out = [];
  const cur = new Int8Array(n);
  const suffixMin = new Array(k + 1).fill(0);
  for (let b = k - 1; b >= 0; b--) suffixMin[b] = suffixMin[b + 1] + clues[b] + (b + 1 < k ? 1 : 0);
  function rec(i, b) {
    if (out.length >= cap) return;
    if (b === k) {
      for (let j = i; j < n; j++) {
        if (cells[j] === 1) return;
        cur[j] = 0;
      }
      out.push(Int8Array.from(cur));
      return;
    }
    if (i >= n || n - i < suffixMin[b]) return;
    const len = clues[b];
    if (i + len <= n) {
      let ok = true;
      for (let j = i; j < i + len; j++) if (cells[j] === 0) { ok = false; break; }
      if (ok && i + len < n && cells[i + len] === 1) ok = false;
      if (ok) {
        for (let j = i; j < i + len; j++) cur[j] = 1;
        if (i + len < n) cur[i + len] = 0;
        rec(i + len + 1, b + 1);
        if (out.length >= cap) return;
      }
    }
    if (cells[i] !== 1) {
      cur[i] = 0;
      rec(i + 1, b);
    }
  }
  rec(0, 0);
  return out;
}

// --------------------------------------------------------------- propagation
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
      if (!solveLine(lineBuf, W, rowClues[r], 0, forcedBuf)) return false;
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
      if (!solveLine(lineBuf, H, colClues[c], 0, forcedBuf)) return false;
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

function isComplete(grid) {
  for (let i = 0; i < grid.length; i++) if (grid[i] === -1) return false;
  return true;
}

// Components of the unknown-cell bipartite graph (rows linked to columns
// by unknown cells). Each component: { rows, cols, cells }.
function components(grid, W, H) {
  const rowSeen = new Uint8Array(H);
  const colSeen = new Uint8Array(W);
  const comps = [];
  for (let r0 = 0; r0 < H; r0++) {
    if (rowSeen[r0]) continue;
    let hasUnknown = false;
    for (let c = 0; c < W; c++) if (grid[r0 * W + c] === -1) { hasUnknown = true; break; }
    if (!hasUnknown) { rowSeen[r0] = 1; continue; }
    const rows = [];
    const cols = [];
    const cells = [];
    const stack = [["r", r0]];
    rowSeen[r0] = 1;
    while (stack.length) {
      const [kind, idx] = stack.pop();
      if (kind === "r") {
        rows.push(idx);
        for (let c = 0; c < W; c++) {
          if (grid[idx * W + c] !== -1) continue;
          cells.push(idx * W + c);
          if (!colSeen[c]) { colSeen[c] = 1; stack.push(["c", c]); }
        }
      } else {
        cols.push(idx);
        for (let r = 0; r < H; r++) {
          if (grid[r * W + idx] !== -1) continue;
          if (!rowSeen[r]) { rowSeen[r] = 1; stack.push(["r", r]); }
        }
      }
    }
    comps.push({ rows, cols, cells });
  }
  return comps;
}

// Pick a branching line of a component: among the lines with the fewest
// unknown cells, the one with the fewest placements (counted with a cap).
function pickLine(grid, W, H, rowClues, colClues, comp) {
  const candidates = [];
  for (const r of comp.rows) {
    let unknown = 0;
    for (let c = 0; c < W; c++) if (grid[r * W + c] === -1) unknown++;
    if (unknown) candidates.push({ isRow: true, index: r, unknown });
  }
  for (const c of comp.cols) {
    let unknown = 0;
    for (let r = 0; r < H; r++) if (grid[r * W + c] === -1) unknown++;
    if (unknown) candidates.push({ isRow: false, index: c, unknown });
  }
  if (!candidates.length) return null;
  candidates.sort((x, y) => x.unknown - y.unknown || (x.isRow === y.isRow ? x.index - y.index : x.isRow ? -1 : 1));
  let best = null;
  const forced = new Int8Array(128);
  for (const cand of candidates.slice(0, 8)) {
    const n = cand.isRow ? W : H;
    const clues = cand.isRow ? rowClues[cand.index] : colClues[cand.index];
    if (cand.isRow) for (let c = 0; c < W; c++) lineBuf[c] = grid[cand.index * W + c];
    else for (let r = 0; r < H; r++) lineBuf[r] = grid[r * W + cand.index];
    const cap = best ? best.count - 1 : 64;
    const res = solveLine(lineBuf, n, clues, cap, forced);
    if (!res) return { contradiction: true };
    if (res.count > 1 && (!best || res.count < best.count)) {
      best = { isRow: cand.isRow, index: cand.index, cells: Int8Array.from(lineBuf.subarray(0, n)), n, clues, count: res.count, unknown: cand.unknown };
      if (best.count === 2) break;
    }
  }
  if (best) return best;
  // Every candidate count exceeded the cap: fall back to the line with
  // the fewest unknowns for cell branching.
  const cand = candidates[0];
  const n = cand.isRow ? W : H;
  if (cand.isRow) for (let c = 0; c < W; c++) lineBuf[c] = grid[cand.index * W + c];
  else for (let r = 0; r < H; r++) lineBuf[r] = grid[r * W + cand.index];
  return { isRow: cand.isRow, index: cand.index, cells: Int8Array.from(lineBuf.subarray(0, n)), n, clues: cand.isRow ? rowClues[cand.index] : colClues[cand.index], count: 65, unknown: cand.unknown };
}

// Order placements by agreement with perpendicular fill ratios, then
// lexicographically, for a deterministic and usually lucky order.
function orderPlacements(placements, pick, rowFill, colFill) {
  const scored = placements.map((p) => {
    let score = 0;
    for (let i = 0; i < p.length; i++) {
      const f = pick.isRow ? colFill[i] : rowFill[i];
      score += p[i] === 1 ? f : 1 - f;
    }
    return { p, score };
  });
  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    for (let i = 0; i < a.p.length; i++) if (a.p[i] !== b.p[i]) return a.p[i] - b.p[i];
    return 0;
  });
  return scored.map((s) => s.p);
}

// Search one component; returns a grid with that component solved (other
// components untouched), or null on contradiction / budget exhaustion.
// Probing: test both values of unknown cells (most constrained lines
// first) with targeted propagation. A value that contradicts forces the
// other. Trials per call are capped so branching still gets budget.
// Returns { grid, branch } possibly improved with a branch suggestion,
// { solved } when a trial completes the component, or a contradiction.
function probeComp(grid, W, H, rowClues, colClues, comp, budget) {
  let trials = 0;
  let branch = null;
  let branchScore = -1;
  for (let pass = 0; pass < 3; pass++) {
    const rowUnknown = new Int32Array(H);
    const colUnknown = new Int32Array(W);
    for (const pos of comp.cells) {
      if (grid[pos] !== -1) continue;
      rowUnknown[Math.floor(pos / W)]++;
      colUnknown[pos % W]++;
    }
    // Placement counts per line (capped) target probing at the cells of
    // the most constrained lines, where contradictions are likeliest.
    const forcedTmp = new Int8Array(128);
    const rowCount = new Int32Array(H).fill(257);
    const colCount = new Int32Array(W).fill(257);
    for (const r of comp.rows) {
      if (!rowUnknown[r]) continue;
      for (let c = 0; c < W; c++) lineBuf[c] = grid[r * W + c];
      const res = solveLine(lineBuf, W, rowClues[r], 256, forcedTmp);
      rowCount[r] = res ? res.count : 0;
    }
    for (const c of comp.cols) {
      if (!colUnknown[c]) continue;
      for (let r = 0; r < H; r++) lineBuf[r] = grid[r * W + c];
      const res = solveLine(lineBuf, H, colClues[c], 256, forcedTmp);
      colCount[c] = res ? res.count : 0;
    }
    const cells = comp.cells
      .filter((pos) => grid[pos] === -1)
      .sort((a, b) => {
        const ca = Math.min(rowCount[Math.floor(a / W)], colCount[a % W]);
        const cb = Math.min(rowCount[Math.floor(b / W)], colCount[b % W]);
        if (ca !== cb) return ca - cb;
        const sa = rowUnknown[Math.floor(a / W)] + colUnknown[a % W];
        const sb = rowUnknown[Math.floor(b / W)] + colUnknown[b % W];
        return sa - sb || a - b;
      });
    if (!cells.length) return { grid, branch };
    let forcedAny = false;
    for (const pos of cells) {
      if (grid[pos] !== -1) continue;
      if (budget.nodes <= 0 || trials >= 900 || timeUp(budget)) return { grid, branch };
      const r = Math.floor(pos / W);
      const c = pos % W;
      let forcedVal = -1;
      let minForced = Infinity;
      let majority = 1;
      for (const v of [1, 0]) {
        budget.nodes--;
        trials++;
        const trial = Int8Array.from(grid);
        trial[pos] = v;
        if (!propagate(trial, W, H, rowClues, colClues, [r], [c])) {
          forcedVal = 1 - v;
          break;
        }
        let compDone = true;
        let forcedCount = 0;
        for (const q of comp.cells) {
          if (trial[q] === -1) compDone = false;
          else if (grid[q] === -1) forcedCount++;
        }
        if (compDone) return { solved: trial };
        if (forcedCount < minForced) { minForced = forcedCount; majority = v; }
      }
      if (forcedVal !== -1) {
        grid[pos] = forcedVal;
        if (!propagate(grid, W, H, rowClues, colClues, [r], [c])) return { contradiction: true };
        forcedAny = true;
      } else if (minForced > branchScore) {
        branchScore = minForced;
        branch = { pos, order: majority === 1 ? [1, 0] : [0, 1] };
      }
    }
    if (!forcedAny) break;
  }
  return { grid, branch };
}

function timeUp(budget) {
  if (budget.expired) return true;
  if (!budget.deadline) return false;
  if ((++budget.checks & 15) !== 0) return false;
  if (Date.now() >= budget.deadline) { budget.expired = true; return true; }
  return false;
}

function searchComp(grid, W, H, rowClues, colClues, rowFill, colFill, comp, budget, initRows, initCols, depth) {
  if (budget.nodes <= 0 || timeUp(budget)) return null;
  budget.nodes--;
  if (!propagate(grid, W, H, rowClues, colClues, initRows, initCols)) return null;
  let remaining = 0;
  for (const pos of comp.cells) if (grid[pos] === -1) remaining++;
  if (remaining === 0) return grid;
  const probed = probeComp(grid, W, H, rowClues, colClues, comp, budget);
  if (probed.contradiction) return null;
  if (probed.solved) return probed.solved;
  grid = probed.grid;
  remaining = 0;
  for (const pos of comp.cells) if (grid[pos] === -1) remaining++;
  if (remaining === 0) return grid;
  const pick = pickLine(grid, W, H, rowClues, colClues, comp);
  if (!pick || pick.contradiction) return null;
  if (pick.count <= 64) {
    const placements = enumeratePlacements(pick.cells, pick.n, pick.clues, 64);
    if (placements.length === 0) return null;
    const ordered = orderPlacements(placements, pick, rowFill, colFill);
    for (const p of ordered) {
      if (budget.nodes <= 0) return null;
      const next = Int8Array.from(grid);
      const dirtyRows = [];
      const dirtyCols = [];
      for (let i = 0; i < p.length; i++) {
        const pos = pick.isRow ? pick.index * W + i : i * W + pick.index;
        if (next[pos] === -1) {
          next[pos] = p[i];
          if (pick.isRow) dirtyCols.push(i); else dirtyRows.push(i);
        }
      }
      const solved = searchComp(next, W, H, rowClues, colClues, rowFill, colFill, comp, budget, dirtyRows, dirtyCols, (depth || 0) + 1);
      if (solved) return solved;
    }
    return null;
  }
  // Many placements: branch on the probing suggestion when there is one,
  // else on the unknown cell whose sampled placement frequency is
  // closest to one half, majority value first.
  if (probed.branch && grid[probed.branch.pos] === -1) {
    const cellPos = probed.branch.pos;
    for (const v of probed.branch.order) {
      if (budget.nodes <= 0) return null;
      const next = Int8Array.from(grid);
      next[cellPos] = v;
      const solved = searchComp(next, W, H, rowClues, colClues, rowFill, colFill, comp, budget,
        [Math.floor(cellPos / W)], [cellPos % W], (depth || 0) + 1);
      if (solved) return solved;
    }
    return null;
  }
  const sample = enumeratePlacements(pick.cells, pick.n, pick.clues, 256);
  let cellI = -1;
  let cellFreq = 0;
  let bestDist = Infinity;
  for (let i = 0; i < pick.n; i++) {
    if (pick.cells[i] !== -1) continue;
    let ones = 0;
    for (const p of sample) if (p[i] === 1) ones++;
    const freq = sample.length ? ones / sample.length : 0.5;
    const dist = Math.abs(freq - 0.5);
    if (dist < bestDist) { bestDist = dist; cellI = i; cellFreq = freq; }
  }
  if (cellI === -1) return null;
  const cellPos = pick.isRow ? pick.index * W + cellI : cellI * W + pick.index;
  const order = cellFreq >= 0.5 ? [1, 0] : [0, 1];
  for (const v of order) {
    if (budget.nodes <= 0) return null;
    const next = Int8Array.from(grid);
    next[cellPos] = v;
    const solved = searchComp(next, W, H, rowClues, colClues, rowFill, colFill, comp, budget,
      [Math.floor(cellPos / W)], [cellPos % W], (depth || 0) + 1);
    if (solved) return solved;
  }
  return null;
}

function solvePuzzle(puzzle, nodeBudget, deadline) {
  const { W, H, rowClues, colClues } = puzzle;
  const rowFill = rowClues.map((cl) => cl.reduce((a, b) => a + b, 0) / W);
  const colFill = colClues.map((cl) => cl.reduce((a, b) => a + b, 0) / H);
  const budget = { nodes: nodeBudget, deadline: deadline || 0, checks: 0, expired: false };
  let grid = new Int8Array(W * H).fill(-1);
  let solved = false;
  if (propagate(grid, W, H, rowClues, colClues)) {
    if (isComplete(grid)) {
      solved = true;
    } else {
      const comps = components(grid, W, H).sort((a, b) => a.cells.length - b.cells.length);
      solved = true;
      for (const comp of comps) {
        const res = searchComp(Int8Array.from(grid), W, H, rowClues, colClues, rowFill, colFill, comp, budget);
        if (!res) { solved = false; break; }
        grid = res;
      }
      if (solved && !isComplete(grid)) solved = false;
    }
  }
  if (!solved) {
    // Best-effort completion so the answer is always in format.
    propagate(grid, W, H, rowClues, colClues);
    for (let i = 0; i < grid.length; i++) if (grid[i] === -1) grid[i] = 0;
  }
  let text = "";
  for (let r = 0; r < H; r++) {
    for (let c = 0; c < W; c++) text += grid[r * W + c] === 1 ? "#" : ".";
    text += "\n";
  }
  return { text, solved, nodesUsed: nodeBudget - budget.nodes };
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
  // Phase 1: write a format-valid fallback for every instance first, so
  // every instance always has an answer on disk.
  const TOTAL_MS = 42000;
  const start = Date.now();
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
  // Phase 2: search smallest first. Each puzzle's deadline is its area
  // share of the total wall budget measured from the start, so unused
  // time rolls forward to larger puzzles. The 42 s internal budget keeps
  // the whole run inside the 60 s grader wall on a slower single CPU;
  // node budgets remain as a backstop.
  const totalArea = jobs.reduce((s, j) => s + j.puzzle.W * j.puzzle.H, 0) || 1;
  let cumArea = 0;
  for (const job of jobs) {
    const area = job.puzzle.W * job.puzzle.H;
    cumArea += area;
    const deadline = Math.min(start + TOTAL_MS, start + Math.max(2000, Math.floor((TOTAL_MS * cumArea) / totalArea)));
    const budget = 4000 + area * 60;
    const { text, solved } = solvePuzzle(job.puzzle, budget, deadline);
    if (solved) writeFileSync(join(OUTPUT_DIR, job.id, "solution.txt"), text, "utf8");
    if (Date.now() >= start + TOTAL_MS) break;
  }
}

main();
