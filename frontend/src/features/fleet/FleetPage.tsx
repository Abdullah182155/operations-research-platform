import { isValidHHmm } from '../../utils/format';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarClock, Pencil, Plus } from 'lucide-react';
import { fleetApi } from '../../api/endpoints';
import { useI18n } from '../../i18n';
import { useToast } from '../../components/Toast';
import { BidiText, NumericCell } from '../../components/BidiText';
import { ErrorBanner, LoadingState, Modal } from '../../components/Overlays';
import { formatCoords, formatDurationSeconds, formatVolumeM3, formatWeightKg } from '../../utils/format';
import type { Depot, Vehicle } from '../../api/types';

export function FleetPage() {
  const { t } = useI18n();
  const { pushToast } = useToast();
  const qc = useQueryClient();

  const [tab, setTab] = useState<'vehicles' | 'overrides' | 'depots'>('vehicles');
  const [selectedVehicle, setSelectedVehicle] = useState<Vehicle | null>(null);
  const [depotModal, setDepotModal] = useState(false);
  const [editingDepot, setEditingDepot] = useState<Depot | null>(null);
  const [vehicleModal, setVehicleModal] = useState(false);
  const [editingVehicle, setEditingVehicle] = useState<Vehicle | null>(null);
  const [overrideModal, setOverrideModal] = useState(false);

  const [depotForm, setDepotForm] = useState({
    reference: '',
    name: '',
    latitude: '30.0444',
    longitude: '31.2357',
    start_hhmm: '07:00',
    end_hhmm: '20:00',
    address: '',
    active: true,
  });
  const [vehForm, setVehForm] = useState({
    reference: '',
    name: '',
    depot_id: '',
    max_weight_kg: '1000',
    max_volume_m3: '8',
    start_hhmm: '08:00',
    end_hhmm: '18:00',
    max_route_duration_seconds: '28800',
    compatibility_tags: 'standard',
    active: true,
    fixed_cost_minor: '',
    variable_cost_per_km_minor: '',
  });
  const todayIso = new Date().toISOString().slice(0, 10);
  const [ovForm, setOvForm] = useState({
    vehicle_id: '',
    service_date: todayIso,
    available: true,
    override_window: false,
    start_hhmm: '08:00',
    end_hhmm: '16:00',
    override_max_duration: false,
    max_route_duration_override_seconds: '25200',
    note: '',
  });

  const depotsQ = useQuery({ queryKey: ['depots'], queryFn: fleetApi.listDepots });
  const vehiclesQ = useQuery({ queryKey: ['vehicles'], queryFn: fleetApi.listVehicles });

  const activeVehicleForOverrides = selectedVehicle ?? vehiclesQ.data?.[0] ?? null;
  const overridesQ = useQuery({
    queryKey: ['vehicle-overrides', activeVehicleForOverrides?.id],
    queryFn: () =>
      activeVehicleForOverrides
        ? fleetApi.listOverrides(activeVehicleForOverrides.id)
        : Promise.resolve([]),
    enabled: Boolean(activeVehicleForOverrides),
  });

  const saveDepotMut = useMutation({
    mutationFn: () => {
      const payload = {
        reference: depotForm.reference,
        name: depotForm.name,
        latitude: Number(depotForm.latitude),
        longitude: Number(depotForm.longitude),
        operating_window: { start_hhmm: depotForm.start_hhmm, end_hhmm: depotForm.end_hhmm },
        address: depotForm.address || null,
        active: depotForm.active,
      };
      return editingDepot ? fleetApi.updateDepot(editingDepot.id, payload) : fleetApi.createDepot(payload);
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['depots'] });
      setDepotModal(false);
      setEditingDepot(null);
      pushToast(editingDepot ? t('fleet.toasts.depotUpdated') : t('fleet.toasts.depotCreated'), 'success');
    },
  });

  const saveVehMut = useMutation({
    mutationFn: () => {
      const payload = {
        reference: vehForm.reference,
        name: vehForm.name,
        depot_id: vehForm.depot_id || depotsQ.data?.[0]?.id,
        max_weight_kg: vehForm.max_weight_kg ? Number(vehForm.max_weight_kg) : null,
        max_volume_m3: vehForm.max_volume_m3 ? Number(vehForm.max_volume_m3) : null,
        work_window: { start_hhmm: vehForm.start_hhmm, end_hhmm: vehForm.end_hhmm },
        max_route_duration_seconds: Number(vehForm.max_route_duration_seconds),
        compatibility_tags: vehForm.compatibility_tags.split(',').map((s) => s.trim()).filter(Boolean),
        active: vehForm.active,
        fixed_cost_minor: vehForm.fixed_cost_minor.trim() ? Number(vehForm.fixed_cost_minor) : null,
        variable_cost_per_km_minor: vehForm.variable_cost_per_km_minor.trim() ? Number(vehForm.variable_cost_per_km_minor) : null,
      };
      return editingVehicle
        ? fleetApi.updateVehicle(editingVehicle.id, payload)
        : fleetApi.createVehicle(payload);
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['vehicles'] });
      setVehicleModal(false);
      setEditingVehicle(null);
      pushToast(editingVehicle ? t('fleet.toasts.vehicleUpdated') : t('fleet.toasts.vehicleCreated'), 'success');
    },
  });

  const openEditDepot = (d: Depot) => {
    setEditingDepot(d);
    setDepotForm({
      reference: d.reference,
      name: d.name,
      latitude: String(d.latitude),
      longitude: String(d.longitude),
      start_hhmm: d.operating_window.start_hhmm,
      end_hhmm: d.operating_window.end_hhmm,
      address: d.address ?? '',
      active: d.active,
    });
    setDepotModal(true);
  };

  const openEditVehicle = (v: Vehicle) => {
    setEditingVehicle(v);
    setVehForm({
      reference: v.reference,
      name: v.name,
      depot_id: v.depot_id,
      max_weight_kg: v.max_weight_kg !== null ? String(v.max_weight_kg) : '',
      max_volume_m3: v.max_volume_m3 !== null ? String(v.max_volume_m3) : '',
      start_hhmm: v.work_window.start_hhmm,
      end_hhmm: v.work_window.end_hhmm,
      max_route_duration_seconds: String(v.max_route_duration_seconds),
      compatibility_tags: v.compatibility_tags.join(', '),
      active: v.active,
      fixed_cost_minor: v.fixed_cost_minor == null ? '' : String(v.fixed_cost_minor),
      variable_cost_per_km_minor: v.variable_cost_per_km_minor == null ? '' : String(v.variable_cost_per_km_minor),
    });
    setVehicleModal(true);
  };

  const upsertOvMut = useMutation({
    mutationFn: () =>
      fleetApi.upsertOverride(ovForm.vehicle_id, {
        service_date: ovForm.service_date,
        available: ovForm.available,
        work_window_override:
          ovForm.available && ovForm.override_window
            ? { start_hhmm: ovForm.start_hhmm, end_hhmm: ovForm.end_hhmm }
            : null,
        max_route_duration_override_seconds:
          ovForm.available && ovForm.override_max_duration
            ? Number(ovForm.max_route_duration_override_seconds)
            : null,
        note: ovForm.note || null,
      }),
      onSuccess: async () => {
        await qc.invalidateQueries({ queryKey: ['vehicle-overrides', ovForm.vehicle_id] });
        setOverrideModal(false);
        pushToast(t('fleet.toasts.overrideSaved'), 'success');
      },
  });

  const openOverrideModal = (v: Vehicle) => {
    setSelectedVehicle(v);
    setOvForm({
      vehicle_id: v.id,
      service_date: todayIso,
      available: true,
      override_window: false,
      start_hhmm: v.work_window.start_hhmm,
      end_hhmm: v.work_window.end_hhmm,
      override_max_duration: false,
      max_route_duration_override_seconds: String(v.max_route_duration_seconds),
      note: '',
    });
    setOverrideModal(true);
  };

  return (
    <div className="stack">
      <div className="page-header">
        <div className="page-title-block">
          <h1 className="page-title">{t('fleet.title')}</h1>
          <p className="page-subtitle">{t('fleet.subtitle')}</p>
        </div>
        <div className="page-actions">
          <button
            type="button"
            className="btn"
            onClick={() => {
              setEditingDepot(null);
              setDepotForm({
                reference: '',
                name: '',
                latitude: '30.0444',
                longitude: '31.2357',
                start_hhmm: '07:00',
                end_hhmm: '20:00',
                address: '',
                active: true,
              });
              setDepotModal(true);
            }}
          >
            <Plus size={14} /> {t('fleet.createDepot')}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setEditingVehicle(null);
              setVehForm({
                reference: '', name: '', depot_id: depotsQ.data?.[0]?.id ?? '',
                max_weight_kg: '1000', max_volume_m3: '8', start_hhmm: '08:00', end_hhmm: '18:00',
                max_route_duration_seconds: '28800', compatibility_tags: 'standard',
                active: true, fixed_cost_minor: '', variable_cost_per_km_minor: '',
              });
              setVehicleModal(true);
            }}
          >
            <Plus size={14} /> {t('fleet.createVehicle')}
          </button>
        </div>
      </div>

      <div className="tabs-bar" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'vehicles'}
          className={`tab-btn ${tab === 'vehicles' ? 'active' : ''}`}
          onClick={() => setTab('vehicles')}
        >
          {t('fleet.tabs.vehicles')} ({vehiclesQ.data?.length ?? 0})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'overrides'}
          className={`tab-btn ${tab === 'overrides' ? 'active' : ''}`}
          onClick={() => setTab('overrides')}
        >
          {t('fleet.tabs.overrides')}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'depots'}
          className={`tab-btn ${tab === 'depots' ? 'active' : ''}`}
          onClick={() => setTab('depots')}
        >
          {t('fleet.tabs.depots')} ({depotsQ.data?.length ?? 0})
        </button>
      </div>

      {tab === 'vehicles' && (
        <div className="panel">
          <div className="table-wrap">
            {vehiclesQ.isLoading ? (
              <LoadingState />
            ) : (
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{t('fleet.fields.reference')}</th>
                    <th>{t('fleet.fields.name')}</th>
                    <th>{t('fleet.fields.depot')}</th>
                    <th className="num">{t('fleet.fields.maxWeight')}</th>
                    <th className="num">{t('fleet.fields.maxVolume')}</th>
                    <th>{t('fleet.fields.workWindow')}</th>
                    <th className="num">{t('fleet.fields.maxDuration')}</th>
                    <th>{t('fleet.fields.compatibility')}</th>
                    <th>{t('app.actions')}</th>
                  </tr>
                </thead>
                <tbody>
                  {(vehiclesQ.data ?? []).map((v) => {
                    const dep = (depotsQ.data ?? []).find((d) => d.id === v.depot_id);
                    return (
                      <tr key={v.id}>
                        <td><BidiText mono className="fw-600">{v.reference}</BidiText></td>
                        <td>{v.name}</td>
                        <td><BidiText mono>{dep?.reference ?? v.depot_id}</BidiText></td>
                        <td className="num"><NumericCell>{formatWeightKg(v.max_weight_kg)}</NumericCell></td>
                        <td className="num"><NumericCell>{formatVolumeM3(v.max_volume_m3)}</NumericCell></td>
                        <td><BidiText mono>{v.work_window.start_hhmm}–{v.work_window.end_hhmm}</BidiText></td>
                        <td className="num"><NumericCell>{formatDurationSeconds(v.max_route_duration_seconds)}</NumericCell></td>
                        <td>
                          <div className="row" style={{ gap: 4 }}>
                            {v.compatibility_tags.map((tag) => (
                              <span key={tag} className="badge badge-neutral">{tag}</span>
                            ))}
                          </div>
                        </td>
                        <td>
                          <div className="row" style={{ gap: 6 }}>
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => openEditVehicle(v)}
                            >
                              <Pencil size={12} /> {t('app.edit')}
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => {
                                setSelectedVehicle(v);
                                setTab('overrides');
                              }}
                            >
                              <CalendarClock size={12} /> {t('fleet.manageOverrides')}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {tab === 'overrides' && (
        <div className="stack">
          <div className="banner banner-info">
            <div className="banner-content">{t('fleet.overridePrecedenceNote')}</div>
          </div>

          <div className="panel">
            <div className="toolbar">
              <div className="toolbar-group">
                {(vehiclesQ.data ?? []).map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    className={`btn btn-sm ${activeVehicleForOverrides?.id === v.id ? 'btn-primary' : ''}`}
                    onClick={() => setSelectedVehicle(v)}
                  >
                    <BidiText mono>{v.reference}</BidiText>
                  </button>
                ))}
              </div>
              {activeVehicleForOverrides && (
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={() => openOverrideModal(activeVehicleForOverrides)}
                >
                  <Plus size={13} /> {t('fleet.addOverride')}
                </button>
              )}
            </div>

            {activeVehicleForOverrides && (
              <div className="panel-body">
                <div className="kv-grid" style={{ marginBottom: 14 }}>
                  <div className="kv-item">
                    <span className="kv-label">{t('fleet.table.regularVehicle')}</span>
                    <span className="kv-value fw-600">
                      <BidiText mono>{activeVehicleForOverrides.reference}</BidiText> — {activeVehicleForOverrides.name}
                    </span>
                  </div>
                  <div className="kv-item">
                    <span className="kv-label">{t('fleet.table.regularWorkWindow')}</span>
                    <span className="kv-value">
                      <BidiText mono>
                        {activeVehicleForOverrides.work_window.start_hhmm}–{activeVehicleForOverrides.work_window.end_hhmm}
                      </BidiText>
                    </span>
                  </div>
                  <div className="kv-item">
                    <span className="kv-label">{t('fleet.table.regularMaxDuration')}</span>
                    <span className="kv-value">
                      <NumericCell>
                        {formatDurationSeconds(activeVehicleForOverrides.max_route_duration_seconds)} ({activeVehicleForOverrides.max_route_duration_seconds} s)
                      </NumericCell>
                    </span>
                  </div>
                </div>

                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>{t('fleet.fields.serviceDate')}</th>
                        <th>{t('fleet.fields.available')}</th>
                        <th>{t('fleet.table.resolvedWorkWindow')}</th>
                        <th>{t('fleet.table.resolvedMaxDuration')}</th>
                        <th>{t('app.note')}</th>
                        <th>{t('app.actor')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(overridesQ.data ?? []).length === 0 ? (
                        <tr>
                          <td colSpan={6} className="empty-state">
                            {t('fleet.table.noOverrides')}
                          </td>
                        </tr>
                      ) : (
                        (overridesQ.data ?? []).map((ov) => (
                          <tr key={ov.id} className={!ov.available ? 'row-blocked' : ''}>
                            <td><BidiText mono className="fw-600">{ov.service_date}</BidiText></td>
                            <td>
                              {ov.available ? (
                                <span className="badge badge-ok">{t('fleet.table.availableBadge')}</span>
                              ) : (
                                <span className="badge badge-danger">{t('fleet.table.excludedBadge')}</span>
                              )}
                            </td>
                            <td>
                              {!ov.available ? (
                                <span className="fs-xs text-danger">{t('fleet.fields.excludedNoFallback')}</span>
                              ) : ov.work_window_override ? (
                                <span className="override-cell">
                                  <BidiText mono className="fw-600">
                                    {ov.work_window_override.start_hhmm}–{ov.work_window_override.end_hhmm}
                                  </BidiText>
                                  <span className="overridden-tag">{t('app.overridden')}</span>
                                </span>
                              ) : (
                                <span className="override-cell">
                                  <BidiText mono>
                                    {activeVehicleForOverrides.work_window.start_hhmm}–{activeVehicleForOverrides.work_window.end_hhmm}
                                  </BidiText>
                                  <span className="inherited-tag">{t('app.inherited')}</span>
                                </span>
                              )}
                            </td>
                            <td>
                              {!ov.available ? (
                                '—'
                              ) : ov.max_route_duration_override_seconds !== null ? (
                                <span className="override-cell">
                                  <NumericCell className="fw-600">
                                    {formatDurationSeconds(ov.max_route_duration_override_seconds)}
                                  </NumericCell>
                                  <span className="overridden-tag">{t('app.overridden')}</span>
                                </span>
                              ) : (
                                <span className="override-cell">
                                  <NumericCell>
                                    {formatDurationSeconds(activeVehicleForOverrides.max_route_duration_seconds)}
                                  </NumericCell>
                                  <span className="inherited-tag">{t('app.inherited')}</span>
                                </span>
                              )}
                            </td>
                            <td className="fs-xs text-secondary">{ov.note ?? '—'}</td>
                            <td className="fs-xs text-muted">{ov.actor}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'depots' && (
        <div className="panel">
          <div className="table-wrap">
            {depotsQ.isLoading ? (
              <LoadingState />
            ) : (
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{t('fleet.fields.reference')}</th>
                    <th>{t('fleet.fields.name')}</th>
                    <th>{t('fleet.table.coordinates')}</th>
                    <th>{t('fleet.fields.operatingWindow')}</th>
                    <th>{t('app.source')}</th>
                    <th>{t('app.status')}</th>
                    <th>{t('app.actions')}</th>
                  </tr>
                </thead>
                <tbody>
                  {(depotsQ.data ?? []).map((d) => (
                    <tr key={d.id}>
                      <td><BidiText mono className="fw-600">{d.reference}</BidiText></td>
                      <td>
                        <div className="fw-600">{d.name}</div>
                        {d.address && <div className="fs-xs text-muted">{d.address}</div>}
                      </td>
                      <td><BidiText mono>{formatCoords(d.latitude, d.longitude)}</BidiText></td>
                      <td><BidiText mono>{d.operating_window.start_hhmm}–{d.operating_window.end_hhmm}</BidiText></td>
                      <td className="fs-xs text-muted"><BidiText mono>{d.source}</BidiText></td>
                      <td>
                        <span className={`badge ${d.active ? 'badge-ok' : 'badge-neutral'}`}>
                          {d.active ? t('fleet.table.active') : t('fleet.table.inactive')}
                        </span>
                      </td>
                      <td>
                        <button type="button" className="btn btn-sm" onClick={() => openEditDepot(d)}>
                          <Pencil size={12} /> {t('app.edit')}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* Create / Edit Depot Modal */}
      <Modal
        open={depotModal}
        title={editingDepot ? `${t('fleet.editDepot')} — ${editingDepot.reference}` : t('fleet.createDepot')}
        onClose={() => {
          setDepotModal(false);
          setEditingDepot(null);
        }}
        footer={
          <>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setDepotModal(false);
                setEditingDepot(null);
              }}
            >
              {t('app.cancel')}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={saveDepotMut.isPending || !isValidHHmm(depotForm.start_hhmm) || !isValidHHmm(depotForm.end_hhmm) || depotForm.start_hhmm >= depotForm.end_hhmm}
              onClick={() => saveDepotMut.mutate()}
            >
              {editingDepot ? t('app.save') : t('app.create')}
            </button>
          </>
        }
      >
        <div className="form-grid">
          <ErrorBanner error={saveDepotMut.error} />
          <label className="checkbox-row"><input type="checkbox" checked={depotForm.active}
            onChange={(e) => setDepotForm({ ...depotForm, active: e.target.checked })} />{t('fleet.fields.active')}</label>
          <div className="field">
            <label className="field-label">{t('fleet.fields.reference')}</label>
            <input className="input mono" dir="ltr" value={depotForm.reference} onChange={(e) => setDepotForm({ ...depotForm, reference: e.target.value })} />
          </div>
          <div className="field">
            <label className="field-label">{t('fleet.fields.name')}</label>
            <input className="input" value={depotForm.name} onChange={(e) => setDepotForm({ ...depotForm, name: e.target.value })} />
          </div>
          <div className="field">
            <label className="field-label">{t('customers.latitude')}</label>
            <input className="input mono" dir="ltr" value={depotForm.latitude} onChange={(e) => setDepotForm({ ...depotForm, latitude: e.target.value })} />
          </div>
          <div className="field">
            <label className="field-label">{t('customers.longitude')}</label>
            <input className="input mono" dir="ltr" value={depotForm.longitude} onChange={(e) => setDepotForm({ ...depotForm, longitude: e.target.value })} />
          </div>
          <div className="field">
            <label className="field-label">{t('fleet.fields.openTime')}</label>
            <input className="input mono" dir="ltr" value={depotForm.start_hhmm} onChange={(e) => setDepotForm({ ...depotForm, start_hhmm: e.target.value })} />
          </div>
          <div className="field">
            <label className="field-label">{t('fleet.fields.closeTime')}</label>
            <input className="input mono" dir="ltr" value={depotForm.end_hhmm} onChange={(e) => setDepotForm({ ...depotForm, end_hhmm: e.target.value })} />
          </div>
        </div>
      </Modal>

      {/* Create / Edit Vehicle Modal */}
      <Modal
        open={vehicleModal}
        title={editingVehicle ? `${t('fleet.editVehicle')} — ${editingVehicle.reference}` : t('fleet.createVehicle')}
        onClose={() => {
          setVehicleModal(false);
          setEditingVehicle(null);
        }}
        footer={
          <>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setVehicleModal(false);
                setEditingVehicle(null);
              }}
            >
              {t('app.cancel')}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={saveVehMut.isPending || !isValidHHmm(vehForm.start_hhmm) || !isValidHHmm(vehForm.end_hhmm) || vehForm.start_hhmm >= vehForm.end_hhmm}
              onClick={() => saveVehMut.mutate()}
            >
              {editingVehicle ? t('app.save') : t('app.create')}
            </button>
          </>
        }
      >
        <div className="form-grid">
          <ErrorBanner error={saveVehMut.error} />
          <label className="checkbox-row"><input type="checkbox" checked={vehForm.active}
            onChange={(e) => setVehForm({ ...vehForm, active: e.target.checked })} />{t('fleet.fields.active')}</label>
          {(['start_hhmm', 'end_hhmm'] as const).map((field) => (
            <div className="field" key={field}>
              <label className="field-label">{t(field === 'start_hhmm' ? 'fleet.fields.startTime' : 'fleet.fields.endTime')}</label>
              <input className="input mono" dir="ltr" value={vehForm[field]}
                onChange={(e) => setVehForm({ ...vehForm, [field]: e.target.value })} />
            </div>
          ))}
          {(['fixed_cost_minor', 'variable_cost_per_km_minor'] as const).map((field) => (
            <div className="field" key={field}>
              <label className="field-label">{t(field === 'fixed_cost_minor' ? 'fleet.fields.fixedCost' : 'fleet.fields.variableCost')}</label>
              <input type="number" min="0" step="any" className="input mono" value={vehForm[field]}
                onChange={(e) => setVehForm({ ...vehForm, [field]: e.target.value })} />
            </div>
          ))}
          <div className="field">
            <label className="field-label">{t('fleet.fields.reference')}</label>
            <input className="input mono" dir="ltr" value={vehForm.reference} onChange={(e) => setVehForm({ ...vehForm, reference: e.target.value })} />
          </div>
          <div className="field">
            <label className="field-label">{t('fleet.fields.name')}</label>
            <input className="input" value={vehForm.name} onChange={(e) => setVehForm({ ...vehForm, name: e.target.value })} />
          </div>
          <div className="field">
            <label className="field-label">{t('fleet.fields.depot')}</label>
            <select className="select" value={vehForm.depot_id} onChange={(e) => setVehForm({ ...vehForm, depot_id: e.target.value })}>
              {(depotsQ.data ?? []).map((d) => <option key={d.id} value={d.id}>{d.reference}</option>)}
            </select>
          </div>
          <div className="field">
            <label className="field-label">{t('fleet.fields.compatibility')}</label>
            <input className="input mono" dir="ltr" value={vehForm.compatibility_tags} onChange={(e) => setVehForm({ ...vehForm, compatibility_tags: e.target.value })} />
          </div>
          <div className="field">
            <label className="field-label">{t('fleet.fields.maxWeight')}</label>
            <input type="number" className="input mono" value={vehForm.max_weight_kg} onChange={(e) => setVehForm({ ...vehForm, max_weight_kg: e.target.value })} />
          </div>
          <div className="field">
            <label className="field-label">{t('fleet.fields.maxVolume')}</label>
            <input type="number" step="0.1" className="input mono" value={vehForm.max_volume_m3} onChange={(e) => setVehForm({ ...vehForm, max_volume_m3: e.target.value })} />
          </div>
          <div className="field">
            <label className="field-label">{t('fleet.fields.maxDuration')}</label>
            <input type="number" className="input mono" value={vehForm.max_route_duration_seconds} onChange={(e) => setVehForm({ ...vehForm, max_route_duration_seconds: e.target.value })} />
          </div>
        </div>
      </Modal>

      {/* Add/Update Daily Override Modal */}
      <Modal
        open={overrideModal}
        title={t('fleet.addOverride')}
        onClose={() => setOverrideModal(false)}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setOverrideModal(false)}>{t('app.cancel')}</button>
            <button type="button" className="btn btn-primary" disabled={upsertOvMut.isPending} onClick={() => upsertOvMut.mutate()}>
              {t('app.save')}
            </button>
          </>
        }
      >
        <div className="stack-sm">
          <ErrorBanner error={upsertOvMut.error} />
          <p className="fs-xs text-muted" style={{ margin: 0 }}>{t('fleet.overridePrecedenceNote')}</p>
          <div className="field">
            <label className="field-label">{t('fleet.fields.serviceDate')}</label>
            <input type="date" className="input mono" dir="ltr" value={ovForm.service_date} onChange={(e) => setOvForm({ ...ovForm, service_date: e.target.value })} />
          </div>
          <label className="checkbox-row">
            <input type="checkbox" checked={ovForm.available} onChange={(e) => setOvForm({ ...ovForm, available: e.target.checked })} />
            {t('fleet.fields.available')}
          </label>
          {!ovForm.available && (
            <div className="banner banner-danger">{t('fleet.fields.excludedNoFallback')}</div>
          )}
          {ovForm.available && (
            <>
              <label className="checkbox-row">
                <input type="checkbox" checked={ovForm.override_window} onChange={(e) => setOvForm({ ...ovForm, override_window: e.target.checked })} />
                {t('fleet.fields.overrideWorkWindow')}
              </label>
              {ovForm.override_window && (
                <div className="form-grid">
                  <div className="field">
                    <label className="field-label">{t('fleet.fields.startTime')}</label>
                    <input className="input mono" dir="ltr" value={ovForm.start_hhmm} onChange={(e) => setOvForm({ ...ovForm, start_hhmm: e.target.value })} />
                  </div>
                  <div className="field">
                    <label className="field-label">{t('fleet.fields.endTime')}</label>
                    <input className="input mono" dir="ltr" value={ovForm.end_hhmm} onChange={(e) => setOvForm({ ...ovForm, end_hhmm: e.target.value })} />
                  </div>
                </div>
              )}
              <label className="checkbox-row">
                <input type="checkbox" checked={ovForm.override_max_duration} onChange={(e) => setOvForm({ ...ovForm, override_max_duration: e.target.checked })} />
                {t('fleet.fields.overrideMaxDuration')}
              </label>
              {ovForm.override_max_duration && (
                <input
                  type="number"
                  className="input mono"
                  value={ovForm.max_route_duration_override_seconds}
                  onChange={(e) => setOvForm({ ...ovForm, max_route_duration_override_seconds: e.target.value })}
                />
              )}
            </>
          )}
          <div className="field">
            <label className="field-label">{t('app.note')}</label>
            <input className="input" value={ovForm.note} onChange={(e) => setOvForm({ ...ovForm, note: e.target.value })} />
          </div>
        </div>
      </Modal>
    </div>
  );
}
