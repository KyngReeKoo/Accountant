import { ACCOUNT_TYPES } from './db.js';
import { httpError, notFound } from './errors.js';
import { cleanText, requireText, toBoolean } from './validation.js';

const NORMAL_BALANCE_BY_TYPE = {
  asset: 'debit',
  expense: 'debit',
  liability: 'credit',
  equity: 'credit',
  revenue: 'credit',
};

function validateType(type) {
  if (!ACCOUNT_TYPES.includes(type)) {
    throw httpError(400, `Account type must be one of: ${ACCOUNT_TYPES.join(', ')}.`);
  }
  return type;
}

function validateNormalBalance(value, type) {
  const balance = value ?? NORMAL_BALANCE_BY_TYPE[type];
  if (balance !== 'debit' && balance !== 'credit') {
    throw httpError(400, 'Normal balance must be debit or credit.');
  }
  return balance;
}

function mapAccount(row) {
  const debit = row.total_debit_cents ?? 0;
  const credit = row.total_credit_cents ?? 0;
  const balance = debit - credit;
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    type: row.type,
    normal_balance: row.normal_balance,
    description: row.description,
    is_active: Boolean(row.is_active),
    created_at: row.created_at,
    total_debit_cents: debit,
    total_credit_cents: credit,
    balance_cents: balance,
    display_balance_cents: row.normal_balance === 'debit' ? balance : -balance,
  };
}

const ACCOUNT_SELECT = `
  SELECT a.*,
    COALESCE(SUM(l.debit_cents), 0) AS total_debit_cents,
    COALESCE(SUM(l.credit_cents), 0) AS total_credit_cents
  FROM accounts a
  LEFT JOIN journal_lines l ON l.account_id = a.id
`;

export function listAccounts(db, { includeInactive = true } = {}) {
  const hasFilter = !includeInactive;
  const where = hasFilter ? 'WHERE a.is_active = 1' : '';
  const rows = db
    .prepare(`${ACCOUNT_SELECT} ${where} GROUP BY a.id ORDER BY a.code`)
    .all();
  return rows.map(mapAccount);
}

export function getAccount(db, id) {
  const row = db
    .prepare(`${ACCOUNT_SELECT} WHERE a.id = ? GROUP BY a.id`)
    .get(id);
  if (!row) throw notFound('Account');
  return mapAccount(row);
}

export function getAccountRaw(db, id) {
  const row = db.prepare('SELECT * FROM accounts WHERE id = ?').get(id);
  if (!row) throw notFound('Account');
  return row;
}

export function createAccount(db, input) {
  const code = requireText(input.code, 'Account code', 20);
  const name = requireText(input.name, 'Account name', 120);
  const type = validateType(cleanText(input.type, 20));
  const normalBalance = validateNormalBalance(cleanText(input.normal_balance, 10) || null, type);
  const description = cleanText(input.description, 500);
  const isActive = toBoolean(input.is_active, true);

  const duplicate = db.prepare('SELECT id FROM accounts WHERE code = ?').get(code);
  if (duplicate) throw httpError(409, `Account code ${code} is already in use.`);

  const info = db
    .prepare(
      'INSERT INTO accounts (code, name, type, normal_balance, description, is_active) VALUES (?, ?, ?, ?, ?, ?)'
    )
    .run(code, name, type, normalBalance, description, isActive ? 1 : 0);
  return getAccount(db, info.lastInsertRowid);
}

export function updateAccount(db, id, input) {
  const existing = getAccountRaw(db, id);
  const code = input.code === undefined ? existing.code : requireText(input.code, 'Account code', 20);
  const name = input.name === undefined ? existing.name : requireText(input.name, 'Account name', 120);
  const type = input.type === undefined ? existing.type : validateType(cleanText(input.type, 20));
  const normalBalance =
    input.normal_balance === undefined
      ? existing.normal_balance
      : validateNormalBalance(cleanText(input.normal_balance, 10) || null, type);
  const description =
    input.description === undefined ? existing.description : cleanText(input.description, 500);
  const isActive = input.is_active === undefined ? Boolean(existing.is_active) : toBoolean(input.is_active);

  const duplicate = db.prepare('SELECT id FROM accounts WHERE code = ? AND id <> ?').get(code, id);
  if (duplicate) throw httpError(409, `Account code ${code} is already in use.`);

  db.prepare(
    'UPDATE accounts SET code = ?, name = ?, type = ?, normal_balance = ?, description = ?, is_active = ? WHERE id = ?'
  ).run(code, name, type, normalBalance, description, isActive ? 1 : 0, id);
  return getAccount(db, id);
}

export function deleteAccount(db, id) {
  getAccountRaw(db, id);
  const used = db.prepare('SELECT COUNT(*) AS count FROM journal_lines WHERE account_id = ?').get(id).count;
  if (used > 0) {
    throw httpError(409, 'This account has journal activity. Deactivate it instead of deleting it.');
  }
  db.prepare('DELETE FROM accounts WHERE id = ?').run(id);
}
