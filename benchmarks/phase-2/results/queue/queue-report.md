# Queue integration benchmark

Ran on the WSL2 environment recorded in [the environment record](../../README.md), with one prefork worker and concurrency 1. [Raw results](queue-results.json) record versions and outcomes.

| Check | Observed result |
| --- | --- |
| Kombu redis:// against Valkey | Connected |
| Kombu valkey:// | No such transport |
| Normal enqueue | One attempt, DONE, one result |
| Duplicate task ID and run ID | Two attempts, one result |
| Worker child exits before result commit | Redelivered, two attempts, one result |
| Worker child exits after result commit | Redelivered, two attempts, one result |
| Worker restart | New task completed |
| Valkey restart | New task completed after reconnect |

The worker uses late acknowledgements and rejects delivery on worker loss. PostgreSQL primary keys and an insert on conflict prevent duplicate result records. Run attempts are counted separately. The result insert and DONE update share a transaction.

## Decision inputs

Use the tested redis:// scheme with redis-py 8.2.1, Kombu 5.7.0, Celery 5.7.0 and Valkey 9.2.2 as a candidate configuration. The tested Kombu installation did not register a valkey:// transport. Final version approval remains with the owner.

## Limits

The broker restart used an empty, nonpersistent broker and submitted a new task afterward. Survival of queued messages across broker loss was not tested. The task uses a synthetic result and a single worker; application-level side effects and concurrent workers remain untested.

## Pending acceptance cases (updated 2026-12-28)

All three recovery semantics below have now been **verified in isolation against real PostgreSQL 16.16 + real Valkey 7.2.14** using a stdlib RESP2 transport — see [`queue-recovery-report.md`](queue-recovery-report.md) and [`queue-recovery-results.json`](queue-recovery-results.json):

- **Verified (Postgres + Valkey, direct RESP2):** Pre-committed `QUEUED` run + durable `job_outbox` row followed by publish failure and reconciliation with the same `run_id` / `idempotency_key`.
- **Verified (Postgres + Valkey, direct RESP2):** Atomic `QUEUED → VALIDATING` state guard on worker claim, client `Idempotency-Key` replay, duplicate pre-claim delivery, and post-`COMPLETED` redelivery with zero duplicate `plan_versions`, `approvals`, or `plan_kpis`.
- **Verified (Postgres + Valkey, direct RESP2):** Queued message survival across AOF-persistent Valkey restart and stale-`QUEUED` reconciliation recovery after nonpersistent broker loss.

**Still pending before production freeze:** The synthetic `queue-benchmark.py` Celery worker above has not yet been updated to run these three cases over the pinned `celery==5.7.0`, `kombu==5.7.0`, `redis==8.2.1`, and `Valkey 9.2.2` stack (with multi-worker race testing).

## Reproduce

Activate the Phase 2 environment in WSL, then run

    source ~/.local/share/orp-phase2/venv/bin/activate
    python benchmarks/phase-2/queue/queue-benchmark.py

The harness starts private local services, stops them afterward and leaves logs and the isolated database under the benchmark root in a new queue-* directory.
