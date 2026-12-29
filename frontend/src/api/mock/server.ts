import { createMockError } from '../errors';
import { isValidLatLon, resolveLocalToUtcIso } from '../../utils/format';
import type {
  ApprovalDecisionPayload,
  Company,
  CreateImportPayload,
  CreateMembershipPayload,
  CreateOrderPayload,
  CreatePlanningRunPayload,
  CreateScenarioPayload,
  CreateVehicleDailyOverridePayload,
  Customer,
  Depot,
  EditPlanVersionPayload,
  ExportFormat,
  ImportBatch,
  ImportMappingTemplate,
  ImportRow,
  Location,
  LoginPayload,
  LoginResponse,
  Membership,
  MeResponse,
  Order,
  OrderRevision,
  PlanningRun,
  PlanningRunEvent,
  PlanRoute,
  PlanVersion,
  PlanVersionHistoryEvent,
  ReviewImportRowPayload,
  RunComparison,
  UnassignedOrder,
  UnassignedResolutionPayload,
  UpdateCompanySettingsPayload,
  UpdateMembershipPayload,
  Vehicle,
  VehicleDailyOverride,
} from '../types';
import {
  DEMO_USERS,
  INITIAL_COMPANY,
  INITIAL_CUSTOMERS,
  INITIAL_DEPOTS,
  INITIAL_IMPORTS,
  INITIAL_LOCATIONS,
  INITIAL_MEMBERSHIPS,
  INITIAL_ORDER_REVISIONS,
  INITIAL_ORDERS,
  INITIAL_OVERRIDES,
  INITIAL_PLAN_VERSIONS,
  INITIAL_PLANNING_RUNS,
  INITIAL_RUN_EVENTS,
  INITIAL_TEMPLATES,
  INITIAL_VEHICLES,
  INITIAL_VERSION_HISTORY,
} from './fixtures';

const TOKEN_PREFIX = 'mock-tok:';

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

function nowIso(): string {
  return new Date().toISOString();
}

function shortId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 8)}`;
}

function recomputeCounts(rows: ImportRow[]) {
  return rows.reduce(
    (acc, r) => {
      if (r.excluded) acc.excluded += 1;
      else if (r.state === 'READY') acc.ready += 1;
      else if (r.state === 'NEEDS_REVIEW') acc.needs_review += 1;
      else acc.blocked += 1;
      return acc;
    },
    { ready: 0, needs_review: 0, blocked: 0, excluded: 0 }
  );
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(',')}}`;
}

function hashPayload(method: string, path: string, body: unknown): string {
  return `${method}:${path}:${stableStringify(body)}`;
}

class MockDatabase {
  company: Company = clone(INITIAL_COMPANY);
  memberships: Membership[] = clone(INITIAL_MEMBERSHIPS);
  templates: ImportMappingTemplate[] = clone(INITIAL_TEMPLATES);
  depots: Depot[] = clone(INITIAL_DEPOTS);
  customers: Customer[] = clone(INITIAL_CUSTOMERS);
  locations: Location[] = clone(INITIAL_LOCATIONS);
  vehicles: Vehicle[] = clone(INITIAL_VEHICLES);
  overrides: VehicleDailyOverride[] = clone(INITIAL_OVERRIDES);
  orders: Order[] = clone(INITIAL_ORDERS);
  orderRevisions: Record<string, OrderRevision[]> = clone(INITIAL_ORDER_REVISIONS);
  imports: ImportBatch[] = clone(INITIAL_IMPORTS);
  runs: PlanningRun[] = clone(INITIAL_PLANNING_RUNS);
  versions: Record<string, PlanVersion> = clone(INITIAL_PLAN_VERSIONS);
  runEvents: Record<string, PlanningRunEvent[]> = clone(INITIAL_RUN_EVENTS);
  versionHistory: Record<string, PlanVersionHistoryEvent[]> = clone(INITIAL_VERSION_HISTORY);
  passwords: Record<string, string> = Object.fromEntries(DEMO_USERS.map((u) => [u.email, u.password]));
  idempotencyCache: Map<string, { payloadHash: string; response: PlanningRun }> = new Map();
  pollSteps: Map<string, number> = new Map();

  reset() {
    this.company = clone(INITIAL_COMPANY);
    this.memberships = clone(INITIAL_MEMBERSHIPS);
    this.templates = clone(INITIAL_TEMPLATES);
    this.depots = clone(INITIAL_DEPOTS);
    this.customers = clone(INITIAL_CUSTOMERS);
    this.locations = clone(INITIAL_LOCATIONS);
    this.vehicles = clone(INITIAL_VEHICLES);
    this.overrides = clone(INITIAL_OVERRIDES);
    this.orders = clone(INITIAL_ORDERS);
    this.orderRevisions = clone(INITIAL_ORDER_REVISIONS);
    this.imports = clone(INITIAL_IMPORTS);
    this.runs = clone(INITIAL_PLANNING_RUNS);
    this.versions = clone(INITIAL_PLAN_VERSIONS);
    this.runEvents = clone(INITIAL_RUN_EVENTS);
    this.versionHistory = clone(INITIAL_VERSION_HISTORY);
    this.passwords = Object.fromEntries(DEMO_USERS.map((u) => [u.email, u.password]));
    this.idempotencyCache.clear();
    this.pollSteps.clear();
  }
}

const db = new MockDatabase();

export function resetMockDb() {
  db.reset();
}

function resolveActor(token: string | null): Membership {
  if (!token) throw createMockError(401, 'UNAUTHORIZED', 'Authentication required.');
  const membershipId = token.startsWith(TOKEN_PREFIX) ? token.slice(TOKEN_PREFIX.length) : '';
  const mem = db.memberships.find((m) => m.id === membershipId && m.active);
  if (!mem) throw createMockError(401, 'UNAUTHORIZED', 'Session expired or user inactive.');
  return mem;
}

function requireAdmin(actor: Membership) {
  if (!actor.roles.includes('COMPANY_ADMIN')) {
    throw createMockError(
      403,
      'FORBIDDEN',
      'This operation requires COMPANY_ADMIN role (enforced server-side).'
    );
  }
}

function buildMe(mem: Membership): MeResponse {
  return {
    user: {
      id: mem.user_id,
      email: mem.email,
      full_name: mem.full_name,
      locale: db.company.default_locale,
      active: mem.active,
    },
    company_id: mem.company_id,
    roles: [...mem.roles],
  };
}

function findDuplicateOrders(
  externalRef: string | null,
  customerId: string,
  locationId: string,
  requestedDate: string,
  excludeId?: string
) {
  const openOrders = db.orders.filter(
    (o) =>
      o.id !== excludeId &&
      (o.status === 'OPEN' || o.status === 'IN_PROGRESS' || o.status === 'PLANNED')
  );
  const normRef = externalRef?.trim().toLowerCase() || null;
  if (normRef) {
    const match = openOrders.find((o) => o.external_reference?.trim().toLowerCase() === normRef);
    if (match) {
      return [
        {
          existing_order_id: match.id,
          existing_external_reference: match.external_reference,
          existing_status: match.status,
          existing_requested_date: match.requested_date,
          match_basis: 'EXTERNAL_REFERENCE' as const,
          resolution: 'UNRESOLVED' as const,
        },
      ];
    }
    return [];
  }
  const match = openOrders.find(
    (o) =>
      o.customer_id === customerId &&
      o.delivery_location_id === locationId &&
      o.requested_date === requestedDate
  );
  if (match) {
    return [
      {
        existing_order_id: match.id,
        existing_external_reference: match.external_reference,
        existing_status: match.status,
        existing_requested_date: match.requested_date,
        match_basis: 'CUSTOMER_LOCATION_DATE' as const,
        resolution: 'UNRESOLVED' as const,
      },
    ];
  }
  return [];
}

function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 1.28);
}

