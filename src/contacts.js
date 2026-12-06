import { notFound, httpError } from './errors.js';
import { cleanText, requireText } from './validation.js';

const KINDS = ['customer', 'vendor', 'both'];

function mapContact(row) {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    email: row.email,
    phone: row.phone,
    address: row.address,
    notes: row.notes,
    created_at: row.created_at,
  };
}

function validateKind(value, fallback = 'customer') {
  const kind = cleanText(value, 10) || fallback;
  if (!KINDS.includes(kind)) throw httpError(400, `Contact kind must be one of: ${KINDS.join(', ')}.`);
  return kind;
}

export function listContacts(db, { search, kind } = {}) {
  const conditions = [];
  const params = [];
  if (search) {
    conditions.push('(name LIKE ? OR email LIKE ? OR phone LIKE ?)');
    const term = `%${cleanText(search, 100)}%`;
    params.push(term, term, term);
  }
  if (kind) {
    conditions.push('kind = ?');
    params.push(validateKind(kind));
  }
  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  return db
    .prepare(`SELECT * FROM contacts ${where} ORDER BY name COLLATE NOCASE`)
    .all(...params)
    .map(mapContact);
}

export function getContact(db, id) {
  const row = db.prepare('SELECT * FROM contacts WHERE id = ?').get(id);
  if (!row) throw notFound('Contact');
  return mapContact(row);
}

export function createContact(db, input) {
  const name = requireText(input.name, 'Contact name', 160);
  const kind = validateKind(input.kind);
  const email = cleanText(input.email, 200);
  const phone = cleanText(input.phone, 60);
  const address = cleanText(input.address, 500);
  const notes = cleanText(input.notes, 1000);
  const info = db
    .prepare(
      'INSERT INTO contacts (name, kind, email, phone, address, notes) VALUES (?, ?, ?, ?, ?, ?)'
    )
    .run(name, kind, email, phone, address, notes);
  return getContact(db, info.lastInsertRowid);
}

export function updateContact(db, id, input) {
  const existing = getContact(db, id);
  const name = input.name === undefined ? existing.name : requireText(input.name, 'Contact name', 160);
  const kind = input.kind === undefined ? existing.kind : validateKind(input.kind);
  const email = input.email === undefined ? existing.email : cleanText(input.email, 200);
  const phone = input.phone === undefined ? existing.phone : cleanText(input.phone, 60);
  const address = input.address === undefined ? existing.address : cleanText(input.address, 500);
  const notes = input.notes === undefined ? existing.notes : cleanText(input.notes, 1000);
  db.prepare(
    'UPDATE contacts SET name = ?, kind = ?, email = ?, phone = ?, address = ?, notes = ? WHERE id = ?'
  ).run(name, kind, email, phone, address, notes, id);
  return getContact(db, id);
}

export function deleteContact(db, id) {
  getContact(db, id);
  db.prepare('DELETE FROM contacts WHERE id = ?').run(id);
}
