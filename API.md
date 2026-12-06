# Accountant API

The Accountant server exposes a JSON REST API under `/api`. The frontend uses the same API, so anything you can do in the UI you can script.

## Conventions

- **Base URL:** `http://127.0.0.1:3000/api` (adjust for `PORT` / `HOST`).
- **Content type:** send `Content-Type: application/json` for `POST`, `PUT`, and `PATCH`.
- **Money:** every monetary value is an **integer number of cents**. `1250` means `$12.50`. Never send decimals for money.
- **Dates:** `YYYY-MM-DD`.
- **IDs:** positive integers.
- **Errors:** non-2xx responses return `{ "error": "Human-readable message." }`.
  - `400` — validation error
  - `404` — resource not found
  - `409` — conflict, such as a duplicate code or deleting an account with activity
  - `500` — unexpected server error

### Status codes

| Code | Meaning                          |
| ---- | -------------------------------- |
| 200  | Success                          |
| 201  | Created                          |
| 204  | Success with no response body    |
| 400  | Invalid request                  |
| 404  | Not found                        |
| 409  | Conflict with current state      |

---

## Health

### `GET /api/health`

```json
{
  "status": "ok",
  "time": "2026-12-06T20:03:30.545Z"
}
```

---

## Meta

### `GET /api/meta`

Returns the account types, invoice statuses, and current settings. Useful for building selects.

```json
{
  "account_types": ["asset", "liability", "equity", "revenue", "expense"],
  "invoice_statuses": ["draft", "sent", "paid", "void"],
  "settings": {
    "company_name": "Accountant Demo Co.",
    "currency": "USD",
    "fiscal_year_start": "01-01",
    "address": "",
    "email": "",
    "phone": "",
    "tax_id": ""
  }
}
```

---

## Dashboard

### `GET /api/dashboard`

