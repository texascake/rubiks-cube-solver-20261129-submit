// Six views: 3 G1 axes x {forward, inverse} — my own implementation.
// A view is a facelet-string transform plus the matching move transform.
// Rotations are derived from the 3-D facelet map below (each facelet index
// has an (x, y, z) position; x = R, y = U, z = F). A rotation permutes the
// 54 positions; the move mapping follows the face normals. The inverse view
// solves the inverse cube; its solution is inverted back (reverse order,
// each move inverted). Every view's solution is replay-verified by the
// driver, so a broken view can only waste its node budget, never corrupt
// an answer.

import { Cube, invertMove, moveFace } from './cube.mjs';

// (x, y, z) of every facelet index, from the Kociemba net layout:
// U rows run B->F, D rows F->B, R/F/L/B rows run U->D with columns as seen
// from outside the face.
const POS = [];
for (let idx = 0; idx < 54; idx++) {
  const face = (idx / 9) | 0;
  const r = (((idx % 9) / 3) | 0);
  const c = idx % 3;
  let p;
  if (face === 0) p = [c - 1, 1, r - 1];       // U
  else if (face === 1) p = [1, 1 - r, 1 - c];  // R
  else if (face === 2) p = [c - 1, 1 - r, 1];  // F
  else if (face === 3) p = [c - 1, -1, 1 - r]; // D
  else if (face === 4) p = [-1, 1 - r, c - 1]; // L
  else p = [1 - c, 1 - r, -1];                 // B
  POS.push(p);
}
const POS_INDEX = new Map();

// Face normals in face order U, R, F, D, L, B.
const NORMALS = [[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1]];

for (let i = 0; i < 54; i++) {
  const face = (i / 9) | 0;
  POS_INDEX.set(POS[i].join(',') + '|' + NORMALS[face].join(','), i);
}

// Rotations, as functions on [x, y, z]. ROT_RL tips the cube so the old R
// face becomes U (rotation about the F-B axis); ROT_FB tips it so the old
// F face becomes U (rotation about the R-L axis).
function rotRL(p) { return [-p[1], p[0], p[2]]; }
function rotRLInv(p) { return [p[1], -p[0], p[2]]; }
function rotFB(p) { return [p[0], p[2], -p[1]]; }
function rotFBInv(p) { return [p[0], -p[2], p[1]]; }

function permFor(rotInv) {
  // A facelet is a (position, normal) pair: three facelets share one corner
  // position. The facelet that moves to facelet i is the one at Rot^-1 of
  // i's position with Rot^-1 of i's normal.
  const perm = new Array(54);
  for (let i = 0; i < 54; i++) {
    const face = (i / 9) | 0;
    const srcPos = rotInv(POS[i]);
    const srcNormal = rotInv(NORMALS[face]);
    perm[i] = POS_INDEX.get(srcPos.join(',') + '|' + srcNormal.join(','));
  }
  return perm;
}

function faceMapFor(rotInv) {
  const map = new Array(6);
  for (let f = 0; f < 6; f++) {
    const src = rotInv(NORMALS[f]);
    for (let g = 0; g < 6; g++) {
      if (NORMALS[g][0] === src[0] && NORMALS[g][1] === src[1] && NORMALS[g][2] === src[2]) {
        map[f] = g;
        break;
      }
    }
  }
  return map;
}

// Relabelling of face letters under a rotation: a facelet whose colour was
// the old face f now belongs to the face the rotation carries f to. (A
// facelet letter names the face whose centre colour the facelet has, so a
// rotated cube's string needs both a position permutation and a relabelling;
// without the relabelling the centres would fail to parse.)
function relabelFor(rot) {
  const map = new Array(6);
  for (let f = 0; f < 6; f++) {
    const dst = rot(NORMALS[f]);
    for (let g = 0; g < 6; g++) {
      if (NORMALS[g][0] === dst[0] && NORMALS[g][1] === dst[1] && NORMALS[g][2] === dst[2]) {
        map[f] = g;
        break;
      }
    }
  }
  return map;
}

function rotateFacelets(s, perm, relabel) {
  const out = new Array(54);
  for (let i = 0; i < 54; i++) out[i] = 'URFDLB'[relabel['URFDLB'.indexOf(s[perm[i]])]];
  return out.join('');
}

function unrotateMoves(moves, faceMap) {
  const out = new Array(moves.length);
  for (let i = 0; i < moves.length; i++) {
    const m = moves[i];
    out[i] = faceMap[moveFace(m)] * 3 + (m % 3);
  }
  return out;
}

function invertMoves(moves) {
  const out = new Array(moves.length);
  for (let i = 0; i < moves.length; i++) out[i] = invertMove(moves[moves.length - 1 - i]);
  return out;
}

function invertFacelets(s) {
  return Cube.fromFacelets(s).inverse().toFacelets();
}

// A view: transform the cube's facelets, solve, then map the solution back.
function makeView(name, perm, relabel, faceMap, inverse) {
  return {
    name,
    transform(s) {
      let t = perm ? rotateFacelets(s, perm, relabel) : s;
      if (inverse) t = invertFacelets(t);
      return t;
    },
    untransform(moves) {
      let m = inverse ? invertMoves(moves) : moves;
      if (faceMap) m = unrotateMoves(m, faceMap);
      return m;
    },
  };
}

const RL_PERM = permFor(rotRLInv);
const RL_FACES = faceMapFor(rotRLInv);
const RL_RELABEL = relabelFor(rotRL);
const FB_PERM = permFor(rotFBInv);
const FB_FACES = faceMapFor(rotFBInv);
const FB_RELABEL = relabelFor(rotFB);

// Fixed view order: UD-forward, UD-inverse, RL-forward, RL-inverse,
// FB-forward, FB-inverse. First-best wins on ties.
export const VIEWS = [
  makeView('UD-fwd', null, null, null, false),
  makeView('UD-inv', null, null, null, true),
  makeView('RL-fwd', RL_PERM, RL_RELABEL, RL_FACES, false),
  makeView('RL-inv', RL_PERM, RL_RELABEL, RL_FACES, true),
  makeView('FB-fwd', FB_PERM, FB_RELABEL, FB_FACES, false),
  makeView('FB-inv', FB_PERM, FB_RELABEL, FB_FACES, true),
];

// Exported for tests.
export const _viewInternals = { POS, rotRL, rotFB, RL_PERM, FB_PERM, RL_FACES, FB_FACES };
