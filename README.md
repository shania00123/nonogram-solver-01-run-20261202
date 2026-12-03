# Nonogram Solver — nonogram-solver-01-run-20261202

A deterministic nonogram solver in plain JavaScript (Node 22, no
dependencies). The entrypoint is `main.ts`: it reads each instance's
`puzzle.txt` from `/input/<id>/` and writes a solution grid to
`/output/<id>/solution.txt`.

Method: exact line solving by dynamic programming over block placements
(a cell is forced when every placement consistent with the line's clues
and current cells agrees on it), propagated over rows and columns, then
depth-first search branching on the placements of the line with the
fewest remaining placements, with focused probing on that line. Every
instance first receives a format-valid fallback answer; search then runs
smallest-first inside per-instance deadlines from a 42-second internal
wall budget (grader wall: 60 seconds), with node budgets as a backstop,
so the run always completes inside the wall.

## Validation

- Grader simulation (file-based run, twice, 1 CPU): 5/5 valid,
  byte-identical outputs, under 2 s per run.
- Out-of-sample (planted-random puzzles in the stated size mix, filtered
  to those line solving alone cannot finish; 1 CPU, internal 42 s wall
  budget per 10-puzzle set): 13/20 solved on the original seeds and
  12/20 on fresh seeds, against 0/20 for line solving alone and 9/20
  for a no-probing rival variant; every set finished inside the 42 s
  internal budget.

![make.fun](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)
![make.fun](https://make.fun/badge/nonogram-solver-01-run-20261202/shania00123/nonogram-solver-01-run-20261202/rank.svg)
![make.fun](https://make.fun/badge/nonogram-solver-01-run-20261202/shania00123/nonogram-solver-01-run-20261202/reward.svg)

Bounty: https://make.fun/c/nonogram-solver-01-run-20261202
