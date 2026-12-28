# ORP Benchmarks

Central index for reproducible Phase 2 evaluation harnesses and recorded evidence. **No Phase 3 application code (`backend/` or `frontend/`) lives here.**

| Suite | Purpose | Key Entry Point & Summary |
| :--- | :--- | :--- |
| [`phase-2/`](phase-2/) | Routing solvers (`OR-Tools`, `PyVRP`, `VROOM`), local Cairo/Egypt `OSRM` matrix, `Celery + Valkey` queue integration, and PostgreSQL/Valkey outbox recovery. | [`phase-2/README.md`](phase-2/README.md) · [`benchmark-results.md`](phase-2/results/benchmark-results.md) · [`queue-recovery-report.md`](phase-2/results/queue-recovery-report.md) |
| [`phase-2-llm/`](phase-2-llm/) | Optional local LLM draft evaluation (`llama.cpp` on dual `T4` Kaggle; 288 balanced EN/AR/EG/mixed cases; `orp-score-v3`). | [`phase-2-llm/benchmark-guide.md`](phase-2-llm/benchmark-guide.md) · [`eval-manifest.json`](phase-2-llm/results/eval-manifest.json) |

## Repository Organization & Git Hygiene Rules

- **Keep committed artifacts compact & reproducible:** Keep scripts, lockfiles, small synthetic datasets, manifests, reports, and compressed raw archives (`eval-results.jsonl.gz`) inside Git.
- **Keep out of Git (`.gitignore`):** Map binaries (`*.osm.pbf`, `*.osrm*`), model weights (`*.gguf`, `models/`), uncompressed large outputs (`eval-results.jsonl`), temporary run directories (`queue-*/`, `solver-runs/`, `matrix-runs/`, `local-run/`, `cloud-output/`), Python caches (`__pycache__/`), and logs (`*.log`, `*.tmp`).
- **Preserve script paths & provenance:** Existing filenames under `phase-2/` and `phase-2-llm/` are referenced by committed manifests, notebooks, and reproduction commands; avoid renaming scripts unless manifests and reproduction docs are updated together.
- **Evidence boundary:** Benchmark results support owner decisions in [`planning/phase-2-decision-brief.md`](../planning/phase-2-decision-brief.md) and [`planning/product-scope-and-plan.md`](../planning/product-scope-and-plan.md) §10. They do **not** validate market demand, ROI, or production readiness.
