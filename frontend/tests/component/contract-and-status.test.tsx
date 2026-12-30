import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { I18nProvider } from '../../src/i18n';
import { FourDimensionStatusStrip } from '../../src/components/StatusBadge';
import { apiRequest, setStoredToken } from '../../src/api/client';
import { resetMockDb, recomputeObjectiveFromInputs } from '../../src/api/mock/server';
import { INITIAL_LOCATIONS, INITIAL_OVERRIDES, INITIAL_VEHICLES } from '../../src/api/mock/fixtures';
import { resolveLocalToUtcIso } from '../../src/utils/format';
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
    ).rejects.toMatchObject({ status: 409, code: 'JOB_NOT_COMPLETED' });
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
    expect(committed.status).toBe('REVIEWING');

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
    await apiRequest('GET', `/api/v1/planning-runs/${twRun.id}`);
    await apiRequest('GET', `/api/v1/planning-runs/${twRun.id}`);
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


describe('order import DST and duplicate reconciliation', () => {
  const base = {
    external_reference: 'TEST-IMPORT-A',
    customer_reference: 'CUST-101',
    location_label: 'Heliopolis Branch',
    depot_reference: 'DEP-CAI-N',
    requested_date: '2026-12-29',
    weight_kg: '120',
    volume_m3: '1',
    window_earliest_local: '2026-12-29T09:00',
    window_latest_local: '2026-12-29T12:00',
    window_type: 'HARD',
    utc_offset: '',
  };

  beforeEach(async () => {
    resetMockDb();
    setStoredToken(null);
    const login = await apiRequest<LoginResponse>('POST', '/api/v1/auth/login', {
      body: { email: 'admin.dispatch@nilefreight.example', password: 'orp-demo-password' },
    });
    setStoredToken(login.access_token);
  });

  async function mapRows(overrides: Array<Record<string, string>>, omitWindows = false) {
    const rows = overrides.map((row) => ({ ...base, ...row }));
    const headers = Object.keys(base).filter((key) =>
      !omitWindows || (key !== 'window_earliest_local' && key !== 'window_latest_local')
    );
    const batch = await apiRequest<ImportBatch>('POST', '/api/v1/imports', {
      body: { entity_type: 'orders', file_name: 'regression.csv', sheet_names: ['CSV'],
        selected_sheet: 'CSV', headers, raw_rows: rows },
    });
    return apiRequest<ImportBatch>('PATCH', '/api/v1/imports/' + batch.id + '/mapping', {
      body: { column_map: Object.fromEntries(headers.map((key) => [key, key])) },
    });
  }

  function review(batch: ImportBatch, row: number, values: Record<string, string>,
    action: 'ACCEPT' | 'CONFIRM_DISTINCT' | 'EXCLUDE' = 'ACCEPT') {
    return apiRequest<ImportBatch>('POST', '/api/v1/imports/' + batch.id + '/rows/' + row + '/review', {
      body: { accepted_values: values, reason: 'Reviewed regression case', action },
    });
  }

  function commit(batch: ImportBatch) {
    return apiRequest<ImportBatch>('POST', '/api/v1/imports/' + batch.id + '/commit');
  }

  it.each([
    ['2026-04-24T00:30', '2026-04-24T02:00', 'NON_EXISTENT'],
    ['2026-10-29T22:00', '2026-10-29T23:30', 'AMBIGUOUS'],
  ])('keeps %s / %s unresolved through review and commit', async (start, end, kind) => {
    let batch = await mapRows([{ window_earliest_local: start, window_latest_local: end }]);
    expect(batch.rows[0]?.state).toBe('NEEDS_REVIEW');
    expect(batch.rows[0]?.findings.map((f) => f.code)).toContain('DST_REVIEW_REQUIRED');
    for (const offset of kind === 'AMBIGUOUS' ? ['', 'bad', '+05:00'] : ['', '+02:00']) {
      batch = await review(batch, 2, { utc_offset: offset });
      expect(batch.rows[0]?.state).toBe('NEEDS_REVIEW');
      expect(batch.rows[0]?.findings.map((f) => f.code)).toContain('DST_REVIEW_REQUIRED');
    }
    batch = await commit(batch);
    expect(batch.rows[0]?.state).toBe('NEEDS_REVIEW');
    const orders = await apiRequest<Order[]>('GET', '/api/v1/orders');
    expect(orders.some((o) => o.external_reference === base.external_reference)).toBe(false);
  });

  it.each([
    ['+02:00', '2026-10-29T21:30:00.000Z'],
    ['+03:00', '2026-10-29T20:30:00.000Z'],
  ])('commits an explicitly resolved overlap using %s', async (offset, expected) => {
    let batch = await mapRows([{ window_earliest_local: '2026-10-29T22:00',
      window_latest_local: '2026-10-29T23:30' }]);
    batch = await review(batch, 2, { utc_offset: offset });
    expect(batch.rows[0]?.state).toBe('READY');
    batch = await commit(batch);
    expect(batch.status).toBe('COMMITTED');
    const orders = await apiRequest<Order[]>('GET', '/api/v1/orders');
    const order = orders.find((o) => o.external_reference === base.external_reference);
    expect(order?.window_earliest_utc).toBe('2026-10-29T19:00:00.000Z');
    expect(order?.window_latest_utc).toBe(expected);
  });

  it('rejects nonexistent effective windows when omitted fields default to a skipped day', async () => {
    await apiRequest('PATCH', '/api/v1/company/settings', {
      body: { timezone: 'Pacific/Apia' },
    });
    const mapped = await mapRows([{ requested_date: '2011-12-30' }], true);
    expect(mapped.rows[0]?.state).toBe('READY');
    expect(mapped.rows[0]?.accepted_values.window_earliest_local).toBeUndefined();
    expect(mapped.rows[0]?.accepted_values.window_latest_local).toBeUndefined();
    const batch = await commit(mapped);
    expect(batch.status).toBe('REVIEWING');
    expect(batch.rows[0]?.state).toBe('NEEDS_REVIEW');
    expect(batch.rows[0]?.findings).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'DST_REVIEW_REQUIRED', field: 'window_earliest_local',
        original_value: '2011-12-30T08:00' }),
      expect.objectContaining({ code: 'DST_REVIEW_REQUIRED', field: 'window_latest_local',
        original_value: '2011-12-30T12:00' }),
    ]));
    expect(batch.rows[0]?.accepted_values.weight_kg).toBe(120);
    expect(batch.rows[0]?.committed_order_id).toBeUndefined();
    const orders = await apiRequest<Order[]>('GET', '/api/v1/orders');
    expect(orders.some((order) => order.external_reference === base.external_reference)).toBe(false);

    const retry = await commit(batch);
    expect(retry.status).toBe('REVIEWING');
    expect(retry.rows[0]?.state).toBe('NEEDS_REVIEW');
    expect(retry.rows[0]?.findings.map((finding) => finding.code)).toContain('DST_REVIEW_REQUIRED');
    expect(retry.rows[0]?.accepted_values.window_earliest_local).toBeUndefined();
    expect(retry.rows[0]?.accepted_values.window_latest_local).toBeUndefined();
    const ordersAfterRetry = await apiRequest<Order[]>('GET', '/api/v1/orders');
    expect(ordersAfterRetry.some((order) => order.external_reference === base.external_reference)).toBe(false);
  });

  it('clears DST findings after a wall-time correction and ignores stale offsets', async () => {
    let batch = await mapRows([{ window_earliest_local: '2026-04-24T00:30',
      window_latest_local: '2026-04-24T02:00', utc_offset: '+05:00' }]);
    batch = await review(batch, 2, { window_earliest_local: '2026-12-29T09:00',
      window_latest_local: '2026-12-29T12:00' });
    expect(batch.rows[0]?.state).toBe('READY');
    expect(batch.rows[0]?.findings).toEqual([]);
    await commit(batch);
    const orders = await apiRequest<Order[]>('GET', '/api/v1/orders');
    const order = orders.find((o) => o.external_reference === base.external_reference);
    expect(order?.window_earliest_utc).toBe('2026-12-29T07:00:00.000Z');
    expect(order?.window_latest_utc).toBe('2026-12-29T10:00:00.000Z');
  });

  it('rechecks edited matches and never confirms a new target on the same click', async () => {
    let batch = await mapRows([{}]);
    batch = await review(batch, 2, { external_reference: ' erp-2026-8801 ' });
    expect(batch.rows[0]?.state).toBe('NEEDS_REVIEW');
    expect(batch.rows[0]?.findings.map((f) => f.code)).toContain('POSSIBLE_DUPLICATE');
    batch = await review(batch, 2, {}, 'CONFIRM_DISTINCT');
    expect(batch.rows[0]?.duplicate_candidate?.resolution).toBe('CONFIRMED_DISTINCT');
    batch = await review(batch, 2, { weight_kg: '121' });
    expect(batch.rows[0]?.duplicate_candidate?.resolution).toBe('CONFIRMED_DISTINCT');
    batch = await review(batch, 2, { external_reference: 'ERP-2026-8802' }, 'CONFIRM_DISTINCT');
    expect(batch.rows[0]?.duplicate_candidate).toMatchObject({
      existing_order_id: 'ORD-1002', resolution: 'UNRESOLVED',
    });
    expect(batch.rows[0]?.state).toBe('NEEDS_REVIEW');
    batch = await review(batch, 2, { external_reference: 'UNIQUE-NEW' });
    expect(batch.rows[0]?.duplicate_candidate).toBeNull();
    expect(batch.rows[0]?.findings.map((f) => f.code)).not.toContain('POSSIBLE_DUPLICATE');
  });

  it('matches reference-less rows by resolved customer, location and date', async () => {
    const batch = await mapRows([{ external_reference: '' }]);
    expect(batch.rows[0]?.duplicate_candidate).toMatchObject({
      existing_order_id: 'ORD-1001', match_basis: 'CUSTOMER_LOCATION_DATE',
    });
  });

  it('rechecks both rows after edits and exclusions', async () => {
    let batch = await mapRows([{}, { external_reference: 'TEST-IMPORT-B' }]);
    expect(batch.rows.map((r) => r.state)).toEqual(['READY', 'READY']);
    batch = await review(batch, 3, { external_reference: ' test-import-a ' });
    expect(batch.rows.map((r) => r.state)).toEqual(['NEEDS_REVIEW', 'NEEDS_REVIEW']);
    expect(batch.rows[0]?.duplicate_candidate).toMatchObject({ batch_row_number: 3, resolution: 'UNRESOLVED' });
    batch = await review(batch, 3, { external_reference: 'TEST-IMPORT-B' });
    expect(batch.rows.map((r) => r.state)).toEqual(['READY', 'READY']);
    expect(batch.rows[0]?.duplicate_candidate).toBeNull();
    batch = await review(batch, 3, { external_reference: 'TEST-IMPORT-A' });
    batch = await review(batch, 3, {}, 'EXCLUDE');
    expect(batch.rows[0]?.state).toBe('READY');
    expect(batch.rows[0]?.duplicate_candidate).toBeNull();
    expect(batch.rows[0]?.findings.map((f) => f.code)).not.toContain('POSSIBLE_DUPLICATE');
  });

  it('blocks unconfirmed batch matches and commits explicitly distinct pairs without false rechecks', async () => {
    let batch = await mapRows([{}, {}]);
    batch = await commit(batch);
    expect(batch.status).toBe('REVIEWING');
    expect(batch.rows.map((r) => r.state)).toEqual(['NEEDS_REVIEW', 'NEEDS_REVIEW']);
    expect(batch.rows.every((r) => !r.committed_order_id)).toBe(true);
    batch = await review(batch, 2, {}, 'CONFIRM_DISTINCT');
    batch = await review(batch, 3, {}, 'CONFIRM_DISTINCT');
    expect(batch.rows.map((r) => r.state)).toEqual(['READY', 'READY']);
    batch = await commit(batch);
    expect(batch.status).toBe('COMMITTED');
    expect(batch.rows.every((r) => Boolean(r.committed_order_id))).toBe(true);
    expect(batch.rows[1]?.duplicate_candidate).toMatchObject({ batch_row_number: 2, resolution: 'CONFIRMED_DISTINCT' });
    const orders = await apiRequest<Order[]>('GET', '/api/v1/orders');
    expect(orders.filter((o) => o.external_reference === base.external_reference)).toHaveLength(2);
    await commit(batch);
    const afterRetry = await apiRequest<Order[]>('GET', '/api/v1/orders');
    expect(afterRetry.filter((o) => o.external_reference === base.external_reference)).toHaveLength(2);
  });

  it('rechecks newly created external collisions immediately before commit', async () => {
    let batch = await mapRows([{}]);
    const other = await mapRows([{}]);
    await commit(other);
    batch = await commit(batch);
    expect(batch.status).toBe('REVIEWING');
    expect(batch.rows[0]?.state).toBe('NEEDS_REVIEW');
    expect(batch.rows[0]?.findings.map((f) => f.code)).toContain('POSSIBLE_DUPLICATE');
    expect(batch.rows[0]?.committed_order_id).toBeUndefined();
  });
});


