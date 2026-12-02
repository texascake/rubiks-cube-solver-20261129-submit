# Builder notes — Six-View Two-Phase Rubik's Cube Solver

## Chain-of-Thought (before code, per the standing make.fun rule)

### (1) First principles
The task: solve ten 3x3x3 cubes (scramble length 16-18) in <=60 s, half-turn
metric, score `200 + 800 * min(1, par/moves)^2` per cube with `par = L - 2`.
The only lever is solution length: each move saved on all ten cubes is
worth ~65-80k points. The design doc prescribes Kociemba two-phase +
iterate-to-shorter + six views + stronger phase-1 pruning, 400M nodes,
runtime-built tables, target >=800k (mean ~17.0). The components that must
be right: a correct cubie model (one wrong move table = invalid solutions),
complete pruning tables (an incomplete table = missed solutions or wrong
prunes), a correct G1 boundary in the search, and view transforms that are
true cube symmetries (a wrong view = a solution that does not replay).

### (2) Mental simulation & red-teaming
- Worst case: a bug in the cubie model silently produces "solutions" that
  do not solve the cube. Mitigation: every candidate is replay-verified on
  the original cube before accept/write, and the model is tested against
  the kit's cube.mjs as a black-box oracle (300 random sequences, all
  practice round-trips, inverse checks). Two real bugs were caught this way
  (missing centre facelets in `toFacelets`; swapped L/B edge entries).
- Single point of failure: Phase A must never leave a cube unanswered
  (`passed = 1` needs all 10). Mitigation: Phase A writes a <=22 solution
  immediately per cube, before any refinement; every later stage is
  guarded by try/catch with a fallback.
- Version risk: the grader runs Node 22 while this VM runs Node 24.
  Mitigation: plain JS only (the .ts file is erasable-type JS), no
  Node-24-only APIs, no dependencies.
- Budget risk: a slower grader CPU could push the wall past 60 s.
  Mitigation: node-count budget (500M) sized to ~35 s on this VM, leaving
  ~40% headroom; no wall-clock dependence anywhere.
- The design doc's 800k target assumed the 822k leaderboard entry was
  plain two-phase. Red-team: verify that assumption by measuring the
  plain two-phase optimum directly. It was wrong (see below).

### (3) Dynamic adaptation strategy
Smallest change per measurement, 100% accurate to the spec: keep the
two-phase core and the six views, but let measured optima — not the design
doc's assumed target — set the driver stages. When the depth-12 optimum
came in at 745k, I did not force the driver toward 800k; I measured the
one remaining lever (depth-13 phase-1) and added it as a strictly
budget-gated third stage.

### (4) Execution & proof
Every claim below is a measured number from this session, not an estimate.
Proof artifacts: `/tmp/test-cube.mjs`, `/tmp/test-tables.mjs`,
`/tmp/test-search.mjs`, `/tmp/test-views.mjs` (all PASS), the driver run logs
`/tmp/rc-out1.log` .. `/tmp/rc-out6.log`, determinism runs `/tmp/rc-det1`,
`/tmp/rc-det2`, fresh-set run `/tmp/rc-fresh-out.log`.

## Experiment log (all 2 Dec 2026, this VM, ~15-20M nodes/s)

- **TwistFlip table**: kept. Per-view <=17 search cost fell ~3x
  (25-41M -> 7.6-13.5M nodes); init only +0.6 s (~2.1 s total).
- **d1Cap economics**: nodes per phase-1 depth level (i002 UD-fwd):
  d1=11: 1.75M, d1=12: 23.6M (93% of cost). d1Cap 11 makes searches ~13x
  cheaper but misses most <=17 solutions (3/10 cubes vs d1Cap 12).
- **Six-view two-phase optima, d1Cap 12** (maxLength 20, keep-best, 50M
  cap; all 60 view searches completed; 594M nodes, ~37 s):
  lengths [16,17,16,20,17,19,19,19,20,17] -> implied score 745,064.
  This is the plain two-phase ceiling on practice.
- **d1Cap 11 optima**: [16,19,18,20,17,20,20,19,20,17] -> 711,317,
  only 50M nodes total (~3 s).
- **Baseline comparison** (UD-fwd, maxLength 20, keep-best, 30M): my
  solver matches the kit baseline exactly (same lengths, same move
  sequences; i001: 16 mine 15.5M vs base 30M capped). My search is correct
  and faster (TwistFlip); no bug explains the gap to 822k.
