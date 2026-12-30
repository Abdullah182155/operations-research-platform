import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, FileSpreadsheet, Pencil, Plus, Search } from 'lucide-react';
import { customersApi, fleetApi, locationsApi, ordersApi } from '../../api/endpoints';
import { useAuth } from '../../app/AuthContext';
import { useI18n } from '../../i18n';
import { useToast } from '../../components/Toast';
import { BidiText, NumericCell } from '../../components/BidiText';
import { OrderStatusBadge, RowStateBadge, WindowTypeBadge } from '../../components/StatusBadge';
import { ErrorBanner, LoadingState, Modal } from '../../components/Overlays';
import { detectDstReviewLocal, formatVolumeM3, formatWeightKg, getAmbiguousOffsets,
  isValidAmbiguousOffset, isValidLocalDateTime } from '../../utils/format';
import type { AssignmentMode, ImportRowState, Order, OrderStatus, WindowType } from '../../api/types';

export function OrdersPage() {
  const { company } = useAuth();
  const { t } = useI18n();
  const { pushToast } = useToast();
  const qc = useQueryClient();

  const [search, setSearch] = useState('');
  const [filterDate, setFilterDate] = useState<string>('');
  const [filterStatus, setFilterStatus] = useState<'ALL' | OrderStatus>('ALL');
  const [filterReview, setFilterReview] = useState<'ALL' | ImportRowState>('ALL');
  const [filterWindow, setFilterWindow] = useState<'ALL' | WindowType>('ALL');
  const [filterMode, setFilterMode] = useState<'ALL' | AssignmentMode>('ALL');
  const [filterDepot, setFilterDepot] = useState<string>('ALL');
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [editingOrder, setEditingOrder] = useState<Order | null>(null);

  const todayIso = new Date().toISOString().slice(0, 10);

  // Create form — window_type starts EMPTY (never defaults silently!)
  const [form, setForm] = useState({
    external_reference: '',
    customer_id: '',
    delivery_location_id: '',
    source_depot_id: '',
    requested_date: todayIso,
    weight_kg: '',
    volume_m3: '',
    window_earliest_local: `${todayIso}T08:00`,
    window_latest_local: `${todayIso}T12:00`,
    utc_offset: '',
    window_type: '' as '' | WindowType,
    max_allowed_lateness_seconds: '1800',
    uncapped_lateness: false,
    lateness_penalty_rate: '4',
    service_duration_override_seconds: '',
    compatibility_tags: '',
    assignment_mode: 'OPTIONAL' as AssignmentMode,
    reason: 'Manual order creation',
  });
  const [formErrors, setFormErrors] = useState<string[]>([]);

  const ordersQ = useQuery({ queryKey: ['orders'], queryFn: ordersApi.list });
  const customersQ = useQuery({ queryKey: ['customers'], queryFn: customersApi.list });
  const locationsQ = useQuery({ queryKey: ['locations'], queryFn: locationsApi.list });
  const depotsQ = useQuery({ queryKey: ['depots'], queryFn: fleetApi.listDepots });
  const historyQ = useQuery({
    queryKey: ['order-history', selectedOrder?.id],
    queryFn: () => (selectedOrder ? ordersApi.history(selectedOrder.id) : Promise.resolve([])),
    enabled: Boolean(selectedOrder),
  });

  const activeDims = company?.active_dimensions ?? ['weight', 'volume'];
  const tz = company?.timezone ?? 'Africa/Cairo';

  const dstStatus = useMemo(() => {
    const a = detectDstReviewLocal(form.window_earliest_local, tz);
    const b = detectDstReviewLocal(form.window_latest_local, tz);
    return a === 'NON_EXISTENT' || b === 'NON_EXISTENT' ? 'NON_EXISTENT' :
      a !== 'CLEAR' ? a : b;
  }, [form.window_earliest_local, form.window_latest_local, tz]);
  const offsetOptions = useMemo(() => {
    const candidates = [form.window_earliest_local, form.window_latest_local]
      .map((value) => getAmbiguousOffsets(value, tz)).filter((values) => values.length > 0);
    return candidates.length ? candidates[0]!.filter((offset) => candidates.every((values) => values.includes(offset))) : [];
  }, [form.window_earliest_local, form.window_latest_local, tz]);

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (ordersQ.data ?? []).filter((o) => {
      if (filterDate && o.requested_date !== filterDate) return false;
      if (filterStatus !== 'ALL' && o.status !== filterStatus) return false;
      if (filterReview !== 'ALL' && o.review_state !== filterReview) return false;
      if (filterWindow !== 'ALL' && o.window_type !== filterWindow) return false;
      if (filterMode !== 'ALL' && o.assignment_mode !== filterMode) return false;
      if (filterDepot !== 'ALL' && o.source_depot_id !== filterDepot) return false;
      if (
        q &&
        !`${o.id} ${o.external_reference ?? ''} ${o.customer_name} ${o.delivery_location_label}`
          .toLowerCase()
          .includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [ordersQ.data, search, filterDate, filterStatus, filterReview, filterWindow, filterMode, filterDepot]);

  const customerLocations = (locationsQ.data ?? []).filter(
    (l) => !form.customer_id || l.customer_id === form.customer_id
  );

  const createOrderMut = useMutation({
    mutationFn: () =>
      ordersApi.create({
        external_reference: form.external_reference || null,
        customer_id: form.customer_id,
        delivery_location_id: form.delivery_location_id,
        source_depot_id: form.source_depot_id,
        requested_date: form.requested_date,
        weight_kg: form.weight_kg !== '' ? Number(form.weight_kg) : null,
        volume_m3: form.volume_m3 !== '' ? Number(form.volume_m3) : null,
        window_earliest_local: form.window_earliest_local,
        window_latest_local: form.window_latest_local,
        utc_offset: dstStatus !== 'CLEAR' ? form.utc_offset : null,
        window_type: form.window_type as WindowType,
        max_allowed_lateness_seconds:
          form.window_type === 'SOFT' && !form.uncapped_lateness
            ? Number(form.max_allowed_lateness_seconds)
            : null,
        uncapped_lateness: form.window_type === 'SOFT' ? form.uncapped_lateness : false,
        lateness_penalty_rate:
          form.window_type === 'SOFT' ? Number(form.lateness_penalty_rate) : null,
        service_duration_override_seconds:
          form.service_duration_override_seconds !== ''
            ? Number(form.service_duration_override_seconds)
            : null,
        compatibility_tags: form.compatibility_tags
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        assignment_mode: form.assignment_mode,
        reason: form.reason,
      }),
    onSuccess: async (created) => {
      await qc.invalidateQueries({ queryKey: ['orders'] });
      setCreateOpen(false);
      setEditingOrder(null);
      setSelectedOrder(created);
      pushToast(t('orders.toasts.created', { id: created.id }), 'success');
    },
  });

  const updateOrderMut = useMutation({
    mutationFn: () => {
      if (!editingOrder) throw new Error('No order selected');
      return ordersApi.update(editingOrder.id, {
        weight_kg: form.weight_kg !== '' ? Number(form.weight_kg) : null,
        volume_m3: form.volume_m3 !== '' ? Number(form.volume_m3) : null,
        window_earliest_local: form.window_earliest_local,
        window_latest_local: form.window_latest_local,
        utc_offset: dstStatus !== 'CLEAR' ? form.utc_offset : null,
        window_type: form.window_type as WindowType,
        max_allowed_lateness_seconds:
          form.window_type === 'SOFT' && !form.uncapped_lateness
            ? Number(form.max_allowed_lateness_seconds)
            : null,
        uncapped_lateness: form.window_type === 'SOFT' ? form.uncapped_lateness : false,
        lateness_penalty_rate:
          form.window_type === 'SOFT' ? Number(form.lateness_penalty_rate) : null,
        service_duration_override_seconds:
          form.service_duration_override_seconds !== ''
            ? Number(form.service_duration_override_seconds)
            : null,
        assignment_mode: form.assignment_mode,
        reason: form.reason,
      });
    },
    onSuccess: async (updated) => {
      await qc.invalidateQueries({ queryKey: ['orders'] });
      await qc.invalidateQueries({ queryKey: ['order-history', updated.id] });
      setCreateOpen(false);
      setEditingOrder(null);
      setSelectedOrder(updated);
      pushToast(t('orders.toasts.updated', { id: updated.id }), 'success');
    },
  });

  const resolveDupMut = useMutation({
    mutationFn: ({ orderId, action }: { orderId: string; action: 'CONFIRMED_DISTINCT' | 'EXCLUDED_BY_USER' }) =>
      ordersApi.update(orderId, { duplicate_resolution: action, reason: `Human duplicate review: ${action}` }),
    onSuccess: async (updated) => {
      await qc.invalidateQueries({ queryKey: ['orders'] });
      await qc.invalidateQueries({ queryKey: ['order-history', updated.id] });
      setSelectedOrder(updated);
      pushToast(t('orders.toasts.duplicateReviewed'), 'success');
    },
  });

  const openCreateModal = () => {
    const firstCust = customersQ.data?.[0]?.id ?? '';
    const firstLoc = (locationsQ.data ?? []).find((l) => l.customer_id === firstCust)?.id ?? '';
    setEditingOrder(null);
    setForm({
      external_reference: '',
      customer_id: firstCust,
      delivery_location_id: firstLoc,
      source_depot_id: depotsQ.data?.[0]?.id ?? '',
      requested_date: todayIso,
      weight_kg: '',
      volume_m3: '',
      window_earliest_local: `${todayIso}T08:00`,
      window_latest_local: `${todayIso}T12:00`,
      utc_offset: '',
      window_type: '', // ALWAYS explicit — never default silently!
      max_allowed_lateness_seconds: String(company?.soft_window_defaults.max_allowed_lateness_seconds ?? 1800),
      uncapped_lateness: company?.soft_window_defaults.uncapped_lateness ?? false,
      lateness_penalty_rate: String(company?.soft_window_defaults.lateness_penalty_rate ?? 4),
      service_duration_override_seconds: '',
      compatibility_tags: '',
      assignment_mode: 'OPTIONAL',
      reason: 'Manual order creation',
    });
    setFormErrors([]);
    setCreateOpen(true);
  };

  const openEditModal = (o: Order) => {
    setEditingOrder(o);
    setForm({
      external_reference: o.external_reference ?? '',
      customer_id: o.customer_id,
      delivery_location_id: o.delivery_location_id,
      source_depot_id: o.source_depot_id,
      requested_date: o.requested_date,
      weight_kg: o.weight_kg !== null ? String(o.weight_kg) : '',
      volume_m3: o.volume_m3 !== null ? String(o.volume_m3) : '',
      window_earliest_local: o.window_earliest_local,
      window_latest_local: o.window_latest_local,
      utc_offset: o.utc_offset,
      window_type: o.window_type,
      max_allowed_lateness_seconds:
        o.max_allowed_lateness_seconds !== null ? String(o.max_allowed_lateness_seconds) : '1800',
      uncapped_lateness: o.uncapped_lateness,
      lateness_penalty_rate:
        o.lateness_penalty_rate !== null ? String(o.lateness_penalty_rate) : '0',
      service_duration_override_seconds:
        o.service_duration_override_seconds !== null ? String(o.service_duration_override_seconds) : '',
      compatibility_tags: o.compatibility_tags.join(', '),
      assignment_mode: o.assignment_mode,
      reason: '',
    });
    setFormErrors([]);
    setCreateOpen(true);
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const errs: string[] = [];
    if (!form.window_type) errs.push(t('orders.validation.windowTypeRequired'));
    const nonNegative = (value: string) => value.trim() !== '' && Number.isFinite(Number(value)) && Number(value) >= 0;
    for (const [dimension, value, label] of [
      ['weight', form.weight_kg, 'weight (kg)'], ['volume', form.volume_m3, 'volume (m³)'],
    ] as const) {
      if ((activeDims.includes(dimension) || value !== '') && !nonNegative(value)) {
        errs.push(t('orders.validation.activeDimRequired', { dim: label }));
      }
    }
    if (form.service_duration_override_seconds !== '' && !nonNegative(form.service_duration_override_seconds)) {
      errs.push(t('orders.validation.invalidNumber'));
    }
    if (!isValidLocalDateTime(form.window_earliest_local) || !isValidLocalDateTime(form.window_latest_local) ||
        form.window_earliest_local > form.window_latest_local) {
      errs.push(t('orders.validation.windowOrder'));
    }
    if (form.window_type === 'SOFT') {
      if (!form.uncapped_lateness && !nonNegative(form.max_allowed_lateness_seconds)) {
        errs.push(t('orders.validation.softCapOrUncapped'));
      }
      if (!nonNegative(form.lateness_penalty_rate)) {
        errs.push(t('orders.validation.softPenaltyRequired'));
      }
    }
    if (dstStatus === 'NON_EXISTENT' || (dstStatus === 'AMBIGUOUS' &&
        ![form.window_earliest_local, form.window_latest_local].every((value) =>
          detectDstReviewLocal(value, tz) !== 'AMBIGUOUS' || isValidAmbiguousOffset(value, tz, form.utc_offset)))) {
      errs.push(t('orders.validation.dstOffsetRequired'));
    }
    if (editingOrder && !form.reason.trim()) {
      errs.push(t('orders.validation.reasonRequired'));
    }
    setFormErrors(errs);
    if (errs.length > 0) return;
    if (editingOrder) {
      updateOrderMut.mutate();
    } else {
      createOrderMut.mutate();
    }
  };

  return (
    <div className="stack">
      <div className="page-header">
        <div className="page-title-block">
          <h1 className="page-title">{t('orders.title')}</h1>
          <p className="page-subtitle">{t('orders.subtitle')}</p>
        </div>
        <div className="page-actions">
          <Link to="/imports" className="btn">
            <FileSpreadsheet size={14} />
            {t('orders.importLink')}
          </Link>
          <button type="button" className="btn btn-primary" onClick={openCreateModal}>
            <Plus size={14} />
            {t('orders.createOrder')}
          </button>
        </div>
      </div>

      <div className="panel">
        <div className="toolbar">
          <div className="toolbar-group">
            <div className="search-input-wrap">
              <Search size={14} />
              <input
                className="input"
                placeholder={t('app.search')}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <input
              type="date"
              className="input mono"
              dir="ltr"
              style={{ width: 150 }}
              aria-label={t('app.date')}
              value={filterDate}
              onChange={(e) => setFilterDate(e.target.value)}
            />
            <select
              className="select"
              style={{ width: 135 }}
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value as 'ALL' | OrderStatus)}
            >
              <option value="ALL">{t('orders.filters.allStatuses')}</option>
              <option value="OPEN">{t('states.order.OPEN')}</option>
              <option value="IN_PROGRESS">{t('states.order.IN_PROGRESS')}</option>
              <option value="PLANNED">{t('states.order.PLANNED')}</option>
              <option value="DEFERRED">{t('states.order.DEFERRED')}</option>
              <option value="COMPLETED">{t('states.order.COMPLETED')}</option>
              <option value="CANCELLED">{t('states.order.CANCELLED')}</option>
            </select>
            <select
              className="select"
              style={{ width: 135 }}
              value={filterDepot}
              onChange={(e) => setFilterDepot(e.target.value)}
            >
              <option value="ALL">{t('orders.filters.allDepots')}</option>
              {(depotsQ.data ?? []).map((d) => (
                <option key={d.id} value={d.id}>{d.reference}</option>
              ))}
            </select>
            <select
              className="select"
              style={{ width: 120 }}
              value={filterWindow}
              onChange={(e) => setFilterWindow(e.target.value as 'ALL' | WindowType)}
            >
              <option value="ALL">{t('orders.filters.allTw')}</option>
              <option value="HARD">HARD</option>
              <option value="SOFT">SOFT</option>
            </select>
            <select
              className="select"
              style={{ width: 135 }}
              value={filterMode}
              onChange={(e) => setFilterMode(e.target.value as 'ALL' | AssignmentMode)}
            >
              <option value="ALL">{t('orders.filters.allModes')}</option>
              <option value="MANDATORY">MANDATORY</option>
              <option value="OPTIONAL">OPTIONAL</option>
            </select>
            <select
              className="select"
              style={{ width: 145 }}
              value={filterReview}
              onChange={(e) => setFilterReview(e.target.value as 'ALL' | ImportRowState)}
            >
              <option value="ALL">{t('orders.filters.allReviews')}</option>
              <option value="READY">{t('states.row.READY')}</option>
              <option value="NEEDS_REVIEW">{t('states.row.NEEDS_REVIEW')}</option>
              <option value="BLOCKED">{t('states.row.BLOCKED')}</option>
            </select>
          </div>
          <span className="fs-xs text-muted">
            <BidiText mono>{filteredOrders.length}</BidiText> {t('orders.countLabel')}
          </span>
        </div>

        <div className="table-wrap">
          {ordersQ.isLoading ? (
            <LoadingState />
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>{t('orders.fields.id')}</th>
                  <th>{t('orders.fields.customer')} / {t('orders.table.location')}</th>
                  <th>{t('orders.table.depot')}</th>
                  <th>{t('app.date')}</th>
                  <th className="num">kg</th>
                  <th className="num">m³</th>
                  <th>{t('orders.table.tw')}</th>
                  <th>{t('orders.table.mode')}</th>
                  <th>{t('orders.table.review')}</th>
                  <th>{t('app.status')}</th>
                </tr>
              </thead>
              <tbody>
                {filteredOrders.map((o) => {
                  const hasDup = o.duplicate_candidates.some((d) => d.resolution === 'UNRESOLVED');
                  return (
                    <tr
                      key={o.id}
                      className={`clickable ${selectedOrder?.id === o.id ? 'selected' : ''} ${hasDup ? 'row-review' : ''}`}
                      onClick={() => setSelectedOrder(o)}
                    >
                      <td>
                        <div className="fw-600"><BidiText mono>{o.id}</BidiText></div>
                        {o.external_reference && (
                          <div className="fs-xs text-muted"><BidiText mono>{o.external_reference}</BidiText></div>
                        )}
                      </td>
                      <td>
                        <div className="fw-600">{o.customer_name}</div>
                        <div className="fs-xs text-secondary">{o.delivery_location_label}</div>
                      </td>
                      <td><BidiText mono>{o.source_depot_reference}</BidiText></td>
                      <td><BidiText mono>{o.requested_date}</BidiText></td>
                      <td className="num"><NumericCell>{formatWeightKg(o.weight_kg)}</NumericCell></td>
                      <td className="num"><NumericCell>{formatVolumeM3(o.volume_m3)}</NumericCell></td>
                      <td>
                        <div className="row" style={{ gap: 5 }}>
                          <WindowTypeBadge type={o.window_type} />
                          <span className="fs-xs text-muted">
                            <BidiText mono>
                              {o.window_earliest_local.slice(11, 16)}–{o.window_latest_local.slice(11, 16)}
                            </BidiText>
                          </span>
                        </div>
                      </td>
                      <td>
                        <span className={`badge ${o.assignment_mode === 'MANDATORY' ? 'badge-accent' : 'badge-neutral'}`}>
                          {o.assignment_mode}
                        </span>
                      </td>
                      <td>
                        <RowStateBadge state={o.review_state} />
                        {hasDup && (
                          <span className="badge badge-warn" style={{ marginInlineStart: 4 }}>DUP</span>
                        )}
                      </td>
                      <td><OrderStatusBadge status={o.status} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Order Detail & Revision Provenance Drawer */}
      <Modal
        open={Boolean(selectedOrder)}
        drawer
        title={selectedOrder ? `${t('orders.detailTitle')} — ${selectedOrder.id}` : ''}
        onClose={() => setSelectedOrder(null)}
      >
        {selectedOrder && (
          <div className="stack">
            {selectedOrder.duplicate_candidates
              .filter((dc) => dc.resolution === 'UNRESOLVED')
              .map((dc) => (
                <div key={dc.existing_order_id} className="banner banner-warn">
                  <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                  <div className="banner-content stack-sm">
                    <div className="banner-title">{t('orders.duplicateWarningTitle')}</div>
                    <div>
                      {t('orders.duplicateWarningBody', {
                        orderId: dc.existing_order_id,
                        date: dc.existing_requested_date,
                        status: dc.existing_status,
                        basis: dc.match_basis,
                      })}
                    </div>
                    <div className="row">
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => resolveDupMut.mutate({ orderId: selectedOrder.id, action: 'CONFIRMED_DISTINCT' })}
                      >
                        {t('imports.confirmDistinct')}
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-danger"
                        onClick={() => resolveDupMut.mutate({ orderId: selectedOrder.id, action: 'EXCLUDED_BY_USER' })}
                      >
                        {t('imports.excludeRow')}
                      </button>
                    </div>
                  </div>
                </div>
              ))}

            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => openEditModal(selectedOrder)}
                data-testid="edit-order-btn"
              >
                <Pencil size={13} />
                {t('orders.editOrder')}
              </button>
            </div>

            <div className="kv-grid">
              <div className="kv-item">
                <span className="kv-label">{t('orders.fields.externalRef')}</span>
                <span className="kv-value"><BidiText mono>{selectedOrder.external_reference ?? '—'}</BidiText></span>
              </div>
              <div className="kv-item">
                <span className="kv-label">{t('orders.fields.depot')}</span>
                <span className="kv-value"><BidiText mono>{selectedOrder.source_depot_reference}</BidiText></span>
              </div>
              <div className="kv-item">
                <span className="kv-label">{t('orders.fields.weight')}</span>
                <span className="kv-value"><NumericCell>{formatWeightKg(selectedOrder.weight_kg)}</NumericCell></span>
              </div>
              <div className="kv-item">
                <span className="kv-label">{t('orders.fields.volume')}</span>
                <span className="kv-value"><NumericCell>{formatVolumeM3(selectedOrder.volume_m3)}</NumericCell></span>
              </div>
              <div className="kv-item">
                <span className="kv-label">{t('orders.fields.windowType')}</span>
                <span className="kv-value"><WindowTypeBadge type={selectedOrder.window_type} /></span>
              </div>
              <div className="kv-item">
                <span className="kv-label">{t('orders.utcWindow')}</span>
                <span className="kv-value fs-xs">
                  <BidiText mono>
                    {selectedOrder.window_earliest_utc.slice(11, 16)}–{selectedOrder.window_latest_utc.slice(11, 16)}Z ({selectedOrder.utc_offset})
                  </BidiText>
                </span>
              </div>
              {selectedOrder.window_type === 'SOFT' && (
                <>
                  <div className="kv-item">
                    <span className="kv-label">{t('orders.fields.maxLateness')}</span>
                    <span className="kv-value">
                      {selectedOrder.uncapped_lateness ? t('orders.uncappedExplicit') : `${selectedOrder.max_allowed_lateness_seconds} s`}
                    </span>
                  </div>
                  <div className="kv-item">
                    <span className="kv-label">{t('orders.fields.latenessPenalty')}</span>
                    <span className="kv-value"><NumericCell>{selectedOrder.lateness_penalty_rate} / s</NumericCell></span>
                  </div>
                </>
              )}
              <div className="kv-item">
                <span className="kv-label">{t('app.source')}</span>
                <span className="kv-value fs-xs"><BidiText mono>{selectedOrder.source}</BidiText></span>
              </div>
            </div>

            <div>
              <h3 className="panel-title" style={{ marginBottom: 10 }}>{t('orders.historyTitle')}</h3>
              <div className="timeline">
                {(historyQ.data ?? []).map((rev) => (
                  <div key={rev.id} className="timeline-item">
                    <div className="row-between">
                      <span className="fw-600"><BidiText mono>{rev.field}</BidiText></span>
                      <span className="fs-xs text-muted"><BidiText mono>{rev.created_at.slice(0, 16).replace('T', ' ')}</BidiText></span>
                    </div>
                    <div className="fs-xs">
                      <span className="text-muted">{t('orders.origLabel')}</span> <BidiText mono>{rev.original_value ?? '—'}</BidiText>
                      {' → '}
                      <span className="fw-600"><BidiText mono>{rev.accepted_value ?? '—'}</BidiText></span>
                    </div>
                    <div className="fs-xs text-secondary">{rev.reason} · {rev.actor}</div>
                    <div className="fs-xs text-muted"><BidiText mono>{rev.source}</BidiText></div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Manual Create / Edit Order Modal */}
      <Modal
        open={createOpen}
        wide
        title={editingOrder ? `${t('orders.editOrder')} — ${editingOrder.id}` : t('orders.createOrder')}
        onClose={() => {
          setCreateOpen(false);
          setEditingOrder(null);
        }}
        footer={
          <>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setCreateOpen(false);
                setEditingOrder(null);
              }}
            >
              {t('app.cancel')}
            </button>
            <button
              type="submit"
              form="create-order-form"
              className="btn btn-primary"
              disabled={createOrderMut.isPending || updateOrderMut.isPending}
            >
              {editingOrder ? t('app.save') : t('app.create')}
            </button>
          </>
        }
      >
        <form id="create-order-form" className="stack-sm" onSubmit={handleCreateSubmit}>
          <ErrorBanner error={createOrderMut.error ?? updateOrderMut.error} />
          {Boolean(editingOrder) && (
            <div className="banner banner-info">
              <div className="banner-content fs-xs">{t('orders.immutableOnEditHint')}</div>
            </div>
          )}
          {formErrors.length > 0 && (
            <div className="banner banner-danger" role="alert">
              <ul style={{ margin: 0, paddingInlineStart: 18 }}>
                {formErrors.map((err, i) => <li key={i}>{err}</li>)}
              </ul>
            </div>
          )}

          {dstStatus !== 'CLEAR' && (
            <div className="banner banner-warn">
              <AlertTriangle size={16} style={{ flexShrink: 0 }} />
              <div className="banner-content">
                {t('orders.dstWarning', { tz })} ({dstStatus})
              </div>
            </div>
          )}

          <div className="form-grid">
            <div className="field">
              <label className="field-label">{t('orders.fields.externalRef')}</label>
              <input
                className="input mono"
                dir="ltr"
                disabled={Boolean(editingOrder)}
                value={form.external_reference}
                onChange={(e) => setForm({ ...form, external_reference: e.target.value })}
              />
            </div>
            <div className="field">
              <label className="field-label">{t('orders.fields.requestedDate')}</label>
              <input
                type="date"
                className="input mono"
                dir="ltr"
                disabled={Boolean(editingOrder)}
                value={form.requested_date}
                onChange={(e) => setForm({ ...form, requested_date: e.target.value })}
                required
              />
            </div>
            <div className="field">
              <label className="field-label">{t('orders.fields.customer')}</label>
              <select
                className="select"
                disabled={Boolean(editingOrder)}
                value={form.customer_id}
                onChange={(e) => {
                  const cid = e.target.value;
                  const firstLoc = (locationsQ.data ?? []).find((l) => l.customer_id === cid)?.id ?? '';
                  setForm({ ...form, customer_id: cid, delivery_location_id: firstLoc });
                }}
              >
                {(customersQ.data ?? []).map((c) => (
                  <option key={c.id} value={c.id}>{c.display_name}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label className="field-label">{t('orders.fields.location')}</label>
              <select
                className="select"
                disabled={Boolean(editingOrder)}
                value={form.delivery_location_id}
                onChange={(e) => setForm({ ...form, delivery_location_id: e.target.value })}
              >
                {customerLocations.map((l) => (
                  <option key={l.id} value={l.id}>{l.label} ({l.review_state})</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label className="field-label">{t('orders.fields.depot')}</label>
              <select
                className="select"
                disabled={Boolean(editingOrder)}
                value={form.source_depot_id}
                onChange={(e) => setForm({ ...form, source_depot_id: e.target.value })}
              >
                {(depotsQ.data ?? []).map((d) => (
                  <option key={d.id} value={d.id}>{d.reference} — {d.name}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label className="field-label">{t('orders.fields.assignmentMode')}</label>
              <select
                className="select"
                value={form.assignment_mode}
                onChange={(e) => setForm({ ...form, assignment_mode: e.target.value as AssignmentMode })}
              >
                <option value="OPTIONAL">{t('orders.fields.optional')}</option>
                <option value="MANDATORY">{t('orders.fields.mandatory')}</option>
              </select>
            </div>
            <div className="field">
              <label className="field-label">
                {t('orders.fields.weight')} {activeDims.includes('weight') ? '*' : t('app.optional')}
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                className="input mono"
                value={form.weight_kg}
                onChange={(e) => setForm({ ...form, weight_kg: e.target.value })}
              />
            </div>
            <div className="field">
              <label className="field-label">
                {t('orders.fields.volume')} {activeDims.includes('volume') ? '*' : t('app.optional')}
              </label>
              <input
                type="number"
                step="0.001"
                min="0"
                className="input mono"
                value={form.volume_m3}
                onChange={(e) => setForm({ ...form, volume_m3: e.target.value })}
              />
            </div>
            <div className="field">
              <label className="field-label">{t('orders.fields.windowEarliest')}</label>
              <input
                type="datetime-local"
                className="input mono"
                dir="ltr"
                value={form.window_earliest_local}
                onChange={(e) => setForm({ ...form, window_earliest_local: e.target.value })}
              />
            </div>
            <div className="field">
              <label className="field-label">{t('orders.fields.windowLatest')}</label>
              <input
                type="datetime-local"
                className="input mono"
                dir="ltr"
                value={form.window_latest_local}
                onChange={(e) => setForm({ ...form, window_latest_local: e.target.value })}
              />
            </div>
            {dstStatus === 'AMBIGUOUS' && (
              <div className="field form-span-full">
                <label className="field-label">{t('orders.fields.utcOffset')} *</label>
                <select
                  className="select"
                  value={form.utc_offset}
                  onChange={(e) => setForm({ ...form, utc_offset: e.target.value })}
                >
                  <option value="">{t('orders.selectExplicitOffset')}</option>
                  {offsetOptions.map((offset) => <option key={offset} value={offset}>{offset}</option>)}
                </select>
              </div>
            )}
            <div className="field form-span-full">
              <label className="field-label" htmlFor="order-window-type">
                {t('orders.fields.windowType')} *
              </label>
              <select
                id="order-window-type"
                className={`select ${!form.window_type && formErrors.length > 0 ? 'invalid' : ''}`}
                value={form.window_type}
                onChange={(e) => setForm({ ...form, window_type: e.target.value as '' | WindowType })}
              >
                <option value="">{t('orders.fields.selectWindowType')}</option>
                <option value="HARD">{t('orders.fields.hardWindow')}</option>
                <option value="SOFT">{t('orders.fields.softWindow')}</option>
              </select>
            </div>

            {form.window_type === 'SOFT' && (
              <>
                <div className="field">
                  <label className="field-label">{t('orders.fields.maxLateness')}</label>
                  <input
                    type="number"
                    min="0"
                    className="input mono"
                    disabled={form.uncapped_lateness}
                    value={form.max_allowed_lateness_seconds}
                    onChange={(e) =>
                      setForm({ ...form, max_allowed_lateness_seconds: e.target.value })
                    }
                  />
                </div>
                <div className="field">
                  <label className="field-label">{t('orders.fields.latenessPenalty')}</label>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    className="input mono"
                    value={form.lateness_penalty_rate}
                    onChange={(e) => setForm({ ...form, lateness_penalty_rate: e.target.value })}
                  />
                </div>
                <div className="field form-span-full">
                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={form.uncapped_lateness}
                      onChange={(e) => setForm({ ...form, uncapped_lateness: e.target.checked })}
                    />
                    {t('orders.fields.uncappedLateness')}
                  </label>
                </div>
              </>
            )}

            <div className="field">
              <label className="field-label">{t('orders.fields.serviceOverride')}</label>
              <input
                type="number"
                min="0"
                className="input mono"
                value={form.service_duration_override_seconds}
                onChange={(e) =>
                  setForm({ ...form, service_duration_override_seconds: e.target.value })
                }
              />
              <span className="field-hint">
                {t('orders.fields.serviceInheritedHint', {
                  seconds: company?.default_service_duration_seconds ?? 600,
                })}
              </span>
            </div>
            <div className="field">
              <label className="field-label">{t('orders.fields.compatibility')}</label>
              <input
                className="input mono"
                dir="ltr"
                disabled={Boolean(editingOrder)}
                placeholder="chilled, palletized"
                value={form.compatibility_tags}
                onChange={(e) => setForm({ ...form, compatibility_tags: e.target.value })}
              />
            </div>
            <div className="field form-span-full">
              <label className="field-label" htmlFor="order-change-reason">
                {t('orders.fields.reason')} {editingOrder ? '*' : ''}
              </label>
              <input
                id="order-change-reason"
                className="input"
                value={form.reason}
                placeholder={t('orders.fields.reasonPlaceholder')}
                onChange={(e) => setForm({ ...form, reason: e.target.value })}
              />
            </div>
          </div>
        </form>
      </Modal>
    </div>
  );
}
