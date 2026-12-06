import { httpError, notFound } from './errors.js';
import { cleanText, normalizeDate, optionalDate, toCents, toId } from './validation.js';

function mapEntry(row) {
  return {
    id: row.id,
    date: row.entry_date,
    memo: row.memo,
    reference: row.reference,
    created_at: row.created_at,
    line_count: row.line_count ?? 0,
    total_debit_cents: row.total_debit_cents ?? 0,
    total_credit_cents: row.total_credit_cents ?? 0,
    total_cents: row.total_debit_cents ?? 0,
  };
}

function mapLine(row) {
  return {
    id: row.id,
    account_id: row.account_id,
    account_code: row.account_code,
    account_name: row.account_name,
    account_type: row.account_type,
    description: row.description,
    debit_cents: row.debit_cents,
    credit_cents: row.credit_cents,
  };
}

export function listEntries(db, { from, to, search, limit = 200, offset = 0 } = {}) {
  const conditions = [];
  const params = [];

  if (from) {
    conditions.push('e.entry_date >= ?');
    params.push(normalizeDate(from, 'from'));
  }
  if (to) {
    conditions.push('e.entry_date <= ?');
    params.push(normalizeDate(to, 'to'));
  }
  if (search) {
    conditions.push('(e.memo LIKE ? OR e.reference LIKE ?)');
    const term = `%${cleanText(search, 100)}%`;
    params.push(term, term);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const safeLimit = Math.min(Math.max(Number(limit) || 200, 1), 500);
  const safeOffset = Math.max(Number(offset) || 0, 0);

  const rows = db
    .prepare(
      `SELECT e.*,
        COUNT(l.id) AS line_count,
        COALESCE(SUM(l.debit_cents), 0) AS total_debit_cents,
        COALESCE(SUM(l.credit_cents), 0) AS total_credit_cents
      FROM journal_entries e
      LEFT JOIN journal_lines l ON l.entry_id = e.id
      ${where}
      GROUP BY e.id
      ORDER BY e.entry_date DESC, e.id DESC
      LIMIT ? OFFSET ?`
    )
    .all(...params, safeLimit, safeOffset);

  return rows.map(mapEntry);
}

export function getEntry(db, id) {
  const row = db
    .prepare(
      `SELECT e.*,
        COUNT(l.id) AS line_count,
        COALESCE(SUM(l.debit_cents), 0) AS total_debit_cents,
        COALESCE(SUM(l.credit_cents), 0) AS total_credit_cents
      FROM journal_entries e
      LEFT JOIN journal_lines l ON l.entry_id = e.id
      WHERE e.id = ?
      GROUP BY e.id`
    )
    .get(id);
  if (!row) throw notFound('Journal entry');

  const lines = db
    .prepare(
      `SELECT l.*, a.code AS account_code, a.name AS account_name, a.type AS account_type
      FROM journal_lines l
      JOIN accounts a ON a.id = l.account_id
      WHERE l.entry_id = ?
      ORDER BY l.id`
    )
    .all(id)
    .map(mapLine);

  return { ...mapEntry(row), lines };
}

function normalizeLines(lines) {
  if (!Array.isArray(lines) || lines.length < 2) {
    throw httpError(400, 'A journal entry needs at least two lines.');
  }

  let totalDebit = 0;
  let totalCredit = 0;

  const normalized = lines.map((line, index) => {
    const position = index + 1;
    const accountId = toId(line.account_id, `Line ${position} account`);
    const debit = toCents(line.debit_cents ?? 0, `Line ${position} debit`);
    const credit = toCents(line.credit_cents ?? 0, `Line ${position} credit`);

    if (debit > 0 && credit > 0) {
      throw httpError(400, `Line ${position} cannot have both a debit and a credit.`);
    }
    if (debit === 0 && credit === 0) {
      throw httpError(400, `Line ${position} needs a debit or credit amount.`);
    }

    totalDebit += debit;
    totalCredit += credit;

    return {
      account_id: accountId,
      description: cleanText(line.description, 300),
      debit_cents: debit,
      credit_cents: credit,
    };
  });

  if (totalDebit !== totalCredit) {
    throw httpError(400, 'Entry is not balanced. Total debits must equal total credits.');
  }
  if (totalDebit === 0) {
    throw httpError(400, 'Entry amounts must be greater than zero.');
  }

  return normalized;
}

function assertAccountsPostable(db, accountIds) {
  const unique = [...new Set(accountIds)];
  const placeholders = unique.map(() => '?').join(', ');
  const rows = db
    .prepare(`SELECT id, code, is_active FROM accounts WHERE id IN (${placeholders})`)
    .all(...unique);

  if (rows.length !== unique.length) {
    throw httpError(400, 'One or more lines reference an unknown account.');
  }
  const inactive = rows.find((row) => !row.is_active);
  if (inactive) {
    throw httpError(400, `Account ${inactive.code} is inactive and cannot be posted to.`);
  }
}

export function createEntry(db, input) {
  const date = normalizeDate(input.date);
  const memo = cleanText(input.memo, 500);
  const reference = cleanText(input.reference, 100);
  const lines = normalizeLines(input.lines);
  assertAccountsPostable(db, lines.map((line) => line.account_id));

  const insertEntry = db.prepare(
    'INSERT INTO journal_entries (entry_date, memo, reference) VALUES (?, ?, ?)'
  );
  const insertLine = db.prepare(
    'INSERT INTO journal_lines (entry_id, account_id, description, debit_cents, credit_cents) VALUES (?, ?, ?, ?, ?)'
  );

  const transaction = db.transaction(() => {
    const info = insertEntry.run(date, memo, reference);
    const entryId = info.lastInsertRowid;
    for (const line of lines) {
      insertLine.run(entryId, line.account_id, line.description, line.debit_cents, line.credit_cents);
    }
    return entryId;
  });

  const id = transaction();
  return getEntry(db, id);
}

export function updateEntryMeta(db, id, input) {
  const existing = getEntry(db, id);
  const date = input.date === undefined ? existing.date : normalizeDate(input.date);
  const memo = input.memo === undefined ? existing.memo : cleanText(input.memo, 500);
  const reference =
    input.reference === undefined ? existing.reference : cleanText(input.reference, 100);
  db.prepare('UPDATE journal_entries SET entry_date = ?, memo = ?, reference = ? WHERE id = ?').run(
    date,
    memo,
    reference,
    id
  );
  return getEntry(db, id);
}

export function deleteEntry(db, id) {
  getEntry(db, id);
  db.prepare('DELETE FROM journal_entries WHERE id = ?').run(id);
}

export { optionalDate };
