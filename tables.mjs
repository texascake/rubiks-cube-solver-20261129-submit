// Coordinate tables for the two-phase solver (my own implementation).
// Coordinates (all read off the cubie cube, all move tables built at runtime
// by BFS / representative cubes; nothing is shipped as data):
//   twist   0..2186  corner orientation (base-3 over 7 corners)
//   flip    0..2047  edge orientation (bits over 11 edges)
//   slice   0..494   which 4 of the 12 positions hold the slice edges
//   frtoBr  0..11879 slice * 24 + slicePerm (order of slice edges)
//   cp6     0..20159 positions of corners URF,UFL,ULB,UBR,DFR,DLF (8P6)
//   e3a     0..1319  positions of edges UR,UF,UL (12P3)
//   e3b     0..1319  positions of edges UB,DR,DF (12P3)
//   ep6     0..20159 positions of edges UR,UF,UL,UB,DR,DF among the 8
//                    non-slice positions (8P6; defined only inside G1)
//   parity  0..1     corner permutation parity
// Phase 1 works on (twist, flip, slice); phase 2 on (slicePerm, cp6, ep6,
// parity). The phase-1 search also tracks (frtoBr, cp6, e3a, e3b, parity) so
// that a phase-1 leaf in G1 can enter phase 2 with no reconstruction.

import { Cube, BASIC, permParity } from './cube.mjs';

// G1 moves (phase 2): U, U2, U', R2, F2, D, D2, D', L2, B2.
export const G1_MOVES = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
export const G1_COUNT = 10;

// Small binomial table C(n, k) for n <= 12.
const BINOM = [];
for (let n = 0; n <= 12; n++) {
  BINOM[n] = [];
  for (let k = 0; k <= 12; k++) {
    if (k < 0 || k > n) BINOM[n][k] = 0;
    else if (k === 0 || k === n) BINOM[n][k] = 1;
    else BINOM[n][k] = BINOM[n - 1][k - 1] + BINOM[n - 1][k];
  }
}

// ---- coordinate readers (cubie cube -> integer) ----

export function twistOf(c) {
  let t = 0;
  for (let i = 0; i < 7; i++) t = t * 3 + c.co[i];
  return t;
}

export function flipOf(c) {
  let f = 0;
  for (let i = 0; i < 11; i++) f = f * 2 + c.eo[i];
  return f;
}

// Positions holding the four slice edges (ep 8..11), ascending.
export function slicePositionsOf(c) {
  const q = [];
  for (let p = 0; p < 12; p++) if (c.ep[p] >= 8) q.push(p);
  return q;
}

// Colex combination index of four ascending positions q0<q1<q2<q3.
export function sliceIndexOfPositions(q) {
  return BINOM[q[0]][1] + BINOM[q[1]][2] + BINOM[q[2]][3] + BINOM[q[3]][4];
}

export function sliceOf(c) {
  // Colex index, flipped so the solved slice (edges at positions 8..11)
  // is 0: G1 is exactly twist == 0, flip == 0, slice == 0.
  return 494 - sliceIndexOfPositions(slicePositionsOf(c));
}

// Lehmer index of the slice-edge order: scanning positions 0..11, the slice
// edges appear in some order; that order as a permutation of [8,9,10,11].
export function slicePermOf(c) {
  let idx = 0;
  let seen = 0;
  const used = [false, false, false, false];
  for (let p = 0; p < 12; p++) {
    const e = c.ep[p];
    if (e >= 8) {
      let r = 0;
      for (let v = 8; v < e; v++) if (!used[v - 8]) r++;
      idx = idx * (4 - seen) + r;
      seen++;
      used[e - 8] = true;
    }
  }
  return idx;
}

export function frtoBrOf(c) { return sliceOf(c) * 24 + slicePermOf(c); }

// Positions of the given cubies (corners 0..5 or edges), then the k-permutation
// rank of those positions among n slots (mixed radix, first item most weight).
function permRank(positions, n) {
  const k = positions.length;
  const used = new Array(n).fill(false);
  let idx = 0;
  for (let j = 0; j < k; j++) {
    let r = 0;
    for (let p = 0; p < positions[j]; p++) if (!used[p]) r++;
    idx = idx * (n - j) + r;
    used[positions[j]] = true;
  }
  return idx;
}

// Inverse of permRank: rank -> positions array (length k, distinct, < n).
export function permUnrank(idx, k, n) {
  const used = new Array(n).fill(false);
  const pos = new Array(k);
  const digits = new Array(k);
  let rest = idx;
  for (let j = k - 1; j >= 0; j--) {
    digits[j] = rest % (n - j);
    rest = (rest / (n - j)) | 0;
  }
  for (let j = 0; j < k; j++) {
    let r = digits[j];
    let p = 0;
    for (;; p++) {
      if (!used[p]) {
        if (r === 0) break;
        r--;
      }
    }
    pos[j] = p;
    used[p] = true;
  }
  return pos;
}

