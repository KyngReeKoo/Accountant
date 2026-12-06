import { cleanText } from './validation.js';

const ALLOWED_KEYS = [
  'company_name',
  'currency',
  'fiscal_year_start',
  'address',
  'email',
  'phone',
  'tax_id',
];

export function getSettings(db) {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const settings = {};
  for (const row of rows) settings[row.key] = row.value;
  return settings;
}

export function updateSettings(db, input) {
  const upsert = db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  );
  const transaction = db.transaction(() => {
    for (const key of ALLOWED_KEYS) {
      if (input[key] === undefined) continue;
      upsert.run(key, cleanText(input[key], 500));
    }
  });
  transaction();
  return getSettings(db);
}
