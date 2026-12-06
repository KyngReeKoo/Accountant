import { httpError, notFound } from './errors.js';
import { createEntry, getEntry } from './entries.js';
import { cleanText, normalizeDate, optionalDate, requireText, toCents, toId } from './validation.js';

const STATUSES = ['draft', 'sent', 'paid', 'void'];

function today() {
  return new Date().toISOString().slice(0, 10);
}

function mapInvoice(row) {
  return {
    id: row.id,
    number: row.number,
    contact_id: row.contact_id,
    contact_name: row.contact_name ?? null,
    issue_date: row.issue_date,
    due_date: row.due_date,
    status: row.status,
    notes: row.notes,
    total_cents: row.total_cents,
    journal_entry_id: row.journal_entry_id,
    paid_date: row.paid_date,
    payment_entry_id: row.payment_entry_id,
    void_entry_id: row.void_entry_id,
    created_at: row.created_at,
  };
}

function mapLine(row) {
  return {
    id: row.id,
    description: row.description,
    quantity: row.quantity,
    unit_price_cents: row.unit_price_cents,
    amount_cents: row.amount_cents,
  };
}

function accountByCode(db, code) {
  const account = db.prepare('SELECT * FROM accounts WHERE code = ?').get(code);
  if (!account) {
    throw httpError(400, `Chart of accounts is missing account ${code}. Add it before posting.`);
  }
  return account;
}

function assertContact(db, contactId) {
  if (contactId === null) return;
  const contact = db.prepare('SELECT id FROM contacts WHERE id = ?').get(contactId);
  if (!contact) throw httpError(400, 'Selected contact does not exist.');
}

export function nextInvoiceNumber(db) {
  const used = new Set(db.prepare('SELECT number FROM invoices').all().map((row) => row.number));
  let n = 1;
  let candidate = '';
  do {
    candidate = `INV-${String(n).padStart(4, '0')}`;
    n += 1;
  } while (used.has(candidate));
  return candidate;
}

export function listInvoices(db, { status } = {}) {
  const params = [];
  let where = '';
  if (status) {
    if (!STATUSES.includes(status)) throw httpError(400, 'Unknown invoice status.');
    where = 'WHERE i.status = ?';
    params.push(status);
  }
  return db
    .prepare(
      `SELECT i.*, c.name AS contact_name
      FROM invoices i
      LEFT JOIN contacts c ON c.id = i.contact_id
      ${where}
      ORDER BY i.issue_date DESC, i.id DESC`
    )
    .all(...params)
    .map(mapInvoice);
}

export function getInvoice(db, id) {
  const row = db
    .prepare(
      `SELECT i.*, c.name AS contact_name
      FROM invoices i
      LEFT JOIN contacts c ON c.id = i.contact_id
      WHERE i.id = ?`
    )
    .get(id);
  if (!row) throw notFound('Invoice');
  const lines = db
    .prepare('SELECT * FROM invoice_lines WHERE invoice_id = ? ORDER BY id')
    .all(id)
    .map(mapLine);
  return { ...mapInvoice(row), lines };
}

function normalizeLines(lines) {
  if (!Array.isArray(lines) || lines.length === 0) {
    throw httpError(400, 'An invoice needs at least one line.');
  }
  return lines.map((line, index) => {
    const position = index + 1;
    const description = requireText(line.description, `Line ${position} description`, 300);
    const quantity = Number(line.quantity ?? 1);
    if (!Number.isFinite(quantity) || quantity <= 0) {
      throw httpError(400, `Line ${position} quantity must be greater than zero.`);
    }
    const unitPrice = toCents(line.unit_price_cents ?? 0, `Line ${position} unit price`);
    return {
      description,
      quantity,
      unit_price_cents: unitPrice,
      amount_cents: Math.round(quantity * unitPrice),
    };
  });
}

function totalOf(lines) {
  return lines.reduce((sum, line) => sum + line.amount_cents, 0);
}