function positionsOfCubies(cp, wanted) {
  const pos = new Array(wanted.length);
  for (let i = 0; i < cp.length; i++) {
    for (let j = 0; j < wanted.length; j++) if (cp[i] === wanted[j]) pos[j] = i;
  }
  return pos;
}

export function cp6Of(c) { return permRank(positionsOfCubies(c.cp, [0, 1, 2, 3, 4, 5]), 8); }
export function e3aOf(c) { return permRank(positionsOfCubies(c.ep, [0, 1, 2]), 12); }
export function e3bOf(c) { return permRank(positionsOfCubies(c.ep, [3, 4, 5]), 12); }
// Only valid inside G1 (edges 0..5 all in non-slice positions 0..7).
export function ep6Of(c) { return permRank(positionsOfCubies(c.ep, [0, 1, 2, 3, 4, 5]), 8); }
export function parityOf(c) { return permParity(c.cp); }

export function coordsOf(c) {
  return {
    twist: twistOf(c),
    flip: flipOf(c),
    slice: sliceOf(c),
    frtoBr: frtoBrOf(c),
    cp6: cp6Of(c),
    e3a: e3aOf(c),
    e3b: e3bOf(c),
    parity: parityOf(c),
  };
}

// ---- representative cubes (one cubie cube per coordinate value) ----

function cubeFromTwist(v) {
  const c = new Cube();
  let rest = v;
  const digits = new Array(7);
  for (let i = 6; i >= 0; i--) { digits[i] = rest % 3; rest = (rest / 3) | 0; }
  let sum = 0;
  for (let i = 0; i < 7; i++) { c.co[i] = digits[i]; sum += digits[i]; }
  c.co[7] = (3 - (sum % 3)) % 3;
  return c;
}

function cubeFromFlip(v) {
  const c = new Cube();
  let sum = 0;
  for (let i = 0; i < 11; i++) {
    c.eo[i] = (v >> (10 - i)) & 1;
    sum += c.eo[i];
  }
  c.eo[11] = sum % 2;
  return c;
}

function slicePositionsFromIndex(v) {
  // Invert the (flipped) slice encoding: colex index is 494 - v.
  const target = 494 - v;
  // Invert the colex index: greedy from the largest position down.
  const q = new Array(4);
  let rest = target;
  for (let k = 4; k >= 1; k--) {
    let n = k - 1;
    while (BINOM[n + 1][k] <= rest) n++;
    q[k - 1] = n;
    rest -= BINOM[n][k];
  }
  return q;
}

function cubeFromSlice(v) {
  const c = new Cube();
  const q = slicePositionsFromIndex(v);
  const at = new Set(q);
  let sliceEdge = 8;
  let plainEdge = 0;
  for (let p = 0; p < 12; p++) {
    if (at.has(p)) c.ep[p] = sliceEdge++;
    else c.ep[p] = plainEdge++;
  }
  return c;
}

// Lehmer decode of a permutation index over `items` (array, length k).
function permDecode(idx, items) {
  const k = items.length;
  const digits = new Array(k);
  let rest = idx;
  for (let j = k - 1; j >= 0; j--) {
    digits[j] = rest % (k - j);
    rest = (rest / (k - j)) | 0;
  }
  const pool = items.slice();
  const out = new Array(k);
  for (let j = 0; j < k; j++) out[j] = pool.splice(digits[j], 1)[0];
  return out;
}

function cubeFromFRtoBR(v) {
  const c = new Cube();
  const slice = (v / 24) | 0;
  const perm = v % 24;
  const q = slicePositionsFromIndex(slice);
  const order = permDecode(perm, [8, 9, 10, 11]);
  const at = new Set(q);
  let plainEdge = 0;
  for (let p = 0; p < 12; p++) {
    if (at.has(p)) c.ep[p] = order[q.indexOf(p)];
    else c.ep[p] = plainEdge++;
  }
  return c;
}

function cubeFromCp6(v) {
  const c = new Cube();
  const pos = permUnrank(v, 6, 8);
  const used = new Array(8).fill(false);
  for (let j = 0; j < 6; j++) { c.cp[pos[j]] = j; used[pos[j]] = true; }
  let rest = 6;
  for (let p = 0; p < 8; p++) if (!used[p]) c.cp[p] = rest++;
  return c;
}

