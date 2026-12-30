import { createMockError } from '../errors';
import {
  detectDstReviewLocal,
  isValidAmbiguousOffset,
  isValidLatLon,
  isValidHHmm,
  isValidLocalDateTime,
  resolveLocalToUtcIso,
} from '../../utils/format';
import type {
  ApprovalDecisionPayload,
  Company,
  CostBasis,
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
  ImportDuplicateCandidate,
  DuplicateCandidate,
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

interface PlanningInputs {
  company: Company;
  orders: Order[];
  vehicles: Vehicle[];
  depots: Depot[];
  locations: Location[];
  overrides: VehicleDailyOverride[];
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
  planningSnapshots: Record<string, PlanningInputs> = {};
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
    this.planningSnapshots = {};
    this.runEvents = clone(INITIAL_RUN_EVENTS);
    this.versionHistory = clone(INITIAL_VERSION_HISTORY);
    this.passwords = Object.fromEntries(DEMO_USERS.map((u) => [u.email, u.password]));
    this.idempotencyCache.clear();
    this.pollSteps.clear();
  }
}

const db = new MockDatabase();

function capturePlanningInputs(): PlanningInputs {
  return clone({ company: db.company, orders: db.orders, vehicles: db.vehicles,
    depots: db.depots, locations: db.locations, overrides: db.overrides });
}

function validatePlanningSelection(payload: CreatePlanningRunPayload, inputs: PlanningInputs): void {
  const validIds = (ids: string[] | undefined) =>
    Array.isArray(ids) && ids.length > 0 && ids.every((id) => typeof id === 'string' && id.trim() !== '') &&
    new Set(ids).size === ids.length;
  if (!validIds(payload.order_ids) || !validIds(payload.vehicle_ids) || !validIds(payload.depot_ids)) {
    throw createMockError(422, 'VALIDATION_ERROR', 'Select unique, nonempty order, vehicle and depot IDs.');
  }
  const depots = new Set(payload.depot_ids);
  if (payload.depot_ids.some((id) => !inputs.depots.some((d) => d.id === id && d.active))) {
    throw createMockError(422, 'VALIDATION_ERROR', 'Every selected depot must exist and be active.');
  }
  if (payload.order_ids.some((id) => {
    const order = inputs.orders.find((o) => o.id === id);
    return !order || order.status === 'CANCELLED' || order.status === 'COMPLETED' ||
      order.review_state !== 'READY' ||
      !inputs.locations.some((location) => location.id === order.delivery_location_id && location.customer_id === order.customer_id) ||
      order.duplicate_candidates.some((c) =>
        c.resolution === 'EXCLUDED_BY_USER' || c.resolution === 'UNRESOLVED') ||
      !depots.has(order.source_depot_id);
  })) throw createMockError(422, 'VALIDATION_ERROR', 'Selected orders must be eligible and belong to selected depots.');
  if (payload.vehicle_ids.some((id) => {
    const vehicle = inputs.vehicles.find((v) => v.id === id);
    return !vehicle || !vehicle.active || !depots.has(vehicle.depot_id);
  })) throw createMockError(422, 'VALIDATION_ERROR', 'Selected vehicles must be active and belong to selected depots.');
}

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
      (o.status === 'OPEN' || o.status === 'IN_PROGRESS')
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

function normalizeToken(value: string | number | boolean | null | undefined): string {
  return String(value ?? '').trim().toLowerCase();
}

function resolveOrderImportEntities(
  accepted: Record<string, string | number | boolean | null>
): {
  customer: Customer | null;
  location: Location | null;
  depot: Depot | null;
} {
  const custToken = normalizeToken(accepted.customer_reference);
  const customer = custToken
    ? db.customers.find(
        (c) =>
          normalizeToken(c.external_reference) === custToken ||
          normalizeToken(c.id) === custToken ||
          normalizeToken(c.display_name) === custToken ||
          c.display_name.split(' / ').some((part) => normalizeToken(part) === custToken)
      ) ?? null
    : null;

  const locToken = normalizeToken(accepted.location_label);
  // Never match a location from another customer when the customer itself is unmatched.
  const candidateLocations = customer
    ? db.locations.filter((l) => l.customer_id === customer.id)
    : [];
  const location = locToken
    ? candidateLocations.find(
        (l) =>
          normalizeToken(l.id) === locToken ||
          normalizeToken(l.label) === locToken ||
          l.label.split(' / ').some((part) => normalizeToken(part) === locToken)
      ) ?? null
    : null;

  const depotToken = normalizeToken(accepted.depot_reference);
  const depot = depotToken
    ? db.depots.find(
        (d) =>
          normalizeToken(d.reference) === depotToken || normalizeToken(d.id) === depotToken
      ) ?? null
    : null;

  return { customer, location, depot };
}

function parseFiniteNonNegativeNumber(
  raw: string | number | boolean | null | undefined
): number | null {
  const text = String(raw ?? '').trim();
  if (!text) return null;
  const num = Number(text);
  if (!Number.isFinite(num) || num < 0) return null;
  return num;
}

function parseBooleanFlag(
  raw: string | number | boolean | null | undefined
): boolean | null {
  if (typeof raw === 'boolean') return raw;
  const text = String(raw ?? '').trim().toLowerCase();
  if (!text) return null;
  if (text === 'true' || text === '1' || text === 'yes') return true;
  if (text === 'false' || text === '0' || text === 'no') return false;
  return null;
}

function effectiveImportWindows(values: ImportRow['accepted_values'], fallbackDate: string) {
  const requestedDate = String(values.requested_date || fallbackDate);
  return {
    requestedDate,
    wStart: String(values.window_earliest_local || requestedDate + 'T08:00'),
    wEnd: String(values.window_latest_local || requestedDate + 'T12:00'),
  };
}

function validateImportDstWindows(
  winStart: string,
  winEnd: string,
  offset: string,
  columnMap: Record<string, string>
): ImportRow['findings'] {
  const findings: ImportRow['findings'] = [];
  for (const [field, value] of [
    ['window_earliest_local', winStart],
    ['window_latest_local', winEnd],
  ] as const) {
    if (!value || !isValidLocalDateTime(value)) continue;
    const status = detectDstReviewLocal(value, db.company.timezone);
    if (status === 'NON_EXISTENT' ||
        (status === 'AMBIGUOUS' && !isValidAmbiguousOffset(value, db.company.timezone, offset))) {
      findings.push({
        column: columnMap[field] ?? field,
        field,
        original_value: value,
        code: 'DST_REVIEW_REQUIRED',
        message: status === 'NON_EXISTENT'
          ? 'This local time does not exist in the company timezone. Correct the wall time.'
          : 'This local time is ambiguous. Select a valid UTC offset for each ambiguous endpoint.',
      });
    }
  }
  return findings;
}

function validateManualOrder(values: Partial<CreateOrderPayload>): void {
  if (!values.window_earliest_local || !values.window_latest_local ||
      !isValidLocalDateTime(values.window_earliest_local) || !isValidLocalDateTime(values.window_latest_local) ||
      values.window_earliest_local > values.window_latest_local) {
    throw createMockError(422, 'VALIDATION_ERROR', 'A valid, ordered local time window is required.');
  }
  const dst = validateImportDstWindows(values.window_earliest_local, values.window_latest_local,
    String(values.utc_offset ?? ''), {});
  if (dst.length) throw createMockError(422, 'DST_REVIEW_REQUIRED', dst[0]!.message);
  for (const [field, value] of [
    ['weight_kg', values.weight_kg], ['volume_m3', values.volume_m3],
    ['service_duration_override_seconds', values.service_duration_override_seconds],
    ['max_allowed_lateness_seconds', values.max_allowed_lateness_seconds],
    ['lateness_penalty_rate', values.lateness_penalty_rate],
  ] as const) {
    const required = (field === 'weight_kg' && db.company.active_dimensions.includes('weight')) ||
      (field === 'volume_m3' && db.company.active_dimensions.includes('volume')) ||
      (values.window_type === 'SOFT' && (field === 'lateness_penalty_rate' ||
        (field === 'max_allowed_lateness_seconds' && values.uncapped_lateness !== true)));
    if ((required && value == null) || (value != null && (typeof value !== 'number' || !Number.isFinite(value) || value < 0))) {
      throw createMockError(422, 'VALIDATION_ERROR', field + ' must be a finite non-negative number.');
    }
  }
  if (values.window_type !== 'HARD' && values.window_type !== 'SOFT') {
    throw createMockError(422, 'VALIDATION_ERROR', 'Explicit window_type (HARD or SOFT) is required.');
  }
}

function validWorkWindow(value: unknown): value is { start_hhmm: string; end_hhmm: string } {
  if (!value || typeof value !== 'object') return false;
  const window = value as { start_hhmm: string; end_hhmm: string };
  return isValidHHmm(window.start_hhmm) && isValidHHmm(window.end_hhmm) && window.start_hhmm < window.end_hhmm;
}

function requireWorkWindow(value: unknown): void {
  if (!validWorkWindow(value)) throw createMockError(422, 'VALIDATION_ERROR', 'A valid, ordered HH:mm work window is required.');
}

function resolveShiftWindow(date: string, window: unknown, timezone: string) {
  if (!validWorkWindow(window)) return null;
  const startLocal = date + 'T' + window.start_hhmm;
  const endLocal = date + 'T' + window.end_hhmm;
  if (!isValidLocalDateTime(startLocal) || !isValidLocalDateTime(endLocal)) return null;
  try {
    const start = resolveLocalToUtcIso(startLocal, timezone);
    const end = resolveLocalToUtcIso(endLocal, timezone);
    return start.dstStatus === 'CLEAR' && end.dstStatus === 'CLEAR' ? { start, end } : null;
  } catch {
    return null;
  }
}

