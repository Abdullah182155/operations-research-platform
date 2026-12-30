import { apiRequest } from '../client';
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
  Location,
  LoginPayload,
  LoginResponse,
  Membership,
  MeResponse,
  Order,
  OrderRevision,
  PlanningRun,
  PlanningRunEvent,
  PlanVersion,
  PlanVersionHistoryEvent,
  ReviewImportRowPayload,
  RunComparison,
  UnassignedResolutionPayload,
  UpdateCompanySettingsPayload,
  UpdateMembershipPayload,
  Vehicle,
  VehicleDailyOverride,
} from '../types';

export const authApi = {
  login: (payload: LoginPayload) =>
    apiRequest<LoginResponse>('POST', '/api/v1/auth/login', { body: payload }),
  logout: () => apiRequest<{ ok: boolean }>('POST', '/api/v1/auth/logout'),
  me: () => apiRequest<MeResponse>('GET', '/api/v1/me'),
  currentCompany: () => apiRequest<Company>('GET', '/api/v1/companies/current'),
};

export const companyApi = {
  getSettings: () => apiRequest<Company>('GET', '/api/v1/company/settings'),
  updateSettings: (payload: UpdateCompanySettingsPayload) =>
    apiRequest<Company>('PATCH', '/api/v1/company/settings', { body: payload }),
  listMemberships: () => apiRequest<Membership[]>('GET', '/api/v1/company/memberships'),
  createMembership: (payload: CreateMembershipPayload) =>
    apiRequest<Membership>('POST', '/api/v1/company/memberships', { body: payload }),
  updateMembership: (id: string, payload: UpdateMembershipPayload) =>
    apiRequest<Membership>('PATCH', `/api/v1/company/memberships/${id}`, { body: payload }),
  listImportMappings: () =>
    apiRequest<ImportMappingTemplate[]>('GET', '/api/v1/company/import-mappings'),
  createImportMapping: (payload: Omit<ImportMappingTemplate, 'id' | 'updated_at' | 'updated_by'>) =>
    apiRequest<ImportMappingTemplate>('POST', '/api/v1/company/import-mappings', { body: payload }),
  updateImportMapping: (id: string, payload: Partial<ImportMappingTemplate>) =>
    apiRequest<ImportMappingTemplate>('PATCH', `/api/v1/company/import-mappings/${id}`, {
      body: payload,
    }),
};

export const customersApi = {
  list: () => apiRequest<Customer[]>('GET', '/api/v1/customers'),
  create: (payload: Partial<Customer>) =>
    apiRequest<Customer>('POST', '/api/v1/customers', { body: payload }),
  update: (id: string, payload: Partial<Customer>) =>
    apiRequest<Customer>('PATCH', `/api/v1/customers/${id}`, { body: payload }),
};

export const locationsApi = {
  list: () => apiRequest<Location[]>('GET', '/api/v1/locations'),
  create: (payload: Partial<Location>) =>
    apiRequest<Location>('POST', '/api/v1/locations', { body: payload }),
  update: (id: string, payload: Partial<Location>) =>
    apiRequest<Location>('PATCH', `/api/v1/locations/${id}`, { body: payload }),
};

export const fleetApi = {
  listDepots: () => apiRequest<Depot[]>('GET', '/api/v1/depots'),
  createDepot: (payload: Partial<Depot>) =>
    apiRequest<Depot>('POST', '/api/v1/depots', { body: payload }),
  updateDepot: (id: string, payload: Partial<Depot>) =>
    apiRequest<Depot>('PATCH', `/api/v1/depots/${id}`, { body: payload }),

  listVehicles: () => apiRequest<Vehicle[]>('GET', '/api/v1/vehicles'),
  createVehicle: (payload: Partial<Vehicle>) =>
    apiRequest<Vehicle>('POST', '/api/v1/vehicles', { body: payload }),
  updateVehicle: (id: string, payload: Partial<Vehicle>) =>
    apiRequest<Vehicle>('PATCH', `/api/v1/vehicles/${id}`, { body: payload }),

  listOverrides: (vehicleId: string) =>
    apiRequest<VehicleDailyOverride[]>('GET', `/api/v1/vehicles/${vehicleId}/daily-overrides`),
  upsertOverride: (vehicleId: string, payload: CreateVehicleDailyOverridePayload) =>
    apiRequest<VehicleDailyOverride>('POST', `/api/v1/vehicles/${vehicleId}/daily-overrides`, {
      body: payload,
    }),
};

