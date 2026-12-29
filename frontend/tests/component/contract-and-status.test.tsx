import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { I18nProvider } from '../../src/i18n';
import { FourDimensionStatusStrip } from '../../src/components/StatusBadge';
import { apiRequest, setStoredToken } from '../../src/api/client';
import type { LoginResponse, Order, OrderRevision, PlanVersion, PlanningRun } from '../../src/api/types';

describe('4-dimension status strip', () => {
  it('keeps job, solver, verification, and approval strictly separate', () => {
    render(
      <I18nProvider>
        <FourDimensionStatusStrip
          jobStatus="COMPLETED"
          solverOutcome="TIMEOUT_WITH_CANDIDATE"
          optimalityProven={false}
          verificationState="PASSED"
          approvalState="PENDING_REVIEW"
        />
      </I18nProvider>
    );
    expect(screen.getByTestId('status-dim-job')).toHaveTextContent('COMPLETED');
    expect(screen.getByTestId('status-dim-solver')).toHaveTextContent('TIMEOUT WITH CANDIDATE');
    expect(screen.getByTestId('status-dim-solver')).toHaveTextContent(/Optimality not proven/i);
    expect(screen.getByTestId('status-dim-verification')).toHaveTextContent('PASSED');
    expect(screen.getByTestId('status-dim-approval')).toHaveTextContent('PENDING REVIEW');
  });

  it('shows blocked reliability state when verification fails even if solver returned a candidate', () => {
    render(
      <I18nProvider>
        <FourDimensionStatusStrip
          jobStatus="FAILED"
          failedStage="VERIFYING"
          solverOutcome="FEASIBLE"
          optimalityProven={false}
          verificationState="FAILED"
          approvalState="PENDING_REVIEW"
        />
      </I18nProvider>
    );
    expect(screen.getByTestId('status-dim-solver')).toHaveTextContent('FEASIBLE');
    expect(screen.getByTestId('status-dim-verification')).toHaveTextContent('FAILED');
    expect(screen.getByTestId('status-dim-verification')).toHaveTextContent(/Approval & export blocked/i);
  });
});

