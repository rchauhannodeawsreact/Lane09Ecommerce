const fs = require('fs');
const path = require('path');

const DB_PATH = path.join(__dirname, 'store.json');
const SEED_PATH = path.join(__dirname, 'seed.json');

// JSON-file "database". Every route uses readStore()/writeStore() only.

const COLLECTION_DEFAULTS = {
  products: [],
  users: [],
  sessions: {},
  carts: {},
  orders: [],
  payments: [],
  vendors: [],
  categories: [],
  payouts: [],
  settings: {},
};

function ensureStore() {
  if (!fs.existsSync(DB_PATH)) {
    const seed = JSON.parse(fs.readFileSync(SEED_PATH, 'utf-8'));
    writeStore(normalize(seed));
  }
}

function normalize(data) {
  const out = data && typeof data === 'object' ? data : {};
  for (const [key, def] of Object.entries(COLLECTION_DEFAULTS)) {
    if (out[key] == null) {
      out[key] = Array.isArray(def) ? [] : def && typeof def === 'object' ? { ...def } : def;
    }
  }
  // sessions must be a plain object map token → userId
  if (Array.isArray(out.sessions) || typeof out.sessions !== 'object') {
    out.sessions = {};
  }
  if (!Array.isArray(out.users)) out.users = [];
  if (!Array.isArray(out.vendors)) out.vendors = [];
  if (!Array.isArray(out.payouts)) out.payouts = [];
  return out;
}

function readStore() {
  ensureStore();
  try {
    const raw = fs.readFileSync(DB_PATH, 'utf-8');
    return normalize(JSON.parse(raw));
  } catch (err) {
    console.error('[db] corrupt store.json, reseeding:', err.message);
    const seed = JSON.parse(fs.readFileSync(SEED_PATH, 'utf-8'));
    const normalized = normalize(seed);
    writeStore(normalized);
    return normalized;
  }
}

function writeStore(data) {
  const normalized = normalize(data);
  const json = JSON.stringify(normalized, null, 2);
  const tmp = DB_PATH + '.tmp';
  // Atomic-ish write: write temp then rename so concurrent readers never see partial JSON
  fs.writeFileSync(tmp, json, 'utf-8');
  fs.renameSync(tmp, DB_PATH);
}

function resetStore() {
  const seed = JSON.parse(fs.readFileSync(SEED_PATH, 'utf-8'));
  writeStore(normalize(seed));
  return readStore();
}

function seedStore() {
  const seed = normalize(JSON.parse(fs.readFileSync(SEED_PATH, 'utf-8')));
  const store = readStore();

  for (const [key, seedValue] of Object.entries(seed)) {
    const currentValue = store[key];
    if (Array.isArray(seedValue) && Array.isArray(currentValue)) {
      const existingIds = new Set(currentValue.map((item) => item && item.id).filter(Boolean));
      store[key] = currentValue.concat(seedValue.filter((item) => !item?.id || !existingIds.has(item.id)));
    } else if (seedValue && typeof seedValue === 'object' && !Array.isArray(seedValue)) {
      store[key] = { ...seedValue, ...currentValue };
    } else if (currentValue == null) {
      store[key] = seedValue;
    }
  }

  writeStore(store);
  return store;
}

module.exports = { readStore, writeStore, resetStore, seedStore, DB_PATH };