describe('stage 1 audit regressions', () => {
  beforeEach(async () => {
    resetMockDb();
    setStoredToken(null);
    const login = await apiRequest<LoginResponse>('POST', '/api/v1/auth/login', {
      body: { email: 'admin.dispatch@nilefreight.example', password: 'orp-demo-password' },
    });
    setStoredToken(login.access_token);
  });

  const orderBody = {
    external_reference: 'AUDIT-ORDER',
    customer_id: 'cust-01',
    delivery_location_id: 'loc-01',
    source_depot_id: 'dep-01',
    requested_date: '2026-12-29',
    weight_kg: 100,
    volume_m3: 0.5,
    window_earliest_local: '2026-12-29T09:00',
    window_latest_local: '2026-12-29T17:00',
    utc_offset: null,
    window_type: 'HARD',
    max_allowed_lateness_seconds: null,
    uncapped_lateness: false,
    lateness_penalty_rate: null,
    service_duration_override_seconds: 600,
    compatibility_tags: [],
    assignment_mode: 'OPTIONAL',
  };
  const selection = {
    label: 'Audit regression',
    requested_date: '2026-12-29',
    order_ids: ['ORD-1001'],
    vehicle_ids: ['veh-01'],
    depot_ids: ['dep-01'],
    objective_policy_id: 'pol-distance-proxy',
    cost_basis: 'distance_proxy',
    solver_time_seconds: 10,
  };
  let requestNumber = 0;
  const createRun = (patch: Record<string, unknown> = {}) =>
    apiRequest<PlanningRun>('POST', '/api/v1/planning-runs', {
      idempotencyKey: 'audit-run-' + (++requestNumber), body: { ...selection, ...patch },
    });
  const completeRun = async (run: PlanningRun) => {
    await apiRequest('GET', '/api/v1/planning-runs/' + run.id);
    return apiRequest<PlanningRun>('GET', '/api/v1/planning-runs/' + run.id);
  };
  const versionPath = (run: PlanningRun, version = 1) =>
    '/api/v1/planning-runs/' + run.id + '/versions/' + version;

  it('rejects unselected depots and invalid selections before creating a run', async () => {
    for (const patch of [
      { depot_ids: ['dep-02'] }, { depot_ids: ['missing'] }, { depot_ids: [] },
      { order_ids: ['missing'] }, { order_ids: [] }, { order_ids: ['ORD-1001', 'ORD-1001'] },
      { vehicle_ids: ['missing'] }, { vehicle_ids: ['veh-01', 'veh-01'] },
    ]) {
      await expect(createRun(patch)).rejects.toMatchObject({ status: 422, code: 'VALIDATION_ERROR' });
    }
  });

  it('rejects approval before job completion', async () => {
    const run = await createRun();
    await expect(apiRequest('POST', versionPath(run) + '/approval', {
      body: { decision: 'APPROVED', note: 'Too early' },
    })).rejects.toMatchObject({ status: 409, code: 'JOB_NOT_COMPLETED' });
  });

  it('rejects nonexistent and invalid ambiguous manual times and negative quantities on create and edit', async () => {
    const invalid = [
      { window_earliest_local: '2026-04-24T00:30', window_latest_local: '2026-04-24T02:00', utc_offset: '+02:00' },
      { window_earliest_local: '2026-10-29T22:00', window_latest_local: '2026-10-29T23:30', utc_offset: '+05:00' },
      { weight_kg: -1 }, { volume_m3: -1 }, { service_duration_override_seconds: -1 },
      { window_type: 'SOFT', max_allowed_lateness_seconds: null, lateness_penalty_rate: 1 },
      { window_earliest_local: '2026-02-30T09:00' },
    ];
    const order = await apiRequest<Order>('POST', '/api/v1/orders', { body: orderBody });
    for (const patch of invalid) {
      await expect(apiRequest('POST', '/api/v1/orders', { body: { ...orderBody, ...patch } }))
        .rejects.toMatchObject({ status: 422 });
      await expect(apiRequest('PATCH', '/api/v1/orders/' + order.id, { body: patch }))
        .rejects.toMatchObject({ status: 422 });
    }
    const orders = await apiRequest<Order[]>('GET', '/api/v1/orders');
    expect(orders.find((o) => o.id === order.id)?.weight_kg).toBe(100);
  });

  it('cancels excluded duplicates and prevents planning them', async () => {
    const order = await apiRequest<Order>('POST', '/api/v1/orders', {
      body: { ...orderBody, external_reference: 'ERP-2026-8801' },
    });
    const excluded = await apiRequest<Order>('PATCH', '/api/v1/orders/' + order.id, {
      body: { duplicate_resolution: 'EXCLUDED_BY_USER', reason: 'Duplicate' },
    });
    expect(excluded.status).toBe('CANCELLED');
    await expect(createRun({ order_ids: [order.id] })).rejects.toMatchObject({ status: 422, code: 'VALIDATION_ERROR' });
  });

  it('requires a valid action and nonempty note for unassigned resolutions', async () => {
    const path = '/api/v1/planning-runs/run-partial-01/versions/2/unassigned-resolutions';
    for (const item of [
      { order_id: 'ORD-1006', action: 'defer', note: '  ' },
      { order_id: 'ORD-1006', action: 'unknown', note: 'Reason' },
      { order_id: 'ORD-1006', note: 'Reason' },
    ]) {
      await expect(apiRequest('POST', path, { body: { items: [item] } }))
        .rejects.toMatchObject({ status: 422, code: 'VALIDATION_ERROR' });
    }
  });

  it('reverifies edited versions before approval and reports failed verification honestly', async () => {
    const run = await completeRun(await createRun());
    await apiRequest('POST', versionPath(run) + '/edits', { body: { edit_note: 'First edit' } });
    const v3 = await apiRequest<PlanVersion>('POST', versionPath(run, 2) + '/edits', {
      body: { edit_note: 'Second edit' },
    });
    expect(v3.version_number).toBe(3);
    expect(v3.verification.state).toBe('PENDING');
    await expect(apiRequest('POST', versionPath(run, 3) + '/approval', {
      body: { decision: 'APPROVED' },
    })).rejects.toMatchObject({ status: 409, code: 'VERIFIER_FAILED' });
    await expect(apiRequest('GET', '/api/v1/plan-versions/' + v3.id + '/exports/pdf', { responseType: 'blob' }))
      .rejects.toMatchObject({ status: 409 });
    const verified = await apiRequest<PlanVersion>('POST', versionPath(run, 3) + '/verify');
    expect(verified.verification.state).toBe('PASSED');
    expect(verified.verification.checks.map((c) => c.code).sort()).toEqual(
      ['PARTITION', 'DEPOTS', 'CAPACITY', 'TIME_WINDOWS', 'OBJECTIVE'].sort()
    );
    const approved = await apiRequest<PlanVersion>('POST', versionPath(run, 3) + '/approval', {
      body: { decision: 'APPROVED' },
    });
    expect(approved.approval.state).toBe('APPROVED');
    await expect(apiRequest('GET', '/api/v1/plan-versions/' + v3.id + '/exports/pdf', { responseType: 'blob' }))
      .resolves.toBeInstanceOf(Blob);

    const late = await apiRequest<Order>('POST', '/api/v1/orders', { body: {
      ...orderBody, external_reference: 'AUDIT-LATE', requested_date: '2026-12-30',
      window_earliest_local: '2026-12-30T05:00', window_latest_local: '2026-12-30T06:00',
    } });
    const failed = await completeRun(await createRun({ order_ids: [late.id], requested_date: '2026-12-30' }));
    const terminalEvents = await apiRequest<Array<{ event_type: string }>>(
      'GET', '/api/v1/planning-runs/' + failed.id + '/events'
    );
    expect(terminalEvents.at(-1)?.event_type).toBe('VERIFICATION_FAILED');
    await apiRequest('POST', versionPath(failed) + '/edits', { body: { edit_note: 'Recheck' } });
    const failedVersion = await apiRequest<PlanVersion>('POST', versionPath(failed, 2) + '/verify');
    expect(failedVersion.verification.state).toBe('FAILED');
    expect(failedVersion.verification.checks.find((c) => c.code === 'TIME_WINDOWS')?.passed).toBe(false);
    await expect(apiRequest('POST', versionPath(failed, 2) + '/approval', {
      body: { decision: 'APPROVED' },
    })).rejects.toMatchObject({ status: 409, code: 'VERIFIER_FAILED' });
    const events = await apiRequest<Array<{ event_type: string }>>('GET', '/api/v1/planning-runs/' + failed.id + '/events');
    expect(events.some((e) => e.event_type === 'VERIFICATION_FAILED')).toBe(true);
  });

  it('recomputes edited routes after excluding an optional stop', async () => {
    const mandatory = await apiRequest<Order>('POST', '/api/v1/orders', { body: {
      ...orderBody, external_reference: 'AUDIT-MANDATORY', requested_date: '2026-12-30',
      window_earliest_local: '2026-12-30T09:00', window_latest_local: '2026-12-30T17:00',
      assignment_mode: 'MANDATORY',
    } });
    const optional = await apiRequest<Order>('POST', '/api/v1/orders', { body: {
      ...orderBody, external_reference: 'AUDIT-OPTIONAL', customer_id: 'cust-02',
      delivery_location_id: 'loc-03', requested_date: '2026-12-30',
      window_earliest_local: '2026-12-30T09:00', window_latest_local: '2026-12-30T17:00',
    } });
    const run = await completeRun(await createRun({
      requested_date: '2026-12-30', order_ids: [mandatory.id, optional.id],
    }));
    const before = await apiRequest<PlanVersion>('GET', versionPath(run));
    expect(before.routes.flatMap((r) => r.stops)).toHaveLength(2);
    const edited = await apiRequest<PlanVersion>('POST', versionPath(run) + '/edits', {
      body: { edit_note: 'Exclude optional stop', excluded_order_ids: [optional.id] },
    });
    expect(edited.verification.state).toBe('PENDING');
    const verified = await apiRequest<PlanVersion>('POST', versionPath(run, 2) + '/verify');
    expect(verified.verification.state).toBe('PASSED');
    expect(verified.routes.flatMap((r) => r.stops).map((s) => s.order_id)).toEqual([mandatory.id]);
    expect(verified.routes[0]!.total_distance_m).toBeLessThan(before.routes[0]!.total_distance_m);
    await expect(apiRequest('POST', versionPath(run, 2) + '/approval', {
      body: { decision: 'APPROVED' },
    })).resolves.toMatchObject({ approval: { state: 'APPROVED' } });
  });

  it('applies the scenario objective policy basis and rejects unknown policies', async () => {
    const parent = await completeRun(await createRun());
    const parentVersion = await apiRequest<PlanVersion>('GET', versionPath(parent));
    const child = await apiRequest<PlanningRun>('POST', versionPath(parent) + '/scenarios', {
      idempotencyKey: 'audit-time-policy', body: {
        scenario_label: 'Time objective', parent_plan_version_id: parentVersion.id,
        objective_policy_override: 'pol-time-proxy',
      },
    });
    expect(child.objective_policy_id).toBe('pol-time-proxy');
    expect(child.cost_basis).toBe('time_proxy');
    const version = await apiRequest<PlanVersion>('GET', versionPath(child));
    expect(version.verification.state).toBe('PASSED');
    expect(version.verification.objective_solver).toBeCloseTo(
      version.kpis.total_duration_seconds + version.kpis.total_lateness_penalty, 6
    );
    expect(version.verification.objective_solver).not.toBe(parentVersion.verification.objective_solver);
    await expect(apiRequest('POST', versionPath(parent) + '/scenarios', {
      idempotencyKey: 'audit-unknown-policy', body: {
        scenario_label: 'Unknown', parent_plan_version_id: parentVersion.id,
        objective_policy_override: 'pol-unknown',
      },
    })).rejects.toMatchObject({ status: 422, code: 'VALIDATION_ERROR' });
  });

  it('validates scenario lineage and isolates service duration overrides', async () => {
    const run = await completeRun(await createRun());
    const parentId = run.versions[0]!.id;
    await expect(apiRequest('POST', versionPath(run) + '/scenarios', {
      idempotencyKey: 'audit-bad-parent', body: { scenario_label: 'Bad', parent_plan_version_id: 'pv-partial-v2' },
    })).rejects.toMatchObject({ status: 409, code: 'PARENT_VERSION_MISMATCH' });
    const before = await apiRequest<Order[]>('GET', '/api/v1/orders');
    const child = await apiRequest<PlanningRun>('POST', versionPath(run) + '/scenarios', {
      idempotencyKey: 'audit-scenario', body: {
        scenario_label: 'Longer service', parent_plan_version_id: parentId,
        service_duration_overrides: { 'ORD-1001': 1234 },
      },
    });
    const childVersion = await apiRequest<PlanVersion>('GET', versionPath(child));
    expect(childVersion.routes.flatMap((r) => r.stops).find((stop) => stop.order_id === 'ORD-1001')?.service_seconds).toBe(1234);
    const after = await apiRequest<Order[]>('GET', '/api/v1/orders');
    expect(after.find((o) => o.id === 'ORD-1001')).toEqual(before.find((o) => o.id === 'ORD-1001'));
  });

  it('ignores inactive volume and defaults daily availability to true', async () => {
    await apiRequest('PATCH', '/api/v1/company/settings', { body: { active_dimensions: ['weight'] } });
    await apiRequest('PATCH', '/api/v1/vehicles/veh-01', { body: { max_volume_m3: 0 } });
    const override = await apiRequest<{ available: boolean }>('POST', '/api/v1/vehicles/veh-01/daily-overrides', {
      body: { service_date: '2026-12-29', max_route_duration_override_seconds: 36000 },
    });
    expect(override.available).toBe(true);
    const run = await createRun();
    const version = await apiRequest<PlanVersion>('GET', versionPath(run));
    expect(version.routes.flatMap((r) => r.stops).some((s) => s.order_id === 'ORD-1001')).toBe(true);
    expect(version.verification.checks.find((c) => c.code === 'CAPACITY')?.passed).toBe(true);
  });

  it('uses configured vehicle rates for currency cost independently of objective', async () => {
    await apiRequest('PATCH', '/api/v1/vehicles/veh-01', {
      body: { fixed_cost_minor: 1200, variable_cost_per_km_minor: 50 },
    });
    const run = await createRun({ cost_basis: 'configured_rates' });
    const version = await apiRequest<PlanVersion>('GET', versionPath(run));
    const route = version.routes[0]!;
    expect(route.estimated_cost_minor).toBe(1200 + Math.round(route.total_distance_m / 1000 * 50) + route.total_lateness_penalty);
    expect(version.verification.checks.find((c) => c.code === 'OBJECTIVE')?.passed).toBe(true);
  });

  it('rejects invalid vehicle bounds and depot coordinates', async () => {
    for (const patch of [{ max_weight_kg: -1 }, { max_volume_m3: -1 }, { max_route_duration_seconds: 0 },
      { fixed_cost_minor: -1 }, { variable_cost_per_km_minor: -1 }]) {
      await expect(apiRequest('PATCH', '/api/v1/vehicles/veh-01', { body: patch }))
        .rejects.toMatchObject({ status: 422, code: 'VALIDATION_ERROR' });
    }
    await expect(apiRequest('POST', '/api/v1/vehicles/veh-01/daily-overrides', {
      body: { service_date: '2026-12-29', max_route_duration_override_seconds: 0 },
    })).rejects.toMatchObject({ status: 422, code: 'VALIDATION_ERROR' });
    await expect(apiRequest('PATCH', '/api/v1/depots/dep-01', { body: { latitude: 91 } }))
      .rejects.toMatchObject({ status: 422, code: 'VALIDATION_ERROR' });
  });
  it('locks mandatory snapshot stops even after the live order changes', async () => {
    const run = await completeRun(await createRun());
    const approved = await apiRequest<PlanVersion>('POST', versionPath(run) + '/approval', {
      body: { decision: 'APPROVED' },
    });
    await apiRequest('PATCH', '/api/v1/orders/ORD-1001', { body: { assignment_mode: 'OPTIONAL' } });
    await expect(apiRequest('POST', versionPath(run) + '/edits', {
      body: { edit_note: 'Try excluding', excluded_order_ids: ['ORD-1001'] },
    })).rejects.toMatchObject({ status: 409, code: 'MANDATORY_ORDER_EXCLUSION_BLOCKED' });
    const unchanged = await apiRequest<PlanVersion>('GET', versionPath(run));
    expect(unchanged).toEqual(approved);
    const unchangedRun = await apiRequest<PlanningRun>('GET', '/api/v1/planning-runs/' + run.id);
    expect(unchangedRun.latest_version_number).toBe(1);
  });

  it('does not revive an excluded stop in a scenario based on an edited version', async () => {
    const optional = await apiRequest<Order>('POST', '/api/v1/orders', { body: {
      ...orderBody, external_reference: 'AUDIT-SCENARIO-OPTIONAL', customer_id: 'cust-02',
      delivery_location_id: 'loc-03', requested_date: '2026-12-30',
      window_earliest_local: '2026-12-30T09:00', window_latest_local: '2026-12-30T17:00',
    } });
    const run = await completeRun(await createRun({ order_ids: ['ORD-1001', optional.id] }));
    const edited = await apiRequest<PlanVersion>('POST', versionPath(run) + '/edits', {
      body: { edit_note: 'Exclude optional', excluded_order_ids: [optional.id] },
    });
    expect(edited.unassigned_orders.find((o) => o.order_id === optional.id)?.resolution?.action).toBe('exclude');
    const child = await apiRequest<PlanningRun>('POST', versionPath(run, 2) + '/scenarios', {
      idempotencyKey: 'audit-no-revival', body: { scenario_label: 'From v2', parent_plan_version_id: edited.id },
    });
    expect(child.selected_order_ids).toEqual(['ORD-1001']);
    const childVersion = await apiRequest<PlanVersion>('GET', versionPath(child));
    expect(childVersion.routes.flatMap((r) => r.stops).some((s) => s.order_id === optional.id)).toBe(false);
  });

  it('replays each objective basis independently using duration, distance, penalties and rates', async () => {
    await apiRequest('PATCH', '/api/v1/vehicles/veh-01', {
      body: { fixed_cost_minor: 1500, variable_cost_per_km_minor: 37 },
    });
    const order = await apiRequest<Order>('POST', '/api/v1/orders', { body: {
      ...orderBody, external_reference: 'AUDIT-OBJECTIVE', requested_date: '2026-12-30',
      window_earliest_local: '2026-12-30T06:00', window_latest_local: '2026-12-30T06:30',
      window_type: 'SOFT', uncapped_lateness: true, lateness_penalty_rate: 3,
    } });
    const values: number[] = [];
    for (const basis of ['distance_proxy', 'time_proxy', 'weighted_proxy', 'configured_rates'] as const) {
      const run = await createRun({ order_ids: [order.id], requested_date: '2026-12-30', cost_basis: basis });
      const version = await apiRequest<PlanVersion>('GET', versionPath(run));
      const k = version.kpis;
      const expected = basis === 'distance_proxy' ? k.total_distance_m + k.total_lateness_penalty :
        basis === 'time_proxy' ? k.total_duration_seconds + k.total_lateness_penalty :
        basis === 'weighted_proxy' ? k.total_distance_m + k.total_duration_seconds + k.total_lateness_penalty :
        1500 + Math.round(k.total_distance_m / 1000 * 37) + k.total_lateness_penalty;
      expect(k.total_lateness_penalty).toBeGreaterThan(0);
      expect(version.verification.state).toBe('PASSED');
      expect(version.verification.objective_solver).toBeCloseTo(expected, 6);
      expect(version.verification.objective_recomputed).toBeCloseTo(expected, 6);
      expect(recomputeObjectiveFromInputs(version.routes, undefined, basis)).toBeCloseTo(expected, 6);
      values.push(expected);
    }
    expect(new Set(values).size).toBe(4);
  });

  it('rejects edits to superseded versions without changing the latest version', async () => {
    const run = await completeRun(await createRun());
    const v2 = await apiRequest<PlanVersion>('POST', versionPath(run) + '/edits', { body: { edit_note: 'New version' } });
    await expect(apiRequest('POST', versionPath(run) + '/edits', { body: { edit_note: 'Stale edit' } }))
      .rejects.toMatchObject({ status: 409, code: 'VERSION_SUPERSEDED' });
    expect(await apiRequest<PlanVersion>('GET', versionPath(run, 2))).toEqual(v2);
    const latest = await apiRequest<PlanningRun>('GET', '/api/v1/planning-runs/' + run.id);
    expect(latest.latest_version_number).toBe(2);
  });


  it('keeps unassigned resolutions immutable for unfinished, superseded and approved versions', async () => {
    const queued = await createRun();
    const body = { items: [{ order_id: 'ORD-1006', action: 'defer', note: 'Next day' }] };
    await expect(apiRequest('POST', versionPath(queued) + '/unassigned-resolutions', { body }))
      .rejects.toMatchObject({ status: 409, code: 'JOB_NOT_COMPLETED' });
    const path = '/api/v1/planning-runs/run-partial-01/versions/';
    const before = await apiRequest<PlanningRun>('GET', '/api/v1/planning-runs/run-partial-01');
    await expect(apiRequest('POST', path + '1/unassigned-resolutions', { body }))
      .rejects.toMatchObject({ status: 409, code: 'VERSION_SUPERSEDED' });
    const after = await apiRequest<PlanningRun>('GET', '/api/v1/planning-runs/run-partial-01');
    expect(after.unresolved_unassigned_count).toBe(before.unresolved_unassigned_count);
    await apiRequest('POST', path + '2/unassigned-resolutions', { body });
    const approved = await apiRequest<PlanVersion>('POST', path + '2/approval', { body: { decision: 'APPROVED' } });
    await expect(apiRequest('POST', path + '2/unassigned-resolutions', { body }))
      .rejects.toMatchObject({ status: 409, code: 'VERSION_ALREADY_APPROVED' });
    expect(await apiRequest<PlanVersion>('GET', path + '2')).toEqual(approved);
  });

  it('requires plain request bodies for vehicle mutations', async () => {
    for (const [method, path] of [
      ['POST', '/api/v1/vehicles'],
      ['POST', '/api/v1/vehicles/veh-01/daily-overrides'],
      ['PATCH', '/api/v1/vehicles/veh-01'],
    ] as const) {
      for (const body of [undefined, null, [], 'invalid']) {
        await expect(apiRequest(method, path, { body }))
          .rejects.toMatchObject({ status: 422, code: 'VALIDATION_ERROR', message: 'Request body is required.' });
      }
    }
    for (const [method, path] of [
      ['POST', '/api/v1/vehicles/missing/daily-overrides'],
      ['PATCH', '/api/v1/vehicles/missing'],
    ] as const) {
      await expect(apiRequest(method, path, { body: null }))
        .rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
    }
  });

  it('requires existing vehicle depots and validates daily override targets and content', async () => {
    for (const depot_id of [undefined, '', 'missing']) {
      await expect(apiRequest('POST', '/api/v1/vehicles', { body: { name: 'Test', depot_id } }))
        .rejects.toMatchObject({ status: 422, code: 'VALIDATION_ERROR' });
    }
    for (const depot_id of ['', 'missing', null]) {
      await expect(apiRequest('PATCH', '/api/v1/vehicles/veh-01', { body: { depot_id } }))
        .rejects.toMatchObject({ status: 422, code: 'VALIDATION_ERROR' });
    }
    await expect(apiRequest('POST', '/api/v1/vehicles/missing/daily-overrides', {
      body: { service_date: '2026-12-29', available: false },
    })).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
    for (const available of [undefined, true]) {
      await expect(apiRequest('POST', '/api/v1/vehicles/veh-01/daily-overrides', {
        body: { service_date: '2026-12-29', available },
      })).rejects.toMatchObject({ status: 422, code: 'VALIDATION_ERROR' });
    }
  });

  it('keeps cancelled duplicates and unconfirmed locations out of READY', async () => {
    const duplicate = await apiRequest<Order>('POST', '/api/v1/orders', {
      body: { ...orderBody, external_reference: 'ERP-2026-8801' },
    });
    const cancelled = await apiRequest<Order>('PATCH', '/api/v1/orders/' + duplicate.id, {
      body: { duplicate_resolution: 'EXCLUDED_BY_USER' },
    });
    expect(cancelled.status).toBe('CANCELLED');
    expect(cancelled.review_state).toBe('NEEDS_REVIEW');
    const unconfirmed = await apiRequest<Order>('POST', '/api/v1/orders', {
      body: { ...orderBody, external_reference: 'ERP-2026-8801', customer_id: 'cust-02',
        delivery_location_id: 'loc-06', source_depot_id: 'dep-02' },
    });
    const distinct = await apiRequest<Order>('PATCH', '/api/v1/orders/' + unconfirmed.id, {
      body: { duplicate_resolution: 'CONFIRMED_DISTINCT' },
    });
    expect(distinct.review_state).toBe('NEEDS_REVIEW');
    expect(distinct.duplicate_candidates[0]?.resolution).toBe('CONFIRMED_DISTINCT');
  });

  it('rejects edits while the planning job is incomplete', async () => {
    const run = await createRun();
    await expect(apiRequest('POST', versionPath(run) + '/edits', { body: { edit_note: 'Too early' } }))
      .rejects.toMatchObject({ status: 409, code: 'JOB_NOT_COMPLETED' });
    const unchanged = await apiRequest<PlanningRun>('GET', '/api/v1/planning-runs/' + run.id);
    expect(unchanged.latest_version_number).toBe(1);
  });


  it('validates all regular and override windows and fails corrupted shifts', async () => {
    for (const window of [
      { start_hhmm: 'bad', end_hhmm: '23:59' },
      { start_hhmm: '18:00', end_hhmm: '08:00' },
      { start_hhmm: '08:00', end_hhmm: '08:00' },
    ]) {
      for (const [method, path, body] of [
        ['POST', '/api/v1/depots', { latitude: 30, longitude: 31, operating_window: window }],
        ['PATCH', '/api/v1/depots/dep-01', { operating_window: window }],
        ['POST', '/api/v1/vehicles', { depot_id: 'dep-01', work_window: window }],
        ['PATCH', '/api/v1/vehicles/veh-01', { work_window: window }],
        ['POST', '/api/v1/vehicles/veh-01/daily-overrides', { service_date: '2026-12-29', work_window_override: window }],
      ] as const) {
        await expect(apiRequest(method, path, { body })).rejects.toMatchObject({ status: 422, code: 'VALIDATION_ERROR' });
      }
      const run = await completeRun(await createRun());
      await expect(apiRequest('POST', versionPath(run) + '/scenarios', { idempotencyKey: 'invalid-window-' + window.start_hhmm,
        body: { scenario_label: 'Invalid shift', parent_plan_version_id: run.versions[0]!.id,
          vehicle_daily_overrides: { 'veh-01': { work_window_override: window } } } }))
        .rejects.toMatchObject({ status: 422, code: 'VALIDATION_ERROR' });
    }
    expect(() => resolveLocalToUtcIso('bad', 'Africa/Cairo')).toThrow(RangeError);
    const vehicle = INITIAL_VEHICLES.find((v) => v.id === 'veh-01')!;
    const original = vehicle.work_window;
    const daily = INITIAL_OVERRIDES.find((o) => o.vehicle_id === vehicle.id && o.service_date === '2026-12-29')!;
    const originalDailyWindow = daily.work_window_override;
    try {
      daily.work_window_override = null;
      vehicle.work_window = { start_hhmm: 'bad', end_hhmm: '18:00' };
      resetMockDb();
      const run = await completeRun(await createRun());
      const version = await apiRequest<PlanVersion>('GET', versionPath(run));
      expect(version.verification.state).toBe('FAILED');
      expect(version.verification.checks.find((c) => c.code === 'TIME_WINDOWS')?.passed).toBe(false);
      await apiRequest('POST', '/api/v1/planning-runs/run-partial-01/versions/2/edits', { body: { edit_note: 'Replay' } });
      const replay = await apiRequest<PlanVersion>('POST', '/api/v1/planning-runs/run-partial-01/versions/3/verify');
      expect(replay.verification.checks.find((c) => c.code === 'TIME_WINDOWS')?.passed).toBe(false);
    } finally {
      vehicle.work_window = original;
      daily.work_window_override = originalDailyWindow;
      resetMockDb();
    }
  });

  it('omits previously excluded orders from scenarios and protects mandatory orders', async () => {
    const run = await completeRun(await createRun());
    const path = versionPath(run);
    await expect(apiRequest('POST', path + '/scenarios', { idempotencyKey: 'mandatory-scenario',
      body: { scenario_label: 'Invalid', parent_plan_version_id: run.versions[0]!.id, excluded_order_ids: ['ORD-1001'] } }))
      .rejects.toMatchObject({ status: 409, code: 'MANDATORY_ORDER' });
    const parent = await apiRequest<PlanVersion>('POST', '/api/v1/planning-runs/run-partial-01/versions/2/unassigned-resolutions', {
      body: { items: [{ order_id: 'ORD-1006', action: 'exclude', note: 'Exclude from this plan' }] },
    });
    const child = await apiRequest<PlanningRun>('POST', '/api/v1/planning-runs/run-partial-01/versions/2/scenarios', {
      idempotencyKey: 'exclude-resolved', body: { scenario_label: 'After exclusion', parent_plan_version_id: parent.id },
    });
    expect(child.selected_order_ids).not.toContain('ORD-1006');
  });

  it('preserves location customer relationships in edits and planning', async () => {
    await expect(apiRequest('PATCH', '/api/v1/locations/loc-01', { body: { customer_id: 'cust-02' } }))
      .rejects.toMatchObject({ status: 409, code: 'LOCATION_IN_USE' });
    await expect(apiRequest('POST', '/api/v1/locations', { body: { customer_id: 'missing', latitude: 30, longitude: 31 } }))
      .rejects.toMatchObject({ status: 422, code: 'VALIDATION_ERROR' });
    const location = INITIAL_LOCATIONS.find((l) => l.id === 'loc-01')!;
    const original = location.customer_id;
    try {
      location.customer_id = 'cust-02';
      resetMockDb();
      await expect(createRun()).rejects.toMatchObject({ status: 422, code: 'VALIDATION_ERROR' });
      await apiRequest('POST', '/api/v1/planning-runs/run-partial-01/versions/2/edits', { body: { edit_note: 'Replay' } });
      const replay = await apiRequest<PlanVersion>('POST', '/api/v1/planning-runs/run-partial-01/versions/3/verify');
      expect(replay.verification.checks.find((c) => c.code === 'PARTITION')?.passed).toBe(false);
    } finally {
      location.customer_id = original;
      resetMockDb();
    }
  });

  it('rejects null bodies on mutating routes while retaining lookup and job conflicts', async () => {
    for (const [method, path] of [
      ['POST', '/api/v1/locations'], ['POST', '/api/v1/orders'], ['PATCH', '/api/v1/orders/ORD-1001'],
      ['POST', '/api/v1/imports'], ['POST', '/api/v1/planning-runs'],
      ['POST', '/api/v1/planning-runs/run-partial-01/versions/2/edits'],
      ['POST', '/api/v1/planning-runs/run-partial-01/versions/2/unassigned-resolutions'],
    ] as const) {
      await expect(apiRequest(method, path, { body: null, idempotencyKey: 'null-' + path }))
        .rejects.toMatchObject({ status: 422, code: 'VALIDATION_ERROR' });
    }
  });


  it('inherits an unavailable vehicle when only its duration is overridden', async () => {
    const parent = await completeRun(await createRun({
      order_ids: ['ORD-1001', 'ORD-1004'], vehicle_ids: ['veh-01', 'veh-04'], depot_ids: ['dep-01', 'dep-02'],
    }));
    const path = versionPath(parent) + '/scenarios';
    const body = { scenario_label: 'Duration only', parent_plan_version_id: parent.versions[0]!.id };
    const child = await apiRequest<PlanningRun>('POST', path, {
      idempotencyKey: 'inherit-availability', body: { ...body,
        vehicle_daily_overrides: { 'veh-04': { max_route_duration_override_seconds: 30000 } } },
    });
    const version = await apiRequest<PlanVersion>('GET', versionPath(child));
    expect(version.routes.some((route) => route.vehicle_id === 'veh-04')).toBe(false);
    expect(version.unassigned_orders.some((order) => order.order_id === 'ORD-1004')).toBe(true);
    const enabled = await apiRequest<PlanningRun>('POST', path, {
      idempotencyKey: 'explicit-availability', body: { ...body,
        vehicle_daily_overrides: { 'veh-04': { available: true, max_route_duration_override_seconds: 30000 } } },
    });
    const enabledVersion = await apiRequest<PlanVersion>('GET', versionPath(enabled));
    expect(enabledVersion.routes.some((route) => route.vehicle_id === 'veh-04')).toBe(true);
  });

  it('rejects invalid timezones without changing company settings', async () => {
    const before = await apiRequest<{ timezone: string }>('GET', '/api/v1/company/settings');
    for (const timezone of ['Not/AZone', '', null, 42]) {
      await expect(apiRequest('PATCH', '/api/v1/company/settings', { body: { timezone } }))
        .rejects.toMatchObject({ status: 422, code: 'VALIDATION_ERROR', message: 'Invalid IANA timezone.' });
    }
    const after = await apiRequest<{ timezone: string }>('GET', '/api/v1/company/settings');
    expect(after.timezone).toBe(before.timezone);
  });

  it('rejects non-object scenario vehicle overrides', async () => {
    const parent = await completeRun(await createRun());
    for (const vehicle_daily_overrides of [null, [], { 'veh-01': null }, { 'veh-01': [] }, { 'veh-01': 'bad' }]) {
      await expect(apiRequest('POST', versionPath(parent) + '/scenarios', {
        idempotencyKey: 'invalid-override-' + JSON.stringify(vehicle_daily_overrides),
        body: { scenario_label: 'Invalid', parent_plan_version_id: parent.versions[0]!.id, vehicle_daily_overrides },
      })).rejects.toMatchObject({ status: 422, code: 'VALIDATION_ERROR' });
    }
  });

  it('checks customer existence before rejecting reassignment of an in-use location', async () => {
    const path = '/api/v1/locations/loc-01';
    await expect(apiRequest('PATCH', path, { body: { customer_id: 'missing' } }))
      .rejects.toMatchObject({ status: 422, code: 'VALIDATION_ERROR' });
    await expect(apiRequest('PATCH', path, { body: { customer_id: 'cust-02' } }))
      .rejects.toMatchObject({ status: 409, code: 'LOCATION_IN_USE' });
  });

});
