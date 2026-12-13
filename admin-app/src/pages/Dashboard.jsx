import React, { useEffect, useState } from 'react';
import { useAuth } from '../hooks/useAuth';
import { adminApi } from '../api/client';
import { Badge, Empty, Stats, money } from '../components/ui';
import { Link } from 'react-router-dom';

export default function Dashboard() {
  const { isAdmin } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isAdmin) return;
    adminApi
      .dashboard()
      .then(setData)
      .catch((e) => setError(e.message));
  }, [isAdmin]);

  if (!isAdmin) {
    return (
      <div>
        <div className="page-head">
          <h1 className="display">Dashboard</h1>
        </div>
        <Empty>
          Switch to <Link to="/my-store">My Store</Link> for vendor metrics.
        </Empty>
      </div>
    );
  }

  if (error) return <div className="err">{error}</div>;
  if (!data) return <div className="loading">Loading dashboard…</div>;

  const s = data.stats;
  const stats = [
    ['Revenue', money(s.revenue)],
    ['Platform fees', money(s.platformFees)],
    ['Orders', s.orders],
    ['Products', `${s.activeProducts} / ${s.products}`],
    ['Vendors', s.pendingVendors ? `${s.vendors} (${s.pendingVendors} pending)` : s.vendors],
    ['Customers', s.customers],
  ];

  return (
    <div>
      <div className="page-head">
        <h1 className="display">Dashboard</h1>
      </div>
      <Stats items={stats} />
      <div className="card">
        <table>
          <thead>
            <tr>
              <th>Recent orders</th>
              <th>Customer</th>
              <th>Total</th>
              <th>Status</th>
              <th>Date</th>
            </tr>
          </thead>
          <tbody>
            {(data.recentOrders || []).length === 0 ? (
              <tr>
                <td colSpan={5}>
                  <Empty>No orders yet</Empty>
                </td>
              </tr>
            ) : (
              data.recentOrders.map((o) => (
                <tr key={o.id}>
                  <td className="mono">{o.id.slice(0, 8)}…</td>
                  <td>{o.shippingAddress?.name || '—'}</td>
                  <td className="mono">{money(o.total)}</td>
                  <td>
                    <Badge status={o.status} />
                  </td>
                  <td>{new Date(o.createdAt).toLocaleDateString()}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
