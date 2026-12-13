import React from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';

const ADMIN_LINKS = [
  { to: '/', label: 'Dashboard', end: true },
  { to: '/vendors', label: 'Vendors' },
  { to: '/products', label: 'Products' },
  { to: '/orders', label: 'Orders' },
  { to: '/users', label: 'Users' },
  { to: '/categories', label: 'Categories' },
  { to: '/settings', label: 'Settings' },
  { to: '/payouts', label: 'Payouts' },
];

export default function Layout() {
  const { user, logout, isAdmin } = useAuth();

  const links = isAdmin
    ? [...ADMIN_LINKS, { to: '/my-store', label: 'My Store' }, { to: '/onboarding', label: 'Onboarding' }]
    : [
        { to: '/', label: 'Dashboard', end: true },
        { to: '/onboarding', label: 'Onboarding' },
        { to: '/my-store', label: 'My Store' },
        { to: '/products', label: 'Products' },
      ];

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="sidebar-brand">
          <div className="display mark">LANE NINE</div>
          <div className="sub">CONTROL PANEL</div>
        </div>
        <nav>
          {links.map((l) => (
            <NavLink
              key={l.to}
              to={l.to}
              end={l.end}
              className={({ isActive }) => (isActive ? 'active' : '')}
            >
              {l.label}
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-foot">
          <strong>{user?.name || '—'}</strong>
          <span>{user?.role}</span>
          <button className="btn ghost sm" style={{ marginTop: 10 }} onClick={logout}>
            Log out
          </button>
          <div style={{ marginTop: 10 }}>
            <a href="/" style={{ color: 'var(--chalk-dim)', fontSize: 12 }}>
              ← Storefront
            </a>
          </div>
        </div>
      </aside>
      <main className="main">
        <Outlet />
      </main>
    </div>
  );
}
