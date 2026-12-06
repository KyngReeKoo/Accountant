import { normalizeDate } from './validation.js';
import { listEntries } from './entries.js';

const ALL_TIME = '9999-12-31';
const BEGINNING = '0000-01-01';

function balanceRows(db, asOf, types) {
  const placeholders = types.map(() => '?').join(', ');
  const rows = db
    .prepare(
      `SELECT a.id, a.code, a.name, a.type, a.normal_balance,
        COALESCE(SUM(CASE WHEN e.entry_date <= ? THEN l.debit_cents ELSE 0 END), 0) AS debit_cents,
        COALESCE(SUM(CASE WHEN e.entry_date <= ? THEN l.credit_cents ELSE 0 END), 0) AS credit_cents
      FROM accounts a
      LEFT JOIN journal_lines l ON l.account_id = a.id
      LEFT JOIN journal_entries e ON e.id = l.entry_id
      WHERE a.type IN (${placeholders})
      GROUP BY a.id
      ORDER BY a.code`
    )
    .all(asOf, asOf, ...types);
  return rows;
}

function signedBalance(row) {
  if (row.type === 'asset' || row.type === 'expense') {
    return row.debit_cents - row.credit_cents;
  }
  return row.credit_cents - row.debit_cents;
}

export function trialBalance(db, { asOf } = {}) {
  const date = asOf ? normalizeDate(asOf, 'asOf') : ALL_TIME;
  const rows = db
    .prepare(
      `SELECT a.id, a.code, a.name, a.type, a.normal_balance,
        COALESCE(SUM(CASE WHEN e.entry_date <= ? THEN l.debit_cents ELSE 0 END), 0) AS debit_cents,
        COALESCE(SUM(CASE WHEN e.entry_date <= ? THEN l.credit_cents ELSE 0 END), 0) AS credit_cents
      FROM accounts a
      LEFT JOIN journal_lines l ON l.account_id = a.id
      LEFT JOIN journal_entries e ON e.id = l.entry_id
      GROUP BY a.id
      ORDER BY a.code`
    )
    .all(date, date);

  const lines = [];
  let totalDebit = 0;
  let totalCredit = 0;

  for (const row of rows) {
    const net = row.debit_cents - row.credit_cents;
    if (net === 0) continue;
    const debitCents = net > 0 ? net : 0;
    const creditCents = net < 0 ? -net : 0;
    totalDebit += debitCents;
    totalCredit += creditCents;
    lines.push({
      account_id: row.id,
      code: row.code,
      name: row.name,
      type: row.type,
      debit_cents: debitCents,
      credit_cents: creditCents,
    });
  }

  return {
    as_of: date === ALL_TIME ? null : date,
    lines,
    totals: { debit_cents: totalDebit, credit_cents: totalCredit },
    balanced: totalDebit === totalCredit,
  };
}

export function incomeStatement(db, { from, to } = {}) {
  const start = from ? normalizeDate(from, 'from') : BEGINNING;
  const end = to ? normalizeDate(to, 'to') : ALL_TIME;

  const rows = db
    .prepare(
      `SELECT a.id, a.code, a.name, a.type,
        COALESCE(SUM(l.debit_cents), 0) AS debit_cents,
        COALESCE(SUM(l.credit_cents), 0) AS credit_cents
      FROM accounts a
      JOIN journal_lines l ON l.account_id = a.id
      JOIN journal_entries e ON e.id = l.entry_id
      WHERE a.type IN ('revenue', 'expense') AND e.entry_date BETWEEN ? AND ?
      GROUP BY a.id
      ORDER BY a.code`
    )
    .all(start, end);

  const revenue = [];
  const expenses = [];
  let totalRevenue = 0;
  let totalExpenses = 0;

  for (const row of rows) {
    const amount = signedBalance(row);
    if (amount === 0) continue;
    const line = {
      account_id: row.id,
      code: row.code,
      name: row.name,
      amount_cents: amount,
    };
    if (row.type === 'revenue') {
      revenue.push(line);
      totalRevenue += amount;
    } else {
      expenses.push(line);
      totalExpenses += amount;
    }
  }

  return {
    from: start === BEGINNING ? null : start,
    to: end === ALL_TIME ? null : end,
    revenue,
    expenses,
    total_revenue_cents: totalRevenue,
    total_expenses_cents: totalExpenses,
    net_income_cents: totalRevenue - totalExpenses,
  };
}

