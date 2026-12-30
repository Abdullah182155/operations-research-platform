import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MapPin, Plus, CheckCircle2 } from 'lucide-react';
import { customersApi, locationsApi } from '../../api/endpoints';
import { useI18n } from '../../i18n';
import { useToast } from '../../components/Toast';
import { BidiText } from '../../components/BidiText';
import { LocationStateBadge } from '../../components/StatusBadge';
import { ErrorBanner, LoadingState, Modal } from '../../components/Overlays';
import { PinPickerMap } from '../../components/MapView';
import { formatCoords, isValidLatLon } from '../../utils/format';
import type { Location } from '../../api/types';

export function CustomersLocationsPage() {
  const { t } = useI18n();
  const { pushToast } = useToast();
  const qc = useQueryClient();

  const [tab, setTab] = useState<'customers' | 'locations'>('customers');
  const [custModal, setCustModal] = useState(false);
  const [locModal, setLocModal] = useState(false);
  const [editingLoc, setEditingLoc] = useState<Location | null>(null);

  const [custForm, setCustForm] = useState({ display_name: '', external_reference: '', phone: '' });
  const [locForm, setLocForm] = useState({
    customer_id: '',
    label: '',
    address: '',
    latitude: '30.0444',
    longitude: '31.2357',
  });
  const [coordError, setCoordError] = useState<string | null>(null);

  const customersQ = useQuery({ queryKey: ['customers'], queryFn: customersApi.list });
  const locationsQ = useQuery({ queryKey: ['locations'], queryFn: locationsApi.list });

  const createCustMut = useMutation({
    mutationFn: () => customersApi.create(custForm),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['customers'] });
      setCustModal(false);
      setCustForm({ display_name: '', external_reference: '', phone: '' });
      pushToast(t('customers.toasts.customerCreated'), 'success');
    },
  });

  const saveLocMut = useMutation({
    mutationFn: async (reviewState: 'CONFIRMED' | 'NEEDS_REVIEW') => {
      const lat = Number(locForm.latitude);
      const lon = Number(locForm.longitude);
      if (!isValidLatLon(lat, lon)) {
        setCoordError(t('customers.invalidCoords'));
        throw new Error(t('customers.invalidCoords'));
      }
      setCoordError(null);
      if (editingLoc) {
        return locationsApi.update(editingLoc.id, {
          customer_id: locForm.customer_id,
          label: locForm.label,
          address: locForm.address || null,
          latitude: lat,
          longitude: lon,
          review_state: reviewState,
        });
      }
      return locationsApi.create({
        customer_id: locForm.customer_id,
        label: locForm.label,
        address: locForm.address || null,
        latitude: lat,
        longitude: lon,
        review_state: reviewState,
      });
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['locations'] });
      setLocModal(false);
      setEditingLoc(null);
      pushToast(t('customers.toasts.locationSaved'), 'success');
    },
  });

  const openNewLocation = () => {
    setEditingLoc(null);
    setLocForm({
      customer_id: customersQ.data?.[0]?.id ?? '',
      label: '',
      address: '',
      latitude: '30.0444',
      longitude: '31.2357',
    });
    setCoordError(null);
    setLocModal(true);
  };

  const openEditLocation = (loc: Location) => {
    setEditingLoc(loc);
    setLocForm({
      customer_id: loc.customer_id,
      label: loc.label,
      address: loc.address ?? '',
      latitude: String(loc.latitude),
      longitude: String(loc.longitude),
    });
    setCoordError(null);
    setLocModal(true);
  };

  const latNum = Number(locForm.latitude);
  const lonNum = Number(locForm.longitude);

  return (
    <div className="stack">
      <div className="page-header">
        <div className="page-title-block">
          <h1 className="page-title">{t('customers.title')}</h1>
          <p className="page-subtitle">{t('customers.subtitle')}</p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn" onClick={() => setCustModal(true)}>
            <Plus size={14} />
            {t('customers.createCustomer')}
          </button>
          <button type="button" className="btn btn-primary" onClick={openNewLocation}>
            <MapPin size={14} />
            {t('customers.createLocation')}
          </button>
        </div>
      </div>

      <div className="tabs-bar" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'customers'}
          className={`tab-btn ${tab === 'customers' ? 'active' : ''}`}
          onClick={() => setTab('customers')}
        >
          {t('customers.customersTab')} ({customersQ.data?.length ?? 0})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'locations'}
          className={`tab-btn ${tab === 'locations' ? 'active' : ''}`}
          onClick={() => setTab('locations')}
        >
          {t('customers.locationsTab')} ({locationsQ.data?.length ?? 0})
        </button>
      </div>

      {tab === 'customers' && (
        <div className="panel">
          <div className="table-wrap">
            {customersQ.isLoading ? (
              <LoadingState />
            ) : (
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{t('customers.table.id')}</th>
                    <th>{t('customers.externalRef')}</th>
                    <th>{t('customers.displayName')}</th>
                    <th>{t('customers.phone')}</th>
                    <th>{t('customers.table.locations')}</th>
                    <th>{t('app.source')}</th>
                  </tr>
                </thead>
                <tbody>
                  {(customersQ.data ?? []).map((c) => {
                    const locCount = (locationsQ.data ?? []).filter((l) => l.customer_id === c.id).length;
                    return (
                      <tr key={c.id}>
                        <td><BidiText mono className="id-token">{c.id}</BidiText></td>
                        <td><BidiText mono>{c.external_reference ?? '—'}</BidiText></td>
                        <td className="fw-600">{c.display_name}</td>
                        <td><BidiText mono>{c.phone ?? '—'}</BidiText></td>
                        <td className="num"><BidiText mono>{locCount}</BidiText></td>
                        <td className="fs-xs text-muted"><BidiText mono>{c.source}</BidiText></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {tab === 'locations' && (
        <div className="panel">
          <div className="table-wrap">
            {locationsQ.isLoading ? (
              <LoadingState />
            ) : (
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{t('customers.table.id')}</th>
                    <th>{t('customers.label')}</th>
                    <th>{t('orders.fields.customer')}</th>
                    <th>{t('customers.table.coordinates')}</th>
                    <th>{t('customers.reviewState')}</th>
                    <th>{t('customers.confirmedBy')}</th>
                    <th>{t('app.actions')}</th>
                  </tr>
                </thead>
                <tbody>
                  {(locationsQ.data ?? []).map((l) => (
                    <tr key={l.id} className={l.review_state === 'NEEDS_REVIEW' ? 'row-review' : ''}>
                      <td><BidiText mono className="id-token">{l.id}</BidiText></td>
                      <td>
                        <div className="fw-600">{l.label}</div>
                        {l.address && <div className="fs-xs text-muted">{l.address}</div>}
                      </td>
                      <td>{l.customer_name}</td>
                      <td><BidiText mono>{formatCoords(l.latitude, l.longitude)}</BidiText></td>
                      <td><LocationStateBadge state={l.review_state} /></td>
                      <td className="fs-xs text-secondary">{l.confirmed_by ?? '—'}</td>
                      <td>
                        <button type="button" className="btn btn-sm" onClick={() => openEditLocation(l)}>
                          {l.review_state === 'NEEDS_REVIEW' ? (
                            <>
                              <CheckCircle2 size={12} /> {t('customers.confirmPin')}
                            </>
                          ) : (
                            t('app.edit')
                          )}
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

      <Modal
        open={custModal}
        title={t('customers.createCustomer')}
        onClose={() => setCustModal(false)}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setCustModal(false)}>
              {t('app.cancel')}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!custForm.display_name.trim() || createCustMut.isPending}
              onClick={() => createCustMut.mutate()}
            >
              {t('app.save')}
            </button>
          </>
        }
      >
        <div className="stack-sm">
          <ErrorBanner error={createCustMut.error} />
          <div className="field">
            <label className="field-label">{t('customers.displayName')}</label>
            <input
              className="input"
              value={custForm.display_name}
              onChange={(e) => setCustForm({ ...custForm, display_name: e.target.value })}
            />
          </div>
          <div className="form-grid">
            <div className="field">
              <label className="field-label">{t('customers.externalRef')}</label>
              <input
                className="input mono"
                dir="ltr"
                value={custForm.external_reference}
                onChange={(e) => setCustForm({ ...custForm, external_reference: e.target.value })}
              />
            </div>
            <div className="field">
              <label className="field-label">{t('customers.phone')}</label>
              <input
                className="input mono"
                dir="ltr"
                value={custForm.phone}
                onChange={(e) => setCustForm({ ...custForm, phone: e.target.value })}
              />
            </div>
          </div>
        </div>
      </Modal>

      <Modal
        open={locModal}
        wide
        title={editingLoc ? t('customers.editLocation') : t('customers.createLocation')}
        onClose={() => setLocModal(false)}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setLocModal(false)}>
              {t('app.cancel')}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!locForm.label.trim() || !locForm.customer_id || saveLocMut.isPending}
              onClick={() => saveLocMut.mutate('CONFIRMED')}
            >
              <CheckCircle2 size={14} />
              {t('customers.confirmPin')}
            </button>
          </>
        }
      >
        <div className="stack-sm">
          <p className="fs-xs text-muted" style={{ margin: 0 }}>{t('customers.pinHint')}</p>
          <ErrorBanner error={saveLocMut.error} />
          {coordError && <div className="banner banner-danger">{coordError}</div>}
          <div className="form-grid">
            <div className="field">
              <label className="field-label">{t('orders.fields.customer')}</label>
              <select
                className="select"
                value={locForm.customer_id}
                disabled={Boolean(editingLoc)}
                onChange={(e) => setLocForm({ ...locForm, customer_id: e.target.value })}
              >
                {(customersQ.data ?? []).map((c) => (
                  <option key={c.id} value={c.id}>{c.display_name}</option>
                ))}
              </select>
              {editingLoc && <span className="fs-xs text-muted">{t('customers.customerLocked')}</span>}
            </div>
            <div className="field">
              <label className="field-label">{t('customers.label')}</label>
              <input
                className="input"
                value={locForm.label}
                onChange={(e) => setLocForm({ ...locForm, label: e.target.value })}
              />
            </div>
            <div className="field form-span-full">
              <label className="field-label">{t('customers.address')}</label>
              <input
                className="input"
                value={locForm.address}
                onChange={(e) => setLocForm({ ...locForm, address: e.target.value })}
              />
            </div>
            <div className="field">
              <label className="field-label">{t('customers.latitude')}</label>
              <input
                className="input mono"
                dir="ltr"
                value={locForm.latitude}
                onChange={(e) => setLocForm({ ...locForm, latitude: e.target.value })}
              />
            </div>
            <div className="field">
              <label className="field-label">{t('customers.longitude')}</label>
              <input
                className="input mono"
                dir="ltr"
                value={locForm.longitude}
                onChange={(e) => setLocForm({ ...locForm, longitude: e.target.value })}
              />
            </div>
          </div>
          <PinPickerMap
            latitude={isValidLatLon(latNum, lonNum) ? latNum : 30.0444}
            longitude={isValidLatLon(latNum, lonNum) ? lonNum : 31.2357}
            onChange={(lat, lon) =>
              setLocForm((prev) => ({ ...prev, latitude: String(lat), longitude: String(lon) }))
            }
          />
        </div>
      </Modal>
    </div>
  );
}
