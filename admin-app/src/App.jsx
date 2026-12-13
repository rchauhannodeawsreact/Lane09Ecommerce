import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { useAuth } from './hooks/useAuth';
import Layout from './components/Layout';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Vendors from './pages/Vendors';
import Products from './pages/Products';
import Orders from './pages/Orders';
import Users from './pages/Users';
import Categories from './pages/Categories';
import Settings from './pages/Settings';
import MyStore from './pages/MyStore';
import Onboarding from './pages/Onboarding';
import Payouts from './pages/Payouts';
import Register from './pages/Register';

function Protected({ children, adminOnly = false }) {
  const { user, loading, isAdmin } = useAuth();
  if (loading) return <div className="loading">Loading…</div>;
  if (!user) return <Navigate to="/login" replace />;
  if (adminOnly && !isAdmin) return <Navigate to="/my-store" replace />;
  return children;
}

export default function App() {
  const { user, loading } = useAuth();

  if (loading) {
    return <div className="loading">Loading…</div>;
  }

  return (
    <Routes>
      <Route
        path="/login"
        element={user ? <Navigate to="/" replace /> : <Login />}
      />
      <Route
        path="/register"
        element={user ? <Navigate to="/onboarding" replace /> : <Register />}
      />
      <Route
        path="/"
        element={
          <Protected>
            <Layout />
          </Protected>
        }
      >
        <Route index element={<Dashboard />} />
        <Route
          path="vendors"
          element={
            <Protected adminOnly>
              <Vendors />
            </Protected>
          }
        />
        <Route path="products" element={<Products />} />
        <Route
          path="orders"
          element={
            <Protected adminOnly>
              <Orders />
            </Protected>
          }
        />
        <Route
          path="users"
          element={
            <Protected adminOnly>
              <Users />
            </Protected>
          }
        />
        <Route
          path="categories"
          element={
            <Protected adminOnly>
              <Categories />
            </Protected>
          }
        />
        <Route
          path="settings"
          element={
            <Protected adminOnly>
              <Settings />
            </Protected>
          }
        />
        <Route
          path="payouts"
          element={
            <Protected adminOnly>
              <Payouts />
            </Protected>
          }
        />
        <Route path="my-store" element={<MyStore />} />
        <Route path="onboarding" element={<Onboarding />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
