import { httpError } from './errors.js';

export function cleanText(value, maxLength = 500) {
  if (value === null || value === undefined) return '';
  return String(value).trim().slice(0, maxLength);
}

export function requireText(value, field, maxLength = 200) {
  const text = cleanText(value, maxLength);
  if (text.length === 0) throw httpError(400, `${field} is required.`);
  return text;
}

export function toInteger(value, field, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (!Number.isInteger(number)) throw httpError(400, `${field} must be a whole number.`);
  if (number < min || number > max) throw httpError(400, `${field} is out of range.`);
  return number;
}

export function toCents(value, field) {
  return toInteger(value, field, { min: 0 });
}

export function normalizeDate(value, field = 'date') {
  const text = cleanText(value, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    throw httpError(400, `${field} must be in YYYY-MM-DD format.`);
  }
  const parsed = new Date(`${text}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== text) {
    throw httpError(400, `${field} is not a valid calendar date.`);
  }
  return text;
}

export function optionalDate(value, field = 'date') {
  const text = cleanText(value, 10);
  return text === '' ? '' : normalizeDate(text, field);
}

export function toBoolean(value, fallback = true) {
  if (value === undefined || value === null) return fallback;
  if (typeof value === 'boolean') return value;
  if (value === 1 || value === '1' || value === 'true') return true;
  if (value === 0 || value === '0' || value === 'false') return false;
  throw httpError(400, 'Expected a boolean value.');
}

export function toId(value, field = 'id') {
  return toInteger(value, field, { min: 1 });
}
