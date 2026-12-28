# Queue recovery benchmark (pending acceptance cases)

**Status:** Passed on isolated PostgreSQL + Valkey (`stdlib-resp2-direct-valkey` transport). **Not yet re-run through Celery/Kombu** (`celery`, `kombu`, and `redis-py` were not installed in this environment).  
**Date:** 2026-12-28  
**Raw results:** [`queue-recovery-results.json`](queue-recovery-results.json)  
**Harness:** [`benchmarks/phase-2/queue/queue-recovery-benchmark.py`](../../queue/queue-recovery-benchmark.py)

## Observed environment

- **PostgreSQL:** `PostgreSQL 16.16 (Ubuntu 16.16-0ubuntu0.24.04.1) on x86_64-pc-linux-gnu` (isolated Unix-socket instance)
- **Valkey:** `Server v=7.2.14` (isolated loopback instance)
- **Transport:** Minimal Python stdlib RESP2 TCP client (`celery_tested: false`)

## Test results

| Pending Case (`queue-report.md`) | Observed Result | Key Assertions Verified |
| :--- | :---: | :--- |
| **1. DB-commit vs. broker-publish failure (`outbox_publish_failure_recovery`)** | **PASSED** | `PlanningRun` (`QUEUED`) + `job_outbox` committed atomically; publish failed while Valkey was stopped (`outbox_published: false`); reconciliation sweep re-published same `run_id` / `idempotency_key` after Valkey started; worker completed once (`claim_attempts: 1`, `plan_versions: 1`, `approvals: 1`, `kpi_rows: 1`). |
| **2. Atomic `QUEUED` guard & duplicates (`atomic_queued_guard_and_duplicate_delivery`)** | **PASSED** | Client replay with same `(company_id, idempotency_key)` returned identical `run_id` (`planning_run_rows_for_key: 1`); duplicate pre-claim delivery and late post-`COMPLETED` redelivery were both `IGNORED_BY_ATOMIC_GUARD` (`claim_attempts: 1`, zero duplicate `plan_versions`/`approvals`/`kpi_rows`). |
| **3a. Queued message survives persistent restart (`queued_message_survives_persistent_restart`)** | **PASSED** | With `--appendonly yes --appendfsync always`, `LLEN == 1` survived full Valkey stop/start and completed once (`claim_attempts: 1`, `plan_versions: 1`, `approvals: 1`, `kpi_rows: 1`). |
| **3b. Broker loss & stale-`QUEUED` reconciliation (`broker_loss_stale_queued_reconciliation`)** | **PASSED** | With `--appendonly no --save ""`, restart dropped the queued message (`LLEN == 0`); stale-`QUEUED` reconciliation sweep re-published same `run_id` / `idempotency_key` (`publish_attempts: 2`) and completed once (`claim_attempts: 1`, `plan_versions: 1`, `approvals: 1`, `kpi_rows: 1`). |

## Honest limitation & remaining check

This harness validates the **PostgreSQL schema, outbox transaction, reconciliation sweep, atomic `QUEUED → VALIDATING` state guard, and Valkey persistence/loss recovery semantics** directly against real PostgreSQL and Valkey binaries. It does **not** exercise Celery's `task_acks_late`, `task_reject_on_worker_lost`, Kombu prefetching, or concurrent multi-worker races.

Before finalizing production queue deployment, re-run these same assertions inside the pinned Phase 2 venv (`celery==5.7.0`, `kombu==5.7.0`, `redis==8.2.1`, `Valkey 9.2.2`, `PostgreSQL 17.12`).

## Reproduce

```bash
python3 benchmarks/phase-2/queue/queue-recovery-benchmark.py --output benchmarks/phase-2/results/queue/queue-recovery-results.json
```

Temporary PostgreSQL and Valkey directories are deleted automatically unless `--keep-logs` is passed.
