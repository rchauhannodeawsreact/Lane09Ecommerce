import React, { useEffect, useState, useCallback } from 'react';
import { adminApi } from '../api/client';
import { Badge, Empty, Field, Modal, Toast, money } from '../components/ui';

const emptyForm = {
  storeName: '',
  name: '',
  email: '',
  password: 'vendor123',
  description: '',
  commissionRate: 0.12,
};

export default function Vendors() {
  const [list, setList] = useState([]);
  const [filter, setFilter] = useState('');
  const [error, setError] = useState('');
  const [toast, setToast] = useState(null);
  const [modal, setModal] = useState(null); // 'add' | vendor
  const [form, setForm] = useState(emptyForm);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    adminApi
      .vendors(filter || undefined)
      .then(setList)
      .catch((e) => setError(e.message));
  }, [filter]);

  useEffect(() => {
    load();
  }, [load]);

  const openAdd = () => {
    setForm(emptyForm);
    setModal('add');
  };

  const openEdit = (v) => {
    setForm({
      storeName: v.storeName || '',
      description: v.description || '',
      commissionRate: v.commissionRate ?? 0.12,
      status: v.status || 'pending',
      reviewNotes: v.reviewNotes || '',
      rejectionReason: v.rejectionReason || '',
      contactPhone: v.contactPhone || '',
      businessType: v.businessType || '',
      address: v.address || {},
      categories: v.categories || [],
      bank: v.bank || {},
      ownerEmail: v.ownerEmail,
      ownerName: v.ownerName,
      submittedAt: v.submittedAt,
    });
    setModal(v);
  };

  const save = async () => {
    setBusy(true);
    try {
      if (modal === 'add') {
        await adminApi.createVendor(form);
        setToast({ message: 'Vendor created', type: 'ok' });
      } else {
        await adminApi.patchVendor(modal.id, {
          storeName: form.storeName,
          description: form.description,
          commissionRate: Number(form.commissionRate),
          status: form.status,
          reviewNotes: form.reviewNotes,
          rejectionReason: form.rejectionReason,
        });
        setToast({ message: 'Vendor updated', type: 'ok' });
      }
      setModal(null);
      load();
    } catch (e) {
      setToast({ message: e.message, type: 'err' });
    } finally {
      setBusy(false);
    }
  };

  const quickStatus = async (id, status, extra = {}) => {
    try {
      await adminApi.patchVendor(id, { status, ...extra });
      setToast({ message: `Marked ${status}`, type: 'ok' });
      load();
      if (modal && modal !== 'add' && modal.id === id) setModal(null);
    } catch (e) {
      setToast({ message: e.message, type: 'err' });
    }
  };

  if (error) return <div className="err">{error}</div>;

  return (
    <div>
      <div className="page-head">
        <h1 className="display">Vendors</h1>
        <div className="actions">
          <select
            className="inline-select"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            <option value="">All statuses</option>
            {['draft', 'pending', 'approved', 'rejected', 'suspended'].map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <button className="btn" onClick={openAdd}>
            + Add vendor
          </button>
        </div>
      </div>
      <div className="card">
        <table>
          <thead>
            <tr>
              <th>Store</th>
              <th>Owner</th>
              <th>Status</th>
              <th>Submitted</th>
              <th>Commission</th>
              <th>Products</th>
              <th>Sales</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {list.length === 0 ? (
              <tr>
                <td colSpan={8}>
                  <Empty>No vendors</Empty>
                </td>
              </tr>
            ) : (
              list.map((v) => (
                <tr key={v.id}>
                  <td>
                    <strong>{v.storeName}</strong>
                    <div className="hint">{v.slug}</div>
                  </td>
                  <td>
                    {v.ownerName || '—'}
                    <div className="hint">{v.ownerEmail || ''}</div>
                  </td>
                  <td>
                    <Badge status={v.status} />
                  </td>
                  <td className="mono" style={{ fontSize: 12 }}>
                    {v.submittedAt ? new Date(v.submittedAt).toLocaleDateString() : '—'}
                  </td>
                  <td className="mono">{Math.round((v.commissionRate || 0) * 100)}%</td>
                  <td className="mono">{v.productCount}</td>
                  <td className="mono">{money(v.sales)}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <button className="btn ghost sm" onClick={() => openEdit(v)}>
                      Review
                    </button>
                    {v.status === 'pending' && (
                      <>
                        {' '}
                        <button
                          className="btn ok sm"
                          onClick={() => quickStatus(v.id, 'approved')}
                        >
                          Approve
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <Modal
        open={!!modal}
        onClose={() => setModal(null)}
        title={modal === 'add' ? 'Add vendor' : 'Review vendor'}
      >
        {modal === 'add' ? (
          <>
            <Field label="Store name">
              <input
                value={form.storeName}
                onChange={(e) => setForm({ ...form, storeName: e.target.value })}
              />
            </Field>
            <Field label="Owner name">
              <input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </Field>
            <Field label="Email">
              <input
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
              />
            </Field>
            <Field label="Password">
              <input
                type="password"
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
              />
            </Field>
            <Field label="Description">
              <textarea
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
              />
            </Field>
            <Field label="Commission rate (0–1)">
              <input
                type="number"
                step="0.01"
                min="0"
                max="1"
                value={form.commissionRate}
                onChange={(e) => setForm({ ...form, commissionRate: e.target.value })}
              />
            </Field>
          </>
        ) : (
          <>
            <p className="hint" style={{ marginBottom: 12 }}>
              {form.ownerName} · {form.ownerEmail}
              {form.submittedAt &&
                ` · Submitted ${new Date(form.submittedAt).toLocaleString()}`}
            </p>
            <Field label="Store name">
              <input
                value={form.storeName}
                onChange={(e) => setForm({ ...form, storeName: e.target.value })}
              />
            </Field>
            <Field label="Description">
              <textarea
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
              />
            </Field>
            <div className="hint" style={{ marginBottom: 12, lineHeight: 1.6 }}>
              <div>
                <strong>Phone:</strong> {form.contactPhone || '—'}
              </div>
              <div>
                <strong>Type:</strong> {form.businessType || '—'}
              </div>
              <div>
                <strong>Address:</strong>{' '}
                {[form.address?.line1, form.address?.city, form.address?.pincode]
                  .filter(Boolean)
                  .join(', ') || '—'}
              </div>
              <div>
                <strong>Categories:</strong> {(form.categories || []).join(', ') || '—'}
              </div>
              <div>
                <strong>Bank:</strong> {form.bank?.accountName || '—'} · {form.bank?.ifsc || '—'} ·
                ****{form.bank?.accountLast4 || ''}
              </div>
            </div>
            <Field label="Commission rate">
              <input
                type="number"
                step="0.01"
                value={form.commissionRate}
                onChange={(e) => setForm({ ...form, commissionRate: e.target.value })}
              />
            </Field>
            <Field label="Status">
              <select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value })}
              >
                {['draft', 'pending', 'approved', 'suspended', 'rejected'].map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Internal review notes">
              <textarea
                value={form.reviewNotes}
                onChange={(e) => setForm({ ...form, reviewNotes: e.target.value })}
              />
            </Field>
            {form.status === 'rejected' && (
              <Field label="Rejection reason (shown to vendor)">
                <textarea
                  value={form.rejectionReason}
                  onChange={(e) => setForm({ ...form, rejectionReason: e.target.value })}
                />
              </Field>
            )}
            <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
              <button
                className="btn ok sm"
                type="button"
                onClick={() => quickStatus(modal.id, 'approved')}
              >
                Approve
              </button>
              <button
                className="btn bad sm"
                type="button"
                onClick={() =>
                  quickStatus(modal.id, 'rejected', {
                    rejectionReason: form.rejectionReason || 'Incomplete or invalid details',
                  })
                }
              >
                Reject
              </button>
              <button
                className="btn ghost sm"
                type="button"
                onClick={() => quickStatus(modal.id, 'suspended')}
              >
                Suspend
              </button>
            </div>
          </>
        )}
        <div className="modal-actions">
          <button className="btn ghost" type="button" onClick={() => setModal(null)}>
            Cancel
          </button>
          <button className="btn" type="button" disabled={busy} onClick={save}>
            {busy ? 'Saving…' : 'Save'}
          </button>
        </div>
      </Modal>

      <Toast message={toast?.message} type={toast?.type} onDone={() => setToast(null)} />
    </div>
  );
}
