// Six-View Two-Phase Rubik's Cube Solver
// Entry for "Build the best Rubik's Cube solver, 29 November 2026".
// All code in this repository was written fresh in the builder session from
// the design doc (research.md) and the author's own knowledge of the Kociemba
// two-phase algorithm. No file was copied from the kit or from any other
// solver; the kit's cube model was used only as a black-box oracle in tests
// (replay comparisons), never as source text to transcribe.
//
// This file: the cubie cube model (my own implementation).
// Faces in Kociemba order U, R, F, D, L, B. A move number m = face * 3 + power
// where power 0 = clockwise quarter turn, 1 = half turn, 2 = counter-clockwise
// quarter turn, each counting as one move in the half-turn metric.

export const FACES = 'URFDLB';
export const FACE_COUNT = 6;
export const MOVE_COUNT = 18;

// Corner positions: URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB.
// Edge positions: UR, UF, UL, UB, DR, DF, DL, DB, FR, FL, BL, BR.
// A move is stored as the permutation it induces on a solved cube:
// newCp[to] = oldCp[move.cp[to]], newCo[to] = oldCo[move.cp[to]] + move.co[to].
// The six quarter turns below are the standard Kociemba/cubejs face turns.
export const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2],
    ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0],
    ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0],
    ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1],
    ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

// Facelet indices (0-based) of each corner / edge position, in Kociemba order.
// Face f occupies indices 9*f .. 9*f+8, rows read as the face is seen from
// outside with U up (F at the bottom of U's picture, F at the top of D's).
// Corner entries list [U/D facelet, next facelet, next facelet] in cyclic order;
// edge entries list [primary facelet, secondary facelet] where the primary
// facelet is on U/D for U/D edges and on F/B for the four slice edges.
export const CORNER_FACELET = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
export const EDGE_FACELET = [
  [5, 10], [7, 19], [3, 37], [1, 46],
  [32, 16], [28, 25], [30, 43], [34, 52],
  [23, 12], [21, 41], [50, 39], [48, 14],
];
// The three (corner) / two (edge) colours of each cubie, in the same cyclic
// order as the facelet tables above: first colour is the U/D colour (corners,
// U/D edges) or the F/B colour (slice edges).
export const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
export const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

export const SOLVED_FACELETS = 'UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB';

// Move names in m = face * 3 + power order.
export const MOVE_NAMES = [];
for (let f = 0; f < 6; f++) {
  MOVE_NAMES.push(FACES[f], FACES[f] + '2', FACES[f] + "'");
}

export function moveName(m) { return MOVE_NAMES[m]; }
export function moveFace(m) { return (m / 3) | 0; }
export function invertMove(m) {
  const f = (m / 3) | 0, p = m % 3;
  return f * 3 + (p === 0 ? 2 : p === 2 ? 0 : 1);
}

// Parse "U R2 F'" style text into an array of move numbers; null if invalid.
export function parseMoves(text) {
  if (typeof text !== 'string') return null;
  const tokens = text.trim().split(/\s+/).filter((t) => t.length > 0);
  const out = new Array(tokens.length);
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.length < 1 || t.length > 2) return null;
    const f = FACES.indexOf(t[0]);
    if (f < 0) return null;
    let p;
    if (t.length === 1) p = 0;
    else if (t[1] === '2') p = 1;
    else if (t[1] === "'") p = 2;
    else return null;
    out[i] = f * 3 + p;
  }
  return out;
}

export class Cube {
  constructor(o) {
    if (o) {
      this.cp = o.cp.slice();
      this.co = o.co.slice();
      this.ep = o.ep.slice();
      this.eo = o.eo.slice();
    } else {
      this.cp = [0, 1, 2, 3, 4, 5, 6, 7];
      this.co = [0, 0, 0, 0, 0, 0, 0, 0];
      this.ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
      this.eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    }
  }

  clone() { return new Cube(this); }

  isSolved() {
    for (let i = 0; i < 8; i++) if (this.cp[i] !== i || this.co[i] !== 0) return false;
    for (let i = 0; i < 12; i++) if (this.ep[i] !== i || this.eo[i] !== 0) return false;
    return true;
  }

  // Compose this cube with a move/cube m: this <- this * m.
  multiply(m) {
    const cp = new Array(8), co = new Array(8);
    const ep = new Array(12), eo = new Array(12);
    for (let to = 0; to < 8; to++) {
      const from = m.cp[to];
      cp[to] = this.cp[from];
      co[to] = (this.co[from] + m.co[to]) % 3;
    }
    for (let to = 0; to < 12; to++) {
      const from = m.ep[to];
      ep[to] = this.ep[from];
      eo[to] = (this.eo[from] + m.eo[to]) % 2;
    }
    this.cp = cp; this.co = co; this.ep = ep; this.eo = eo;
    return this;
  }

