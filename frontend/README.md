# ORP Stage 1 Staff Web Frontend (`STAGE1-B-FRONTEND`)

Staff-facing logistics planning and dispatch operations web SPA for the **Operations Research Platform (ORP)**, built with **React + TypeScript + Vite**, supporting **Arabic (RTL)** and **English (LTR)**.

> **Current Status:** Built and structured against the **deterministic mock contract layer (`VITE_API_MODE=mock`)** pending live integration with Task A (`STAGE1-A-BACKEND`, FastAPI + PostgreSQL + Celery + Valkey) and its committed `backend/openapi/openapi-v1.json`. No market demand, customer fit, willingness to pay, or ROI claims are inferred.

## Environment Isolation & Requirements

The frontend is a **React + TypeScript + Vite** SPA — it does **not** use a Python `requirements.txt` (that file belongs exclusively to Task A's Python backend in `backend/`).

- **Conda isolation (optional, recommended for Node isolation):** [`environment.yml`](environment.yml) defines a dedicated `orp-frontend` environment (`nodejs=22`) kept strictly separate from Task A's Python Conda/venv environment:
  ```bash
  conda env create -f frontend/environment.yml   # or: conda env update -f frontend/environment.yml --prune
  conda activate orp-frontend
  node -v && npm -v
  ```
- **Pinned JS/TS requirements & lockfile:** [`package.json`](package.json) and [`package-lock.json`](package-lock.json) are the frontend's pinned dependency manifests (never track `node_modules/`).
  ```bash
  cd frontend
  npm ci   # (or `npm install` when updating dependencies)
  ```

> **Note:** On systems without Conda, any Node.js `>= 20` runtime with npm works directly.

## Environment Variables (`.env.example`)

Copy `.env.example` to `.env.local` to customize:

| Variable | Default | Description |
| :--- | :--- | :--- |
| `VITE_API_MODE` | `mock` | `mock` uses deterministic in-memory contract handlers covering all Stage 1 endpoints and edge states; `live` calls Task A FastAPI backend. |
| `VITE_API_BASE_URL` | `http://localhost:8000` | Target base URL when `VITE_API_MODE=live`. |
| `VITE_ENABLE_AI_DRAFTS` | `false` | Optional AI drafts flag. Disabled by default (no LLM passed `orp-score-v3` in PR #9). When `false`, manual mapping and deterministic summaries remain 100% functional. |

## Scripts

```bash
npm run dev          # Start Vite dev server (proxies /api to VITE_API_BASE_URL)
npm run typecheck    # Strict TypeScript check (tsc --noEmit)
npm run lint         # ESLint check
npm run test         # Vitest unit & component tests
npm run build        # Typecheck + production Vite bundle
npm run preview      # Serve production build locally on :4173
npm run test:e2e     # Playwright E2E suite (both English LTR and Arabic RTL)
```

## Demo Accounts (`VITE_API_MODE=mock`)

All demo accounts use password `orp-demo-password` (company scope is always derived server-side):

- `admin.dispatch@nilefreight.example` — Dual role (`COMPANY_ADMIN` + `DISPATCHER`)
- `dispatcher@nilefreight.example` — `DISPATCHER` only
- `admin@nilefreight.example` — `COMPANY_ADMIN` only

## Switching to Live Backend (`Task A`)

1. Start Task A's FastAPI backend (`http://localhost:8000`).
2. Set `VITE_API_MODE=live` and `VITE_API_BASE_URL=http://localhost:8000` in `.env.local` (note: `.env.local` is gitignored). When `VITE_API_MODE=live`, [`src/api/client.ts`](src/api/client.ts) sends real `fetch` requests directly to Task A and **never** falls back to or invokes `src/api/mock/*`. In `live` mode, `LoginPage` renders empty credential fields (no demo prefills), and `PlanningPage` derives initial selections dynamically from fetched server records.
3. Zero feature-component rewrites are required — `src/api/endpoints/index.ts` covers every Stage 1 endpoint.
4. Once Task A commits `backend/openapi/openapi-v1.json`, verify the following frontend assumptions verbatim:

| Frontend Endpoint / Payload Assumption | Notes for Task A (`openapi-v1.json`) Alignment |
| :--- | :--- |
| `POST /api/v1/auth/login` | Expects `{ email, password }`; returns `{ access_token, token_type, me: { user, company_id, roles } }` (or sets HttpOnly session cookie via `credentials: 'include'`). |
| `PATCH /api/v1/company/memberships/{id}` & `PATCH /api/v1/company/import-mappings/{id}` | Path-ID updates for role/active changes, admin password reset (`reset_password`), and template retire/reactivate. |
| `POST /api/v1/imports` | Frontend currently sends parsed `{ entity_type, file_name, sheet_names, selected_sheet, headers, raw_rows, mapping_template_id }` JSON for mock/preview alignment. Confirm whether live FastAPI uses JSON or `multipart/form-data` upload. *(Note: in mock mode, `POST /imports/{id}/commit` materializes `READY`, non-excluded **`orders`** rows only; `vehicles`/`depots` batches update status to `COMMITTED` without creating mock fleet rows.)* |
| `POST /api/v1/imports/{id}/rows/{row}/review` | Sends `{ accepted_values, reason, action: 'ACCEPT' \| 'EXCLUDE' \| 'CONFIRM_DISTINCT' }`; returns updated `ImportBatch`. |
| `GET/POST /api/v1/vehicles/{id}/daily-overrides` | Returns/upserts `VehicleDailyOverride` with `null` inheriting regular vehicle fields and `available: false` excluding without fallback. |
| `POST /api/v1/planning-runs/{id}/versions/{version}/unassigned-resolutions` | Sends `{ items: [{ order_id, action: 'replan' \| 'defer' \| 'exclude', note }] }`; returns updated `PlanVersion`. |
| `POST /api/v1/planning-runs/{id}/versions/{version}/edits` | Assumed edit endpoint creating a new immutable `PlanVersion` (`version_number + 1`), resetting `verification.state` to `PENDING`, marking prior version `SUPERSEDED`, and resetting approval to `PENDING_REVIEW`. Frontend currently sends `{ edit_note, excluded_order_ids?, route_order_note? }`; exact live payload fields (including stop reordering if supported later) remain subject to alignment with Task A's `backend/openapi/openapi-v1.json`. |
| `POST /api/v1/planning-runs/{id}/versions/{version}/verify` | Mock-supported explicit replay of a pending edited version. Live route and response are assumptions subject to `backend/openapi/openapi-v1.json` alignment. |
| `GET /api/v1/planning-runs/{id}/compare?other_run_id=...` | Returns `{ base_kpis, other_kpis, deltas, cost_basis_match }`. |
| `POST /api/v1/planning-runs/{id}/versions/{version}/approval` | Sends `{ decision: 'APPROVED' \| 'REJECTED', note }`; returns `409` on `VERIFIER_FAILED`, `UNRESOLVED_UNASSIGNED`, or `VERSION_SUPERSEDED`. |
| `GET /api/v1/plan-versions/{id}/exports/{format}` | Streams `pdf`/`xlsx` only for exact `APPROVED`, non-`SUPERSEDED` version (`409` otherwise). |
| `Idempotency-Key` header | Required on `POST /api/v1/planning-runs` and `POST .../scenarios`. Frontend reuses the same key on identical-payload retry and regenerates after success or payload change; mock returns `409 IDEMPOTENCY_CONFLICT` on key reuse with a different payload. |

## Design & Architecture Docs

- Visual tokens, typography, RTL/LTR logical CSS, and map conventions: [`DESIGN.md`](DESIGN.md)
- Governing API contract: [`../planning/data-and-api-contracts.md`](../planning/data-and-api-contracts.md)
- Scope & open §10 gates: [`../planning/product-scope-and-plan.md`](../planning/product-scope-and-plan.md)

## Map Attribution & Licensing Note

Map rendering uses open-source **Leaflet** with **OpenStreetMap** tiles (`© OpenStreetMap contributors`, ODbL) and gracefully falls back to a neutral coordinate reference grid when offline. OSM `Produced Work` vs. `Derivative Database` legal review remains an open Phase 2 §10 gate prior to production persistence/commercial distribution.
