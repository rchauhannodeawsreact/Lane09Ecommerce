# Lane Nine — Backend

A small REST API for the Lane Nine footwear & apparel storefront: products, a
per-session cart, accounts, **real Razorpay payments**, and checkout/orders.

## Stack

- **Node.js + Express** for the HTTP layer
- **A JSON file as the database** (`db/store.json`, created on first run from
  `db/seed.json`) — zero setup, easy to read, easy to reset. Every route only
  talks to the store through `db/database.js`, so swapping in a real database
  (Postgres, MongoDB, etc.) later means rewriting that one file, not the routes.
- **Auth via bearer token**, not cookies — signup/login return a `token`;
  send it back as `Authorization: Bearer <token>` on every request after
  that. Passwords are hashed with Node's built-in `scrypt` (see
  `db/auth-utils.js`) — no external auth library needed for the demo, but
  swap in a battle-tested library before this handles real user data.
- **Guests can still browse and hold a cart** before creating an account —
  identified by an `x-session-id` header the server mints and echoes back.
  Signing up or logging in automatically folds that guest cart into the
  new account's cart. Checkout itself requires login.
- **Razorpay for real payments** (card, UPI, netbanking, wallets — Razorpay's
  hosted checkout handles all of them) plus Cash on Delivery as a
  gateway-free option. Razorpay's test mode is genuinely free — no KYC, no
  charges, sandboxed money — see **Payment setup** below.

## Payment setup (free — takes ~5 minutes)

