import React, { useEffect, useState, useCallback } from 'react';
import { adminApi } from '../api/client';
import { Badge, Empty, Toast, money } from '../components/ui';

const STATUSES = [
  'placed',
  'confirmed',
  'processing',
  'shipped',
  'delivered',
  'cancelled',
  'refunded',
];

export default function Orders() {
  const [list, setList] = useState([]);
  const [error, setError] = useState('');
  const [toast, setToast] = useState(null);

  const load = useCallback(() => {
    adminApi
      .orders()
      .then(setList)
      .catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const setStatus = async (id, status) => {
    try {
      await adminApi.patchOrder(id, { status });
      setToast({ message: 'Order updated', type: 'ok' });
      setList((prev) => prev.map((o) => (o.id === id ? { ...o, status } : o)));
    } catch (e) {
      setToast({ message: e.message, type: 'err' });
      load();
    }
  };

  if (error) return <div className="err">{error}</div>;

  return (
    <div>
      <div className="page-head">
        <h1 className="display">Orders</h1>
      </div>
      <div className="card">
        <table>
          <thead>
            <tr>
              <th>Order</th>
              <th>Customer</th>
              <th>Items</th>
              <th>Total</th>
              <th>Payment</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {list.length === 0 ? (
              <tr>
                <td colSpan={7}>
                  <Empty>No orders</Empty>
                </td>
              </tr>
            ) : (
              list.map((o) => (
                <tr key={o.id}>
                  <td className="mono">{o.id.slice(0, 10)}…</td>
                  <td>
                    {o.customerName || '—'}
                    <div className="hint">{o.customerEmail || ''}</div>
                  </td>
                  <td className="mono">{(o.items || []).length}</td>
                  <td className="mono">{money(o.total)}</td>
                  <td>{o.paymentMethod || '—'}</td>
                  <td>
                    <Badge status={o.status} />
                  </td>
                  <td>
                    <select
                      className="inline-select"
                      value={o.status}
                      onChange={(e) => setStatus(o.id, e.target.value)}
                    >
                      {STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <Toast message={toast?.message} type={toast?.type} onDone={() => setToast(null)} />
    </div>
  );
}
