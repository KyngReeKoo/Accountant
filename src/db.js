import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';

const here = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(here, '..');

export const DEFAULT_DB_PATH = path.join(projectRoot, 'data', 'accountant.db');

export const ACCOUNT_TYPES = ['asset', 'liability', 'equity', 'revenue', 'expense'];

export const DEFAULT_ACCOUNTS = [
  { code: '1000', name: 'Cash', type: 'asset', normal_balance: 'debit', description: 'Physical cash on hand.' },
  { code: '1010', name: 'Bank Account', type: 'asset', normal_balance: 'debit', description: 'Primary business checking account.' },
  { code: '1020', name: 'Accounts Receivable', type: 'asset', normal_balance: 'debit', description: 'Money owed by customers.' },
  { code: '1200', name: 'Inventory', type: 'asset', normal_balance: 'debit', description: 'Goods held for sale.' },
  { code: '1500', name: 'Equipment', type: 'asset', normal_balance: 'debit', description: 'Machinery, computers, and tools.' },
  { code: '1510', name: 'Accumulated Depreciation', type: 'asset', normal_balance: 'credit', description: 'Contra-asset for equipment depreciation.' },
  { code: '2000', name: 'Accounts Payable', type: 'liability', normal_balance: 'credit', description: 'Bills owed to vendors.' },
  { code: '2100', name: 'Sales Tax Payable', type: 'liability', normal_balance: 'credit', description: 'Sales tax collected but not remitted.' },
  { code: '2200', name: 'Payroll Liabilities', type: 'liability', normal_balance: 'credit', description: 'Wages and taxes owed to employees and agencies.' },
  { code: '2500', name: 'Loans Payable', type: 'liability', normal_balance: 'credit', description: 'Long-term debt.' },
  { code: '3000', name: "Owner's Equity", type: 'equity', normal_balance: 'credit', description: 'Capital contributed by the owner.' },
  { code: '3100', name: "Owner's Draws", type: 'equity', normal_balance: 'debit', description: 'Contra-equity for owner withdrawals.' },
  { code: '3900', name: 'Retained Earnings', type: 'equity', normal_balance: 'credit', description: 'Accumulated profits retained in the business.' },
  { code: '4000', name: 'Sales Revenue', type: 'revenue', normal_balance: 'credit', description: 'Income from goods sold.' },
  { code: '4100', name: 'Service Revenue', type: 'revenue', normal_balance: 'credit', description: 'Income from services rendered.' },
  { code: '4900', name: 'Other Income', type: 'revenue', normal_balance: 'credit', description: 'Interest and miscellaneous income.' },
  { code: '5000', name: 'Cost of Goods Sold', type: 'expense', normal_balance: 'debit', description: 'Direct cost of goods sold.' },
  { code: '6000', name: 'Rent Expense', type: 'expense', normal_balance: 'debit', description: 'Office or store rent.' },
  { code: '6100', name: 'Utilities Expense', type: 'expense', normal_balance: 'debit', description: 'Power, water, and internet.' },
  { code: '6200', name: 'Salaries and Wages', type: 'expense', normal_balance: 'debit', description: 'Employee compensation.' },
  { code: '6300', name: 'Advertising', type: 'expense', normal_balance: 'debit', description: 'Marketing and promotion.' },
  { code: '6400', name: 'Office Supplies', type: 'expense', normal_balance: 'debit', description: 'Consumable office materials.' },
  { code: '6500', name: 'Professional Fees', type: 'expense', normal_balance: 'debit', description: 'Legal and accounting services.' },
  { code: '6900', name: 'Miscellaneous Expense', type: 'expense', normal_balance: 'debit', description: 'Small uncategorized expenses.' },
];

const DEFAULT_SETTINGS = {
  company_name: 'Accountant Demo Co.',
  currency: 'USD',
  fiscal_year_start: '01-01',
  address: '',
  email: '',
  phone: '',
  tax_id: '',
};

const SCHEMA_V1 = `
CREATE TABLE accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('asset', 'liability', 'equity', 'revenue', 'expense')),
  normal_balance TEXT NOT NULL CHECK (normal_balance IN ('debit', 'credit')),
  description TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE journal_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entry_date TEXT NOT NULL,
  memo TEXT NOT NULL DEFAULT '',
  reference TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE journal_lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entry_id INTEGER NOT NULL REFERENCES journal_entries(id) ON DELETE CASCADE,
  account_id INTEGER NOT NULL REFERENCES accounts(id),
  description TEXT NOT NULL DEFAULT '',
  debit_cents INTEGER NOT NULL DEFAULT 0 CHECK (debit_cents >= 0),
  credit_cents INTEGER NOT NULL DEFAULT 0 CHECK (credit_cents >= 0),
  CHECK (debit_cents = 0 OR credit_cents = 0)
);

CREATE INDEX idx_journal_lines_entry ON journal_lines(entry_id);
CREATE INDEX idx_journal_lines_account ON journal_lines(account_id);
CREATE INDEX idx_journal_entries_date ON journal_entries(entry_date);

CREATE TABLE contacts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('customer', 'vendor', 'both')) DEFAULT 'customer',
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE invoices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  number TEXT NOT NULL UNIQUE,
  contact_id INTEGER REFERENCES contacts(id) ON DELETE SET NULL,
  issue_date TEXT NOT NULL,
  due_date TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK (status IN ('draft', 'sent', 'paid', 'void')) DEFAULT 'draft',
  notes TEXT NOT NULL DEFAULT '',
  total_cents INTEGER NOT NULL DEFAULT 0,
  journal_entry_id INTEGER REFERENCES journal_entries(id) ON DELETE SET NULL,
  paid_date TEXT NOT NULL DEFAULT '',
  payment_entry_id INTEGER REFERENCES journal_entries(id) ON DELETE SET NULL,
  void_entry_id INTEGER REFERENCES journal_entries(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE invoice_lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  description TEXT NOT NULL DEFAULT '',
  quantity REAL NOT NULL DEFAULT 1,
  unit_price_cents INTEGER NOT NULL DEFAULT 0,
  amount_cents INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX idx_invoice_lines_invoice ON invoice_lines(invoice_id);

CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL DEFAULT ''
);
`;

function migrate(db) {
  const version = db.pragma('user_version', { simple: true });
  if (version < 1) {
    db.exec(SCHEMA_V1);
    db.pragma('user_version = 1');
  }
}

function seed(db) {
  const accountCount = db.prepare('SELECT COUNT(*) AS count FROM accounts').get().count;
  if (accountCount === 0) {
    const insert = db.prepare(
      'INSERT INTO accounts (code, name, type, normal_balance, description) VALUES (?, ?, ?, ?, ?)'
    );
    const insertAll = db.transaction((accounts) => {
      for (const account of accounts) {
        insert.run(account.code, account.name, account.type, account.normal_balance, account.description);
      }
    });
    insertAll(DEFAULT_ACCOUNTS);
  }

  const insertSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    insertSetting.run(key, value);
  }
}

export function createDatabase(filename = DEFAULT_DB_PATH) {
  if (filename !== ':memory:') {
    fs.mkdirSync(path.dirname(filename), { recursive: true });
  }
  const db = new Database(filename);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  migrate(db);
  seed(db);
  return db;
}
