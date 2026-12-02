// Six-View Two-Phase Rubik's Cube Solver — entry point.
//
// Reads /input/<id>/cube.txt (or $MAKEFUN_INPUT_DIR), writes
// /output/<id>/solution.txt (or $MAKEFUN_OUTPUT_DIR). One run answers all
// ten cubes. Deterministic: every search is bounded by a node count, never
// by the clock; no clock, randomness, or environment value is read anywhere
// in this program. All tables are built at runtime (TwistFlip included);
// the repository ships code only.
//
// Search plan (node counts, ~15-20M nodes/s on the build machine). The
// two-phase optimum with phase-1 depth capped at 12 is NOT the whole
// story: allowing phase-1 depth 13 reaches G1 states with a tiny phase-2
// remainder (total 16-17 on cubes whose depth-12 optimum is 19-20), so
// the driver works in three stages, longest solution first throughout:
//   Phase A: first solution (<=22) for every cube, all six views, 2M
//     nodes per view call. Written out immediately, so the output is
//     always complete even if the run were cut short.
//   Stage 1: depth-11 optimum per view (maxLength 20, keep-best, 5M
//     nodes per view). Cheap (~50M total) and completes everywhere; it
//     puts every cube at 17-20 and names each cube's best view.
//   Stage 2: depth-12 refinement (maxLength 20, keep-best, 15M nodes per
//     view). One call per (cube, view); a cube leaves when it reaches 17
//     or all its views are tried. A view returns its depth-12 optimum,
//     so a cube at 20 improves to 19 when some view has a 19.
//   Stage 3: depth-13 shots (maxLength 17, first hit, 40M nodes per
//     view) for cubes still at 19+, best view first. A depth-13 hit can
//     save 3 moves on a hard cube; the stage is strictly budget-gated.
//   The whole run stops at 450M nodes total (about 32 s of search plus
//   ~2 s of table init on the build machine; the 60 s wall leaves room for
//   a slower grader sandbox).
// Every candidate solution is replay-verified on the original cube before
// it is accepted or written.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Cube, moveName } from './cube.mjs';
import { initTables } from './tables.mjs';
import { solve } from './search.mjs';
import { VIEWS } from './views.mjs';

const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const TOTAL_NODE_BUDGET = 450000000;
const PHASE_A_NODES_PER_VIEW = 2000000;
const STAGE1_NODES_PER_VIEW = 5000000;
const STAGE2_NODES_PER_VIEW = 15000000;
const STAGE3_NODES_PER_VIEW = 40000000;
const FALLBACK_NODES = 10000000;

function verify(facelets, moves) {
  if (!moves || moves.length === 0 || moves.length > 22) return false;
  const cube = Cube.fromFacelets(facelets);
  if (cube === null) return false;
  cube.applyMoves(moves);
  return cube.isSolved();
}

function writeSolution(id, moves) {
  mkdirSync(join(OUTPUT_DIR, id), { recursive: true });
  const text = moves ? moves.map(moveName).join(' ') + '\n' : '\n';
  writeFileSync(join(OUTPUT_DIR, id, 'solution.txt'), text);
}