function cubeFromE3(v, wanted) {
  const c = new Cube();
  const pos = permUnrank(v, 3, 12);
  const used = new Array(12).fill(false);
  for (let j = 0; j < 3; j++) { c.ep[pos[j]] = wanted[j]; used[pos[j]] = true; }
  let rest = 0;
  for (let p = 0; p < 12; p++) {
    if (!used[p]) {
      while (wanted.indexOf(rest) >= 0) rest++;
      c.ep[p] = rest++;
    }
  }
  return c;
}

// A valid G1 cube with the given phase-2 coordinates. The two unlisted
// corners (6, 7) and edges (6, 7) are placed to match the given parity.
export function cubeFromG1(slicePerm, cp6, ep6, parity) {
  const c = new Cube();
  const cpos = permUnrank(cp6, 6, 8);
  const cused = new Array(8).fill(false);
  for (let j = 0; j < 6; j++) { c.cp[cpos[j]] = j; cused[cpos[j]] = true; }
  const freeC = [];
  for (let p = 0; p < 8; p++) if (!cused[p]) freeC.push(p);
  c.cp[freeC[0]] = 6; c.cp[freeC[1]] = 7;
  if (permParity(c.cp) !== parity) {
    c.cp[freeC[0]] = 7; c.cp[freeC[1]] = 6;
  }
  const epos = permUnrank(ep6, 6, 8);
  const eused = new Array(12).fill(false);
  for (let j = 0; j < 6; j++) { c.ep[epos[j]] = j; eused[epos[j]] = true; }
  const freeE = [];
  for (let p = 0; p < 8; p++) if (!eused[p]) freeE.push(p);
  c.ep[freeE[0]] = 6; c.ep[freeE[1]] = 7;
  if (permParity(c.ep) !== permParity(c.cp)) {
    c.ep[freeE[0]] = 7; c.ep[freeE[1]] = 6;
  }
  const order = permDecode(slicePerm, [8, 9, 10, 11]);
  for (let p = 0; p < 4; p++) c.ep[8 + p] = order[p];
  return c;
}

// Exported for tests.
export const _internals = {
  cubeFromTwist, cubeFromFlip, cubeFromSlice, cubeFromFRtoBR,
  cubeFromCp6, cubeFromE3, permDecode, slicePositionsFromIndex,
};

// ---- move tables (built from representative cubes) ----

const ALL_MOVES = [];
for (let m = 0; m < 18; m++) ALL_MOVES.push(m);

function buildMoveTable(size, repFn, coordFn, moves) {
  const table = new Uint16Array(size * moves.length);
  for (let v = 0; v < size; v++) {
    const base = repFn(v);
    for (let j = 0; j < moves.length; j++) {
      const c = base.clone();
      c.turn(moves[j]);
      table[v * moves.length + j] = coordFn(c);
    }
  }
  return table;
}

// ---- pruning-table BFS ----

// Two-coordinate BFS (phase 1): state = a * sizeB + b, both tables [size x 18].
function bfs2(sizeA, sizeB, tableA, tableB) {
  const total = sizeA * sizeB;
  const dist = new Uint8Array(total).fill(255);
  const queue = new Int32Array(total);
  dist[0] = 0;
  queue[0] = 0;
  let head = 0, tail = 1;
  while (head < tail) {
    const s = queue[head++];
    const d = dist[s];
    const a = (s / sizeB) | 0;
    const b = s - a * sizeB;
    const aBase = a * 18, bBase = b * 18;
    for (let m = 0; m < 18; m++) {
      const ns = tableA[aBase + m] * sizeB + tableB[bBase + m];
      if (dist[ns] === 255) {
        dist[ns] = d + 1;
        queue[tail++] = ns;
      }
    }
  }
  let unreached = 0;
  for (let i = 0; i < total; i++) if (dist[i] === 255) unreached++;
  return { dist, unreached, reached: tail };
}

// Phase-2 BFS: state = (a * sizeB + b) * 2 + parity. tableA is slot-indexed
// [sizeA x 10]; tableB is indexed by bCol[g] per G1 slot g; parity flips by
// parFlip[g].
function bfs2p(sizeA, sizeB, tableA, tableB, bStride, bCol, parFlip) {
  const total = sizeA * sizeB * 2;
  const dist = new Uint8Array(total).fill(255);
  const queue = new Int32Array(total);
  dist[0] = 0;
  queue[0] = 0;
  let head = 0, tail = 1;
  while (head < tail) {
    const s = queue[head++];
    const d = dist[s];
    const parity = s & 1;
    const ab = s >> 1;
    const a = (ab / sizeB) | 0;
    const b = ab - a * sizeB;
    const aBase = a * 10;
    for (let g = 0; g < 10; g++) {
      const na = tableA[aBase + g];
      const nb = tableB[b * bStride + bCol[g]];
      const ns = (na * sizeB + nb) * 2 + (parity ^ parFlip[g]);
      if (dist[ns] === 255) {
        dist[ns] = d + 1;
        queue[tail++] = ns;
      }
    }
  }
  let unreached = 0;
  for (let i = 0; i < total; i++) if (dist[i] === 255) unreached++;
  return { dist, unreached, reached: tail };
}