export function createInvoice(db, input) {
  const number = input.number ? requireText(input.number, 'Invoice number', 40) : nextInvoiceNumber(db);
  const duplicate = db.prepare('SELECT id FROM invoices WHERE number = ?').get(number);
  if (duplicate) throw httpError(409, `Invoice number ${number} is already in use.`);

  const contactId =
    input.contact_id === undefined || input.contact_id === null || input.contact_id === ''
      ? null
      : toId(input.contact_id, 'contact');
  assertContact(db, contactId);

  const issueDate = normalizeDate(input.issue_date ?? today(), 'issue date');
  const dueDate = optionalDate(input.due_date, 'due date');
  const notes = cleanText(input.notes, 1000);
  const lines = normalizeLines(input.lines);
  const total = totalOf(lines);

  const insertInvoice = db.prepare(
    `INSERT INTO invoices (number, contact_id, issue_date, due_date, notes, total_cents)
    VALUES (?, ?, ?, ?, ?, ?)`
  );
  const insertLine = db.prepare(
    'INSERT INTO invoice_lines (invoice_id, description, quantity, unit_price_cents, amount_cents) VALUES (?, ?, ?, ?, ?)'
  );

  const transaction = db.transaction(() => {
    const info = insertInvoice.run(number, contactId, issueDate, dueDate, notes, total);
    const invoiceId = info.lastInsertRowid;
    for (const line of lines) {
      insertLine.run(invoiceId, line.description, line.quantity, line.unit_price_cents, line.amount_cents);
    }
    return invoiceId;
  });

  return getInvoice(db, transaction());
}

export function updateInvoice(db, id, input) {
  const existing = getInvoice(db, id);
  if (existing.status !== 'draft') {
    throw httpError(409, 'Only draft invoices can be edited.');
  }

  const number = input.number === undefined ? existing.number : requireText(input.number, 'Invoice number', 40);
  const duplicate = db.prepare('SELECT id FROM invoices WHERE number = ? AND id <> ?').get(number, id);
  if (duplicate) throw httpError(409, `Invoice number ${number} is already in use.`);

  let contactId = existing.contact_id;
  if ('contact_id' in input) {
    contactId =
      input.contact_id === null || input.contact_id === ''
        ? null
        : toId(input.contact_id, 'contact');
    assertContact(db, contactId);
  }

  const issueDate =
    input.issue_date === undefined ? existing.issue_date : normalizeDate(input.issue_date, 'issue date');
  const dueDate = input.due_date === undefined ? existing.due_date : optionalDate(input.due_date, 'due date');
  const notes = input.notes === undefined ? existing.notes : cleanText(input.notes, 1000);
  const lines = input.lines === undefined ? existing.lines : normalizeLines(input.lines);
  const total = totalOf(lines);

  const transaction = db.transaction(() => {
    db.prepare(
      'UPDATE invoices SET number = ?, contact_id = ?, issue_date = ?, due_date = ?, notes = ?, total_cents = ? WHERE id = ?'
    ).run(number, contactId, issueDate, dueDate, notes, total, id);
    if (input.lines !== undefined) {
      db.prepare('DELETE FROM invoice_lines WHERE invoice_id = ?').run(id);
      const insertLine = db.prepare(
        'INSERT INTO invoice_lines (invoice_id, description, quantity, unit_price_cents, amount_cents) VALUES (?, ?, ?, ?, ?)'
      );
      for (const line of lines) {
        insertLine.run(id, line.description, line.quantity, line.unit_price_cents, line.amount_cents);
      }
    }
  });
  transaction();
  return getInvoice(db, id);
}