function isPlainObject(value: unknown): boolean {
  return value !== null && typeof value === 'object' && !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

function requireRequestBody(body: unknown): void {
  if (!isPlainObject(body)) throw createMockError(422, 'VALIDATION_ERROR', 'Request body is required.');
}

function validateVehicleBounds(values: Partial<Vehicle>): void {
  for (const field of ['max_weight_kg', 'max_volume_m3', 'fixed_cost_minor', 'variable_cost_per_km_minor',
    'max_route_duration_seconds'] as const) {
    const value = values[field];
    if (value === undefined || (value === null && field !== 'max_route_duration_seconds')) continue;
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 ||
        (field === 'max_route_duration_seconds' && value <= 0)) {
      throw createMockError(422, 'VALIDATION_ERROR', field + ' is outside its allowed bounds.');
    }
  }
}

function validateOrderImportRow(
  acceptedInput: Record<string, string | number | boolean | null>,
  columnMap: Record<string, string>,
  duplicateCandidate: ImportDuplicateCandidate | null,
  requireEntities = true
): {
  accepted: Record<string, string | number | boolean | null>;
  findings: ImportRow['findings'];
} {
  const accepted: Record<string, string | number | boolean | null> = { ...acceptedInput };
  const findings: ImportRow['findings'] = [];

  const wtRaw = String(accepted.weight_kg ?? '').trim();
  const wtNum = parseFiniteNonNegativeNumber(accepted.weight_kg);
  if (wtNum === null) {
    findings.push({
      column: columnMap.weight_kg ?? 'weight_kg',
      field: 'weight_kg',
      original_value: wtRaw,
      code: wtRaw ? 'UNKNOWN_UNIT' : 'REQUIRED_FIELD',
      message: 'Weight in canonical kg must be a finite non-negative number.',
    });
  } else {
    accepted.weight_kg = wtNum;
  }

  const volRaw = String(accepted.volume_m3 ?? '').trim();
  const volRequired = db.company.active_dimensions.includes('volume');
  if (volRaw || volRequired) {
    const volNum = parseFiniteNonNegativeNumber(accepted.volume_m3);
    if (volNum === null) {
      findings.push({
        column: columnMap.volume_m3 ?? 'volume_m3',
        field: 'volume_m3',
        original_value: volRaw,
        code: volRaw ? 'INVALID_NUMBER' : 'REQUIRED_FIELD',
        message: 'Volume in canonical m³ must be a finite non-negative number.',
      });
    } else {
      accepted.volume_m3 = volNum;
    }
  }

  const wtTypeRaw = String(accepted.window_type ?? '').trim();
  const wtType = wtTypeRaw.toUpperCase();
  if (wtType !== 'HARD' && wtType !== 'SOFT') {
    findings.push({
      column: columnMap.window_type ?? 'window_type',
      field: 'window_type',
      original_value: wtTypeRaw,
      code: wtTypeRaw ? 'INVALID_WINDOW_TYPE' : 'MISSING_WINDOW_TYPE',
      message: 'Explicit window_type (HARD or SOFT) is required.',
    });
  } else {
    accepted.window_type = wtType;
  }

  const modeRaw = String(accepted.assignment_mode ?? '').trim();
  if (modeRaw) {
    const mode = modeRaw.toUpperCase();
    if (mode !== 'MANDATORY' && mode !== 'OPTIONAL') {
      findings.push({
        column: columnMap.assignment_mode ?? 'assignment_mode',
        field: 'assignment_mode',
        original_value: modeRaw,
        code: 'INVALID_ASSIGNMENT_MODE',
        message: 'assignment_mode must be MANDATORY or OPTIONAL.',
      });
    } else {
      accepted.assignment_mode = mode;
    }
  }

  const winStart = String(accepted.window_earliest_local ?? '').trim();
  const winEnd = String(accepted.window_latest_local ?? '').trim();
  const winStartValid = !winStart || isValidLocalDateTime(winStart);
  const winEndValid = !winEnd || isValidLocalDateTime(winEnd);
  if (!winStartValid) {
    findings.push({
      column: columnMap.window_earliest_local ?? 'window_earliest_local',
      field: 'window_earliest_local',
      original_value: winStart,
      code: 'INVALID_TIME_WINDOW',
      message: 'window_earliest_local must be a valid local ISO datetime (YYYY-MM-DDTHH:mm).',
    });
  }
  if (!winEndValid) {
    findings.push({
      column: columnMap.window_latest_local ?? 'window_latest_local',
      field: 'window_latest_local',
      original_value: winEnd,
      code: 'INVALID_TIME_WINDOW',
      message: 'window_latest_local must be a valid local ISO datetime (YYYY-MM-DDTHH:mm).',
    });
  }
  findings.push(...validateImportDstWindows(winStart, winEnd, String(accepted.utc_offset ?? ''), columnMap));
  if (winStart && winEnd && winStartValid && winEndValid && winStart > winEnd) {
    findings.push({
      column: columnMap.window_earliest_local ?? 'window_earliest_local',
      field: 'window_earliest_local',
      original_value: `${winStart} – ${winEnd}`,
      code: 'INVALID_TIME_WINDOW',
      message: 'Earliest time-window timestamp must be less than or equal to latest.',
    });
  }

  if (wtType === 'SOFT') {
    const uncappedRaw = accepted.uncapped_lateness;
    const uncappedBool = parseBooleanFlag(uncappedRaw);
    const maxLateRaw = String(accepted.max_allowed_lateness_seconds ?? '').trim();
    const maxLateNum = parseFiniteNonNegativeNumber(accepted.max_allowed_lateness_seconds);
    const penaltyRaw = String(accepted.lateness_penalty_rate ?? '').trim();
    const penaltyNum = parseFiniteNonNegativeNumber(accepted.lateness_penalty_rate);

    if (uncappedBool !== null) {
      accepted.uncapped_lateness = uncappedBool;
    } else if (String(uncappedRaw ?? '').trim() !== '') {
      findings.push({
        column: columnMap.uncapped_lateness ?? 'uncapped_lateness',
        field: 'uncapped_lateness',
        original_value: String(uncappedRaw ?? ''),
        code: 'INVALID_BOOLEAN',
        message: 'uncapped_lateness must be true or false.',
      });
    }

    if (uncappedBool !== true) {
      if (maxLateNum === null) {
        findings.push({
          column: columnMap.max_allowed_lateness_seconds ?? 'max_allowed_lateness_seconds',
          field: 'max_allowed_lateness_seconds',
          original_value: maxLateRaw,
          code: maxLateRaw ? 'INVALID_NUMBER' : 'REQUIRED_FIELD',
          message: 'SOFT windows require explicit max_allowed_lateness_seconds (>= 0) or uncapped_lateness=true.',
        });
      } else {
        accepted.max_allowed_lateness_seconds = maxLateNum;
      }
    } else {
      accepted.max_allowed_lateness_seconds = null;
    }

    if (penaltyNum === null) {
      findings.push({
        column: columnMap.lateness_penalty_rate ?? 'lateness_penalty_rate',
        field: 'lateness_penalty_rate',
        original_value: penaltyRaw,
        code: penaltyRaw ? 'INVALID_NUMBER' : 'REQUIRED_FIELD',
        message: 'SOFT windows require an explicit finite non-negative lateness_penalty_rate.',
      });
    } else {
      accepted.lateness_penalty_rate = penaltyNum;
    }
  }

  if (requireEntities) {
    const { customer, location, depot } = resolveOrderImportEntities(accepted);
    if (!customer) {
      const custRaw = String(accepted.customer_reference ?? '').trim();
      findings.push({
        column: columnMap.customer_reference ?? 'customer_reference',
        field: 'customer_reference',
        original_value: custRaw,
        code: custRaw ? 'UNMATCHED_CUSTOMER' : 'REQUIRED_FIELD',
        message: custRaw
          ? `Customer "${custRaw}" did not match any existing company customer.`
          : 'Customer reference is required to commit an imported order.',
      });
    }
    if (!location) {
      const locRaw = String(accepted.location_label ?? '').trim();
      findings.push({
        column: columnMap.location_label ?? 'location_label',
        field: 'location_label',
        original_value: locRaw,
        code: locRaw ? 'UNMATCHED_LOCATION' : 'REQUIRED_FIELD',
        message: locRaw
          ? `Location "${locRaw}" did not match any confirmed/known location for the matched customer.`
          : 'Delivery location label is required to commit an imported order.',
      });
    }
    if (!depot) {
      const depRaw = String(accepted.depot_reference ?? '').trim();
      findings.push({
        column: columnMap.depot_reference ?? 'depot_reference',
        field: 'depot_reference',
        original_value: depRaw,
        code: depRaw ? 'UNMATCHED_DEPOT' : 'REQUIRED_FIELD',
        message: depRaw
          ? `Depot "${depRaw}" did not match any existing company depot.`
          : 'Fixed source depot reference is required to commit an imported order.',
      });
    }
  }

  if (duplicateCandidate && duplicateCandidate.resolution === 'UNRESOLVED') {
    const message = 'batch_row_number' in duplicateCandidate
      ? 'Matches import ' + duplicateCandidate.batch_id + ', row ' + duplicateCandidate.batch_row_number + '. No auto-merge.'
      : 'Matches order ' + duplicateCandidate.existing_order_id + ' (' + duplicateCandidate.existing_requested_date +
        ', ' + duplicateCandidate.existing_status + '). No auto-merge.';
    findings.push({
      column: columnMap.external_reference ?? 'external_reference',
      field: 'external_reference',
      original_value: String(accepted.external_reference ?? '').trim(),
      code: 'POSSIBLE_DUPLICATE',
      message,
    });
  }

  return { accepted, findings };
}

