# Changelog

All notable changes to this project are documented here. The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and this project follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2026-12-06

### Added

- Double-entry journal with at least two lines, single-sided line enforcement, and strict debit = credit validation.
- Standard chart of accounts with 24 seeded accounts across assets, liabilities, equity, revenue, and expenses, including contra accounts.
- Account management: create, edit, deactivate, and delete (only when there is no journal activity).
- Account balances derived from posted lines, with normal-balance display.
- Trial balance as of any date, with a balance check.
- Income statement for any date range with revenue, expenses, and net income.
- Balance sheet as of any date with current earnings and an assets = liabilities + equity check.
- Dashboard with assets, liabilities, equity, cash, month-to-date revenue and expenses, net income, recent entries, and record counts.
- Contacts for customers and vendors.
- Invoices with line items, quantities, unit prices, due dates, and notes.
- Posting invoices to the ledger (Debit Accounts Receivable / Credit Sales Revenue).
- Recording invoice payments (Debit Cash or Bank / Credit Accounts Receivable).
- Voiding invoices with automatic reversing journal entries.
- Company profile settings, including currency and fiscal year start.
- REST API with consistent JSON errors, documented in `API.md`.
- Plain HTML/CSS/JavaScript single-page frontend with a zero-build workflow.
- Print / PDF styling for financial reports.
- SQLite storage with `user_version` migrations, WAL mode, and foreign keys enabled.
- Test suite covering the ledger, reports, invoices, and contacts.

### Security

- Binds to `127.0.0.1` by default.
- Prepared statements for all SQL.
- Request body size limited to 1 MB.