export const ordersApi = {
  list: () => apiRequest<Order[]>('GET', '/api/v1/orders'),
  create: (payload: CreateOrderPayload) =>
    apiRequest<Order>('POST', '/api/v1/orders', { body: payload }),
  update: (
    id: string,
    payload: Partial<CreateOrderPayload> & { duplicate_resolution?: 'CONFIRMED_DISTINCT' | 'EXCLUDED_BY_USER' }
  ) => apiRequest<Order>('PATCH', `/api/v1/orders/${id}`, { body: payload }),
  history: (id: string) => apiRequest<OrderRevision[]>('GET', `/api/v1/orders/${id}/history`),
};

export const importsApi = {
  list: () => apiRequest<ImportBatch[]>('GET', '/api/v1/imports'),
  get: (id: string) => apiRequest<ImportBatch>('GET', `/api/v1/imports/${id}`),
  create: (payload: CreateImportPayload) =>
    apiRequest<ImportBatch>('POST', '/api/v1/imports', { body: payload }),
  updateMapping: (id: string, column_map: Record<string, string>) =>
    apiRequest<ImportBatch>('PATCH', `/api/v1/imports/${id}/mapping`, { body: { column_map } }),
  reviewRow: (id: string, rowNumber: number, payload: ReviewImportRowPayload) =>
    apiRequest<ImportBatch>('POST', `/api/v1/imports/${id}/rows/${rowNumber}/review`, {
      body: payload,
    }),
  commit: (id: string) => apiRequest<ImportBatch>('POST', `/api/v1/imports/${id}/commit`),
};

export const planningApi = {
  listRuns: () => apiRequest<PlanningRun[]>('GET', '/api/v1/planning-runs'),
  getRun: (id: string) => apiRequest<PlanningRun>('GET', `/api/v1/planning-runs/${id}`),
  createRun: (payload: CreatePlanningRunPayload, idempotencyKey: string) =>
    apiRequest<PlanningRun>('POST', '/api/v1/planning-runs', { body: payload, idempotencyKey }),
  getRunEvents: (id: string) =>
    apiRequest<PlanningRunEvent[]>('GET', `/api/v1/planning-runs/${id}/events`),
  getVersion: (runId: string, versionNumber: number) =>
    apiRequest<PlanVersion>('GET', `/api/v1/planning-runs/${runId}/versions/${versionNumber}`),
  getVersionHistory: (planVersionId: string) =>
    apiRequest<PlanVersionHistoryEvent[]>('GET', `/api/v1/plan-versions/${planVersionId}/history`),
  resolveUnassigned: (runId: string, versionNumber: number, payload: UnassignedResolutionPayload) =>
    apiRequest<PlanVersion>(
      'POST',
      `/api/v1/planning-runs/${runId}/versions/${versionNumber}/unassigned-resolutions`,
      { body: payload }
    ),
  createScenario: (
    runId: string,
    versionNumber: number,
    payload: CreateScenarioPayload,
    idempotencyKey: string
  ) =>
    apiRequest<PlanningRun>(
      'POST',
      `/api/v1/planning-runs/${runId}/versions/${versionNumber}/scenarios`,
      { body: payload, idempotencyKey }
    ),
  compareRuns: (runId: string, otherRunId: string) =>
    apiRequest<RunComparison>('GET', `/api/v1/planning-runs/${runId}/compare`, {
      query: { other_run_id: otherRunId },
    }),
  decideApproval: (runId: string, versionNumber: number, payload: ApprovalDecisionPayload) =>
    apiRequest<PlanVersion>(
      'POST',
      `/api/v1/planning-runs/${runId}/versions/${versionNumber}/approval`,
      { body: payload }
    ),
  createEditedVersion: (runId: string, versionNumber: number, payload: EditPlanVersionPayload) =>
    apiRequest<PlanVersion>(
      'POST',
      `/api/v1/planning-runs/${runId}/versions/${versionNumber}/edits`,
      { body: payload }
    ),
  verifyVersion: (runId: string, versionNumber: number) =>
    apiRequest<PlanVersion>('POST', '/api/v1/planning-runs/' + runId + '/versions/' + versionNumber + '/verify'),
  exportVersion: (planVersionId: string, format: ExportFormat) =>
    apiRequest<Blob>('GET', `/api/v1/plan-versions/${planVersionId}/exports/${format}`, {
      responseType: 'blob',
    }),
};