  // Apply move number m (face * 3 + power): power 0/1/2 = 1/2/3 quarter turns.
  turn(m) {
    const face = (m / 3) | 0;
    const times = (m % 3) + 1;
    const b = BASIC[face];
    for (let i = 0; i < times; i++) this.multiply(b);
    return this;
  }

  applyMoves(moves) {
    for (let i = 0; i < moves.length; i++) this.turn(moves[i]);
    return this;
  }

  // Group inverse: undo this permutation and its orientations.
  inverse() {
    const inv = new Cube();
    for (let i = 0; i < 8; i++) {
      inv.cp[this.cp[i]] = i;
      inv.co[this.cp[i]] = (3 - this.co[i]) % 3;
    }
    for (let i = 0; i < 12; i++) {
      inv.ep[this.ep[i]] = i;
      inv.eo[this.ep[i]] = this.eo[i];
    }
    return inv;
  }

  // Facelet string in Kociemba order. A corner's U/D colour sits at facelet
  // index co[i] of its three facelets; an edge's primary colour sits at
  // facelet index eo[i] of its two facelets (cyclic order preserved).
  toFacelets() {
    // Centres never move: U, R, F, D, L, B at indices 4, 13, 22, 31, 40, 49.
    const out = new Array(54);
    out[4] = 'U'; out[13] = 'R'; out[22] = 'F';
    out[31] = 'D'; out[40] = 'L'; out[49] = 'B';
    for (let i = 0; i < 8; i++) {
      const cubie = CORNER_COLOR[this.cp[i]];
      const fl = CORNER_FACELET[i];
      const t = this.co[i];
      for (let j = 0; j < 3; j++) out[fl[(j + t) % 3]] = cubie[j];
    }
    for (let i = 0; i < 12; i++) {
      const cubie = EDGE_COLOR[this.ep[i]];
      const fl = EDGE_FACELET[i];
      const t = this.eo[i];
      for (let j = 0; j < 2; j++) out[fl[(j + t) % 2]] = cubie[j];
    }
    return out.join('');
  }

  // Parse a 54-letter facelet string; returns a Cube or null if invalid.
  static fromFacelets(s) {
    if (typeof s !== 'string' || s.length !== 54) return null;
    for (let i = 0; i < 54; i++) if (FACES.indexOf(s[i]) < 0) return null;
    // Centres must be the six distinct faces in order.
    if (s[4] !== 'U' || s[13] !== 'R' || s[22] !== 'F' ||
        s[31] !== 'D' || s[40] !== 'L' || s[49] !== 'B') return null;
    const cube = new Cube();
    const seenC = new Array(8).fill(false);
    const seenE = new Array(12).fill(false);
    for (let i = 0; i < 8; i++) {
      const fl = CORNER_FACELET[i];
      const cols = s[fl[0]] + s[fl[1]] + s[fl[2]];
      let found = -1;
      for (let c = 0; c < 8; c++) {
        const cc = CORNER_COLOR[c];
        if (cols.indexOf(cc[0]) >= 0 && cols.indexOf(cc[1]) >= 0 && cols.indexOf(cc[2]) >= 0) {
          found = c;
          break;
        }
      }
      if (found < 0 || seenC[found]) return null;
      seenC[found] = true;
      cube.cp[i] = found;
      // Twist = index of the U/D colour among the three facelets.
      const ud = CORNER_COLOR[found][0];
      cube.co[i] = cols.indexOf(ud);
    }
    for (let i = 0; i < 12; i++) {
      const fl = EDGE_FACELET[i];
      const cols = s[fl[0]] + s[fl[1]];
      let found = -1;
      for (let e = 0; e < 12; e++) {
        const ec = EDGE_COLOR[e];
        if ((cols[0] === ec[0] && cols[1] === ec[1]) || (cols[0] === ec[1] && cols[1] === ec[0])) {
          found = e;
          break;
        }
      }
      if (found < 0 || seenE[found]) return null;
      seenE[found] = true;
      cube.ep[i] = found;
      // Flip = index of the primary colour among the two facelets.
      cube.eo[i] = cols.indexOf(EDGE_COLOR[found][0]);
    }
    // Orientation sums must vanish.
    let ts = 0, fs = 0;
    for (let i = 0; i < 8; i++) ts += cube.co[i];
    for (let i = 0; i < 12; i++) fs += cube.eo[i];
    if (ts % 3 !== 0 || fs % 2 !== 0) return null;
    // Corner and edge permutation parities must agree.
    if (permParity(cube.cp) !== permParity(cube.ep)) return null;
    return cube;
  }
}

// Parity (0 even / 1 odd) of a permutation given as an array.
export function permParity(p) {
  let inv = 0;
  for (let i = 0; i < p.length; i++) {
    for (let j = i + 1; j < p.length; j++) if (p[i] > p[j]) inv++;
  }
  return inv % 2;
}
