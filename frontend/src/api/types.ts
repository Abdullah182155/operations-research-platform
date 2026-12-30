// Canonical Stage 1 API & Domain Types
// Aligned strictly to planning/data-and-api-contracts.md and parallel Task A contract.

export type Locale = 'en' | 'ar';
export type Role = 'COMPANY_ADMIN' | 'DISPATCHER';
export type CapacityDimension = 'weight' | 'volume';
export type WindowType = 'HARD' | 'SOFT';
export type AssignmentMode = 'MANDATORY' | 'OPTIONAL';
export type LocationReviewState = 'CONFIRMED' | 'NEEDS_REVIEW';
export type ImportEntityType = 'orders' | 'vehicles' | 'depots';
export type ImportRowState = 'READY' | 'NEEDS_REVIEW' | 'BLOCKED';
export type OrderStatus = 'OPEN' | 'IN_PROGRESS' | 'PLANNED' | 'COMPLETED' | 'CANCELLED' | 'DEFERRED';
export type ExportFormat = 'pdf' | 'xlsx';
export type UnassignedResolutionAction = 'replan' | 'defer' | 'exclude';

// ── 4 SEPARATED STATE DIMENSIONS (NEVER FLATTEN) ──
export type JobStatus =
  | 'QUEUED'
  | 'VALIDATING'
  | 'MATRIX'
  | 'SOLVING'
  | 'VERIFYING'
  | 'EXPLAINING'
  | 'COMPLETED'
  | 'FAILED'
  | 'CANCELLED';

export type SolverOutcome =
  | 'OPTIMAL'
  | 'FEASIBLE'
  | 'PARTIAL'
  | 'INFEASIBLE'
  | 'TIMEOUT_WITH_CANDIDATE'
  | 'TIMEOUT_NO_CANDIDATE'
  | 'INVALID'
  | 'NO_SOLUTION';

export type VerificationState = 'PENDING' | 'PASSED' | 'FAILED' | 'NOT_RUN';

export type ApprovalState =
  | 'NOT_REQUIRED'
  | 'PENDING_REVIEW'
  | 'APPROVED'
  | 'REJECTED'
  | 'SUPERSEDED';

export type UnassignedReasonCode =
  | 'EXCEEDS_MAX_VEHICLE_CAPACITY'
  | 'TIME_WINDOW_UNREACHABLE'
  | 'NO_COMPATIBLE_VEHICLE'
  | 'AGGREGATE_CAPACITY_DEFICIT'
  | 'FAILED_INSERTION_INTO_CURRENT_ROUTES'
  | 'SOLVER_LEFT_UNASSIGNED'
  | 'UNKNOWN_DIAGNOSTIC';

export type CostBasis = 'configured_rates' | 'distance_proxy' | 'time_proxy' | 'weighted_proxy';

// ── Error Envelope ──
export interface ApiErrorDetail {
  path: string;
  source?: string | null;
  code: string;
  message: string;
}

export interface ApiErrorBody {
  code: string;
  message: string;
  request_id: string;
  details: ApiErrorDetail[];
}

export interface ApiErrorEnvelope {
  error: ApiErrorBody;
}

// ── Auth & Company ──
export interface UserProfile {
  id: string;
  email: string;
  full_name: string;
  locale: Locale;
  active: boolean;
}

export interface Membership {
  id: string;
  company_id: string;
  user_id: string;
  email: string;
  full_name: string;
  roles: Role[];
  active: boolean;
  created_at: string;
  updated_at: string;
  password_reset_at?: string | null;
}

export interface CreateMembershipPayload {
  email: string;
  full_name: string;
  roles: Role[];
  temporary_password: string;
}

export interface UpdateMembershipPayload {
  full_name?: string;
  roles?: Role[];
  active?: boolean;
  reset_password?: string;
}

export interface ObjectivePolicyConfig {
  policy_id: string;
  label: string;
  cost_basis: CostBasis;
  currency: string | null;
  default_solver_time_seconds: number;
  note: string;
}

export interface SoftWindowDefaults {
  default_window_type: WindowType | null; // Must stay explicit at order entry; null forces selection
  max_allowed_lateness_seconds: number | null;
  uncapped_lateness: boolean;
  lateness_penalty_rate: number; // minor currency or proxy units per second late
}

