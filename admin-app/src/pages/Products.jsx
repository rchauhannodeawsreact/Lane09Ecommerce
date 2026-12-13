import React, { useEffect, useState, useCallback } from 'react';
import { useAuth } from '../hooks/useAuth';
import { adminApi, vendorApi } from '../api/client';
import { Badge, Empty, Field, Modal, Toast, money } from '../components/ui';

function sizesToString(sizes) {
  if (!sizes?.length) return 'S:10, M:10, L:10';
  return sizes.map((s) => `${s.size}:${s.stock}`).join(', ');
}

function parseSizes(str) {
  return String(str || '')
    .split(',')
    .map((x) => {
      const [size, stock] = x.trim().split(':');
      return { size: (size || '').trim(), stock: Number(stock) || 0 };
    })
    .filter((s) => s.size);
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let value = '';
  let quoted = false;
  const input = text.replace(/^\uFEFF/, '');

  for (let index = 0; index < input.length; index += 1) {
    const char = input[index];
    if (quoted) {
      if (char === '"' && input[index + 1] === '"') {
        value += '"';
        index += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        value += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ',') {
      row.push(value.trim());
      value = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && input[index + 1] === '\n') index += 1;
      row.push(value.trim());
      if (row.some((cell) => cell !== '')) rows.push(row);
      row = [];
      value = '';
    } else {
      value += char;
    }
  }

  if (quoted) throw new Error('CSV contains an unclosed quoted field');
  row.push(value.trim());
  if (row.some((cell) => cell !== '')) rows.push(row);
  return rows;
}

function parseImportRows(text, isAdmin, vendors) {
  const rows = parseCsv(text);
  if (rows.length < 2) throw new Error('CSV must include a header and at least one product row');

  const headers = rows[0].map((header) => header.trim().toLowerCase());
  const required = ['name', 'price'];
  const missing = required.filter((header) => !headers.includes(header));
  if (missing.length) throw new Error(`Missing required column${missing.length > 1 ? 's' : ''}: ${missing.join(', ')}`);

  const products = [];
  const errors = [];
  for (const [index, cells] of rows.slice(1).entries()) {
    const rowNumber = index + 2;
    const record = Object.fromEntries(headers.map((header, column) => [header, cells[column] || '']));
    const price = Number(record.price);
    const was = record.was === '' ? null : Number(record.was);
    const status = record.status || 'active';
    const sizes = record.sizes
      ? record.sizes.split('|').map((entry) => {
        const separator = entry.lastIndexOf(':');
        return {
          size: entry.slice(0, separator).trim(),
          stock: Number(entry.slice(separator + 1).trim()),
        };
      })
      : [];

    if (!record.name) errors.push(`Row ${rowNumber}: name is required`);
    if (!record.price || !Number.isFinite(price) || price < 0) errors.push(`Row ${rowNumber}: price must be a valid non-negative number`);
    if (was !== null && (!Number.isFinite(was) || was < 0)) errors.push(`Row ${rowNumber}: was must be a valid non-negative number`);
    if (!['active', 'draft', 'archived'].includes(status)) errors.push(`Row ${rowNumber}: status must be active, draft, or archived`);
    if (record.sizes && sizes.some((size) => !size.size || !Number.isFinite(size.stock) || size.stock < 0)) {
      errors.push(`Row ${rowNumber}: sizes must use SIZE:STOCK pairs separated by |`);
    }
    if (isAdmin) {
      if (!record.vendorid) errors.push(`Row ${rowNumber}: vendorId is required for admin imports`);
      else if (!vendors.some((vendor) => vendor.id === record.vendorid)) errors.push(`Row ${rowNumber}: vendorId "${record.vendorid}" was not found`);
    }

    products.push({
      rowNumber,
      body: {
        name: record.name,
        sku: record.sku,
        price,
        was,
        lane: record.lane || 'l1',
        laneName: record.lanename,
        vendorId: record.vendorid,
        sizes,
        flag: record.flag || null,
        status,
      },
    });
  }

  return { products, errors };
}

function downloadProductTemplate() {
  const content = 'name,sku,price,was,lane,laneName,vendorId,sizes,flag,status\r\n';
  const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'lane-nine-products-template.csv';
  link.click();
  URL.revokeObjectURL(url);
}

