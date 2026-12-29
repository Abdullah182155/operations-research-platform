import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Info, FileSpreadsheet, Route } from 'lucide-react';
import { importsApi, planningApi } from '../../api/endpoints';
import { useAuth } from '../../app/AuthContext';
import { useI18n } from '../../i18n';
import { APP_ENV } from '../../config/env';
import { BidiText } from '../../components/BidiText';
import {
  ApprovalBadge,
  JobStatusBadge,
  SolverOutcomeBadge,
  VerificationBadge,
} from '../../components/StatusBadge';
import { ErrorBanner, LoadingState } from '../../components/Overlays';
import { formatDistanceCompact } from '../../utils/format';

export function OverviewPage() {
  const { company } = useAuth();
  const { t } = useI18n();

  const runsQ = useQuery({ queryKey: ['planning-runs'], queryFn: planningApi.listRuns });
  const importsQ = useQuery({ queryKey: ['imports'], queryFn: importsApi.list });

  const runs = runsQ.data ?? [];
  const imports = importsQ.data ?? [];

  const importsNeedingReview = imports.filter(
    (b) => b.status !== 'COMMITTED' && (b.counts.needs_review > 0 || b.counts.blocked > 0)
  );
  const awaitingApproval = runs.filter(
    (r) => r.latest_verification_state === 'PASSED' && r.latest_approval_state === 'PENDING_REVIEW'
  );
  const blockedRuns = runs.filter(
    (r) =>
      r.latest_verification_state === 'FAILED' ||
      r.latest_solver_outcome === 'INFEASIBLE' ||
      r.latest_solver_outcome === 'INVALID' ||
      r.latest_solver_outcome === 'TIMEOUT_NO_CANDIDATE'
  );
  const unresolvedUnassignedTotal = runs.reduce(
    (sum, r) => sum + (r.latest_verification_state === 'PASSED' ? r.unresolved_unassigned_count : 0),
    0
  );

  return (
    <div className="stack">
      <div className="page-header">
        <div className="page-title-block">
          <h1 className="page-title">{t('overview.title')}</h1>
          <p className="page-subtitle">{t('overview.subtitle')}</p>
        </div>
        <div className="page-actions">
          <Link to="/imports" className="btn">
            <FileSpreadsheet size={14} />
            {t('overview.newImport')}
          </Link>
          <Link to="/planning" className="btn btn-primary">
            <Route size={14} />
            {t('overview.newRun')}
          </Link>
        </div>
      </div>

      {APP_ENV.apiMode === 'mock' && (
        <div className="banner banner-info">
          <Info size={16} style={{ flexShrink: 0, marginTop: 1 }} />
          <div className="banner-content">{t('overview.mockDisclaimer')}</div>
        </div>
      )}

      {(runsQ.error || importsQ.error) && (
        <ErrorBanner error={runsQ.error ?? importsQ.error} />
      )}

      {runsQ.isLoading || importsQ.isLoading ? (
        <LoadingState />
      ) : (
        <>
          <div className="grid-4">
            <div className={`attention-card ${importsNeedingReview.length > 0 ? 'warn' : 'ok'}`}>
              <span className="kv-label">{t('overview.cardImportsTitle')}</span>
              <div className="attention-count">{importsNeedingReview.length}</div>
              <div className="fs-xs text-secondary">
                {importsNeedingReview.length > 0
                  ? t('overview.rowsCount', {
                      count: importsNeedingReview.reduce((s, b) => s + b.counts.needs_review + b.counts.blocked, 0),
                    })
                  : t('overview.cardImportsEmpty')}
              </div>
              <Link to="/imports" className="fs-xs fw-600 row" style={{ gap: 4, marginTop: 'auto' }}>
                {t('overview.cardImportsAction')} <ArrowRight size={12} className="flip-rtl" />
              </Link>
            </div>

            <div className={`attention-card ${awaitingApproval.length > 0 ? 'info' : 'ok'}`}>
              <span className="kv-label">{t('overview.cardApprovalsTitle')}</span>
              <div className="attention-count">{awaitingApproval.length}</div>
              <div className="fs-xs text-secondary">
                {awaitingApproval.length > 0
                  ? awaitingApproval.map((r) => r.requested_date).slice(0, 2).join(', ')
                  : t('overview.cardApprovalsEmpty')}
              </div>
              <Link to="/planning" className="fs-xs fw-600 row" style={{ gap: 4, marginTop: 'auto' }}>
                {t('overview.cardApprovalsAction')} <ArrowRight size={12} className="flip-rtl" />
              </Link>
            </div>

            <div className={`attention-card ${blockedRuns.length > 0 ? 'danger' : 'ok'}`}>
              <span className="kv-label">{t('overview.cardBlockedTitle')}</span>
              <div className="attention-count">{blockedRuns.length}</div>
              <div className="fs-xs text-secondary">
                {blockedRuns.length > 0
                  ? blockedRuns.map((r) => r.latest_verification_state === 'FAILED' ? 'VERIFIER_FAILED' : r.latest_solver_outcome).join(' · ')
                  : t('overview.cardBlockedEmpty')}
              </div>
              <Link to="/planning" className="fs-xs fw-600 row" style={{ gap: 4, marginTop: 'auto' }}>
                {t('overview.cardBlockedAction')} <ArrowRight size={12} className="flip-rtl" />
              </Link>
            </div>

            <div className={`attention-card ${unresolvedUnassignedTotal > 0 ? 'warn' : 'ok'}`}>
              <span className="kv-label">{t('overview.cardUnassignedTitle')}</span>
              <div className="attention-count">{unresolvedUnassignedTotal}</div>
              <div className="fs-xs text-secondary">
                {unresolvedUnassignedTotal > 0
                  ? t('overview.cardUnassignedActionHint')
                  : t('overview.cardUnassignedEmpty')}
              </div>
              <Link to="/planning" className="fs-xs fw-600 row" style={{ gap: 4, marginTop: 'auto' }}>
                {t('overview.cardUnassignedAction')} <ArrowRight size={12} className="flip-rtl" />
              </Link>
            </div>
          </div>

          <div className="panel">
            <div className="panel-header">
              <h2 className="panel-title">{t('overview.recentRunsTitle')}</h2>
              <Link to="/planning" className="btn btn-sm">
                {t('overview.openWorkbench')}
              </Link>
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{t('overview.table.id')}</th>
                    <th>{t('overview.table.label')}</th>
                    <th>{t('app.date')}</th>
                    <th>{t('states.dimensions.job')}</th>
                    <th>{t('states.dimensions.solver')}</th>
                    <th>{t('states.dimensions.verification')}</th>
                    <th>{t('states.dimensions.approval')}</th>
                    <th className="num">{t('planning.kpis.served')}</th>
                    <th className="num">{t('planning.kpis.distance')}</th>
                  </tr>
                </thead>
                <tbody>
                  {runs.map((run) => (
                    <tr key={run.id}>
                      <td>
                        <Link to={`/planning?run=${run.id}`}>
                          <BidiText mono className="id-token">{run.id}</BidiText>
                        </Link>
                      </td>
                      <td>
                        <span className="fw-600">{run.label}</span>
                        {run.parent_run_id && (
                          <span className="badge badge-neutral" style={{ marginInlineStart: 6 }}>
                            {t('planning.scenarioChild')}
                          </span>
                        )}
                      </td>
                      <td><BidiText mono>{run.requested_date}</BidiText></td>
                      <td><JobStatusBadge status={run.job.status} /></td>
                      <td><SolverOutcomeBadge outcome={run.latest_solver_outcome} /></td>
                      <td><VerificationBadge state={run.latest_verification_state} /></td>
                      <td><ApprovalBadge state={run.latest_approval_state} /></td>
                      <td className="num">
                        {run.summary_kpis ? (
                          <BidiText mono>
                            {run.summary_kpis.served_count}/{run.summary_kpis.selected_order_count}
                          </BidiText>
                        ) : '—'}
                      </td>
                      <td className="num">
                        <BidiText mono>
                          {run.summary_kpis ? formatDistanceCompact(run.summary_kpis.total_distance_m) : '—'}
                        </BidiText>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid-2">
            <div className="panel">
              <div className="panel-header">
                <h2 className="panel-title">{t('overview.aiStatusTitle')}</h2>
                <span className={`badge ${APP_ENV.enableAiDrafts ? 'badge-warn' : 'badge-neutral'}`}>
                  {APP_ENV.enableAiDrafts ? t('overview.aiBadgeOptionalDraft') : t('overview.aiBadgeDisabled')}
                </span>
              </div>
              <div className="panel-body fs-sm text-secondary">
                {APP_ENV.enableAiDrafts ? t('overview.aiStatusEnabledBody') : t('overview.aiStatusDisabledBody')}
              </div>
            </div>

            {company && (
              <div className="panel">
                <div className="panel-header">
                  <h2 className="panel-title">{t('settings.fields.objectivePolicy')}</h2>
                  <span className="badge badge-neutral">
                    {t(`costBasis.${company.objective_policy.cost_basis}`)}
                  </span>
                </div>
                <div className="panel-body fs-sm text-secondary">
                  {t('overview.costPolicyNotice', {
                    label: company.objective_policy.label,
                    basis: t(`costBasis.${company.objective_policy.cost_basis}`),
                  })}
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
