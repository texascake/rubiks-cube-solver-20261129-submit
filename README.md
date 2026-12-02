# Six-View Two-Phase Rubik's Cube Solver

An entry for make.fun "Build the best Rubik's Cube solver, 29 November 2026"
(`rubiks-cube-solver-01-run-20261129`). It solves ten scrambled 3x3x3 cubes in
under 60 seconds with a Kociemba-style two-phase search, run in six
orientations of the cube, plus a deeper phase-1 pass on the hardest cubes.

## Method

- **Cube model** (`cube.mjs`): a cubie model (corner/edge permutation and
  orientation) with the Kociemba facelet order U,R,F,D,L,B. All move tables
  are derived from the six quarter-turns.
- **Tables** (`tables.mjs`): all coordinates and pruning tables are built at
  runtime from the cubie model — twist (2187), flip (2048), slice (495),
  front-to-back (11880), corner/edge permutations, and the TwistFlip
  (2187 x 2048) phase-1 table. The repository ships code only, zero data.
- **Search** (`search.mjs`): two-phase IDA* — phase 1 drives the cube into
  the subgroup G1 (twist = flip = slice = 0), phase 2 finishes inside G1
  with the ten G1 moves. Pruning comes from slice/twist, slice/flip and
  TwistFlip tables plus phase-2 permutation tables. Every search is bounded
  by a **node count**, never by the clock.
- **Views** (`views.mjs`): the cube is solved in six orientations — three
  axes (UD, RL, FB) times forward and inverse — because a scramble that is
  long in one orientation is often short in another. Each view's solution is
  untransformed back to the original cube.
- **Driver** (`main.ts`): three stages, longest solution first throughout,
  total budget 500M nodes:
  1. Phase A — a first (<=22) solution for every cube, all views.
  2. Stage 1 — the depth-11 phase-1 optimum per view (cheap, completes
     everywhere; puts every cube at 17-20).
  3. Stage 2 — the depth-12 phase-1 optimum per view (the plain two-phase
     ceiling).
  4. Stage 3 — depth-13 shots for cubes still at 19+: a longer phase-1
     prefix can reach a G1 state with a tiny phase-2 remainder (total
     16-17 on cubes whose depth-12 optimum is 19-20). One shot per hard
     cube, round-robin, shortest first (a cube at 19 needs only 2 moves to
     reach the 17 target), best view first.
  Every candidate solution is replay-verified on the original cube before
  it is accepted or written. A cube is never left unanswered: Phase A writes
  a solution for every cube immediately.

## Determinism

The program reads no clock, no randomness and no environment value as a
source of variation (the only `process.env` reads are the kit's standard
`MAKEFUN_INPUT_DIR` / `MAKEFUN_OUTPUT_DIR` directory overrides, which do not
affect the search). Two runs on the same input are byte-identical
(verified: two fresh runs diff clean against each other and against the
reference run).

## Measured results (build machine, Node v24.22.1)

| Set | Score | Mean length | Worst | Wall time | Nodes |
| --- | --- | --- | --- | --- | --- |
| Practice (kit set) | **762,879** | 17.70 | 20 | 32.3 s | 450M |
| Fresh synthetic set (kit generator, different seed) | **740,345** | 18.60 | 20 | 32.0 s | 450M |

Practice lengths: 16, 17, 16, 20, 17, 19, 16, 19, 20, 17. Fresh-set
lengths: 17, 19, 19, 18, 20, 19, 20, 17, 19, 18. All 10 cubes answered on
both sets. The fresh set scores in the same band as practice (no collapse),
so the result is the solver's general strength, not practice tuning.

House baseline (kit two-phase 1.0.0): 564,967. This entry beats it by
~35% on practice.

### A note on the 800,000 target

The design target was >=800,000 (average ~17.0 moves). Measurements show
that target is out of reach for a plain two-phase solver: the depth-12
two-phase optimum over all six views on the practice set is 745,064
(mean 18.00), and the depth-13 lottery adds only ~18k. The 822k
practice-leaderboard entry therefore uses a stronger method than plain
two-phase. This entry is the best plain two-phase solver the measurements
support within the 60-second limit, and it is submitted as such — no
stronger claim is made.

## Running it

```
node main.ts
```

Reads `/input/<id>/cube.txt`, writes `/output/<id>/solution.txt`.
`MAKEFUN_INPUT_DIR` / `MAKEFUN_OUTPUT_DIR` override the directories for
local runs. Runtime: Node 22+; no install, no network; 1 CPU, 512 MB.
Table init takes ~2 s; the search spends at most 450M nodes (~32 s on the
build machine).

## Files

- `cube.mjs` — cubie model, moves, facelets
- `tables.mjs` — coordinates, move tables, pruning tables (built at runtime)
- `search.mjs` — two-phase IDA* search
- `views.mjs` — six cube orientations
- `main.ts` — driver (plain JS in a .ts file, erasable types)
- `LICENSE` — MIT
- `NOTICE` — attribution

See `docs/notes.md` for the builder's working notes (design reasoning,
experiments, and the measured evidence behind the driver stages).
