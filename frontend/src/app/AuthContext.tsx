import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { authApi } from '../api/endpoints';
import { getStoredToken, setStoredToken } from '../api/client';
import type { Company, MeResponse, Role } from '../api/types';
import { useI18n } from '../i18n';

interface AuthContextValue {
  me: MeResponse | null;
  company: Company | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshCompany: () => Promise<void>;
  hasRole: (role: Role) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const { setLocale } = useI18n();
  const queryClient = useQueryClient();
  const [me, setMe] = useState<MeResponse | null>(null);
  const [company, setCompany] = useState<Company | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  const resetClientState = useCallback(async () => {
    await queryClient.cancelQueries();
    queryClient.clear();
  }, [queryClient]);

  const hydrate = useCallback(async () => {
    const token = getStoredToken();
    if (!token) {
      await resetClientState();
      setMe(null);
      setCompany(null);
      setLoading(false);
      return;
    }
    try {
      const [meRes, cmpRes] = await Promise.all([authApi.me(), authApi.currentCompany()]);
      setMe(meRes);
      setCompany(cmpRes);
    } catch {
      setStoredToken(null);
      await resetClientState();
      setMe(null);
      setCompany(null);
    } finally {
      setLoading(false);
    }
  }, [resetClientState]);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  const login = useCallback(
    async (email: string, password: string) => {
      const res = await authApi.login({ email, password });
      // Always cancel in-flight requests and clear cached data before switching identity/company.
      await resetClientState();
      setStoredToken(res.access_token);
      setMe(res.me);
      const cmp = await authApi.currentCompany();
      setCompany(cmp);
      // Apply company default locale only if user has not explicitly picked one
      try {
        if (
          !localStorage.getItem('orp.locale') &&
          (cmp.default_locale === 'ar' || cmp.default_locale === 'en')
        ) {
          setLocale(cmp.default_locale);
        }
      } catch {
        // ignore
      }
    },
    [resetClientState, setLocale]
  );

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } catch {
      // ignore
    }
    setStoredToken(null);
    await resetClientState();
    setMe(null);
    setCompany(null);
  }, [resetClientState]);

  const refreshCompany = useCallback(async () => {
    const cmp = await authApi.currentCompany();
    setCompany(cmp);
  }, []);

  const hasRole = useCallback((role: Role) => Boolean(me?.roles.includes(role)), [me]);

  return (
    <AuthContext.Provider value={{ me, company, loading, login, logout, refreshCompany, hasRole }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
