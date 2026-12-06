# Accountant

A clean, local-first **double-entry bookkeeping** app for small businesses, freelancers, and anyone who wants real books without a subscription.

Accountant runs on your machine, keeps every number in a local SQLite database, and gives you a chart of accounts, a balanced journal, invoices that post straight to the ledger, and the three financial statements that matter: trial balance, income statement, and balance sheet.

- **Zero build step** — the frontend is plain HTML, CSS, and JavaScript served by Express.
- **Exact money** — every amount is stored as whole cents, so reports never drift.
- **Double-entry by design** — debits must equal credits before a transaction is accepted.
- **Local-first** — your data lives in one SQLite file you can back up, copy, or delete.

---

## Table of contents

- [Features](#features)
- [Tech stack](#tech-stack)
- [Quick start](#quick-start)
- [Configuration](#configuration)
- [Project structure](#project-structure)
- [How the accounting works](#how-the-accounting-works)
- [Common workflows](#common-workflows)
- [Scripts](#scripts)
- [Data and backups](#data-and-backups)
- [Security notes](#security-notes)
- [Documentation](#documentation)
- [License](#license)

---

## Features

### Core bookkeeping

- **Chart of accounts** seeded with 24 standard accounts across assets, liabilities, equity, revenue, and expenses.
- **Journal entries** with any number of lines, live debit/credit totals, and hard validation that the entry balances.
- **Account balances** computed from posted activity, with support for contra accounts such as accumulated depreciation and owner's draws.
- **Archive instead of delete** — accounts with activity can be deactivated but never silently removed.

### Reporting

- **Trial balance** as of any date, with a balance check.
- **Income statement** for any date range, separating revenue and expenses.
- **Balance sheet** as of any date, including current earnings, with an assets = liabilities + equity check.
- **Dashboard** with assets, liabilities, equity, cash, month-to-date revenue and expenses, net income, recent entries, and record counts.
- **Print / PDF** styling for reports.

### Invoicing

- Customer and vendor **contacts**.
- Invoices with line items, quantities, unit prices, due dates, and notes.
- **Post an invoice** to create a balanced journal entry: debit Accounts Receivable, credit Sales Revenue.
- **Record a payment** to create: debit Cash/Bank, credit Accounts Receivable.
- **Void an invoice** and automatically reverse any posted ledger entry.
- Draft invoices are editable and deletable; posted invoices are protected.

### Engineering

- REST API with consistent JSON errors.
- Prepared SQL statements everywhere.
- Integer-cents money math.
- `user_version`-based migrations.
- Node test suite covering the ledger, reports, invoices, and contacts.
- No frontend dependencies and no bundler.

---

## Tech stack

| Layer      | Choice                                   |
| ---------- | ---------------------------------------- |
| Runtime    | Node.js 20+                              |
| Server     | Express 4                                |
| Database   | SQLite via `better-sqlite3`              |
| Frontend   | Vanilla HTML, CSS, JavaScript (ES modules) |
| Testing    | `node:test` and `node:assert/strict`     |

---

## Quick start

```bash
git clone https://github.com/KyngReeKoo/Accountant.git
cd Accountant
npm install
npm start
```

Open **http://127.0.0.1:3000**.

On first run the app creates `data/accountant.db` and seeds a standard chart of accounts. The dashboard starts empty so your books stay clean.

### Requirements

- Node.js 20 or newer
- A C++ toolchain only if a prebuilt `better-sqlite3` binary is not available for your platform

---

## Configuration

Environment variables are optional. Copy `.env.example` if you want to keep them in a file and load it with your process manager, or export them directly.

| Variable  | Default              | Purpose                                   |
| --------- | -------------------- | ----------------------------------------- |
| `PORT`    | `3000`               | Port the HTTP server listens on.          |
| `HOST`    | `127.0.0.1`          | Interface to bind. Keep it local by default. |
| `DB_PATH` | `./data/accountant.db` | Location of the SQLite database file.     |

Example:

```bash
PORT=8080 DB_PATH=~/books/accountant.db npm start
```

> The app reads `process.env` directly. It does not load `.env` automatically, so use your shell, a process manager, or `node --env-file=.env server.js`.

---

## Project structure

```text
Accountant/
├── server.js              # Entry point: opens the DB, starts Express
├── src/
│   ├── app.js             # Express app and all API routes
│   ├── db.js              # Schema, migrations, seed data
│   ├── accounts.js        # Chart of accounts logic
│   ├── entries.js         # Journal entry validation and posting
│   ├── reports.js         # Trial balance, income statement, balance sheet, dashboard
│   ├── invoices.js        # Invoices, posting, payments, voiding
│   ├── contacts.js        # Customer and vendor management
│   ├── settings.js        # Company profile
│   ├── validation.js      # Dates, text, integers, cents
│   └── errors.js          # HTTP error helpers
├── public/
│   ├── index.html         # App shell
│   ├── styles.css         # Design system and print styles
│   └── app.js             # Single-page frontend
├── test/
│   ├── ledger.test.js     # Accounts, entries, contacts
│   └── reports.test.js    # Reports and invoice flows
├── data/                  # SQLite database (gitignored)
├── API.md                 # Endpoint reference
├── ARCHITECTURE.md        # Data model and design decisions
├── CONTRIBUTING.md        # Development guide
├── CHANGELOG.md           # Release history
└── LICENSE                # MIT
```

---

## How the accounting works

Accountant uses **double-entry bookkeeping**. Every transaction is a set of lines, and each line touches one account with either a debit or a credit.

The hard rule:

```text
sum(debits) === sum(credits)
```

A journal entry is rejected unless it has at least two lines and the debits exactly equal the credits.

### Normal balances

| Account type | Normal balance | Increases with |
| ------------ | -------------- | -------------- |
| Asset        | Debit          | Debit          |
| Expense      | Debit          | Debit          |
| Liability    | Credit         | Credit         |
| Equity       | Credit         | Credit         |
| Revenue      | Credit         | Credit         |

Contra accounts are supported. For example, **Accumulated Depreciation** is an asset with a credit normal balance, and **Owner's Draws** is equity with a debit normal balance.

### Money

All amounts are stored as integers representing **cents**. The API accepts and returns cents (`debit_cents`, `credit_cents`, `amount_cents`, `total_cents`). The frontend converts to and from dollars for display and input. No floating-point values ever touch the ledger.

### Reports

- **Trial balance**: for each account, net the debits and credits, then place the net in the debit or credit column. Totals must match.
- **Income statement**: revenue = credits minus debits for revenue accounts; expenses = debits minus credits for expense accounts; net income = revenue minus expenses.
- **Balance sheet**: assets = debits minus credits; liabilities and equity = credits minus debits; current earnings (all-time net income through the report date) is added to equity. The balance check compares assets to liabilities plus equity.

---

## Common workflows

### Record an owner investment

Create a journal entry:

- Debit **1000 Cash** for the amount
- Credit **3000 Owner's Equity** for the same amount

### Record a sale and an expense

Sale:

- Debit **1010 Bank Account**
- Credit **4000 Sales Revenue**

Rent:

- Debit **6000 Rent Expense**
- Credit **1010 Bank Account**

### Invoice a customer

1. Add the customer under **Contacts**.
2. Create an invoice under **Invoices** with one or more line items.
3. Click **Post** to create the ledger entry (Debit Accounts Receivable, Credit Sales Revenue).
4. Click **Record payment** to deposit the money (Debit Cash/Bank, Credit Accounts Receivable).
5. If needed, **Void** a posted invoice to automatically create a reversing entry.

---

## Scripts

| Command       | What it does                              |
| ------------- | ----------------------------------------- |
| `npm start`   | Start the server.                         |
| `npm run dev` | Start with `node --watch` for auto-reload. |
| `npm test`    | Run the full test suite.                  |

Run the tests:

```bash
npm test
```

Expected result: all tests pass, including balance checks and invoice flows.

---

## Data and backups

Your books live in a single SQLite file, by default:

```text
data/accountant.db
```

To back up:

1. Stop the server so the write-ahead log is flushed, then copy the file, **or**
2. Use SQLite's online backup (`sqlite3 data/accountant.db ".backup backup.db"`).

The `data/` directory is ignored by git so your books never get committed by accident. Restore by placing a database file back at `DB_PATH` and starting the app.

To start fresh, stop the server and remove the database file. The schema and standard chart of accounts will be recreated on the next start.

---

## Security notes

- The server binds to **127.0.0.1** by default and has **no authentication**. Do not expose it to the public internet as-is. If you need remote access, put it behind a reverse proxy with TLS and authentication.
- All SQL uses prepared statements.
- Request bodies are limited to 1 MB.
- The app does not collect telemetry or call external services.

---

## Documentation

- [API.md](API.md) — every endpoint, with payloads and examples.
- [ARCHITECTURE.md](ARCHITECTURE.md) — data model, invariants, and design decisions.
- [CONTRIBUTING.md](CONTRIBUTING.md) — local development and pull request checklist.
- [CHANGELOG.md](CHANGELOG.md) — release history.

---

## License

MIT. See [LICENSE](LICENSE).
