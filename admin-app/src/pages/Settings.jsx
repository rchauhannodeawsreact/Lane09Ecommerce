import React, { useEffect, useState } from 'react';
import { adminApi } from '../api/client';
import { Field, Toast } from '../components/ui';

export default function Settings() {
  const [form, setForm] = useState({
    platformName: '',
    defaultCommissionRate: 0.12,
    currency: 'INR',
    freeShippingThreshold: 3000,
    shippingFlatFee: 199,
    minPayoutAmount: 100,
    payoutEligibleStatuses: 'delivered',
  });
  const [error, setError] = useState('');
  const [toast, setToast] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    adminApi
      .settings()
      .then((s) =>
        setForm({
          platformName: s.platformName || '',
          defaultCommissionRate: s.defaultCommissionRate ?? 0.12,
          currency: s.currency || 'INR',
          freeShippingThreshold: s.freeShippingThreshold ?? 3000,
          shippingFlatFee: s.shippingFlatFee ?? 199,
          minPayoutAmount: s.minPayoutAmount ?? 100,
          payoutEligibleStatuses: Array.isArray(s.payoutEligibleStatuses)
            ? s.payoutEligibleStatuses.join(', ')
            : 'delivered',
        })
      )
      .catch((e) => setError(e.message));
  }, []);

  const save = async () => {
    setBusy(true);
    try {
      await adminApi.patchSettings({
        platformName: form.platformName,
        defaultCommissionRate: Number(form.defaultCommissionRate),
        currency: form.currency,
        freeShippingThreshold: Number(form.freeShippingThreshold),
        shippingFlatFee: Number(form.shippingFlatFee),
        minPayoutAmount: Number(form.minPayoutAmount),
        payoutEligibleStatuses: String(form.payoutEligibleStatuses)
          .split(',')
          .map((x) => x.trim())
          .filter(Boolean),
      });
      setToast({ message: 'Settings saved', type: 'ok' });
    } catch (e) {
      setToast({ message: e.message, type: 'err' });
    } finally {
      setBusy(false);
    }
  };

  if (error) return <div className="err">{error}</div>;

  return (
    <div>
      <div className="page-head">
        <h1 className="display">Settings</h1>
      </div>
      <div className="card padded" style={{ maxWidth: 480 }}>
        <Field label="Platform name">
          <input
            value={form.platformName}
            onChange={(e) => setForm({ ...form, platformName: e.target.value })}
          />
        </Field>
        <Field label="Default commission rate (0–1)">
          <input
            type="number"
            step="0.01"
            min="0"
            max="1"
            value={form.defaultCommissionRate}
            onChange={(e) => setForm({ ...form, defaultCommissionRate: e.target.value })}
          />
        </Field>
        <Field label="Currency">
          <input
            value={form.currency}
            onChange={(e) => setForm({ ...form, currency: e.target.value })}
          />
        </Field>
        <Field label="Free shipping threshold">
          <input
            type="number"
            value={form.freeShippingThreshold}
            onChange={(e) => setForm({ ...form, freeShippingThreshold: e.target.value })}
          />
        </Field>
        <Field label="Shipping flat fee">
          <input
            type="number"
            value={form.shippingFlatFee}
            onChange={(e) => setForm({ ...form, shippingFlatFee: e.target.value })}
          />
        </Field>
        <Field label="Minimum payout amount">
          <input
            type="number"
            value={form.minPayoutAmount}
            onChange={(e) => setForm({ ...form, minPayoutAmount: e.target.value })}
          />
        </Field>
        <Field label="Payout-eligible order statuses (comma-separated)">
          <input
            value={form.payoutEligibleStatuses}
            onChange={(e) => setForm({ ...form, payoutEligibleStatuses: e.target.value })}
            placeholder="delivered"
          />
          <div className="hint">e.g. delivered or delivered, shipped</div>
        </Field>
        <button className="btn" disabled={busy} onClick={save}>
          {busy ? 'Saving…' : 'Save settings'}
        </button>
      </div>
      <Toast message={toast?.message} type={toast?.type} onDone={() => setToast(null)} />
    </div>
  );
}