function section(db, asOf, type) {
  const rows = balanceRows(db, asOf, [type]);
  const lines = [];
  let total = 0;
  for (const row of rows) {
    const amount = signedBalance(row);
    if (amount === 0) continue;
    lines.push({
      account_id: row.id,
      code: row.code,
      name: row.name,
      amount_cents: amount,
    });
    total += amount;
  }
  return { lines, total_cents: total };
}

export function balanceSheet(db, { asOf } = {}) {
  const date = asOf ? normalizeDate(asOf, 'asOf') : ALL_TIME;
  const assets = section(db, date, 'asset');
  const liabilities = section(db, date, 'liability');
  const equity = section(db, date, 'equity');

  const earnings = db
    .prepare(
      `SELECT a.type,
        COALESCE(SUM(l.debit_cents), 0) AS debit_cents,
        COALESCE(SUM(l.credit_cents), 0) AS credit_cents
      FROM accounts a
      JOIN journal_lines l ON l.account_id = a.id
      JOIN journal_entries e ON e.id = l.entry_id
      WHERE a.type IN ('revenue', 'expense') AND e.entry_date <= ?
      GROUP BY a.type`
    )
    .all(date);

  let netIncome = 0;
  for (const row of earnings) {
    const amount = signedBalance(row);
    netIncome += row.type === 'revenue' ? amount : -amount;
  }

  const totalEquity = equity.total_cents + netIncome;
  const totalLiabilitiesAndEquity = liabilities.total_cents + totalEquity;

  return {
    as_of: date === ALL_TIME ? null : date,
    assets,
    liabilities,
    equity,
    current_earnings_cents: netIncome,
    total_assets_cents: assets.total_cents,
    total_liabilities_cents: liabilities.total_cents,
    total_equity_cents: totalEquity,
    total_liabilities_and_equity_cents: totalLiabilitiesAndEquity,
    balanced: assets.total_cents === totalLiabilitiesAndEquity,
  };
}

function monthStart(today) {
  return `${today.slice(0, 7)}-01`;
}

export function dashboardSummary(db, { today } = {}) {
  const day = today ? normalizeDate(today, 'today') : new Date().toISOString().slice(0, 10);
  const sheet = balanceSheet(db, { asOf: day });
  const period = incomeStatement(db, { from: monthStart(day), to: day });
  const recentEntries = listEntries(db, { limit: 6 });

  const cash = db
    .prepare(
      `SELECT COALESCE(SUM(l.debit_cents - l.credit_cents), 0) AS cash_cents
      FROM journal_lines l
      JOIN accounts a ON a.id = l.account_id
      JOIN journal_entries e ON e.id = l.entry_id
      WHERE a.code IN ('1000', '1010') AND e.entry_date <= ?`
    )
    .get(day).cash_cents;

  const counts = {
    accounts: db.prepare('SELECT COUNT(*) AS count FROM accounts WHERE is_active = 1').get().count,
    entries: db.prepare('SELECT COUNT(*) AS count FROM journal_entries').get().count,
    contacts: db.prepare('SELECT COUNT(*) AS count FROM contacts').get().count,
    invoices: db.prepare('SELECT COUNT(*) AS count FROM invoices WHERE status <> ?').get('void').count,
  };

  return {
    as_of: day,
    period: { from: monthStart(day), to: day },
    total_assets_cents: sheet.total_assets_cents,
    total_liabilities_cents: sheet.total_liabilities_cents,
    total_equity_cents: sheet.total_equity_cents,
    cash_cents: cash,
    revenue_cents: period.total_revenue_cents,
    expenses_cents: period.total_expenses_cents,
    net_income_cents: period.net_income_cents,
    recent_entries: recentEntries,
    counts,
  };
}
