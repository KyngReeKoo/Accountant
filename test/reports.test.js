import test from 'node:test';
import assert from 'node:assert/strict';
import { createDatabase } from '../src/db.js';
import { createEntry } from '../src/entries.js';
import { balanceSheet, dashboardSummary, incomeStatement, trialBalance } from '../src/reports.js';
import { createContact } from '../src/contacts.js';
import {
  createInvoice,
  getInvoice,
  postInvoice,
  recordInvoicePayment,
  voidInvoice,
} from '../src/invoices.js';

function setup(t) {
  const db = createDatabase(':memory:');
  t.after(() => db.close());
  return db;
}

function accountId(db, code) {
  return db.prepare('SELECT id FROM accounts WHERE code = ?').get(code).id;
}

function post(db, date, debitCode, creditCode, cents, memo = '') {
  return createEntry(db, {
    date,
    memo,
    lines: [
      { account_id: accountId(db, debitCode), debit_cents: cents, credit_cents: 0 },
      { account_id: accountId(db, creditCode), debit_cents: 0, credit_cents: cents },
    ],
  });
}

test('trial balance is balanced and lists the cash account', (t) => {
  const db = setup(t);
  post(db, '2026-02-01', '1000', '3000', 500000, 'Owner investment');
  const report = trialBalance(db, { asOf: '2026-12-31' });
  assert.equal(report.balanced, true);
  assert.equal(report.totals.debit_cents, report.totals.credit_cents);
  assert.ok(report.lines.some((line) => line.code === '1000'));
});

test('income statement separates revenue and expenses', (t) => {
  const db = setup(t);
  post(db, '2026-03-05', '1000', '4000', 50000, 'Sale');
  post(db, '2026-03-06', '6000', '1000', 10000, 'Rent');

  const report = incomeStatement(db, { from: '2026-03-01', to: '2026-03-31' });
  assert.equal(report.total_revenue_cents, 50000);
  assert.equal(report.total_expenses_cents, 10000);
  assert.equal(report.net_income_cents, 40000);
});

test('balance sheet stays in balance after revenue and expenses', (t) => {
  const db = setup(t);
  post(db, '2026-03-05', '1000', '4000', 50000, 'Sale');
  post(db, '2026-03-06', '6000', '1000', 10000, 'Rent');

  const report = balanceSheet(db, { asOf: '2026-12-31' });
  assert.equal(report.balanced, true);
  assert.equal(report.total_assets_cents, 40000);
  assert.equal(report.current_earnings_cents, 40000);
  assert.equal(report.total_assets_cents, report.total_liabilities_and_equity_cents);
});

test('invoice posting and payment flow through the ledger', (t) => {
  const db = setup(t);
  const contact = createContact(db, { name: 'Northwind', kind: 'customer' });

  const invoice = createInvoice(db, {
    contact_id: contact.id,
    issue_date: '2026-04-01',
    due_date: '2026-04-30',
    lines: [
      { description: 'Consulting', quantity: 2, unit_price_cents: 25000 },
      { description: 'Travel', quantity: 1, unit_price_cents: 5000 },
    ],
  });

  assert.equal(invoice.total_cents, 55000);
  assert.equal(invoice.status, 'draft');

  const posted = postInvoice(db, invoice.id);
  assert.equal(posted.status, 'sent');
  assert.ok(posted.journal_entry_id);

  const sheetAfterPost = balanceSheet(db, { asOf: '2026-12-31' });
  assert.equal(sheetAfterPost.total_assets_cents, 55000);
  assert.equal(sheetAfterPost.current_earnings_cents, 55000);
  assert.equal(sheetAfterPost.balanced, true);

  const paid = recordInvoicePayment(db, invoice.id, { date: '2026-04-15' });
  assert.equal(paid.status, 'paid');
  assert.ok(paid.payment_entry_id);
  assert.equal(getInvoice(db, invoice.id).paid_date, '2026-04-15');
});

test('voiding a posted invoice creates a reversing entry', (t) => {
  const db = setup(t);
  const invoice = createInvoice(db, {
    issue_date: '2026-05-01',
    lines: [{ description: 'Service', quantity: 1, unit_price_cents: 12000 }],
  });
  postInvoice(db, invoice.id);
  const voided = voidInvoice(db, invoice.id);
  assert.equal(voided.status, 'void');
  assert.ok(voided.void_entry_id);

  const report = incomeStatement(db, { from: '2026-05-01', to: '2026-12-31' });
  assert.equal(report.total_revenue_cents, 0);
});

test('dashboard summary returns useful counts and balances', (t) => {
  const db = setup(t);
  post(db, '2026-06-01', '1000', '4000', 30000, 'Sale');
  createContact(db, { name: 'Customer One' });

  const summary = dashboardSummary(db, { today: '2026-06-15' });
  assert.equal(summary.total_assets_cents, 30000);
  assert.equal(summary.revenue_cents, 30000);
  assert.equal(summary.counts.entries, 1);
  assert.equal(summary.counts.contacts, 1);
  assert.equal(summary.recent_entries.length, 1);
});
