import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  GitBranch,
  Lock,
  Pencil,
  Plus,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { fleetApi, ordersApi, planningApi } from '../../api/endpoints';
import { useAuth } from '../../app/AuthContext';
import { useI18n } from '../../i18n';
import { useToast } from '../../components/Toast';
import { APP_ENV } from '../../config/env';
import { BidiText, NumericCell } from '../../components/BidiText';
import {
  ApprovalBadge,
  FourDimensionStatusStrip,
  SolverOutcomeBadge,
  VerificationBadge,
  WindowTypeBadge,
} from '../../components/StatusBadge';
import { ErrorBanner, LoadingState, Modal } from '../../components/Overlays';
import { RouteMap } from '../../components/MapView';
import {
  formatCostMinor,
  formatDistanceCompact,
  formatDistanceM,
  formatDurationSeconds,
  formatInTimezone,
  formatVolumeM3,
  formatWeightKg,
  getRouteColor,
  isValidHHmm,
  truncateHash,
} from '../../utils/format';
import { createIdempotencyTracker } from '../../utils/idempotency';
import type { CostBasis, CreateScenarioPayload, JobStatus, Order, UnassignedResolutionAction } from '../../api/types';

const PIPELINE_STAGES: JobStatus[] = ['QUEUED', 'VALIDATING', 'MATRIX', 'SOLVING', 'VERIFYING', 'EXPLAINING'];
const TERMINAL_JOB_STATES: Set<JobStatus> = new Set(['COMPLETED', 'FAILED', 'CANCELLED']);
const MAX_POLL_ATTEMPTS = 30;

type ScenarioVehicleDraft = {
  available: 'inherit' | 'true' | 'false';
  useWindow: boolean;
  start_hhmm: string;
  end_hhmm: string;
  maxDuration: string;
};

const OBJECTIVE_POLICY_IDS: Record<CostBasis, string> = {
  distance_proxy: 'pol-distance-proxy',
  time_proxy: 'pol-time-proxy',
  weighted_proxy: 'pol-weighted-proxy',
  configured_rates: 'pol-configured-rates',
};

function eligiblePlanningOrder(order: Order): boolean {
  return order.review_state === 'READY' && order.status !== 'COMPLETED' && order.status !== 'CANCELLED' &&
    !order.duplicate_candidates.some((c) => c.resolution === 'EXCLUDED_BY_USER' || c.resolution === 'UNRESOLVED');
}

