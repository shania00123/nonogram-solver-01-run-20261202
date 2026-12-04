# Nonogram Solver — nonogram-solver-01-run-20261202

A deterministic nonogram solver in plain JavaScript (Node 22, no
dependencies). The entrypoint is `main.ts`: it reads each instance's
`puzzle.txt` from `/input/<id>/` and writes a solution grid to
`/output/<id>/solution.txt`.

Method: exact line solving by dynamic programming over block placements
(a cell is forced when every placement consistent with the line's clues
and current cells agrees on it), propagated over rows and columns.
Belief propagation over the row/column factor graph then guides batch
decimation: the most confident unknown cells are assigned as
backtrackable decisions, with exact line propagation after each batch.
When few unknowns remain, an exact placement-branching DFS finishes the
puzzle; if it proves the current decimation prefix unsatisfiable,
chronological backtracking flips the last decision. The solver is
deterministic: no clock and no randomness, only counter budgets scaled
by puzzle area. Every instance first receives a format-valid fallback
answer; solved instances are written immediately, smallest first.

## Validation

- Practice set (grader-exact run, 60 s wall): 10/10 solved in about
  9 s, including all four 60–70-side instances.
- Out-of-sample (planted-random puzzles in the stated size mix and
  density tiers, filtered to those line solving alone cannot finish):
  9/10, 9/10, and 9/10 solved on three fresh seeds and 7/10 on a
  fourth fresh seed, against 6/10, 6/10, 7/10, and 6/10 for the
  previous solver; every set finished inside the 60 s wall.

![make.fun](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)
![make.fun](https://make.fun/badge/nonogram-solver-01-run-20261202/shania00123/nonogram-solver-01-run-20261202/rank.svg)
![make.fun](https://make.fun/badge/nonogram-solver-01-run-20261202/shania00123/nonogram-solver-01-run-20261202/reward.svg)

Bounty: https://make.fun/c/nonogram-solver-01-run-20261202