function buildSyntheticPlan(
  runId: string,
  versionId: string,
  payload: CreatePlanningRunPayload,
  actorName: string,
  parentLabel?: string
): { version: PlanVersion; run: PlanningRun } {
  const selectedOrders = payload.order_ids
    .map((id) => db.orders.find((o) => o.id === id))
    .filter((o): o is Order => Boolean(o));

  // Resolve daily overrides per vehicle (available=false explicitly excludes with no fallback!)
  const resolvedVehicles = payload.vehicle_ids
    .map((id) => db.vehicles.find((v) => v.id === id))
    .filter((v): v is Vehicle => Boolean(v && v.active))
    .map((v) => {
      const ov = db.overrides.find(
        (o) => o.vehicle_id === v.id && o.service_date === payload.requested_date
      );
      if (ov && !ov.available) return null;
      return {
        vehicle: v,
        workWindow: ov?.work_window_override ?? v.work_window,
        maxDuration: ov?.max_route_duration_override_seconds ?? v.max_route_duration_seconds,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const routes: PlanRoute[] = [];
  const unassigned: PlanVersion['unassigned_orders'] = [];
  const assignedByVehicle = new Map<string, Order[]>();

  for (const order of selectedOrders) {
    const compat = resolvedVehicles.filter(
      (rv) =>
        rv.vehicle.depot_id === order.source_depot_id &&
        order.compatibility_tags.every((tag) => rv.vehicle.compatibility_tags.includes(tag))
    );
    const chosen = compat.find((rv) => {
      const existing = assignedByVehicle.get(rv.vehicle.id) ?? [];
      const curW = existing.reduce((s, o) => s + (o.weight_kg ?? 0), 0);
      const curV = existing.reduce((s, o) => s + (o.volume_m3 ?? 0), 0);
      const fitW =
        rv.vehicle.max_weight_kg === null ||
        curW + (order.weight_kg ?? 0) <= rv.vehicle.max_weight_kg;
      const fitV =
        rv.vehicle.max_volume_m3 === null ||
        curV + (order.volume_m3 ?? 0) <= rv.vehicle.max_volume_m3;
      return fitW && fitV;
    });

    if (chosen) {
      const arr = assignedByVehicle.get(chosen.vehicle.id) ?? [];
      arr.push(order);
      assignedByVehicle.set(chosen.vehicle.id, arr);
    } else {
      unassigned.push({
        order_id: order.id,
        order_reference: order.external_reference,
        customer_name: order.customer_name,
        location_label: order.delivery_location_label,
        latitude: db.locations.find((l) => l.id === order.delivery_location_id)?.latitude ?? 30.05,
        longitude: db.locations.find((l) => l.id === order.delivery_location_id)?.longitude ?? 31.25,
        source_depot_reference: order.source_depot_reference,
        assignment_mode: order.assignment_mode,
        weight_kg: order.weight_kg,
        volume_m3: order.volume_m3,
        window_type: order.window_type,
        reason_code:
          compat.length === 0 ? 'NO_COMPATIBLE_VEHICLE' : 'FAILED_INSERTION_INTO_CURRENT_ROUTES',
        evidence:
          compat.length === 0
            ? `No available vehicle assigned to depot ${order.source_depot_reference} matches compatibility tags [${order.compatibility_tags.join(', ')}].`
            : `Inserting ${order.id} exceeded remaining capacity in currently available routes from ${order.source_depot_reference}.`,
        counterfactual_performed: true,
        counterfactual_scope:
          compat.length === 0 ? 'PRECHECK_GLOBAL' : 'LOCAL_TO_RETURNED_ROUTES',
        resolution: null,
      });
    }
  }

  let totalDist = 0;
  let totalDur = 0;
  let totalLate = 0;
  let totalPenalty = 0;

  for (const rv of resolvedVehicles) {
    const orders = assignedByVehicle.get(rv.vehicle.id) ?? [];
    if (orders.length === 0) continue;
    const depot = db.depots.find((d) => d.id === rv.vehicle.depot_id);
    if (!depot) continue;

    let prevLat = depot.latitude;
    let prevLon = depot.longitude;
    let curEpoch = new Date(`${payload.requested_date}T06:00:00Z`).getTime();
    let cumW = 0;
    let cumV = 0;
    let rtDist = 0;
    let rtDrive = 0;
    let rtWait = 0;
    let rtService = 0;
    let rtLate = 0;
    let rtPenalty = 0;

    const stops = orders.map((o, idx) => {
      const loc = db.locations.find((l) => l.id === o.delivery_location_id);
      const lat = loc?.latitude ?? depot.latitude + 0.02 * (idx + 1);
      const lon = loc?.longitude ?? depot.longitude + 0.02 * (idx + 1);
      const distM = haversineMeters(prevLat, prevLon, lat, lon);
      const travelSec = Math.max(300, Math.round(distM / 11.5));
      curEpoch += travelSec * 1000;
      const arrivalIso = new Date(curEpoch).toISOString();
      const earliestMs = new Date(o.window_earliest_utc).getTime();
      const latestMs = new Date(o.window_latest_utc).getTime();
      let waitSec = 0;
      if (curEpoch < earliestMs) {
        waitSec = Math.round((earliestMs - curEpoch) / 1000);
        curEpoch = earliestMs;
      }
      const startIso = new Date(curEpoch).toISOString();
      const latenessSec =
        o.window_type === 'SOFT' && curEpoch > latestMs
          ? Math.round((curEpoch - latestMs) / 1000)
          : 0;
      const penalty = latenessSec * (o.lateness_penalty_rate ?? 0);
      const svcSec = o.service_duration_override_seconds ?? db.company.default_service_duration_seconds;
      curEpoch += svcSec * 1000;
      const departIso = new Date(curEpoch).toISOString();
      cumW += o.weight_kg ?? 0;
      cumV += o.volume_m3 ?? 0;
      rtDist += distM;
      rtDrive += travelSec;
      rtWait += waitSec;
      rtService += svcSec;
      rtLate += latenessSec;
      rtPenalty += penalty;
      prevLat = lat;
      prevLon = lon;

      return {
        stop_sequence: idx + 1,
        order_id: o.id,
        order_reference: o.external_reference,
        customer_name: o.customer_name,
        location_label: o.delivery_location_label,
        latitude: lat,
        longitude: lon,
        arrival_utc: arrivalIso,
        service_start_utc: startIso,
        departure_utc: departIso,
        wait_seconds: waitSec,
        service_seconds: svcSec,
        travel_seconds_from_prev: travelSec,
        distance_m_from_prev: distM,
        cumulative_weight_kg: Number(cumW.toFixed(2)),
        cumulative_volume_m3: Number(cumV.toFixed(3)),
        window_type: o.window_type,
        window_earliest_utc: o.window_earliest_utc,
        window_latest_utc: o.window_latest_utc,
        lateness_seconds: latenessSec,
        lateness_penalty: penalty,
        assignment_mode: o.assignment_mode,
      };
    });

    const retDist = haversineMeters(prevLat, prevLon, depot.latitude, depot.longitude);
    const retSec = Math.max(300, Math.round(retDist / 11.5));
    rtDist += retDist;
    rtDrive += retSec;
    const rtDur = rtDrive + rtWait + rtService;
    const returnIso = new Date(curEpoch + retSec * 1000).toISOString();

    totalDist += rtDist;
    totalDur += rtDur;
    totalLate += rtLate;
    totalPenalty += rtPenalty;

    routes.push({
      id: shortId('rt'),
      vehicle_id: rv.vehicle.id,
      vehicle_reference: rv.vehicle.reference,
      vehicle_name: rv.vehicle.name,
      depot_id: depot.id,
      depot_reference: depot.reference,
      depot_latitude: depot.latitude,
      depot_longitude: depot.longitude,
      depot_departure_utc: new Date(`${payload.requested_date}T06:00:00Z`).toISOString(),
      depot_return_utc: returnIso,
      return_travel_seconds: retSec,
      return_distance_m: retDist,
      total_drive_seconds: rtDrive,
      total_wait_seconds: rtWait,
      total_service_seconds: rtService,
      total_duration_seconds: rtDur,
      total_distance_m: rtDist,
      peak_weight_kg: Number(cumW.toFixed(2)),
      peak_volume_m3: Number(cumV.toFixed(3)),
      max_weight_kg: rv.vehicle.max_weight_kg,
      max_volume_m3: rv.vehicle.max_volume_m3,
      max_route_duration_seconds: rv.maxDuration,
      total_lateness_seconds: rtLate,
      total_lateness_penalty: rtPenalty,
      estimated_cost_minor: rtDist + rtPenalty,
      stops,
    });
  }

  const outcome =
    routes.length === 0 && unassigned.length > 0
      ? 'INFEASIBLE'
      : unassigned.length > 0
        ? 'PARTIAL'
        : 'FEASIBLE';

  const objectiveValue = totalDist + totalPenalty;
  const now = nowIso();
  const kpis = {
    selected_order_count: selectedOrders.length,
    served_count: selectedOrders.length - unassigned.length,
    unassigned_count: unassigned.length,
    vehicles_used: routes.length,
    total_distance_m: totalDist,
    total_duration_seconds: totalDur,
    total_lateness_seconds: totalLate,
    total_lateness_penalty: totalPenalty,
    estimated_cost_minor: routes.length > 0 ? objectiveValue : null,
    cost_basis: payload.cost_basis,
    currency: payload.cost_basis === 'configured_rates' ? db.company.currency : null,
  };

  const version: PlanVersion = {
    id: versionId,
    run_id: runId,
    version_number: 1,
    created_at: now,
    created_by: actorName,
    edit_note: parentLabel ? `Cloned what-if scenario from ${parentLabel}` : null,
    solver: {
      outcome,
      candidate_found: routes.length > 0,
      optimality_proven: false,
      adapter: 'ortools (mock-contract)',
      version: '9.15.6755',
      native_status: outcome === 'INFEASIBLE' ? 'ROUTING_FAIL' : 'ROUTING_SUCCESS',
      time_limit_seconds: payload.solver_time_seconds,
      elapsed_seconds: 1.4,
    },
    verification:
      outcome === 'INFEASIBLE'
        ? {
            state: 'NOT_RUN',
            checks: [],
            objective_solver: null,
            objective_recomputed: null,
            objective_difference: null,
            failure_summary: null,
          }
        : {
            state: 'PASSED',
            checks: [
              { code: 'PARTITION', label: 'Partition completeness (assigned ∪ unassigned = selected)', passed: true, detail: `${kpis.served_count} assigned + ${kpis.unassigned_count} unassigned = ${kpis.selected_order_count} selected.` },
              { code: 'DEPOTS', label: 'Fixed source depot integrity', passed: true, detail: 'Every route preserves fixed source depot.' },
              { code: 'CAPACITY', label: 'Active capacity dimensions (kg & m³)', passed: true, detail: 'All vehicle peaks within active limits.' },
              { code: 'TIME_WINDOWS', label: 'HARD/SOFT windows & shift bounds', passed: true, detail: `Total SOFT lateness: ${totalLate} s.` },
              { code: 'OBJECTIVE', label: 'Independent objective recomputation', passed: true, detail: `Solver ${objectiveValue} vs recomputed ${objectiveValue} (delta = 0).` },
            ],
            objective_solver: objectiveValue,
            objective_recomputed: objectiveValue,
            objective_difference: 0,
            failure_summary: null,
          },
    approval: {
      state: outcome === 'INFEASIBLE' ? 'NOT_REQUIRED' : 'PENDING_REVIEW',
      approver: null,
      decided_at: null,
      note: null,
      plan_version_id: versionId,
      superseded_by_version_id: null,
    },
    routes,
    unassigned_orders: unassigned,
    kpis,
    provenance: {
      snapshot_hash: `sha256:${Math.random().toString(16).slice(2).padEnd(32, '0').slice(0, 32)}`,
      matrix_hash: 'sha256:mock-haversine-deterministic-001',
      matrix_provider: 'mock-haversine (demo only — not production ETA)',
      matrix_profile: 'synthetic-1.28x',
      matrix_version: 'mock-v1',
      objective_policy: payload.objective_policy_id,
      cost_basis: payload.cost_basis,
      schema_version: '1',
    },
    deterministic_summary: `Mock contract run (${outcome}): served ${kpis.served_count}/${kpis.selected_order_count} orders across ${kpis.vehicles_used} vehicle(s). Total distance ${(totalDist / 1000).toFixed(2)} km. Optimality not proven.`,
    ai_narrative_draft: null,
  };

  const run: PlanningRun = {
    id: runId,
    label: payload.label,
    requested_date: payload.requested_date,
    idempotency_key: shortId('idem'),
    parent_run_id: null,
    parent_plan_version_id: null,
    scenario_label: null,
    requested_by: actorName,
    created_at: now,
    job: {
      status: 'COMPLETED',
      failed_stage: null,
      error_code: null,
      error_message: null,
      stage_timings: [
        { stage: 'QUEUED', started_at: now, ended_at: now, duration_seconds: 0.2 },
        { stage: 'VALIDATING', started_at: now, ended_at: now, duration_seconds: 0.1 },
        { stage: 'MATRIX', started_at: now, ended_at: now, duration_seconds: 0.4 },
        { stage: 'SOLVING', started_at: now, ended_at: now, duration_seconds: 1.4 },
        { stage: 'VERIFYING', started_at: now, ended_at: now, duration_seconds: 0.2 },
        { stage: 'EXPLAINING', started_at: now, ended_at: now, duration_seconds: 0.1 },
      ],
    },
    selected_order_ids: [...payload.order_ids],
    selected_vehicle_ids: [...payload.vehicle_ids],
    selected_depot_ids: [...payload.depot_ids],
    objective_policy_id: payload.objective_policy_id,
    cost_basis: payload.cost_basis,
    solver_time_seconds: payload.solver_time_seconds,
    latest_version_number: 1,
    versions: [
      {
        id: versionId,
        version_number: 1,
        solver_outcome: version.solver.outcome,
        verification_state: version.verification.state,
        approval_state: version.approval.state,
        created_at: now,
      },
    ],
    summary_kpis: kpis,
    unresolved_unassigned_count: unassigned.length,
    latest_solver_outcome: version.solver.outcome,
    latest_verification_state: version.verification.state,
    latest_approval_state: version.approval.state,
  };

  return { version, run };
}

function delay(): Promise<void> {
  return new Promise((r) => setTimeout(r, 40));
}

export async function handleMockRequest<T>(
  method: string,
  path: string,
  options: {
    body?: unknown;
    token: string | null;
    idempotencyKey?: string;
    query?: URLSearchParams;
  }
): Promise<T> {
  await delay();
  const m = method.toUpperCase();
  const cleanPath = path.replace(/^\/api\/v1/, '').split('?')[0] ?? path;

  // ── Auth ──
  if (m === 'POST' && cleanPath === '/auth/login') {
    const payload = options.body as LoginPayload;
    const email = payload?.email?.trim().toLowerCase();
    const expected = db.passwords[email];
    const mem = db.memberships.find((x) => x.email.toLowerCase() === email && x.active);
    if (!expected || expected !== payload.password || !mem) {
      throw createMockError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
    }
    const resp: LoginResponse = {
      access_token: `${TOKEN_PREFIX}${mem.id}`,
      token_type: 'bearer',
      me: buildMe(mem),
    };
    return clone(resp) as T;
  }

  if (m === 'POST' && cleanPath === '/auth/logout') {
    return { ok: true } as T;
  }

  // All remaining routes require authenticated membership
  const actor = resolveActor(options.token);

  if (m === 'GET' && cleanPath === '/me') {
    return clone(buildMe(actor)) as T;
  }

  if (m === 'GET' && cleanPath === '/companies/current') {
    return clone(db.company) as T;
  }

  // ── Company Settings / Memberships / Templates ──
  if (m === 'GET' && cleanPath === '/company/settings') {
    return clone(db.company) as T;
  }
  if (m === 'PATCH' && cleanPath === '/company/settings') {
    requireAdmin(actor);
    const patch = options.body as UpdateCompanySettingsPayload;
    if (patch.active_dimensions && patch.active_dimensions.length === 0) {
      throw createMockError(422, 'VALIDATION_ERROR', 'At least one capacity dimension must remain active.');
    }
    db.company = {
      ...db.company,
      ...patch,
      updated_at: nowIso(),
    };
    return clone(db.company) as T;
  }

  if (m === 'GET' && cleanPath === '/company/memberships') {
    return clone(db.memberships) as T;
  }
  if (m === 'POST' && cleanPath === '/company/memberships') {
    requireAdmin(actor);
    const p = options.body as CreateMembershipPayload;
    if (!p.email || !p.full_name || p.roles.length === 0 || !p.temporary_password) {
      throw createMockError(422, 'VALIDATION_ERROR', 'Email, name, at least one role, and temporary password are required.');
    }
    if (db.memberships.some((x) => x.email.toLowerCase() === p.email.toLowerCase())) {
      throw createMockError(409, 'CONFLICT', 'A user with this email already exists in this company.');
    }
    const now = nowIso();
    const mem: Membership = {
      id: shortId('mem'),
      company_id: db.company.id,
      user_id: shortId('usr'),
      email: p.email.trim().toLowerCase(),
      full_name: p.full_name.trim(),
      roles: [...p.roles],
      active: true,
      created_at: now,
      updated_at: now,
      password_reset_at: now,
    };
    db.memberships.push(mem);
    db.passwords[mem.email] = p.temporary_password;
    return clone(mem) as T;
  }
  const memMatch = cleanPath.match(/^\/company\/memberships\/([^/]+)$/);
  if (m === 'PATCH' && memMatch) {
    requireAdmin(actor);
    const mem = db.memberships.find((x) => x.id === memMatch[1]);
    if (!mem) throw createMockError(404, 'NOT_FOUND', 'Membership not found.');
    const p = options.body as UpdateMembershipPayload;
    if (p.full_name !== undefined) mem.full_name = p.full_name;
    if (p.roles !== undefined && p.roles.length > 0) mem.roles = [...p.roles];
    if (p.active !== undefined) mem.active = p.active;
    if (p.reset_password) {
      db.passwords[mem.email] = p.reset_password;
      mem.password_reset_at = nowIso();
    }
    mem.updated_at = nowIso();
    return clone(mem) as T;
  }

  if (m === 'GET' && cleanPath === '/company/import-mappings') {
    return clone(db.templates) as T;
  }
  if (m === 'POST' && cleanPath === '/company/import-mappings') {
    requireAdmin(actor);
    const p = options.body as Omit<ImportMappingTemplate, 'id' | 'updated_at' | 'updated_by'>;
    const tpl: ImportMappingTemplate = {
      ...p,
      id: shortId('tpl'),
      updated_at: nowIso(),
      updated_by: actor.full_name,
    };
    db.templates.push(tpl);
    return clone(tpl) as T;
  }
  const tplMatch = cleanPath.match(/^\/company\/import-mappings\/([^/]+)$/);
  if (m === 'PATCH' && tplMatch) {
    requireAdmin(actor);
    const tpl = db.templates.find((x) => x.id === tplMatch[1]);
    if (!tpl) throw createMockError(404, 'NOT_FOUND', 'Mapping template not found.');
    Object.assign(tpl, options.body, { updated_at: nowIso(), updated_by: actor.full_name });
    return clone(tpl) as T;
  }

  // ── Customers & Locations ──
  if (m === 'GET' && cleanPath === '/customers') {
    return clone(db.customers) as T;
  }
  if (m === 'POST' && cleanPath === '/customers') {
    const p = options.body as Partial<Customer>;
    if (!p.display_name?.trim()) {
      throw createMockError(422, 'VALIDATION_ERROR', 'Customer display_name is required.');
    }
    const now = nowIso();
    const cust: Customer = {
      id: shortId('cust'),
      external_reference: p.external_reference?.trim() || null,
      display_name: p.display_name.trim(),
      phone: p.phone?.trim() || null,
      source: 'MANUAL',
      created_at: now,
      updated_at: now,
    };
    db.customers.unshift(cust);
    return clone(cust) as T;
  }
  const custMatch = cleanPath.match(/^\/customers\/([^/]+)$/);
  if (m === 'PATCH' && custMatch) {
    const cust = db.customers.find((c) => c.id === custMatch[1]);
    if (!cust) throw createMockError(404, 'NOT_FOUND', 'Customer not found.');
    Object.assign(cust, options.body, { updated_at: nowIso() });
    return clone(cust) as T;
  }

  if (m === 'GET' && cleanPath === '/locations') {
    const enriched = db.locations.map((l) => ({
      ...l,
      customer_name: db.customers.find((c) => c.id === l.customer_id)?.display_name ?? l.customer_id,
    }));
    return clone(enriched) as T;
  }
  if (m === 'POST' && cleanPath === '/locations') {
    const p = options.body as Partial<Location>;
    if (p.latitude === undefined || p.longitude === undefined || !isValidLatLon(p.latitude, p.longitude)) {
      throw createMockError(422, 'VALIDATION_ERROR', 'Coordinates must be finite WGS84 decimal degrees.');
    }
    const now = nowIso();
    const loc: Location = {
      id: shortId('loc'),
      customer_id: p.customer_id ?? '',
      label: p.label?.trim() || 'New Location',
      address: p.address?.trim() || null,
      latitude: Number(p.latitude),
      longitude: Number(p.longitude),
      review_state: p.review_state ?? 'CONFIRMED',
      source: 'MANUAL',
      confirmed_by: p.review_state === 'NEEDS_REVIEW' ? null : actor.full_name,
      confirmed_at: p.review_state === 'NEEDS_REVIEW' ? null : now,
      created_at: now,
      updated_at: now,
    };
    db.locations.unshift(loc);
    return clone({
      ...loc,
      customer_name: db.customers.find((c) => c.id === loc.customer_id)?.display_name ?? loc.customer_id,
    }) as T;
  }
  const locMatch = cleanPath.match(/^\/locations\/([^/]+)$/);
  if (m === 'PATCH' && locMatch) {
    const loc = db.locations.find((l) => l.id === locMatch[1]);
    if (!loc) throw createMockError(404, 'NOT_FOUND', 'Location not found.');
    const p = options.body as Partial<Location>;
    if (
      (p.latitude !== undefined || p.longitude !== undefined) &&
      !isValidLatLon(p.latitude ?? loc.latitude, p.longitude ?? loc.longitude)
    ) {
      throw createMockError(422, 'VALIDATION_ERROR', 'Coordinates must be finite WGS84 decimal degrees.');
    }
    Object.assign(loc, p, { updated_at: nowIso() });
    if (p.review_state === 'CONFIRMED') {
      loc.confirmed_by = actor.full_name;
      loc.confirmed_at = nowIso();
    }
    return clone({
      ...loc,
      customer_name: db.customers.find((c) => c.id === loc.customer_id)?.display_name ?? loc.customer_id,
    }) as T;
  }

  // ── Depots & Vehicles & Daily Overrides ──
  if (m === 'GET' && cleanPath === '/depots') {
    return clone(db.depots) as T;
  }
  if (m === 'POST' && cleanPath === '/depots') {
    const p = options.body as Partial<Depot>;
    if (!isValidLatLon(Number(p.latitude), Number(p.longitude))) {
      throw createMockError(422, 'VALIDATION_ERROR', 'Depot coordinates must be finite WGS84 numbers.');
    }
    const now = nowIso();
    const dep: Depot = {
      id: shortId('dep'),
      reference: p.reference?.trim() || shortId('DEP').toUpperCase(),
      name: p.name?.trim() || 'New Depot',
      latitude: Number(p.latitude),
      longitude: Number(p.longitude),
      operating_window: p.operating_window ?? { start_hhmm: '07:00', end_hhmm: '20:00' },
      address: p.address?.trim() || null,
      source: 'MANUAL',
      active: p.active ?? true,
      created_at: now,
      updated_at: now,
    };
    db.depots.push(dep);
    return clone(dep) as T;
  }
  const depMatch = cleanPath.match(/^\/depots\/([^/]+)$/);
  if (m === 'PATCH' && depMatch) {
    const dep = db.depots.find((d) => d.id === depMatch[1]);
    if (!dep) throw createMockError(404, 'NOT_FOUND', 'Depot not found.');
    Object.assign(dep, options.body, { updated_at: nowIso() });
    return clone(dep) as T;
  }

  if (m === 'GET' && cleanPath === '/vehicles') {
    return clone(db.vehicles) as T;
  }
  if (m === 'POST' && cleanPath === '/vehicles') {
    const p = options.body as Partial<Vehicle>;
    const now = nowIso();
    const v: Vehicle = {
      id: shortId('veh'),
      reference: p.reference?.trim() || shortId('V').toUpperCase(),
      name: p.name?.trim() || 'New Vehicle',
      depot_id: p.depot_id ?? db.depots[0]?.id ?? '',
      max_weight_kg: p.max_weight_kg ?? null,
      max_volume_m3: p.max_volume_m3 ?? null,
      work_window: p.work_window ?? { start_hhmm: '08:00', end_hhmm: '18:00' },
      max_route_duration_seconds: p.max_route_duration_seconds ?? 28800,
      fixed_cost_minor: p.fixed_cost_minor ?? null,
      variable_cost_per_km_minor: p.variable_cost_per_km_minor ?? null,
      compatibility_tags: p.compatibility_tags ?? ['standard'],
      active: p.active ?? true,
      created_at: now,
      updated_at: now,
    };
    db.vehicles.push(v);
    return clone(v) as T;
  }
  const ovListMatch = cleanPath.match(/^\/vehicles\/([^/]+)\/daily-overrides$/);
  if (m === 'GET' && ovListMatch) {
    const vid = ovListMatch[1];
    return clone(db.overrides.filter((o) => o.vehicle_id === vid)) as T;
  }
  if (m === 'POST' && ovListMatch) {
    const vid = ovListMatch[1]!;
    const p = options.body as CreateVehicleDailyOverridePayload;
    if (
      p.available &&
      p.work_window_override === null &&
      p.max_route_duration_override_seconds === null
    ) {
      throw createMockError(
        422,
        'VALIDATION_ERROR',
        'Supply at least one override: available=false, work_window_override, or max_route_duration_override_seconds.'
      );
    }
    const existingIdx = db.overrides.findIndex(
      (o) => o.vehicle_id === vid && o.service_date === p.service_date
    );
    const record: VehicleDailyOverride = {
      id: existingIdx >= 0 ? db.overrides[existingIdx]!.id : shortId('ovr'),
      vehicle_id: vid,
      service_date: p.service_date,
      available: p.available,
      work_window_override: p.work_window_override,
      max_route_duration_override_seconds: p.max_route_duration_override_seconds,
      note: p.note ?? null,
      actor: actor.full_name,
      updated_at: nowIso(),
    };
    if (existingIdx >= 0) db.overrides[existingIdx] = record;
    else db.overrides.unshift(record);
    return clone(record) as T;
  }
  const vehMatch = cleanPath.match(/^\/vehicles\/([^/]+)$/);
  if (m === 'PATCH' && vehMatch) {
    const v = db.vehicles.find((x) => x.id === vehMatch[1]);
    if (!v) throw createMockError(404, 'NOT_FOUND', 'Vehicle not found.');
    Object.assign(v, options.body, { updated_at: nowIso() });
    return clone(v) as T;
  }

  // ── Orders & Order Revisions ──
  if (m === 'GET' && cleanPath === '/orders') {
    return clone(db.orders) as T;
  }
  const ordHistMatch = cleanPath.match(/^\/orders\/([^/]+)\/history$/);
  if (m === 'GET' && ordHistMatch) {
    return clone(db.orderRevisions[ordHistMatch[1]!] ?? []) as T;
  }
  if (m === 'POST' && cleanPath === '/orders') {
    const p = options.body as CreateOrderPayload;
    if (!p.window_type) {
      throw createMockError(422, 'VALIDATION_ERROR', 'Explicit window_type (HARD or SOFT) is required.');
    }
    const startResolved = resolveLocalToUtcIso(p.window_earliest_local, db.company.timezone, p.utc_offset);
    const endResolved = resolveLocalToUtcIso(p.window_latest_local, db.company.timezone, p.utc_offset);
    const worstDst = startResolved.dstStatus !== 'CLEAR' ? startResolved.dstStatus : endResolved.dstStatus;
    if (worstDst !== 'CLEAR' && !p.utc_offset) {
      throw createMockError(422, 'DST_REVIEW_REQUIRED', 'Ambiguous/non-existent DST local time requires explicit UTC offset.');
    }
    const cust = db.customers.find((c) => c.id === p.customer_id);
    const loc = db.locations.find((l) => l.id === p.delivery_location_id);
    const dep = db.depots.find((d) => d.id === p.source_depot_id);
    if (!cust || !loc || !dep) {
      throw createMockError(422, 'VALIDATION_ERROR', 'Valid customer, delivery location, and fixed source depot are required.');
    }
    const offset = startResolved.dstStatus !== 'CLEAR' ? startResolved.offset : endResolved.offset;
    const dups = findDuplicateOrders(p.external_reference ?? null, p.customer_id, p.delivery_location_id, p.requested_date);
    const now = nowIso();
    const id = `ORD-${1009 + db.orders.length}`;
    const order: Order = {
      id,
      external_reference: p.external_reference?.trim() || null,
      customer_id: cust.id,
      customer_name: cust.display_name,
      delivery_location_id: loc.id,
      delivery_location_label: loc.label,
      source_depot_id: dep.id,
      source_depot_reference: dep.reference,
      requested_date: p.requested_date,
      weight_kg: p.weight_kg,
      volume_m3: p.volume_m3,
      window_earliest_local: p.window_earliest_local,
      window_latest_local: p.window_latest_local,
      window_earliest_utc: startResolved.utcIso,
      window_latest_utc: endResolved.utcIso,
      dst_status: worstDst,
      utc_offset: offset,
      window_type: p.window_type,
      max_allowed_lateness_seconds: p.window_type === 'SOFT' && !p.uncapped_lateness ? p.max_allowed_lateness_seconds : null,
      uncapped_lateness: p.window_type === 'SOFT' ? p.uncapped_lateness : false,
      lateness_penalty_rate: p.window_type === 'SOFT' ? p.lateness_penalty_rate : null,
      service_duration_override_seconds: p.service_duration_override_seconds,
      compatibility_tags: p.compatibility_tags ?? [],
      assignment_mode: p.assignment_mode,
      status: 'OPEN',
      review_state: dups.length > 0 || loc.review_state === 'NEEDS_REVIEW' ? 'NEEDS_REVIEW' : 'READY',
      source: 'MANUAL',
      duplicate_candidates: dups,
      created_at: now,
      updated_at: now,
    };
    db.orders.unshift(order);
    db.orderRevisions[id] = [
      {
        id: shortId('rev'),
        order_id: id,
        field: 'order_created',
        original_value: null,
        accepted_value: `${p.weight_kg ?? '—'} kg / ${p.volume_m3 ?? '—'} m³ / ${p.window_type}`,
        unit: 'canonical',
        source: 'MANUAL',
        actor: actor.full_name,
        reason: p.reason || 'Manual order creation',
        created_at: now,
      },
    ];
    return clone(order) as T;
  }
  const ordMatch = cleanPath.match(/^\/orders\/([^/]+)$/);
  if (m === 'PATCH' && ordMatch) {
    const order = db.orders.find((o) => o.id === ordMatch[1]);
    if (!order) throw createMockError(404, 'NOT_FOUND', 'Order not found.');
    const p = options.body as Partial<CreateOrderPayload> & { duplicate_resolution?: 'CONFIRMED_DISTINCT' | 'EXCLUDED_BY_USER' };
    const now = nowIso();
    const revs = db.orderRevisions[order.id] ?? [];
    const reasonText = p.reason?.trim() || 'Manual order update';

    const recordChange = (
      field: string,
      prevVal: string | number | boolean | null,
      nextVal: string | number | boolean | null,
      unit: string | null = null
    ) => {
      if (prevVal === nextVal) return;
      revs.unshift({
        id: shortId('rev'),
        order_id: order.id,
        field,
        original_value: prevVal === null || prevVal === undefined ? null : String(prevVal),
        accepted_value: nextVal === null || nextVal === undefined ? null : String(nextVal),
        unit,
        source: 'MANUAL',
        actor: actor.full_name,
        reason: reasonText,
        created_at: now,
      });
    };

    if (p.duplicate_resolution && order.duplicate_candidates.length > 0) {
      order.duplicate_candidates = order.duplicate_candidates.map((dc) => ({
        ...dc,
        resolution: p.duplicate_resolution!,
      }));
      order.review_state = 'READY';
      revs.unshift({
        id: shortId('rev'),
        order_id: order.id,
        field: 'duplicate_resolution',
        original_value: 'UNRESOLVED',
        accepted_value: p.duplicate_resolution,
        unit: null,
        source: 'MANUAL',
        actor: actor.full_name,
        reason: p.reason || 'Dispatcher reviewed duplicate candidate',
        created_at: now,
      });
    }

    const nextEarliest = p.window_earliest_local ?? order.window_earliest_local;
    const nextLatest = p.window_latest_local ?? order.window_latest_local;
    const explicitOffsetArg = p.utc_offset !== undefined && p.utc_offset !== null && p.utc_offset !== '' ? p.utc_offset : null;
    const startResolved = resolveLocalToUtcIso(nextEarliest, db.company.timezone, explicitOffsetArg);
    const endResolved = resolveLocalToUtcIso(nextLatest, db.company.timezone, explicitOffsetArg);
    const nextDst = startResolved.dstStatus !== 'CLEAR' ? startResolved.dstStatus : endResolved.dstStatus;
    if (nextEarliest > nextLatest) {
      throw createMockError(422, 'VALIDATION_ERROR', 'Earliest window time must be less than or equal to latest window time.');
    }
    if (
      (p.window_earliest_local !== undefined || p.window_latest_local !== undefined || explicitOffsetArg !== null) &&
      nextDst !== 'CLEAR' &&
      !explicitOffsetArg
    ) {
      throw createMockError(422, 'DST_REVIEW_REQUIRED', 'Ambiguous/non-existent DST local time requires explicit UTC offset.');
    }

    if (p.weight_kg !== undefined && p.weight_kg !== order.weight_kg) {
      recordChange('weight_kg', order.weight_kg, p.weight_kg, 'kg');
      order.weight_kg = p.weight_kg;
    }
    if (p.volume_m3 !== undefined && p.volume_m3 !== order.volume_m3) {
      recordChange('volume_m3', order.volume_m3, p.volume_m3, 'm³');
      order.volume_m3 = p.volume_m3;
    }
    if (p.window_earliest_local !== undefined && p.window_earliest_local !== order.window_earliest_local) {
      recordChange('window_earliest_local', order.window_earliest_local, p.window_earliest_local, 'local');
      order.window_earliest_local = p.window_earliest_local;
    }
    if (p.window_latest_local !== undefined && p.window_latest_local !== order.window_latest_local) {
      recordChange('window_latest_local', order.window_latest_local, p.window_latest_local, 'local');
      order.window_latest_local = p.window_latest_local;
    }
    if (p.window_earliest_local !== undefined || p.window_latest_local !== undefined || explicitOffsetArg !== null) {
      const resolvedOffset =
        explicitOffsetArg ??
        (startResolved.dstStatus !== 'CLEAR' ? startResolved.offset : endResolved.offset);
      if (resolvedOffset !== order.utc_offset) {
        recordChange('utc_offset', order.utc_offset, resolvedOffset, 'offset');
        order.utc_offset = resolvedOffset;
      }
      order.dst_status = nextDst;
      order.window_earliest_utc = startResolved.utcIso;
      order.window_latest_utc = endResolved.utcIso;
    }
    if (p.window_type !== undefined && p.window_type !== order.window_type) {
      recordChange('window_type', order.window_type, p.window_type, null);
      order.window_type = p.window_type;
    }
    if (p.assignment_mode !== undefined && p.assignment_mode !== order.assignment_mode) {
      recordChange('assignment_mode', order.assignment_mode, p.assignment_mode, null);
      order.assignment_mode = p.assignment_mode;
    }
    if (p.max_allowed_lateness_seconds !== undefined && p.max_allowed_lateness_seconds !== order.max_allowed_lateness_seconds) {
      recordChange('max_allowed_lateness_seconds', order.max_allowed_lateness_seconds, p.max_allowed_lateness_seconds, 's');
      order.max_allowed_lateness_seconds = p.max_allowed_lateness_seconds;
    }
    if (p.uncapped_lateness !== undefined && p.uncapped_lateness !== order.uncapped_lateness) {
      recordChange('uncapped_lateness', order.uncapped_lateness, p.uncapped_lateness, null);
      order.uncapped_lateness = p.uncapped_lateness;
    }
    if (p.lateness_penalty_rate !== undefined && p.lateness_penalty_rate !== order.lateness_penalty_rate) {
      recordChange('lateness_penalty_rate', order.lateness_penalty_rate, p.lateness_penalty_rate, 'pts/s');
      order.lateness_penalty_rate = p.lateness_penalty_rate;
    }
    if (p.service_duration_override_seconds !== undefined && p.service_duration_override_seconds !== order.service_duration_override_seconds) {
      recordChange('service_duration_override_seconds', order.service_duration_override_seconds, p.service_duration_override_seconds, 's');
      order.service_duration_override_seconds = p.service_duration_override_seconds;
    }
    order.updated_at = now;
    db.orderRevisions[order.id] = revs;
    return clone(order) as T;
  }

  // ── Imports ──
  if (m === 'GET' && cleanPath === '/imports') {
    return clone(db.imports) as T;
  }
  const impDetailMatch = cleanPath.match(/^\/imports\/([^/]+)$/);
  if (m === 'GET' && impDetailMatch) {
    const b = db.imports.find((x) => x.id === impDetailMatch[1]);
    if (!b) throw createMockError(404, 'NOT_FOUND', 'Import batch not found.');
    return clone(b) as T;
  }
  if (m === 'POST' && cleanPath === '/imports') {
    const p = options.body as CreateImportPayload;
    const now = nowIso();
    const tpl = p.mapping_template_id
      ? db.templates.find((t) => t.id === p.mapping_template_id) ?? null
      : null;
    const mismatch = tpl
      ? tpl.expected_headers.some((h) => !p.headers.includes(h))
      : false;
    const columnMap = tpl ? { ...tpl.column_map } : {};
    const rows: ImportRow[] = p.raw_rows.map((cells, idx) => ({
      row_number: idx + 2,
      sheet: p.selected_sheet,
      file_name: p.file_name,
      original_cells: { ...cells },
      accepted_values: { ...cells },
      state: 'NEEDS_REVIEW',
      findings: [],
      duplicate_candidate: null,
      reviewed_by: null,
      reviewed_at: null,
      review_reason: null,
      excluded: false,
    }));
    const batch: ImportBatch = {
      id: shortId('imp'),
      entity_type: p.entity_type,
      file_name: p.file_name,
      file_checksum: `sha256:${Math.random().toString(16).slice(2).padEnd(32, 'a').slice(0, 32)}`,
      sheet_names: p.sheet_names,
      selected_sheet: p.selected_sheet,
      headers: p.headers,
      mapping_template_id: tpl?.id ?? null,
      mapping_template_mismatch: mismatch,
      column_map: columnMap,
      ai_draft_used: false,
      status: 'MAPPING',
      counts: recomputeCounts(rows),
      rows,
      uploaded_by: actor.full_name,
      uploaded_at: now,
      committed_at: null,
    };
    db.imports.unshift(batch);
    return clone(batch) as T;
  }
  const impMapMatch = cleanPath.match(/^\/imports\/([^/]+)\/mapping$/);
  if (m === 'PATCH' && impMapMatch) {
    const batch = db.imports.find((x) => x.id === impMapMatch[1]);
    if (!batch) throw createMockError(404, 'NOT_FOUND', 'Import batch not found.');
    const p = options.body as { column_map: Record<string, string>; save_as_template?: string };
    batch.column_map = { ...p.column_map };
    batch.mapping_template_mismatch = false;
    batch.status = 'REVIEWING';

    // Validate rows deterministically against mapped fields
    batch.rows = batch.rows.map((row) => {
      const accepted: Record<string, string | number | boolean | null> = {};
      const findings: ImportRow['findings'] = [];
      for (const [target, srcHeader] of Object.entries(batch.column_map)) {
        if (!srcHeader) continue;
        accepted[target] = row.original_cells[srcHeader] ?? '';
      }
      if (batch.entity_type === 'orders') {
        const wtRaw = String(accepted.weight_kg ?? '').trim();
        if (!wtRaw || Number.isNaN(Number(wtRaw))) {
          findings.push({
            column: batch.column_map.weight_kg ?? 'weight_kg',
            field: 'weight_kg',
            original_value: wtRaw,
            code: wtRaw ? 'UNKNOWN_UNIT' : 'REQUIRED_FIELD',
            message: 'Weight in canonical kg must be numeric.',
          });
        } else {
          accepted.weight_kg = Number(wtRaw);
        }
        const wtType = String(accepted.window_type ?? '').toUpperCase().trim();
        if (wtType !== 'HARD' && wtType !== 'SOFT') {
          findings.push({
            column: batch.column_map.window_type ?? 'window_type',
            field: 'window_type',
            original_value: String(accepted.window_type ?? ''),
            code: 'MISSING_WINDOW_TYPE',
            message: 'Explicit window_type (HARD or SOFT) is required.',
          });
        } else {
          accepted.window_type = wtType;
        }
      }
      const refVal = String(accepted.external_reference ?? '').trim();
      const dupMatch =
        batch.entity_type === 'orders' && refVal
          ? db.orders.find(
              (o) =>
                (o.status === 'OPEN' || o.status === 'IN_PROGRESS') &&
                o.external_reference?.toLowerCase() === refVal.toLowerCase()
            )
          : null;
      if (dupMatch) {
        findings.push({
          column: batch.column_map.external_reference ?? 'external_reference',
          field: 'external_reference',
          original_value: refVal,
          code: 'POSSIBLE_DUPLICATE',
          message: `Matches open order ${dupMatch.id} (${dupMatch.requested_date}, ${dupMatch.status}). No auto-merge.`,
        });
      }
      return {
        ...row,
        accepted_values: accepted,
        findings,
        duplicate_candidate: dupMatch
          ? {
              existing_order_id: dupMatch.id,
              existing_external_reference: dupMatch.external_reference,
              existing_status: dupMatch.status,
              existing_requested_date: dupMatch.requested_date,
              match_basis: 'EXTERNAL_REFERENCE',
              resolution: 'UNRESOLVED',
            }
          : null,
        state: findings.length > 0 ? 'NEEDS_REVIEW' : 'READY',
      };
    });
    batch.counts = recomputeCounts(batch.rows);
    return clone(batch) as T;
  }
  const impRowMatch = cleanPath.match(/^\/imports\/([^/]+)\/rows\/(\d+)\/review$/);
  if (m === 'POST' && impRowMatch) {
    const batch = db.imports.find((x) => x.id === impRowMatch[1]);
    if (!batch) throw createMockError(404, 'NOT_FOUND', 'Import batch not found.');
    const rowNum = Number(impRowMatch[2]);
    const row = batch.rows.find((r) => r.row_number === rowNum);
    if (!row) throw createMockError(404, 'NOT_FOUND', 'Import row not found.');
    const p = options.body as ReviewImportRowPayload;
    if (!p.reason?.trim()) {
      throw createMockError(422, 'VALIDATION_ERROR', 'A human review reason is required for every row decision.');
    }
    const now = nowIso();
    row.accepted_values = { ...row.accepted_values, ...p.accepted_values };
    row.reviewed_by = actor.full_name;
    row.reviewed_at = now;
    row.review_reason = p.reason.trim();
    if (p.action === 'EXCLUDE') {
      row.excluded = true;
    } else if (p.action === 'CONFIRM_DISTINCT') {
      row.excluded = false;
      if (row.duplicate_candidate) {
        row.duplicate_candidate = { ...row.duplicate_candidate, resolution: 'CONFIRMED_DISTINCT' };
      }
      row.findings = row.findings.filter((f) => f.code !== 'POSSIBLE_DUPLICATE');
      if (row.findings.length === 0) row.state = 'READY';
    } else {
      row.excluded = false;
      row.findings = row.findings.filter((f) => {
        if (!f.field) return false;
        const val = row.accepted_values[f.field];
        return val === null || val === undefined || String(val).trim() === '';
      });
      if (row.findings.length === 0 && (!row.duplicate_candidate || row.duplicate_candidate.resolution !== 'UNRESOLVED')) {
        row.state = 'READY';
      }
    }
    batch.counts = recomputeCounts(batch.rows);
    return clone(batch) as T;
  }
  const impCommitMatch = cleanPath.match(/^\/imports\/([^/]+)\/commit$/);
  if (m === 'POST' && impCommitMatch) {
    const batch = db.imports.find((x) => x.id === impCommitMatch[1]);
    if (!batch) throw createMockError(404, 'NOT_FOUND', 'Import batch not found.');
    const now = nowIso();
    // Materialize READY, non-excluded rows into operational collections in mock mode
    batch.rows
      .filter((r) => !r.excluded && r.state === 'READY')
      .forEach((r) => {
        const vals = r.accepted_values;
        if (batch.entity_type === 'orders') {
          const ref = String(vals.external_reference ?? '').trim() || null;
          const cust = db.customers[0];
          const loc = db.locations[0];
          const dep =
            db.depots.find((d) => d.reference === String(vals.depot_reference ?? '').trim()) ??
            db.depots[0];
          if (cust && loc && dep) {
            const newId = `ORD-${1009 + db.orders.length}`;
            const wtType =
              String(vals.window_type ?? 'HARD').toUpperCase() === 'SOFT' ? 'SOFT' : 'HARD';
            const reqDate = String(vals.requested_date || new Date().toISOString().slice(0, 10));
            const wStart = String(vals.window_earliest_local || `${reqDate}T08:00`);
            const wEnd = String(vals.window_latest_local || `${reqDate}T12:00`);
            const startResolved = resolveLocalToUtcIso(wStart, db.company.timezone);
            const endResolved = resolveLocalToUtcIso(wEnd, db.company.timezone);
            const worstDst = startResolved.dstStatus !== 'CLEAR' ? startResolved.dstStatus : endResolved.dstStatus;
            const resolvedOffset =
              startResolved.dstStatus !== 'CLEAR' ? startResolved.offset : endResolved.offset;
            db.orders.unshift({
              id: newId,
              external_reference: ref,
              customer_id: cust.id,
              customer_name: cust.display_name,
              delivery_location_id: loc.id,
              delivery_location_label: String(vals.location_label ?? loc.label),
              source_depot_id: dep.id,
              source_depot_reference: dep.reference,
              requested_date: reqDate,
              weight_kg: vals.weight_kg !== '' && vals.weight_kg !== null ? Number(vals.weight_kg) : null,
              volume_m3: vals.volume_m3 !== '' && vals.volume_m3 !== null ? Number(vals.volume_m3) : null,
              window_earliest_local: wStart,
              window_latest_local: wEnd,
              window_earliest_utc: startResolved.utcIso,
              window_latest_utc: endResolved.utcIso,
              dst_status: worstDst,
              utc_offset: resolvedOffset,
              window_type: wtType,
              max_allowed_lateness_seconds: wtType === 'SOFT' ? 1800 : null,
              uncapped_lateness: false,
              lateness_penalty_rate: wtType === 'SOFT' ? 4 : null,
              service_duration_override_seconds: null,
              compatibility_tags: ['standard'],
              assignment_mode:
                String(vals.assignment_mode ?? 'OPTIONAL').toUpperCase() === 'MANDATORY'
                  ? 'MANDATORY'
                  : 'OPTIONAL',
              status: 'OPEN',
              review_state: 'READY',
              source: `${r.file_name} / ${r.sheet} / row ${r.row_number}`,
              duplicate_candidates: [],
              created_at: now,
              updated_at: now,
            });
            db.orderRevisions[newId] = [
              {
                id: shortId('rev'),
                order_id: newId,
                field: 'import_commit',
                original_value: null,
                accepted_value: `${ref ?? newId} (${vals.weight_kg ?? '—'} kg)`,
                unit: 'canonical',
                source: `${r.file_name} / ${r.sheet} / row ${r.row_number}`,
                actor: actor.full_name,
                reason: r.review_reason || 'Committed ready row from import batch',
                created_at: now,
              },
            ];
          }
        }
      });
    batch.status = 'COMMITTED';
    batch.committed_at = now;
    return clone(batch) as T;
  }

  // ── Planning Runs, Versions, Scenarios, Unassigned Resolution, Approval & Exports ──
  if (m === 'GET' && cleanPath === '/planning-runs') {
    return clone(db.runs) as T;
  }
  if (m === 'POST' && cleanPath === '/planning-runs') {
    if (!options.idempotencyKey) {
      throw createMockError(400, 'MISSING_IDEMPOTENCY_KEY', 'Idempotency-Key header is required.');
    }
    const payloadHash = hashPayload(m, cleanPath, options.body);
    const cached = db.idempotencyCache.get(options.idempotencyKey);
    if (cached) {
      if (cached.payloadHash !== payloadHash) {
        throw createMockError(
          409,
          'IDEMPOTENCY_CONFLICT',
          `Idempotency-Key "${options.idempotencyKey}" was already used with a different request payload.`
        );
      }
      return clone(cached.response) as T;
    }
    const p = options.body as CreatePlanningRunPayload;
    if (!p.order_ids?.length || !p.vehicle_ids?.length) {
      throw createMockError(422, 'VALIDATION_ERROR', 'Select at least one order and one vehicle.');
    }
    const runId = shortId('run');
    const verId = shortId('pv');
    const { run, version } = buildSyntheticPlan(runId, verId, p, actor.full_name);
    const now = nowIso();
    run.idempotency_key = options.idempotencyKey;
    // Newly submitted jobs begin in QUEUED so UI polls through real observed transitions.
    run.job = {
      status: 'QUEUED',
      failed_stage: null,
      error_code: null,
      error_message: null,
      stage_timings: [{ stage: 'QUEUED', started_at: now, ended_at: null, duration_seconds: null }],
    };
    db.versions[verId] = version;
    db.runs.unshift(run);
    db.pollSteps.set(runId, 0);
    db.runEvents[runId] = [
      {
        id: shortId('evt'),
        run_id: runId,
        plan_version_id: verId,
        stage: 'QUEUED',
        event_type: 'RUN_QUEUED',
        message: 'Planning run accepted and queued for deterministic validation.',
        actor: actor.full_name,
        created_at: now,
      },
    ];
    db.versionHistory[verId] = [
      { id: shortId('vh'), plan_version_id: verId, event_type: 'CREATED', actor: actor.full_name, note: p.label, created_at: now },
    ];
    db.idempotencyCache.set(options.idempotencyKey, { payloadHash, response: clone(run) });
    return clone(run) as T;
  }

  const runCompareMatch = cleanPath.match(/^\/planning-runs\/([^/]+)\/compare$/);
  if (m === 'GET' && runCompareMatch) {
    const baseRun = db.runs.find((r) => r.id === runCompareMatch[1]);
    const otherRunId = options.query?.get('other_run_id');
    const otherRun = db.runs.find((r) => r.id === otherRunId);
    if (!baseRun || !otherRun) {
      throw createMockError(404, 'NOT_FOUND', 'Both planning runs must exist for comparison.');
    }
    const baseVerId = baseRun.versions[baseRun.versions.length - 1]?.id;
    const otherVerId = otherRun.versions[otherRun.versions.length - 1]?.id;
    const bv = baseVerId ? db.versions[baseVerId] : undefined;
    const ov = otherVerId ? db.versions[otherVerId] : undefined;
    if (!bv || !ov) throw createMockError(404, 'NOT_FOUND', 'Plan versions unavailable.');
    const basisMatch = bv.kpis.cost_basis === ov.kpis.cost_basis;
    const cmp: RunComparison = {
      base_run_id: baseRun.id,
      base_label: baseRun.label,
      base_version_id: bv.id,
      other_run_id: otherRun.id,
      other_label: otherRun.label,
      other_version_id: ov.id,
      base_kpis: bv.kpis,
      other_kpis: ov.kpis,
      cost_basis_match: basisMatch,
      deltas: {
        served_count: ov.kpis.served_count - bv.kpis.served_count,
        unassigned_count: ov.kpis.unassigned_count - bv.kpis.unassigned_count,
        vehicles_used: ov.kpis.vehicles_used - bv.kpis.vehicles_used,
        total_distance_m: ov.kpis.total_distance_m - bv.kpis.total_distance_m,
        total_duration_seconds: ov.kpis.total_duration_seconds - bv.kpis.total_duration_seconds,
        total_lateness_seconds: ov.kpis.total_lateness_seconds - bv.kpis.total_lateness_seconds,
        total_lateness_penalty: ov.kpis.total_lateness_penalty - bv.kpis.total_lateness_penalty,
        estimated_cost_minor:
          basisMatch && ov.kpis.estimated_cost_minor !== null && bv.kpis.estimated_cost_minor !== null
            ? ov.kpis.estimated_cost_minor - bv.kpis.estimated_cost_minor
            : null,
      },
    };
    return clone(cmp) as T;
  }

  const runEventsMatch = cleanPath.match(/^\/planning-runs\/([^/]+)\/events$/);
  if (m === 'GET' && runEventsMatch) {
    return clone(db.runEvents[runEventsMatch[1]!] ?? []) as T;
  }

  const scenarioMatch = cleanPath.match(/^\/planning-runs\/([^/]+)\/versions\/(\d+)\/scenarios$/);
  if (m === 'POST' && scenarioMatch) {
    if (!options.idempotencyKey) {
      throw createMockError(400, 'MISSING_IDEMPOTENCY_KEY', 'Idempotency-Key header is required.');
    }
    const payloadHash = hashPayload(m, cleanPath, options.body);
    const cached = db.idempotencyCache.get(options.idempotencyKey);
    if (cached) {
      if (cached.payloadHash !== payloadHash) {
        throw createMockError(
          409,
          'IDEMPOTENCY_CONFLICT',
          `Idempotency-Key "${options.idempotencyKey}" was already used with a different scenario payload.`
        );
      }
      return clone(cached.response) as T;
    }
    const parentRun = db.runs.find((r) => r.id === scenarioMatch[1]);
    if (!parentRun) throw createMockError(404, 'NOT_FOUND', 'Parent planning run not found.');
    const p = options.body as CreateScenarioPayload;
    const parentVer = db.versions[p.parent_plan_version_id];
    if (!parentVer) throw createMockError(404, 'NOT_FOUND', 'Parent plan version not found.');
    const excluded = new Set(p.excluded_order_ids ?? []);
    const orderIds = Array.from(
      new Set([
        ...parentRun.selected_order_ids.filter((id) => !excluded.has(id)),
        ...(p.added_order_ids ?? []),
      ])
    );
    const vehicleIds = p.vehicle_ids?.length ? p.vehicle_ids : parentRun.selected_vehicle_ids;
    const childRunId = shortId('run');
    const childVerId = shortId('pv');
    const { run, version } = buildSyntheticPlan(
      childRunId,
      childVerId,
      {
        label: p.scenario_label,
        requested_date: parentRun.requested_date,
        order_ids: orderIds,
        vehicle_ids: vehicleIds,
        depot_ids: parentRun.selected_depot_ids,
        objective_policy_id: p.objective_policy_override ?? parentRun.objective_policy_id,
        cost_basis: parentRun.cost_basis,
        solver_time_seconds: p.solver_time_seconds ?? parentRun.solver_time_seconds,
      },
      actor.full_name,
      `${parentRun.id} v${parentVer.version_number}`
    );
    run.parent_run_id = parentRun.id;
    run.parent_plan_version_id = parentVer.id;
    run.scenario_label = p.scenario_label;
    run.idempotency_key = options.idempotencyKey;
    db.versions[childVerId] = version;
    db.runs.unshift(run);
    db.runEvents[childRunId] = [
      {
        id: shortId('evt'),
        run_id: childRunId,
        plan_version_id: childVerId,
        stage: 'SOLVING',
        event_type: 'SCENARIO_CREATED',
        message: `Child scenario cloned from ${parentRun.id} v${parentVer.version_number} (parent snapshot remains immutable).`,
        actor: actor.full_name,
        created_at: nowIso(),
      },
    ];
    db.versionHistory[childVerId] = [
      { id: shortId('vh'), plan_version_id: childVerId, event_type: 'CREATED', actor: actor.full_name, note: `What-if from ${parentVer.id}`, created_at: nowIso() },
    ];
    db.idempotencyCache.set(options.idempotencyKey, { payloadHash, response: clone(run) });
    return clone(run) as T;
  }

  // Create Edited Plan Version (supersedes prior version & requires re-approval)
  const editVerMatch = cleanPath.match(/^\/planning-runs\/([^/]+)\/versions\/(\d+)\/edits$/);
  if (m === 'POST' && editVerMatch) {
    const run = db.runs.find((r) => r.id === editVerMatch[1]);
    const verNum = Number(editVerMatch[2]);
    const priorRef = run?.versions.find((v) => v.version_number === verNum);
    const priorVer = priorRef ? db.versions[priorRef.id] : undefined;
    if (!run || !priorRef || !priorVer) {
      throw createMockError(404, 'NOT_FOUND', 'Plan version not found.');
    }
    const p = options.body as EditPlanVersionPayload;
    if (!p.edit_note?.trim()) {
      throw createMockError(422, 'VALIDATION_ERROR', 'An edit reason/note is required to create a new plan version.');
    }
    // Enforce contract invariant #1 BEFORE marking any prior version SUPERSEDED:
    // MANDATORY orders cannot be excluded during a plan version edit.
    if (p.excluded_order_ids?.length) {
      const priorStops = priorVer.routes.flatMap((rt) => rt.stops);
      const mandatoryIds = p.excluded_order_ids.filter((oid) => {
        const ord = db.orders.find((o) => o.id === oid);
        const mode = ord?.assignment_mode ?? priorStops.find((s) => s.order_id === oid)?.assignment_mode;
        return mode === 'MANDATORY';
      });
      if (mandatoryIds.length > 0) {
        throw createMockError(
          409,
          'MANDATORY_ORDER_EXCLUSION_BLOCKED',
          `Cannot exclude MANDATORY order(s) during a plan edit (${mandatoryIds.join(', ')}). Per contract invariant #1, mandatory orders must be served or changed explicitly via order edit/replan.`
        );
      }
    }
    const now = nowIso();
    const newVerNum = run.latest_version_number + 1;
    const newVerId = `${run.id}-v${newVerNum}-${Math.random().toString(36).slice(2, 5)}`;

    // Mark every prior non-superseded version as SUPERSEDED
    for (const vr of run.versions) {
      const oldV = db.versions[vr.id];
      if (oldV && oldV.approval.state !== 'SUPERSEDED') {
        oldV.approval = {
          ...oldV.approval,
          state: 'SUPERSEDED',
          superseded_by_version_id: newVerId,
        };
        vr.approval_state = 'SUPERSEDED';
        db.versionHistory[oldV.id] = [
          ...(db.versionHistory[oldV.id] ?? []),
          {
            id: shortId('vh'),
            plan_version_id: oldV.id,
            event_type: 'SUPERSEDED',
            actor: actor.full_name,
            note: `Superseded by ${newVerId}: ${p.edit_note.trim()}`,
            created_at: now,
          },
        ];
      }
    }

    const newVer: PlanVersion = clone(priorVer);
    newVer.id = newVerId;
    newVer.version_number = newVerNum;
    newVer.created_at = now;
    newVer.created_by = actor.full_name;
    newVer.edit_note = p.edit_note.trim();
    newVer.verification = {
      state: 'PENDING',
      checks: [],
      objective_solver: null,
      objective_recomputed: null,
      objective_difference: null,
      failure_summary: null,
    };
    newVer.approval = {
      state: 'PENDING_REVIEW',
      approver: null,
      decided_at: null,
      note: null,
      plan_version_id: newVerId,
      superseded_by_version_id: null,
    };
    let excludedCount = 0;
    if (p.excluded_order_ids?.length) {
      const exSet = new Set(p.excluded_order_ids);
      const removedOrders: UnassignedOrder[] = [];
      newVer.routes = newVer.routes
        .map((rt) => {
          const keptStops = [];
          for (const s of rt.stops) {
            if (exSet.has(s.order_id)) {
              const ord = db.orders.find((o) => o.id === s.order_id);
              removedOrders.push({
                order_id: s.order_id,
                order_reference: s.order_reference,
                customer_name: s.customer_name,
                location_label: s.location_label,
                latitude: s.latitude,
                longitude: s.longitude,
                source_depot_reference: ord?.source_depot_reference ?? rt.depot_reference,
                assignment_mode: ord?.assignment_mode ?? 'OPTIONAL',
                weight_kg: ord?.weight_kg ?? null,
                volume_m3: ord?.volume_m3 ?? null,
                window_type: s.window_type,
                reason_code: 'UNKNOWN_DIAGNOSTIC',
                evidence: `Manually excluded during plan version edit v${newVerNum}: ${p.edit_note.trim()}`,
                counterfactual_performed: false,
                counterfactual_scope: 'NONE',
                resolution: {
                  action: 'exclude',
                  actor: actor.full_name,
                  note: p.edit_note.trim(),
                  resolved_at: now,
                },
              });
            } else {
              keptStops.push(s);
            }
          }
          const renumbered = keptStops.map((s, idx) => ({ ...s, stop_sequence: idx + 1 }));
          const totalLateness = renumbered.reduce((sum, s) => sum + s.lateness_seconds, 0);
          const totalPenalty = renumbered.reduce((sum, s) => sum + s.lateness_penalty, 0);
          return {
            ...rt,
            stops: renumbered,
            total_lateness_seconds: totalLateness,
            total_lateness_penalty: totalPenalty,
            estimated_cost_minor: null,
          };
        })
        .filter((rt) => rt.stops.length > 0);
      if (removedOrders.length > 0) {
        excludedCount = removedOrders.length;
        const existingUnassignedIds = new Set(newVer.unassigned_orders.map((u) => u.order_id));
        const newlyExcluded = removedOrders.filter((u) => !existingUnassignedIds.has(u.order_id));
        newVer.unassigned_orders = [...newVer.unassigned_orders, ...newlyExcluded];
      }
      newVer.kpis = {
        ...newVer.kpis,
        served_count: newVer.routes.reduce((sum, rt) => sum + rt.stops.length, 0),
        unassigned_count: newVer.unassigned_orders.length,
        vehicles_used: newVer.routes.length,
        total_lateness_seconds: newVer.routes.reduce((sum, rt) => sum + rt.total_lateness_seconds, 0),
        total_lateness_penalty: newVer.routes.reduce((sum, rt) => sum + rt.total_lateness_penalty, 0),
        estimated_cost_minor: null,
      };
    }
    const routeNoteSuffix = p.route_order_note?.trim() ? ` Route note: ${p.route_order_note.trim()}.` : '';
    const excludedSuffix =
      excludedCount > 0
        ? ` Excluded ${excludedCount} stop(s); route distances/durations and estimated cost await re-verification.`
        : '';
    newVer.deterministic_summary = `Edited version v${newVerNum} (derived from v${verNum}): ${p.edit_note.trim()}.${excludedSuffix}${routeNoteSuffix} Verification reset to PENDING — requires re-verification and fresh human approval before export.`;
    db.versions[newVerId] = newVer;
    run.latest_version_number = newVerNum;
    run.latest_verification_state = 'PENDING';
    run.latest_approval_state = 'PENDING_REVIEW';
    run.unresolved_unassigned_count = newVer.unassigned_orders.filter((u) => !u.resolution).length;
    run.summary_kpis = newVer.kpis;
    run.versions.push({
      id: newVerId,
      version_number: newVerNum,
      solver_outcome: newVer.solver.outcome,
      verification_state: 'PENDING',
      approval_state: 'PENDING_REVIEW',
      created_at: now,
    });
    db.versionHistory[newVerId] = [
      { id: shortId('vh'), plan_version_id: newVerId, event_type: 'CREATED_EDIT', actor: actor.full_name, note: p.edit_note.trim(), created_at: now },
    ];
    db.runEvents[run.id] = [
      ...(db.runEvents[run.id] ?? []),
      {
        id: shortId('evt'),
        run_id: run.id,
        plan_version_id: newVerId,
        stage: 'APPROVAL',
        event_type: 'VERSION_EDITED_SUPERSEDED_PRIOR',
        message: `Edited PlanVersion v${newVerNum} created (verification reset to PENDING${excludedCount > 0 ? `, ${excludedCount} stop(s) excluded` : ''}); prior version approval marked SUPERSEDED.`,
        actor: actor.full_name,
        created_at: now,
      },
    ];
    return clone(newVer) as T;
  }

  const unassMatch = cleanPath.match(/^\/planning-runs\/([^/]+)\/versions\/(\d+)\/unassigned-resolutions$/);
  if (m === 'POST' && unassMatch) {
    const run = db.runs.find((r) => r.id === unassMatch[1]);
    const verNum = Number(unassMatch[2]);
    const vRef = run?.versions.find((v) => v.version_number === verNum);
    const ver = vRef ? db.versions[vRef.id] : undefined;
    if (!run || !ver) throw createMockError(404, 'NOT_FOUND', 'Plan version not found.');
    const p = options.body as UnassignedResolutionPayload;
    const now = nowIso();
    for (const item of p.items) {
      const target = ver.unassigned_orders.find((u) => u.order_id === item.order_id);
      if (target) {
        target.resolution = {
          action: item.action,
          actor: actor.full_name,
          note: item.note.trim() || `Marked ${item.action}`,
          resolved_at: now,
        };
      }
    }
    const remaining = ver.unassigned_orders.filter((u) => !u.resolution).length;
    run.unresolved_unassigned_count = remaining;
    db.runEvents[run.id] = [
      ...(db.runEvents[run.id] ?? []),
      {
        id: shortId('evt'),
        run_id: run.id,
        plan_version_id: ver.id,
        stage: 'APPROVAL',
        event_type: 'UNASSIGNED_RESOLVED',
        message: `Resolved ${p.items.length} unassigned item(s); ${remaining} remaining.`,
        actor: actor.full_name,
        created_at: now,
      },
    ];
    return clone(ver) as T;
  }

  const approveMatch = cleanPath.match(/^\/planning-runs\/([^/]+)\/versions\/(\d+)\/approval$/);
  if (m === 'POST' && approveMatch) {
    const run = db.runs.find((r) => r.id === approveMatch[1]);
    const verNum = Number(approveMatch[2]);
    const vRef = run?.versions.find((v) => v.version_number === verNum);
    const ver = vRef ? db.versions[vRef.id] : undefined;
    if (!run || !vRef || !ver) throw createMockError(404, 'NOT_FOUND', 'Plan version not found.');
    const p = options.body as ApprovalDecisionPayload;
    if (ver.approval.state === 'SUPERSEDED') {
      throw createMockError(409, 'VERSION_SUPERSEDED', 'Cannot approve or reject a superseded plan version.');
    }
    if (p.decision === 'APPROVED') {
      if (ver.verification.state !== 'PASSED') {
        throw createMockError(
          409,
          'VERIFIER_FAILED',
          `Cannot approve a plan unless independent verification PASSED (current state: ${ver.verification.state}).`
        );
      }
      const remaining = ver.unassigned_orders.filter((u) => !u.resolution).length;
      if (remaining > 0) {
        throw createMockError(409, 'UNRESOLVED_UNASSIGNED', `Resolve all ${remaining} unassigned order(s) before approval.`);
      }
    }
    const now = nowIso();
    ver.approval = {
      ...ver.approval,
      state: p.decision,
      approver: actor.full_name,
      decided_at: now,
      note: p.note?.trim() || null,
    };
    vRef.approval_state = p.decision;
    if (ver.version_number === run.latest_version_number) {
      run.latest_approval_state = p.decision;
    }
    db.versionHistory[ver.id] = [
      ...(db.versionHistory[ver.id] ?? []),
      { id: shortId('vh'), plan_version_id: ver.id, event_type: p.decision, actor: actor.full_name, note: p.note || null, created_at: now },
    ];
    db.runEvents[run.id] = [
      ...(db.runEvents[run.id] ?? []),
      {
        id: shortId('evt'),
        run_id: run.id,
        plan_version_id: ver.id,
        stage: 'APPROVAL',
        event_type: `VERSION_${p.decision}`,
        message: `PlanVersion v${ver.version_number} ${p.decision} by ${actor.full_name}.`,
        actor: actor.full_name,
        created_at: now,
      },
    ];
    return clone(ver) as T;
  }

  const verMatch = cleanPath.match(/^\/planning-runs\/([^/]+)\/versions\/(\d+)$/);
  if (m === 'GET' && verMatch) {
    const run = db.runs.find((r) => r.id === verMatch[1]);
    const verNum = Number(verMatch[2]);
    const vRef = run?.versions.find((v) => v.version_number === verNum);
    const ver = vRef ? db.versions[vRef.id] : undefined;
    if (!ver) throw createMockError(404, 'NOT_FOUND', 'Plan version not found.');
    return clone(ver) as T;
  }

  const runDetailMatch = cleanPath.match(/^\/planning-runs\/([^/]+)$/);
  if (m === 'GET' && runDetailMatch) {
    const run = db.runs.find((r) => r.id === runDetailMatch[1]);
    if (!run) throw createMockError(404, 'NOT_FOUND', 'Planning run not found.');
    // Advance newly queued mock runs through realistic stages on subsequent polls.
    if (db.pollSteps.has(run.id) && run.job.status !== 'COMPLETED' && run.job.status !== 'FAILED' && run.job.status !== 'CANCELLED') {
      const step = (db.pollSteps.get(run.id) ?? 0) + 1;
      db.pollSteps.set(run.id, step);
      const now = nowIso();
      if (step === 1) {
        run.job.status = 'SOLVING';
        run.job.stage_timings = [
          { stage: 'QUEUED', started_at: run.created_at, ended_at: now, duration_seconds: 0.4 },
          { stage: 'VALIDATING', started_at: now, ended_at: now, duration_seconds: 0.2 },
          { stage: 'MATRIX', started_at: now, ended_at: now, duration_seconds: 0.6 },
          { stage: 'SOLVING', started_at: now, ended_at: null, duration_seconds: null },
        ];
        db.runEvents[run.id] = [
          ...(db.runEvents[run.id] ?? []),
          { id: shortId('evt'), run_id: run.id, plan_version_id: run.versions[0]?.id ?? null, stage: 'SOLVING', event_type: 'STAGE_SOLVING', message: 'Validation & matrix complete; solver started.', actor: 'CeleryWorker', created_at: now },
        ];
      } else {
        run.job.status = 'COMPLETED';
        run.job.stage_timings = [
          { stage: 'QUEUED', started_at: run.created_at, ended_at: now, duration_seconds: 0.4 },
          { stage: 'VALIDATING', started_at: now, ended_at: now, duration_seconds: 0.2 },
          { stage: 'MATRIX', started_at: now, ended_at: now, duration_seconds: 0.6 },
          { stage: 'SOLVING', started_at: now, ended_at: now, duration_seconds: 1.4 },
          { stage: 'VERIFYING', started_at: now, ended_at: now, duration_seconds: 0.25 },
          { stage: 'EXPLAINING', started_at: now, ended_at: now, duration_seconds: 0.1 },
        ];
        db.runEvents[run.id] = [
          ...(db.runEvents[run.id] ?? []),
          { id: shortId('evt'), run_id: run.id, plan_version_id: run.versions[0]?.id ?? null, stage: 'COMPLETED', event_type: 'VERIFICATION_PASSED', message: `Run completed (${run.latest_solver_outcome}, verification=${run.latest_verification_state}).`, actor: 'SolutionVerifier', created_at: now },
        ];
        db.pollSteps.delete(run.id);
      }
    }
    return clone(run) as T;
  }

  const pvHistMatch = cleanPath.match(/^\/plan-versions\/([^/]+)\/history$/);
  if (m === 'GET' && pvHistMatch) {
    return clone(db.versionHistory[pvHistMatch[1]!] ?? []) as T;
  }

  // Exact-approved-version Export Gate (returns 409 unless APPROVED & not SUPERSEDED)
  const expMatch = cleanPath.match(/^\/plan-versions\/([^/]+)\/exports\/(pdf|xlsx)$/);
  if (m === 'GET' && expMatch) {
    const ver = db.versions[expMatch[1]!];
    const fmt = expMatch[2] as ExportFormat;
    if (!ver) throw createMockError(404, 'NOT_FOUND', 'Plan version not found.');
    if (ver.approval.state !== 'APPROVED') {
      throw createMockError(
        409,
        'EXPORT_NOT_APPROVED',
        `Export blocked: version ${ver.id} state is ${ver.approval.state} (must be exact APPROVED, non-SUPERSEDED version).`
      );
    }
    const content = [
      `ORP MOCK EXPORT (${fmt.toUpperCase()})`,
      `NOTE: Mock contract placeholder — live mode streams real ${fmt.toUpperCase()} from Task A.`,
      `PlanVersion: ${ver.id} (run ${ver.run_id}, v${ver.version_number})`,
      `Approved by: ${ver.approval.approver} at ${ver.approval.decided_at}`,
      `Snapshot hash: ${ver.provenance.snapshot_hash}`,
      `Matrix hash: ${ver.provenance.matrix_hash}`,
      `Served: ${ver.kpis.served_count} | Unassigned: ${ver.kpis.unassigned_count} | Distance: ${ver.kpis.total_distance_m} m`,
      `Cost basis: ${ver.kpis.cost_basis}`,
      `Routes: ${ver.routes.length}`,
    ].join('\n');
    const mime =
      fmt === 'pdf'
        ? 'application/pdf'
        : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    return new Blob([content], { type: mime }) as T;
  }

  throw createMockError(404, 'NOT_FOUND', `Mock route not implemented: ${m} ${cleanPath}`);
}
