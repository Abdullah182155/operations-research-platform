# Phase 2 local benchmark delivery

## Evidence

- [Environment and pinned versions](../README.md)
- [Road matrix report](matrix/road-matrix-report.md) · [raw measurements](matrix/matrix-results.json) · [matrix comparison](matrix/matrix-comparison.json)
- [Solver report](solvers/solver-report.md) · [raw runs](solvers/solver-results.jsonl) · [manifest](solvers/solver-results.manifest.json) · [summary](solvers/solver-summary.csv)
- [Soft-window sensitivity runs](solvers/solver-sensitivity.jsonl) · [manifest](solvers/solver-sensitivity.manifest.json) · [objective cross-scores](solvers/policy-cross-scores.csv)
- [Queue report](queue/queue-report.md) · [raw results](queue/queue-results.json) · [queue recovery report](queue/queue-recovery-report.md) · [recovery results](queue/queue-recovery-results.json)

## Decisions for owner review

| Decision | Evidence and candidate |
| --- | --- |
| Solver | OR-Tools covers the tested full constraints. PyVRP had the lowest 500-stop hard-window baseline score. VROOM returned small cases quickly and lacks equivalent native drop penalties. |
| Objective | Distance, driving time and synthetic operating rates were compared. Cross-scores show trade-offs. Select the operating basis and unassigned penalty explicitly. |
| Soft windows | Caps of 1,800, 5,400 and 10,800 seconds and rates of 1, 4 and 12 were tested one factor at a time. Review lateness, service and fleet effects before selecting defaults. |
| Queue | Valkey 9.2.2 with Celery 5.7.0, Kombu 5.7.0 and redis-py 8.2.1 connected through redis://. valkey:// was unavailable in the tested Kombu installation. |
| Matrix | The 501-location override was faster than sequential batching on both extracts. Cairo required less storage and RAM. Review coverage, unreachable cells and precision before choosing limits. |

## Gate status

The local checks completed. The independent verifier rejected the intentionally infeasible mandatory-order VROOM candidate. Verified candidates had zero objective differences. The results support owner decisions on the solver, objective, soft-window policy and deployment configuration. Phase 3 remains subject to owner sign-off.

## Limits

Measurements use synthetic orders on one workstation and limited repetitions. Full soft-window parity was unavailable in the tested PyVRP and VROOM adapters. Broker restart testing used an empty nonpersistent broker. No market demand, customer fit, ROI or production readiness was established. Map binaries and local snapshots remain outside Git. Optional local AI evaluation was not run.
