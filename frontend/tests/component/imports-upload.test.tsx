import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { I18nProvider } from '../../src/i18n';
import { ToastProvider } from '../../src/components/Toast';
import { ImportsPage } from '../../src/features/orders/ImportsPage';
import { apiRequest, setStoredToken } from '../../src/api/client';
import { resetMockDb } from '../../src/api/mock/server';
import type { ImportBatch, LoginResponse } from '../../src/api/types';

function renderImportsPage() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <I18nProvider>
        <ToastProvider>
          <ImportsPage />
        </ToastProvider>
      </I18nProvider>
    </QueryClientProvider>
  );
}

function makeFileWithText(name: string, type: string, content: string): File {
  const file = new File([content], name, { type });
  Object.defineProperty(file, 'text', {
    value: async () => content,
  });
  return file;
}

describe('ImportsPage upload state hygiene', () => {
  beforeEach(async () => {
    resetMockDb();
    const res = await apiRequest<LoginResponse>('POST', '/api/v1/auth/login', {
      body: { email: 'admin.dispatch@nilefreight.example', password: 'orp-demo-password' },
    });
    setStoredToken(res.access_token);
  });

  it('clears previous parsed rows and disables Next when a subsequent file is unsupported or fails parsing', async () => {
    renderImportsPage();

    // Enter Step 1 (Upload)
    fireEvent.click(await screen.findByRole('button', { name: /New import/i }));
    const fileInput = await screen.findByTestId('import-file-input');
    const nextBtn = screen.getByTestId('import-next-btn');
    expect(nextBtn).toBeDisabled();

    // 1. Valid CSV parses cleanly and enables Next
    const validCsv = makeFileWithText(
      'orders_valid.csv',
      'text/csv',
      'external_reference,weight_kg,window_type\nEXT-1,120,HARD\n'
    );
    fireEvent.change(fileInput, { target: { files: [validCsv] } });

    await waitFor(() => {
      expect(screen.getByTestId('import-parsed-banner')).toBeInTheDocument();
      expect(nextBtn).toBeEnabled();
    });

    // 2. Selecting an unsupported file clears prior parsed state and disables Next
    const badTxt = makeFileWithText('notes.txt', 'text/plain', 'not a spreadsheet');
    fireEvent.change(fileInput, { target: { files: [badTxt] } });

    await waitFor(() => {
      expect(screen.queryByTestId('import-parsed-banner')).not.toBeInTheDocument();
      expect(nextBtn).toBeDisabled();
      expect(screen.getByText(/Only CSV and XLSX files are supported/i)).toBeInTheDocument();
    });

    // 3. Re-upload valid CSV, then select a corrupt .xlsx — prior rows must clear and Next stay disabled
    fireEvent.change(fileInput, { target: { files: [validCsv] } });
    await waitFor(() => {
      expect(screen.getByTestId('import-parsed-banner')).toBeInTheDocument();
      expect(nextBtn).toBeEnabled();
    });

    const corruptXlsx = new File(['not-a-zip-xlsx'], 'corrupt.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    fireEvent.change(fileInput, { target: { files: [corruptXlsx] } });

    await waitFor(() => {
      expect(screen.queryByTestId('import-parsed-banner')).not.toBeInTheDocument();
      expect(nextBtn).toBeDisabled();
      expect(screen.getByText(/Could not parse/i)).toBeInTheDocument();
    });

    // 4. CSV with partial/quoting parse error (non-empty rows + errors) must be rejected and keep Next disabled
    fireEvent.change(fileInput, { target: { files: [validCsv] } });
    await waitFor(() => {
      expect(screen.getByTestId('import-parsed-banner')).toBeInTheDocument();
      expect(nextBtn).toBeEnabled();
    });

    const malformedCsv = makeFileWithText('broken_quotes.csv', 'text/csv', 'a,b\nx,"unterminated');
    fireEvent.change(fileInput, { target: { files: [malformedCsv] } });
    await waitFor(() => {
      expect(screen.queryByTestId('import-parsed-banner')).not.toBeInTheDocument();
      expect(nextBtn).toBeDisabled();
      expect(screen.getByText(/MissingQuotes|Could not parse/i)).toBeInTheDocument();
    });
  });

  it('ignores stale async CSV parse results after a newer file is selected', async () => {
    renderImportsPage();
    fireEvent.click(await screen.findByRole('button', { name: /New import/i }));
    const fileInput = await screen.findByTestId('import-file-input');
    const nextBtn = screen.getByTestId('import-next-btn');

    let resolveSlow!: (text: string) => void;
    const slowCsv = new File(['placeholder'], 'slow_stale.csv', { type: 'text/csv' });
    Object.defineProperty(slowCsv, 'text', {
      value: () =>
        new Promise<string>((resolve) => {
          resolveSlow = resolve;
        }),
    });

    const fastCsv = makeFileWithText(
      'fast_current.csv',
      'text/csv',
      'external_reference,weight_kg,window_type\nFAST-1,90,HARD\n'
    );

    fireEvent.change(fileInput, { target: { files: [slowCsv] } });
    fireEvent.change(fileInput, { target: { files: [fastCsv] } });

    await waitFor(() => {
      expect(screen.getByTestId('import-parsed-banner')).toHaveTextContent('fast_current.csv');
      expect(nextBtn).toBeEnabled();
    });

    // Resolving the stale upload must NOT overwrite the current parsed file
    resolveSlow('external_reference,weight_kg,window_type\nSTALE-1,500,HARD\n');
    await new Promise((r) => setTimeout(r, 50));

    expect(screen.getByTestId('import-parsed-banner')).toHaveTextContent('fast_current.csv');
    expect(screen.getByTestId('import-parsed-banner')).not.toHaveTextContent('slow_stale.csv');
  });

  it('exposes SOFT time-window parameter fields in row review even when omitted from the source file', async () => {
    renderImportsPage();
    // Wait for imp-01 row 3 (NEEDS_REVIEW, missing SOFT fields in accepted_values) and open row editor
    const rowButtons = await screen.findAllByRole('button', { name: /View \/ Edit/i });
    expect(rowButtons.length).toBeGreaterThanOrEqual(2);
    fireEvent.click(rowButtons[1]!);

    const maxLateInput = await screen.findByTestId('import-review-field-max_allowed_lateness_seconds');
    const uncappedInput = screen.getByTestId('import-review-field-uncapped_lateness');
    const penaltyInput = screen.getByTestId('import-review-field-lateness_penalty_rate');
    expect(maxLateInput).toBeInTheDocument();
    expect(uncappedInput).toBeInTheDocument();
    expect(penaltyInput).toBeInTheDocument();

    fireEvent.change(screen.getByTestId('import-review-field-weight_kg'), { target: { value: '150' } });
    fireEvent.change(screen.getByTestId('import-review-field-window_type'), { target: { value: 'SOFT' } });
    fireEvent.change(maxLateInput, { target: { value: '1800' } });
    fireEvent.change(uncappedInput, { target: { value: 'false' } });
    fireEvent.change(penaltyInput, { target: { value: '4' } });
    fireEvent.change(screen.getByPlaceholderText(/State reason for correction/i), {
      target: { value: 'Confirmed canonical kg and explicit SOFT parameters' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Save & mark ready/i }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      // imp-01 starts with 1 READY row; after accepting row 3 it must have 2 READY rows
      expect(screen.getByRole('button', { name: /Ready \(2\)/i })).toBeInTheDocument();
    });
  });

  async function mapReviewRows(rows: Array<Record<string, string>>) {
    const base = {
      external_reference: 'UI-IMPORT-A', customer_reference: 'CUST-101',
      location_label: 'Heliopolis Branch', depot_reference: 'DEP-CAI-N',
      requested_date: '2026-12-29', weight_kg: '120', volume_m3: '1',
      window_earliest_local: '2026-12-29T09:00', window_latest_local: '2026-12-29T12:00',
      window_type: 'HARD',
    };
    const headers = Object.keys(base);
    const batch = await apiRequest<ImportBatch>('POST', '/api/v1/imports', {
      body: { entity_type: 'orders', file_name: 'ui-review.csv', sheet_names: ['CSV'],
        selected_sheet: 'CSV', headers, raw_rows: rows.map((row) => ({ ...base, ...row })) },
    });
    return apiRequest<ImportBatch>('PATCH', '/api/v1/imports/' + batch.id + '/mapping', {
      body: { column_map: Object.fromEntries(headers.map((key) => [key, key])) },
    });
  }

  it('exposes offset entry and keeps DST feedback visible until corrected', async () => {
    await mapReviewRows([{ window_earliest_local: '2026-10-29T22:00',
      window_latest_local: '2026-10-29T23:30' }]);
    renderImportsPage();
    fireEvent.click((await screen.findAllByRole('button', { name: /View \/ Edit/i }))[0]!);
    const offset = await screen.findByTestId('import-review-field-utc_offset');
    expect(offset).toHaveAttribute('placeholder', '+02:00 / +03:00');
    expect(screen.getByText(/Correct nonexistent local times/i)).toBeInTheDocument();
    fireEvent.change(offset, { target: { value: '+05:00' } });
    fireEvent.change(screen.getByPlaceholderText(/State reason for correction/i), {
      target: { value: 'Reviewed timezone' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save & mark ready/i }));
    await screen.findByText(/Row review recorded with provenance/i);
    expect(screen.getByText(/Correct nonexistent local times/i)).toBeInTheDocument();
    fireEvent.change(screen.getByTestId('import-review-field-utc_offset'), { target: { value: '+03:00' } });
    fireEvent.click(screen.getByRole('button', { name: /Save & mark ready/i }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('shows batch row provenance and explicit duplicate actions', async () => {
    const batch = await mapReviewRows([{}, {}]);
    renderImportsPage();
    fireEvent.click((await screen.findAllByRole('button', { name: /View \/ Edit/i }))[0]!);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(new RegExp('Matches import ' + batch.id + ', row 3'))).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Confirm distinct/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Exclude row/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Save & mark ready/i })).toBeInTheDocument();
  });

});
