import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { vendorApi, setAuthTokens } from '../api/client';
import { useAuth } from '../hooks/useAuth';
import { Field } from '../components/ui';

export default function Register() {
  const navigate = useNavigate();
  const { refresh } = useAuth();
  const [form, setForm] = useState({
    name: '',
    email: '',
    password: '',
    storeName: '',
    description: '',
    contactPhone: '',
    businessType: 'individual',
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const onSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const data = await vendorApi.register(form);
      setAuthTokens(data);
      await refresh();
      navigate('/onboarding');
    } catch (err) {
      setError(err.message || 'Registration failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-screen">
      <form className="login-card" onSubmit={onSubmit} style={{ maxWidth: 440 }}>
        <h1 className="display">Sell on Lane Nine</h1>
        <p>Create a vendor account and complete onboarding</p>
        <Field label="Your name">
          <input
            required
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
        </Field>
        <Field label="Email">
          <input
            type="email"
            required
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
          />
        </Field>
        <Field label="Password">
          <input
            type="password"
            required
            minLength={6}
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
          />
        </Field>
        <Field label="Store name">
          <input
            required
            value={form.storeName}
            onChange={(e) => setForm({ ...form, storeName: e.target.value })}
          />
        </Field>
        <Field label="Phone">
          <input
            value={form.contactPhone}
            onChange={(e) => setForm({ ...form, contactPhone: e.target.value })}
          />
        </Field>
        <Field label="Short description">
          <textarea
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
          />
        </Field>
        <button className="btn block" type="submit" disabled={busy}>
          {busy ? 'Creating…' : 'Create vendor account'}
        </button>
        {error && <div className="err">{error}</div>}
        <p className="hint" style={{ marginTop: 16 }}>
          Already have an account? <Link to="/login">Sign in</Link>
        </p>
      </form>
    </div>
  );
}
