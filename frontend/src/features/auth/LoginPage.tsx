import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Globe, ShieldCheck, CheckCircle2, GitCompare } from 'lucide-react';
import { useAuth } from '../../app/AuthContext';
import { useI18n } from '../../i18n';
import { APP_ENV } from '../../config/env';
import { ErrorBanner } from '../../components/Overlays';
import { BidiText } from '../../components/BidiText';

export function LoginPage() {
  const { login } = useAuth();
  const { t, locale, toggleLocale } = useI18n();
  const navigate = useNavigate();

  const isMock = APP_ENV.apiMode === 'mock';
  const [email, setEmail] = useState(isMock ? 'admin.dispatch@nilefreight.example' : '');
  const [password, setPassword] = useState(isMock ? 'orp-demo-password' : '');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await login(email, password);
      navigate('/', { replace: true });
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const quickFill = (addr: string) => {
    setEmail(addr);
    setPassword('orp-demo-password');
    setError(null);
  };

  return (
    <div className="auth-page">
      <div className="auth-brand-side">
        <div>
          <div className="row" style={{ gap: 10 }}>
            <div className="rail-brand-mark">ORP</div>
            <div>
              <div style={{ color: '#f4f7f8', fontWeight: 600, fontSize: 15 }}>{t('app.name')}</div>
              <div style={{ color: '#8ba2ad', fontSize: 12 }}>{t('app.subtitle')}</div>
            </div>
          </div>

          <h1
            style={{
              color: '#ffffff',
              fontSize: 28,
              fontWeight: 600,
              lineHeight: 1.25,
              marginTop: 56,
              marginBottom: 14,
              maxWidth: 480,
            }}
          >
            {t('auth.brandHeadline')}
          </h1>
          <p style={{ color: '#a8bbc4', fontSize: 14, maxWidth: 480, lineHeight: 1.6 }}>
            {t('auth.brandDesc')}
          </p>

          <div className="stack-sm" style={{ marginTop: 32, maxWidth: 460 }}>
            <div className="row" style={{ color: '#c7d3d9', fontSize: 13, flexWrap: 'nowrap' }}>
              <ShieldCheck size={16} color="#2ca8ac" style={{ flexShrink: 0 }} />
              <span>{t('auth.bulletVerifier')}</span>
            </div>
            <div className="row" style={{ color: '#c7d3d9', fontSize: 13, flexWrap: 'nowrap' }}>
              <CheckCircle2 size={16} color="#2ca8ac" style={{ flexShrink: 0 }} />
              <span>{t('auth.bulletApproval')}</span>
            </div>
            <div className="row" style={{ color: '#c7d3d9', fontSize: 13, flexWrap: 'nowrap' }}>
              <GitCompare size={16} color="#2ca8ac" style={{ flexShrink: 0 }} />
              <span>{t('auth.bulletScenarios')}</span>
            </div>
          </div>
        </div>

        <div className="fs-xs" style={{ color: '#7f949f' }}>
          <BidiText mono>
            {APP_ENV.apiMode === 'live' ? `LIVE · ${APP_ENV.apiBaseUrl}` : 'MOCK CONTRACT LAYER'}
          </BidiText>{' '}
          · © OpenStreetMap contributors (ODbL)
        </div>
      </div>

      <div className="auth-form-side">
        <div className="auth-card stack">
          <div className="row-between" style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}>
            <div style={{ minWidth: 0 }}>
              <h2 style={{ margin: 0, fontSize: 18, fontWeight: 600 }}>{t('auth.title')}</h2>
              <p className="text-secondary fs-sm" style={{ margin: '4px 0 0' }}>
                {t('auth.subtitle')}
              </p>
            </div>
            <button type="button" className="btn btn-sm" style={{ flexShrink: 0 }} onClick={toggleLocale}>
              <Globe size={13} />
              {locale === 'en' ? t('app.switchToArabic') : t('app.switchToEnglish')}
            </button>
          </div>

          <ErrorBanner error={error} />

          <form className="stack-sm" onSubmit={handleSubmit}>
            <div className="field">
              <label htmlFor="login-email" className="field-label">
                {t('auth.email')}
              </label>
              <input
                id="login-email"
                type="email"
                className="input"
                dir="ltr"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="username"
              />
            </div>

            <div className="field">
              <label htmlFor="login-password" className="field-label">
                {t('auth.password')}
              </label>
              <input
                id="login-password"
                type="password"
                className="input"
                dir="ltr"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                autoComplete="current-password"
              />
            </div>

            <button
              type="submit"
              className="btn btn-primary"
              disabled={submitting}
              data-testid="login-submit"
              style={{ marginTop: 6, width: '100%' }}
            >
              {submitting ? t('auth.signingIn') : t('auth.signIn')}
            </button>
          </form>

          <p className="fs-xs text-muted" style={{ margin: 0 }}>
            {t('auth.tenantNotice')}
          </p>

          {APP_ENV.apiMode === 'mock' && (
            <div
              style={{
                borderTop: '1px solid var(--color-border)',
                paddingTop: 12,
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              <div className="fs-xs fw-600 text-secondary">{t('auth.demoHintTitle')}</div>
              <button
                type="button"
                className="btn btn-sm"
                style={{ justifyContent: 'space-between' }}
                onClick={() => quickFill('admin.dispatch@nilefreight.example')}
              >
                <span>{t('auth.demoDual')}</span>
                <BidiText mono className="fs-xs text-muted">admin.dispatch@</BidiText>
              </button>
              <button
                type="button"
                className="btn btn-sm"
                style={{ justifyContent: 'space-between' }}
                onClick={() => quickFill('dispatcher@nilefreight.example')}
              >
                <span>{t('auth.demoDispatcher')}</span>
                <BidiText mono className="fs-xs text-muted">dispatcher@</BidiText>
              </button>
              <button
                type="button"
                className="btn btn-sm"
                style={{ justifyContent: 'space-between' }}
                onClick={() => quickFill('admin@nilefreight.example')}
              >
                <span>{t('auth.demoAdmin')}</span>
                <BidiText mono className="fs-xs text-muted">admin@</BidiText>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