export interface RetentionConfig {
  auto_delete_enabled: boolean; // false by default (owner-approved 2026-12-18)
  retention_days: number | null;
  note: string;
}

export interface Company {
  id: string;
  name: string;
  code: string;
  timezone: string;
  default_locale: Locale;
  active_dimensions: CapacityDimension[];
  default_service_duration_seconds: number;
  currency: string | null;
  objective_policy: ObjectivePolicyConfig;
  soft_window_defaults: SoftWindowDefaults;
  retention: RetentionConfig;
  ai_mode: 'disabled' | 'optional_local';
  created_at: string;
  updated_at: string;
}

export interface UpdateCompanySettingsPayload {
  name?: string;
  timezone?: string;
  default_locale?: Locale;
  active_dimensions?: CapacityDimension[];
  default_service_duration_seconds?: number;
  currency?: string | null;
  objective_policy?: ObjectivePolicyConfig;
  soft_window_defaults?: SoftWindowDefaults;
  retention?: RetentionConfig;
}

export interface MeResponse {
  user: UserProfile;
  company_id: string; // Always server-derived from authenticated membership
  roles: Role[];
}

export interface LoginPayload {
  email: string;
  password: string;
}

export interface LoginResponse {
  access_token: string;
  token_type: string;
  me: MeResponse;
}

// ── Saved Import Mapping Templates ──
export interface ImportMappingTemplate {
  id: string;
  name: string;
  entity_type: ImportEntityType;
  version: number;
  expected_headers: string[];
  column_map: Record<string, string>; // target_field -> source_header
  active: boolean;
  updated_at: string;
  updated_by: string;
}

// ── Customers & Locations (Distinct) ──
export interface Customer {
  id: string;
  external_reference: string | null;
  display_name: string;
  phone: string | null;
  source: string;
  created_at: string;
  updated_at: string;
}

export interface Location {
  id: string;
  customer_id: string;
  customer_name?: string;
  label: string;
  address: string | null;
  latitude: number;
  longitude: number;
  review_state: LocationReviewState;
  source: string;
  confirmed_by: string | null;
  confirmed_at: string | null;
  created_at: string;
  updated_at: string;
}

// ── Depots, Vehicles & Daily Overrides ──
export interface TimeWindowLocal {
  earliest: string; // ISO local datetime or HH:mm
  latest: string;
  timezone?: string;
  dst_status?: 'CLEAR' | 'AMBIGUOUS' | 'NON_EXISTENT';
  utc_offset?: string | null;
}

