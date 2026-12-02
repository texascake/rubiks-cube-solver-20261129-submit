// Two-phase (Kociemba) IDA* search — my own implementation.
// Phase 1: reduce to G1 = <U,D,R2,F2,L2,B2> (twist = flip = slice = 0).
// Phase 2: solve inside G1. Node counts are the only budget: no clock is
// read anywhere, so two runs with the same budget are byte-identical.
// Move order is fixed and canonical: no face twice in a row, and opposite
// faces only in the order U before D, R before L, F before B (the two faces
// commute, so one order suffices). First-best wins on ties.

import { G1_MOVES, coordsOf } from './tables.mjs';

const BUDGET = { code: 'budget' };

// Allowed next moves per last face (6 = start, no restriction). Entries are
// indices into `moves` (for the 18-move list the index is the move number;
// for the G1 list it is the G1 slot, mapped through G1_MOVES by the caller).
function buildAllowed(moves) {
  const out = [];
  for (let last = 0; last <= 6; last++) {
    const list = [];
    for (let i = 0; i < moves.length; i++) {
      const m = moves[i];
      const f = (m / 3) | 0;
      if (last <= 5) {
        if (f === last) continue;
        if (last >= 3 && f === last - 3) continue;
      }
      list.push(i);
    }
    out.push(list);
  }
  return out;
}
const ALL18 = [];
for (let m = 0; m < 18; m++) ALL18.push(m);
const ALLOWED1 = buildAllowed(ALL18);
const ALLOWED2 = buildAllowed(G1_MOVES);