export function postInvoice(db, id) {
  const invoice = getInvoice(db, id);
  if (invoice.status === 'void') throw httpError(409, 'A void invoice cannot be posted.');
  if (invoice.journal_entry_id) throw httpError(409, 'This invoice is already posted to the ledger.');
  if (invoice.total_cents <= 0) throw httpError(400, 'Invoice total must be greater than zero.');

  const receivable = accountByCode(db, '1020');
  const revenue = accountByCode(db, '4000');

  const entry = createEntry(db, {
    date: invoice.issue_date,
    memo: `Invoice ${invoice.number}${invoice.contact_name ? ` - ${invoice.contact_name}` : ''}`,
    reference: invoice.number,
    lines: [
      {
        account_id: receivable.id,
        description: invoice.number,
        debit_cents: invoice.total_cents,
        credit_cents: 0,
      },
      {
        account_id: revenue.id,
        description: invoice.number,
        debit_cents: 0,
        credit_cents: invoice.total_cents,
      },
    ],
  });

  db.prepare('UPDATE invoices SET status = ?, journal_entry_id = ? WHERE id = ?').run(
    invoice.status === 'draft' ? 'sent' : invoice.status,
    entry.id,
    id
  );
  return getInvoice(db, id);
}

export function recordInvoicePayment(db, id, input = {}) {
  const invoice = getInvoice(db, id);
  if (!invoice.journal_entry_id) throw httpError(409, 'Post the invoice before recording a payment.');
  if (invoice.status === 'void') throw httpError(409, 'A void invoice cannot receive a payment.');
  if (invoice.payment_entry_id) throw httpError(409, 'This invoice is already marked as paid.');

  const paymentDate = normalizeDate(input.date ?? today(), 'payment date');
  const paymentAccount =
    input.payment_account_id === undefined
      ? accountByCode(db, '1000')
      : db.prepare('SELECT * FROM accounts WHERE id = ?').get(toId(input.payment_account_id, 'payment account'));
  if (!paymentAccount) throw httpError(400, 'Payment account does not exist.');

  const receivable = accountByCode(db, '1020');

  const entry = createEntry(db, {
    date: paymentDate,
    memo: `Payment received for ${invoice.number}`,
    reference: invoice.number,
    lines: [
      {
        account_id: paymentAccount.id,
        description: invoice.number,
        debit_cents: invoice.total_cents,
        credit_cents: 0,
      },
      {
        account_id: receivable.id,
        description: invoice.number,
        debit_cents: 0,
        credit_cents: invoice.total_cents,
      },
    ],
  });

  db.prepare(
    'UPDATE invoices SET status = ?, paid_date = ?, payment_entry_id = ? WHERE id = ?'
  ).run('paid', paymentDate, entry.id, id);
  return getInvoice(db, id);
}

export function voidInvoice(db, id) {
  const invoice = getInvoice(db, id);
  if (invoice.status === 'void') throw httpError(409, 'This invoice is already void.');
  if (invoice.payment_entry_id) {
    throw httpError(409, 'This invoice has a payment applied. Reverse the payment first.');
  }

  let voidEntryId = invoice.void_entry_id;
  if (invoice.journal_entry_id && !voidEntryId) {
    const original = getEntry(db, invoice.journal_entry_id);
    const reversal = original.lines.map((line) => ({
      account_id: line.account_id,
      description: `Void ${invoice.number}`,
      debit_cents: line.credit_cents,
      credit_cents: line.debit_cents,
    }));
    const entry = createEntry(db, {
      date: today(),
      memo: `Void invoice ${invoice.number}${invoice.contact_name ? ` - ${invoice.contact_name}` : ''}`,
      reference: invoice.number,
      lines: reversal,
    });
    voidEntryId = entry.id;
  }

  db.prepare('UPDATE invoices SET status = ?, void_entry_id = ? WHERE id = ?').run('void', voidEntryId, id);
  return getInvoice(db, id);
}

export function deleteInvoice(db, id) {
  const invoice = getInvoice(db, id);
  if (invoice.journal_entry_id || invoice.payment_entry_id || invoice.void_entry_id) {
    throw httpError(409, 'Only invoices with no ledger activity can be deleted. Void it instead.');
  }
  db.prepare('DELETE FROM invoices WHERE id = ?').run(id);
}
