import React, { useEffect } from 'react';

export function money(n) {
  return '₹' + Number(n || 0).toLocaleString('en-IN');
}

export function Badge({ status }) {
  const s = String(status || '').toLowerCase();
  let cls = 'muted';
  if (['active', 'approved', 'delivered', 'confirmed', 'paid'].includes(s)) cls = 'ok';
  else if (['pending', 'processing', 'shipped', 'placed', 'requested'].includes(s)) cls = 'warn';
  else if (['suspended', 'rejected', 'cancelled', 'refunded', 'archived'].includes(s)) cls = 'bad';
  return <span className={`badge ${cls}`}>{status || '—'}</span>;
}

export function Modal({ open, onClose, title, children }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => e.key === 'Escape' && onClose?.();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="modal-bg" onClick={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className="modal">
        {title && <h2 className="display">{title}</h2>}
        {children}
      </div>
    </div>
  );
}

export function Toast({ message, type = 'ok', onDone }) {
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => onDone?.(), 2800);
    return () => clearTimeout(t);
  }, [message, onDone]);

  if (!message) return null;
  return <div className={`toast ${type}`}>{message}</div>;
}

export function Stats({ items }) {
  return (
    <div className="stats">
      {items.map(([label, value]) => (
        <div className="stat" key={label}>
          <div className="label">{label}</div>
          <div className="value">{value}</div>
        </div>
      ))}
    </div>
  );
}

export function Empty({ children }) {
  return <div className="empty">{children}</div>;
}

export function Field({ label, children }) {
  return (
    <div className="field">
      {label && <label>{label}</label>}
      {children}
    </div>
  );
}
