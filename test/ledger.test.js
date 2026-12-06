import test from 'node:test';
import assert from 'node:assert/strict';
import { createDatabase } from '../src/db.js';
import { listAccounts, createAccount, deleteAccount } from '../src/accounts.js';
import { createEntry, deleteEntry, getEntry, listEntries } from '../src/entries.js';
import { createContact, deleteContact, listContacts, updateContact } from '../src/contacts.js';

function setup(t) {
  const db = createDatabase(':memory:');
  t.after(() => db.close());
  return db;
}

function accountId(db, code) {
  return db.prepare('SELECT id FROM accounts WHERE code = ?').get(code).id;
}

function balancedEntry(db, debitCode, creditCode, cents) {
  return createEntry(db, {
    date: '2026-01-15',
    memo: 'Test entry',
    lines: [
      { account_id: accountId(db, debitCode), debit_cents: cents, credit_cents: 0 },
      { account_id: accountId(db, creditCode), debit_cents: 0, credit_cents: cents },
    ],
  });
}

test('seeds a standard chart of accounts', (t) => {
  const db = setup(t);
  const accounts = listAccounts(db);
  assert.ok(accounts.length >= 20);
  assert.ok(accounts.some((account) => account.code === '1000' && account.type === 'asset'));
  assert.ok(accounts.some((account) => account.code === '4000' && account.type === 'revenue'));
});

test('creates a balanced journal entry and reports totals', (t) => {
  const db = setup(t);
  const entry = balancedEntry(db, '1000', '3000', 250000);
  assert.equal(entry.lines.length, 2);
  assert.equal(entry.total_debit_cents, 250000);
  assert.equal(entry.total_credit_cents, 250000);
  assert.equal(listEntries(db).length, 1);
});

test('rejects an unbalanced journal entry', (t) => {
  const db = setup(t);
  assert.throws(
    () =>
      createEntry(db, {
        date: '2026-01-15',
        lines: [
          { account_id: accountId(db, '1000'), debit_cents: 1000, credit_cents: 0 },
          { account_id: accountId(db, '4000'), debit_cents: 0, credit_cents: 900 },
        ],
      }),
    (error) => error.status === 400 && /not balanced/i.test(error.message)
  );
});

test('rejects a line with both a debit and a credit', (t) => {
  const db = setup(t);
  assert.throws(
    () =>
      createEntry(db, {
        date: '2026-01-15',
        lines: [
          { account_id: accountId(db, '1000'), debit_cents: 1000, credit_cents: 1000 },
          { account_id: accountId(db, '4000'), debit_cents: 0, credit_cents: 0 },
        ],
      }),
    (error) => error.status === 400
  );
});

test('rejects posting to an inactive account', (t) => {
  const db = setup(t);
  const account = createAccount(db, {
    code: '1999',
    name: 'Dormant Account',
    type: 'asset',
    is_active: false,
  });
  assert.throws(
    () =>
      createEntry(db, {
        date: '2026-01-15',
        lines: [
          { account_id: account.id, debit_cents: 500, credit_cents: 0 },
          { account_id: accountId(db, '4000'), debit_cents: 0, credit_cents: 500 },
        ],
      }),
    (error) => error.status === 400 && /inactive/i.test(error.message)
  );
});

test('refuses to delete an account that has activity', (t) => {
  const db = setup(t);
  balancedEntry(db, '1000', '3000', 1000);
  assert.throws(
    () => deleteAccount(db, accountId(db, '1000')),
    (error) => error.status === 409
  );
});

test('deleting an entry also removes its lines', (t) => {
  const db = setup(t);
  const entry = balancedEntry(db, '1000', '3000', 1000);
  deleteEntry(db, entry.id);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM journal_lines').get().count, 0);
  assert.throws(() => getEntry(db, entry.id), (error) => error.status === 404);
});

test('manages contacts', (t) => {
  const db = setup(t);
  const contact = createContact(db, { name: 'Acme Corp', kind: 'customer', email: 'ap@acme.test' });
  assert.equal(contact.name, 'Acme Corp');
  assert.equal(listContacts(db).length, 1);

  const updated = updateContact(db, contact.id, { name: 'Acme Corporation' });
  assert.equal(updated.name, 'Acme Corporation');

  deleteContact(db, contact.id);
  assert.equal(listContacts(db).length, 0);
});