export default function Products() {
  const { isAdmin } = useAuth();
  const [list, setList] = useState([]);
  const [vendors, setVendors] = useState([]);
  const [q, setQ] = useState('');
  const [error, setError] = useState('');
  const [toast, setToast] = useState(null);
  const [modal, setModal] = useState(null); // null | 'add' | product
  const [form, setForm] = useState({});
  const [busy, setBusy] = useState(false);
  const [importReport, setImportReport] = useState(null);

  const load = useCallback(async () => {
    try {
      if (isAdmin) {
        const [products, vends] = await Promise.all([
          adminApi.products(q ? { q } : {}),
          adminApi.vendors(),
        ]);
        setList(products);
        setVendors(vends);
      } else {
        const products = await vendorApi.products();
        setList(products);
      }
    } catch (e) {
      setError(e.message);
    }
  }, [isAdmin, q]);

  useEffect(() => {
    const t = setTimeout(load, q ? 250 : 0);
    return () => clearTimeout(t);
  }, [load, q]);

  const openAdd = () => {
    setForm({
      name: '',
      sku: '',
      vendorId: vendors[0]?.id || '',
      price: '',
      was: '',
      lane: 'l1',
      laneName: 'Footwear',
      sizes: 'S:10, M:10, L:10',
      flag: '',
      status: 'active',
    });
    setModal('add');
  };

  const openEdit = (p) => {
    setForm({
      name: p.name || '',
      sku: p.sku || '',
      vendorId: p.vendorId || '',
      price: p.price ?? '',
      was: p.was ?? '',
      lane: p.lane || 'l1',
      laneName: p.laneName || '',
      sizes: sizesToString(p.sizes),
      flag: p.flag || '',
      status: p.status || 'active',
    });
    setModal(p);
  };

  const save = async () => {
    setBusy(true);
    const body = {
      name: form.name,
      sku: form.sku,
      price: Number(form.price),
      was: form.was !== '' && form.was != null ? Number(form.was) : null,
      lane: form.lane,
      laneName: form.laneName,
      sizes: parseSizes(form.sizes),
      flag: form.flag || null,
      status: form.status,
    };
    if (isAdmin) body.vendorId = form.vendorId;

    try {
      if (modal === 'add') {
        if (isAdmin) await adminApi.createProduct(body);
        else await vendorApi.createProduct(body);
        setToast({ message: 'Product created', type: 'ok' });
      } else {
        if (isAdmin) await adminApi.patchProduct(modal.id, body);
        else await vendorApi.patchProduct(modal.id, body);
        setToast({ message: 'Product updated', type: 'ok' });
      }
      setModal(null);
      load();
    } catch (e) {
      setToast({ message: e.message, type: 'err' });
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id) => {
    if (!isAdmin || !confirm('Delete this product?')) return;
    try {
      await adminApi.deleteProduct(id);
      setToast({ message: 'Deleted', type: 'ok' });
      load();
    } catch (e) {
      setToast({ message: e.message, type: 'err' });
    }
  };

  const importFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.csv')) {
      setImportReport({ errors: ['Choose a CSV file. Excel workbooks are not supported yet.'] });
      return;
    }

    let parsed;
    try {
      parsed = parseImportRows(await file.text(), isAdmin, vendors);
    } catch (e) {
      setImportReport({ errors: [e.message] });
      return;
    }
    if (parsed.errors.length) {
      setImportReport({ errors: parsed.errors });
      return;
    }

    setBusy(true);
    setImportReport(null);
    const errors = [];
    let imported = 0;
    for (const product of parsed.products) {
      try {
        const body = { ...product.body };
        if (!isAdmin) delete body.vendorId;
        await (isAdmin ? adminApi.createProduct(body) : vendorApi.createProduct(body));
        imported += 1;
      } catch (e) {
        errors.push(`Row ${product.rowNumber}: ${e.message}`);
      }
    }
    setImportReport({ imported, errors });
    if (imported) load();
    setBusy(false);
  };

  if (error) return <div className="err">{error}</div>;

  return (
    <div>
      <div className="page-head">
        <h1 className="display">Products</h1>
        <div className="actions">
          <button className="btn ghost" type="button" onClick={downloadProductTemplate}>
            Download CSV template
          </button>
          <label className="btn ghost" style={{ display: 'inline-flex', alignItems: 'center', cursor: busy ? 'wait' : 'pointer' }}>
            {busy ? 'Importing…' : 'Import CSV'}
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={importFile}
              disabled={busy}
              style={{ display: 'none' }}
            />
          </label>
          {isAdmin && (
            <input
              className="search-input"
              placeholder="Search…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          )}
          <button className="btn" onClick={openAdd}>
            + Add product
          </button>
        </div>
      </div>
      <p className="hint import-format">
        CSV columns: name and price are required; was, sku, lane, laneName, flag and status are optional. Admin imports also require vendorId. Sizes use SIZE:STOCK pairs separated by |, for example UK7:10|UK8:8. Save Excel workbooks as CSV before importing.
      </p>
      {importReport && (
        <div className={`notice ${importReport.errors.length ? 'warn' : 'ok'}`} role="status">
          {importReport.imported != null && <strong>{importReport.imported} products imported.</strong>}
          {importReport.errors.map((message, index) => <div key={`${index}-${message}`}>{message}</div>)}
          <button className="btn ghost sm" type="button" onClick={() => setImportReport(null)}>Dismiss</button>
        </div>
      )}
      <div className="card">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>SKU</th>
              {isAdmin && <th>Vendor</th>}
              <th>Price</th>
              <th>Status</th>
              <th>Stock</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {list.length === 0 ? (
              <tr>
                <td colSpan={isAdmin ? 7 : 6}>
                  <Empty>No products</Empty>
                </td>
              </tr>
            ) : (
              list.map((p) => {
                const stock = (p.sizes || []).reduce((s, x) => s + (x.stock || 0), 0);
                return (
                  <tr key={p.id}>
                    <td>
                      <strong>{p.name}</strong>
                      <div className="hint">{p.laneName || ''}</div>
                    </td>
                    <td className="mono">{p.sku || ''}</td>
                    {isAdmin && <td>{p.vendorName || '—'}</td>}
                    <td className="mono">{money(p.price)}</td>
                    <td>
                      <Badge status={p.status || 'active'} />
                    </td>
                    <td className="mono">{stock}</td>
                    <td>
                      <button className="btn ghost sm" onClick={() => openEdit(p)}>
                        Edit
                      </button>{' '}
                      {isAdmin && (
                        <button className="btn bad sm" onClick={() => remove(p.id)}>
                          Del
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <Modal
        open={!!modal}
        onClose={() => setModal(null)}
        title={modal === 'add' ? 'Add product' : 'Edit product'}
      >
        <Field label="Name">
          <input
            value={form.name || ''}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
        </Field>
        <div className="row2">
          <Field label="SKU">
            <input
              value={form.sku || ''}
              onChange={(e) => setForm({ ...form, sku: e.target.value })}
            />
          </Field>
          {isAdmin && (
            <Field label="Vendor">
              <select
                value={form.vendorId || ''}
                onChange={(e) => setForm({ ...form, vendorId: e.target.value })}
              >
                {vendors.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.storeName}
                  </option>
                ))}
              </select>
            </Field>
          )}
        </div>
        <div className="row2">
          <Field label="Price">
            <input
              type="number"
              value={form.price ?? ''}
              onChange={(e) => setForm({ ...form, price: e.target.value })}
            />
          </Field>
          <Field label="Was (optional)">
            <input
              type="number"
              value={form.was ?? ''}
              onChange={(e) => setForm({ ...form, was: e.target.value })}
            />
          </Field>
        </div>
        <div className="row2">
          <Field label="Category id (lane)">
            <input
              value={form.lane || ''}
              onChange={(e) => setForm({ ...form, lane: e.target.value })}
            />
          </Field>
          <Field label="Category name">
            <input
              value={form.laneName || ''}
              onChange={(e) => setForm({ ...form, laneName: e.target.value })}
            />
          </Field>
        </div>
        <Field label="Sizes (SIZE:STOCK, …)">
          <input
            value={form.sizes || ''}
            onChange={(e) => setForm({ ...form, sizes: e.target.value })}
          />
        </Field>
        <div className="row2">
          <Field label="Flag">
            <input
              value={form.flag || ''}
              placeholder="new / sale / stock"
              onChange={(e) => setForm({ ...form, flag: e.target.value })}
            />
          </Field>
          <Field label="Status">
            <select
              value={form.status || 'active'}
              onChange={(e) => setForm({ ...form, status: e.target.value })}
            >
              {['active', 'draft', 'archived'].map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </Field>
        </div>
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
