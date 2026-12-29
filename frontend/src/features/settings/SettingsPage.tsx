import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, Plus } from 'lucide-react';
import { companyApi } from '../../api/endpoints';
import { useAuth } from '../../app/AuthContext';
import { useI18n } from '../../i18n';
import { useToast } from '../../components/Toast';
import { BidiText } from '../../components/BidiText';
import { AccessDenied, ErrorBanner, LoadingState, Modal } from '../../components/Overlays';
import type {
  CapacityDimension,
  CostBasis,
  Locale,
  Membership,
  Role,
} from '../../api/types';

export function SettingsPage() {
  const { hasRole, refreshCompany } = useAuth();
  const { t } = useI18n();
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const isAdmin = hasRole('COMPANY_ADMIN');

  const [tab, setTab] = useState<'profile' | 'memberships' | 'templates'>('profile');
  const [addUserOpen, setAddUserOpen] = useState(false);
  const [resetTarget, setResetTarget] = useState<Membership | null>(null);
  const [newPassword, setNewPassword] = useState('');

  const [newEmail, setNewEmail] = useState('');
  const [newName, setNewName] = useState('');
  const [newRoles, setNewRoles] = useState<Role[]>(['DISPATCHER']);
  const [newTempPwd, setNewTempPwd] = useState('');

  const settingsQ = useQuery({
    queryKey: ['company-settings'],
    queryFn: companyApi.getSettings,
    enabled: isAdmin,
  });
  const membersQ = useQuery({
    queryKey: ['memberships'],
    queryFn: companyApi.listMemberships,
    enabled: isAdmin,
  });
  const templatesQ = useQuery({
    queryKey: ['import-templates'],
    queryFn: companyApi.listImportMappings,
    enabled: isAdmin,
  });

  const [form, setForm] = useState({
    name: '',
    timezone: 'Africa/Cairo',
    default_locale: 'en' as Locale,
    active_dimensions: ['weight', 'volume'] as CapacityDimension[],
    default_service_duration_seconds: 600,
    currency: 'EGP',
    policy_label: '',
    cost_basis: 'distance_proxy' as CostBasis,
    default_solver_time_seconds: 15,
    soft_max_lateness: '1800',
    soft_uncapped: false,
    soft_penalty_rate: 4,
    auto_delete_enabled: false,
    retention_days: '',
  });

  useEffect(() => {
    if (!settingsQ.data) return;
    const c = settingsQ.data;
    setForm({
      name: c.name,
      timezone: c.timezone,
      default_locale: c.default_locale,
      active_dimensions: [...c.active_dimensions],
      default_service_duration_seconds: c.default_service_duration_seconds,
      currency: c.currency ?? '',
      policy_label: c.objective_policy.label,
      cost_basis: c.objective_policy.cost_basis,
      default_solver_time_seconds: c.objective_policy.default_solver_time_seconds,
      soft_max_lateness:
        c.soft_window_defaults.max_allowed_lateness_seconds !== null
          ? String(c.soft_window_defaults.max_allowed_lateness_seconds)
          : '',
      soft_uncapped: c.soft_window_defaults.uncapped_lateness,
      soft_penalty_rate: c.soft_window_defaults.lateness_penalty_rate,
      auto_delete_enabled: c.retention.auto_delete_enabled,
      retention_days: c.retention.retention_days !== null ? String(c.retention.retention_days) : '',
    });
  }, [settingsQ.data]);

  const updateSettingsMut = useMutation({
    mutationFn: () =>
      companyApi.updateSettings({
        name: form.name,
        timezone: form.timezone,
        default_locale: form.default_locale,
        active_dimensions: form.active_dimensions,
        default_service_duration_seconds: Number(form.default_service_duration_seconds),
        currency: form.currency.trim() || null,
        objective_policy: {
          policy_id: settingsQ.data?.objective_policy.policy_id ?? 'pol-custom',
          label: form.policy_label,
          cost_basis: form.cost_basis,
          currency: form.cost_basis === 'configured_rates' ? form.currency.trim() || null : null,
          default_solver_time_seconds: Number(form.default_solver_time_seconds),
          note: settingsQ.data?.objective_policy.note ?? '',
        },
        soft_window_defaults: {
          default_window_type: null, // Never silently default order window_type
          max_allowed_lateness_seconds: form.soft_uncapped ? null : Number(form.soft_max_lateness || 0),
          uncapped_lateness: form.soft_uncapped,
          lateness_penalty_rate: Number(form.soft_penalty_rate || 0),
        },
        retention: {
          auto_delete_enabled: form.auto_delete_enabled,
          retention_days: form.retention_days ? Number(form.retention_days) : null,
          note: settingsQ.data?.retention.note ?? '',
        },
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['company-settings'] });
      await refreshCompany();
      pushToast(t('settings.toasts.settingsUpdated'), 'success');
    },
  });

  const createUserMut = useMutation({
    mutationFn: () =>
      companyApi.createMembership({
        email: newEmail,
        full_name: newName,
        roles: newRoles,
        temporary_password: newTempPwd,
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['memberships'] });
      setAddUserOpen(false);
      setNewEmail('');
      setNewName('');
      setNewRoles(['DISPATCHER']);
      setNewTempPwd('');
      pushToast(t('settings.toasts.userCreated'), 'success');
    },
  });

  const updateUserMut = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Parameters<typeof companyApi.updateMembership>[1] }) =>
      companyApi.updateMembership(id, patch),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['memberships'] });
      setResetTarget(null);
      setNewPassword('');
      pushToast(t('settings.toasts.membershipUpdated'), 'success');
    },
  });

  const updateTemplateMut = useMutation({
    mutationFn: ({ id, active, name }: { id: string; active?: boolean; name?: string }) =>
      companyApi.updateImportMapping(id, { ...(active !== undefined ? { active } : {}), ...(name ? { name } : {}) }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['import-templates'] });
      pushToast(t('settings.toasts.templateUpdated'), 'success');
    },
  });

  const toggleDim = (dim: CapacityDimension) => {
    setForm((prev) => {
      const exists = prev.active_dimensions.includes(dim);
      if (exists && prev.active_dimensions.length === 1) return prev;
      return {
        ...prev,
        active_dimensions: exists
          ? prev.active_dimensions.filter((d) => d !== dim)
          : [...prev.active_dimensions, dim],
      };
    });
  };

  const toggleNewRole = (role: Role) => {
    setNewRoles((prev) =>
      prev.includes(role) ? (prev.length > 1 ? prev.filter((r) => r !== role) : prev) : [...prev, role]
    );
  };

  if (!isAdmin) {
    return (
      <div className="stack">
        <div className="page-header">
          <div className="page-title-block">
            <h1 className="page-title">{t('settings.title')}</h1>
            <p className="page-subtitle">{t('settings.subtitle')}</p>
          </div>
        </div>
        <AccessDenied />
      </div>
    );
  }

  return (
    <div className="stack">
      <div className="page-header">
        <div className="page-title-block">
          <h1 className="page-title">{t('settings.title')}</h1>
          <p className="page-subtitle">{t('settings.subtitle')}</p>
        </div>
      </div>

      <div className="banner banner-info">
        <div className="banner-content">{t('settings.openGateNotice')}</div>
      </div>

      <div className="tabs-bar" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'profile'}
          className={`tab-btn ${tab === 'profile' ? 'active' : ''}`}
          onClick={() => setTab('profile')}
        >
          {t('settings.tabs.profile')}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'memberships'}
          className={`tab-btn ${tab === 'memberships' ? 'active' : ''}`}
          onClick={() => setTab('memberships')}
        >
          {t('settings.tabs.memberships')}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'templates'}
          className={`tab-btn ${tab === 'templates' ? 'active' : ''}`}
          onClick={() => setTab('templates')}
        >
          {t('settings.tabs.templates')}
        </button>
      </div>

      {tab === 'profile' && (
        <div className="panel">
          <div className="panel-body">
            {settingsQ.isLoading ? (
              <LoadingState />
            ) : (
              <form
                className="stack"
                onSubmit={(e) => {
                  e.preventDefault();
                  updateSettingsMut.mutate();
                }}
              >
                <ErrorBanner error={settingsQ.error ?? updateSettingsMut.error} />
                <div className="form-grid">
                  <div className="field">
                    <label className="field-label">{t('settings.fields.companyName')}</label>
                    <input
                      className="input"
                      value={form.name}
                      disabled={!isAdmin}
                      onChange={(e) => setForm({ ...form, name: e.target.value })}
                    />
                  </div>
                  <div className="field">
                    <label className="field-label">{t('settings.fields.timezone')}</label>
                    <input
                      className="input"
                      dir="ltr"
                      value={form.timezone}
                      disabled={!isAdmin}
                      onChange={(e) => setForm({ ...form, timezone: e.target.value })}
                    />
                  </div>
                  <div className="field">
                    <label className="field-label">{t('settings.fields.defaultLocale')}</label>
                    <select
                      className="select"
                      value={form.default_locale}
                      disabled={!isAdmin}
                      onChange={(e) => setForm({ ...form, default_locale: e.target.value as Locale })}
                    >
                      <option value="en">English (LTR)</option>
                      <option value="ar">العربية (RTL)</option>
                    </select>
                  </div>
                  <div className="field">
                    <label className="field-label">{t('settings.fields.defaultService')}</label>
                    <input
                      type="number"
                      min={0}
                      className="input mono"
                      value={form.default_service_duration_seconds}
                      disabled={!isAdmin}
                      onChange={(e) =>
                        setForm({ ...form, default_service_duration_seconds: Number(e.target.value) })
                      }
                    />
                  </div>
                  <div className="field form-span-full">
                    <span className="field-label">{t('settings.fields.activeDimensions')}</span>
                    <div className="row" style={{ gap: 16 }}>
                      <label className="checkbox-row">
                        <input
                          type="checkbox"
                          disabled={!isAdmin}
                          checked={form.active_dimensions.includes('weight')}
                          onChange={() => toggleDim('weight')}
                        />
                        {t('settings.fields.weightDim')}
                      </label>
                      <label className="checkbox-row">
                        <input
                          type="checkbox"
                          disabled={!isAdmin}
                          checked={form.active_dimensions.includes('volume')}
                          onChange={() => toggleDim('volume')}
                        />
                        {t('settings.fields.volumeDim')}
                      </label>
                    </div>
                  </div>
                  <div className="field">
                    <label className="field-label">{t('settings.fields.objectivePolicy')}</label>
                    <input
                      className="input"
                      value={form.policy_label}
                      disabled={!isAdmin}
                      onChange={(e) => setForm({ ...form, policy_label: e.target.value })}
                    />
                  </div>
                  <div className="field">
                    <label className="field-label">{t('settings.fields.costBasis')}</label>
                    <select
                      className="select"
                      value={form.cost_basis}
                      disabled={!isAdmin}
                      onChange={(e) => setForm({ ...form, cost_basis: e.target.value as CostBasis })}
                    >
                      <option value="distance_proxy">{t('costBasis.distance_proxy')}</option>
                      <option value="time_proxy">{t('costBasis.time_proxy')}</option>
                      <option value="weighted_proxy">{t('costBasis.weighted_proxy')}</option>
                      <option value="configured_rates">{t('costBasis.configured_rates')}</option>
                    </select>
                  </div>
                  <div className="field">
                    <label className="field-label">{t('settings.fields.currency')}</label>
                    <input
                      className="input mono"
                      dir="ltr"
                      value={form.currency}
                      disabled={!isAdmin}
                      onChange={(e) => setForm({ ...form, currency: e.target.value })}
                    />
                  </div>
                  <div className="field">
                    <label className="field-label">{t('settings.fields.defaultSolverTime')}</label>
                    <input
                      type="number"
                      min={1}
                      className="input mono"
                      value={form.default_solver_time_seconds}
                      disabled={!isAdmin}
                      onChange={(e) =>
                        setForm({ ...form, default_solver_time_seconds: Number(e.target.value) })
                      }
                    />
                  </div>
                  <div className="field">
                    <label className="field-label">{t('settings.fields.softMaxLateness')}</label>
                    <input
                      type="number"
                      min={0}
                      className="input mono"
                      value={form.soft_max_lateness}
                      disabled={!isAdmin || form.soft_uncapped}
                      onChange={(e) => setForm({ ...form, soft_max_lateness: e.target.value })}
                    />
                  </div>
                  <div className="field">
                    <label className="field-label">{t('settings.fields.softPenaltyRate')}</label>
                    <input
                      type="number"
                      min={0}
                      className="input mono"
                      value={form.soft_penalty_rate}
                      disabled={!isAdmin}
                      onChange={(e) => setForm({ ...form, soft_penalty_rate: Number(e.target.value) })}
                    />
                  </div>
                  <div className="field form-span-full">
                    <label className="checkbox-row">
                      <input
                        type="checkbox"
                        disabled={!isAdmin}
                        checked={form.soft_uncapped}
                        onChange={(e) => setForm({ ...form, soft_uncapped: e.target.checked })}
                      />
                      {t('settings.fields.softUncapped')}
                    </label>
                  </div>
                  <div className="field">
                    <label className="checkbox-row">
                      <input
                        type="checkbox"
                        disabled={!isAdmin}
                        checked={form.auto_delete_enabled}
                        onChange={(e) => setForm({ ...form, auto_delete_enabled: e.target.checked })}
                      />
                      {t('settings.fields.autoDelete')}
                    </label>
                  </div>
                  <div className="field">
                    <label className="field-label">{t('settings.fields.retentionDays')}</label>
                    <input
                      type="number"
                      min={1}
                      className="input mono"
                      value={form.retention_days}
                      disabled={!isAdmin || !form.auto_delete_enabled}
                      onChange={(e) => setForm({ ...form, retention_days: e.target.value })}
                    />
                  </div>
                </div>

                {isAdmin && (
                  <div className="row" style={{ justifyContent: 'flex-end' }}>
                    <button
                      type="submit"
                      className="btn btn-primary"
                      disabled={updateSettingsMut.isPending}
                    >
                      {t('app.save')}
                    </button>
                  </div>
                )}
              </form>
            )}
          </div>
        </div>
      )}

      {tab === 'memberships' && (
        <div className="panel">
          <div className="panel-header">
            <h2 className="panel-title">{t('settings.tabs.memberships')}</h2>
            {isAdmin && (
              <button type="button" className="btn btn-sm btn-primary" onClick={() => setAddUserOpen(true)}>
                <Plus size={13} />
                {t('settings.addUser')}
              </button>
            )}
          </div>
          <div className="table-wrap">
            {membersQ.isLoading ? (
              <LoadingState />
            ) : (
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{t('settings.table.name')}</th>
                    <th>{t('settings.table.email')}</th>
                    <th>{t('settings.rolesLabel')}</th>
                    <th>{t('app.status')}</th>
                    <th>{t('settings.table.passwordReset')}</th>
                    {isAdmin && <th>{t('app.actions')}</th>}
                  </tr>
                </thead>
                <tbody>
                  {(membersQ.data ?? []).map((m) => (
                    <tr key={m.id}>
                      <td className="fw-600">{m.full_name}</td>
                      <td><BidiText mono>{m.email}</BidiText></td>
                      <td>
                        <div className="row" style={{ gap: 4 }}>
                          {m.roles.map((r) => (
                            <span key={r} className="badge badge-accent">{t(`roles.${r}`)}</span>
                          ))}
                        </div>
                      </td>
                      <td>
                        <span className={`badge ${m.active ? 'badge-ok' : 'badge-neutral'}`}>
                          {m.active ? t('settings.table.active') : t('settings.table.inactive')}
                        </span>
                      </td>
                      <td className="fs-xs text-muted">
                        {m.password_reset_at ? <BidiText mono>{m.password_reset_at.slice(0, 10)}</BidiText> : '—'}
                      </td>
                      {isAdmin && (
                        <td>
                          <div className="row" style={{ gap: 6 }}>
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() =>
                                updateUserMut.mutate({ id: m.id, patch: { active: !m.active } })
                              }
                            >
                              {m.active ? t('settings.table.deactivate') : t('settings.table.activate')}
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => {
                                setResetTarget(m);
                                setNewPassword('');
                              }}
                            >
                              <KeyRound size={12} />
                              {t('settings.resetPassword')}
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {tab === 'templates' && (
        <div className="panel">
          <div className="panel-header">
            <h2 className="panel-title">{t('settings.tabs.templates')}</h2>
          </div>
          <div className="table-wrap">
            {templatesQ.isLoading ? (
              <LoadingState />
            ) : (
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{t('settings.table.name')}</th>
                    <th>{t('imports.entityType')}</th>
                    <th>{t('settings.table.version')}</th>
                    <th>{t('settings.table.mappedColumns')}</th>
                    <th>{t('app.status')}</th>
                    {isAdmin && <th>{t('app.actions')}</th>}
                  </tr>
                </thead>
                <tbody>
                  {(templatesQ.data ?? []).map((tpl) => (
                    <tr key={tpl.id}>
                      <td className="fw-600">{tpl.name}</td>
                      <td>{t(`imports.entities.${tpl.entity_type}`)}</td>
                      <td><BidiText mono>v{tpl.version}</BidiText></td>
                      <td className="fs-xs text-muted">
                        <BidiText mono>{t('settings.table.fieldsCount', { count: Object.keys(tpl.column_map).length })}</BidiText>
                      </td>
                      <td>
                        <span className={`badge ${tpl.active ? 'badge-ok' : 'badge-neutral'}`}>
                          {tpl.active ? t('settings.table.active') : t('settings.table.retired')}
                        </span>
                      </td>
                      {isAdmin && (
                        <td>
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() =>
                              updateTemplateMut.mutate({ id: tpl.id, active: !tpl.active })
                            }
                          >
                            {tpl.active ? t('settings.retireTemplate') : t('settings.reactivateTemplate')}
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* Add User Modal */}
      <Modal
        open={addUserOpen}
        title={t('settings.addUser')}
        onClose={() => setAddUserOpen(false)}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setAddUserOpen(false)}>
              {t('app.cancel')}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={createUserMut.isPending}
              onClick={() => createUserMut.mutate()}
            >
              {t('app.create')}
            </button>
          </>
        }
      >
        <div className="stack-sm">
          <ErrorBanner error={createUserMut.error} />
          <div className="field">
            <label className="field-label">{t('settings.table.fullName')}</label>
            <input className="input" value={newName} onChange={(e) => setNewName(e.target.value)} />
          </div>
          <div className="field">
            <label className="field-label">{t('settings.table.workEmail')}</label>
            <input className="input" dir="ltr" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} />
          </div>
          <div className="field">
            <label className="field-label">{t('settings.tempPassword')}</label>
            <input
              type="password"
              className="input"
              dir="ltr"
              value={newTempPwd}
              onChange={(e) => setNewTempPwd(e.target.value)}
            />
          </div>
          <div className="field">
            <span className="field-label">{t('settings.rolesLabel')}</span>
            <div className="row" style={{ gap: 14 }}>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={newRoles.includes('DISPATCHER')}
                  onChange={() => toggleNewRole('DISPATCHER')}
                />
                {t('roles.DISPATCHER')}
              </label>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={newRoles.includes('COMPANY_ADMIN')}
                  onChange={() => toggleNewRole('COMPANY_ADMIN')}
                />
                {t('roles.COMPANY_ADMIN')}
              </label>
            </div>
          </div>
        </div>
      </Modal>

      {/* Password Reset Modal (no external email required) */}
      <Modal
        open={Boolean(resetTarget)}
        title={t('settings.resetPassword')}
        onClose={() => setResetTarget(null)}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setResetTarget(null)}>
              {t('app.cancel')}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!newPassword || updateUserMut.isPending}
              onClick={() =>
                resetTarget &&
                updateUserMut.mutate({ id: resetTarget.id, patch: { reset_password: newPassword } })
              }
            >
              {t('app.confirm')}
            </button>
          </>
        }
      >
        <div className="stack-sm">
          <div className="fs-sm text-secondary">
            {t('settings.table.accountLabel')} <BidiText mono>{resetTarget?.email}</BidiText>
          </div>
          <div className="field">
            <label className="field-label">{t('settings.tempPassword')}</label>
            <input
              type="password"
              className="input"
              dir="ltr"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
          </div>
        </div>
      </Modal>
    </div>
  );
}