export function PlanningPage() {
  const { company } = useAuth();
  const { t } = useI18n();
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  const tz = company?.timezone ?? 'Africa/Cairo';
  const [selectedRunId, setSelectedRunId] = useState<string>(searchParams.get('run') || '');
  const [selectedVersionNum, setSelectedVersionNum] = useState<number | null>(null);
  const [activeTab, setActiveTab] = useState<'mapTable' | 'unassigned' | 'verification' | 'compare' | 'approval'>('mapTable');
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [whatIfOpen, setWhatIfOpen] = useState(false);
  const [editVerOpen, setEditVerOpen] = useState(false);
  const [editVerNote, setEditVerNote] = useState('');
  const [editExcludedOrderIds, setEditExcludedOrderIds] = useState<string[]>([]);
  const [editRouteOrderNote, setEditRouteOrderNote] = useState('');
  const [pollLimitRunId, setPollLimitRunId] = useState<string | null>(null);
  const [compareOtherId, setCompareOtherId] = useState<string>('');
  const [approvalNote, setApprovalNote] = useState('');
  const [resolutionDraft, setResolutionDraft] = useState<Record<string, { action: UnassignedResolutionAction; note: string }>>({});

  const createRunIdemRef = useRef(createIdempotencyTracker());
  const whatIfIdemRef = useRef(createIdempotencyTracker());
  const pollCountRef = useRef<Record<string, number>>({});
  const prevJobStatusRef = useRef<Record<string, JobStatus>>({});

  const todayIso = new Date().toISOString().slice(0, 10);

  // Create Run form state (defaults dynamically from fetched company/orders)
  const [runForm, setRunForm] = useState({
    label: '',
    requested_date: todayIso,
    order_ids: [] as string[],
    vehicle_ids: [] as string[],
    objective_policy_id: company?.objective_policy.policy_id ?? 'pol-distance-proxy',
    cost_basis: (company?.objective_policy.cost_basis ?? 'distance_proxy') as CostBasis,
    solver_time_seconds: company?.objective_policy.default_solver_time_seconds ?? 15,
  });

  // What-if form state
  const [whatIfForm, setWhatIfForm] = useState({
    scenario_label: '',
    excluded_order_ids: [] as string[],
    added_order_ids: [] as string[],
    vehicle_ids: [] as string[],
    objective_policy_override: '',
    vehicle_overrides: {} as Record<string, ScenarioVehicleDraft>,
    service_overrides: {} as Record<string, string>,
    solver_time_seconds: 30,
  });

  const runsQ = useQuery({ queryKey: ['planning-runs'], queryFn: planningApi.listRuns });
  const ordersQ = useQuery({ queryKey: ['orders'], queryFn: ordersApi.list });
  const vehiclesQ = useQuery({ queryKey: ['vehicles'], queryFn: fleetApi.listVehicles });
  const depotsQ = useQuery({ queryKey: ['depots'], queryFn: fleetApi.listDepots });

  const resolvedRunId = useMemo(() => {
    const list = runsQ.data ?? [];
    if (selectedRunId && list.some((r) => r.id === selectedRunId)) return selectedRunId;
    return list[0]?.id ?? '';
  }, [runsQ.data, selectedRunId]);

  // Bounded live job polling while job.status is non-terminal
  const activeRunQ = useQuery({
    queryKey: ['planning-run', resolvedRunId],
    queryFn: async () => {
      const nextCount = (pollCountRef.current[resolvedRunId] ?? 0) + 1;
      pollCountRef.current[resolvedRunId] = nextCount;
      const data = await planningApi.getRun(resolvedRunId);
      if (!TERMINAL_JOB_STATES.has(data.job.status) && nextCount >= MAX_POLL_ATTEMPTS) {
        setPollLimitRunId(resolvedRunId);
      } else if (TERMINAL_JOB_STATES.has(data.job.status)) {
        setPollLimitRunId((prev) => (prev === resolvedRunId ? null : prev));
      }
      return data;
    },
    enabled: Boolean(resolvedRunId),
    refetchInterval: (query) => {
      const data = query.state.data;
      if (!data || TERMINAL_JOB_STATES.has(data.job.status)) return false;
      if ((pollCountRef.current[data.id] ?? 0) >= MAX_POLL_ATTEMPTS) return false;
      return 1500;
    },
  });

  // Invalidate run list, plan version, and events whenever a polled job transitions to a terminal state
  useEffect(() => {
    const data = activeRunQ.data;
    if (!data) return;
    const prev = prevJobStatusRef.current[data.id];
    prevJobStatusRef.current[data.id] = data.job.status;
    if (prev && !TERMINAL_JOB_STATES.has(prev) && TERMINAL_JOB_STATES.has(data.job.status)) {
      void Promise.all([
        qc.invalidateQueries({ queryKey: ['planning-runs'] }),
        qc.invalidateQueries({ queryKey: ['plan-version', data.id] }),
        qc.invalidateQueries({ queryKey: ['run-events', data.id] }),
      ]);
    }
  }, [activeRunQ.data, qc]);

  const activeRun = useMemo(() => {
    const polled = activeRunQ.data;
    if (polled && polled.id === resolvedRunId) return polled;
    return (runsQ.data ?? []).find((r) => r.id === resolvedRunId);
  }, [activeRunQ.data, runsQ.data, resolvedRunId]);

  const effectiveVersionNum = useMemo(() => {
    if (!activeRun) return 1;
    if (selectedVersionNum !== null && activeRun.versions.some((v) => v.version_number === selectedVersionNum)) {
      return selectedVersionNum;
    }
    return activeRun.latest_version_number;
  }, [activeRun, selectedVersionNum]);

  const versionQ = useQuery({
    queryKey: ['plan-version', activeRun?.id, effectiveVersionNum],
    queryFn: () =>
      activeRun ? planningApi.getVersion(activeRun.id, effectiveVersionNum) : Promise.reject(new Error('No run')),
    enabled: Boolean(activeRun),
  });

  const isJobActive = Boolean(activeRun && !TERMINAL_JOB_STATES.has(activeRun.job.status));
  const pollLimitReached = Boolean(isJobActive && activeRun && pollLimitRunId === activeRun.id);

  const runEventsQ = useQuery({
    queryKey: ['run-events', activeRun?.id],
    queryFn: () => (activeRun ? planningApi.getRunEvents(activeRun.id) : Promise.resolve([])),
    enabled: Boolean(activeRun),
    refetchInterval: isJobActive && !pollLimitReached ? 1500 : false,
  });

  const handleManualRefreshStatus = async () => {
    if (!resolvedRunId) return;
    pollCountRef.current[resolvedRunId] = 0;
    setPollLimitRunId(null);
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['planning-run', resolvedRunId] }),
      qc.invalidateQueries({ queryKey: ['planning-runs'] }),
      qc.invalidateQueries({ queryKey: ['plan-version', resolvedRunId] }),
      qc.invalidateQueries({ queryKey: ['run-events', resolvedRunId] }),
    ]);
  };

  const effectiveCompareOtherId = useMemo(() => {
    const list = (runsQ.data ?? []).filter((r) => r.id !== activeRun?.id);
    if (compareOtherId && list.some((r) => r.id === compareOtherId)) return compareOtherId;
    return list[0]?.id ?? '';
  }, [runsQ.data, activeRun?.id, compareOtherId]);

  const compareQ = useQuery({
    queryKey: ['run-compare', activeRun?.id, effectiveCompareOtherId],
    queryFn: () =>
      activeRun && effectiveCompareOtherId && effectiveCompareOtherId !== activeRun.id
        ? planningApi.compareRuns(activeRun.id, effectiveCompareOtherId)
        : Promise.resolve(null),
    enabled: Boolean(activeRun && activeTab === 'compare' && effectiveCompareOtherId && effectiveCompareOtherId !== activeRun.id),
  });

  const version = versionQ.data;
  const scenarioOrders = version ? Array.from(new Map([
    ...version.routes.flatMap((route) => route.stops.map((stop) => [stop.order_id, stop.assignment_mode] as const)),
    ...version.unassigned_orders.filter((order) => order.resolution?.action !== 'exclude')
      .map((order) => [order.order_id, order.assignment_mode] as const),
  ]).entries()) : [];
  const scenarioBaseIds = new Set(scenarioOrders.map(([id]) => id));
  const scenarioSelectedIds = new Set([
    ...scenarioOrders.filter(([id]) => !whatIfForm.excluded_order_ids.includes(id)).map(([id]) => id),
    ...whatIfForm.added_order_ids,
  ]);
  const validScenarioOverrides = whatIfForm.vehicle_ids.every((id) => {
    const draft = whatIfForm.vehicle_overrides[id];
    if (!draft || draft.available === 'false') return true;
    return (!draft.useWindow || (isValidHHmm(draft.start_hhmm) && isValidHHmm(draft.end_hhmm) &&
      draft.start_hhmm < draft.end_hhmm)) &&
      (!draft.maxDuration.trim() || (Number.isFinite(Number(draft.maxDuration)) && Number(draft.maxDuration) > 0));
  }) && Object.entries(whatIfForm.service_overrides).every(([id, value]) =>
    !scenarioSelectedIds.has(id) || !value.trim() || (Number.isFinite(Number(value)) && Number(value) >= 0));
  const unresolvedCount = version ? version.unassigned_orders.filter((u) => !u.resolution).length : 0;
  const isVerifierPassed = version?.verification.state === 'PASSED';
  const isSuperseded = version?.approval.state === 'SUPERSEDED';
  const isReviewableOutcome =
    version?.solver.candidate_found === true &&
    version.solver.outcome !== 'INVALID' &&
    version.solver.outcome !== 'INFEASIBLE' &&
    version.solver.outcome !== 'TIMEOUT_NO_CANDIDATE';

  const canApprove = Boolean(
    activeRun?.job.status === 'COMPLETED' && version && isVerifierPassed && isReviewableOutcome && !isSuperseded && unresolvedCount === 0
  );
  const canExport = Boolean(version && version.approval.state === 'APPROVED');

  const createRunMut = useMutation({
    mutationFn: () => {
      const depots = Array.from(
        new Set(
          runForm.order_ids
            .map((id) => (ordersQ.data ?? []).find((o) => o.id === id)?.source_depot_id)
            .filter((x): x is string => Boolean(x))
        )
      );
      for (const vehicle of (vehiclesQ.data ?? []).filter((v) => runForm.vehicle_ids.includes(v.id))) {
        if (!depots.includes(vehicle.depot_id)) depots.push(vehicle.depot_id);
      }
      const payload = {
        label: runForm.label,
        requested_date: runForm.requested_date,
        order_ids: runForm.order_ids,
        vehicle_ids: runForm.vehicle_ids,
        depot_ids: depots,
        objective_policy_id: runForm.objective_policy_id,
        cost_basis: runForm.cost_basis,
        solver_time_seconds: Number(runForm.solver_time_seconds),
      };
      const key = createRunIdemRef.current.getKey('run', payload);
      return planningApi.createRun(payload, key);
    },
    onSuccess: async (run) => {
      createRunIdemRef.current.reset();
      pollCountRef.current[run.id] = 0;
      setPollLimitRunId(null);
      await qc.invalidateQueries({ queryKey: ['planning-runs'] });
      setSelectedRunId(run.id);
      setSelectedVersionNum(run.latest_version_number);
      setSearchParams({ run: run.id });
      setCreateOpen(false);
      setActiveTab('mapTable');
      pushToast(
        t('planning.toasts.runAccepted', { id: run.id, status: run.job.status }),
        'success'
      );
    },
  });

  const whatIfMut = useMutation({
    mutationFn: () => {
      if (!activeRun || !version) throw new Error('No active version');
      const vehicleOverrides: NonNullable<CreateScenarioPayload['vehicle_daily_overrides']> = {};
      for (const id of whatIfForm.vehicle_ids) {
        const draft = whatIfForm.vehicle_overrides[id];
        if (!draft) continue;
        const patch: NonNullable<CreateScenarioPayload['vehicle_daily_overrides']>[string] = {};
        if (draft.available !== 'inherit') patch.available = draft.available === 'true';
        if (draft.available !== 'false') {
          if (draft.useWindow) patch.work_window_override = { start_hhmm: draft.start_hhmm, end_hhmm: draft.end_hhmm };
          if (draft.maxDuration.trim()) patch.max_route_duration_override_seconds = Number(draft.maxDuration);
        }
        if (Object.keys(patch).length) vehicleOverrides[id] = patch;
      }
      const serviceOverrides: Record<string, number> = {};
      for (const [id, value] of Object.entries(whatIfForm.service_overrides)) {
        if (scenarioSelectedIds.has(id) && value.trim()) serviceOverrides[id] = Number(value);
      }
      const payload: CreateScenarioPayload = {
        scenario_label: whatIfForm.scenario_label.trim(),
        parent_plan_version_id: version.id,
        solver_time_seconds: Number(whatIfForm.solver_time_seconds),
        vehicle_ids: whatIfForm.vehicle_ids,
        ...(whatIfForm.excluded_order_ids.length ? { excluded_order_ids: whatIfForm.excluded_order_ids } : {}),
        ...(whatIfForm.added_order_ids.length ? { added_order_ids: whatIfForm.added_order_ids } : {}),
        ...(whatIfForm.objective_policy_override ? { objective_policy_override: whatIfForm.objective_policy_override } : {}),
        ...(Object.keys(vehicleOverrides).length ? { vehicle_daily_overrides: vehicleOverrides } : {}),
        ...(Object.keys(serviceOverrides).length ? { service_duration_overrides: serviceOverrides } : {}),
      };
      const key = whatIfIdemRef.current.getKey('scn', payload);
      return planningApi.createScenario(activeRun.id, version.version_number, payload, key);
    },
    onSuccess: async (child) => {
      whatIfIdemRef.current.reset();
      await qc.invalidateQueries({ queryKey: ['planning-runs'] });
      setWhatIfOpen(false);
      setCompareOtherId(child.id);
      setActiveTab('compare');
      pushToast(t('planning.toasts.scenarioCreated', { id: child.id }), 'success');
    },
  });

  const editVersionMut = useMutation({
    mutationFn: () => {
      if (!activeRun || !version) throw new Error('No active version');
      return planningApi.createEditedVersion(activeRun.id, version.version_number, {
        edit_note: editVerNote,
        excluded_order_ids: editExcludedOrderIds.length > 0 ? editExcludedOrderIds : undefined,
        route_order_note: editRouteOrderNote.trim() || undefined,
      });
    },
    onSuccess: async (newVer) => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['planning-runs'] }),
        qc.invalidateQueries({ queryKey: ['planning-run', activeRun?.id] }),
        qc.invalidateQueries({ queryKey: ['plan-version', activeRun?.id] }),
        qc.invalidateQueries({ queryKey: ['run-events', activeRun?.id] }),
      ]);
      setSelectedVersionNum(newVer.version_number);
      setEditVerOpen(false);
      setEditVerNote('');
      setEditExcludedOrderIds([]);
      setEditRouteOrderNote('');
      pushToast(t('planning.toasts.versionEdited', { version: `v${newVer.version_number}` }), 'success');
    },
  });

  const verifyVersionMut = useMutation({
    mutationFn: () => {
      if (!activeRun || !version) throw new Error('No active version');
      return planningApi.verifyVersion(activeRun.id, version.version_number);
    },
    onSuccess: async (verified) => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['plan-version', activeRun?.id, effectiveVersionNum] }),
        qc.invalidateQueries({ queryKey: ['planning-run', activeRun?.id] }),
        qc.invalidateQueries({ queryKey: ['planning-runs'] }),
        qc.invalidateQueries({ queryKey: ['run-events', activeRun?.id] }),
      ]);
      pushToast(t('planning.verificationResult', { state: verified.verification.state }),
        verified.verification.state === 'PASSED' ? 'success' : 'error');
    },
  });

  const resolveUnassignedMut = useMutation({
    mutationFn: (items: Array<{ order_id: string; action: UnassignedResolutionAction; note: string }>) => {
      if (!activeRun || !version) throw new Error('No active version');
      return planningApi.resolveUnassigned(activeRun.id, version.version_number, { items });
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['plan-version', activeRun?.id, effectiveVersionNum] });
      await qc.invalidateQueries({ queryKey: ['planning-runs'] });
      await qc.invalidateQueries({ queryKey: ['run-events', activeRun?.id] });
      setResolutionDraft({});
      pushToast(t('planning.toasts.unassignedSaved'), 'success');
    },
  });

  const approvalMut = useMutation({
    mutationFn: (decision: 'APPROVED' | 'REJECTED') => {
      if (!activeRun || !version) throw new Error('No active version');
      return planningApi.decideApproval(activeRun.id, version.version_number, {
        decision,
        note: approvalNote,
      });
    },
    onSuccess: async (updated) => {
      await qc.invalidateQueries({ queryKey: ['plan-version', activeRun?.id, effectiveVersionNum] });
      await qc.invalidateQueries({ queryKey: ['planning-runs'] });
      await qc.invalidateQueries({ queryKey: ['planning-run', activeRun?.id] });
      await qc.invalidateQueries({ queryKey: ['run-events', activeRun?.id] });
      pushToast(
        t('planning.toasts.approvalUpdated', {
          version: `v${updated.version_number}`,
          state: updated.approval.state,
        }),
        'success'
      );
    },
  });

  const handleExport = async (format: 'pdf' | 'xlsx') => {
    if (!version) return;
    try {
      const blob = await planningApi.exportVersion(version.id, format);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${version.run_id}-v${version.version_number}.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      pushToast(
        APP_ENV.apiMode === 'mock'
          ? t('planning.mockExportNotice')
          : t('planning.toasts.exported', { format: format.toUpperCase() }),
        'success'
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : t('planning.toasts.exportBlocked'), 'error');
    }
  };

  const openCreateRun = () => {
    const readyList = (ordersQ.data ?? []).filter(eligiblePlanningOrder);
    const defaultDate = readyList[0]?.requested_date ?? todayIso;
    const readyOrders = readyList.map((o) => o.id);
    const activeVehs = (vehiclesQ.data ?? []).filter((v) => v.active).map((v) => v.id);
    setRunForm({
      label: `${defaultDate} Dispatch Plan`,
      requested_date: defaultDate,
      order_ids: readyOrders,
      vehicle_ids: activeVehs,
      objective_policy_id: company?.objective_policy.policy_id ?? 'pol-distance-proxy',
      cost_basis: company?.objective_policy.cost_basis ?? 'distance_proxy',
      solver_time_seconds: company?.objective_policy.default_solver_time_seconds ?? 15,
    });
    setCreateOpen(true);
  };

  const openWhatIf = () => {
    if (!activeRun || !version) return;
    setWhatIfForm({
      scenario_label: `What-if from ${activeRun.id} v${version.version_number}`,
      excluded_order_ids: version.unassigned_orders
        .filter((u) => u.resolution?.action !== 'exclude' && u.assignment_mode !== 'MANDATORY').map((u) => u.order_id),
      added_order_ids: [],
      objective_policy_override: '',
      vehicle_overrides: {},
      service_overrides: {},
      vehicle_ids: [...activeRun.selected_vehicle_ids],
      solver_time_seconds: Math.max(activeRun.solver_time_seconds, 30),
    });
    setWhatIfOpen(true);
  };

  const selectRun = (id: string, versionNum?: number) => {
    const r = (runsQ.data ?? []).find((x) => x.id === id);
    pollCountRef.current[id] = 0;
    setPollLimitRunId(null);
    setSelectedRunId(id);
    setSelectedVersionNum(versionNum ?? r?.latest_version_number ?? 1);
    setSelectedRouteId(null);
    setSelectedOrderId(null);
    setSearchParams({ run: id });
  };

  const visibleRoutes = useMemo(() => {
    if (!version) return [];
    if (!selectedRouteId) return version.routes;
    return version.routes.filter((r) => r.id === selectedRouteId);
  }, [version, selectedRouteId]);

  const formatDelta = (val: number, lowerIsBetter: boolean, fmt: (n: number) => string) => {
    if (val === 0) return <span className="delta-same">0</span>;
    const good = lowerIsBetter ? val < 0 : val > 0;
    return (
      <span className={good ? 'delta-better' : 'delta-worse'}>
        <BidiText mono>
          {val > 0 ? '+' : ''}
          {fmt(val)}
        </BidiText>
      </span>
    );
  };

  const unresolvedInCreateSelection = runForm.order_ids.filter((id) => {
    const o = (ordersQ.data ?? []).find((x) => x.id === id);
    return o && (o.review_state !== 'READY' || o.duplicate_candidates.some((d) => d.resolution === 'UNRESOLVED'));
  }).length;

  return (
    <div className="stack">
      <div className="page-header">
        <div className="page-title-block">
          <h1 className="page-title">{t('planning.title')}</h1>
          <p className="page-subtitle">{t('planning.subtitle')}</p>
        </div>
        <div className="page-actions">
          {activeRun && version && isVerifierPassed && (
            <button type="button" className="btn" onClick={openWhatIf} data-testid="create-whatif-btn">
              <GitBranch size={14} />
              {t('planning.createWhatIf')}
            </button>
          )}
          <button type="button" className="btn btn-primary" onClick={openCreateRun} data-testid="create-run-btn">
            <Plus size={14} />
            {t('planning.createRun')}
          </button>
        </div>
      </div>

      {/* Run History Strip */}
      <div className="panel">
        <div className="panel-header">
          <h2 className="panel-title">{t('planning.runHistory')}</h2>
          <span className="fs-xs text-muted">{t('planning.runsCount', { count: (runsQ.data ?? []).length })}</span>
        </div>
        <div className="table-wrap" style={{ maxHeight: 210, overflowY: 'auto' }}>
          {runsQ.isLoading ? (
            <LoadingState />
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>{t('planning.table.id')}</th>
                  <th>{t('planning.table.label')}</th>
                  <th>{t('app.date')}</th>
                  <th>{t('states.dimensions.solver')}</th>
                  <th>{t('states.dimensions.verification')}</th>
                  <th>{t('states.dimensions.approval')}</th>
                  <th className="num">{t('planning.kpis.served')}</th>
                </tr>
              </thead>
              <tbody>
                {(runsQ.data ?? []).map((r) => (
                  <tr
                    key={r.id}
                    className={`clickable ${activeRun?.id === r.id ? 'selected' : ''}`}
                    onClick={() => selectRun(r.id)}
                  >
                    <td><BidiText mono className="id-token">{r.id}</BidiText></td>
                    <td>
                      <span className="fw-600">{r.label}</span>
                      {r.parent_run_id && (
                        <span className="badge badge-neutral" style={{ marginInlineStart: 6 }}>
                          {t('planning.scenarioChild')} ← {r.parent_run_id}
                        </span>
                      )}
                    </td>
                    <td><BidiText mono>{r.requested_date}</BidiText></td>
                    <td><SolverOutcomeBadge outcome={r.latest_solver_outcome} /></td>
                    <td><VerificationBadge state={r.latest_verification_state} /></td>
                    <td><ApprovalBadge state={r.latest_approval_state} /></td>
                    <td className="num">
                      {r.summary_kpis ? (
                        <BidiText mono>
                          {r.summary_kpis.served_count}/{r.summary_kpis.selected_order_count}
                        </BidiText>
                      ) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Active Run Detail */}
      {activeRun && version && (
        <>
          {/* Version Switcher & Header */}
          <div className="row-between">
            <div className="row">
              <span className="fw-600" style={{ fontSize: 15 }}>
                {activeRun.label}
              </span>
              <span className="badge badge-neutral">
                <BidiText mono>{activeRun.id}</BidiText>
              </span>
              {activeRun.versions.map((vr) => (
                <button
                  key={vr.id}
                  type="button"
                  className={`btn btn-sm ${effectiveVersionNum === vr.version_number ? 'btn-primary' : ''}`}
                  onClick={() => setSelectedVersionNum(vr.version_number)}
                >
                  <BidiText mono>v{vr.version_number}</BidiText> ({vr.approval_state})
                </button>
              ))}
            </div>
            <span className="fs-xs text-muted">
              {t('planning.costBasisNotice', { basis: t(`costBasis.${version.kpis.cost_basis}`) })}
            </span>
          </div>

          {/* 4 Separated State Dimensions — NEVER flattened */}
          <FourDimensionStatusStrip
            jobStatus={activeRun.job.status}
            solverOutcome={version.solver.outcome}
            optimalityProven={version.solver.optimality_proven}
            verificationState={version.verification.state}
            approvalState={version.approval.state}
            failedStage={activeRun.job.failed_stage}
          />

          {/* Critical Outcome & Reliability Banners */}
          {isSuperseded && (
            <div className="banner banner-warn" role="alert" data-testid="superseded-banner">
              <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 1 }} />
              <div className="banner-content">
                <div className="banner-title">{t('planning.supersededBannerTitle')}</div>
                <div>
                  {t('planning.supersededBannerBody')} ({t('planning.supersededBy')}{' '}
                  <BidiText mono>{version.approval.superseded_by_version_id ?? t('planning.newerVersion')}</BidiText>)
                </div>
              </div>
            </div>
          )}

          {version.verification.state === 'FAILED' && (
            <div className="banner banner-danger" role="alert" data-testid="verifier-failed-banner">
              <ShieldAlert size={18} style={{ flexShrink: 0, marginTop: 1 }} />
              <div className="banner-content">
                <div className="banner-title">{t('planning.verifierFailedTitle')}</div>
                <div>{t('planning.verifierFailedBody')}</div>
                {version.verification.failure_summary && (
                  <div className="fs-xs mono" style={{ marginTop: 4 }}>{version.verification.failure_summary}</div>
                )}
              </div>
            </div>
          )}

          {version.solver.outcome === 'TIMEOUT_WITH_CANDIDATE' && (
            <div className="banner banner-info" role="status">
              <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
              <div className="banner-content">{t('planning.timeoutCandidateNotice')}</div>
            </div>
          )}

          {version.solver.outcome === 'INVALID' && (
            <div className="banner banner-danger" role="alert">
              <XCircle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
              <div className="banner-content">
                <div className="banner-title">{t('planning.invalidInputTitle')}</div>
                <div>{t('planning.invalidInputBody')}</div>
              </div>
            </div>
          )}

          {version.solver.outcome === 'INFEASIBLE' && (
            <div className="banner banner-danger" role="alert">
              <XCircle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
              <div className="banner-content">
                <div className="banner-title">{t('planning.infeasibleTitle')}</div>
                <div>{t('planning.infeasibleBody')}</div>
              </div>
            </div>
          )}

          {/* Actual Job Stage Timings (no fake percent-complete bar) */}
          <div className="panel">
            <div className="panel-body tight">
              <div className="row-between" style={{ marginBottom: 6, gap: 8, flexWrap: 'wrap' }}>
                <div className="fs-xs fw-600 text-secondary">
                  {t('planning.jobStagesTitle')}
                </div>
                {pollLimitReached && (
                  <div className="row" style={{ gap: 8 }}>
                    <span className="fs-xs text-warn">{t('planning.pollLimitNotice')}</span>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => void handleManualRefreshStatus()}
                      data-testid="refresh-job-status-btn"
                    >
                      {t('planning.refreshStatus')}
                    </button>
                  </div>
                )}
              </div>
              <div className="stage-stepper">
                {PIPELINE_STAGES.map((stage) => {
                  const rec = activeRun.job.stage_timings.find((st) => st.stage === stage);
                  const isFailed = activeRun.job.failed_stage === stage;
                  const cls = isFailed ? 'failed' : rec ? 'done' : '';
                  return (
                    <div key={stage} className={`stage-step ${cls}`}>
                      <span className="stage-step-name">{stage}</span>
                      <span className="stage-step-time">
                        {rec && rec.duration_seconds !== null ? (
                          <BidiText mono>{rec.duration_seconds.toFixed(2)} s</BidiText>
                        ) : isFailed ? (
                          'FAILED'
                        ) : (
                          '—'
                        )}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {version.verification.state === 'PENDING' && (
            <div className="banner banner-info" role="status" data-testid="verification-pending-banner">
              <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
              <div className="banner-content">{t('planning.pendingReverificationNotice')}
                <ErrorBanner error={verifyVersionMut.error} />
              </div>
              <button type="button" className="btn" disabled={verifyVersionMut.isPending || activeRun?.job.status !== 'COMPLETED'}
                onClick={() => verifyVersionMut.mutate()} data-testid="run-verification">
                {t('planning.runVerification')}
              </button>
            </div>
          )}

          {/* KPI Strip */}
          <div className="grid-4">
            <div className="status-dim-card">
              <span className="kv-label">{t('planning.kpis.served')} / {t('planning.kpis.unassigned')}</span>
              <div className="fw-600" style={{ fontSize: 18 }}>
                <BidiText mono>
                  {version.kpis.served_count} / {version.kpis.unassigned_count}
                </BidiText>
              </div>
              <span className="fs-xs text-muted">{t('planning.ofSelected', { count: version.kpis.selected_order_count })}</span>
            </div>
            <div className="status-dim-card">
              <span className="kv-label">{t('planning.kpis.distance')}</span>
              <div className="fw-600" style={{ fontSize: 18 }}>
                <NumericCell>{formatDistanceCompact(version.kpis.total_distance_m)}</NumericCell>
              </div>
              <span className="fs-xs text-muted">{version.kpis.vehicles_used} {t('planning.kpis.vehicles')}</span>
              {version.verification.state === 'PENDING' && (
                <span className="fs-xs text-warn" data-testid="kpi-distance-pending-tag">
                  {t('planning.pendingRecomputeTag')}
                </span>
              )}
            </div>
            <div className="status-dim-card">
              <span className="kv-label">{t('planning.kpis.duration')} / {t('planning.kpis.lateness')}</span>
              <div className="fw-600" style={{ fontSize: 18 }}>
                <NumericCell>{formatDurationSeconds(version.kpis.total_duration_seconds)}</NumericCell>
              </div>
              <span className="fs-xs text-muted">
                {t('planning.lateSummary', {
                  seconds: version.kpis.total_lateness_seconds,
                  penalty: version.kpis.total_lateness_penalty,
                })}
              </span>
              {version.verification.state === 'PENDING' && (
                <span className="fs-xs text-warn" data-testid="kpi-duration-pending-tag">
                  {t('planning.pendingRecomputeTag')}
                </span>
              )}
            </div>
            <div className="status-dim-card">
              <span className="kv-label">{t('planning.kpis.cost')} ({t(`costBasis.${version.kpis.cost_basis}`)})</span>
              <div className="fw-600" style={{ fontSize: 18 }}>
                <NumericCell>{formatCostMinor(version.kpis.estimated_cost_minor, version.kpis.currency)}</NumericCell>
              </div>
              <span className="fs-xs text-muted">{t('planning.proxyNotSpend')}</span>
            </div>
          </div>

          {/* Detail Tabs */}
          <div className="tabs-bar" role="tablist">
            <button type="button" role="tab" aria-selected={activeTab === 'mapTable'} className={`tab-btn ${activeTab === 'mapTable' ? 'active' : ''}`} onClick={() => setActiveTab('mapTable')}>
              {t('planning.tabs.mapTable')}
            </button>
            <button type="button" role="tab" aria-selected={activeTab === 'unassigned'} className={`tab-btn ${activeTab === 'unassigned' ? 'active' : ''}`} onClick={() => setActiveTab('unassigned')}>
              {t('planning.tabs.unassigned')} ({version.unassigned_orders.length})
              {unresolvedCount > 0 && <span className="badge badge-warn">{unresolvedCount}</span>}
            </button>
            <button type="button" role="tab" aria-selected={activeTab === 'verification'} className={`tab-btn ${activeTab === 'verification' ? 'active' : ''}`} onClick={() => setActiveTab('verification')}>
              {t('planning.tabs.verification')}
            </button>
            <button type="button" role="tab" aria-selected={activeTab === 'compare'} className={`tab-btn ${activeTab === 'compare' ? 'active' : ''}`} onClick={() => setActiveTab('compare')}>
              {t('planning.tabs.compare')}
            </button>
            <button type="button" role="tab" aria-selected={activeTab === 'approval'} className={`tab-btn ${activeTab === 'approval' ? 'active' : ''}`} onClick={() => setActiveTab('approval')}>
              {t('planning.tabs.approval')}
            </button>
          </div>

          {/* Tab 1: Synchronized Map & Route/Stop Table */}
          {activeTab === 'mapTable' && (
            <div className="stack">
              {version.verification.state === 'FAILED' && (
                <div className="banner banner-danger">
                  <Lock size={16} />
                  <div className="banner-content">
                    {t('planning.hiddenDueToVerifierFail')}
                  </div>
                </div>
              )}

              <div className="panel">
                <RouteMap
                  routes={version.verification.state === 'FAILED' ? [] : version.routes}
                  unassigned={version.unassigned_orders}
                  depots={depotsQ.data ?? []}
                  selectedRouteId={selectedRouteId}
                  selectedOrderId={selectedOrderId}
                  onSelectRoute={(id) => setSelectedRouteId((prev) => (prev === id ? null : id))}
                  onSelectOrder={(oid) => setSelectedOrderId(oid)}
                />
              </div>

              {version.verification.state !== 'FAILED' && version.routes.length > 0 && (
                <div className="planning-split">
                  <div className="panel">
                    <div className="panel-header">
                      <h2 className="panel-title">{t('planning.routeSummary')}</h2>
                      {selectedRouteId && (
                        <button type="button" className="btn btn-sm" onClick={() => setSelectedRouteId(null)}>
                          {t('planning.allRoutes')}
                        </button>
                      )}
                    </div>
                    <div className="table-wrap">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>{t('planning.table.vehicle')}</th>
                            <th>{t('planning.table.depot')}</th>
                            <th className="num">{t('planning.table.stops')}</th>
                            <th className="num">kg</th>
                            <th className="num">m³</th>
                            <th className="num">{t('planning.table.dist')}</th>
                            <th className="num">{t('planning.table.duration')}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {version.routes.map((rt, idx) => (
                            <tr
                              key={rt.id}
                              className={`clickable ${selectedRouteId === rt.id ? 'selected' : ''}`}
                              onClick={() => setSelectedRouteId((prev) => (prev === rt.id ? null : rt.id))}
                            >
                              <td>
                                <span className="row" style={{ gap: 6 }}>
                                  <span style={{ width: 9, height: 9, borderRadius: '50%', background: getRouteColor(idx), display: 'inline-block' }} />
                                  <BidiText mono className="fw-600">{rt.vehicle_reference}</BidiText>
                                </span>
                              </td>
                              <td><BidiText mono>{rt.depot_reference}</BidiText></td>
                              <td className="num"><BidiText mono>{rt.stops.length}</BidiText></td>
                              <td className="num"><NumericCell>{formatWeightKg(rt.peak_weight_kg)}</NumericCell></td>
                              <td className="num"><NumericCell>{formatVolumeM3(rt.peak_volume_m3)}</NumericCell></td>
                              <td className="num"><NumericCell>{formatDistanceCompact(rt.total_distance_m)}</NumericCell></td>
                              <td className="num"><NumericCell>{formatDurationSeconds(rt.total_duration_seconds)}</NumericCell></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  <div className="panel">
                    <div className="panel-header">
                      <h2 className="panel-title">{t('planning.stopsTable')}</h2>
                    </div>
                    <div className="table-wrap">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>{t('planning.stopSeq')}</th>
                            <th>{t('planning.table.order')}</th>
                            <th>{t('planning.arrival')}</th>
                            <th>{t('planning.wait')}</th>
                            <th>{t('planning.service')}</th>
                            <th>{t('planning.departure')}</th>
                            <th className="num">{t('planning.cumWeight')}</th>
                            <th className="num">{t('planning.cumVolume')}</th>
                            <th>{t('planning.window')}</th>
                            <th className="num">{t('planning.lateness')}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {visibleRoutes.flatMap((rt) =>
                            rt.stops.map((s) => (
                              <tr
                                key={`${rt.id}-${s.order_id}`}
                                className={`clickable ${selectedOrderId === s.order_id ? 'selected' : ''}`}
                                onClick={() => setSelectedOrderId(s.order_id)}
                              >
                                <td><BidiText mono>{rt.vehicle_reference} #{s.stop_sequence}</BidiText></td>
                                <td>
                                  <div className="fw-600"><BidiText mono>{s.order_id}</BidiText></div>
                                  <div className="fs-xs text-muted">{s.location_label}</div>
                                </td>
                                <td><BidiText mono>{formatInTimezone(s.arrival_utc, tz)}</BidiText></td>
                                <td><BidiText mono>{formatDurationSeconds(s.wait_seconds)}</BidiText></td>
                                <td><BidiText mono>{formatDurationSeconds(s.service_seconds)}</BidiText></td>
                                <td><BidiText mono>{formatInTimezone(s.departure_utc, tz)}</BidiText></td>
                                <td className="num"><NumericCell>{s.cumulative_weight_kg}</NumericCell></td>
                                <td className="num"><NumericCell>{s.cumulative_volume_m3}</NumericCell></td>
                                <td><WindowTypeBadge type={s.window_type} /></td>
                                <td className="num">
                                  {s.lateness_seconds > 0 ? (
                                    <span className="text-warn fw-600">
                                      <NumericCell>{s.lateness_seconds} s ({s.lateness_penalty})</NumericCell>
                                    </span>
                                  ) : (
                                    '0'
                                  )}
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {/* Deterministic Summary (always works with AI disabled!) */}
              <div className="panel">
                <div className="panel-header">
                  <h2 className="panel-title">{t('planning.deterministicSummary')}</h2>
                  <span className="badge badge-neutral">DETERMINISTIC</span>
                </div>
                <div className="panel-body fs-sm" dir="auto">{version.deterministic_summary}</div>
              </div>
            </div>
          )}

          {/* Tab 2: Unassigned Order Resolution */}
          {activeTab === 'unassigned' && (
            <div className="panel">
              <div className="panel-header">
                <h2 className="panel-title">{t('planning.unassignedTitle')}</h2>
                <span className={`badge ${unresolvedCount === 0 ? 'badge-ok' : 'badge-warn'}`}>
                  {t('planning.unassignedProgress', {
                    resolved: version.unassigned_orders.length - unresolvedCount,
                    total: version.unassigned_orders.length,
                  })}
                </span>
              </div>
              <div className="panel-body stack">
                {version.unassigned_orders.length === 0 ? (
                  <div className="empty-state">{t('planning.allUnassignedResolved')}</div>
                ) : (
                  <>
                    {version.unassigned_orders.some(
                      (u) => u.reason_code === 'FAILED_INSERTION_INTO_CURRENT_ROUTES'
                    ) && (
                      <div className="banner banner-info" data-testid="local-diagnostic-warning">
                        <AlertTriangle size={16} style={{ flexShrink: 0 }} />
                        <div className="banner-content">{t('planning.localDiagnosticWarning')}</div>
                      </div>
                    )}

                    {version.unassigned_orders.map((u) => {
                      const draft = resolutionDraft[u.order_id] ?? { action: 'defer' as UnassignedResolutionAction, note: '' };
                      return (
                        <div key={u.order_id} className="panel" style={{ borderColor: u.resolution ? 'var(--status-ok-border)' : 'var(--status-warn-border)' }}>
                          <div className="panel-body stack-sm">
                            <div className="row-between">
                              <div className="row">
                                <BidiText mono className="fw-600">{u.order_id}</BidiText>
                                <span>{u.customer_name} — {u.location_label}</span>
                                <span className="badge badge-neutral"><BidiText mono>{u.source_depot_reference}</BidiText></span>
                                <span className="badge badge-warn"><BidiText mono>{u.reason_code}</BidiText></span>
                              </div>
                              {u.resolution ? (
                                <span className="badge badge-ok" data-testid="unassigned-resolved-badge">
                                  {t('planning.resolvedBadge', { action: u.resolution.action.toUpperCase() })}
                                </span>
                              ) : (
                                <span className="badge badge-warn">{t('planning.unresolvedBadge')}</span>
                              )}
                            </div>

                            <div className="fs-sm text-secondary">{u.evidence}</div>
                            <div className="fs-xs text-muted">
                              {t('planning.diagnosticScope')} <BidiText mono>{u.counterfactual_scope}</BidiText>
                            </div>

                            {u.resolution ? (
                              <div className="fs-xs text-ok">
                                {t('planning.resolvedBy', { actor: u.resolution.actor, note: u.resolution.note })}
                              </div>
                            ) : (
                              <div className="form-grid" style={{ marginTop: 4 }}>
                                <div className="field">
                                  <label className="field-label">{t('planning.resolutionAction')}</label>
                                  <select
                                    className="select"
                                    value={draft.action}
                                    onChange={(e) =>
                                      setResolutionDraft({
                                        ...resolutionDraft,
                                        [u.order_id]: { ...draft, action: e.target.value as UnassignedResolutionAction },
                                      })
                                    }
                                  >
                                    <option value="replan">{t('planning.resolutionActions.replan')}</option>
                                    <option value="defer">{t('planning.resolutionActions.defer')}</option>
                                    <option value="exclude">{t('planning.resolutionActions.exclude')}</option>
                                  </select>
                                </div>
                                <div className="field">
                                  <label className="field-label">{t('app.note')}</label>
                                  <input
                                    className="input"
                                    data-testid={'unassigned-note-' + u.order_id}
                                    placeholder={t('planning.resolutionNotePlaceholder')}
                                    value={draft.note}
                                    onChange={(e) =>
                                      setResolutionDraft({
                                        ...resolutionDraft,
                                        [u.order_id]: { ...draft, note: e.target.value },
                                      })
                                    }
                                  />
                                </div>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}

                    {unresolvedCount > 0 && (
                      <div className="stack-sm">
                        <ErrorBanner error={resolveUnassignedMut.error} />
                        <div className="row" style={{ justifyContent: 'flex-end' }}>
                        <button
                          type="button"
                          className="btn btn-primary"
                          disabled={resolveUnassignedMut.isPending ||
                            version.unassigned_orders.filter((u) => !u.resolution)
                              .some((u) => !resolutionDraft[u.order_id]?.note.trim())}
                          onClick={() => {
                            const items = version.unassigned_orders
                              .filter((u) => !u.resolution)
                              .map((u) => {
                                const entry = resolutionDraft[u.order_id]!;
                                return { order_id: u.order_id, action: entry.action, note: entry.note.trim() };
                              });
                            resolveUnassignedMut.mutate(items);
                          }}
                          data-testid="save-unassigned-resolutions"
                        >
                          {t('planning.saveResolutions')}
                        </button>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          )}

          {/* Tab 3: Verification & Provenance */}
          {activeTab === 'verification' && (
            <div className="grid-2">
              <div className="panel">
                <div className="panel-header">
                  <h2 className="panel-title">{t('planning.verificationChecks')}</h2>
                  <VerificationBadge state={version.verification.state} />
                </div>
                <div className="panel-body stack-sm">
                  <div className="kv-grid">
                    <div className="kv-item">
                      <span className="kv-label">{t('planning.objectiveSolver')}</span>
                      <span className="kv-value"><NumericCell>{version.verification.objective_solver ?? '—'}</NumericCell></span>
                    </div>
                    <div className="kv-item">
                      <span className="kv-label">{t('planning.objectiveRecomputed')}</span>
                      <span className="kv-value"><NumericCell>{version.verification.objective_recomputed ?? '—'}</NumericCell></span>
                    </div>
                    <div className="kv-item">
                      <span className="kv-label">{t('planning.objectiveDelta')}</span>
                      <span className="kv-value"><NumericCell>{version.verification.objective_difference ?? '—'}</NumericCell></span>
                    </div>
                  </div>
                  <div className="stack-sm" style={{ marginTop: 8 }}>
                    {version.verification.checks.length === 0 ? (
                      <div className="fs-sm text-muted">{t('planning.verifierNotRun')}</div>
                    ) : (
                      version.verification.checks.map((chk) => (
                        <div key={chk.code} className={`banner ${chk.passed ? 'banner-ok' : 'banner-danger'}`}>
                          {chk.passed ? <CheckCircle2 size={15} /> : <XCircle size={15} />}
                          <div className="banner-content">
                            <div className="fw-600 fs-sm">{chk.label}</div>
                            <div className="fs-xs">{chk.detail}</div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>

              <div className="panel">
                <div className="panel-header">
                  <h2 className="panel-title">{t('planning.provenanceTitle')}</h2>
                </div>
                <div className="panel-body stack">
                  <div className="kv-grid">
                    <div className="kv-item">
                      <span className="kv-label">{t('planning.snapshotHash')}</span>
                      <span className="kv-value fs-xs" title={version.provenance.snapshot_hash}>
                        <BidiText mono>{truncateHash(version.provenance.snapshot_hash)}</BidiText>
                      </span>
                    </div>
                    <div className="kv-item">
                      <span className="kv-label">{t('planning.matrixHash')}</span>
                      <span className="kv-value fs-xs" title={version.provenance.matrix_hash}>
                        <BidiText mono>{truncateHash(version.provenance.matrix_hash)}</BidiText>
                      </span>
                    </div>
                    <div className="kv-item">
                      <span className="kv-label">{t('planning.matrixProvider')}</span>
                      <span className="kv-value fs-xs"><BidiText mono>{version.provenance.matrix_provider}</BidiText></span>
                    </div>
                    <div className="kv-item">
                      <span className="kv-label">{t('planning.solverAdapter')}</span>
                      <span className="kv-value fs-xs"><BidiText mono>{version.solver.adapter} v{version.solver.version}</BidiText></span>
                    </div>
                    <div className="kv-item">
                      <span className="kv-label">{t('planning.nativeStatus')}</span>
                      <span className="kv-value fs-xs"><BidiText mono>{version.solver.native_status}</BidiText></span>
                    </div>
                    <div className="kv-item">
                      <span className="kv-label">{t('planning.schemaVersion')}</span>
                      <span className="kv-value fs-xs"><BidiText mono>{version.provenance.schema_version}</BidiText></span>
                    </div>
                  </div>

                  <div>
                    <h3 className="panel-title" style={{ marginBottom: 8 }}>{t('planning.runEventsTitle')}</h3>
                    {(runEventsQ.data ?? []).length === 0 ? (
                      <div className="fs-xs text-muted">{t('planning.noRunEvents')}</div>
                    ) : (
                      <div className="timeline">
                        {(runEventsQ.data ?? []).map((evt) => (
                          <div key={evt.id} className="timeline-item">
                            <div className="row-between">
                              <span className="fw-600 fs-xs"><BidiText mono>{evt.event_type}</BidiText></span>
                              <span className="fs-xs text-muted">
                                <BidiText mono>{formatInTimezone(evt.created_at, tz, true)}</BidiText>
                              </span>
                            </div>
                            <div className="fs-xs text-secondary">{evt.message}</div>
                            <div className="fs-xs text-muted">
                              <BidiText mono>{evt.stage}</BidiText> · {evt.actor}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Tab 4: What-if Scenario Comparison */}
          {activeTab === 'compare' && (
            <div className="panel">
              <div className="toolbar">
                <div className="toolbar-group">
                  <span className="fw-600 fs-sm">{t('planning.compareOther')}:</span>
                  <select
                    className="select"
                    style={{ width: 320 }}
                    value={effectiveCompareOtherId}
                    onChange={(e) => setCompareOtherId(e.target.value)}
                  >
                    <option value="">{t('planning.selectRunOption')}</option>
                    {(runsQ.data ?? [])
                      .filter((r) => r.id !== activeRun.id)
                      .map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.id} — {r.label}
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              <div className="panel-body">
                {!compareQ.data ? (
                  <div className="empty-state">{t('planning.compareEmpty')}</div>
                ) : (
                  <div className="stack-sm">
                    {!compareQ.data.cost_basis_match && (
                      <div className="banner banner-warn">{t('planning.costBasisMismatch')}</div>
                    )}
                    <div className="table-wrap">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>{t('planning.table.metric')}</th>
                            <th className="num">{t('planning.compareBase')} ({compareQ.data.base_run_id})</th>
                            <th className="num">{t('planning.compareOther')} ({compareQ.data.other_run_id})</th>
                            <th className="num">{t('planning.deltaLabel')}</th>
                          </tr>
                        </thead>
                        <tbody>
                          <tr>
                            <td>{t('planning.kpis.served')}</td>
                            <td className="num"><NumericCell>{compareQ.data.base_kpis.served_count}</NumericCell></td>
                            <td className="num"><NumericCell>{compareQ.data.other_kpis.served_count}</NumericCell></td>
                            <td className="num">{formatDelta(compareQ.data.deltas.served_count, false, String)}</td>
                          </tr>
                          <tr>
                            <td>{t('planning.kpis.unassigned')}</td>
                            <td className="num"><NumericCell>{compareQ.data.base_kpis.unassigned_count}</NumericCell></td>
                            <td className="num"><NumericCell>{compareQ.data.other_kpis.unassigned_count}</NumericCell></td>
                            <td className="num">{formatDelta(compareQ.data.deltas.unassigned_count, true, String)}</td>
                          </tr>
                          <tr>
                            <td>{t('planning.kpis.vehicles')}</td>
                            <td className="num"><NumericCell>{compareQ.data.base_kpis.vehicles_used}</NumericCell></td>
                            <td className="num"><NumericCell>{compareQ.data.other_kpis.vehicles_used}</NumericCell></td>
                            <td className="num">{formatDelta(compareQ.data.deltas.vehicles_used, true, String)}</td>
                          </tr>
                          <tr>
                            <td>{t('planning.kpis.distance')}</td>
                            <td className="num"><NumericCell>{formatDistanceM(compareQ.data.base_kpis.total_distance_m)}</NumericCell></td>
                            <td className="num"><NumericCell>{formatDistanceM(compareQ.data.other_kpis.total_distance_m)}</NumericCell></td>
                            <td className="num">{formatDelta(compareQ.data.deltas.total_distance_m, true, (v) => `${Math.round(v)} m`)}</td>
                          </tr>
                          <tr>
                            <td>{t('planning.kpis.duration')}</td>
                            <td className="num"><NumericCell>{formatDurationSeconds(compareQ.data.base_kpis.total_duration_seconds)}</NumericCell></td>
                            <td className="num"><NumericCell>{formatDurationSeconds(compareQ.data.other_kpis.total_duration_seconds)}</NumericCell></td>
                            <td className="num">{formatDelta(compareQ.data.deltas.total_duration_seconds, true, formatDurationSeconds)}</td>
                          </tr>
                          <tr>
                            <td>{t('planning.kpis.lateness')}</td>
                            <td className="num"><NumericCell>{compareQ.data.base_kpis.total_lateness_seconds} s</NumericCell></td>
                            <td className="num"><NumericCell>{compareQ.data.other_kpis.total_lateness_seconds} s</NumericCell></td>
                            <td className="num">{formatDelta(compareQ.data.deltas.total_lateness_seconds, true, (v) => `${v} s`)}</td>
                          </tr>
                          <tr>
                            <td>{t('planning.kpis.cost')} ({t(`costBasis.${compareQ.data.base_kpis.cost_basis}`)})</td>
                            <td className="num"><NumericCell>{formatCostMinor(compareQ.data.base_kpis.estimated_cost_minor, compareQ.data.base_kpis.currency)}</NumericCell></td>
                            <td className="num"><NumericCell>{formatCostMinor(compareQ.data.other_kpis.estimated_cost_minor, compareQ.data.other_kpis.currency)}</NumericCell></td>
                            <td className="num">
                              {compareQ.data.cost_basis_match && compareQ.data.deltas.estimated_cost_minor !== null
                                ? formatDelta(compareQ.data.deltas.estimated_cost_minor, true, (v) => `${v}`)
                                : '—'}
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Tab 5: Human Approval & Exact-Version Export */}
          {activeTab === 'approval' && (
            <div className="grid-2">
              <div className="panel">
                <div className="panel-header">
                  <h2 className="panel-title">{t('planning.approvalTitle')}</h2>
                  <ApprovalBadge state={version.approval.state} />
                </div>
                <div className="panel-body stack-sm">
                  <ErrorBanner error={approvalMut.error} />
                  {!isVerifierPassed && (
                    <div className="banner banner-danger">{t('planning.approvalBlockedVerifier')}</div>
                  )}
                  {isVerifierPassed && !isReviewableOutcome && (
                    <div className="banner banner-danger">{t('planning.approvalBlockedOutcome')}</div>
                  )}
                  {isSuperseded && (
                    <div className="banner banner-warn">{t('planning.approvalBlockedSuperseded')}</div>
                  )}
                  {isVerifierPassed && !isSuperseded && unresolvedCount > 0 && (
                    <div className="banner banner-warn">
                      {t('planning.approvalBlockedUnassigned', { remaining: unresolvedCount })}
                    </div>
                  )}

                  <div className="kv-grid">
                    <div className="kv-item">
                      <span className="kv-label">{t('planning.exactPlanVersionId')}</span>
                      <span className="kv-value"><BidiText mono>{version.id}</BidiText></span>
                    </div>
                    <div className="kv-item">
                      <span className="kv-label">{t('planning.approverLabel')}</span>
                      <span className="kv-value">{version.approval.approver ?? '—'}</span>
                    </div>
                    <div className="kv-item">
                      <span className="kv-label">{t('planning.decidedAtLabel')}</span>
                      <span className="kv-value">
                        {version.approval.decided_at ? (
                          <BidiText mono>{formatInTimezone(version.approval.decided_at, tz, true)}</BidiText>
                        ) : '—'}
                      </span>
                    </div>
                  </div>

                  <div className="field">
                    <label className="field-label">{t('planning.approvalNote')}</label>
                    <textarea
                      className="textarea"
                      disabled={isSuperseded}
                      value={approvalNote}
                      onChange={(e) => setApprovalNote(e.target.value)}
                    />
                  </div>

                  <div className="row" style={{ justifyContent: 'space-between' }}>
                    {!isSuperseded && isVerifierPassed && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => {
                          setEditVerNote('');
                          setEditExcludedOrderIds([]);
                          setEditRouteOrderNote('');
                          setEditVerOpen(true);
                        }}
                        data-testid="edit-plan-version-btn"
                      >
                        <Pencil size={13} />
                        {t('planning.createEditedVersion')}
                      </button>
                    )}
                    <div className="row" style={{ marginInlineStart: 'auto' }}>
                      <button
                        type="button"
                        className="btn btn-danger"
                        disabled={isSuperseded || activeRun?.job.status !== 'COMPLETED' || approvalMut.isPending}
                        onClick={() => approvalMut.mutate('REJECTED')}
                      >
                        {t('planning.rejectBtn')}
                      </button>
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={!canApprove || approvalMut.isPending}
                        onClick={() => approvalMut.mutate('APPROVED')}
                        data-testid="approve-version-btn"
                      >
                        <CheckCircle2 size={14} />
                        {t('planning.approveBtn')}
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              <div className="panel">
                <div className="panel-header">
                  <h2 className="panel-title">{t('planning.exportTitle')}</h2>
                </div>
                <div className="panel-body stack">
                  <p className="fs-sm text-secondary" style={{ margin: 0 }}>
                    {t('planning.exportGateNote')}
                  </p>
                  <div className="row">
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={!canExport}
                      onClick={() => handleExport('pdf')}
                      data-testid="export-pdf-btn"
                    >
                      <Download size={14} />
                      {t('planning.exportPdf')} (<BidiText mono>v{version.version_number}</BidiText>)
                    </button>
                    <button
                      type="button"
                      className="btn"
                      disabled={!canExport}
                      onClick={() => handleExport('xlsx')}
                      data-testid="export-xlsx-btn"
                    >
                      <Download size={14} />
                      {t('planning.exportXlsx')} (<BidiText mono>v{version.version_number}</BidiText>)
                    </button>
                  </div>
                  {APP_ENV.apiMode === 'mock' && (
                    <div className="fs-xs text-muted">{t('planning.mockExportNotice')}</div>
                  )}
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* Create Planning Run Modal */}
      <Modal
        open={createOpen}
        wide
        title={t('planning.createRun')}
        onClose={() => setCreateOpen(false)}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setCreateOpen(false)}>{t('app.cancel')}</button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={runForm.order_ids.length === 0 || runForm.vehicle_ids.length === 0 || createRunMut.isPending}
              onClick={() => createRunMut.mutate()}
            >
              {t('planning.createRunForm.submit')}
            </button>
          </>
        }
      >
        <div className="stack-sm">
          <ErrorBanner error={createRunMut.error} />
          {unresolvedInCreateSelection > 0 && (
            <div className="banner banner-warn">
              {t('planning.createRunForm.unresolvedWarning', { count: unresolvedInCreateSelection })}
            </div>
          )}
          <div className="form-grid">
            <div className="field">
              <label className="field-label">{t('planning.createRunForm.label')}</label>
              <input className="input" value={runForm.label} onChange={(e) => setRunForm({ ...runForm, label: e.target.value })} />
            </div>
            <div className="field">
              <label className="field-label">{t('planning.createRunForm.requestedDate')}</label>
              <input type="date" className="input mono" dir="ltr" value={runForm.requested_date} onChange={(e) => setRunForm({ ...runForm, requested_date: e.target.value })} />
            </div>
            <div className="field">
              <label className="field-label">{t('planning.createRunForm.objectivePolicy')}</label>
              <select
                className="select"
                value={runForm.cost_basis}
                onChange={(e) => {
                  const basis = e.target.value as CostBasis;
                  setRunForm({ ...runForm, cost_basis: basis, objective_policy_id: OBJECTIVE_POLICY_IDS[basis] });
                }}
              >
                <option value="distance_proxy">{t('costBasis.distance_proxy')}</option>
                <option value="time_proxy">{t('costBasis.time_proxy')}</option>
                <option value="weighted_proxy">{t('costBasis.weighted_proxy')}</option>
                <option value="configured_rates">{t('costBasis.configured_rates')}</option>
              </select>
            </div>
            <div className="field">
              <label className="field-label">{t('planning.createRunForm.timeLimit')}</label>
              <input
                type="number"
                min={1}
                className="input mono"
                value={runForm.solver_time_seconds}
                onChange={(e) => setRunForm({ ...runForm, solver_time_seconds: Number(e.target.value) })}
              />
            </div>
          </div>

          <div className="field">
            <span className="field-label">{t('planning.createRunForm.ordersSelect')} ({runForm.order_ids.length})</span>
            <div style={{ maxHeight: 160, overflowY: 'auto', border: '1px solid var(--color-border)', borderRadius: 4, padding: 8 }} className="stack-sm">
              {(ordersQ.data ?? []).filter(eligiblePlanningOrder).map((o) => (
                <label key={o.id} className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={runForm.order_ids.includes(o.id)}
                    onChange={() =>
                      setRunForm((p) => ({
                        ...p,
                        order_ids: p.order_ids.includes(o.id)
                          ? p.order_ids.filter((id) => id !== o.id)
                          : [...p.order_ids, o.id],
                      }))
                    }
                  />
                  <BidiText mono className="fw-600">{o.id}</BidiText>
                  <span className="fs-xs text-secondary">{o.source_depot_reference} · {o.window_type} · {o.assignment_mode}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="field">
            <span className="field-label">{t('planning.createRunForm.vehiclesSelect')} ({runForm.vehicle_ids.length})</span>
            <div className="row" style={{ gap: 12 }}>
              {(vehiclesQ.data ?? []).map((v) => (
                <label key={v.id} className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={runForm.vehicle_ids.includes(v.id)}
                    onChange={() =>
                      setRunForm((p) => ({
                        ...p,
                        vehicle_ids: p.vehicle_ids.includes(v.id)
                          ? p.vehicle_ids.filter((id) => id !== v.id)
                          : [...p.vehicle_ids, v.id],
                      }))
                    }
                  />
                  <BidiText mono>{v.reference}</BidiText>
                </label>
              ))}
            </div>
          </div>
        </div>
      </Modal>

      {/* What-If Scenario Modal */}
      <Modal
        open={whatIfOpen}
        title={t('planning.whatIfModal.title')}
        onClose={() => setWhatIfOpen(false)}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setWhatIfOpen(false)}>{t('app.cancel')}</button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!whatIfForm.scenario_label.trim() || !whatIfForm.vehicle_ids.length || !validScenarioOverrides || !Number.isFinite(Number(whatIfForm.solver_time_seconds)) || Number(whatIfForm.solver_time_seconds) <= 0 || whatIfMut.isPending}
              onClick={() => whatIfMut.mutate()}
              data-testid="submit-whatif-btn"
            >
              {t('planning.whatIfModal.submit')}
            </button>
          </>
        }
      >
        <div className="stack-sm">
          <ErrorBanner error={whatIfMut.error} />
          <p className="fs-xs text-secondary" style={{ margin: 0 }}>
            {t('planning.whatIfModal.subtitle', { version: version?.id ?? '' })}
          </p>
          <div className="field">
            <label className="field-label">{t('planning.whatIfModal.label')}</label>
            <input className="input" value={whatIfForm.scenario_label} onChange={(e) => setWhatIfForm({ ...whatIfForm, scenario_label: e.target.value })} />
          </div>
          <div className="field">
            <label className="field-label">{t('planning.whatIfModal.timeLimit')}</label>
            <input
              type="number"
              min={1}
              className="input mono"
              value={whatIfForm.solver_time_seconds}
              onChange={(e) => setWhatIfForm({ ...whatIfForm, solver_time_seconds: Number(e.target.value) })}
            />
          </div>
          <div className="field">
            <span className="field-label">{t('planning.whatIfModal.excludeOrders')}</span>
            <div className="stack-sm" style={{ maxHeight: 140, overflowY: 'auto' }}>
              {scenarioOrders.map(([id, mode]) => (
                <label key={id} className="checkbox-row">
                  <input type="checkbox" disabled={mode === 'MANDATORY'}
                    checked={whatIfForm.excluded_order_ids.includes(id)}
                    onChange={() => setWhatIfForm((p) => ({ ...p, excluded_order_ids:
                      p.excluded_order_ids.includes(id) ? p.excluded_order_ids.filter((x) => x !== id) : [...p.excluded_order_ids, id] }))} />
                  <BidiText mono>{id}</BidiText>
                  {mode === 'MANDATORY' && <span className="badge">{t('planning.whatIfModal.mandatory')}</span>}
                </label>
              ))}
            </div>
          </div>
          <div className="field">
            <span className="field-label">{t('planning.whatIfModal.addOrders')}</span>
            <div className="stack-sm" style={{ maxHeight: 140, overflowY: 'auto' }}>
              {(ordersQ.data ?? []).filter((order) => eligiblePlanningOrder(order) && !scenarioBaseIds.has(order.id)).map((order) => (
                <label key={order.id} className="checkbox-row">
                  <input type="checkbox" checked={whatIfForm.added_order_ids.includes(order.id)}
                    onChange={() => setWhatIfForm((p) => ({ ...p, added_order_ids:
                      p.added_order_ids.includes(order.id) ? p.added_order_ids.filter((id) => id !== order.id) : [...p.added_order_ids, order.id] }))} />
                  <BidiText mono>{order.id}</BidiText>
                </label>
              ))}
            </div>
          </div>
          <div className="field">
            <label className="field-label">{t('planning.whatIfModal.objective')}</label>
            <select className="select" value={whatIfForm.objective_policy_override}
              onChange={(e) => setWhatIfForm({ ...whatIfForm, objective_policy_override: e.target.value })}>
              <option value="">{t('planning.whatIfModal.inheritPolicy')}</option>
              {(Object.entries(OBJECTIVE_POLICY_IDS) as Array<[CostBasis, string]>).map(([basis, id]) => (
                <option key={id} value={id}>{t('costBasis.' + basis)}</option>
              ))}
              {company?.objective_policy && !Object.values(OBJECTIVE_POLICY_IDS).includes(company.objective_policy.policy_id) &&
                <option value={company.objective_policy.policy_id}>{company.objective_policy.label}</option>}
            </select>
          </div>
          <div className="field">
            <span className="field-label">{t('planning.whatIfModal.vehicles')}</span>
            <div className="stack-sm" style={{ maxHeight: 260, overflowY: 'auto' }}>
              {(vehiclesQ.data ?? []).filter((v) => v.active).map((vehicle) => {
                const selected = whatIfForm.vehicle_ids.includes(vehicle.id);
                const draft = whatIfForm.vehicle_overrides[vehicle.id];
                const updateDraft = (patch: Partial<ScenarioVehicleDraft>) => setWhatIfForm((p) => ({
                  ...p, vehicle_overrides: { ...p.vehicle_overrides, [vehicle.id]: { ...p.vehicle_overrides[vehicle.id]!, ...patch } },
                }));
                return (
                  <div className="stack-sm" key={vehicle.id}>
                    <label className="checkbox-row">
                      <input type="checkbox" checked={selected} onChange={() => setWhatIfForm((p) => ({ ...p, vehicle_ids:
                        selected ? p.vehicle_ids.filter((id) => id !== vehicle.id) : [...p.vehicle_ids, vehicle.id] }))} />
                      <BidiText mono>{vehicle.reference}</BidiText>
                    </label>
                    {selected && <label className="checkbox-row">
                      <input type="checkbox" checked={Boolean(draft)} onChange={(e) => {
                        const enabled = e.target.checked;
                        setWhatIfForm((p) => {
                          const overrides = { ...p.vehicle_overrides };
                          if (enabled) overrides[vehicle.id] = { available: 'inherit', useWindow: false,
                            ...vehicle.work_window, maxDuration: '' };
                          else delete overrides[vehicle.id];
                          return { ...p, vehicle_overrides: overrides };
                        });
                      }} />{t('planning.whatIfModal.dailyOverrides')}
                    </label>}
                    {selected && draft && <div className="form-grid">
                      <label className="field">
                        <span className="field-label">{t('fleet.fields.available')}</span>
                        <select className="select" value={draft.available}
                          onChange={(e) => updateDraft({ available: e.target.value as ScenarioVehicleDraft['available'] })}>
                          <option value="inherit">{t('planning.whatIfModal.inheritAvailability')}</option>
                          <option value="true">{t('planning.whatIfModal.vehicleAvailable')}</option>
                          <option value="false">{t('planning.whatIfModal.vehicleUnavailable')}</option>
                        </select>
                      </label>
                      {draft.available !== 'false' && <>
                      <label className="checkbox-row"><input type="checkbox" checked={draft.useWindow}
                        onChange={(e) => updateDraft({ useWindow: e.target.checked })} />{t('fleet.fields.workWindow')}</label>
                      {draft.useWindow && (['start_hhmm', 'end_hhmm'] as const).map((field) => <div className="field" key={field}>
                        <label className="field-label">{t(field === 'start_hhmm' ? 'fleet.fields.startTime' : 'fleet.fields.endTime')}</label>
                        <input className="input mono" dir="ltr" value={draft[field]} onChange={(e) => updateDraft({ [field]: e.target.value })} />
                      </div>)}
                      <div className="field"><label className="field-label">{t('fleet.fields.overrideMaxDuration')}</label>
                        <input type="number" min="1" className="input mono" value={draft.maxDuration}
                          onChange={(e) => updateDraft({ maxDuration: e.target.value })} /></div>
                      </>}
                    </div>}
                  </div>
                );
              })}
            </div>
          </div>
          <div className="field">
            <span className="field-label">{t('planning.whatIfModal.serviceOverrides')}</span>
            <div className="stack-sm" style={{ maxHeight: 160, overflowY: 'auto' }}>
              {[...scenarioSelectedIds].map((id) => <label className="checkbox-row" key={id}>
                <BidiText mono>{id}</BidiText>
                <input type="number" min="0" className="input mono" value={whatIfForm.service_overrides[id] ?? ''}
                  onChange={(e) => setWhatIfForm((p) => ({ ...p, service_overrides: { ...p.service_overrides, [id]: e.target.value } }))} />
              </label>)}
            </div>
          </div>
        </div>
      </Modal>

      {/* Edit Plan Version Modal (Supersedes prior approval) */}
      <Modal
        open={editVerOpen}
        title={t('planning.createEditedVersion')}
        onClose={() => setEditVerOpen(false)}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setEditVerOpen(false)}>
              {t('app.cancel')}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!editVerNote.trim() || editVersionMut.isPending}
              onClick={() => editVersionMut.mutate()}
              data-testid="submit-edit-version-btn"
            >
              {t('planning.submitEditedVersion')}
            </button>
          </>
        }
      >
        <div className="stack-sm">
          <ErrorBanner error={editVersionMut.error} />
          <div className="banner banner-warn">
            <AlertTriangle size={16} style={{ flexShrink: 0 }} />
            <div className="banner-content">{t('planning.editSupersedesWarning')}</div>
          </div>
          <div className="field">
            <label className="field-label" htmlFor="edit-version-note">
              {t('app.reason')} *
            </label>
            <textarea
              id="edit-version-note"
              className="textarea"
              value={editVerNote}
              placeholder={t('planning.editNotePlaceholder')}
              onChange={(e) => setEditVerNote(e.target.value)}
            />
          </div>
          {version && version.routes.some((rt) => rt.stops.length > 0) && (
            <div className="field">
              <span className="field-label">
                {t('planning.editExcludeOrdersLabel')} ({editExcludedOrderIds.length})
              </span>
              <div
                style={{ maxHeight: 160, overflowY: 'auto', border: '1px solid var(--color-border)', borderRadius: 4, padding: 8 }}
                className="stack-sm"
              >
                {version.routes.flatMap((rt) =>
                  rt.stops.map((stop) => {
                    const assignmentMode = stop.assignment_mode;
                    const isMandatory = assignmentMode === 'MANDATORY';
                    return (
                      <label
                        key={stop.order_id}
                        className="checkbox-row"
                        style={isMandatory ? { opacity: 0.72, cursor: 'not-allowed' } : undefined}
                      >
                        <input
                          type="checkbox"
                          disabled={isMandatory}
                          checked={!isMandatory && editExcludedOrderIds.includes(stop.order_id)}
                          data-testid={`edit-exclude-order-${stop.order_id}`}
                          onChange={() => {
                            if (isMandatory) return;
                            setEditExcludedOrderIds((prev) =>
                              prev.includes(stop.order_id)
                                ? prev.filter((id) => id !== stop.order_id)
                                : [...prev, stop.order_id]
                            );
                          }}
                        />
                        <BidiText mono className="fw-600">{stop.order_id}</BidiText>
                        {isMandatory && (
                          <span className="badge badge-neutral">
                            <BidiText mono>MANDATORY</BidiText>
                          </span>
                        )}
                        <span className="fs-xs text-secondary">
                          <BidiText mono>{rt.vehicle_reference}</BidiText> · #{stop.stop_sequence} · {stop.customer_name}
                        </span>
                      </label>
                    );
                  })
                )}
              </div>
              <span className="fs-xs text-muted">{t('planning.editExcludeOrdersHint')}</span>
              <span className="fs-xs text-muted">{t('planning.editMandatoryLockedHint')}</span>
            </div>
          )}
          <div className="field">
            <label className="field-label" htmlFor="edit-route-order-note">
              {t('planning.editRouteOrderNoteLabel')}
            </label>
            <input
              id="edit-route-order-note"
              className="input"
              value={editRouteOrderNote}
              placeholder={t('planning.editRouteOrderNotePlaceholder')}
              onChange={(e) => setEditRouteOrderNote(e.target.value)}
            />
          </div>
        </div>
      </Modal>
    </div>
  );
}
