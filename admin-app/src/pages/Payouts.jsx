import React, { useEffect, useState, useCallback } from 'react';
import { adminApi } from '../api/client';
import { Badge, Empty, Field, Modal, Stats, Toast, money } from '../components/ui';

export default function Payouts() {
  const [list, setList] = useState([]);
  const [summary, setSummary] = useState(null);
  const [vendors, setVendors] = useState([]);
  const [rxStatus, setRxStatus] = useState(null);
  const [filter, setFilter] = useState('');
  const [error, setError] = useState('');
  const [toast, setToast] = useState(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({ vendorId: '', amount: '', note: '' });
  const [busy, setBusy] = useState(false);
  const [busyId, setBusyId] = useState(null);

  const load = useCallback(async () => {
    try {
      const [payouts, sum, vends, rx] = await Promise.all([
        adminApi.payouts(filter ? { status: filter } : {}),
        adminApi.payoutsSummary(),
        adminApi.vendors('approved'),
        adminApi.razorpayxStatus().catch(() => ({ configured: false })),
      ]);
      setList(payouts);
      setSummary(sum);
      setVendors(vends);
      setRxStatus(rx);
    } catch (e) {
      setError(e.message);
    }
  }, [filter]);

  useEffect(() => {
    load();
  }, [load]);

  const setStatus = async (id, status) => {
    try {
      await adminApi.patchPayout(id, { status });
      setToast({ message: `Marked ${status}`, type: 'ok' });
      load();
    } catch (e) {
      setToast({ message: e.message, type: 'err' });
    }
  };

  const disburse = async (id) => {
    setBusyId(id);
    try {
      await adminApi.disbursePayout(id);
      setToast({ message: 'Submitted to RazorpayX', type: 'ok' });
      load();
    } catch (e) {
      setToast({ message: e.message, type: 'err' });
    } finally {
      setBusyId(null);
    }
  };

  const sync = async (id) => {
    setBusyId(id);
    try {
      await adminApi.syncPayout(id);
      setToast({ message: 'Synced from RazorpayX', type: 'ok' });
      load();
    } catch (e) {
      setToast({ message: e.message, type: 'err' });
    } finally {
      setBusyId(null);
    }
  };

  const create = async () => {
    setBusy(true);
    try {
      await adminApi.createPayout({
        vendorId: form.vendorId,
        amount: form.amount ? Number(form.amount) : undefined,
        note: form.note || undefined,
        status: 'paid',
      });
      setToast({ message: 'Payout recorded as paid (manual)', type: 'ok' });
      setCreateOpen(false);
      setForm({ vendorId: '', amount: '', note: '' });
      load();
    } catch (e) {
      setToast({ message: e.message, type: 'err' });
    } finally {
      setBusy(false);
    }
  };

  if (error) return <div className="err">{error}</div>;

  const stats = summary
    ? [
        ['Available (all vendors)', money(summary.totalAvailable)],
        ['In flight', money(summary.totalRequested)],
        ['Total paid', money(summary.totalPaid)],
        ['Requests', summary.count],
      ]
    : [];

  return (
    <div>
      <div className="page-head">
        <h1 className="display">Payouts</h1>
        <div className="actions">
          <select
            className="inline-select"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            <option value="">All statuses</option>
            {['requested', 'approved', 'processing', 'paid', 'rejected', 'failed'].map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <button className="btn" onClick={() => setCreateOpen(true)}>
            + Record manual payout
          </button>
        </div>
      </div>

      {rxStatus && (
        <div className="card padded" style={{ marginBottom: 16 }}>
          <strong>RazorpayX</strong>
          <span className="hint" style={{ marginLeft: 10 }}>
            {rxStatus.configured
              ? 'Configured — use “Send via RazorpayX” on approved requests. Status updates arrive via webhook.'
              : 'Not configured. Set RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, and RAZORPAYX_ACCOUNT_NUMBER in .env'}
          </span>
          {rxStatus.configured && (
            <span className="hint" style={{ display: 'block', marginTop: 6 }}>
              Webhook: POST /api/payouts/razorpayx/webhook · secret{' '}
              {rxStatus.webhookSecretConfigured ? 'set' : 'missing'}
            </span>
          )}
        </div>
      )}

      {stats.length > 0 && <Stats items={stats} />}

      <div className="card">
        <table>
          <thead>
            <tr>
              <th>Vendor</th>
              <th>Amount</th>
              <th>Status</th>
              <th>Method</th>
              <th>Bank / UTR</th>
              <th>Requested</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {list.length === 0 ? (
              <tr>
                <td colSpan={7}>
                  <Empty>No payouts yet</Empty>
                </td>
              </tr>
            ) : (
              list.map((p) => (
                <tr key={p.id}>
                  <td>
                    <strong>{p.vendorName || p.vendorId.slice(0, 8)}</strong>
                    <div className="hint mono">{p.id.slice(0, 8)}…</div>
                  </td>
                  <td className="mono">{money(p.amount)}</td>
                  <td>
                    <Badge status={p.status} />
                    {p.razorpayStatus && (
                      <div className="hint">rx: {p.razorpayStatus}</div>
                    )}
                  </td>
                  <td className="mono">{p.method || 'manual'}</td>
                  <td className="hint">
                    {p.bankSnapshot
                      ? `${p.bankSnapshot.accountName || '—'} · ****${p.bankSnapshot.accountLast4 || ''} · ${p.bankSnapshot.ifsc || ''}`
                      : '—'}
                    {p.utr && <div className="mono">UTR {p.utr}</div>}
                    {p.failureReason && <div className="err">{p.failureReason}</div>}
                  </td>
                  <td className="mono" style={{ fontSize: 12 }}>
                    {p.requestedAt ? new Date(p.requestedAt).toLocaleDateString() : '—'}
                  </td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    {p.status === 'requested' && (
                      <>
                        <button className="btn ok sm" onClick={() => setStatus(p.id, 'approved')}>
                          Approve
                        </button>{' '}
                        <button className="btn bad sm" onClick={() => setStatus(p.id, 'rejected')}>
                          Reject
                        </button>{' '}
                      </>
                    )}
                    {(p.status === 'approved' || p.status === 'requested') && (
                      <button
                        className="btn sm"
                        disabled={busyId === p.id || (rxStatus && !rxStatus.configured)}
                        onClick={() => disburse(p.id)}
                        title="Create RazorpayX payout"
                      >
                        {busyId === p.id ? '…' : 'Send via RazorpayX'}
                      </button>
                    )}{' '}
                    {p.razorpayPayoutId && p.status === 'processing' && (
                      <button
                        className="btn ghost sm"
                        disabled={busyId === p.id}
                        onClick={() => sync(p.id)}
                      >
                        Sync
                      </button>
                    )}{' '}
                    {(p.status === 'approved' || p.status === 'processing' || p.status === 'requested') &&
                      p.method !== 'razorpayx' && (
                        <button className="btn ghost sm" onClick={() => setStatus(p.id, 'paid')}>
                          Mark paid
                        </button>
                      )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Record manual payout">
        <p className="hint" style={{ marginBottom: 12 }}>
          Use this when you already paid outside RazorpayX. For automated bank transfer, approve a
          request and click <strong>Send via RazorpayX</strong>.
        </p>
        <Field label="Vendor">
          <select
            value={form.vendorId}
            onChange={(e) => setForm({ ...form, vendorId: e.target.value })}
          >
            <option value="">Select vendor…</option>
            {vendors.map((v) => (
              <option key={v.id} value={v.id}>
                {v.storeName}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Amount (optional — full available if empty)">
          <input
            type="number"
            value={form.amount}
            onChange={(e) => setForm({ ...form, amount: e.target.value })}
          />
        </Field>
        <Field label="Note">
          <input
            value={form.note}
            onChange={(e) => setForm({ ...form, note: e.target.value })}
          />
        </Field>
        <div className="modal-actions">
          <button className="btn ghost" type="button" onClick={() => setCreateOpen(false)}>
            Cancel
          </button>
          <button className="btn" type="button" disabled={busy || !form.vendorId} onClick={create}>
            {busy ? 'Saving…' : 'Mark paid'}
          </button>
        </div>
      </Modal>

      <Toast message={toast?.message} type={toast?.type} onDone={() => setToast(null)} />
    </div>
  );
}
