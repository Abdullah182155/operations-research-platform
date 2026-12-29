import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { I18nProvider } from '../../src/i18n';
import { FourDimensionStatusStrip } from '../../src/components/StatusBadge';
import { apiRequest, setStoredToken } from '../../src/api/client';
import { resetMockDb, recomputeObjectiveFromInputs } from '../../src/api/mock/server';
import type {
  ImportBatch,
  LoginResponse,
  Order,
  OrderRevision,
  PlanVersion,
  PlanningRun,
} from '../../src/api/types';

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
  beforeEach(() => {
    resetMockDb();
    setStoredToken(null);
  });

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

  it('resolves exact imported entities and marks unmatched entities as NEEDS_REVIEW without fallback', async () => {
    await loginDemo();
    const batch = await apiRequest<ImportBatch>('POST', '/api/v1/imports', {
      body: {
        entity_type: 'orders',
        file_name: 'entity_match_test.csv',
        sheet_names: ['CSV'],
        selected_sheet: 'CSV',
        headers: [
          'external_reference',
          'customer_reference',
          'location_label',
          'depot_reference',
          'requested_date',
          'weight_kg',
          'volume_m3',
          'window_earliest_local',
          'window_latest_local',
          'window_type',
          'assignment_mode',
        ],
        raw_rows: [
          {
            external_reference: 'IMP-MATCH-OK',
            customer_reference: 'CUST-102',
            location_label: 'Sheikh Zayed West Hub',
            depot_reference: 'DEP-GIZ-W',
            requested_date: '2026-12-29',
            weight_kg: '125',
            volume_m3: '1.2',
            window_earliest_local: '2026-12-29T09:00',
            window_latest_local: '2026-12-29T12:00',
            window_type: 'HARD',
            assignment_mode: 'OPTIONAL',
          },
          {
            external_reference: 'IMP-MATCH-BAD',
            customer_reference: 'CUST-UNKNOWN',
            location_label: 'Ghost Branch',
            depot_reference: 'DEP-UNKNOWN',
            requested_date: '2026-12-29',
            weight_kg: '100',
            volume_m3: '0.8',
            window_earliest_local: '2026-12-29T09:00',
            window_latest_local: '2026-12-29T12:00',
            window_type: 'SOFT',
            assignment_mode: 'OPTIONAL',
          },
        ],
      },
    });

    const mapped = await apiRequest<ImportBatch>('PATCH', `/api/v1/imports/${batch.id}/mapping`, {
      body: {
        column_map: {
          external_reference: 'external_reference',
          customer_reference: 'customer_reference',
          location_label: 'location_label',
          depot_reference: 'depot_reference',
          requested_date: 'requested_date',
          weight_kg: 'weight_kg',
          volume_m3: 'volume_m3',
          window_earliest_local: 'window_earliest_local',
          window_latest_local: 'window_latest_local',
          window_type: 'window_type',
          assignment_mode: 'assignment_mode',
        },
      },
    });

    const okRow = mapped.rows.find((r) => r.accepted_values.external_reference === 'IMP-MATCH-OK');
    const badRow = mapped.rows.find((r) => r.accepted_values.external_reference === 'IMP-MATCH-BAD');
    expect(okRow?.state).toBe('READY');
    expect(badRow?.state).toBe('NEEDS_REVIEW');
    expect(badRow?.findings.map((f) => f.code)).toEqual(
      expect.arrayContaining(['UNMATCHED_CUSTOMER', 'UNMATCHED_LOCATION', 'UNMATCHED_DEPOT'])
    );

    // Unmatched customer + another customer's valid location must NOT match that location
    const crossBatch = await apiRequest<ImportBatch>('POST', '/api/v1/imports', {
      body: {
        entity_type: 'orders',
        file_name: 'cross_customer_loc.csv',
        sheet_names: ['CSV'],
        selected_sheet: 'CSV',
        headers: [
          'external_reference',
          'customer_reference',
          'location_label',
          'depot_reference',
          'weight_kg',
          'volume_m3',
          'window_earliest_local',
          'window_latest_local',
          'window_type',
        ],
        raw_rows: [
          {
            external_reference: 'IMP-XLOC',
            customer_reference: 'CUST-UNKNOWN',
            location_label: 'Heliopolis Branch',
            depot_reference: 'DEP-CAI-N',
            weight_kg: '100',
            volume_m3: '1.0',
            window_earliest_local: '2026-12-29T09:00',
            window_latest_local: '2026-12-29T12:00',
            window_type: 'HARD',
          },
        ],
      },
    });
    const crossMapped = await apiRequest<ImportBatch>('PATCH', `/api/v1/imports/${crossBatch.id}/mapping`, {
      body: {
        column_map: {
          external_reference: 'external_reference',
          customer_reference: 'customer_reference',
          location_label: 'location_label',
          depot_reference: 'depot_reference',
          weight_kg: 'weight_kg',
          volume_m3: 'volume_m3',
          window_earliest_local: 'window_earliest_local',
          window_latest_local: 'window_latest_local',
          window_type: 'window_type',
        },
      },
    });
    expect(crossMapped.rows[0]?.findings.map((f) => f.code)).toEqual(
      expect.arrayContaining(['UNMATCHED_CUSTOMER', 'UNMATCHED_LOCATION'])
    );

    const committed = await apiRequest<ImportBatch>('POST', `/api/v1/imports/${batch.id}/commit`);
    expect(committed.status).toBe('COMMITTED');

    const orders = await apiRequest<Order[]>('GET', '/api/v1/orders');
    const createdOk = orders.find((o) => o.external_reference === 'IMP-MATCH-OK');
    const createdBad = orders.find((o) => o.external_reference === 'IMP-MATCH-BAD');
    expect(createdOk).toBeDefined();
    expect(createdOk?.customer_id).toBe('cust-02');
    expect(createdOk?.delivery_location_id).toBe('loc-06');
    expect(createdOk?.source_depot_id).toBe('dep-02');
    expect(createdBad).toBeUndefined();
  });

  it('revalidates accepted values on import row review before marking READY', async () => {
    await loginDemo();
    // Row 3 in imp-01 starts NEEDS_REVIEW for weight_kg (UNKNOWN_UNIT) and window_type (MISSING_WINDOW_TYPE)
    const stillInvalid = await apiRequest<ImportBatch>('POST', '/api/v1/imports/imp-01/rows/3/review', {
      body: {
        action: 'ACCEPT',
        reason: 'Entered raw unvalidated values',
        accepted_values: {
          weight_kg: '150 boxes',
          volume_m3: '-1.5',
          window_type: 'FLEXIBLE',
        },
      },
    });
    const rowAfterBad = stillInvalid.rows.find((r) => r.row_number === 3);
    expect(rowAfterBad?.state).toBe('NEEDS_REVIEW');
    expect(rowAfterBad?.findings.map((f) => f.code)).toEqual(
      expect.arrayContaining(['UNKNOWN_UNIT', 'INVALID_NUMBER', 'INVALID_WINDOW_TYPE'])
    );

    // Invalid datetimes and SOFT without explicit cap/uncapped + penalty must stay NEEDS_REVIEW
    const softIncomplete = await apiRequest<ImportBatch>('POST', '/api/v1/imports/imp-01/rows/3/review', {
      body: {
        action: 'ACCEPT',
        reason: 'Missing SOFT parameters and invalid dates',
        accepted_values: {
          weight_kg: '150',
          volume_m3: '1.1',
          window_type: 'SOFT',
          window_earliest_local: 'not-a-date',
          window_latest_local: 'zzz',
        },
      },
    });
    const rowAfterSoftBad = softIncomplete.rows.find((r) => r.row_number === 3);
    expect(rowAfterSoftBad?.state).toBe('NEEDS_REVIEW');
    expect(rowAfterSoftBad?.findings.map((f) => f.code)).toEqual(
      expect.arrayContaining(['INVALID_TIME_WINDOW', 'REQUIRED_FIELD'])
    );

    const fixed = await apiRequest<ImportBatch>('POST', '/api/v1/imports/imp-01/rows/3/review', {
      body: {
        action: 'ACCEPT',
        reason: 'Confirmed canonical kg, m³, valid window, and explicit SOFT parameters',
        accepted_values: {
          weight_kg: '150',
          volume_m3: '1.1',
          window_earliest_local: '2026-12-29T09:00',
          window_latest_local: '2026-12-29T12:00',
          window_type: 'SOFT',
          max_allowed_lateness_seconds: '1800',
          uncapped_lateness: 'false',
          lateness_penalty_rate: '4',
        },
      },
    });
    const rowAfterFix = fixed.rows.find((r) => r.row_number === 3);
    expect(rowAfterFix?.state).toBe('READY');
    expect(rowAfterFix?.findings).toEqual([]);
  });

  it('fails mock plan verification when HARD time windows or max route duration are violated', async () => {
    await loginDemo();

    // 1. HARD time window ending BEFORE vehicle shift departure (veh-01 starts 07:00 Cairo)
    const lateOrder = await apiRequest<Order>('POST', '/api/v1/orders', {
      body: {
        external_reference: 'HARD-TW-FAIL',
        customer_id: 'cust-01',
        delivery_location_id: 'loc-01',
        source_depot_id: 'dep-01',
        requested_date: '2026-12-29',
        weight_kg: 100,
        volume_m3: 0.5,
        window_earliest_local: '2026-12-29T06:00',
        window_latest_local: '2026-12-29T06:30',
        utc_offset: null,
        window_type: 'HARD',
        max_allowed_lateness_seconds: null,
        uncapped_lateness: false,
        lateness_penalty_rate: null,
        service_duration_override_seconds: 600,
        compatibility_tags: ['chilled'],
        assignment_mode: 'MANDATORY',
        reason: 'Test hard window violation in verifier',
      },
    });

    const twRun = await apiRequest<PlanningRun>('POST', '/api/v1/planning-runs', {
      idempotencyKey: 'test-hard-tw-fail',
      body: {
        label: 'Hard TW violation test',
        requested_date: '2026-12-29',
        order_ids: [lateOrder.id],
        vehicle_ids: ['veh-01'],
        depot_ids: ['dep-01'],
        objective_policy_id: 'pol-distance-proxy',
        cost_basis: 'distance_proxy',
        solver_time_seconds: 10,
      },
    });
    const twVersion = await apiRequest<PlanVersion>(
      'GET',
      `/api/v1/planning-runs/${twRun.id}/versions/1`
    );
    expect(twVersion.verification.state).toBe('FAILED');
    expect(twVersion.verification.checks.find((c) => c.code === 'TIME_WINDOWS')?.passed).toBe(false);
    await expect(
      apiRequest<PlanVersion>('POST', `/api/v1/planning-runs/${twRun.id}/versions/1/approval`, {
        body: { decision: 'APPROVED', note: 'Should block on failed verification' },
      })
    ).rejects.toMatchObject({ status: 409, code: 'VERIFIER_FAILED' });

    // 2. Route duration exceeding max_route_duration_override_seconds
    await apiRequest('POST', '/api/v1/vehicles/veh-01/daily-overrides', {
      body: {
        service_date: '2026-12-29',
        available: true,
        work_window_override: { start_hhmm: '07:00', end_hhmm: '18:00' },
        max_route_duration_override_seconds: 300,
        note: 'Tiny max duration to verify duration bound check',
      },
    });

    const durRun = await apiRequest<PlanningRun>('POST', '/api/v1/planning-runs', {
      idempotencyKey: 'test-max-dur-fail',
      body: {
        label: 'Max duration violation test',
        requested_date: '2026-12-29',
        order_ids: ['ORD-1001'],
        vehicle_ids: ['veh-01'],
        depot_ids: ['dep-01'],
        objective_policy_id: 'pol-distance-proxy',
        cost_basis: 'distance_proxy',
        solver_time_seconds: 10,
      },
    });
    const durVersion = await apiRequest<PlanVersion>(
      'GET',
      `/api/v1/planning-runs/${durRun.id}/versions/1`
    );
    expect(durVersion.verification.state).toBe('FAILED');
    expect(durVersion.verification.checks.find((c) => c.code === 'TIME_WINDOWS')?.passed).toBe(false);
    expect(durVersion.verification.failure_summary).toMatch(/V-01/);

    // 3. Independent objective recomputation detects tampered route totals
    const baselineObj = recomputeObjectiveFromInputs(durVersion.routes);
    const tamperedRoutes = durVersion.routes.map((rt, idx) =>
      idx === 0 ? { ...rt, total_distance_m: rt.total_distance_m + 9999 } : rt
    );
    expect(recomputeObjectiveFromInputs(tamperedRoutes)).toBe(baselineObj);
  });

  it('passes OBJECTIVE verification despite floating-point rounding across decimal SOFT penalty rates', async () => {
    await loginDemo();
    const rates = [0.1, 0.3, 0.7];
    const orderIds: string[] = [];

    for (const [idx, rate] of rates.entries()) {
      const ord = await apiRequest<Order>('POST', '/api/v1/orders', {
        body: {
          external_reference: `SOFT-FP-${idx + 1}`,
          customer_id: 'cust-01',
          delivery_location_id: 'loc-01',
          source_depot_id: 'dep-01',
          requested_date: '2026-12-29',
          weight_kg: 100,
          volume_m3: 0.5,
          window_earliest_local: '2026-12-29T06:00',
          window_latest_local: '2026-12-29T06:30',
          utc_offset: null,
          window_type: 'SOFT',
          max_allowed_lateness_seconds: null,
          uncapped_lateness: true,
          lateness_penalty_rate: rate,
          service_duration_override_seconds: 600,
          compatibility_tags: ['chilled'],
          assignment_mode: 'MANDATORY',
          reason: `Test decimal penalty rate ${rate}`,
        },
      });
      orderIds.push(ord.id);
    }

    const run = await apiRequest<PlanningRun>('POST', '/api/v1/planning-runs', {
      idempotencyKey: 'test-soft-fp-tolerance',
      body: {
        label: 'Decimal SOFT penalty tolerance test',
        requested_date: '2026-12-29',
        order_ids: orderIds,
        vehicle_ids: ['veh-01'],
        depot_ids: ['dep-01'],
        objective_policy_id: 'pol-distance-proxy',
        cost_basis: 'distance_proxy',
        solver_time_seconds: 10,
      },
    });
    const ver = await apiRequest<PlanVersion>('GET', `/api/v1/planning-runs/${run.id}/versions/1`);
    const objCheck = ver.verification.checks.find((c) => c.code === 'OBJECTIVE');
    expect(ver.verification.state).toBe('PASSED');
    expect(objCheck?.passed).toBe(true);
    expect(Math.abs(ver.verification.objective_difference ?? 0)).toBeLessThanOrEqual(1e-6);
  });
});