function main() {
  const tables = initTables();
  const ids = readdirSync(INPUT_DIR).sort();
  const cubes = [];
  for (const id of ids) {
    const facelets = readFileSync(join(INPUT_DIR, id, 'cube.txt'), 'utf8').trim();
    cubes.push({
      id,
      facelets,
      best: null,
      bestView: 0,
      spent: 0,
      tried12: [false, false, false, false, false, false],
      tried13: [false, false, false, false, false, false],
      shots13: 0,
    });
  }

  let totalSpent = 0;

  // Solve one view of one cube. Returns { moves (verified, or null),
  // spent, completed }, where completed means the search finished inside
  // its budget (so a null result proves that view has no solution of the
  // target length or shorter, at the given phase-1 depth cap).
  function tryView(entry, viewIndex, opts) {
    const view = VIEWS[viewIndex];
    const viewFacelets = view.transform(entry.facelets);
    const viewCube = Cube.fromFacelets(viewFacelets);
    if (viewCube === null) return { moves: null, spent: 0, completed: true };
    const result = solve(tables, viewCube, opts);
    if (result.moves === null) {
      return { moves: null, spent: result.spent, completed: result.spent < opts.nodes };
    }
    const moves = view.untransform(result.moves);
    if (!verify(entry.facelets, moves)) {
      console.error('reject unverified candidate for ' + entry.id + ' view ' + view.name);
      return { moves: null, spent: result.spent, completed: result.spent < opts.nodes };
    }
    return { moves, spent: result.spent, completed: result.spent < opts.nodes };
  }

  function charge(entry, spent) {
    entry.spent += spent;
    totalSpent += spent;
  }

  function accept(entry, moves, viewIndex, stage) {
    if (moves !== null && (entry.best === null || moves.length < entry.best.length)) {
      entry.best = moves;
      entry.bestView = viewIndex;
      writeSolution(entry.id, entry.best);
      console.error(entry.id + ' ' + stage + ' to ' + entry.best.length +
        ' moves view ' + VIEWS[viewIndex].name);
      return true;
    }
    return false;
  }

  // ---- Phase A: a first (<=22) solution for every cube, all views. ----
  for (const entry of cubes) {
    let found = null;
    for (let v = 0; v < VIEWS.length; v++) {
      let out;
      try {
        out = tryView(entry, v, { maxLength: 22, first: true, nodes: PHASE_A_NODES_PER_VIEW });
      } catch (e) {
        console.error('phase A error ' + entry.id + ' view ' + VIEWS[v].name + ': ' + (e && e.message ? e.message : e));
        continue;
      }
      charge(entry, out.spent);
      if (out.moves !== null) {
        found = out.moves;
        entry.bestView = v;
        break;
      }
    }
    if (found === null) {
      try {
        const out = tryView(entry, 0, { maxLength: 22, first: true, nodes: FALLBACK_NODES });
        charge(entry, out.spent);
        if (out.moves !== null) {
          found = out.moves;
          entry.bestView = 0;
        }
      } catch (e) {
        console.error('fallback error ' + entry.id + ': ' + (e && e.message ? e.message : e));
      }
    }
    entry.best = found;
    writeSolution(entry.id, entry.best);
    console.error(entry.id + ' phase A: ' +
      (entry.best === null ? 'NO SOLUTION' : entry.best.length + ' moves view ' + VIEWS[entry.bestView].name) +
      ' spent ' + entry.spent);
  }

  // ---- Stage 1: depth-11 optimum per view (cheap, completes everywhere). ----
  for (const entry of cubes) {
    for (let v = 0; v < VIEWS.length; v++) {
      if (totalSpent >= TOTAL_NODE_BUDGET) break;
      let out;
      try {
        out = tryView(entry, v, { maxLength: 20, first: false, nodes: STAGE1_NODES_PER_VIEW, d1Cap: 11 });
      } catch (e) {
        console.error('stage 1 error ' + entry.id + ' view ' + VIEWS[v].name + ': ' + (e && e.message ? e.message : e));
        continue;
      }
      charge(entry, out.spent);
      accept(entry, out.moves, v, 'stage1');
    }
    console.error(entry.id + ' stage 1: ' +
      (entry.best === null ? 'NO SOLUTION' : entry.best.length + ' moves view ' + VIEWS[entry.bestView].name) +
      ' spent ' + entry.spent);
  }

  // ---- Stage 2: depth-12 refinement, longest first. ----
  // maxLength 20 (keep-best) so a view returns its depth-12 optimum even
  // when that optimum is 18-20: a cube at 20 that has a 19 on some view
  // must improve to 19 here. A cube leaves when it reaches 17 or all its
  // views are tried.
  for (;;) {
    if (totalSpent >= TOTAL_NODE_BUDGET) break;
    let pick = -1;
    let pickView = -1;
    for (let i = 0; i < cubes.length; i++) {
      const e = cubes[i];
      if (e.best === null || e.best.length <= 17) continue;
      for (let v = 0; v < VIEWS.length; v++) {
        if (e.tried12[v]) continue;
        if (pick < 0 || e.best.length > cubes[pick].best.length) {
          pick = i;
          pickView = v;
        }
        break;
      }
    }
    if (pick < 0) break;
    const entry = cubes[pick];
    const room = Math.min(STAGE2_NODES_PER_VIEW, TOTAL_NODE_BUDGET - totalSpent);
    if (room <= 0) break;
    entry.tried12[pickView] = true;
    let out;
    try {
      out = tryView(entry, pickView, { maxLength: 20, first: false, nodes: room, d1Cap: 12 });
    } catch (e) {
      console.error('stage 2 error ' + entry.id + ' view ' + VIEWS[pickView].name + ': ' + (e && e.message ? e.message : e));
      continue;
    }
    charge(entry, out.spent);
    accept(entry, out.moves, pickView, 'stage2');
  }

  // ---- Stage 3: depth-13 shots for cubes still at 19+, best view first. ----
  // Round-robin over the eligible cubes (fewest shots first, then SHORTEST
  // best length): a cube at 19 needs only 2 moves to reach the 17 target,
  // a cube at 20 needs 3, so the 19s are the more likely hits inside a
  // fixed node cap. The longest cube is not always the most promising one
  // at depth 13, so the shots are spread instead of all going to a single
  // hard cube. One shot per eligible cube; the node budget is the real
  // limiter.
  const stage3MaxShots = cubes.filter((e) => e.best !== null && e.best.length >= 19).length;
  let shots = 0;
  for (;;) {
    if (totalSpent >= TOTAL_NODE_BUDGET || shots >= stage3MaxShots) break;
    let pick = -1;
    let pickView = -1;
    for (let i = 0; i < cubes.length; i++) {
      const e = cubes[i];
      if (e.best === null || e.best.length < 19) continue;
      // View order: the cube's current best view first, then fixed order.
      const order = [e.bestView];
      for (let v = 0; v < VIEWS.length; v++) if (v !== e.bestView) order.push(v);
      for (const v of order) {
        if (e.tried13[v]) continue;
        if (pick < 0 ||
            e.shots13 < cubes[pick].shots13 ||
            (e.shots13 === cubes[pick].shots13 && e.best.length < cubes[pick].best.length)) {
          pick = i;
          pickView = v;
        }
        break;
      }
    }
    if (pick < 0) break;
    const entry = cubes[pick];
    const room = Math.min(STAGE3_NODES_PER_VIEW, TOTAL_NODE_BUDGET - totalSpent);
    if (room <= 0) break;
    entry.tried13[pickView] = true;
    entry.shots13++;
    shots++;
    let out;
    try {
      out = tryView(entry, pickView, { maxLength: 17, first: true, nodes: room, d1Cap: 13 });
    } catch (e) {
      console.error('stage 3 error ' + entry.id + ' view ' + VIEWS[pickView].name + ': ' + (e && e.message ? e.message : e));
      continue;
    }
    charge(entry, out.spent);
    accept(entry, out.moves, pickView, 'stage3');
  }

  // ---- Final write + summary (stderr only; outputs are the .txt files). ----
  let totalMoves = 0;
  let worst = 0;
  for (const entry of cubes) {
    writeSolution(entry.id, entry.best);
    if (entry.best !== null) {
      totalMoves += entry.best.length;
      if (entry.best.length > worst) worst = entry.best.length;
    }
    console.error(entry.id + ' final: ' +
      (entry.best === null ? 'NO SOLUTION' : entry.best.length + ' moves view ' + VIEWS[entry.bestView].name) +
      ' spent ' + entry.spent);
  }
  const answered = cubes.filter((e) => e.best !== null).length;
  console.error('total nodes spent: ' + totalSpent + ' / ' + TOTAL_NODE_BUDGET +
    '; answered ' + answered + '/' + cubes.length +
    '; mean length ' + (totalMoves / cubes.length).toFixed(2) +
    '; worst ' + worst);
}

main();