/** Import matching follows the contract: OPEN and IN_PROGRESS only, excluding PLANNED.
 * The manual-order helper retains its existing status policy.
 */
function importMatchKey(values: ImportRow['accepted_values']): {
  basis: DuplicateCandidate['match_basis']; key: string;
} | null {
  const ref = normalizeToken(values.external_reference);
  if (ref) return { basis: 'EXTERNAL_REFERENCE', key: JSON.stringify([ref]) };
  const { customer, location } = resolveOrderImportEntities(values);
  const date = String(values.requested_date ?? '').trim();
  if (!customer || !location || !date) return null;
  return { basis: 'CUSTOMER_LOCATION_DATE', key: JSON.stringify([customer.id, location.id, date]) };
}

function importCandidateIdentity(candidate: ImportDuplicateCandidate): string {
  return 'batch_row_number' in candidate
    ? JSON.stringify([candidate.match_basis, candidate.batch_id, candidate.batch_row_number, candidate.match_key])
    : JSON.stringify([candidate.match_basis, candidate.existing_order_id]);
}

function currentImportCandidates(row: ImportRow): ImportDuplicateCandidate[] {
  return row.import_duplicate_candidates ?? (row.duplicate_candidate ? [row.duplicate_candidate] : []);
}

function findImportCandidates(batch: ImportBatch, row: ImportRow): ImportDuplicateCandidate[] {
  const match = importMatchKey(row.accepted_values);
  if (!match) return [];
  const candidates: ImportDuplicateCandidate[] = [];
  for (const order of db.orders) {
    if (order.status !== 'OPEN' && order.status !== 'IN_PROGRESS') continue;
    if (order.id === row.committed_order_id) continue;
    const key = match.basis === 'EXTERNAL_REFERENCE'
      ? JSON.stringify([normalizeToken(order.external_reference)])
      : JSON.stringify([order.customer_id, order.delivery_location_id, order.requested_date]);
    if (key !== match.key) continue;
    const source = batch.rows.find((r) => r.committed_order_id === order.id);
    candidates.push(source
      ? { batch_id: batch.id, batch_row_number: source.row_number, match_key: match.key,
          match_basis: match.basis, resolution: 'UNRESOLVED' }
      : { existing_order_id: order.id, existing_external_reference: order.external_reference,
          existing_status: order.status, existing_requested_date: order.requested_date,
          match_basis: match.basis, resolution: 'UNRESOLVED' });
  }
  for (const other of batch.rows) {
    if (other === row || other.excluded) continue;
    if (candidates.some((c) => 'batch_row_number' in c && c.batch_row_number === other.row_number)) continue;
    const otherRef = normalizeToken(other.accepted_values.external_reference);
    const rowRef = normalizeToken(row.accepted_values.external_reference);
    let basis: DuplicateCandidate['match_basis'];
    let key: string;
    if (rowRef && otherRef) {
      basis = 'EXTERNAL_REFERENCE';
      key = JSON.stringify([rowRef]);
      if (key !== JSON.stringify([otherRef])) continue;
    } else {
      // A reference-less row can identify a match by the tuple in either direction.
      const tuple = importMatchKey({ ...row.accepted_values, external_reference: null });
      const otherTuple = importMatchKey({ ...other.accepted_values, external_reference: null });
      if (!tuple || !otherTuple || tuple.key !== otherTuple.key) continue;
      basis = 'CUSTOMER_LOCATION_DATE';
      key = tuple.key;
    }
    candidates.push({ batch_id: batch.id, batch_row_number: other.row_number,
      match_key: key, match_basis: basis, resolution: 'UNRESOLVED' });
  }
  return candidates.sort((a, b) => importCandidateIdentity(a).localeCompare(importCandidateIdentity(b)));
}

function reconcileImportOrderRows(batch: ImportBatch, confirmRowNumber?: number): void {
  for (const row of batch.rows) {
    if (row.committed_order_id) continue;
    const previous = currentImportCandidates(row);
    const previousById = new Map(previous.map((c) => [importCandidateIdentity(c), c]));
    const matches = row.excluded ? [] : findImportCandidates(batch, row);
    const sameMatches = matches.length > 0 && matches.length === previousById.size &&
      matches.every((c) => previousById.has(importCandidateIdentity(c)));
    const candidates = matches.map((c) => ({
      ...c,
      resolution: (confirmRowNumber === row.row_number && sameMatches) ||
        previousById.get(importCandidateIdentity(c))?.resolution === 'CONFIRMED_DISTINCT'
        ? 'CONFIRMED_DISTINCT' as const : 'UNRESOLVED' as const,
    }));
    row.import_duplicate_candidates = candidates;
    row.duplicate_candidate = candidates.find((c) => c.resolution === 'UNRESOLVED') ?? candidates[0] ?? null;
    if (row.excluded) {
      row.findings = row.findings.filter((f) => f.code !== 'POSSIBLE_DUPLICATE');
      continue;
    }
    const { accepted, findings } = validateOrderImportRow(row.accepted_values, batch.column_map, row.duplicate_candidate);
    row.accepted_values = accepted;
    row.findings = findings;
    row.state = findings.length ? 'NEEDS_REVIEW' : 'READY';
  }
}

/** Replay raw inputs independently of the solver's route totals. */
export function recomputeObjectiveFromInputs(
  routes: PlanRoute[], inputs: PlanningInputs = db, basis: CostBasis = 'distance_proxy'
): number | null {
  let total = 0;
  for (const rt of routes) {
    const depot = inputs.depots.find((d) => d.id === rt.depot_id);
    if (!depot) return null;
    let prevLat = depot.latitude;
    let prevLon = depot.longitude;
    let cursorMs = Date.parse(rt.depot_departure_utc);
    let distance = 0, duration = 0, penalty = 0;
    for (const stop of rt.stops) {
      const order = inputs.orders.find((o) => o.id === stop.order_id);
      const loc = order && inputs.locations.find((l) => l.id === order.delivery_location_id);
      if (!order || !loc) return null;
      const leg = haversineMeters(prevLat, prevLon, loc.latitude, loc.longitude);
      const travel = Math.max(300, Math.round(leg / 11.5));
      distance += leg;
      duration += travel;
      cursorMs += travel * 1000;
      const earliest = Date.parse(order.window_earliest_utc);
      const latest = Date.parse(order.window_latest_utc);
      if (cursorMs < earliest) {
        duration += Math.round((earliest - cursorMs) / 1000);
        cursorMs = earliest;
      }
      if (order.window_type === 'SOFT' && cursorMs > latest) {
        penalty += Math.round((cursorMs - latest) / 1000) * (order.lateness_penalty_rate ?? 0);
      }
      const service = order.service_duration_override_seconds ?? inputs.company.default_service_duration_seconds;
      duration += service;
      cursorMs += service * 1000;
      prevLat = loc.latitude;
      prevLon = loc.longitude;
    }
    const back = haversineMeters(prevLat, prevLon, depot.latitude, depot.longitude);
    distance += back;
    duration += Math.max(300, Math.round(back / 11.5));
    if (basis === 'configured_rates') {
      const vehicle = inputs.vehicles.find((v) => v.id === rt.vehicle_id);
      if (!vehicle || vehicle.fixed_cost_minor == null || vehicle.variable_cost_per_km_minor == null ||
          !Number.isFinite(vehicle.fixed_cost_minor) || !Number.isFinite(vehicle.variable_cost_per_km_minor)) return null;
      total += vehicle.fixed_cost_minor + Math.round(distance / 1000 * vehicle.variable_cost_per_km_minor) + penalty;
    } else {
      total += (basis === 'time_proxy' ? duration : basis === 'weighted_proxy' ? distance + duration : distance) + penalty;
    }
  }
  return Number.isFinite(total) ? total : null;
}

function solverObjective(routes: PlanRoute[], basis: CostBasis): number | null {
  if (basis === 'configured_rates' && routes.some((r) => r.estimated_cost_minor === null)) return null;
  return routes.reduce((sum, route) => {
    if (basis === 'configured_rates') return sum + (route.estimated_cost_minor ?? 0);
    const proxy = basis === 'time_proxy' ? route.total_duration_seconds :
      basis === 'weighted_proxy' ? route.total_distance_m + route.total_duration_seconds : route.total_distance_m;
    return sum + proxy + route.total_lateness_penalty;
  }, 0);
}

function configuredRouteCost(basis: CreatePlanningRunPayload['cost_basis'], vehicle: Vehicle,
  distance: number, penalty: number): number | null {
  if (basis !== 'configured_rates' || vehicle.fixed_cost_minor == null || vehicle.variable_cost_per_km_minor == null ||
      !Number.isFinite(vehicle.fixed_cost_minor) || !Number.isFinite(vehicle.variable_cost_per_km_minor)) return null;
  return vehicle.fixed_cost_minor + Math.round(distance / 1000 * vehicle.variable_cost_per_km_minor) + penalty;
}

