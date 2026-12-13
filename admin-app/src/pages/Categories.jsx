import React, { useEffect, useState, useCallback } from 'react';
import { adminApi } from '../api/client';
import { Empty, Field, Modal, Toast } from '../components/ui';

export default function Categories() {
  const [list, setList] = useState([]);
  const [error, setError] = useState('');
  const [toast, setToast] = useState(null);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    adminApi
      .categories()
      .then(setList)
      .catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const create = async () => {
    setBusy(true);
    try {
      await adminApi.createCategory({ name, slug: slug || undefined });
      setToast({ message: 'Category created', type: 'ok' });
      setOpen(false);
      setName('');
      setSlug('');
      load();
    } catch (e) {
      setToast({ message: e.message, type: 'err' });
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id) => {
    if (!confirm('Delete category?')) return;
    try {
      await adminApi.deleteCategory(id);
      setToast({ message: 'Deleted', type: 'ok' });
      load();
    } catch (e) {
      setToast({ message: e.message, type: 'err' });
    }
  };

  if (error) return <div className="err">{error}</div>;

  return (
    <div>
      <div className="page-head">
        <h1 className="display">Categories</h1>
        <div className="actions">
          <button className="btn" onClick={() => setOpen(true)}>
            + Add category
          </button>
        </div>
      </div>
      <div className="card">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Slug</th>
              <th>Sort</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {list.length === 0 ? (
              <tr>
                <td colSpan={4}>
                  <Empty>No categories</Empty>
                </td>
              </tr>
            ) : (
              list.map((c) => (
                <tr key={c.id}>
                  <td>{c.name}</td>
                  <td className="mono">{c.slug}</td>
                  <td className="mono">{c.sort}</td>
                  <td>
                    <button className="btn bad sm" onClick={() => remove(c.id)}>
                      Del
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <Modal open={open} onClose={() => setOpen(false)} title="Add category">
        <Field label="Name">
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Slug (optional)">
          <input value={slug} onChange={(e) => setSlug(e.target.value)} />
        </Field>
        <div className="modal-actions">
          <button className="btn ghost" type="button" onClick={() => setOpen(false)}>
            Cancel
          </button>
          <button className="btn" type="button" disabled={busy || !name} onClick={create}>
            {busy ? 'Creating…' : 'Create'}
          </button>
        </div>
      </Modal>

      <Toast message={toast?.message} type={toast?.type} onDone={() => setToast(null)} />
    </div>
  );
}
