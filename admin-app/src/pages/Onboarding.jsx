import React, { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { vendorApi } from '../api/client';
import { Badge, Field, Toast } from '../components/ui';

const STEPS = [
  { id: 'store', label: 'Store' },
  { id: 'business', label: 'Business' },
  { id: 'payout', label: 'Payout' },
  { id: 'review', label: 'Review' },
];

const BUSINESS_TYPES = [
  { value: 'individual', label: 'Individual / Sole proprietor' },
  { value: 'brand', label: 'Brand' },
  { value: 'company', label: 'Private limited / LLP' },
  { value: 'reseller', label: 'Reseller' },
];

const CATEGORY_OPTIONS = ['Footwear', 'Tops', 'Bottoms', 'Accessories', 'Outerwear', 'Equipment'];

const emptyAddress = {
  line1: '',
  line2: '',
  city: '',
  state: '',
  pincode: '',
  country: 'IN',
};

export default function Onboarding() {
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [step, setStep] = useState('store');
  const [form, setForm] = useState({});
  const [error, setError] = useState('');
  const [toast, setToast] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const d = await vendorApi.onboarding();
      setData(d);
      setForm({
        storeName: d.storeName || '',
        slug: d.slug || '',
        description: d.description || '',
        contactPhone: d.contactPhone || '',
        businessType: d.businessType || 'individual',
        address: { ...emptyAddress, ...(d.address || {}) },
        categories: d.categories || [],
        bank: {
          accountName: d.bank?.accountName || '',
          accountNumber: '',
          accountLast4: d.bank?.accountLast4 || '',
          ifsc: d.bank?.ifsc || '',
        },
      });
      if (d.status === 'approved') {
        setStep('review');
      } else if (d.status === 'pending') {
        setStep('review');
      } else if (d.onboardingStep && d.onboardingStep !== 'account') {
        setStep(d.onboardingStep === 'complete' ? 'review' : d.onboardingStep);
      }
    } catch (e) {
      setError(e.message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const saveStep = async (nextStep) => {
    setBusy(true);
    setError('');
    try {
      const body = {
        storeName: form.storeName,
        slug: form.slug,
        description: form.description,
        contactPhone: form.contactPhone,
        businessType: form.businessType,
        address: form.address,
        categories: form.categories,
        bank: {
          accountName: form.bank.accountName,
          ifsc: form.bank.ifsc,
          accountNumber: form.bank.accountNumber || undefined,
          accountLast4: form.bank.accountLast4 || undefined,
        },
        onboardingStep: nextStep || step,
      };
      const updated = await vendorApi.saveOnboarding(body);
      setData(updated);
      if (nextStep) setStep(nextStep);
      setToast({ message: 'Saved', type: 'ok' });
      return updated;
    } catch (e) {
      setToast({ message: e.message, type: 'err' });
      throw e;
    } finally {
      setBusy(false);
    }
  };

  const submit = async () => {
    setBusy(true);
    try {
      await saveStep('review');
      const result = await vendorApi.submitOnboarding();
      setData(result);
      setStep('review');
      setToast({ message: result.message || 'Submitted for review', type: 'ok' });
    } catch (e) {
      const missing = e.data?.missing;
      setToast({
        message: missing?.length
          ? `Missing: ${missing.join(', ')}`
          : e.message,
        type: 'err',
      });
    } finally {
      setBusy(false);
    }
  };

  const toggleCategory = (cat) => {
    setForm((f) => {
      const has = f.categories.includes(cat);
      return {
        ...f,
        categories: has ? f.categories.filter((c) => c !== cat) : [...f.categories, cat],
      };
    });
  };

  if (error && !data) {
    return (
      <div>
        <div className="page-head">
          <h1 className="display">Onboarding</h1>
        </div>
        <div className="err">{error}</div>
      </div>
    );
  }

  if (!data) return <div className="loading">Loading onboarding…</div>;

  const locked = data.status === 'approved' || data.status === 'pending';
  const stepIndex = STEPS.findIndex((s) => s.id === step);

  return (
    <div>
      <div className="page-head">
        <h1 className="display">Vendor onboarding</h1>
        <Badge status={data.status} />
      </div>

      {data.status === 'rejected' && (
        <div
          className="card padded"
          style={{ marginBottom: 18, borderColor: 'var(--bad)' }}
        >
          <strong>Application rejected</strong>
          <p className="hint" style={{ marginTop: 6 }}>
            {data.rejectionReason || 'Please update your details and resubmit.'}
          </p>
        </div>
      )}

      {data.status === 'pending' && (
        <div
          className="card padded"
          style={{ marginBottom: 18, borderColor: 'var(--warn)' }}
        >
          <strong>Under review</strong>
          <p className="hint" style={{ marginTop: 6 }}>
            Submitted {data.submittedAt ? new Date(data.submittedAt).toLocaleString() : '—'}.
            You will be able to list products once approved.
          </p>
        </div>
      )}

      {data.status === 'approved' && (
        <div
          className="card padded"
          style={{ marginBottom: 18, borderColor: 'var(--ok)' }}
        >
          <strong>You are approved</strong>
          <p className="hint" style={{ marginTop: 6 }}>
            Store is live. Manage products from the Products page or My Store.
          </p>
          <button className="btn sm" style={{ marginTop: 10 }} onClick={() => navigate('/my-store')}>
            Go to My Store
          </button>
        </div>
      )}

      {/* Stepper */}
      <div className="stepper" style={{ display: 'flex', gap: 8, marginBottom: 22, flexWrap: 'wrap' }}>
        {STEPS.map((s, i) => (
          <button
            key={s.id}
            type="button"
            className={`btn sm ${step === s.id ? '' : 'ghost'}`}
            disabled={locked && s.id !== 'review'}
            onClick={() => !locked && setStep(s.id)}
          >
            {i + 1}. {s.label}
          </button>
        ))}
      </div>

      <div className="card padded" style={{ maxWidth: 560 }}>
        {step === 'store' && (
          <>
            <Field label="Store name">
              <input
                value={form.storeName}
                disabled={locked}
                onChange={(e) => setForm({ ...form, storeName: e.target.value })}
              />
            </Field>
            <Field label="Store URL slug">
              <input
                value={form.slug}
                disabled={locked}
                onChange={(e) => setForm({ ...form, slug: e.target.value })}
              />
              <div className="hint">lanenine.com/v/{form.slug || 'your-store'}</div>
            </Field>
            <Field label="Description">
              <textarea
                value={form.description}
                disabled={locked}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
              />
            </Field>
            <Field label="Contact phone">
              <input
                value={form.contactPhone}
                disabled={locked}
                onChange={(e) => setForm({ ...form, contactPhone: e.target.value })}
              />
            </Field>
          </>
        )}

        {step === 'business' && (
          <>
            <Field label="Business type">
              <select
                value={form.businessType}
                disabled={locked}
                onChange={(e) => setForm({ ...form, businessType: e.target.value })}
              >
                {BUSINESS_TYPES.map((b) => (
                  <option key={b.value} value={b.value}>
                    {b.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Address line 1">
              <input
                value={form.address.line1}
                disabled={locked}
                onChange={(e) =>
                  setForm({ ...form, address: { ...form.address, line1: e.target.value } })
                }
              />
            </Field>
            <Field label="Address line 2">
              <input
                value={form.address.line2}
                disabled={locked}
                onChange={(e) =>
                  setForm({ ...form, address: { ...form.address, line2: e.target.value } })
                }
              />
            </Field>
            <div className="row2">
              <Field label="City">
                <input
                  value={form.address.city}
                  disabled={locked}
                  onChange={(e) =>
                    setForm({ ...form, address: { ...form.address, city: e.target.value } })
                  }
                />
              </Field>
              <Field label="State">
                <input
                  value={form.address.state}
                  disabled={locked}
                  onChange={(e) =>
                    setForm({ ...form, address: { ...form.address, state: e.target.value } })
                  }
                />
              </Field>
            </div>
            <div className="row2">
              <Field label="PIN code">
                <input
                  value={form.address.pincode}
                  disabled={locked}
                  onChange={(e) =>
                    setForm({ ...form, address: { ...form.address, pincode: e.target.value } })
                  }
                />
              </Field>
              <Field label="Country">
                <input
                  value={form.address.country}
                  disabled={locked}
                  onChange={(e) =>
                    setForm({ ...form, address: { ...form.address, country: e.target.value } })
                  }
                />
              </Field>
            </div>
            <Field label="Categories you sell">
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {CATEGORY_OPTIONS.map((c) => {
                  const on = form.categories.includes(c);
                  return (
                    <button
                      key={c}
                      type="button"
                      className={`btn sm ${on ? '' : 'ghost'}`}
                      disabled={locked}
                      onClick={() => toggleCategory(c)}
                    >
                      {c}
                    </button>
                  );
                })}
              </div>
            </Field>
          </>
        )}

        {step === 'payout' && (
          <>
            <p className="hint" style={{ marginBottom: 12 }}>
              Used for settlement after commission. Account number is stored as last 4 digits only
              in this demo.
            </p>
            <Field label="Account holder name">
              <input
                value={form.bank.accountName}
                disabled={locked}
                onChange={(e) =>
                  setForm({ ...form, bank: { ...form.bank, accountName: e.target.value } })
                }
              />
            </Field>
            <Field label="Account number">
              <input
                value={form.bank.accountNumber}
                disabled={locked}
                placeholder={
                  form.bank.accountLast4 ? `•••• ${form.bank.accountLast4}` : 'Enter account number'
                }
                onChange={(e) =>
                  setForm({ ...form, bank: { ...form.bank, accountNumber: e.target.value } })
                }
              />
            </Field>
            <Field label="IFSC">
              <input
                value={form.bank.ifsc}
                disabled={locked}
                onChange={(e) =>
                  setForm({ ...form, bank: { ...form.bank, ifsc: e.target.value.toUpperCase() } })
                }
              />
            </Field>
          </>
        )}

        {step === 'review' && (
          <>
            <dl className="review-grid" style={{ fontSize: 13, lineHeight: 1.7 }}>
              <div><strong>Store</strong> — {data.storeName} (/{data.slug})</div>
              <div><strong>Phone</strong> — {data.contactPhone || '—'}</div>
              <div><strong>Type</strong> — {data.businessType || '—'}</div>
              <div>
                <strong>Address</strong> —{' '}
                {[data.address?.line1, data.address?.city, data.address?.pincode]
                  .filter(Boolean)
                  .join(', ') || '—'}
              </div>
              <div>
                <strong>Categories</strong> — {(data.categories || []).join(', ') || '—'}
              </div>
              <div>
                <strong>Bank</strong> — {data.bank?.accountName || '—'} · IFSC {data.bank?.ifsc || '—'} ·
                ****{data.bank?.accountLast4 || '????'}
              </div>
              <div>
                <strong>Status</strong> — <Badge status={data.status} />
              </div>
            </dl>
            {data.reviewNotes && (
              <p className="hint" style={{ marginTop: 12 }}>
                Admin notes: {data.reviewNotes}
              </p>
            )}
          </>
        )}

        {!locked && (
          <div className="modal-actions" style={{ justifyContent: 'space-between' }}>
            <button
              className="btn ghost"
              type="button"
              disabled={stepIndex <= 0 || busy}
              onClick={() => setStep(STEPS[stepIndex - 1].id)}
            >
              Back
            </button>
            <div style={{ display: 'flex', gap: 8 }}>
              {step !== 'review' && (
                <button
                  className="btn"
                  type="button"
                  disabled={busy}
                  onClick={() => saveStep(STEPS[Math.min(stepIndex + 1, STEPS.length - 1)].id)}
                >
                  {busy ? 'Saving…' : 'Save & continue'}
                </button>
              )}
              {step === 'review' && (
                <button className="btn" type="button" disabled={busy} onClick={submit}>
                  {busy ? 'Submitting…' : 'Submit for review'}
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      <Toast message={toast?.message} type={toast?.type} onDone={() => setToast(null)} />
    </div>
  );
}
