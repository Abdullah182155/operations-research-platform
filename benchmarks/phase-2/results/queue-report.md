# Queue integration benchmark

Ran on the WSL2 environment recorded in [the environment record](../README.md), with one prefork worker and concurrency 1. [Raw results](queue-results.json) record versions and outcomes.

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

## Pending acceptance cases

- Pre-committed `QUEUED` run and durable outbox row followed by publish failure or a crash, then reconciliation and retry with the same `run_id` and `idempotency_key`.
- Atomic `QUEUED` state guard on worker claim and redelivery after `DONE`, with no duplicate result, approval or KPI effects.
- A queued message across broker restart, including recovery when the broker loses it.

The synthetic worker currently increments attempts on conflict and is not evidence of the production state guard. These cases remain pending before Phase 3 authorization.

## Reproduce

Activate the Phase 2 environment in WSL, then run

    source ~/.local/share/orp-phase2/venv/bin/activate
    python benchmarks/phase-2/queue-benchmark.py

The harness starts private local services, stops them afterward and leaves logs and the isolated database under the benchmark root in a new queue-* directory.