export interface Depot {
  id: string;
  reference: string;
  name: string;
  latitude: number;
  longitude: number;
  operating_window: { start_hhmm: string; end_hhmm: string };
  address: string | null;
  source: string;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export interface Vehicle {
  id: string;
  reference: string;
  name: string;
  depot_id: string;
  max_weight_kg: number | null;
  max_volume_m3: number | null;
  work_window: { start_hhmm: string; end_hhmm: string };
  max_route_duration_seconds: number;
  fixed_cost_minor: number | null;
  variable_cost_per_km_minor: number | null;
  compatibility_tags: string[];
  active: boolean;
  created_at: string;
  updated_at: string;
}

export interface VehicleDailyOverride {
  id: string;
  vehicle_id: string;
  service_date: string; // YYYY-MM-DD
  available: boolean; // false explicitly excludes vehicle with no fallback
  work_window_override: { start_hhmm: string; end_hhmm: string } | null; // null inherits regular
  max_route_duration_override_seconds: number | null; // null inherits regular
  note: string | null;
  actor: string;
  updated_at: string;
}

export interface CreateVehicleDailyOverridePayload {
  service_date: string;
  available?: boolean;
  work_window_override: { start_hhmm: string; end_hhmm: string } | null;
  max_route_duration_override_seconds: number | null;
  note?: string | null;
}

// ── Orders & Revision Provenance ──
export interface DuplicateCandidate {
  existing_order_id: string;
  existing_external_reference: string | null;
  existing_status: OrderStatus;
  existing_requested_date: string;
  match_basis: 'EXTERNAL_REFERENCE' | 'CUSTOMER_LOCATION_DATE';
  resolution: 'UNRESOLVED' | 'CONFIRMED_DISTINCT' | 'EXCLUDED_BY_USER';
}

export interface OrderRevision {
  id: string;
  order_id: string;
  field: string;
  original_value: string | null;
  accepted_value: string | null;
  unit: string | null;
  source: string; // MANUAL, file/sheet/row/column, API
  actor: string;
  reason: string;
  created_at: string;
}

export interface Order {
  id: string;
  external_reference: string | null;
  customer_id: string;
  customer_name: string;
  delivery_location_id: string;
  delivery_location_label: string;
  source_depot_id: string;
  source_depot_reference: string;
  requested_date: string; // YYYY-MM-DD
  weight_kg: number | null;
  volume_m3: number | null;
  window_earliest_local: string; // YYYY-MM-DDTHH:mm
  window_latest_local: string;
  window_earliest_utc: string;
  window_latest_utc: string;
  dst_status: 'CLEAR' | 'AMBIGUOUS' | 'NON_EXISTENT';
  utc_offset: string;
  window_type: WindowType;
  max_allowed_lateness_seconds: number | null;
  uncapped_lateness: boolean;
  lateness_penalty_rate: number | null;
  service_duration_override_seconds: number | null;
  compatibility_tags: string[];
  assignment_mode: AssignmentMode;
  status: OrderStatus;
  review_state: ImportRowState;
  source: string;
  duplicate_candidates: DuplicateCandidate[];
  created_at: string;
  updated_at: string;
}

export interface CreateOrderPayload {
  external_reference?: string | null;
  customer_id: string;
  delivery_location_id: string;
  source_depot_id: string;
  requested_date: string;
  weight_kg: number | null;
  volume_m3: number | null;
  window_earliest_local: string;
  window_latest_local: string;
  utc_offset?: string | null;
  window_type: WindowType;
  max_allowed_lateness_seconds: number | null;
  uncapped_lateness: boolean;
  lateness_penalty_rate: number | null;
  service_duration_override_seconds: number | null;
  compatibility_tags: string[];
  assignment_mode: AssignmentMode;
  reason?: string;
}

// ── CSV/XLSX Import Batches & Rows ──
export interface ImportFieldFinding {
  column: string;
  field: string | null;
  original_value: string;
  code: string;
  message: string;
  suggestion?: string | null;
}

export interface ImportBatchDuplicateCandidate {
  batch_id: string;
  batch_row_number: number;
  match_key: string;
  match_basis: DuplicateCandidate['match_basis'];
  resolution: DuplicateCandidate['resolution'];
}

export type ImportDuplicateCandidate = DuplicateCandidate | ImportBatchDuplicateCandidate;

export interface ImportRow {
  row_number: number;
  sheet: string;
  file_name: string;
  original_cells: Record<string, string>;
  accepted_values: Record<string, string | number | boolean | null>;
  state: ImportRowState;
  findings: ImportFieldFinding[];
  duplicate_candidate: ImportDuplicateCandidate | null;
  /** All current matches. Older responses may provide only duplicate_candidate. */
  import_duplicate_candidates?: ImportDuplicateCandidate[];
  /** Mock provenance for a previously materialized batch row. */
  committed_order_id?: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_reason: string | null;
  excluded: boolean;
}

export interface ImportBatch {
  id: string;
  entity_type: ImportEntityType;
  file_name: string;
  file_checksum: string;
  sheet_names: string[];
  selected_sheet: string;
  headers: string[];
  mapping_template_id: string | null;
  mapping_template_mismatch: boolean;
  column_map: Record<string, string>; // target_field -> source_header
  ai_draft_used: boolean;
  status: 'MAPPING' | 'REVIEWING' | 'COMMITTED';
  counts: { ready: number; needs_review: number; blocked: number; excluded: number };
  rows: ImportRow[];
  uploaded_by: string;
  uploaded_at: string;
  committed_at: string | null;
}

export interface CreateImportPayload {
  entity_type: ImportEntityType;
  file_name: string;
  sheet_names: string[];
  selected_sheet: string;
  headers: string[];
  raw_rows: Record<string, string>[];
  mapping_template_id?: string | null;
}

export interface ReviewImportRowPayload {
  accepted_values: Record<string, string | number | boolean | null>;
  reason: string;
  action: 'ACCEPT' | 'EXCLUDE' | 'CONFIRM_DISTINCT';
}

// ── AI Draft Envelope (Non-executable) ──
export interface AiDraftEnvelope {
  draft_type: 'COLUMN_MAPPING' | 'CONSTRAINT_DRAFT' | 'RESULT_NARRATIVE';
  proposals: Record<string, unknown>;
  constraint_trace: Array<{
    rule_id: string;
    source_quote: string;
    constraint_type: string;
    parameters: Record<string, unknown>;
  }>;
  ambiguities: string[];
  missing_fields: string[];
  provider: string;
  model: string;
  version: string;
  review_state: 'DRAFT' | 'ACCEPTED' | 'EDITED' | 'REJECTED';
}

// ── Planning Runs, Versions, Routes, Verification & Scenarios ──
export interface JobStageTiming {
  stage: JobStatus;
  started_at: string;
  ended_at: string | null;
  duration_seconds: number | null;
}

export interface VerificationCheck {
  code: string;
  label: string;
  passed: boolean;
  detail: string;
}

export interface RouteStop {
  stop_sequence: number;
  order_id: string;
  order_reference: string | null;
  customer_name: string;
  location_label: string;
  latitude: number;
  longitude: number;
  arrival_utc: string;
  service_start_utc: string;
  departure_utc: string;
  wait_seconds: number;
  service_seconds: number;
  travel_seconds_from_prev: number;
  distance_m_from_prev: number;
  cumulative_weight_kg: number;
  cumulative_volume_m3: number;
  window_type: WindowType;
  window_earliest_utc: string;
  window_latest_utc: string;
  lateness_seconds: number;
  lateness_penalty: number;
  assignment_mode: AssignmentMode;
}

export interface PlanRoute {
  id: string;
  vehicle_id: string;
  vehicle_reference: string;
  vehicle_name: string;
  depot_id: string;
  depot_reference: string;
  depot_latitude: number;
  depot_longitude: number;
  depot_departure_utc: string;
  depot_return_utc: string;
  return_travel_seconds: number;
  return_distance_m: number;
  total_drive_seconds: number;
  total_wait_seconds: number;
  total_service_seconds: number;
  total_duration_seconds: number; // drive + wait + service + return
  total_distance_m: number;
  peak_weight_kg: number;
  peak_volume_m3: number;
  max_weight_kg: number | null;
  max_volume_m3: number | null;
  max_route_duration_seconds: number;
  total_lateness_seconds: number;
  total_lateness_penalty: number;
  estimated_cost_minor: number | null;
  stops: RouteStop[];
}

export interface UnassignedResolution {
  action: UnassignedResolutionAction;
  actor: string;
  note: string;
  resolved_at: string;
}

export interface UnassignedOrder {
  order_id: string;
  order_reference: string | null;
  customer_name: string;
  location_label: string;
  latitude: number;
  longitude: number;
  source_depot_reference: string;
  assignment_mode: AssignmentMode;
  weight_kg: number | null;
  volume_m3: number | null;
  window_type: WindowType;
  reason_code: UnassignedReasonCode;
  evidence: string;
  counterfactual_performed: boolean;
  counterfactual_scope: 'LOCAL_TO_RETURNED_ROUTES' | 'PRECHECK_GLOBAL' | 'NONE';
  resolution: UnassignedResolution | null;
}

export interface PlanKpis {
  selected_order_count: number;
  served_count: number;
  unassigned_count: number;
  vehicles_used: number;
  total_distance_m: number;
  total_duration_seconds: number;
  total_lateness_seconds: number;
  total_lateness_penalty: number;
  estimated_cost_minor: number | null;
  cost_basis: CostBasis;
  currency: string | null;
}

export interface ApprovalRecord {
  state: ApprovalState;
  approver: string | null;
  decided_at: string | null;
  note: string | null;
  plan_version_id: string;
  superseded_by_version_id: string | null;
}

export interface PlanVersion {
  id: string;
  run_id: string;
  version_number: number;
  created_at: string;
  created_by: string;
  edit_note: string | null;
  solver: {
    outcome: SolverOutcome;
    candidate_found: boolean;
    optimality_proven: boolean;
    adapter: string;
    version: string;
    native_status: string;
    time_limit_seconds: number;
    elapsed_seconds: number;
  };
  verification: {
    state: VerificationState;
    checks: VerificationCheck[];
    objective_solver: number | null;
    objective_recomputed: number | null;
    objective_difference: number | null;
    failure_summary: string | null;
  };
  approval: ApprovalRecord;
  routes: PlanRoute[];
  unassigned_orders: UnassignedOrder[];
  kpis: PlanKpis;
  provenance: {
    snapshot_hash: string;
    matrix_hash: string;
    matrix_provider: string;
    matrix_profile: string;
    matrix_version: string;
    objective_policy: string;
    cost_basis: CostBasis;
    schema_version: string;
  };
  deterministic_summary: string;
  ai_narrative_draft: AiDraftEnvelope | null;
}

export interface PlanningRun {
  id: string;
  label: string;
  requested_date: string;
  idempotency_key: string;
  parent_run_id: string | null;
  parent_plan_version_id: string | null;
  scenario_label: string | null;
  requested_by: string;
  created_at: string;
  job: {
    status: JobStatus;
    failed_stage: JobStatus | null;
    error_code: string | null;
    error_message: string | null;
    stage_timings: JobStageTiming[];
  };
  selected_order_ids: string[];
  selected_vehicle_ids: string[];
  selected_depot_ids: string[];
  objective_policy_id: string;
  cost_basis: CostBasis;
  solver_time_seconds: number;
  latest_version_number: number;
  versions: Array<{
    id: string;
    version_number: number;
    solver_outcome: SolverOutcome;
    verification_state: VerificationState;
    approval_state: ApprovalState;
    created_at: string;
  }>;
  summary_kpis: PlanKpis | null;
  unresolved_unassigned_count: number;
  latest_solver_outcome: SolverOutcome | null;
  latest_verification_state: VerificationState;
  latest_approval_state: ApprovalState;
}

export interface PlanningRunEvent {
  id: string;
  run_id: string;
  plan_version_id: string | null;
  stage: string;
  event_type: string;
  message: string;
  actor: string;
  created_at: string;
}

export interface CreatePlanningRunPayload {
  label: string;
  requested_date: string;
  order_ids: string[];
  vehicle_ids: string[];
  depot_ids: string[];
  objective_policy_id: string;
  cost_basis: CostBasis;
  solver_time_seconds: number;
  allow_unresolved_warning_ack?: boolean;
}

export interface CreateScenarioPayload {
  scenario_label: string;
  parent_plan_version_id: string;
  excluded_order_ids?: string[];
  added_order_ids?: string[];
  vehicle_ids?: string[];
  vehicle_daily_overrides?: Record<string, Partial<Pick<VehicleDailyOverride,
    'available' | 'work_window_override' | 'max_route_duration_override_seconds'>>>;
  service_duration_overrides?: Record<string, number>;
  objective_policy_override?: string;
  solver_time_seconds?: number;
}

export interface RunComparison {
  base_run_id: string;
  base_label: string;
  base_version_id: string;
  other_run_id: string;
  other_label: string;
  other_version_id: string;
  base_kpis: PlanKpis;
  other_kpis: PlanKpis;
  deltas: {
    served_count: number;
    unassigned_count: number;
    vehicles_used: number;
    total_distance_m: number;
    total_duration_seconds: number;
    total_lateness_seconds: number;
    total_lateness_penalty: number;
    estimated_cost_minor: number | null;
  };
  cost_basis_match: boolean;
}

export interface PlanVersionHistoryEvent {
  id: string;
  plan_version_id: string;
  event_type: string;
  actor: string;
  note: string | null;
  created_at: string;
}

export interface UnassignedResolutionPayload {
  items: Array<{
    order_id: string;
    action: UnassignedResolutionAction;
    note: string;
  }>;
}

export interface ApprovalDecisionPayload {
  decision: 'APPROVED' | 'REJECTED';
  note: string;
}

export interface EditPlanVersionPayload {
  edit_note: string;
  excluded_order_ids?: string[];
  route_order_note?: string;
}
