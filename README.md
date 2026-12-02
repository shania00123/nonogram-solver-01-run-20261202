# Nonogram Solver — nonogram-solver-01-run-20261202

A deterministic nonogram solver in plain JavaScript (Node 22, no
dependencies). The entrypoint is `main.ts`: it reads each instance's
`puzzle.txt` from `/input/<id>/` and writes a solution grid to
`/output/<id>/solution.txt`.

Method: exact line solving by dynamic programming over block placements
(a cell is forced when every placement consistent with the line's clues
and current cells agrees on it), propagated over rows and columns, then
depth-first search branching on the placements of the line with the
fewest remaining placements, with focused probing on that line. Search
is bounded by deterministic node budgets (never the wall clock), so two
executions write identical bytes. Every instance always receives an
answer in the stated format.

## Validation

- Grader simulation (file-based run, twice): 5/5 valid, byte-identical
  outputs, under 1 s per run.
- Out-of-sample (20 fresh planted-random puzzles in the stated size mix,
  filtered to those line solving alone cannot finish): 11/20 solved,
  against 0/20 for line solving alone; worst set 24 s of the 60 s wall
  budget on the build machine.

![make.fun](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)
![make.fun](https://make.fun/badge/nonogram-solver-01-run-20261202/shania00123/nonogram-solver-01-run-20261202/rank.svg)
![make.fun](https://make.fun/badge/nonogram-solver-01-run-20261202/shania00123/nonogram-solver-01-run-20261202/reward.svg)

Bounty: https://make.fun/c/nonogram-solver-01-run-20261202
