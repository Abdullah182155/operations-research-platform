import React, { useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Papa from 'papaparse';
import readXlsxFile, { readSheetNames } from 'read-excel-file';
import { AlertTriangle, CheckCircle2, FileSpreadsheet, Sparkles, Upload } from 'lucide-react';
import { companyApi, importsApi } from '../../api/endpoints';
import { APP_ENV } from '../../config/env';
import { useI18n } from '../../i18n';
import { useToast } from '../../components/Toast';
import { BidiText } from '../../components/BidiText';
import { RowStateBadge } from '../../components/StatusBadge';
import { ErrorBanner, LoadingState, Modal } from '../../components/Overlays';
import type { ImportBatch, ImportEntityType, ImportRow, ImportRowState } from '../../api/types';

const TARGET_FIELDS: Record<ImportEntityType, string[]> = {
  orders: [
    'external_reference',
    'customer_reference',
    'location_label',
    'depot_reference',
    'requested_date',
    'weight_kg',
    'volume_m3',
    'window_earliest_local',
    'window_latest_local',
    'utc_offset',
    'window_type',
    'max_allowed_lateness_seconds',
    'uncapped_lateness',
    'lateness_penalty_rate',
    'assignment_mode',
  ],
  vehicles: ['reference', 'name', 'depot_reference', 'max_weight_kg', 'max_volume_m3', 'shift_start', 'shift_end'],
  depots: ['reference', 'name', 'latitude', 'longitude', 'open_time', 'close_time'],
};

function rowDraftValues(row: ImportRow, entityType: ImportEntityType): Record<string, string> {
  const values: Record<string, string> = {};
  for (const [key, value] of Object.entries(row.accepted_values)) {
    values[key] = value == null ? '' : String(value);
  }
  if (entityType === 'orders') {
    for (const field of TARGET_FIELDS.orders) values[field] ??= '';
  }
  return values;
}

export function ImportsPage() {
  const { t } = useI18n();
  const { pushToast } = useToast();
  const qc = useQueryClient();

  const [selectedBatchId, setSelectedBatchId] = useState<string>('');
  const [step, setStep] = useState<'list' | 'upload' | 'mapping' | 'review' | 'commit'>('review');
  const [rowFilter, setRowFilter] = useState<'ALL' | ImportRowState>('ALL');
  const [reviewRow, setReviewRow] = useState<ImportRow | null>(null);
  const [draftValues, setDraftValues] = useState<Record<string, string>>({});
  const [reviewReason, setReviewReason] = useState('');
  const [aiDraftBanner, setAiDraftBanner] = useState(false);

  // Upload state
  const [entityType, setEntityType] = useState<ImportEntityType>('orders');
  const [templateId, setTemplateId] = useState<string>('');
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [fileName, setFileName] = useState('');
  const [sheetNames, setSheetNames] = useState<string[]>([]);
  const [selectedSheet, setSelectedSheet] = useState('');
  const [parsedHeaders, setParsedHeaders] = useState<string[]>([]);
  const [parsedRows, setParsedRows] = useState<Record<string, string>[]>([]);
  const [localMap, setLocalMap] = useState<Record<string, string>>({});
  const [uploadError, setUploadError] = useState<string | null>(null);
  const parseRequestIdRef = useRef(0);

  const batchesQ = useQuery({ queryKey: ['imports'], queryFn: importsApi.list });
  const templatesQ = useQuery({ queryKey: ['import-templates'], queryFn: companyApi.listImportMappings });

  const activeBatch: ImportBatch | undefined = useMemo(
    () => (batchesQ.data ?? []).find((b) => b.id === selectedBatchId) ?? batchesQ.data?.[0],
    [batchesQ.data, selectedBatchId]
  );

  const createBatchMut = useMutation({
    mutationFn: () =>
      importsApi.create({
        entity_type: entityType,
        file_name: fileName,
        sheet_names: sheetNames.length > 0 ? sheetNames : ['Sheet1'],
        selected_sheet: selectedSheet || 'Sheet1',
        headers: parsedHeaders,
        raw_rows: parsedRows,
        mapping_template_id: templateId || null,
      }),
    onSuccess: async (batch) => {
      await qc.invalidateQueries({ queryKey: ['imports'] });
      setSelectedBatchId(batch.id);
      setLocalMap({ ...batch.column_map });
      setAiDraftBanner(false);
      setStep('mapping');
      pushToast(t('imports.toasts.uploaded', { file: batch.file_name }), 'success');
    },
  });

  const saveMappingMut = useMutation({
    mutationFn: (batchId: string) => importsApi.updateMapping(batchId, localMap),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['imports'] });
      setStep('review');
      pushToast(t('imports.toasts.mapped'), 'success');
    },
  });

  const reviewRowMut = useMutation({
    mutationFn: ({
      batchId,
      rowNumber,
      action,
    }: {
      batchId: string;
      rowNumber: number;
      action: 'ACCEPT' | 'EXCLUDE' | 'CONFIRM_DISTINCT';
    }) =>
      importsApi.reviewRow(batchId, rowNumber, {
        accepted_values: draftValues,
        reason: reviewReason,
        action,
      }),
    onSuccess: async (batch, variables) => {
      await qc.invalidateQueries({ queryKey: ['imports'] });
      const updated = batch.rows.find((row) => row.row_number === variables.rowNumber);
      if (updated && !updated.excluded && updated.state === 'NEEDS_REVIEW') {
        setDraftValues(rowDraftValues(updated, batch.entity_type));
        setReviewRow(updated);
      } else {
        setReviewRow(null);
        setReviewReason('');
      }
      pushToast(t('imports.toasts.rowReviewed'), 'success');
    },
  });

  const commitMut = useMutation({
    mutationFn: (batchId: string) => importsApi.commit(batchId),
    onSuccess: async (batch) => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['imports'] }),
        qc.invalidateQueries({ queryKey: ['orders'] }),
        qc.invalidateQueries({ queryKey: ['customers'] }),
        qc.invalidateQueries({ queryKey: ['locations'] }),
        qc.invalidateQueries({ queryKey: ['vehicles'] }),
        qc.invalidateQueries({ queryKey: ['depots'] }),
      ]);
      pushToast(t(batch.status === 'COMMITTED' ? 'imports.committedBanner' : 'imports.partialCommitBanner'),
        batch.status === 'COMMITTED' ? 'success' : 'info');
    },
  });

  const resetUploadState = () => {
    parseRequestIdRef.current += 1;
    setUploadedFile(null);
    setFileName('');
    setSheetNames([]);
    setSelectedSheet('');
    setParsedHeaders([]);
    setParsedRows([]);
    setLocalMap({});
    setAiDraftBanner(false);
  };

  const parseXlsxSheet = async (file: File, sheet: string, requestId: number) => {
    const rows = await readXlsxFile(file, { sheet });
    if (parseRequestIdRef.current !== requestId) return;
    const headers = (rows[0] ?? []).map((cell) => String(cell ?? '').trim());
    const objects = rows.slice(1).map((r) => {
      const obj: Record<string, string> = {};
      headers.forEach((h, i) => {
        obj[h] = r[i] !== null && r[i] !== undefined ? String(r[i]) : '';
      });
      return obj;
    });
    setSelectedSheet(sheet);
    setParsedHeaders(headers);
    setParsedRows(objects);
    setLocalMap({});
    setAiDraftBanner(false);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    setUploadError(null);
    resetUploadState();
    if (!file) return;
    const requestId = parseRequestIdRef.current;
    const lower = file.name.toLowerCase();
    try {
      if (lower.endsWith('.csv')) {
        const text = await file.text();
        if (parseRequestIdRef.current !== requestId) return;
        const res = Papa.parse<Record<string, string>>(text, { header: true, skipEmptyLines: true });
        if (res.errors.length > 0) {
          const firstErr = res.errors[0];
          const detail = firstErr ? ` (${firstErr.code}: ${firstErr.message})` : '';
          resetUploadState();
          setUploadError(`${t('imports.errors.parseFailed')}${detail}`);
          return;
        }
        setUploadedFile(file);
        setFileName(file.name);
        setSheetNames(['CSV']);
        setSelectedSheet('CSV');
        setParsedHeaders(res.meta.fields ?? []);
        setParsedRows(res.data);
      } else if (lower.endsWith('.xlsx')) {
        const sheets = await readSheetNames(file);
        if (parseRequestIdRef.current !== requestId) return;
        const first = sheets[0] ?? 'Sheet1';
        setUploadedFile(file);
        setFileName(file.name);
        setSheetNames(sheets);
        await parseXlsxSheet(file, first, requestId);
      } else {
        setUploadError(t('imports.errors.unsupportedFormat'));
      }
    } catch {
      if (parseRequestIdRef.current !== requestId) return;
      resetUploadState();
      setUploadError(t('imports.errors.parseFailed'));
    }
  };

  const handleSheetChange = async (nextSheet: string) => {
    if (!uploadedFile) return;
    const requestId = parseRequestIdRef.current + 1;
    parseRequestIdRef.current = requestId;
    setUploadError(null);
    setSelectedSheet(nextSheet);
    setParsedHeaders([]);
    setParsedRows([]);
    setLocalMap({});
    setAiDraftBanner(false);
    try {
      await parseXlsxSheet(uploadedFile, nextSheet, requestId);
    } catch {
      if (parseRequestIdRef.current !== requestId) return;
      setParsedHeaders([]);
      setParsedRows([]);
      setLocalMap({});
      setUploadError(t('imports.errors.parseFailed'));
    }
  };

  const applyAiDraftMapping = () => {
    if (!activeBatch) return;
    const fields = TARGET_FIELDS[activeBatch.entity_type];
    const draft: Record<string, string> = { ...localMap };
    for (const f of fields) {
      const hit = activeBatch.headers.find((h) => h.toLowerCase().includes(f.split('_')[0] ?? ''));
      if (hit && !draft[f]) draft[f] = hit;
    }
    setLocalMap(draft);
    setAiDraftBanner(true);
  };

  const filteredRows = useMemo(() => {
    if (!activeBatch) return [];
    if (rowFilter === 'ALL') return activeBatch.rows;
    return activeBatch.rows.filter((r) => r.state === rowFilter && !r.excluded);
  }, [activeBatch, rowFilter]);

  const openRowReview = (row: ImportRow) => {
    setDraftValues(rowDraftValues(row, activeBatch?.entity_type ?? 'orders'));
    setReviewReason('');
    setReviewRow(row);
  };

  return (
    <div className="stack">
      <div className="page-header">
        <div className="page-title-block">
          <h1 className="page-title">{t('imports.title')}</h1>
          <p className="page-subtitle">{t('imports.subtitle')}</p>
        </div>
        <div className="page-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setStep('upload');
              resetUploadState();
              setUploadError(null);
            }}
          >
            <Upload size={14} />
            {t('imports.newImport')}
          </button>
        </div>
      </div>

      {/* Batch selector strip */}
      <div className="panel">
        <div className="toolbar">
          <div className="toolbar-group">
            <span className="fw-600 fs-sm">{t('imports.batchesList')}:</span>
            {(batchesQ.data ?? []).map((b) => (
              <button
                key={b.id}
                type="button"
                className={`btn btn-sm ${activeBatch?.id === b.id && step !== 'upload' ? 'btn-primary' : ''}`}
                onClick={() => {
                  setSelectedBatchId(b.id);
                  setLocalMap({ ...b.column_map });
                  setStep(b.status === 'MAPPING' ? 'mapping' : b.status === 'COMMITTED' ? 'commit' : 'review');
                }}
              >
                <FileSpreadsheet size={13} />
                <BidiText mono>{b.file_name}</BidiText>
                <span className="badge badge-neutral" style={{ marginInlineStart: 4 }}>{b.status}</span>
              </button>
            ))}
          </div>
          {!APP_ENV.enableAiDrafts && (
            <span className="fs-xs text-muted">{t('imports.aiDisabledHint')}</span>
          )}
        </div>
      </div>

      {/* Step Indicator */}
      <div className="stage-stepper" aria-label={t('imports.wizardAriaLabel')}>
        {(['upload', 'mapping', 'review', 'commit'] as const).map((s, idx) => (
          <button
            key={s}
            type="button"
            className={`stage-step ${step === s ? 'active' : ''}`}
            style={{ textAlign: 'start', cursor: s === 'upload' || activeBatch ? 'pointer' : 'not-allowed' }}
            onClick={() => {
              if (s === 'upload' || activeBatch) {
                if (s === 'mapping' && activeBatch) setLocalMap({ ...activeBatch.column_map });
                setStep(s);
              }
            }}
          >
            <span className="stage-step-name">
              {idx === 0
                ? t('imports.stepUpload')
                : idx === 1
                  ? t('imports.stepMapping')
                  : idx === 2
                    ? t('imports.stepReview')
                    : t('imports.stepCommit')}
            </span>
          </button>
        ))}
      </div>

      {batchesQ.isLoading && <LoadingState />}

      {/* Step 1: Upload */}
      {step === 'upload' && (
        <div className="panel">
          <div className="panel-body stack">
            {uploadError && <div className="banner banner-danger">{uploadError}</div>}
            <ErrorBanner error={createBatchMut.error} />
            <div className="form-grid">
              <div className="field">
                <label className="field-label">{t('imports.entityType')}</label>
                <select
                  className="select"
                  value={entityType}
                  onChange={(e) => setEntityType(e.target.value as ImportEntityType)}
                >
                  <option value="orders">{t('imports.entities.orders')}</option>
                  <option value="vehicles">{t('imports.entities.vehicles')}</option>
                  <option value="depots">{t('imports.entities.depots')}</option>
                </select>
              </div>
              <div className="field">
                <label className="field-label">{t('imports.templateSelect')}</label>
                <select
                  className="select"
                  value={templateId}
                  onChange={(e) => setTemplateId(e.target.value)}
                >
                  <option value="">{t('imports.noTemplate')}</option>
                  {(templatesQ.data ?? [])
                    .filter((tpl) => tpl.active && tpl.entity_type === entityType)
                    .map((tpl) => (
                      <option key={tpl.id} value={tpl.id}>
                        {tpl.name} (v{tpl.version})
                      </option>
                    ))}
                </select>
              </div>
              <div className="field form-span-full">
                <label className="field-label">{t('imports.uploadLabel')}</label>
                <input
                  type="file"
                  accept=".csv,.xlsx"
                  className="input"
                  data-testid="import-file-input"
                  onChange={handleFileChange}
                />
                <span className="field-hint">{t('imports.uploadHint')}</span>
              </div>
              {sheetNames.length > 1 && (
                <div className="field">
                  <label className="field-label" htmlFor="import-sheet-select">
                    {t('imports.sheetSelect')}
                  </label>
                  <select
                    id="import-sheet-select"
                    className="select"
                    value={selectedSheet}
                    onChange={(e) => void handleSheetChange(e.target.value)}
                  >
                    {sheetNames.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                  <span className="field-hint">{t('imports.sheetChangeResetsMap')}</span>
                </div>
              )}
            </div>

            {!uploadError && uploadedFile && fileName && parsedRows.length > 0 && (
              <div className="banner banner-ok" data-testid="import-parsed-banner">
                <CheckCircle2 size={16} />
                <div className="banner-content">
                  {t('imports.parsedBanner', {
                    file: fileName,
                    rows: parsedRows.length,
                    cols: parsedHeaders.length,
                    sheet: selectedSheet,
                  })}
                </div>
              </div>
            )}

            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn-primary"
                disabled={
                  !uploadedFile ||
                  !fileName ||
                  Boolean(uploadError) ||
                  parsedRows.length === 0 ||
                  createBatchMut.isPending
                }
                onClick={() => createBatchMut.mutate()}
                data-testid="import-next-btn"
              >
                {t('app.next')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Step 2: Column Mapping */}
      {step === 'mapping' && activeBatch && (
        <div className="panel">
          <div className="panel-header">
            <h2 className="panel-title">
              {t('imports.stepMapping')} — <BidiText mono>{activeBatch.file_name}</BidiText>
            </h2>
            {APP_ENV.enableAiDrafts && (
              <button type="button" className="btn btn-sm" onClick={applyAiDraftMapping}>
                <Sparkles size={13} />
                {t('imports.aiSuggestBtn')}
              </button>
            )}
          </div>
          <div className="panel-body stack">
            {activeBatch.mapping_template_mismatch && (
              <div className="banner banner-warn">
                <AlertTriangle size={16} style={{ flexShrink: 0 }} />
                <div className="banner-content">{t('imports.templateMismatch')}</div>
              </div>
            )}
            {aiDraftBanner && (
              <div className="banner banner-info">
                <div className="banner-content">{t('imports.aiDraftLabel')}</div>
              </div>
            )}
            <ErrorBanner error={saveMappingMut.error} />
            <table className="data-table">
              <thead>
                <tr>
                  <th>{t('imports.targetField')}</th>
                  <th>{t('imports.sourceHeader')}</th>
                </tr>
              </thead>
              <tbody>
                {TARGET_FIELDS[activeBatch.entity_type].map((field) => (
                  <tr key={field}>
                    <td><BidiText mono className="fw-600">{field}</BidiText></td>
                    <td>
                      <select
                        className="select"
                        style={{ maxWidth: 320 }}
                        value={localMap[field] ?? ''}
                        onChange={(e) => setLocalMap({ ...localMap, [field]: e.target.value })}
                      >
                        <option value="">{t('imports.unmapped')}</option>
                        {activeBatch.headers.map((h) => (
                          <option key={h} value={h}>{h}</option>
                        ))}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn-primary"
                disabled={saveMappingMut.isPending}
                onClick={() => saveMappingMut.mutate(activeBatch.id)}
              >
                {t('imports.saveMappingNext')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Step 3: Row-Level Review */}
      {step === 'review' && activeBatch && (
        <div className="panel">
          <div className="toolbar">
            <div className="toolbar-group">
              <button
                type="button"
                className={`btn btn-sm ${rowFilter === 'ALL' ? 'btn-primary' : ''}`}
                onClick={() => setRowFilter('ALL')}
              >
                {t('app.all')} ({activeBatch.rows.length})
              </button>
              <button
                type="button"
                className={`btn btn-sm ${rowFilter === 'READY' ? 'btn-primary' : ''}`}
                onClick={() => setRowFilter('READY')}
              >
                {t('imports.counts.ready')} ({activeBatch.counts.ready})
              </button>
              <button
                type="button"
                className={`btn btn-sm ${rowFilter === 'NEEDS_REVIEW' ? 'btn-primary' : ''}`}
                onClick={() => setRowFilter('NEEDS_REVIEW')}
              >
                {t('imports.counts.needsReview')} ({activeBatch.counts.needs_review})
              </button>
              <button
                type="button"
                className={`btn btn-sm ${rowFilter === 'BLOCKED' ? 'btn-primary' : ''}`}
                onClick={() => setRowFilter('BLOCKED')}
              >
                {t('imports.counts.blocked')} ({activeBatch.counts.blocked})
              </button>
              <span className="badge badge-neutral">
                {t('imports.counts.excluded')}: {activeBatch.counts.excluded}
              </span>
            </div>
            <button type="button" className="btn btn-sm btn-primary" onClick={() => setStep('commit')}>
              {t('imports.stepCommit')}
            </button>
          </div>

          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>{t('imports.table.row')}</th>
                  <th>{t('app.status')}</th>
                  <th>{t('imports.provenance')}</th>
                  <th>{t('imports.findings')}</th>
                  <th>{t('app.actions')}</th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.map((row) => (
                  <tr
                    key={row.row_number}
                    className={
                      row.excluded
                        ? ''
                        : row.state === 'BLOCKED'
                          ? 'row-blocked'
                          : row.state === 'NEEDS_REVIEW'
                            ? 'row-review'
                            : ''
                    }
                    style={row.excluded ? { opacity: 0.55 } : undefined}
                  >
                    <td><BidiText mono>#{row.row_number}</BidiText></td>
                    <td>
                      {row.excluded ? (
                        <span className="badge badge-neutral">{t('imports.excludedBadge')}</span>
                      ) : (
                        <RowStateBadge state={row.state} />
                      )}
                    </td>
                    <td className="fs-xs">
                      <BidiText mono>
                        {row.file_name} / {row.sheet} / row {row.row_number}
                      </BidiText>
                      {row.reviewed_by && (
                        <div className="text-muted">
                          {t('imports.reviewedBy', {
                            actor: row.reviewed_by,
                            reason: row.review_reason ?? '—',
                          })}
                        </div>
                      )}
                    </td>
                    <td>
                      {row.findings.length === 0 ? (
                        <span className="text-ok fs-xs">{t('imports.allFieldsValid')}</span>
                      ) : (
                        <div className="stack-sm" style={{ gap: 4 }}>
                          {row.findings.map((f, i) => (
                            <div key={i} className="fs-xs">
                              <span className={`badge ${row.state === 'BLOCKED' ? 'badge-danger' : 'badge-warn'}`}>
                                <BidiText mono>{f.code}</BidiText>
                              </span>{' '}
                              <BidiText mono>{f.column}</BidiText>: orig=<BidiText mono>"{f.original_value}"</BidiText> — {f.message}
                            </div>
                          ))}
                        </div>
                      )}
                    </td>
                    <td>
                      <button type="button" className="btn btn-sm" onClick={() => openRowReview(row)}>
                        {t('app.view')} / {t('app.edit')}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Step 4: Commit Summary */}
      {step === 'commit' && activeBatch && (
        <div className="panel">
          <div className="panel-header">
            <h2 className="panel-title">{t('imports.commitSummaryTitle')}</h2>
          </div>
          <div className="panel-body stack">
            <ErrorBanner error={commitMut.error} />
            {activeBatch.status === 'COMMITTED' && (
              <div className="banner banner-ok">
                <CheckCircle2 size={16} />
                <div className="banner-content">{t('imports.committedBanner')}</div>
              </div>
            )}
            <div className="grid-4">
              <div className="attention-card ok">
                <span className="kv-label">{t('imports.counts.ready')}</span>
                <div className="attention-count">{activeBatch.counts.ready}</div>
              </div>
              <div className="attention-card warn">
                <span className="kv-label">{t('imports.counts.needsReview')}</span>
                <div className="attention-count">{activeBatch.counts.needs_review}</div>
              </div>
              <div className="attention-card danger">
                <span className="kv-label">{t('imports.counts.blocked')}</span>
                <div className="attention-count">{activeBatch.counts.blocked}</div>
              </div>
              <div className="attention-card">
                <span className="kv-label">{t('imports.counts.excluded')}</span>
                <div className="attention-count">{activeBatch.counts.excluded}</div>
              </div>
            </div>

            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn" onClick={() => setStep('review')}>
                {t('app.back')}
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={activeBatch.status === 'COMMITTED' || activeBatch.counts.ready === 0 || commitMut.isPending}
                onClick={() => commitMut.mutate(activeBatch.id)}
              >
                {t('imports.commitBtn')} ({activeBatch.counts.ready})
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Row Correction Modal (requires explicit reason!) */}
      <Modal
        open={Boolean(reviewRow)}
        wide
        title={reviewRow ? t('imports.reviewRowTitle', { row: reviewRow.row_number }) : ''}
        onClose={() => setReviewRow(null)}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setReviewRow(null)}>
              {t('app.cancel')}
            </button>
            {reviewRow && (reviewRow.import_duplicate_candidates ??
              (reviewRow.duplicate_candidate ? [reviewRow.duplicate_candidate] : []))
              .some((candidate) => candidate.resolution === 'UNRESOLVED') && (
              <button
                type="button"
                className="btn"
                disabled={!reviewReason.trim() || !activeBatch || reviewRowMut.isPending}
                onClick={() =>
                  activeBatch &&
                  reviewRow &&
                  reviewRowMut.mutate({
                    batchId: activeBatch.id,
                    rowNumber: reviewRow.row_number,
                    action: 'CONFIRM_DISTINCT',
                  })
                }
              >
                {t('imports.confirmDistinct')}
              </button>
            )}
            <button
              type="button"
              className="btn btn-danger"
              disabled={!reviewReason.trim() || !activeBatch || reviewRowMut.isPending}
              onClick={() =>
                activeBatch &&
                reviewRow &&
                reviewRowMut.mutate({
                  batchId: activeBatch.id,
                  rowNumber: reviewRow.row_number,
                  action: 'EXCLUDE',
                })
              }
            >
              {t('imports.excludeRow')}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!reviewReason.trim() || !activeBatch || reviewRowMut.isPending}
              onClick={() =>
                activeBatch &&
                reviewRow &&
                reviewRowMut.mutate({
                  batchId: activeBatch.id,
                  rowNumber: reviewRow.row_number,
                  action: 'ACCEPT',
                })
              }
            >
              {t('imports.acceptRow')}
            </button>
          </>
        }
      >
        {reviewRow && (
          <div className="stack-sm">
            <ErrorBanner error={reviewRowMut.error} />
            <div className="fs-xs text-muted">
              <BidiText mono>{reviewRow.file_name} / {reviewRow.sheet} / row {reviewRow.row_number}</BidiText>
            </div>

            {(reviewRow.import_duplicate_candidates ??
              (reviewRow.duplicate_candidate ? [reviewRow.duplicate_candidate] : [])).map((candidate, index) => (
              <div className="banner banner-warn" key={index}>
                <AlertTriangle size={16} style={{ flexShrink: 0 }} />
                <div className="banner-content">
                  <div className="banner-title">{t('imports.duplicateCardTitle')}</div>
                  {'batch_row_number' in candidate
                    ? t('imports.duplicateBatchMatch', { batch: candidate.batch_id, row: candidate.batch_row_number,
                        basis: candidate.match_basis })
                    : t('imports.duplicateMatchBody', {
                        orderId: candidate.existing_order_id,
                        date: candidate.existing_requested_date,
                        status: candidate.existing_status,
                        basis: candidate.match_basis,
                      })}
                </div>
              </div>
            ))}
            {reviewRow.findings.some((finding) => finding.code === 'DST_REVIEW_REQUIRED') && (
              <div className="banner banner-warn">{t('imports.dstReviewHint')}</div>
            )}

            <div className="form-grid">
              {Object.entries(draftValues).map(([field, val]) => {
                const srcCol = activeBatch?.column_map[field];
                const orig = srcCol ? reviewRow.original_cells[srcCol] : undefined;
                return (
                  <div key={field} className="field">
                    <label className="field-label">
                      <BidiText mono>{field}</BidiText>
                    </label>
                    <input
                      className="input mono"
                      data-testid={`import-review-field-${field}`}
                      placeholder={
                        field === 'utc_offset'
                          ? '+02:00 / +03:00'
                          : field === 'uncapped_lateness'
                          ? 'true / false'
                          : field === 'window_type'
                            ? 'HARD / SOFT'
                            : undefined
                      }
                      value={val}
                      onChange={(e) => setDraftValues({ ...draftValues, [field]: e.target.value })}
                    />
                    {field === 'utc_offset' && <span className="field-hint">{t('imports.utcOffsetHint')}</span>}
                    {orig !== undefined && (
                      <span className="field-hint">
                        {t('imports.originalValue')}: <BidiText mono>"{orig}"</BidiText>
                      </span>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="field">
              <label className="field-label">{t('app.reason')} *</label>
              <textarea
                className="textarea"
                placeholder={t('imports.reviewReasonPlaceholder')}
                value={reviewReason}
                onChange={(e) => setReviewReason(e.target.value)}
              />
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