describe('mock API contract invariants', () => {
  async function loginDemo() {
    const res = await apiRequest<LoginResponse>('POST', '/api/v1/auth/login', {
      body: { email: 'admin.dispatch@nilefreight.example', password: 'orp-demo-password' },
    });
    setStoredToken(res.access_token);
  }

  it('blocks export with 409 for SUPERSEDED and UNAPPROVED versions', async () => {
    await loginDemo();
    await expect(
      apiRequest<Blob>('GET', '/api/v1/plan-versions/pv-partial-v1/exports/pdf', {
        responseType: 'blob',
      })
    ).rejects.toMatchObject({ status: 409, code: 'EXPORT_NOT_APPROVED' });
  });

  it('blocks approval when verification FAILED', async () => {
    await loginDemo();
    await expect(
      apiRequest<PlanVersion>('POST', '/api/v1/planning-runs/run-verifier-fail-03/versions/1/approval', {
        body: { decision: 'APPROVED', note: 'Attempted override' },
      })
    ).rejects.toMatchObject({ status: 409, code: 'VERIFIER_FAILED' });
  });

  it('blocks approval until unassigned orders are resolved, then unlocks exact-version export', async () => {
    await loginDemo();
    await expect(
      apiRequest<PlanVersion>('POST', '/api/v1/planning-runs/run-partial-01/versions/2/approval', {
        body: { decision: 'APPROVED', note: 'Too early' },
      })
    ).rejects.toMatchObject({ status: 409, code: 'UNRESOLVED_UNASSIGNED' });

    await apiRequest<PlanVersion>(
      'POST',
      '/api/v1/planning-runs/run-partial-01/versions/2/unassigned-resolutions',
      { body: { items: [{ order_id: 'ORD-1006', action: 'defer', note: 'Move to next day' }] } }
    );

    const approved = await apiRequest<PlanVersion>(
      'POST',
      '/api/v1/planning-runs/run-partial-01/versions/2/approval',
      { body: { decision: 'APPROVED', note: 'Verified & resolved' } }
    );
    expect(approved.approval.state).toBe('APPROVED');

    const blob = await apiRequest<Blob>('GET', '/api/v1/plan-versions/pv-partial-v2/exports/pdf', {
      responseType: 'blob',
    });
    expect(blob).toBeInstanceOf(Blob);
  });

  it('enforces Idempotency-Key and keeps parent snapshot immutable for What-if child scenarios', async () => {
    await loginDemo();
    const child = await apiRequest<PlanningRun>(
      'POST',
      '/api/v1/planning-runs/run-partial-01/versions/2/scenarios',
      {
        idempotencyKey: 'test-scn-key-1',
        body: {
          scenario_label: 'Drop ORD-1006 test',
          parent_plan_version_id: 'pv-partial-v2',
          excluded_order_ids: ['ORD-1006'],
        },
      }
    );
    expect(child.parent_run_id).toBe('run-partial-01');
    expect(child.parent_plan_version_id).toBe('pv-partial-v2');

    // Replaying same Idempotency-Key with identical payload returns exact same run id
    const replay = await apiRequest<PlanningRun>(
      'POST',
      '/api/v1/planning-runs/run-partial-01/versions/2/scenarios',
      {
        idempotencyKey: 'test-scn-key-1',
        body: {
          scenario_label: 'Drop ORD-1006 test',
          parent_plan_version_id: 'pv-partial-v2',
          excluded_order_ids: ['ORD-1006'],
        },
      }
    );
    expect(replay.id).toBe(child.id);

    // Reusing the same Idempotency-Key with a DIFFERENT payload returns 409 IDEMPOTENCY_CONFLICT
    await expect(
      apiRequest<PlanningRun>(
        'POST',
        '/api/v1/planning-runs/run-partial-01/versions/2/scenarios',
        {
          idempotencyKey: 'test-scn-key-1',
          body: {
            scenario_label: 'DIFFERENT payload',
            parent_plan_version_id: 'pv-partial-v2',
            excluded_order_ids: ['ORD-1004'],
          },
        }
      )
    ).rejects.toMatchObject({ status: 409, code: 'IDEMPOTENCY_CONFLICT' });
  });

  it('creates edited plan version that supersedes prior approved version and blocks old export', async () => {
    await loginDemo();
    await apiRequest<PlanVersion>(
      'POST',
      '/api/v1/planning-runs/run-partial-01/versions/2/unassigned-resolutions',
      { body: { items: [{ order_id: 'ORD-1006', action: 'defer', note: 'Defer' }] } }
    );
    const v2Approved = await apiRequest<PlanVersion>(
      'POST',
      '/api/v1/planning-runs/run-partial-01/versions/2/approval',
      { body: { decision: 'APPROVED', note: 'Approved v2' } }
    );
    expect(v2Approved.approval.state).toBe('APPROVED');

    // Attempting to exclude a MANDATORY order returns 409 and leaves v2 APPROVED (not SUPERSEDED)
    await expect(
      apiRequest<PlanVersion>(
        'POST',
        '/api/v1/planning-runs/run-partial-01/versions/2/edits',
        {
          body: {
            edit_note: 'Attempt mandatory exclusion',
            excluded_order_ids: ['ORD-1001'],
          },
        }
      )
    ).rejects.toMatchObject({ status: 409, code: 'MANDATORY_ORDER_EXCLUSION_BLOCKED' });

    const v2StillApproved = await apiRequest<PlanVersion>(
      'GET',
      '/api/v1/planning-runs/run-partial-01/versions/2'
    );
    expect(v2StillApproved.approval.state).toBe('APPROVED');

    // Excluding an OPTIONAL order creates v3, resets verification to PENDING, renumbers stops, and supersedes v2
    const optionalOrderId = 'ORD-1004';
    const v3 = await apiRequest<PlanVersion>(
      'POST',
      '/api/v1/planning-runs/run-partial-01/versions/2/edits',
      {
        body: {
          edit_note: 'Manual optional stop exclusion',
          excluded_order_ids: [optionalOrderId],
          route_order_note: 'Adjusted stop sequence note',
        },
      }
    );
    expect(v3.version_number).toBe(3);
    expect(v3.verification.state).toBe('PENDING');
    expect(v3.verification.checks).toEqual([]);
    expect(v3.verification.objective_recomputed).toBeNull();
    expect(v3.verification.objective_difference).toBeNull();
    expect(v3.verification.failure_summary).toBeNull();
    expect(v3.approval.state).toBe('PENDING_REVIEW');

    // Excluded stop removed, sequences renumbered 1..n, empty routes dropped, and affected KPIs recomputed
    expect(v3.routes.every((rt) => rt.stops.length > 0)).toBe(true);
    for (const rt of v3.routes) {
      rt.stops.forEach((s, idx) => expect(s.stop_sequence).toBe(idx + 1));
    }
    const servedAfter = v3.routes.reduce((sum, rt) => sum + rt.stops.length, 0);
    expect(v3.kpis.served_count).toBe(servedAfter);
    expect(v3.kpis.vehicles_used).toBe(v3.routes.length);
    expect(v3.kpis.unassigned_count).toBe(v3.unassigned_orders.length);
    expect(v3.kpis.estimated_cost_minor).toBeNull();
    expect(v3.unassigned_orders.some((u) => u.order_id === optionalOrderId && u.resolution?.action === 'exclude')).toBe(true);

    // Approving or exporting v3 while verification is PENDING returns 409
    await expect(
      apiRequest<PlanVersion>('POST', '/api/v1/planning-runs/run-partial-01/versions/3/approval', {
        body: { decision: 'APPROVED', note: 'Attempt approve pending v3' },
      })
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      apiRequest<Blob>('GET', `/api/v1/plan-versions/${v3.id}/exports/pdf`, {
        responseType: 'blob',
      })
    ).rejects.toMatchObject({ status: 409, code: 'EXPORT_NOT_APPROVED' });

    // Prior v2 is now SUPERSEDED and export returns 409
    const v2After = await apiRequest<PlanVersion>(
      'GET',
      '/api/v1/planning-runs/run-partial-01/versions/2'
    );
    expect(v2After.approval.state).toBe('SUPERSEDED');
    await expect(
      apiRequest<Blob>('GET', '/api/v1/plan-versions/pv-partial-v2/exports/pdf', {
        responseType: 'blob',
      })
    ).rejects.toMatchObject({ status: 409, code: 'EXPORT_NOT_APPROVED' });
  });

  it('persists order time-window and capacity edits and appends OrderRevision entries with reason', async () => {
    await loginDemo();
    const reason = 'Customer shifted morning delivery slot and added pallet';
    const updated = await apiRequest<Order>('PATCH', '/api/v1/orders/ORD-1001', {
      body: {
        weight_kg: 380,
        volume_m3: 2.6,
        window_earliest_local: '2026-12-29T09:00',
        window_latest_local: '2026-12-29T11:30',
        reason,
      },
    });
    expect(updated.weight_kg).toBe(380);
    expect(updated.volume_m3).toBe(2.6);
    expect(updated.window_earliest_local).toBe('2026-12-29T09:00');
    expect(updated.window_latest_local).toBe('2026-12-29T11:30');
    expect(updated.window_earliest_utc).toBe(new Date('2026-12-29T09:00:00+02:00').toISOString());
    expect(updated.window_latest_utc).toBe(new Date('2026-12-29T11:30:00+02:00').toISOString());

    const revisions = await apiRequest<OrderRevision[]>('GET', '/api/v1/orders/ORD-1001/history');
    const changedFields = new Set(revisions.map((r) => r.field));
    expect(changedFields.has('weight_kg')).toBe(true);
    expect(changedFields.has('volume_m3')).toBe(true);
    expect(changedFields.has('window_earliest_local')).toBe(true);
    expect(changedFields.has('window_latest_local')).toBe(true);

    const volRev = revisions.find((r) => r.field === 'volume_m3');
    expect(volRev?.original_value).toBe('2.1');
    expect(volRev?.accepted_value).toBe('2.6');
    expect(volRev?.reason).toBe(reason);

    const winRev = revisions.find((r) => r.field === 'window_latest_local');
    expect(winRev?.original_value).toBe('2026-12-29T10:30');
    expect(winRev?.accepted_value).toBe('2026-12-29T11:30');
    expect(winRev?.reason).toBe(reason);
  });
});