1. Sign up at [razorpay.com](https://razorpay.com) — no business verification
   needed to use test mode.
2. In the dashboard, make sure you're in **Test Mode** (toggle top-left).
3. Go to **Settings → API Keys → Generate Test Key**. Copy the **Key Id**
   (starts `rzp_test_`) and **Key Secret**.
4. Copy `.env.example` to `.env` and paste them in:
   ```
   RAZORPAY_KEY_ID=rzp_test_xxxxxxxxxxxx
   RAZORPAY_KEY_SECRET=your_test_key_secret
   ```
5. That's it — `npm start` and the payment routes are live. No money ever
   moves in test mode, and `GET /api/health` will report
   `"razorpayConfigured": true` once the keys are in place.

**Test card numbers** (official, from Razorpay's docs — use any future
expiry and any CVV):

| Card | Number |
|---|---|
| Visa (domestic) | `4111 1111 1111 1111` |
| Mastercard (domestic) | `5104 0155 5555 5558` |
| Visa (international) | `4012 8888 8888 1881` |

Razorpay's test checkout shows **Success**/**Failure** buttons after you
"pay" with a test card, so you can exercise both outcomes without needing
a card that's rigged to decline. For UPI, any `name@bank`-shaped test VPA
succeeds; `failure@razorpay` is Razorpay's published failure VPA for
testing declines.

Webhooks are optional for local testing but worth knowing about — see
`routes/razorpay.js` for why (~3–5% of customers close the tab before the
success handler fires client-side, and webhooks are how you'd still catch
that payment).

## Setup

```bash
npm install
cp .env.example .env    # then fill in your Razorpay test keys
npm start
```

The API runs on `http://localhost:4000` by default (set `PORT` to change it).

## The connected frontend

`public/index.html` is a real storefront that calls this API over the
network — not a mock, not a local simulation. It's served by Express
itself (see `server.js`), so once you run `npm start`, open
**http://localhost:4000** in a normal browser tab and you get:

- Products, cart, and accounts all backed by the live API
- Real Razorpay Checkout (cards/netbanking/wallets) with actual signature verification
- Real UPI QR — generates an actual scannable code and polls for payment
- Cash on Delivery as a gateway-free option
- Order history pulled straight from the backend

It has to be opened *from the running server* (same-origin `fetch('/api/...')`
calls) rather than as a standalone HTML file, and Razorpay's checkout
script needs a normal browser tab to load — it won't load inside a
sandboxed preview.

## Project layout

```
server.js              Express app + route wiring + static file serving
public/index.html        The real, backend-connected storefront frontend
middleware/identity.js   Resolves logged-in user (Bearer token) or guest session id
db/seed.json              Starting products, empty users/carts/orders/payments
db/database.js            Read/write the JSON store
db/pricing.js              Shared cart-total math (subtotal, promo, shipping)
db/auth-utils.js           Password hashing (scrypt) — no external deps
db/razorpay-client.js       Lazily-created Razorpay SDK instance
routes/auth.js                Signup, login, logout, profile, addresses
routes/products.js            GET /api/products, GET /api/products/:id
routes/cart.js                 GET/POST/PATCH/DELETE for the caller's cart
routes/razorpay.js              create-order → verify → webhook (Checkout flow)
routes/upi-qr.js                  create → status (scan & pay flow)
routes/payments.js                 Cash on Delivery + generic payment status lookup
routes/orders.js                    POST /api/orders/checkout, GET order history
```

## API reference

All responses are JSON. For guest browsing, send `x-session-id` (from any
previous response header) on every request so your cart persists. Once
logged in, send `Authorization: Bearer <token>` instead — cart and orders
follow the account, not the session.

### Auth & user management

| Method | Path | Body | Notes |
|---|---|---|---|
| POST | `/api/auth/signup` | `{ name, email, password }` | Returns `{ token, user }`. Merges any guest cart from `x-session-id` into the new account. |
| POST | `/api/auth/login` | `{ email, password }` | Returns `{ token, user }`. Also merges the guest cart. |
| POST | `/api/auth/logout` | — | Requires `Authorization` header |
| GET | `/api/auth/me` | — | Current user's profile |
| PATCH | `/api/auth/me` | `{ name?, email? }` | Update profile fields |
| POST | `/api/auth/me/addresses` | `{ label?, line1, line2?, city, state, pincode, phone }` | Add a saved address |
| DELETE | `/api/auth/me/addresses/:addressId` | — | Remove a saved address |

### Products

| Method | Path | Notes |
|---|---|---|
| GET | `/api/products` | Query params: `lane`, `search`, `sort` (`price-asc`/`price-desc`) |
| GET | `/api/products/:id` | 404 if not found |

### Cart

| Method | Path | Body | Notes |
|---|---|---|---|
| GET | `/api/cart` | — | Returns items + subtotal/discount/shipping/total |
| POST | `/api/cart/items` | `{ productId, size, qty? }` | 409 if that size is out of stock |
| PATCH | `/api/cart/items/:itemId` | `{ qty }` | `qty <= 0` removes the line |
| DELETE | `/api/cart/items/:itemId` | — | Removes the line |
| POST | `/api/cart/promo` | `{ code }` | Only `LANE10` (10% off) is seeded |
| DELETE | `/api/cart/promo` | — | Clears the applied promo |

### Payments — Razorpay Checkout (real gateway, free test mode)

No mock logic here — these routes call the actual Razorpay API. Test mode
means no real money moves, but every request is a genuine round trip to
Razorpay. See **Payment setup** above to get free test keys first.

| Method | Path | Body | Notes |
|---|---|---|---|
| POST | `/api/payments/razorpay/create-order` | `{ amount }` (rupees) | Requires login. Creates a real Razorpay order. Returns `{ paymentId, razorpayOrderId, keyId, amount, currency }` — `keyId` is safe to expose, it's the public key. |
| POST | `/api/payments/razorpay/verify` | `{ paymentId, razorpay_order_id, razorpay_payment_id, razorpay_signature }` | The three `razorpay_*` fields come from Razorpay Checkout's success handler in the browser. Recomputes the HMAC-SHA256 signature server-side with your key secret — only marks the payment `succeeded` if it matches. |
| POST | `/api/payments/razorpay/webhook` | (raw, from Razorpay) | Server-to-server backup for when the browser closes before `/verify` fires. Handles both `payment.captured` and `qr_code.credited`. Register in the Razorpay dashboard, set `RAZORPAY_WEBHOOK_SECRET`. Idempotent. |

### Payments — UPI QR (real gateway, scan & pay)

A dedicated scannable UPI QR code — no Checkout modal, no card fields, the
customer just opens their own UPI app and scans. This calls Razorpay's real
QR Codes API.

> **Heads up**: QR Codes is an "on-demand" Razorpay feature. Some accounts
> (even in test mode) need to request activation from Razorpay support
> before `qrCode.create()` will succeed — if you get an error here, that's
> the first thing to check. Razorpay Checkout (above) doesn't have this
> restriction and already offers UPI as one of its payment options if you'd
> rather skip this step.

| Method | Path | Body | Notes |
|---|---|---|---|
| POST | `/api/payments/upi-qr/create` | `{ amount }` (rupees) | Requires login. Creates a single-use, fixed-amount QR code that expires in 15 minutes. Returns `{ paymentId, imageUrl, expiresAt }` — render `imageUrl` as an `<img>`. |
| GET | `/api/payments/upi-qr/:paymentId/status` | — | Poll this every few seconds from the frontend. Checks Razorpay for whether the QR has been paid; also resolved instantly by the webhook if that arrives first. |

**Payments — Cash on Delivery** (no gateway involved):

| Method | Path | Body | Notes |
|---|---|---|---|
| POST | `/api/payments/cod/create` | `{ amount }` | Requires login. Records the choice, `status: "succeeded"` immediately — nothing is charged now. |
| GET | `/api/payments/:id` | — | Status lookup, works for Razorpay Checkout, UPI QR, and COD payment records alike |

### Orders

| Method | Path | Body | Notes |
|---|---|---|---|
| POST | `/api/orders/checkout` | `{ addressId or address, paymentId }` | Requires login. `paymentId` must reference a payment intent you already confirmed as `succeeded`, for an amount matching the current cart total, not already used on another order. Converts the cart to an order, decrements stock, clears the cart. |
| GET | `/api/orders` | — | Requires login. Order history, newest first |
| GET | `/api/orders/:id` | — | Requires login. 404 if not found or not yours |

### Dev utility

`POST /api/dev/reset` — wipes the store back to seed data. Remove or guard
this route before deploying anywhere real.

## Example session

```bash
# Browse and add to cart as a guest first
curl -i http://localhost:4000/api/products
SID=00000000-0000-0000-0000-000000000000   # from the x-session-id response header

curl -X POST http://localhost:4000/api/cart/items \
  -H "Content-Type: application/json" -H "x-session-id: $SID" \
  -d '{"productId":"p1","size":"UK9","qty":1}'

# Sign up — the guest cart above gets merged into the new account automatically
curl -X POST http://localhost:4000/api/auth/signup \
  -H "Content-Type: application/json" -H "x-session-id: $SID" \
  -d '{"name":"Asha","email":"asha@example.com","password":"secret123"}'
# → { "token": "...", "user": {...} }

TOKEN=paste-the-token-here

curl -X POST http://localhost:4000/api/auth/me/addresses \
  -H "Content-Type: application/json" -H "Authorization: Bearer $TOKEN" \
  -d '{"line1":"12 MG Road","city":"Jaipur","state":"Rajasthan","pincode":"302001","phone":"9999999999"}'

# Create a Razorpay order for the cart total
curl -X POST http://localhost:4000/api/payments/razorpay/create-order \
  -H "Content-Type: application/json" -H "Authorization: Bearer $TOKEN" \
  -d '{"amount":6499}'
# → { "paymentId": "pay_...", "razorpayOrderId": "order_...", "keyId": "rzp_test_...", ... }
#
# From here, the *browser* opens Razorpay Checkout with keyId + razorpayOrderId
# (see the frontend's runPayment() for the exact JS) and the customer pays
# using a test card. Razorpay's handler then calls /verify with what it returns:

curl -X POST http://localhost:4000/api/payments/razorpay/verify \
  -H "Content-Type: application/json" -H "Authorization: Bearer $TOKEN" \
  -d '{"paymentId":"pay_xxx","razorpay_order_id":"order_xxx","razorpay_payment_id":"pay_yyy","razorpay_signature":"..."}'
# → { "status": "succeeded", "razorpayPaymentId": "pay_yyy", ... }

# Only now does checkout accept it
curl -X POST http://localhost:4000/api/orders/checkout \
  -H "Content-Type: application/json" -H "Authorization: Bearer $TOKEN" \
  -d '{"addressId":"paste-address-id-here","paymentId":"pay_xxx"}'

# --- Or pay via UPI QR instead ---
curl -X POST http://localhost:4000/api/payments/upi-qr/create \
  -H "Content-Type: application/json" -H "Authorization: Bearer $TOKEN" \
  -d '{"amount":6499}'
# → { "paymentId": "pay_...", "imageUrl": "https://rzp.io/...", "expiresAt": "..." }
# render imageUrl as an <img>, customer scans and pays with any UPI app, then:

curl http://localhost:4000/api/payments/pay_xxx/status \
  -H "Authorization: Bearer $TOKEN"
# → poll this every few seconds until "status":"succeeded"
```

## Notes for taking this further

- **Auth**: passwords are hashed, but there's no email verification, rate
  limiting, or password-reset flow. Tokens never expire and live in the JSON
  store in plaintext — move sessions to something like Redis with TTLs, and
  consider JWTs if you need statelessness, before this handles real accounts.
- **Concurrency**: the JSON file is read and rewritten whole on every write.
  Fine for a demo or low traffic; move to a real database before this sees
  concurrent writes at scale.
- **Payments**: `routes/razorpay.js` is a real integration, but it's still
  worth hardening before production — add retry/backoff around the
  `orders.create` call, wire up the webhook route properly (it's written
  but you still need to register the URL in the dashboard), and consider
  storing `RAZORPAY_KEY_SECRET` in a secrets manager rather than `.env`
  once this is deployed anywhere.
- **CORS**: currently wide open (`cors()` with no origin restriction) — lock
  this down to your actual frontend origin in production.

---

## Multi-vendor & Admin Panel

Lane Nine now supports **multi-vendor commerce** with a full admin control panel.

### Roles

| Role | Access |
|------|--------|
| **admin** | Full platform control — vendors, products, orders, users, categories, settings |
| **vendor** | Own store dashboard — products, orders, sales & commission |
| **customer** | Storefront shopping (unchanged) |

### Demo accounts

| Email | Password | Role |
|-------|----------|------|
| `admin@lanenine.com` | `admin123` | Platform admin |
| `vendor1@lanenine.com` | `vendor123` | Apex Footwear |
| `vendor2@lanenine.com` | `vendor123` | Stride Apparel |
| `vendor3@lanenine.com` | `vendor123` | Base Layer Co |

### Admin panel

Open **http://localhost:4000/admin.html** after `npm start`.

**Admin can:**
- View dashboard (revenue, platform fees, counts)
- Approve / suspend vendors and set commission rates
- Create vendors with login accounts
- Full product CRUD (assign to any vendor)
- Manage all orders and update status
- Manage users (role + suspend)
- Manage categories
- Platform settings (commission default, shipping)

**Vendors can:**
- View *My Store* dashboard (sales, commission, payout)
- See their products and order lines that include their items

### New API routes

```
/api/admin/*          — admin-only (Bearer token, role=admin)
  GET  /dashboard
  GET|POST /vendors , PATCH /vendors/:id
  GET|POST /products , PATCH|DELETE /products/:id
  GET /orders , GET|PATCH /orders/:id
  GET /users , PATCH /users/:id
  GET|POST /categories , PATCH|DELETE /categories/:id
  GET|PATCH /settings

/api/vendors          — public list of approved vendors
/api/vendors/:idOrSlug
/api/vendors/apply    — customer applies to become vendor
/api/vendors/me/*     — vendor self-service (profile, products, orders, dashboard)
```

### Data model additions

- `users.role`: `customer` | `vendor` | `admin`
- `users.status`: `active` | `suspended`
- `vendors[]`: store profiles linked to a user, with `commissionRate` and approval status
- `products.vendorId` + `products.status`
- `categories[]`
- Order line items carry `vendorId` for split accounting
- `settings` object for platform defaults

Products from non-approved vendors are hidden from the public storefront.

---

## React Admin Interface

A full **React + Vite** admin SPA lives in `admin-app/`. It replaces the legacy
`public/admin.html` once built.

### Features

- Login (admin / vendor roles)
- **Dashboard** — revenue, fees, order counts
- **Vendors** — create, approve, suspend, commission
- **Products** — CRUD (admin: all vendors; vendor: own)
- **Orders** — list + status updates
- **Users** — role & suspend controls
- **Categories** & **Settings**
- **My Store** — vendor sales, commission, payout, products, orders

Stack: React 18, React Router 6, Vite 5. Styled to match the Lane Nine dark theme.

### Build & serve (production)

```bash
# from project root
npm run build:admin
# or:
cd admin-app && npm install && npm run build

npm start
# → http://localhost:4000/admin/
```

Built assets are written to `public/admin/` and served by Express with SPA
fallback for client-side routes.

### Dev mode (hot reload)

Terminal 1 — API:
```bash
npm start
```

Terminal 2 — React (proxies `/api` → localhost:4000):
```bash
cd admin-app
npm install
npm run dev
# → http://localhost:5173/admin/
```

### Demo accounts

| Email | Password | Role |
|-------|----------|------|
| admin@lanenine.com | admin123 | Admin |
| vendor1@lanenine.com | vendor123 | Vendor |

Legacy vanilla panel remains at `/admin.html` if the React build is not present.

---

## Vendor onboarding flow

### Public entry points

| URL | Purpose |
|-----|---------|
| `/sell.html` | Marketing page — “Sell on Lane Nine” |
| `/admin/#/register` | Create vendor account + start onboarding |
| `/admin/#/onboarding` | Multi-step onboarding wizard (logged-in vendor) |
| `/admin/#/vendors` | Admin review / approve / reject applications |

### Flow

1. **Register** — `POST /api/vendors/register` creates user (`role: vendor`) + vendor profile (`status: draft`)
2. **Onboarding wizard** (steps: Store → Business → Payout → Review)
   - `GET/PATCH /api/vendors/me/onboarding`
3. **Submit** — `POST /api/vendors/me/onboarding/submit` → `status: pending` (validates all fields)
4. **Admin review** — approve / reject (with reason) / suspend from React admin Vendors page
5. **Approved** — vendor can list products; storefront only shows approved vendors’ products

### Existing customers

Logged-in customers can call `POST /api/vendors/apply` (or use the same onboarding UI after apply) to convert into a vendor draft application.

### Statuses

`draft` → `pending` → `approved` | `rejected` | `suspended`

---

## Vendor payouts (settlement ledger)

Buyer payments still go to the **platform**. Vendor settlement is tracked in a
`payouts[]` ledger.

### Rules

- Earnings come from order line items where `item.vendorId` matches and order
  `status` is in `settings.payoutEligibleStatuses` (default: `delivered`).
- `earned = grossSales − commission`
- `available = earned − paid − reserved` (reserved = requested / approved / processing)
- Vendor must be **approved** and have bank details on file to request a payout.
- Minimum amount: `settings.minPayoutAmount` (default ₹100).

### Vendor APIs

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/vendors/me/balance` | Available / earned / paid breakdown |
| GET | `/api/vendors/me/payouts` | Payout history |
| POST | `/api/vendors/me/payouts` | Request payout `{ amount?, note? }` |

### Admin APIs

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/admin/payouts` | List (`?status=&vendorId=`) |
| GET | `/api/admin/payouts/summary` | Totals |
| POST | `/api/admin/payouts` | Record manual payout (mark paid) |
| PATCH | `/api/admin/payouts/:id` | Approve / reject / mark paid |
| GET | `/api/admin/vendors/:id/balance` | Vendor balance |

### UI

- Vendor: **My Store → Settlements** (request payout + history)
- Admin: **Payouts** page (approve / mark paid / record transfer)

Statuses: `requested` → `approved` → `paid` (or `rejected` / `failed`).

This is a **manual settlement** model (finance pays bank transfer outside the
app, then marks paid). Structure is ready to plug in RazorpayX / Route later.

---

## RazorpayX payouts & webhooks

Automated vendor settlements via [RazorpayX Payouts](https://razorpay.com/x/).

### Env

```bash
RAZORPAY_KEY_ID=...
RAZORPAY_KEY_SECRET=...
RAZORPAYX_ACCOUNT_NUMBER=...      # source account from RazorpayX dashboard
RAZORPAYX_WEBHOOK_SECRET=...      # or reuse RAZORPAY_WEBHOOK_SECRET
```

### Flow

1. Vendor requests payout (ledger `requested`)
2. Admin **Approve** (optional) then **Send via RazorpayX**
3. Server creates Contact → Fund Account (bank) → Payout with `reference_id = local payout id`
4. Local status → `processing`, stores `razorpayPayoutId`
5. RazorpayX webhook updates status → `paid` / `failed` / `rejected`

### Webhook setup

Dashboard → Webhooks (or X → Webhooks):

| Field | Value |
|-------|--------|
| URL | `https://<host>/api/payouts/razorpayx/webhook` |
| Secret | same as `RAZORPAYX_WEBHOOK_SECRET` |
| Events | `payout.processed`, `payout.rejected`, `payout.failed`, `payout.reversed`, `payout.queued`, `payout.initiated`, `payout.updated`, `payout.pending` |

Signature: `X-Razorpay-Signature` = HMAC-SHA256(raw body, secret).  
`server.js` already keeps `req.rawBody` for verification.

### API

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/payouts/razorpayx/status` | Config flags |
| POST | `/api/admin/payouts/:id/disburse` | Create RazorpayX payout |
| POST | `/api/payouts/razorpayx/disburse/:id` | Same (alt path) |
| POST | `/api/payouts/razorpayx/sync/:id` | Pull status from Razorpay |
| POST | `/api/payouts/razorpayx/webhook` | Webhook receiver |

### Bank details

Onboarding stores full account number as `vendor.bank._accountNumberDemo` (demo only — encrypt in production). RazorpayX **requires** the full number to create a fund account.

### Status mapping

| RazorpayX | Local |
|-----------|--------|
| processed | paid |
| queued / pending / initiated | processing |
| rejected | rejected |
| failed / reversed | failed |
