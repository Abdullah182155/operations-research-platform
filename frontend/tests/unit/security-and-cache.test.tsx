import { describe, expect, it, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createPinElement, createTooltipElement } from '../../src/components/MapView';
import { createIdempotencyTracker } from '../../src/utils/idempotency';
import { AuthProvider, useAuth } from '../../src/app/AuthContext';
import { I18nProvider } from '../../src/i18n';
import * as endpoints from '../../src/api/endpoints';

describe('MapView XSS prevention (DOM APIs only)', () => {
  it('renders malicious markup in location_label and depot_reference as literal text with zero injected elements', () => {
    const payload = `<img src=x onerror="window.__xss=1">`;
    const tooltip = createTooltipElement(payload, ` (${payload})`, payload);
    const pin = createPinElement('map-pin-depot', 'D', { title: payload });

    expect(tooltip.querySelector('img')).toBeNull();
    expect(tooltip.querySelector('script')).toBeNull();
    expect(tooltip.textContent).toContain(payload);
    expect(pin.querySelector('img')).toBeNull();
    expect(pin.title).toBe(payload);
    expect((window as unknown as { __xss?: number }).__xss).toBeUndefined();
  });
});

describe('Idempotency-Key attempt tracker', () => {
  it('reuses key for identical payload retries, rotates on change, and resets after success', () => {
    const tracker = createIdempotencyTracker();
    const k1 = tracker.getKey('run', { a: 1, b: 2 });
    const k1Retry = tracker.getKey('run', { b: 2, a: 1 }); // key order independent
    expect(k1Retry).toBe(k1);

    const k2 = tracker.getKey('run', { a: 1, b: 3 });
    expect(k2).not.toBe(k1);

    tracker.reset();
    const k3 = tracker.getKey('run', { a: 1, b: 3 });
    expect(k3).not.toBe(k2);
  });
});

describe('AuthContext multi-company cache isolation', () => {
  it('clears React Query cache on login switch between two different companies and on logout', async () => {
    const qc = new QueryClient();
    qc.setQueryData(['orders'], [{ id: 'COMPANY-A-ORD-1' }]);
    qc.setQueryData(['planning-runs'], [{ id: 'COMPANY-A-RUN-1' }]);

    const loginSpy = vi.spyOn(endpoints.authApi, 'login').mockResolvedValueOnce({
      access_token: 'tok-company-b',
      token_type: 'bearer',
      me: {
        user: { id: 'usr-b', email: 'b@beta.example', full_name: 'Beta User', locale: 'en', active: true },
        company_id: 'cmp-beta-02',
        roles: ['DISPATCHER'],
      },
    });
    const companySpy = vi.spyOn(endpoints.authApi, 'currentCompany').mockResolvedValueOnce({
      id: 'cmp-beta-02',
      name: 'Beta Logistics',
      code: 'BETA',
      timezone: 'UTC',
      default_locale: 'en',
      active_dimensions: ['weight'],
      default_service_duration_seconds: 300,
      currency: null,
      objective_policy: {
        policy_id: 'p1',
        label: 'Proxy',
        cost_basis: 'distance_proxy',
        currency: null,
        default_solver_time_seconds: 10,
        note: '',
      },
      soft_window_defaults: {
        default_window_type: null,
        max_allowed_lateness_seconds: 900,
        uncapped_lateness: false,
        lateness_penalty_rate: 1,
      },
      retention: { auto_delete_enabled: false, retention_days: null, note: '' },
      ai_mode: 'disabled',
      created_at: '2026-12-01T00:00:00Z',
      updated_at: '2026-12-01T00:00:00Z',
    });
    const logoutSpy = vi.spyOn(endpoints.authApi, 'logout').mockResolvedValueOnce({ ok: true });

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={qc}>
        <I18nProvider>
          <AuthProvider>{children}</AuthProvider>
        </I18nProvider>
      </QueryClientProvider>
    );

    const { result } = renderHook(() => useAuth(), { wrapper });
    expect(qc.getQueryData(['orders'])).toBeDefined();

    await act(async () => {
      await result.current.login('b@beta.example', 'pw');
    });

    expect(qc.getQueryData(['orders'])).toBeUndefined();
    expect(qc.getQueryData(['planning-runs'])).toBeUndefined();
    expect(result.current.company?.id).toBe('cmp-beta-02');

    // Seed Company B data and ensure logout clears it too
    qc.setQueryData(['orders'], [{ id: 'COMPANY-B-ORD-1' }]);
    await act(async () => {
      await result.current.logout();
    });
    expect(qc.getQueryData(['orders'])).toBeUndefined();
    expect(result.current.me).toBeNull();

    loginSpy.mockRestore();
    companySpy.mockRestore();
    logoutSpy.mockRestore();
  });
});
