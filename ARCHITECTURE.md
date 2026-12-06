# Architecture

This document explains how Accountant is put together, why the data model looks the way it does, and where to extend it.

## Goals

1. **Correct books first.** The ledger must be unable to represent an unbalanced transaction.
2. **Readable across languages.** Plain functions, explicit data flow, no clever abstractions.
3. **No build step.** The browser runs the source directly, so the app is easy to audit and run.
4. **Local-first.** One process, one SQLite file, no external services.

## System overview

```text
┌─────────────────────────────────────────────────────────────┐
│ Browser                                                     │
│  index.html + styles.css + app.js (hash-routed SPA)         │
│  fetch('/api/...')                                          │
└───────────────────────────┬─────────────────────────────────┘
                            │ HTTP/JSON
┌───────────────────────────▼─────────────────────────────────┐
│ Express (src/app.js)                                        │
│  static files  ·  REST routes  ·  JSON error middleware     │
├─────────────────────────────────────────────────────────────┤
│ Domain modules                                              │
│  accounts · entries · reports · invoices · contacts ·       │
│  settings · validation · errors                             │
├─────────────────────────────────────────────────────────────┤
│ better-sqlite3 (synchronous, transactional)                 │
│  src/db.js: schema, migrations, seed                        │
├─────────────────────────────────────────────────────────────┤
│ SQLite file: data/accountant.db                             │
└─────────────────────────────────────────────────────────────┘
```

`server.js` is the composition root: it opens the database, builds the Express app with `createApp(db)`, and starts listening. Tests call `createDatabase(':memory:')` and exercise domain modules directly, with no HTTP layer.

## Data model

```text
accounts
  id, code (unique), name, type, normal_balance, description, is_active, created_at
     │ 1
     │
     │ *
journal_lines
  id, entry_id → journal_entries, account_id → accounts,
  description, debit_cents, credit_cents
     │ *
     │
     │ 1
journal_entries
  id, entry_date, memo, reference, created_at

contacts
  id, name, kind, email, phone, address, notes, created_at
     │ 1
     │
     │ *            (contact_id is ON DELETE SET NULL)
invoices
  id, number (unique), contact_id → contacts,
  issue_date, due_date, status, notes, total_cents,
  journal_entry_id → journal_entries,
  paid_date, payment_entry_id → journal_entries,
  void_entry_id → journal_entries,
  created_at
     │ 1
     │
     │ *
invoice_lines
  id, invoice_id → invoices, description, quantity,
  unit_price_cents, amount_cents

settings
  key (primary key), value
```

### Why these choices

- **`journal_lines` is the single source of truth.** Account balances are always derived by summing lines. There is no stored balance column to fall out of sync.
- **Money is integer cents.** `debit_cents` and `credit_cents` are integers with `CHECK` constraints and a `CHECK` that forbids both being positive on one line. Floating-point never enters the ledger.
- **Entries are immutable.** `PATCH` only changes `date`, `memo`, and `reference`. Changing amounts means deleting and reposting, which keeps the audit trail honest.
- **Invoices reference journal entries, not the other way around.** `journal_entry_id`, `payment_entry_id`, and `void_entry_id` let an invoice point at the entries it generated without coupling the ledger to invoicing.
- **Settings are key/value.** Adding a preference does not require a schema change to the settings table.

## Module responsibilities

| Module          | Responsibility                                                                 |
| --------------- | ------------------------------------------------------------------------------ |
| `src/db.js`     | Opens SQLite, sets pragmas, runs migrations, seeds accounts and settings.       |
| `src/app.js`    | Builds Express, maps HTTP to domain calls, serves static files, handles errors.  |
| `src/accounts.js` | Account CRUD plus balance aggregation and normal-balance display.             |
| `src/entries.js` | Journal validation, balanced posting in a transaction, listing, deletion.      |
| `src/reports.js` | Trial balance, income statement, balance sheet, dashboard summary.              |
| `src/invoices.js` | Invoice CRUD, posting, payment recording, voiding with reversals.             |
| `src/contacts.js` | Customer and vendor CRUD.                                                      |
| `src/settings.js` | Whitelisted company profile reads and writes.                                 |
| `src/validation.js` | Text, date, integer, and boolean normalization with `400` errors.           |
| `src/errors.js` | `httpError(status, message)` and `assert(condition, status, message)`.           |
| `public/app.js` | Hash router, views, forms, API client, rendering.                              |

## Request lifecycle