function buildSyntheticPlan(
  runId: string,
  versionId: string,
  payload: CreatePlanningRunPayload,
  actorName: string,
  parentLabel?: string,
  inputs: PlanningInputs = capturePlanningInputs()
): { version: PlanVersion; run: PlanningRun } {
  validatePlanningSelection(payload, inputs);
  const selectedOrders = payload.order_ids
    .map((id) => inputs.orders.find((o) => o.id === id))
    .filter((o): o is Order => Boolean(o));

  // Resolve daily overrides per vehicle (available=false explicitly excludes with no fallback!)
  const resolvedVehicles = payload.vehicle_ids
    .map((id) => inputs.vehicles.find((v) => v.id === id))
    .filter((v): v is Vehicle => Boolean(v && v.active))
    .map((v) => {
      const ov = inputs.overrides.find(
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
        !inputs.company.active_dimensions.includes('weight') || rv.vehicle.max_weight_kg === null ||
        curW + (order.weight_kg ?? 0) <= rv.vehicle.max_weight_kg;
      const fitV =
        !inputs.company.active_dimensions.includes('volume') || rv.vehicle.max_volume_m3 === null ||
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
        latitude: inputs.locations.find((l) => l.id === order.delivery_location_id)?.latitude ?? 30.05,
        longitude: inputs.locations.find((l) => l.id === order.delivery_location_id)?.longitude ?? 31.25,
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
  const hardTwViolations: string[] = [];
  const softTwCapViolations: string[] = [];
  const maxDurationViolations: string[] = [];
  const shiftBoundViolations: string[] = [];
  const capacityViolations: string[] = [];
  const depotViolations: string[] = [];

  for (const rv of resolvedVehicles) {
    const orders = assignedByVehicle.get(rv.vehicle.id) ?? [];
    if (orders.length === 0) continue;
    const depot = inputs.depots.find((d) => d.id === rv.vehicle.depot_id);
    if (!depot) continue;

    const shift = resolveShiftWindow(payload.requested_date, rv.workWindow, inputs.company.timezone);
    if (!shift) {
      shiftBoundViolations.push('Invalid or unresolved shift for ' + rv.vehicle.id);
      continue;
    }
    const { start: shiftStartResolved, end: shiftEndResolved } = shift;
    const shiftStartMs = new Date(shiftStartResolved.utcIso).getTime();
    const shiftEndMs = new Date(shiftEndResolved.utcIso).getTime();

    let prevLat = depot.latitude;
    let prevLon = depot.longitude;
    let curEpoch = shiftStartMs;
    let cumW = 0;
    let cumV = 0;
    let rtDist = 0;
    let rtDrive = 0;
    let rtWait = 0;
    let rtService = 0;
    let rtLate = 0;
    let rtPenalty = 0;

    const stops = orders.map((o, idx) => {
      if (o.source_depot_id !== depot.id) {
        depotViolations.push(`${o.id} (expected depot ${o.source_depot_reference}, routed from ${depot.reference})`);
      }
      const loc = inputs.locations.find((l) => l.id === o.delivery_location_id);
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
      const latenessSec = curEpoch > latestMs ? Math.round((curEpoch - latestMs) / 1000) : 0;
      if (o.window_type === 'HARD' && latenessSec > 0) {
        hardTwViolations.push(`${o.id} (${latenessSec}s late on HARD window)`);
      } else if (
        o.window_type === 'SOFT' &&
        !o.uncapped_lateness &&
        o.max_allowed_lateness_seconds !== null &&
        latenessSec > o.max_allowed_lateness_seconds
      ) {
        softTwCapViolations.push(`${o.id} (${latenessSec}s > cap ${o.max_allowed_lateness_seconds}s)`);
      }
      const penalty =
        o.window_type === 'SOFT' ? latenessSec * (o.lateness_penalty_rate ?? 0) : 0;
      const svcSec = o.service_duration_override_seconds ?? inputs.company.default_service_duration_seconds;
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
    const returnMs = curEpoch + retSec * 1000;
    const returnIso = new Date(returnMs).toISOString();

    if (!Number.isFinite(rv.maxDuration) || rv.maxDuration <= 0 || rtDur > rv.maxDuration) {
      maxDurationViolations.push(`${rv.vehicle.reference} (${rtDur}s > max ${rv.maxDuration}s)`);
    }
    if (returnMs > shiftEndMs) {
      const overSec = Math.round((returnMs - shiftEndMs) / 1000);
      shiftBoundViolations.push(`${rv.vehicle.reference} (returns ${overSec}s after shift end ${rv.workWindow.end_hhmm})`);
    }
    if (
      inputs.company.active_dimensions.includes('weight') &&
      rv.vehicle.max_weight_kg !== null &&
      cumW > rv.vehicle.max_weight_kg
    ) {
      capacityViolations.push(`${rv.vehicle.reference} (${cumW.toFixed(2)} kg > ${rv.vehicle.max_weight_kg} kg)`);
    }
    if (
      inputs.company.active_dimensions.includes('volume') &&
      rv.vehicle.max_volume_m3 !== null &&
      cumV > rv.vehicle.max_volume_m3
    ) {
      capacityViolations.push(`${rv.vehicle.reference} (${cumV.toFixed(3)} m³ > ${rv.vehicle.max_volume_m3} m³)`);
    }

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
      depot_departure_utc: shiftStartResolved.utcIso,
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
      estimated_cost_minor: configuredRouteCost(payload.cost_basis, rv.vehicle, rtDist, rtPenalty),
      stops,
    });
  }

  const assignedIds = routes.flatMap((rt) => rt.stops.map((s) => s.order_id));
  const uniqueAssignedIds = new Set(assignedIds);
  const unassignedIds = new Set(unassigned.map((u) => u.order_id));
  const mandatoryUnassigned = unassigned.filter((u) => u.assignment_mode === 'MANDATORY').map((u) => u.order_id);
  const partitionDuplicates = assignedIds.length !== uniqueAssignedIds.size;
  const partitionOverlap = [...uniqueAssignedIds].some((id) => unassignedIds.has(id));
  const partitionComplete =
    uniqueAssignedIds.size + unassignedIds.size === payload.order_ids.length &&
    !partitionDuplicates &&
    !partitionOverlap;
  const partitionPassed = partitionComplete && mandatoryUnassigned.length === 0;
  for (const route of routes) {
    if (!payload.depot_ids.includes(route.depot_id)) depotViolations.push(route.depot_id + ' not selected');
  }
  const depotsPassed = depotViolations.length === 0;
  const capacityPassed = capacityViolations.length === 0;
  const twViolations = [
    ...hardTwViolations,
    ...softTwCapViolations,
    ...maxDurationViolations,
    ...shiftBoundViolations,
  ];
  const timeWindowsPassed = twViolations.length === 0;

  const outcome =
    routes.length === 0 && unassigned.length > 0
      ? 'INFEASIBLE'
      : unassigned.length > 0
        ? 'PARTIAL'
        : 'FEASIBLE';

  const OBJECTIVE_TOLERANCE = 1e-6;
  const objectiveValue = solverObjective(routes, payload.cost_basis);
  const recomputedObjective = recomputeObjectiveFromInputs(routes, inputs, payload.cost_basis);
  const objectiveDiff = objectiveValue === null || recomputedObjective === null ? null : recomputedObjective - objectiveValue;
  const objectivePassed = objectiveDiff !== null && Math.abs(objectiveDiff) <= OBJECTIVE_TOLERANCE;

  const checks = [
    {
      code: 'PARTITION',
      label: 'Partition completeness (assigned ∪ unassigned = selected)',
      passed: partitionPassed,
      detail: partitionPassed
        ? `${uniqueAssignedIds.size} assigned + ${unassignedIds.size} unassigned = ${selectedOrders.length} selected.`
        : `Partition check failed (complete=${partitionComplete}, unassigned MANDATORY: ${mandatoryUnassigned.join(', ') || 'none'}).`,
    },
    {
      code: 'DEPOTS',
      label: 'Fixed source depot integrity',
      passed: depotsPassed,
      detail: depotsPassed
        ? 'Every route preserves fixed source depot.'
        : `Depot mismatch: ${depotViolations.join('; ')}.`,
    },
    {
      code: 'CAPACITY',
      label: 'Active capacity dimensions (kg & m³)',
      passed: capacityPassed,
      detail: capacityPassed
        ? 'All vehicle peaks within active limits.'
        : `Capacity exceeded: ${capacityViolations.join('; ')}.`,
    },
    {
      code: 'TIME_WINDOWS',
      label: 'HARD/SOFT windows, max duration & shift bounds',
      passed: timeWindowsPassed,
      detail: timeWindowsPassed
        ? `All HARD windows, SOFT caps, max route durations, and shift bounds satisfied. Total SOFT lateness: ${totalLate} s.`
        : `Constraint violations: ${twViolations.join('; ')}.`,
    },
    {
      code: 'OBJECTIVE',
      label: 'Independent objective recomputation',
      passed: objectivePassed,
      detail: `Solver ${objectiveValue} vs recomputed ${recomputedObjective} (delta = ${objectiveDiff}).`,
    },
  ];
  const failedChecks = checks.filter((c) => !c.passed);
  const verificationPassed = failedChecks.length === 0;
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
    estimated_cost_minor: payload.cost_basis === 'configured_rates' && routes.length > 0 &&
      routes.every((r) => r.estimated_cost_minor !== null)
      ? routes.reduce((sum, r) => sum + (r.estimated_cost_minor ?? 0), 0) : null,
    cost_basis: payload.cost_basis,
    currency: payload.cost_basis === 'configured_rates' ? inputs.company.currency : null,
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
      outcome === 'INFEASIBLE' && shiftBoundViolations.length === 0
        ? {
            state: 'NOT_RUN',
            checks: [],
            objective_solver: null,
            objective_recomputed: null,
            objective_difference: null,
            failure_summary: null,
          }
        : {
            state: verificationPassed ? 'PASSED' : 'FAILED',
            checks,
            objective_solver: objectiveValue,
            objective_recomputed: recomputedObjective,
            objective_difference: objectiveDiff,
            failure_summary: verificationPassed
              ? null
              : failedChecks.map((c) => `${c.code}: ${c.detail}`).join(' | '),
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

/** Replay the edited stop order using the frozen mock matrix and planning inputs. */
function verifyEditedVersion(version: PlanVersion, run: PlanningRun, inputs: PlanningInputs): void {
  const violations: Record<string, string[]> = {
    PARTITION: [], DEPOTS: [], CAPACITY: [], TIME_WINDOWS: [], OBJECTIVE: [],
  };
  const seen = new Set<string>();
  const selected = new Set(run.selected_order_ids);
  for (const id of selected) {
    const order = inputs.orders.find((item) => item.id === id);
    const location = order && inputs.locations.find((item) => item.id === order.delivery_location_id);
    if (!order || !location || location.customer_id !== order.customer_id) {
      violations.PARTITION!.push('Invalid customer location for ' + id);
    }
  }
  const routes: PlanRoute[] = [];
  const usedVehicles = new Set<string>();
  for (const route of version.routes) {
    const vehicle = inputs.vehicles.find((v) => v.id === route.vehicle_id);
    const depot = inputs.depots.find((d) => d.id === route.depot_id);
    if (!vehicle || !depot || !run.selected_depot_ids.includes(route.depot_id) ||
        !run.selected_vehicle_ids.includes(route.vehicle_id) || vehicle.depot_id !== depot.id || !depot.active) {
      violations.DEPOTS!.push('Invalid vehicle or depot for ' + route.id);
      continue;
    }
    if (usedVehicles.has(vehicle.id)) violations.PARTITION!.push('Repeated vehicle ' + vehicle.id);
    usedVehicles.add(vehicle.id);
    const override = inputs.overrides.find((o) => o.vehicle_id === vehicle.id && o.service_date === run.requested_date);
    if (!vehicle.active || override?.available === false) violations.CAPACITY!.push('Unavailable vehicle ' + vehicle.id);
    const window = override?.work_window_override ?? vehicle.work_window;
    const maxDuration = override?.max_route_duration_override_seconds ?? vehicle.max_route_duration_seconds;
    const shift = resolveShiftWindow(run.requested_date, window, inputs.company.timezone);
    if (!shift) {
      violations.TIME_WINDOWS!.push('Invalid or unresolved shift for ' + vehicle.id);
      continue;
    }
    const { start, end } = shift;
    let cursor = Date.parse(start.utcIso);
    let lat = depot.latitude;
    let lon = depot.longitude;
    let distance = 0, drive = 0, wait = 0, service = 0, late = 0, penalty = 0, weight = 0, volume = 0;
    const stops: PlanRoute['stops'] = [];
    for (const stop of route.stops) {
      const order = inputs.orders.find((o) => o.id === stop.order_id);
      const location = order && inputs.locations.find((l) => l.id === order.delivery_location_id);
      if (!order || !location || !selected.has(stop.order_id) || seen.has(stop.order_id)) {
        violations.PARTITION!.push('Unknown or repeated stop ' + stop.order_id);
        continue;
      }
      seen.add(order.id);
      if (order.source_depot_id !== depot.id) violations.DEPOTS!.push(order.id + ' has a different source depot');
      if (!order.compatibility_tags.every((tag) => vehicle.compatibility_tags.includes(tag))) {
        violations.CAPACITY!.push('Incompatible vehicle for ' + order.id);
      }
      const leg = haversineMeters(lat, lon, location.latitude, location.longitude);
      const travel = Math.max(300, Math.round(leg / 11.5));
      cursor += travel * 1000;
      const arrival = cursor;
      const earliest = Date.parse(order.window_earliest_utc);
      const latest = Date.parse(order.window_latest_utc);
      if (!Number.isFinite(earliest) || !Number.isFinite(latest)) {
        violations.TIME_WINDOWS!.push('Invalid window ' + order.id);
      }
      const waitSec = Math.max(0, Math.round((earliest - cursor) / 1000));
      cursor += waitSec * 1000;
      const serviceStart = cursor;
      const lateness = Math.max(0, Math.round((cursor - latest) / 1000));
      if ((order.window_type === 'HARD' && lateness > 0) ||
          (order.window_type === 'SOFT' && !order.uncapped_lateness &&
            order.max_allowed_lateness_seconds !== null && lateness > order.max_allowed_lateness_seconds)) {
        violations.TIME_WINDOWS!.push('Window exceeded for ' + order.id);
      }
      const cost = order.window_type === 'SOFT' ? lateness * (order.lateness_penalty_rate ?? 0) : 0;
      const duration = order.service_duration_override_seconds ?? inputs.company.default_service_duration_seconds;
      cursor += duration * 1000;
      weight += order.weight_kg ?? 0;
      volume += order.volume_m3 ?? 0;
      distance += leg; drive += travel; wait += waitSec; service += duration; late += lateness; penalty += cost;
      stops.push({ ...stop, stop_sequence: stops.length + 1, latitude: location.latitude, longitude: location.longitude,
        arrival_utc: new Date(arrival).toISOString(), service_start_utc: new Date(serviceStart).toISOString(),
        departure_utc: new Date(cursor).toISOString(), wait_seconds: waitSec, service_seconds: duration,
        travel_seconds_from_prev: travel, distance_m_from_prev: leg,
        cumulative_weight_kg: weight, cumulative_volume_m3: volume, lateness_seconds: lateness, lateness_penalty: cost });
      lat = location.latitude; lon = location.longitude;
    }
    const returnDistance = haversineMeters(lat, lon, depot.latitude, depot.longitude);
    const returnTravel = Math.max(300, Math.round(returnDistance / 11.5));
    distance += returnDistance; drive += returnTravel;
    const returnMs = cursor + returnTravel * 1000;
    const duration = drive + wait + service;
    if (!Number.isFinite(maxDuration) || maxDuration <= 0 || duration > maxDuration || returnMs > Date.parse(end.utcIso)) {
      violations.TIME_WINDOWS!.push('Route duration or shift exceeded for ' + vehicle.id);
    }
    if ((inputs.company.active_dimensions.includes('weight') && vehicle.max_weight_kg !== null && weight > vehicle.max_weight_kg) ||
        (inputs.company.active_dimensions.includes('volume') && vehicle.max_volume_m3 !== null && volume > vehicle.max_volume_m3)) {
      violations.CAPACITY!.push('Capacity exceeded for ' + vehicle.id);
    }
    routes.push({ ...route, stops, depot_departure_utc: start.utcIso, depot_return_utc: new Date(returnMs).toISOString(),
      return_distance_m: returnDistance, return_travel_seconds: returnTravel, total_distance_m: distance,
      total_drive_seconds: drive, total_wait_seconds: wait, total_service_seconds: service,
      total_duration_seconds: duration, peak_weight_kg: weight, peak_volume_m3: volume,
      max_weight_kg: vehicle.max_weight_kg, max_volume_m3: vehicle.max_volume_m3,
      max_route_duration_seconds: maxDuration, total_lateness_seconds: late, total_lateness_penalty: penalty,
      estimated_cost_minor: configuredRouteCost(version.kpis.cost_basis, vehicle, distance, penalty) });
  }
  const unassigned = new Set<string>();
  for (const item of version.unassigned_orders) {
    if (!selected.has(item.order_id) || seen.has(item.order_id) || unassigned.has(item.order_id) ||
        inputs.orders.find((o) => o.id === item.order_id)?.assignment_mode === 'MANDATORY') {
      violations.PARTITION!.push('Invalid or mandatory unassigned order ' + item.order_id);
    }
    unassigned.add(item.order_id);
  }
  if (seen.size + unassigned.size !== run.selected_order_ids.length || !routes.length) {
    violations.PARTITION!.push('Selection is incomplete or has no candidate route.');
  }
  const objective = solverObjective(routes, version.kpis.cost_basis);
  const recomputed = recomputeObjectiveFromInputs(routes, inputs, version.kpis.cost_basis);
  const difference = objective === null || recomputed === null ? null : recomputed - objective;
  const OBJECTIVE_TOLERANCE = 1e-6;
  if (difference === null || !Number.isFinite(difference) || Math.abs(difference) > OBJECTIVE_TOLERANCE) {
    violations.OBJECTIVE!.push('Independent objective mismatch.');
  }
  const checks = Object.entries(violations).map(([code, errors]) => ({
    code, label: code, passed: errors.length === 0,
    detail: errors.length ? errors.join('; ') : 'Mock replay passed for ' + code + '.',
  }));
  const failed = checks.filter((c) => !c.passed);
  version.routes = routes;
  version.verification = { state: failed.length ? 'FAILED' : 'PASSED', checks,
    objective_solver: objective, objective_recomputed: recomputed, objective_difference: difference,
    failure_summary: failed.length ? failed.map((c) => c.code + ': ' + c.detail).join(' | ') : null };
  version.kpis = { ...version.kpis, served_count: seen.size, unassigned_count: unassigned.size, vehicles_used: routes.length,
    total_distance_m: routes.reduce((s, r) => s + r.total_distance_m, 0),
    total_duration_seconds: routes.reduce((s, r) => s + r.total_duration_seconds, 0),
    total_lateness_seconds: routes.reduce((s, r) => s + r.total_lateness_seconds, 0),
    total_lateness_penalty: routes.reduce((s, r) => s + r.total_lateness_penalty, 0),
    estimated_cost_minor: version.kpis.cost_basis === 'configured_rates' && routes.length &&
      routes.every((r) => r.estimated_cost_minor !== null)
      ? routes.reduce((s, r) => s + (r.estimated_cost_minor ?? 0), 0) : null };
  version.deterministic_summary = 'Mock haversine matrix replay; verification ' + version.verification.state +
    '. Distances, durations and penalties recomputed from the frozen inputs.';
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
    requireRequestBody(options.body);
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
    requireRequestBody(options.body);
    const patch = options.body as UpdateCompanySettingsPayload;
    if (patch.timezone !== undefined) {
      try {
        if (typeof patch.timezone !== 'string' || !patch.timezone.trim()) throw new RangeError();
        new Intl.DateTimeFormat(undefined, { timeZone: patch.timezone });
      } catch {
        throw createMockError(422, 'VALIDATION_ERROR', 'Invalid IANA timezone.');
      }
    }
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
    requireRequestBody(options.body);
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
    requireRequestBody(options.body);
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
    requireRequestBody(options.body);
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
    requireRequestBody(options.body);
    Object.assign(tpl, options.body, { updated_at: nowIso(), updated_by: actor.full_name });
    return clone(tpl) as T;
  }

  // ── Customers & Locations ──
  if (m === 'GET' && cleanPath === '/customers') {
    return clone(db.customers) as T;
  }
  if (m === 'POST' && cleanPath === '/customers') {
    requireRequestBody(options.body);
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
    requireRequestBody(options.body);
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
    requireRequestBody(options.body);
    const p = options.body as Partial<Location>;
    if (!db.customers.some((customer) => customer.id === p.customer_id)) {
      throw createMockError(422, 'VALIDATION_ERROR', 'A valid customer_id is required.');
    }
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
    requireRequestBody(options.body);
    const p = options.body as Partial<Location>;
    if (p.customer_id !== undefined) {
      if (!db.customers.some((customer) => customer.id === p.customer_id)) {
        throw createMockError(422, 'VALIDATION_ERROR', 'A valid customer_id is required.');
      }
      if (p.customer_id !== loc.customer_id && db.orders.some((order) => order.delivery_location_id === loc.id)) {
        throw createMockError(409, 'LOCATION_IN_USE', 'A location referenced by orders cannot change customer.');
      }
    }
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
    requireRequestBody(options.body);
    const p = options.body as Partial<Depot>;
    if (p.operating_window !== undefined) requireWorkWindow(p.operating_window);
    if (typeof p.latitude !== 'number' || typeof p.longitude !== 'number' || !isValidLatLon(p.latitude, p.longitude)) {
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
    requireRequestBody(options.body);
    const patch = options.body as Partial<Depot>;
    if (patch.operating_window !== undefined) requireWorkWindow(patch.operating_window);
    const next = { ...dep, ...patch };
    if (typeof next.latitude !== 'number' || typeof next.longitude !== 'number' || !isValidLatLon(next.latitude, next.longitude)) {
      throw createMockError(422, 'VALIDATION_ERROR', 'Depot coordinates must be finite WGS84 numbers.');
    }
    Object.assign(dep, patch, { updated_at: nowIso() });
    return clone(dep) as T;
  }

  if (m === 'GET' && cleanPath === '/vehicles') {
    return clone(db.vehicles) as T;
  }
  if (m === 'POST' && cleanPath === '/vehicles') {
    requireRequestBody(options.body);
    const p = options.body as Partial<Vehicle>;
    if (p.work_window !== undefined) requireWorkWindow(p.work_window);
    validateVehicleBounds(p);
    if (!db.depots.some((depot) => depot.id === p.depot_id)) {
      throw createMockError(422, 'VALIDATION_ERROR', 'A valid depot_id is required.');
    }
    const now = nowIso();
    const v: Vehicle = {
      id: shortId('veh'),
      reference: p.reference?.trim() || shortId('V').toUpperCase(),
      name: p.name?.trim() || 'New Vehicle',
      depot_id: p.depot_id!,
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
    if (!db.vehicles.some((vehicle) => vehicle.id === vid)) {
      throw createMockError(404, 'NOT_FOUND', 'Vehicle not found.');
    }
    requireRequestBody(options.body);
    const p = options.body as CreateVehicleDailyOverridePayload;
    if (p.work_window_override != null) requireWorkWindow(p.work_window_override);
    if (p.max_route_duration_override_seconds != null &&
        (!Number.isFinite(p.max_route_duration_override_seconds) || p.max_route_duration_override_seconds <= 0)) {
      throw createMockError(422, 'VALIDATION_ERROR', 'Maximum route duration override must be finite and positive.');
    }
    if (p.available !== false && p.work_window_override == null &&
        p.max_route_duration_override_seconds == null) {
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
      available: p.available ?? true,
      work_window_override: p.work_window_override ?? null,
      max_route_duration_override_seconds: p.max_route_duration_override_seconds ?? null,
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
    requireRequestBody(options.body);
    const patch = options.body as Partial<Vehicle>;
    if (patch.work_window !== undefined) requireWorkWindow(patch.work_window);
    validateVehicleBounds(patch);
    if (patch.depot_id !== undefined && !db.depots.some((depot) => depot.id === patch.depot_id)) {
      throw createMockError(422, 'VALIDATION_ERROR', 'A valid depot_id is required.');
    }
    Object.assign(v, patch, { updated_at: nowIso() });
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
    requireRequestBody(options.body);
    const p = options.body as CreateOrderPayload;
    validateManualOrder(p);
    const startResolved = resolveLocalToUtcIso(p.window_earliest_local, db.company.timezone, p.utc_offset);
    const endResolved = resolveLocalToUtcIso(p.window_latest_local, db.company.timezone, p.utc_offset);
    const worstDst = startResolved.dstStatus !== 'CLEAR' ? startResolved.dstStatus : endResolved.dstStatus;
    if (worstDst !== 'CLEAR' && !p.utc_offset) {
      throw createMockError(422, 'DST_REVIEW_REQUIRED', 'Ambiguous/non-existent DST local time requires explicit UTC offset.');
    }
    const cust = db.customers.find((c) => c.id === p.customer_id);
    const loc = db.locations.find((l) => l.id === p.delivery_location_id);
    const dep = db.depots.find((d) => d.id === p.source_depot_id);
    if (!cust || !loc || !dep || loc.customer_id !== cust.id) {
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
    requireRequestBody(options.body);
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

    const nextEarliest = p.window_earliest_local ?? order.window_earliest_local;
    const nextLatest = p.window_latest_local ?? order.window_latest_local;
    const windowsChanged = p.window_earliest_local !== undefined || p.window_latest_local !== undefined;
    const explicitOffsetArg = p.utc_offset !== undefined ? p.utc_offset :
      windowsChanged ? null : order.utc_offset;
    validateManualOrder({ ...order, ...p, window_earliest_local: nextEarliest,
      window_latest_local: nextLatest, utc_offset: explicitOffsetArg });
    const startResolved = resolveLocalToUtcIso(nextEarliest, db.company.timezone, explicitOffsetArg);
    const endResolved = resolveLocalToUtcIso(nextLatest, db.company.timezone, explicitOffsetArg);
    const nextDst = startResolved.dstStatus !== 'CLEAR' ? startResolved.dstStatus : endResolved.dstStatus;

    if (p.duplicate_resolution && order.duplicate_candidates.length > 0) {
      order.duplicate_candidates = order.duplicate_candidates.map((dc) => ({
        ...dc,
        resolution: p.duplicate_resolution!,
      }));
      if (p.duplicate_resolution === 'EXCLUDED_BY_USER') {
        order.status = 'CANCELLED';
        order.review_state = 'NEEDS_REVIEW';
      } else {
        const location = db.locations.find((loc) => loc.id === order.delivery_location_id);
        order.review_state = location?.review_state === 'NEEDS_REVIEW' ? 'NEEDS_REVIEW' : 'READY';
      }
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
        startResolved.dstStatus !== 'CLEAR' ? startResolved.offset : endResolved.offset;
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
    requireRequestBody(options.body);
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
    if (batch.rows.some((row) => row.committed_order_id)) {
      throw createMockError(409, 'IMPORT_ALREADY_PARTIALLY_COMMITTED', 'Committed rows cannot be remapped.');
    }
    requireRequestBody(options.body);
    const p = options.body as { column_map: Record<string, string>; save_as_template?: string };
    batch.column_map = { ...p.column_map };
    batch.mapping_template_mismatch = false;
    batch.status = 'REVIEWING';

    batch.rows = batch.rows.map((row) => {
      const mapped: ImportRow['accepted_values'] = {};
      for (const [target, srcHeader] of Object.entries(batch.column_map)) {
        if (srcHeader) mapped[target] = row.original_cells[srcHeader] ?? '';
      }
      return batch.entity_type === 'orders'
        ? { ...row, accepted_values: mapped }
        : { ...row, accepted_values: mapped, findings: [], duplicate_candidate: null, state: 'READY' as const };
    });
    if (batch.entity_type === 'orders') reconcileImportOrderRows(batch);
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
    requireRequestBody(options.body);
    const p = options.body as ReviewImportRowPayload;
    if (!p.reason?.trim()) {
      throw createMockError(422, 'VALIDATION_ERROR', 'A human review reason is required for every row decision.');
    }
    if (row.committed_order_id) throw createMockError(409, 'ROW_ALREADY_COMMITTED', 'This row was already committed.');
    const now = nowIso();
    row.accepted_values = { ...row.accepted_values, ...p.accepted_values };
    row.reviewed_by = actor.full_name;
    row.reviewed_at = now;
    row.review_reason = p.reason.trim();
    row.excluded = p.action === 'EXCLUDE';
    if (batch.entity_type === 'orders') {
      // Only the match set shown before this edit may be confirmed by this action.
      reconcileImportOrderRows(batch, p.action === 'CONFIRM_DISTINCT' ? rowNum : undefined);
    } else if (!row.excluded) {
      row.findings = row.findings.filter((f) => {
        if (f.code === 'POSSIBLE_DUPLICATE') {
          return Boolean(row.duplicate_candidate && row.duplicate_candidate.resolution === 'UNRESOLVED');
        }
        if (!f.field) return false;
        const val = row.accepted_values[f.field];
        return val === null || val === undefined || String(val).trim() === '';
      });
      row.state = row.findings.length ? 'NEEDS_REVIEW' : 'READY';
    }
    batch.counts = recomputeCounts(batch.rows);
    return clone(batch) as T;
  }
  const impCommitMatch = cleanPath.match(/^\/imports\/([^/]+)\/commit$/);
  if (m === 'POST' && impCommitMatch) {
    const batch = db.imports.find((x) => x.id === impCommitMatch[1]);
    if (!batch) throw createMockError(404, 'NOT_FOUND', 'Import batch not found.');
    const now = nowIso();
    let downgradedDuringCommit = 0;
    const readyRows = batch.rows.filter((r) => !r.excluded && r.state === 'READY' && !r.committed_order_id);
    for (const r of readyRows) {
      if (batch.entity_type === 'orders') {
        // Reconcile against current orders and all active rows before every insertion.
        // committed_order_id maps earlier insertions back to the same batch-row identity.
        reconcileImportOrderRows(batch);
        const { accepted, findings } = validateOrderImportRow(
          r.accepted_values, batch.column_map, r.duplicate_candidate
        );
        r.accepted_values = accepted;
        const { customer: cust, location: loc, depot: dep } = resolveOrderImportEntities(accepted);
        if (r.state !== 'READY' || findings.length > 0 || !cust || !loc || !dep) {
          r.findings = findings;
          r.state = 'NEEDS_REVIEW';
          downgradedDuringCommit += 1;
          continue;
        }
        const vals = accepted;
        const ref = String(vals.external_reference ?? '').trim() || null;
        const newId = `ORD-${1009 + db.orders.length}`;
        const wtType = String(vals.window_type).toUpperCase() === 'SOFT' ? 'SOFT' : 'HARD';
        const { requestedDate: reqDate, wStart, wEnd } = effectiveImportWindows(vals, now.slice(0, 10));
        const effectiveDstFindings = validateImportDstWindows(
          wStart, wEnd, String(vals.utc_offset ?? ''), batch.column_map
        );
        if (effectiveDstFindings.length > 0) {
          r.findings = [...r.findings, ...effectiveDstFindings];
          r.state = 'NEEDS_REVIEW';
          downgradedDuringCommit += 1;
          continue;
        }
        const offset = String(vals.utc_offset ?? '');
        const startResolved = resolveLocalToUtcIso(wStart, db.company.timezone,
          detectDstReviewLocal(wStart, db.company.timezone) === 'AMBIGUOUS' ? offset : null);
        const endResolved = resolveLocalToUtcIso(wEnd, db.company.timezone,
          detectDstReviewLocal(wEnd, db.company.timezone) === 'AMBIGUOUS' ? offset : null);
        const worstDst = startResolved.dstStatus !== 'CLEAR' ? startResolved.dstStatus : endResolved.dstStatus;
        const resolvedOffset =
          startResolved.dstStatus !== 'CLEAR' ? startResolved.offset : endResolved.offset;
        db.orders.unshift({
          id: newId,
          external_reference: ref,
          customer_id: cust.id,
          customer_name: cust.display_name,
          delivery_location_id: loc.id,
          delivery_location_label: loc.label,
          source_depot_id: dep.id,
          source_depot_reference: dep.reference,
          requested_date: reqDate,
          weight_kg: parseFiniteNonNegativeNumber(vals.weight_kg),
          volume_m3: parseFiniteNonNegativeNumber(vals.volume_m3),
          window_earliest_local: wStart,
          window_latest_local: wEnd,
          window_earliest_utc: startResolved.utcIso,
          window_latest_utc: endResolved.utcIso,
          dst_status: worstDst,
          utc_offset: resolvedOffset,
          window_type: wtType,
          max_allowed_lateness_seconds:
            wtType === 'SOFT' && parseBooleanFlag(vals.uncapped_lateness) !== true
              ? parseFiniteNonNegativeNumber(vals.max_allowed_lateness_seconds)
              : null,
          uncapped_lateness: wtType === 'SOFT' ? parseBooleanFlag(vals.uncapped_lateness) === true : false,
          lateness_penalty_rate:
            wtType === 'SOFT' ? parseFiniteNonNegativeNumber(vals.lateness_penalty_rate) : null,
          service_duration_override_seconds: null,
          compatibility_tags: ['standard'],
          assignment_mode:
            String(vals.assignment_mode ?? 'OPTIONAL').toUpperCase() === 'MANDATORY'
              ? 'MANDATORY'
              : 'OPTIONAL',
          status: 'OPEN',
          review_state: loc.review_state === 'NEEDS_REVIEW' ? 'NEEDS_REVIEW' : 'READY',
          source: `${r.file_name} / ${r.sheet} / row ${r.row_number}`,
          duplicate_candidates: [],
          created_at: now,
          updated_at: now,
        });
        r.committed_order_id = newId;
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
    if (batch.entity_type === 'orders') {
      reconcileImportOrderRows(batch);
      // Recheck effective defaults on every attempt, including rows already awaiting review.
      for (const row of batch.rows) {
        if (row.excluded || row.committed_order_id) continue;
        const { wStart, wEnd } = effectiveImportWindows(row.accepted_values, now.slice(0, 10));
        const findings = validateImportDstWindows(
          wStart, wEnd, String(row.accepted_values.utc_offset ?? ''), batch.column_map
        );
        for (const finding of findings) {
          if (!row.findings.some((f) => f.code === finding.code && f.field === finding.field)) {
            row.findings.push(finding);
          }
        }
        if (findings.length > 0) row.state = 'NEEDS_REVIEW';
      }
    }
    const unresolvedDuplicates = batch.rows.some((r) => !r.excluded && !r.committed_order_id &&
      currentImportCandidates(r).some((c) => c.resolution === 'UNRESOLVED'));
    batch.counts = recomputeCounts(batch.rows);
    const unresolvedDst = batch.rows.some((r) => !r.excluded && !r.committed_order_id &&
      r.findings.some((f) => f.code === 'DST_REVIEW_REQUIRED'));
    const remainingReview = batch.rows.some((r) => !r.excluded && !r.committed_order_id &&
      (r.state === 'NEEDS_REVIEW' || r.state === 'BLOCKED'));
    if (downgradedDuringCommit === 0 && !unresolvedDuplicates && !unresolvedDst && !remainingReview) {
      batch.status = 'COMMITTED';
      batch.committed_at = now;
    } else {
      batch.status = 'REVIEWING';
    }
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
    requireRequestBody(options.body);
    const p = options.body as CreatePlanningRunPayload;
    if (!p.order_ids?.length || !p.vehicle_ids?.length) {
      throw createMockError(422, 'VALIDATION_ERROR', 'Select at least one order and one vehicle.');
    }
    const runId = shortId('run');
    const verId = shortId('pv');
    const inputs = capturePlanningInputs();
    const { run, version } = buildSyntheticPlan(runId, verId, p, actor.full_name, undefined, inputs);
    db.planningSnapshots[verId] = inputs;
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
    requireRequestBody(options.body);
    const p = options.body as CreateScenarioPayload;
    const parentRef = parentRun.versions.find((v) => v.version_number === Number(scenarioMatch[2]));
    const parentVer = parentRef ? db.versions[parentRef.id] : undefined;
    if (!parentVer) throw createMockError(404, 'NOT_FOUND', 'Parent plan version not found.');
    if (parentVer.id !== p.parent_plan_version_id || parentVer.run_id !== parentRun.id) {
      throw createMockError(409, 'PARENT_VERSION_MISMATCH', 'Parent version must match the requested run and version.');
    }
    const inputs = clone(db.planningSnapshots[parentVer.id] ?? capturePlanningInputs());
    // New selections may have been created after the parent snapshot.
    for (const id of p.added_order_ids ?? []) {
      if (inputs.orders.some((order) => order.id === id)) continue;
      const order = db.orders.find((item) => item.id === id);
      if (!order) continue;
      inputs.orders.push(clone(order));
      const location = db.locations.find((item) => item.id === order.delivery_location_id);
      if (location && !inputs.locations.some((item) => item.id === location.id)) inputs.locations.push(clone(location));
      const depot = db.depots.find((item) => item.id === order.source_depot_id);
      if (depot && !inputs.depots.some((item) => item.id === depot.id)) inputs.depots.push(clone(depot));
    }
    for (const id of p.vehicle_ids ?? []) {
      if (inputs.vehicles.some((vehicle) => vehicle.id === id)) continue;
      const vehicle = db.vehicles.find((item) => item.id === id);
      if (!vehicle) continue;
      inputs.vehicles.push(clone(vehicle));
      const depot = db.depots.find((item) => item.id === vehicle.depot_id);
      if (depot && !inputs.depots.some((item) => item.id === depot.id)) inputs.depots.push(clone(depot));
    }
    for (const [id, duration] of Object.entries(p.service_duration_overrides ?? {})) {
      const order = inputs.orders.find((o) => o.id === id);
      if (!order || !Number.isFinite(duration) || duration < 0) {
        throw createMockError(422, 'VALIDATION_ERROR', 'Invalid service duration override.');
      }
      order.service_duration_override_seconds = duration;
    }
    if (p.vehicle_daily_overrides !== undefined && !isPlainObject(p.vehicle_daily_overrides)) {
      throw createMockError(422, 'VALIDATION_ERROR', 'Vehicle daily overrides must be an object.');
    }
    for (const [id, patch] of Object.entries(p.vehicle_daily_overrides ?? {})) {
      if (!isPlainObject(patch)) throw createMockError(422, 'VALIDATION_ERROR', 'Each vehicle daily override must be an object.');
      if (patch.work_window_override != null) requireWorkWindow(patch.work_window_override);
      if (!inputs.vehicles.some((v) => v.id === id) ||
          (patch.max_route_duration_override_seconds != null &&
            (!Number.isFinite(patch.max_route_duration_override_seconds) || patch.max_route_duration_override_seconds <= 0))) {
        throw createMockError(422, 'VALIDATION_ERROR', 'Invalid vehicle daily override.');
      }
      const existing = inputs.overrides.find((o) => o.vehicle_id === id && o.service_date === parentRun.requested_date);
      const next: VehicleDailyOverride = {
        id: existing?.id ?? shortId('ovr'), vehicle_id: id, service_date: parentRun.requested_date,
        available: patch.available ?? existing?.available ?? true,
        work_window_override: patch.work_window_override === undefined ? existing?.work_window_override ?? null : patch.work_window_override,
        max_route_duration_override_seconds: patch.max_route_duration_override_seconds === undefined
          ? existing?.max_route_duration_override_seconds ?? null : patch.max_route_duration_override_seconds,
        note: existing?.note ?? null, actor: actor.full_name, updated_at: nowIso(),
      };
      inputs.overrides = inputs.overrides.filter((o) => !(o.vehicle_id === id && o.service_date === parentRun.requested_date));
      inputs.overrides.push(next);
    }
    const baseIds = new Set([
      ...parentVer.routes.flatMap((route) => route.stops.map((stop) => stop.order_id)),
      ...parentVer.unassigned_orders.filter((order) => order.resolution?.action !== 'exclude').map((order) => order.order_id),
    ]);
    const excluded = new Set(p.excluded_order_ids ?? []);
    const parentModes = new Map([
      ...parentVer.unassigned_orders.map((order) => [order.order_id, order.assignment_mode] as const),
      ...parentVer.routes.flatMap((route) => route.stops.map((stop) => [stop.order_id, stop.assignment_mode] as const)),
    ]);
    if ([...excluded].some((id) => !baseIds.has(id) || parentModes.get(id) === 'MANDATORY' ||
      inputs.orders.find((order) => order.id === id)?.assignment_mode === 'MANDATORY')) {
      throw createMockError(409, 'MANDATORY_ORDER', 'Only selected optional orders may be excluded.');
    }
    const orderIds = Array.from(new Set([
      ...[...baseIds].filter((id) => !excluded.has(id)),
      ...(p.added_order_ids ?? []),
    ]));
    const vehicleIds = p.vehicle_ids ?? parentRun.selected_vehicle_ids;
    const policyOverride = p.objective_policy_override;
    const policyBases = new Map<string, CostBasis>([
      ['pol-distance-proxy', 'distance_proxy'],
      ['pol-time-proxy', 'time_proxy'],
      ['pol-weighted-proxy', 'weighted_proxy'],
      ['pol-configured-rates', 'configured_rates'],
    ]);
    const overrideBasis = policyOverride === undefined ? undefined :
      policyOverride === db.company.objective_policy.policy_id ? db.company.objective_policy.cost_basis :
      policyBases.get(policyOverride);
    if (policyOverride !== undefined && !overrideBasis) {
      throw createMockError(422, 'VALIDATION_ERROR', 'Unknown objective policy override.');
    }
    const depotIds = Array.from(new Set([
      ...parentRun.selected_depot_ids,
      ...inputs.orders.filter((order) => orderIds.includes(order.id)).map((order) => order.source_depot_id),
      ...inputs.vehicles.filter((vehicle) => vehicleIds.includes(vehicle.id)).map((vehicle) => vehicle.depot_id),
    ]));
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
        depot_ids: depotIds,
        objective_policy_id: p.objective_policy_override ?? parentRun.objective_policy_id,
        cost_basis: overrideBasis ?? parentRun.cost_basis,
        solver_time_seconds: p.solver_time_seconds ?? parentRun.solver_time_seconds,
      },
      actor.full_name,
      parentRun.id + ' v' + parentVer.version_number,
      inputs
    );
    run.parent_run_id = parentRun.id;
    run.parent_plan_version_id = parentVer.id;
    run.scenario_label = p.scenario_label;
    run.idempotency_key = options.idempotencyKey;
    db.versions[childVerId] = version;
    db.planningSnapshots[childVerId] = inputs;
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
    if (run.job.status !== 'COMPLETED') {
      throw createMockError(409, 'JOB_NOT_COMPLETED', 'Planning job is not complete.');
    }
    if (priorVer.approval.state === 'SUPERSEDED' || priorVer.version_number !== run.latest_version_number) {
      throw createMockError(409, 'VERSION_SUPERSEDED', 'Only the latest plan version can be edited.');
    }
    requireRequestBody(options.body);
    const p = options.body as EditPlanVersionPayload;
    if (!p.edit_note?.trim()) {
      throw createMockError(422, 'VALIDATION_ERROR', 'An edit reason/note is required to create a new plan version.');
    }
    // Enforce contract invariant #1 BEFORE marking any prior version SUPERSEDED:
    // MANDATORY orders cannot be excluded during a plan version edit.
    if (p.excluded_order_ids?.length) {
      const priorStops = priorVer.routes.flatMap((rt) => rt.stops);
      const snapshot = db.planningSnapshots[priorVer.id];
      const mandatoryIds = p.excluded_order_ids.filter((oid) => {
        const mode = priorStops.find((stop) => stop.order_id === oid)?.assignment_mode ??
          priorVer.unassigned_orders.find((order) => order.order_id === oid)?.assignment_mode ??
          snapshot?.orders.find((order) => order.id === oid)?.assignment_mode;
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
              const ord = db.planningSnapshots[priorVer.id]?.orders.find((o) => o.id === s.order_id);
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
    db.planningSnapshots[newVerId] = clone(db.planningSnapshots[priorVer.id] ?? capturePlanningInputs());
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

  const verifyMatch = cleanPath.match(/^\/planning-runs\/([^/]+)\/versions\/(\d+)\/verify$/);
  if (m === 'POST' && verifyMatch) {
    const run = db.runs.find((r) => r.id === verifyMatch[1]);
    const ref = run?.versions.find((v) => v.version_number === Number(verifyMatch[2]));
    const version = ref ? db.versions[ref.id] : undefined;
    if (!run || !ref || !version) throw createMockError(404, 'NOT_FOUND', 'Plan version not found.');
    if (run.job.status !== 'COMPLETED') throw createMockError(409, 'JOB_NOT_COMPLETED', 'Planning job is not complete.');
    if (version.approval.state === 'SUPERSEDED' || version.verification.state !== 'PENDING') {
      throw createMockError(409, 'VERSION_NOT_PENDING', 'Only a pending current version can be verified.');
    }
    const inputs = db.planningSnapshots[version.id] ?? capturePlanningInputs();
    verifyEditedVersion(version, run, inputs);
    ref.verification_state = version.verification.state;
    if (run.latest_version_number === version.version_number) {
      run.latest_verification_state = version.verification.state;
      run.summary_kpis = version.kpis;
    }
    db.runEvents[run.id] = [...(db.runEvents[run.id] ?? []), {
      id: shortId('evt'), run_id: run.id, plan_version_id: version.id, stage: 'VERIFYING',
      event_type: 'VERIFICATION_' + version.verification.state,
      message: version.deterministic_summary, actor: 'SolutionVerifier', created_at: nowIso(),
    }];
    return clone(version) as T;
  }

  const unassMatch = cleanPath.match(/^\/planning-runs\/([^/]+)\/versions\/(\d+)\/unassigned-resolutions$/);
  if (m === 'POST' && unassMatch) {
    const run = db.runs.find((r) => r.id === unassMatch[1]);
    const verNum = Number(unassMatch[2]);
    const vRef = run?.versions.find((v) => v.version_number === verNum);
    const ver = vRef ? db.versions[vRef.id] : undefined;
    if (!run || !ver) throw createMockError(404, 'NOT_FOUND', 'Plan version not found.');
    if (run.job.status !== 'COMPLETED') {
      throw createMockError(409, 'JOB_NOT_COMPLETED', 'Planning job is not complete.');
    }
    if (ver.approval.state === 'SUPERSEDED') {
      throw createMockError(409, 'VERSION_SUPERSEDED', 'Cannot resolve a superseded version.');
    }
    if (ver.approval.state === 'APPROVED') {
      throw createMockError(409, 'VERSION_ALREADY_APPROVED', 'Cannot resolve an approved version.');
    }
    requireRequestBody(options.body);
    const p = options.body as UnassignedResolutionPayload;
    if (!Array.isArray(p.items) || p.items.some((item) =>
      !item || !['replan', 'defer', 'exclude'].includes(item.action) ||
      typeof item.note !== 'string' || !item.note.trim())) {
      throw createMockError(422, 'VALIDATION_ERROR', 'Every resolution requires a valid action and a nonempty note.');
    }
    const now = nowIso();
    for (const item of p.items) {
      const target = ver.unassigned_orders.find((u) => u.order_id === item.order_id);
      if (target) {
        target.resolution = {
          action: item.action,
          actor: actor.full_name,
          note: item.note.trim(),
          resolved_at: now,
        };
      }
    }
    const remaining = ver.unassigned_orders.filter((u) => !u.resolution).length;
    if (ver.version_number === run.latest_version_number) run.unresolved_unassigned_count = remaining;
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
    if (run.job.status !== 'COMPLETED') {
      throw createMockError(409, 'JOB_NOT_COMPLETED', 'Wait for the planning job to complete before deciding approval.');
    }
    if (ver.approval.state === 'SUPERSEDED') {
      throw createMockError(409, 'VERSION_SUPERSEDED', 'Cannot approve or reject a superseded plan version.');
    }
    requireRequestBody(options.body);
    const p = options.body as ApprovalDecisionPayload;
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
          { id: shortId('evt'), run_id: run.id, plan_version_id: run.versions[0]?.id ?? null, stage: 'COMPLETED', event_type: 'VERIFICATION_' + run.latest_verification_state,
            message: 'Run completed (' + run.latest_solver_outcome + ', verification=' + run.latest_verification_state + ').', actor: 'SolutionVerifier', created_at: now },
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