Optional query: `today=YYYY-MM-DD` (defaults to the server's current date).

```json
{
  "as_of": "2026-12-05",
  "period": { "from": "2026-12-01", "to": "2026-12-05" },
  "total_assets_cents": 1000000,
  "total_liabilities_cents": 0,
  "total_equity_cents": 1000000,
  "cash_cents": 1000000,
  "revenue_cents": 0,
  "expenses_cents": 0,
  "net_income_cents": 0,
  "recent_entries": [
    {
      "id": 1,
      "date": "2026-12-01",
      "memo": "Owner investment",
      "reference": "",
      "created_at": "2026-12-06 20:03:30",
      "line_count": 2,
      "total_debit_cents": 1000000,
      "total_credit_cents": 1000000,
      "total_cents": 1000000
    }
  ],
  "counts": { "accounts": 24, "entries": 1, "contacts": 0, "invoices": 0 }
}
```

`cash_cents` sums accounts `1000` (Cash) and `1010` (Bank Account).

---

## Accounts

### Account object

```json
{
  "id": 1,
  "code": "1000",
  "name": "Cash",
  "type": "asset",
  "normal_balance": "debit",
  "description": "Physical cash on hand.",
  "is_active": true,
  "created_at": "2026-12-06 20:03:30",
  "total_debit_cents": 1000000,
  "total_credit_cents": 0,
  "balance_cents": 1000000,
  "display_balance_cents": 1000000
}
```

- `balance_cents` is **debit-positive** for every account.
- `display_balance_cents` is positive when the account sits on its normal side.

### `GET /api/accounts`

Query: `include_inactive=false` to hide inactive accounts (default includes them).

Returns an array of account objects, ordered by `code`.

### `GET /api/accounts/:id`

Returns one account or `404`.

### `POST /api/accounts`

```json
{
  "code": "1030",
  "name": "Savings Account",
  "type": "asset",
  "normal_balance": "debit",
  "description": "Reserve savings.",
  "is_active": true
}
```

- `code` and `name` are required.
- `type` must be `asset`, `liability`, `equity`, `revenue`, or `expense`.
- `normal_balance` defaults by type (`asset`/`expense` → `debit`, otherwise `credit`) and may be overridden for contra accounts.
- `code` must be unique (`409` if taken).

Returns `201` with the account object.

### `PUT /api/accounts/:id`

Accepts any subset of `code`, `name`, `type`, `normal_balance`, `description`, `is_active`. Returns the updated account.

### `DELETE /api/accounts/:id`

- `204` on success.
- `409` if the account has journal lines. Deactivate it instead.

---

## Journal entries

### Entry object

`GET /api/entries/:id` includes `lines`.

```json
{
  "id": 1,
  "date": "2026-12-01",
  "memo": "Owner investment",
  "reference": "",
  "created_at": "2026-12-06 20:03:30",
  "line_count": 2,
  "total_debit_cents": 1000000,
  "total_credit_cents": 1000000,
  "total_cents": 1000000,
  "lines": [
    {
      "id": 1,
      "account_id": 1,
      "account_code": "1000",
      "account_name": "Cash",
      "account_type": "asset",
      "description": "",
      "debit_cents": 1000000,
      "credit_cents": 0
    },
    {
      "id": 2,
      "account_id": 11,
      "account_code": "3000",
      "account_name": "Owner's Equity",
      "account_type": "equity",
      "description": "",
      "debit_cents": 0,
      "credit_cents": 1000000
    }
  ]
}
```

### `GET /api/entries`

Query parameters (all optional):

| Parameter | Description                                  |
| --------- | -------------------------------------------- |
| `from`    | Include entries on or after this date.       |
| `to`      | Include entries on or before this date.      |
| `search`  | Match `memo` or `reference` (substring).     |
| `limit`   | 1–500, default 200.                          |
| `offset`  | Default 0.                                   |

Returns an array of entry summaries (without `lines`), newest first.

### `GET /api/entries/:id`

Returns the entry with its lines.

### `POST /api/entries`

```json
{
  "date": "2026-12-02",
  "memo": "Laptop purchase",
  "reference": "PO-1042",
  "lines": [
    { "account_id": 5, "description": "MacBook Pro", "debit_cents": 220000, "credit_cents": 0 },
    { "account_id": 2, "description": "Bank transfer", "debit_cents": 0, "credit_cents": 220000 }
  ]
}
```

Rules:

- At least two lines.
- Each line has a non-negative integer `debit_cents` and `credit_cents`, but not both.
- The entry must have a non-zero total.
- `sum(debit_cents) === sum(credit_cents)`.
- All referenced accounts must exist and be active.

Returns `201` with the full entry. The insert is transactional: either every line is stored or none is.

### `PATCH /api/entries/:id`

Updates metadata only: `date`, `memo`, `reference`. Lines are immutable; delete and repost to change amounts.

### `DELETE /api/entries/:id`

Deletes the entry and its lines. Returns `204`.

---

## Reports

### `GET /api/reports/trial-balance`

Query: `as_of=YYYY-MM-DD` (optional; defaults to all time).

```json
{
  "as_of": "2026-12-31",
  "lines": [
    {
      "account_id": 1,
      "code": "1000",
      "name": "Cash",
      "type": "asset",
      "debit_cents": 1000000,
      "credit_cents": 0
    }
  ],
  "totals": { "debit_cents": 1000000, "credit_cents": 1000000 },
  "balanced": true
}
```

Each account's net balance appears in the debit or credit column. `balanced` is `true` when the column totals match.

### `GET /api/reports/income-statement`

Query: `from` and `to` (both optional; default all time).

```json
{
  "from": "2026-12-01",
  "to": "2026-12-31",
  "revenue": [
    { "account_id": 15, "code": "4100", "name": "Service Revenue", "amount_cents": 480000 }
  ],
  "expenses": [
    { "account_id": 18, "code": "6000", "name": "Rent Expense", "amount_cents": 180000 }
  ],
  "total_revenue_cents": 480000,
  "total_expenses_cents": 180000,
  "net_income_cents": 300000
}
```

### `GET /api/reports/balance-sheet`

Query: `as_of=YYYY-MM-DD` (optional).

```json
{
  "as_of": "2026-12-31",
  "assets": {
    "lines": [
      { "account_id": 1, "code": "1000", "name": "Cash", "amount_cents": 1000000 }
    ],
    "total_cents": 1000000
  },
  "liabilities": { "lines": [], "total_cents": 0 },
  "equity": {
    "lines": [
      { "account_id": 11, "code": "3000", "name": "Owner's Equity", "amount_cents": 1000000 }
    ],
    "total_cents": 1000000
  },
  "current_earnings_cents": 0,
  "total_assets_cents": 1000000,
  "total_liabilities_cents": 0,
  "total_equity_cents": 1000000,
  "total_liabilities_and_equity_cents": 1000000,
  "balanced": true
}
```

`total_equity_cents` includes `current_earnings_cents`.

---

## Contacts

### Contact object

```json
{
  "id": 1,
  "name": "Northwind Traders",
  "kind": "customer",
  "email": "billing@northwind.test",
  "phone": "(555) 210-4400",
  "address": "",
  "notes": "",
  "created_at": "2026-12-06 20:03:30"
}
```

`kind` is `customer`, `vendor`, or `both`.

### `GET /api/contacts`

Query: `search` (name, email, or phone) and `kind`.

### `GET /api/contacts/:id`

Returns one contact.

### `POST /api/contacts`

```json
{
  "name": "Northwind Traders",
  "kind": "customer",
  "email": "billing@northwind.test",
  "phone": "(555) 210-4400",
  "address": "1 Harbor Way",
  "notes": "Net 15"
}
```

`name` is required; `kind` defaults to `customer`.

### `PUT /api/contacts/:id`

Accepts any subset of the contact fields.

### `DELETE /api/contacts/:id`

Deletes the contact. Any invoice that referenced it keeps its amounts and gets `contact_id: null`. Returns `204`.

---

## Invoices

### Invoice object

```json
{
  "id": 1,
  "number": "INV-0001",
  "contact_id": 1,
  "contact_name": "Northwind Traders",
  "issue_date": "2026-12-05",
  "due_date": "2026-12-20",
  "status": "sent",
  "notes": "Net 15",
  "total_cents": 425000,
  "journal_entry_id": 2,
  "paid_date": "",
  "payment_entry_id": null,
  "void_entry_id": null,
  "created_at": "2026-12-06 20:03:30",
  "lines": [
    {
      "id": 1,
      "description": "Monthly retainer",
      "quantity": 1,
      "unit_price_cents": 350000,
      "amount_cents": 350000
    },
    {
      "id": 2,
      "description": "Additional support hours",
      "quantity": 6,
      "unit_price_cents": 12500,
      "amount_cents": 75000
    }
  ]
}
```

Statuses: `draft` → `sent` → `paid`; `void` is terminal. `sent` and `paid` require posting/payment entries.

### `GET /api/invoices`

Query: `status=draft|sent|paid|void`. Returns an array of invoices without `lines`.

### `GET /api/invoices/next-number`

```json
{ "number": "INV-0002" }
```

### `GET /api/invoices/:id`

Returns one invoice with `lines`.

### `POST /api/invoices`

```json
{
  "number": "INV-0001",
  "contact_id": 1,
  "issue_date": "2026-12-05",
  "due_date": "2026-12-20",
  "notes": "Net 15",
  "lines": [
    { "description": "Monthly retainer", "quantity": 1, "unit_price_cents": 350000 },
    { "description": "Additional support hours", "quantity": 6, "unit_price_cents": 12500 }
  ]
}
```

- `number` is generated (`INV-0001`, `INV-0002`, …) if omitted and must be unique.
- `issue_date` defaults to today.
- `quantity` is a positive number; `unit_price_cents` is a non-negative integer.
- `amount_cents` is computed as `round(quantity * unit_price_cents)`.
- New invoices start as `draft`.

Returns `201` with the full invoice.

### `PUT /api/invoices/:id`

Edits a **draft** invoice. Accepts `number`, `contact_id`, `issue_date`, `due_date`, `notes`, and `lines`. Providing `lines` replaces all lines. Returns `409` for non-draft invoices.

### `DELETE /api/invoices/:id`

Deletes an invoice only when it has no ledger activity (`journal_entry_id`, `payment_entry_id`, and `void_entry_id` are all empty). Otherwise `409`.

### `POST /api/invoices/:id/post`

Posts the invoice to the ledger:

- Debit **1020 Accounts Receivable** for `total_cents`
- Credit **4000 Sales Revenue** for `total_cents`

Sets `journal_entry_id` and moves `draft` to `sent`. Returns `409` if already posted or void.

### `POST /api/invoices/:id/payments`

```json
{
  "date": "2026-12-15",
  "payment_account_id": 1
}
```

Records a payment:

- Debit the chosen asset account (default **1000 Cash**) for `total_cents`
- Credit **1020 Accounts Receivable** for `total_cents`

Sets `status` to `paid`, stores `paid_date` and `payment_entry_id`. Requires the invoice to be posted and unpaid.

### `POST /api/invoices/:id/void`

- If the invoice is posted, creates a reversing journal entry that swaps every debit and credit.
- Sets `status` to `void` and stores `void_entry_id`.
- `409` if already void or if a payment has been applied.

---

## Settings

### `GET /api/settings`

```json
{
  "company_name": "Accountant Demo Co.",
  "currency": "USD",
  "fiscal_year_start": "01-01",
  "address": "",
  "email": "",
  "phone": "",
  "tax_id": ""
}
```

### `PUT /api/settings`

Accepts any subset of the keys above and returns the full settings object. Unknown keys are ignored.

---

## Quick examples with curl

```bash
# List accounts
curl http://127.0.0.1:3000/api/accounts

# Post a balanced entry (Dr Cash 100.00 / Cr Owner's Equity 100.00)
curl -X POST http://127.0.0.1:3000/api/entries \
  -H 'Content-Type: application/json' \
  -d '{
    "date": "2026-12-01",
    "memo": "Owner investment",
    "lines": [
      { "account_id": 1, "debit_cents": 10000, "credit_cents": 0 },
      { "account_id": 11, "debit_cents": 0, "credit_cents": 10000 }
    ]
  }'

# Trial balance as of year end
curl 'http://127.0.0.1:3000/api/reports/trial-balance?as_of=2026-12-31'
```
