import { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  LayoutGrid,
  Package,
  FileSpreadsheet,
  Users,
  Truck,
  Route,
  ClipboardCheck,
  BarChart3,
  Settings,
  LogOut,
  Globe,
  Menu,
  X,
} from 'lucide-react';
import { useAuth } from './AuthContext';
import { useI18n } from '../i18n';
import { APP_ENV } from '../config/env';
import { BidiText } from '../components/BidiText';

export function AppShell() {
  const { me, company, logout, hasRole } = useAuth();
  const { t, locale, toggleLocale } = useI18n();
  const navigate = useNavigate();
  const [drawerOpen, setDrawerOpen] = useState(false);

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const navItems = [
    { to: '/', label: t('nav.overview'), icon: LayoutGrid, end: true },
    { to: '/orders', label: t('nav.orders'), icon: Package },
    { to: '/imports', label: t('nav.imports'), icon: FileSpreadsheet },
    { to: '/customers', label: t('nav.customers'), icon: Users },
    { to: '/fleet', label: t('nav.fleet'), icon: Truck },
    { to: '/planning', label: t('nav.planning'), icon: Route },
  ];

  const stage2Items = [
    { to: '/execution', label: t('nav.execution'), icon: ClipboardCheck },
    { to: '/reports', label: t('nav.reports'), icon: BarChart3 },
  ];

  return (
    <div className="app-shell">
      <div
        className={`rail-backdrop ${drawerOpen ? 'open' : ''}`}
        onClick={() => setDrawerOpen(false)}
        aria-hidden="true"
      />
      <aside className={`app-rail ${drawerOpen ? 'open' : ''}`} aria-label="Main navigation">
        <div className="rail-brand">
          <div className="rail-brand-mark" aria-hidden="true">ORP</div>
          <div className="rail-brand-text">
            <span className="rail-brand-name">{t('app.name')}</span>
            <span className="rail-brand-sub">{t('app.subtitle')}</span>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-icon mobile-menu-btn"
            onClick={() => setDrawerOpen(false)}
            aria-label={t('app.close')}
            style={{ marginInlineStart: 'auto', color: '#c7d3d9' }}
          >
            <X size={16} />
          </button>
        </div>

        <nav className="rail-nav">
          <div className="rail-section-label">{t('nav.operations')}</div>
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={() => setDrawerOpen(false)}
                className={({ isActive }) => `rail-link ${isActive ? 'active' : ''}`}
              >
                <span className="rail-link-inner">
                  <Icon size={16} strokeWidth={1.8} />
                  <span>{item.label}</span>
                </span>
              </NavLink>
            );
          })}

          {stage2Items.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={() => setDrawerOpen(false)}
                className={({ isActive }) => `rail-link ${isActive ? 'active' : ''}`}
                style={{ opacity: 0.78 }}
              >
                <span className="rail-link-inner">
                  <Icon size={16} strokeWidth={1.8} />
                  <span>{item.label}</span>
                </span>
                <span className="rail-link-tag">{t('app.stage2Badge')}</span>
              </NavLink>
            );
          })}

          <div className="rail-section-label" style={{ marginTop: 8 }}>
            {t('nav.configuration')}
          </div>
          <NavLink
            to="/settings"
            onClick={() => setDrawerOpen(false)}
            className={({ isActive }) => `rail-link ${isActive ? 'active' : ''}`}
          >
            <span className="rail-link-inner">
              <Settings size={16} strokeWidth={1.8} />
              <span>{t('nav.settings')}</span>
            </span>
            {!hasRole('COMPANY_ADMIN') && (
              <span className="rail-link-tag">RO</span>
            )}
          </NavLink>
        </nav>

        <div className="rail-footer">
          <div className="rail-mode-pill">
            <span className={`rail-mode-dot ${APP_ENV.apiMode === 'live' ? 'live' : ''}`} />
            <span>{APP_ENV.apiMode === 'live' ? t('app.liveMode') : t('app.mockMode')}</span>
          </div>
          <div>
            {APP_ENV.enableAiDrafts ? t('app.aiEnabled') : t('app.aiDisabled')}
          </div>
          {me && (
            <div style={{ color: '#e2ebef', fontWeight: 500, marginTop: 2 }}>
              {me.user.full_name}
            </div>
          )}
        </div>
      </aside>

      <div className="app-main">
        <header className="app-topbar">
          <div className="topbar-start">
            <button
              type="button"
              className="btn btn-icon mobile-menu-btn"
              onClick={() => setDrawerOpen(true)}
              aria-label={t('app.menu')}
            >
              <Menu size={16} />
            </button>
            <div className="topbar-company">
              <span>{company?.name ?? '—'}</span>
              {company?.code && (
                <span className="badge badge-neutral">
                  <BidiText mono>{company.code}</BidiText>
                </span>
              )}
            </div>
            <div className="topbar-meta">
              <span>
                {t('app.timezone')}: <BidiText mono>{company?.timezone ?? 'UTC'}</BidiText>
              </span>
              {me?.roles.map((r) => (
                <span key={r} className="badge badge-accent">
                  {t(`roles.${r}`)}
                </span>
              ))}
            </div>
          </div>

          <div className="topbar-end">
            <button
              type="button"
              className="btn btn-sm"
              onClick={toggleLocale}
              data-testid="locale-toggle"
              aria-label={t('app.language')}
            >
              <Globe size={14} />
              <span>{locale === 'en' ? t('app.switchToArabic') : t('app.switchToEnglish')}</span>
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={handleLogout}
              data-testid="logout-btn"
            >
              <LogOut size={14} className="flip-rtl" />
              <span>{t('app.signOut')}</span>
            </button>
          </div>
        </header>

        <main className="app-content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