export function solve(tables, cube, opts) {
  const maxLength = opts && opts.maxLength !== undefined ? opts.maxLength : 22;
  const budget = opts && opts.nodes !== undefined ? opts.nodes : Infinity;
  const first = !!(opts && opts.first);
  // Phase-1 depth cap (default 12, the diameter of the phase-1 space).
  // Capping below 12 skips the by far most expensive enumeration level;
  // a caller that caps at 11 trades the rare d1 = 12 solutions for a ~10x
  // cheaper search.
  const d1CapOpt = opts && opts.d1Cap !== undefined ? opts.d1Cap : 12;
  const start = coordsOf(cube);

  const S = {
    t: tables,
    budget,
    first,
    spent: 0,
    bestLen: maxLength + 1,
    best: null,
    d1: 0,
    p1: new Int32Array(24),
    p2: new Int32Array(24),
  };
  const T = tables;
  const twistMove = T.twistMove, flipMove = T.flipMove, frtoBrMove = T.frtoBrMove;
  const cp6Move = T.cp6Move, e3aMove = T.e3aMove, e3bMove = T.e3bMove;
  const slicePosOf = T.slicePosOfFRtoBR, sliceTwist = T.sliceTwist, sliceFlip = T.sliceFlip;
  const twistFlip = T.twistFlip;
  const mergeE3 = T.mergeE3, moveParity = T.moveParity;
  const spMove = T.slicePermMoveG1, ep6Move = T.ep6MoveG1, parFlip = T.parFlipG1;
  const p2a = T.p2a, p2b = T.p2b;

  // Phase 2 IDA* inside G1. Returns true when a solution was recorded and
  // the caller should stop everything (first mode only).
  function dfs2(sp, cp6, ep6, parity, depth, maxDepth, lastFace) {
    if (S.spent >= S.budget) throw BUDGET;
    S.spent++;
    if (depth === maxDepth) {
      if (sp === 0 && cp6 === 0 && ep6 === 0 && parity === 0) {
        const total = S.d1 + maxDepth;
        if (total < S.bestLen) {
          S.bestLen = total;
          const moves = new Array(total);
          for (let i = 0; i < S.d1; i++) moves[i] = S.p1[i];
          for (let i = 0; i < maxDepth; i++) moves[S.d1 + i] = S.p2[i];
          S.best = moves;
        }
        return true;
      }
      return false;
    }
    const remain = maxDepth - depth;
    const base = (sp * 20160 + cp6) * 2 + parity;
    const baseB = (sp * 20160 + ep6) * 2 + parity;
    const d2 = p2a[base] > p2b[baseB] ? p2a[base] : p2b[baseB];
    if (d2 > remain) return false;
    const list = ALLOWED2[lastFace];
    for (let i = 0; i < list.length; i++) {
      const g = list[i];
      const m = G1_MOVES[g];
      const f = (m / 3) | 0;
      S.p2[depth] = m;
      const nsp = spMove[sp * 10 + g];
      const ncp6 = cp6Move[cp6 * 18 + m];
      const nep6 = ep6Move[ep6 * 10 + g];
      const npar = parity ^ parFlip[g];
      if (dfs2(nsp, ncp6, nep6, npar, depth + 1, maxDepth, f)) return true;
    }
    return false;
  }

  // Try phase 2 from a G1 leaf reached after S.d1 phase-1 moves.
  // Returns true when a solution was recorded and the caller should stop
  // everything (first mode only).
  function tryPhase2(slicePerm, cp6, ep6, parity, lastFace) {
    const base = (slicePerm * 20160 + cp6) * 2 + parity;
    const baseB = (slicePerm * 20160 + ep6) * 2 + parity;
    const d2min = p2a[base] > p2b[baseB] ? p2a[base] : p2b[baseB];
    for (let d2 = d2min; S.d1 + d2 < S.bestLen; d2++) {
      // dfs2 returning true unwinds that phase-2 call once a solution of
      // this length is found (longer d2 cannot improve it). Only in first
      // mode does it stop the whole search; otherwise phase 1 keeps going.
      if (dfs2(slicePerm, cp6, ep6, parity, 0, d2, lastFace)) return S.first;
    }
    return false;
  }

  // Phase-1 IDA* to exactly maxDepth moves. Returns true when a solution was
  // recorded and the caller should stop everything (first mode only).
  function dfs1(twist, flip, frtoBr, cp6, e3a, e3b, parity, depth, maxDepth, lastFace) {
    if (S.spent >= S.budget) throw BUDGET;
    S.spent++;
    const slice = slicePosOf[frtoBr];
    if (depth === maxDepth) {
      if (twist === 0 && flip === 0 && slice === 0) {
        const slicePerm = frtoBr; // slice == 0, so frtoBr == slicePerm
        const ep6 = mergeE3[e3a * 1320 + e3b];
        if (ep6 !== 65535) {
          if (tryPhase2(slicePerm, cp6, ep6, parity, lastFace)) return true;
        }
      }
      return false;
    }
    const remain = maxDepth - depth;
    const a = sliceTwist[slice * 2187 + twist];
    const b = sliceFlip[slice * 2048 + flip];
    let d1 = a > b ? a : b;
    if (d1 > remain) return false;
    // Only consult the third table when the first two do not already prune:
    // it can only raise the bound, so a node pruned here needs no lookup.
    const c = twistFlip[twist * 2048 + flip];
    if (c > d1) {
      if (c > remain) return false;
      d1 = c;
    }
    const list = ALLOWED1[lastFace];
    const twBase = twist * 18, flBase = flip * 18, frBase = frtoBr * 18;
    const cpBase = cp6 * 18, eaBase = e3a * 18, ebBase = e3b * 18;
    for (let i = 0; i < list.length; i++) {
      const m = list[i];
      const f = (m / 3) | 0;
      S.p1[depth] = m;
      if (dfs1(
        twistMove[twBase + m],
        flipMove[flBase + m],
        frtoBrMove[frBase + m],
        cp6Move[cpBase + m],
        e3aMove[eaBase + m],
        e3bMove[ebBase + m],
        parity ^ moveParity[m],
        depth + 1, maxDepth, f,
      )) return true;
    }
    return false;
  }

  try {
    // Phase-1 depth is at most 12 (the diameter of the phase-1 space).
    const d1Cap = maxLength < d1CapOpt ? maxLength : d1CapOpt;
    for (let d1 = 0; d1 <= d1Cap && d1 < S.bestLen; d1++) {
      S.d1 = d1;
      if (dfs1(start.twist, start.flip, start.frtoBr, start.cp6,
               start.e3a, start.e3b, start.parity, 0, d1, 6)) break;
    }
  } catch (e) {
    if (e !== BUDGET) throw e;
  }
  // Always returns the nodes spent, even when no solution was found, so
  // the driver can account the budget exactly.
  return { moves: S.best, spent: S.spent };
}
