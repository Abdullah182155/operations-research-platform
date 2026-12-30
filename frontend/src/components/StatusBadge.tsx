import { useI18n } from '../i18n';
import type {
  ApprovalState,
  ImportRowState,
  JobStatus,
  LocationReviewState,
  OrderStatus,
  SolverOutcome,
  VerificationState,
} from '../api/types';

type Tone = 'ok' | 'warn' | 'info' | 'danger' | 'neutral' | 'accent';

function Badge({ tone, label, dot = false, title }: { tone: Tone; label: string; dot?: boolean; title?: string }) {
  return (
    <span className={`badge badge-${tone}`} title={title}>
      {dot && <span className="badge-dot" aria-hidden="true" />}
      {label}
    </span>
  );
}

export function JobStatusBadge({ status }: { status: JobStatus }) {
  const { t } = useI18n();
  const tone: Tone =
    status === 'COMPLETED'
      ? 'ok'
      : status === 'FAILED'
        ? 'danger'
        : status === 'CANCELLED' || status === 'QUEUED'
          ? 'neutral'
          : 'info';
  return <Badge tone={tone} label={t(`states.job.${status}`)} dot />;
}

export function SolverOutcomeBadge({ outcome }: { outcome: SolverOutcome | null }) {
  const { t } = useI18n();
  if (!outcome) return <Badge tone="neutral" label="—" />;
  const tone: Tone =
    outcome === 'OPTIMAL'
      ? 'ok'
      : outcome === 'FEASIBLE' || outcome === 'PARTIAL'
        ? 'warn'
        : outcome === 'TIMEOUT_WITH_CANDIDATE'
          ? 'info'
          : 'danger';
  return <Badge tone={tone} label={t(`states.solver.${outcome}`)} dot />;
}

export function VerificationBadge({ state }: { state: VerificationState }) {
  const { t } = useI18n();
  const tone: Tone =
    state === 'PASSED'
      ? 'ok'
      : state === 'FAILED'
        ? 'danger'
        : state === 'PENDING'
          ? 'info'
          : 'neutral';
  return <Badge tone={tone} label={t(`states.verification.${state}`)} dot />;
}

export function ApprovalBadge({ state }: { state: ApprovalState }) {
  const { t } = useI18n();
  const tone: Tone =
    state === 'APPROVED'
      ? 'ok'
      : state === 'PENDING_REVIEW'
        ? 'warn'
        : state === 'REJECTED'
          ? 'danger'
          : 'neutral';
  return <Badge tone={tone} label={t(`states.approval.${state}`)} dot />;
}

export function RowStateBadge({ state }: { state: ImportRowState }) {
  const { t } = useI18n();
  const tone: Tone = state === 'READY' ? 'ok' : state === 'NEEDS_REVIEW' ? 'warn' : 'danger';
  return <Badge tone={tone} label={t(`states.row.${state}`)} dot />;
}

export function LocationStateBadge({ state }: { state: LocationReviewState }) {
  const { t } = useI18n();
  return (
    <Badge
      tone={state === 'CONFIRMED' ? 'ok' : 'warn'}
      label={t(`states.location.${state}`)}
      dot
    />
  );
}

export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  const { t } = useI18n();
  const tone: Tone =
    status === 'COMPLETED' || status === 'PLANNED'
      ? 'ok'
      : status === 'IN_PROGRESS'
        ? 'info'
        : status === 'DEFERRED'
          ? 'warn'
          : status === 'CANCELLED'
            ? 'neutral'
            : 'accent';
  return <Badge tone={tone} label={t(`states.order.${status}`)} />;
}

export function WindowTypeBadge({ type }: { type: 'HARD' | 'SOFT' }) {
  return (
    <span className={`badge ${type === 'HARD' ? 'badge-neutral' : 'badge-warn'}`}>
      {type}
    </span>
  );
}

/** Displays all 4 state dimensions separately — NEVER flattened into one icon. */
export function FourDimensionStatusStrip({
  jobStatus,
  solverOutcome,
  optimalityProven,
  verificationState,
  approvalState,
  failedStage,
}: {
  jobStatus: JobStatus;
  solverOutcome: SolverOutcome | null;
  optimalityProven?: boolean;
  verificationState: VerificationState;
  approvalState: ApprovalState;
  failedStage?: JobStatus | null;
}) {
  const { t } = useI18n();
  return (
    <div className="status-strip" role="region" aria-label="Plan status dimensions">
      <div className="status-dim-card" data-testid="status-dim-job">
        <span className="status-dim-label">{t('states.dimensions.job')}</span>
        <div>
          <JobStatusBadge status={jobStatus} />
        </div>
        {failedStage && (
          <span className="status-dim-sub text-danger">
            Failed at <bdi dir="ltr" className="mono">{failedStage}</bdi>
          </span>
        )}
      </div>
      <div className="status-dim-card" data-testid="status-dim-solver">
        <span className="status-dim-label">{t('states.dimensions.solver')}</span>
        <div>
          <SolverOutcomeBadge outcome={solverOutcome} />
        </div>
        {solverOutcome && solverOutcome !== 'OPTIMAL' && optimalityProven === false && (
          <span className="status-dim-sub">{t('planning.optimalityNotProven').split('—')[0]}</span>
        )}
      </div>
      <div className="status-dim-card" data-testid="status-dim-verification">
        <span className="status-dim-label">{t('states.dimensions.verification')}</span>
        <div>
          <VerificationBadge state={verificationState} />
        </div>
        {verificationState === 'FAILED' && (
          <span className="status-dim-sub text-danger">Approval & export blocked</span>
        )}
      </div>
      <div className="status-dim-card" data-testid="status-dim-approval">
        <span className="status-dim-label">{t('states.dimensions.approval')}</span>
        <div>
          <ApprovalBadge state={approvalState} />
        </div>
      </div>
    </div>
  );
}