// Merge (e3a, e3b) -> ep6 for G1 leaves; 65535 when the pair cannot occur
// inside G1 (overlapping positions or a slice position).
function buildMergeE3() {
  const table = new Uint16Array(1320 * 1320);
  for (let a = 0; a < 1320; a++) {
    const pa = permUnrank(a, 3, 12);
    for (let b = 0; b < 1320; b++) {
      const pb = permUnrank(b, 3, 12);
      const pos = [pa[0], pa[1], pa[2], pb[0], pb[1], pb[2]];
      let ok = true;
      for (let i = 0; i < 6; i++) {
        if (pos[i] >= 8) { ok = false; break; }
        for (let j = 0; j < i; j++) if (pos[j] === pos[i]) { ok = false; break; }
        if (!ok) break;
      }
      table[a * 1320 + b] = ok ? permRank(pos, 8) : 65535;
    }
  }
  return table;
}

export function initTables() {
  const t = {};
  t.twistMove = buildMoveTable(2187, _internals.cubeFromTwist, twistOf, ALL_MOVES);
  t.flipMove = buildMoveTable(2048, _internals.cubeFromFlip, flipOf, ALL_MOVES);
  t.sliceMove = buildMoveTable(495, _internals.cubeFromSlice, sliceOf, ALL_MOVES);
  t.frtoBrMove = buildMoveTable(11880, _internals.cubeFromFRtoBR, frtoBrOf, ALL_MOVES);
  t.cp6Move = buildMoveTable(20160, _internals.cubeFromCp6, cp6Of, ALL_MOVES);
  t.e3aMove = buildMoveTable(1320, (v) => _internals.cubeFromE3(v, [0, 1, 2]), e3aOf, ALL_MOVES);
  t.e3bMove = buildMoveTable(1320, (v) => _internals.cubeFromE3(v, [3, 4, 5]), e3bOf, ALL_MOVES);
  t.slicePermMoveG1 = buildMoveTable(24, (v) => cubeFromG1(v, 0, 0, 0), slicePermOf, G1_MOVES);
  t.ep6MoveG1 = buildMoveTable(20160, (v) => cubeFromG1(0, 0, v, 0), ep6Of, G1_MOVES);

  t.slicePosOfFRtoBR = new Uint16Array(11880);
  for (let v = 0; v < 11880; v++) t.slicePosOfFRtoBR[v] = (v / 24) | 0;

  // Parity flip of each of the 18 moves (corner permutation parity).
  t.moveParity = new Uint8Array(18);
  for (let m = 0; m < 18; m++) {
    const c = new Cube();
    c.turn(m);
    t.moveParity[m] = permParity(c.cp);
  }
  t.parFlipG1 = new Uint8Array(10);
  for (let g = 0; g < 10; g++) t.parFlipG1[g] = t.moveParity[G1_MOVES[g]];

  t.mergeE3 = buildMergeE3();

  // Pruning tables.
  const st = bfs2(495, 2187, t.sliceMove, t.twistMove);
  t.sliceTwist = st.dist;
  const sf = bfs2(495, 2048, t.sliceMove, t.flipMove);
  t.sliceFlip = sf.dist;
  const p2a = bfs2p(24, 20160, t.slicePermMoveG1, t.cp6Move, 18, G1_MOVES, t.parFlipG1);
  t.p2a = p2a.dist;
  const p2b = bfs2p(24, 20160, t.slicePermMoveG1, t.ep6MoveG1, 10, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], t.parFlipG1);
  t.p2b = p2b.dist;

  // TwistFlip pruning table (min2phase's third phase-1 table): exact
  // distance in the (twist, flip) projection, 2187 * 2048 states.
  const tf = bfs2(2187, 2048, t.twistMove, t.flipMove);
  t.twistFlip = tf.dist;

  t.stats = {
    sliceTwistUnreached: st.unreached,
    sliceFlipUnreached: sf.unreached,
    p2aUnreached: p2a.unreached,
    p2bUnreached: p2b.unreached,
    twistFlipUnreached: tf.unreached,
    sliceTwistReached: st.reached,
    sliceFlipReached: sf.reached,
    p2aReached: p2a.reached,
    p2bReached: p2b.reached,
    twistFlipReached: tf.reached,
  };
  return t;
}