1. The browser requests a hash route such as `#/reports`.
2. `public/app.js` renders the view and calls `/api/...` with `fetch`.
3. Express parses JSON, invokes a route handler.
4. The handler calls a domain function with the shared `db` handle.
5. Domain functions validate inputs, run prepared statements, and may wrap writes in `db.transaction(...)`.
6. Results return as JSON. Thrown errors carry a `status` and become `{ "error": "..." }`.
7. The frontend re-renders from fresh data. There is no client-side cache to invalidate.

## Accounting invariants

These are enforced in code, not just convention:

- An entry has at least two lines.
- Each line has exactly one of debit or credit, and it is a non-negative integer.
- Total debits equal total credits, and the total is greater than zero.
- Every referenced account exists and is active.
- Posting happens inside a transaction; partial entries cannot exist.
- Deleting an account with journal lines is rejected.
- Deleting an entry cascades to its lines.

## Money math

- The API and database use **cents** (`debit_cents`, `credit_cents`, `unit_price_cents`, `amount_cents`, `total_cents`).
- Invoice line amounts use `Math.round(quantity * unit_price_cents)`.
- The browser converts dollars to cents with a string-safe parser and back with `Intl.NumberFormat`.
- Balance math uses only integer addition and subtraction.

## Report formulas

For an account, define `net = debit_cents - credit_cents`.

| Report            | Computation                                                                 |
| ----------------- | --------------------------------------------------------------------------- |
| Trial balance     | Per account, net all lines up to `as_of`. Put `net > 0` in the debit column and `net < 0` (as `-net`) in the credit column. Totals must match. |
| Income statement  | Revenue = sum over revenue accounts of `credit - debit`. Expenses = sum over expense accounts of `debit - credit`. Net income = revenue − expenses. |
| Balance sheet     | Assets = sum over asset accounts of `debit - credit`. Liabilities = `credit - debit`. Equity = `credit - debit`. Current earnings = all-time revenue − expenses through `as_of`. Total equity includes current earnings. Balanced when assets = liabilities + total equity. |
| Dashboard         | Balance sheet values plus month-to-date income statement values, cash from accounts `1000` and `1010`, recent entries, and record counts. |

Using net balances per account means contra accounts work without special cases: accumulated depreciation nets against assets, owner's draws nets against equity, and a refund debits revenue.

## Invoice state machine

```text
draft ──post──▶ sent ──payment──▶ paid
  │              │
  └──void────────┴──void──▶ void
```

- `post` writes Debit Accounts Receivable / Credit Sales Revenue and records `journal_entry_id`.
- `payment` writes Debit Cash or Bank / Credit Accounts Receivable and records `payment_entry_id` and `paid_date`.
- `void` on a posted invoice writes a reversing entry (every debit and credit swapped) and records `void_entry_id`.
- A paid invoice cannot be voided, and an invoice with ledger activity cannot be deleted. This protects the audit trail.

## Error handling

Domain functions throw `httpError(status, message)`. Express's error middleware reads `error.status`, logs only `5xx` errors, and responds with JSON. The frontend surfaces the message in a toast or inline form error, so users see the same message the API returns.

## Migrations

`src/db.js` uses SQLite's `PRAGMA user_version`. Version `1` creates the full schema. To add a version:

```js
const version = db.pragma('user_version', { simple: true });
if (version < 2) {
  db.exec('ALTER TABLE ...');
  db.pragma('user_version = 2');
}
```

Migrations run at startup inside `createDatabase`, so tests and the real app share the same path.

## Testing strategy

- `test/ledger.test.js` covers seeding, balanced and unbalanced entries, inactive accounts, deletion rules, and contacts.
- `test/reports.test.js` covers trial balance, income statement, balance sheet balance checks, invoice posting, payment, voiding, and the dashboard.
- Every test uses an in-memory database and closes it afterward.

Run with:

```bash
npm test
```

## Extension points

- **New reports:** add a function in `src/reports.js` and a route in `src/app.js`.
- **New account metadata:** add a column via a `user_version` migration and map it in `accounts.js`.
- **Recurring entries or budgets:** add tables in a migration and a domain module; reuse `createEntry` for posting.
- **Multi-user auth:** add middleware in `src/app.js` and a users table; the domain layer is already separated from HTTP.
- **CSV export:** add a route that streams rows from report functions.

## Deliberate non-goals

- No bank feeds, payroll, or tax filing integrations.
- No multi-currency ledger. Settings has a display currency, but the ledger assumes one currency.
- No client-side framework or bundler.
- No background jobs. The server is a single synchronous process, which keeps the books consistent.