- **Pre-moves rejected**: single-move pre-moves, UD-fwd only, d1Cap 12:
  i006 best 19 (A=R2, |B|=18), i004 best 20 (A=U', |B|=19) — no net gain
  vs direct bests (19/20); cost 197M / 104M nodes per cube.
- **Depth-13 breakthrough**: i006 UD-inv, maxLength 17, keep-best,
  d1Cap 14, 150M nodes: found **16 moves** (verified), where the depth-12
  optimum is 19. Split: d1=13, d2=3 — the first G1 prefix is at depth 13.
  Follow-ups (first-hit, d1Cap 13): i007 RL-inv found 16 in 19.8M nodes;
  i004 RL-fwd and i009 UD-fwd proven no <=17/18 at d1<=13 (completed);
  i008 UD-fwd null at 100M cap (inconclusive). Depth 13 is a lottery:
  ~40% of views hit, hit cost 20M or 78M.
- **Driver history**: v1 (10M chunks, len-1 stepping): 23.5 s, mean
  19.10, ~679k. v2 (first-hit 17/16): 26.9 s, mean 19.30, ~694.6k —
  worse: first-hit calls return null when no <=17 exists, giving no
  partial credit. v3 (staged: d1Cap-11 then d1Cap-12 keep-best): 33.2 s,
  mean 18.00, 745,000 (the ceiling). v4 (final: + stage-3 depth-13
  round-robin shots): 35.5 s, mean 17.70, **762,879** (i007 19->16).
  v5 (final: 450M budget, stage-3 shortest-first): 32.3 s, mean 17.70,
  **762,879** — same score, more wall margin.

## Final driver (main.ts)

- Phase A: first <=22, all views, 2M nodes/view (~2.5M total).
- Stage 1: d1Cap 11, maxLength 20, keep-best, 5M/view (~50M).
- Stage 2: d1Cap 12, maxLength 20, keep-best, 15M/view, longest first
  (~310M). NOTE: maxLength must be 20 here, not 17 — a view whose
  optimum is 19 returns null under maxLength 17 and the cube never
  improves from 20 to 19 (this bug cost a full run).
- Stage 3: d1Cap 13, maxLength 17, first hit, 40M/view, one shot per
  cube still at 19+, round-robin (fewest shots, then SHORTEST best —
  a 19 needs 2 moves to reach 17, a 20 needs 3, so the 19s are the more
  likely hits), best view first. Longest-first alone is wrong here: it
  spends all shots on the single longest cube, which may be a depth-13
  dead end (i004). The budget was cut from 500M to 450M after grade-local
  flagged the wall at 64% of budget: with longest-first the cut would
  have starved the i007 hit (4th shot), so the order change came with it.
  Practice score is unchanged at 762,879; wall fell 35.5 s -> 32.3 s.
- Total budget 450M nodes; wall ~32 s on this VM.

## Verification summary

- Practice (official kit checker): **762,879**; lengths
  16,17,16,20,17,19,16,19,20,17; mean 17.70; worst 20; 10/10 answered.
- Fresh synthetic set (kit generator, seed sha256 of
  "rubiks-fresh-test-20261202-round34470012-alt"): **740,345**; lengths
  17,19,19,18,20,19,20,17,19,18; mean 18.60; worst 20; 10/10 answered;
  32.0 s (450M budget; identical score at 500M). Same band as practice — no collapse, no practice overfitting.
- Determinism: two fresh runs byte-identical to each other and to the
  reference run (`diff -r` clean) — re-verified on the final code.
- Repo: 90,751 bytes with docs (limit 1,048,576); no Date.now / Math.random /
  clock in the entry; the only `process.env` reads are the kit's standard
  input/output directory overrides, which do not affect the search.
- grade-local (`--driver process`, final commit): score **762,879**,
  passed 1, answered 10/10, L1 regrade reproduced byte for byte,
  executions 35.5 s / 32.1 s of the 60 s wall (slowest 59% — the flag
  `wall_budget_over_half` is noted; the 450M budget and ~32 s direct
  wall leave room for a slower grader sandbox). Eligible: ranked yes,
  prize yes. `makefun check`: ok true, failed [] (all transcript checks
  skip — the gate does not bind this entry; repo_owner/source_bundle are
  submit-time items for the parent).

## Known limits (honest)

- The design target >=800k is not reached. The measured plain two-phase
  ceiling on practice is 745k; depth 13 adds ~18k. Reaching 800k would
  need a stronger search (e.g. symmetry reduction or a better heuristic),
  which is out of scope for this entry's remaining time.
- Stage 3 is a lottery: on the fresh set it hit nothing. Its expected
  value is positive (practice +18k) but not guaranteed per set.
- The two worst cubes (20 moves) are at the plain two-phase optimum for
  their best views at depth 12 and proven no <=18 at depth 13 on the
  tested view (i004 RL-fwd).
