import React, { useEffect, useState, useCallback } from 'react';
import { adminApi } from '../api/client';
import { Empty, Toast } from '../components/ui';

export default function Users() {
  const [list, setList] = useState([]);
  const [error, setError] = useState('');
  const [toast, setToast] = useState(null);

  const load = useCallback(() => {
    adminApi
      .users()
      .then(setList)
      .catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const patch = async (id, field, value) => {
    try {
      await adminApi.patchUser(id, { [field]: value });
      setToast({ message: 'User updated', type: 'ok' });
      setList((prev) =>
        prev.map((u) => (u.id === id ? { ...u, [field]: value } : u))
      );
    } catch (e) {
      setToast({ message: e.message, type: 'err' });
      load();
    }
  };

  if (error) return <div className="err">{error}</div>;

  return (
    <div>
      <div className="page-head">
        <h1 className="display">Users</h1>
      </div>
      <div className="card">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Email</th>
              <th>Role</th>
              <th>Status</th>
              <th>Joined</th>
            </tr>
          </thead>
          <tbody>
            {list.length === 0 ? (
              <tr>
                <td colSpan={5}>
                  <Empty>No users</Empty>
                </td>
              </tr>
            ) : (
              list.map((u) => (
                <tr key={u.id}>
                  <td>{u.name}</td>
                  <td>{u.email}</td>
                  <td>
                    <select
                      className="inline-select"
                      value={u.role}
                      onChange={(e) => patch(u.id, 'role', e.target.value)}
                    >
                      {['customer', 'vendor', 'admin'].map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <select
                      className="inline-select"
                      value={u.status || 'active'}
                      onChange={(e) => patch(u.id, 'status', e.target.value)}
                    >
                      {['active', 'suspended'].map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    {u.createdAt ? new Date(u.createdAt).toLocaleDateString() : '—'}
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
