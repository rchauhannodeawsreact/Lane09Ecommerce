import React, { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { vendorApi } from '../api/client';
import { Badge, Empty, Field, Modal, Stats, Toast, money } from '../components/ui';

export default function MyStore() {
  const [dash, setDash] = useState(null);
  const [products, setProducts] = useState([]);
  const [orders, setOrders] = useState([]);
  const [balance, setBalance] = useState(null);
  const [payouts, setPayouts] = useState([]);
  const [error, setError] = useState('');
  const [toast, setToast] = useState(null);
  const [reqOpen, setReqOpen] = useState(false);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [d, p, o] = await Promise.all([
        vendorApi.dashboard(),
        vendorApi.products(),
        vendorApi.orders(),
      ]);
      setDash(d);
      setProducts(p);
      setOrders(o);
      if (d.vendor?.status === 'approved') {
        try {
          const [b, po] = await Promise.all([vendorApi.balance(), vendorApi.payouts()]);
          setBalance(b);
          setPayouts(po);
        } catch {
          setBalance(null);
          setPayouts([]);
        }
      }
    } catch (e) {
      setError(e.message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const requestPayout = async () => {
    setBusy(true);
    try {
      await vendorApi.requestPayout({
        amount: amount ? Number(amount) : undefined,
        note: note || undefined,
      });
      setToast({ message: 'Payout requested', type: 'ok' });
      setReqOpen(false);
      setAmount('');
      setNote('');
      load();
    } catch (e) {
      setToast({ message: e.message, type: 'err' });
    } finally {
      setBusy(false);
    }
  };

  if (error) {
    return (
      <div>
        <div className="page-head">
          <h1 className="display">My Store</h1>
        </div>
        <Empty>
          {error}. <Link to="/onboarding">Start or continue onboarding</Link>
        </Empty>
      </div>
    );
  }

  if (!dash) return <div className="loading">Loading store…</div>;

  const s = dash.stats;
  const status = dash.vendor?.status;
  const stats = [
    ['Store', dash.vendor.storeName],
    ['Status', status],
    ['Products', `${s.activeProducts} / ${s.products}`],
    ['Sales', money(s.sales)],
    ['Commission', money(s.commission)],
    ['Your payout (all-time calc)', money(s.payout)],
  ];

  return (
    <div>
      <div className="page-head">
        <h1 className="display">My Store</h1>
      </div>

      {status && status !== 'approved' && (
        <div className="card padded" style={{ marginBottom: 18 }}>
          <strong>
            Store status: <Badge status={status} />
          </strong>
          <p className="hint" style={{ marginTop: 6 }}>
            {status === 'pending'
              ? 'Your application is under review. Product listing unlocks after approval.'
              : status === 'rejected'
                ? 'Your application was rejected. Update details and resubmit.'
                : 'Finish onboarding to submit your application for review.'}
          </p>
          <Link className="btn sm" to="/onboarding" style={{ marginTop: 10, display: 'inline-block' }}>
            {status === 'pending' ? 'View application' : 'Continue onboarding'}
          </Link>
        </div>
      )}

      <Stats items={stats} />

      {balance && (
        <>
          <div className="page-head" style={{ marginTop: 8 }}>
            <h3 className="display section-title" style={{ margin: 0 }}>
              Settlements
            </h3>
            <div className="actions">
              <button
                className="btn"
                disabled={!balance.canRequest}
                onClick={() => {
                  setAmount(String(balance.available || ''));
                  setReqOpen(true);
                }}
              >
                Request payout
              </button>
            </div>
          </div>
          <Stats
            items={[
              ['Eligible sales', money(balance.grossSales)],
              ['Commission held', money(balance.commission)],
              ['Earned', money(balance.earned)],
              ['Already paid', money(balance.paid)],
              ['Reserved', money(balance.reserved)],
              ['Available', money(balance.available)],
            ]}
          />
          <p className="hint" style={{ marginBottom: 14 }}>
            Eligible when order status is: {(balance.eligibleStatuses || []).join(', ')}. Min payout:{' '}
            {money(balance.minPayoutAmount)}.
            {balance.bank
              ? ` Bank: ${balance.bank.accountName} · ****${balance.bank.accountLast4} · ${balance.bank.ifsc}`
              : ' Add bank details in onboarding to request payouts.'}
          </p>
          <div className="card" style={{ marginBottom: 18 }}>
            <table>
              <thead>
                <tr>
                  <th>Payout</th>
                  <th>Amount</th>
                  <th>Status</th>
                  <th>Requested</th>
                  <th>Paid</th>
                </tr>
              </thead>
              <tbody>
                {payouts.length === 0 ? (
                  <tr>
                    <td colSpan={5}>
                      <Empty>No payout requests yet</Empty>
                    </td>
                  </tr>
                ) : (
                  payouts.map((p) => (
                    <tr key={p.id}>
                      <td className="mono">{p.id.slice(0, 10)}…</td>
                      <td className="mono">{money(p.amount)}</td>
                      <td>
                        <Badge status={p.status} />
                      </td>
                      <td>{p.requestedAt ? new Date(p.requestedAt).toLocaleDateString() : '—'}</td>
                      <td>{p.paidAt ? new Date(p.paidAt).toLocaleDateString() : '—'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      <h3 className="display section-title">My products</h3>
      <div className="card" style={{ marginBottom: 18 }}>
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>SKU</th>
              <th>Price</th>
              <th>Status</th>
              <th>Stock</th>
            </tr>
          </thead>
          <tbody>
            {products.length === 0 ? (
              <tr>
                <td colSpan={5}>
                  <Empty>No products</Empty>
                </td>
              </tr>
            ) : (
              products.map((p) => {
                const stock = (p.sizes || []).reduce((a, x) => a + (x.stock || 0), 0);
                return (
                  <tr key={p.id}>
                    <td>{p.name}</td>
                    <td className="mono">{p.sku || ''}</td>
                    <td className="mono">{money(p.price)}</td>
                    <td>
                      <Badge status={p.status} />
                    </td>
                    <td className="mono">{stock}</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <h3 className="display section-title">My orders</h3>
      <div className="card">
        <table>
          <thead>
            <tr>
              <th>Order</th>
              <th>Items</th>
              <th>Subtotal</th>
              <th>Commission</th>
              <th>Payout</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {orders.length === 0 ? (
              <tr>
                <td colSpan={6}>
                  <Empty>No orders yet</Empty>
                </td>
              </tr>
            ) : (
              orders.map((o) => (
                <tr key={o.id}>
                  <td className="mono">{o.id.slice(0, 10)}…</td>
                  <td className="mono">{o.items.length}</td>
                  <td className="mono">{money(o.subtotal)}</td>
                  <td className="mono">{money(o.commission)}</td>
                  <td className="mono">{money(o.vendorPayout)}</td>
                  <td>
                    <Badge status={o.status} />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <Modal open={reqOpen} onClose={() => setReqOpen(false)} title="Request payout">
        <p className="hint" style={{ marginBottom: 12 }}>
          Available: {money(balance?.available)}. Leave amount empty to request the full balance.
        </p>
        <Field label="Amount">
          <input type="number" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <Field label="Note (optional)">
          <input value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <div className="modal-actions">
          <button className="btn ghost" type="button" onClick={() => setReqOpen(false)}>
            Cancel
          </button>
          <button className="btn" type="button" disabled={busy} onClick={requestPayout}>
            {busy ? 'Submitting…' : 'Submit request'}
          </button>
        </div>
      </Modal>

      <Toast message={toast?.message} type={toast?.type} onDone={() => setToast(null)} />
    </div>
  );
}
