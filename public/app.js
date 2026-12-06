const state = {
  meta: null,
  settings: {},
  accounts: [],
  contacts: [],
};

const viewEl = document.getElementById('view');
const toastEl = document.getElementById('toast');
const modalEl = document.getElementById('modal');

let currencyCache = { code: null, formatter: null };

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => {
    const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    return map[character];
  });
}

function capitalize(value) {
  const text = String(value ?? '');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function currencyCode() {
  return state.settings.currency || 'USD';
}

function money(cents) {
  const code = currencyCode();
  if (currencyCache.code !== code) {
    let formatter;
    try {
      formatter = new Intl.NumberFormat(undefined, { style: 'currency', currency: code });
    } catch (error) {
      formatter = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD' });
    }
    currencyCache = { code, formatter };
  }
  return currencyCache.formatter.format((Number(cents) || 0) / 100);
}

function moneyInput(cents) {
  return ((Number(cents) || 0) / 100).toFixed(2);
}

function parseMoney(value) {
  if (value === null || value === undefined) return 0;
  const text = String(value).replace(/[^0-9.\-]/g, '').trim();
  if (text === '' || text === '-' || text === '.' || text === '-.') return 0;
  const number = Number(text);
  return Number.isFinite(number) ? Math.round(number * 100) : NaN;
}

function formatDate(value) {
  if (!value) return '—';
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

function todayISO() {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

function yearStartISO() {
  return `${new Date().getFullYear()}-01-01`;
}

function qs(value) {
  return encodeURIComponent(value ?? '');
}

async function api(path, options = {}) {
  const { method = 'GET', body } = options;
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(`/api${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (response.status === 204) return null;
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || `Request failed (${response.status}).`);
  }
  return data;
}

let toastTimer = null;
function showToast(message, type = 'success') {
  toastEl.textContent = message;
  toastEl.className = `toast show${type === 'error' ? ' error' : ''}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.className = 'toast';
  }, 3200);
}

function setHeader(title, subtitle, actions = '') {
  document.getElementById('page-title').textContent = title;
  document.getElementById('page-subtitle').textContent = subtitle || '';
  document.getElementById('topbar-actions').innerHTML = actions;
}

function markNav(route) {
  document.querySelectorAll('#nav a').forEach((link) => {
    link.classList.toggle('active', link.dataset.route === route);
  });
}

function updateCompanyLabel() {
  const label = document.getElementById('company-label');
  label.textContent = state.settings.company_name || 'Double-entry books';
}

function emptyState(title, text) {
  return `<div class="empty"><h2>${escapeHtml(title)}</h2><p>${escapeHtml(text)}</p></div>`;
}

function typeBadge(type) {
  return `<span class="badge type-${escapeHtml(type)}">${escapeHtml(capitalize(type))}</span>`;
}

function statusBadge(status) {
  return `<span class="badge status-${escapeHtml(status)}">${escapeHtml(capitalize(status))}</span>`;
}

function balancedBadge(balanced) {
  return balanced
    ? '<span class="badge ok">Balanced</span>'
    : '<span class="badge warn">Out of balance</span>';
}

function kpi(label, value, hint, accent = false) {
  return `<article class="kpi${accent ? ' accent' : ''}">
    <div class="label">${escapeHtml(label)}</div>
    <div class="value">${escapeHtml(value)}</div>
    <div class="hint">${escapeHtml(hint)}</div>
  </article>`;
}

function formToObject(form) {
  const data = {};
  for (const [key, value] of new FormData(form).entries()) data[key] = value;
  return data;
}

function openModal({ title, body, submitLabel = 'Save', onSubmit = null }) {
  const footer = onSubmit
    ? `<button type="button" class="btn ghost" data-close>Cancel</button>
       <button type="submit" class="btn primary">${escapeHtml(submitLabel)}</button>`
    : `<button type="button" class="btn" data-close>Close</button>`;

  modalEl.innerHTML = `<form class="modal-form" novalidate>
    <div class="modal-head">
      <h2>${escapeHtml(title)}</h2>
      <button type="button" class="icon-btn" data-close aria-label="Close">×</button>
    </div>
    <div class="modal-body">${body}<div class="form-error" id="modal-error"></div></div>
    <div class="modal-foot">${footer}</div>
  </form>`;

  const form = modalEl.querySelector('form');
  const errorEl = form.querySelector('#modal-error');

  modalEl.querySelectorAll('[data-close]').forEach((button) => {
    button.addEventListener('click', () => modalEl.close());
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!onSubmit) return;
    errorEl.classList.remove('show');
    const submitButton = form.querySelector('button[type="submit"]');
    const originalLabel = submitButton.textContent;
    submitButton.disabled = true;
    submitButton.textContent = 'Saving…';
    try {
      await onSubmit(form);
      modalEl.close();
    } catch (error) {
      errorEl.textContent = error.message;
      errorEl.classList.add('show');
      submitButton.disabled = false;
      submitButton.textContent = originalLabel;
    }
  });

  modalEl.showModal();
  const firstField = form.querySelector('input, select, textarea');
  if (firstField) firstField.focus();
  return form;
}

async function refresh() {
  await renderRoute();
}

const views = {
  dashboard: dashboardView,
  accounts: accountsView,
  journal: journalView,
  reports: reportsView,
  invoices: invoicesView,
  contacts: contactsView,
  settings: settingsView,
};

async function renderRoute() {
  const route = (location.hash.replace(/^#\/?/, '') || 'dashboard').split('?')[0];
  const name = Object.prototype.hasOwnProperty.call(views, route) ? route : 'dashboard';
  markNav(name);
  viewEl.innerHTML = '<div class="panel"><div class="empty"><p>Loading…</p></div></div>';
  try {
    await views[name]();
  } catch (error) {
    viewEl.innerHTML = `<div class="panel"><div class="empty"><h2>Unable to load this page</h2><p>${escapeHtml(
      error.message
    )}</p></div></div>`;
  }
}

async function dashboardView() {
  setHeader(
    'Dashboard',
    'A live snapshot of your books',
    '<button class="btn primary" data-action="new-entry">New journal entry</button>'
  );
  const data = await api('/dashboard');
  const entries = data.recent_entries || [];

  const entryRows = entries
    .map(
      (entry) => `<tr>
        <td>${escapeHtml(formatDate(entry.date))}</td>
        <td>
          <div class="strong">${escapeHtml(entry.memo || '—')}</div>
          <div class="muted">${entry.line_count} lines${entry.reference ? ` · ${escapeHtml(entry.reference)}` : ''}</div>
        </td>
        <td class="num">${escapeHtml(money(entry.total_cents))}</td>
        <td class="num"><button class="btn small ghost" data-action="view-entry" data-id="${entry.id}">View</button></td>
      </tr>`
    )
    .join('');

  viewEl.innerHTML = `
    <div class="kpi-grid">
      ${kpi('Total assets', money(data.total_assets_cents), `Cash on hand ${money(data.cash_cents)}`)}
      ${kpi('Liabilities', money(data.total_liabilities_cents), 'Bills and debts owed')}
      ${kpi('Equity', money(data.total_equity_cents), 'Owner stake including earnings')}
      ${kpi('Net income · month to date', money(data.net_income_cents), `${money(data.revenue_cents)} revenue minus ${money(data.expenses_cents)} expenses`, true)}
    </div>
    <div class="split">
      <section class="panel">
        <div class="panel-head">
          <h2>Recent journal entries</h2>
          <a class="link" href="#/journal">Open journal</a>
        </div>
        ${
          entries.length > 0
            ? `<div class="table-wrap"><table class="table">
                <thead><tr><th>Date</th><th>Memo</th><th class="num">Amount</th><th></th></tr></thead>
                <tbody>${entryRows}</tbody>
              </table></div>`
            : emptyState('No journal entries yet', 'Post your first balanced transaction to start the books.')
        }
      </section>
      <div class="stack">
        <section class="panel">
          <div class="panel-head">
            <h2>This month</h2>
            <span class="muted">${escapeHtml(formatDate(data.period.from))} – ${escapeHtml(formatDate(data.period.to))}</span>
          </div>
          <div class="panel-body">
            <div class="mini-stats">
              <div class="mini-row"><span class="k">Revenue</span><span class="v debit">${escapeHtml(money(data.revenue_cents))}</span></div>
              <div class="mini-row"><span class="k">Expenses</span><span class="v credit">${escapeHtml(money(data.expenses_cents))}</span></div>
              <div class="mini-row"><span class="k">Net income</span><span class="v">${escapeHtml(money(data.net_income_cents))}</span></div>
            </div>
            <div class="equation">Assets = Liabilities + Equity<br>${escapeHtml(money(data.total_assets_cents))} = ${escapeHtml(money(data.total_liabilities_cents))} + ${escapeHtml(money(data.total_equity_cents))}</div>
          </div>
        </section>
        <section class="panel">
          <div class="panel-head"><h2>At a glance</h2></div>
          <div class="panel-body">
            <div class="mini-stats">
              <div class="mini-row"><span class="k">Active accounts</span><span class="v">${data.counts.accounts}</span></div>
              <div class="mini-row"><span class="k">Journal entries</span><span class="v">${data.counts.entries}</span></div>
              <div class="mini-row"><span class="k">Contacts</span><span class="v">${data.counts.contacts}</span></div>
              <div class="mini-row"><span class="k">Invoices</span><span class="v">${data.counts.invoices}</span></div>
            </div>
          </div>
        </section>
      </div>
    </div>`;
}

async function accountsView() {
  setHeader(
    'Chart of accounts',
    'The backbone of your double-entry system',
    '<button class="btn primary" data-action="new-account">Add account</button>'
  );
  const accounts = await api('/accounts');
  state.accounts = accounts;
  const activeCount = accounts.filter((account) => account.is_active).length;

  const rows = accounts
    .map(
      (account) => `<tr>
        <td class="mono">${escapeHtml(account.code)}</td>
        <td>
          <div class="strong">${escapeHtml(account.name)}</div>
          ${account.description ? `<div class="muted">${escapeHtml(account.description)}</div>` : ''}
        </td>
        <td>${typeBadge(account.type)}</td>
        <td class="num ${account.normal_balance === 'debit' ? 'debit' : 'credit'}">${escapeHtml(money(account.display_balance_cents))}</td>
        <td>${account.is_active ? '<span class="badge ok">Active</span>' : '<span class="badge">Inactive</span>'}</td>
        <td class="num">
          <div class="row-actions">
            <button class="btn small ghost" data-action="edit-account" data-id="${account.id}">Edit</button>
            <button class="btn small danger" data-action="delete-account" data-id="${account.id}">Delete</button>
          </div>
        </td>
      </tr>`
    )
    .join('');

  viewEl.innerHTML = `<section class="panel">
    <div class="panel-head">
      <h2>Accounts</h2>
      <span class="muted">${activeCount} active · ${accounts.length} total</span>
    </div>
    ${
      accounts.length > 0
        ? `<div class="table-wrap"><table class="table">
            <thead><tr><th>Code</th><th>Account</th><th>Type</th><th class="num">Balance</th><th>Status</th><th></th></tr></thead>
            <tbody>${rows}</tbody>
          </table></div>`
        : emptyState('No accounts yet', 'Add your first account to begin bookkeeping.')
    }
  </section>`;
}

function accountTypeOptions(selected) {
  return ['asset', 'liability', 'equity', 'revenue', 'expense']
    .map((type) => `<option value="${type}"${type === selected ? ' selected' : ''}>${capitalize(type)}</option>`)
    .join('');
}

function normalBalanceOptions(selected) {
  return ['debit', 'credit']
    .map((balance) => `<option value="${balance}"${balance === selected ? ' selected' : ''}>${capitalize(balance)}</option>`)
    .join('');
}

async function openAccountModal(account) {
  const isEdit = Boolean(account);
  openModal({
    title: isEdit ? `Edit ${account.name}` : 'Add account',
    submitLabel: isEdit ? 'Save account' : 'Create account',
    body: `
      <div class="form-grid">
        <div class="field">
          <label>Code</label>
          <input name="code" required value="${isEdit ? escapeHtml(account.code) : ''}" placeholder="e.g. 1030" />
          <span class="help">A unique identifier. Codes usually follow a numbering scheme.</span>
        </div>
        <div class="field">
          <label>Name</label>
          <input name="name" required value="${isEdit ? escapeHtml(account.name) : ''}" placeholder="e.g. Savings Account" />
        </div>
        <div class="field">
          <label>Type</label>
          <select name="type">${accountTypeOptions(isEdit ? account.type : 'asset')}</select>
        </div>
        <div class="field">
          <label>Normal balance</label>
          <select name="normal_balance">${normalBalanceOptions(isEdit ? account.normal_balance : 'debit')}</select>
        </div>
        <div class="field full">
          <label>Description</label>
          <textarea name="description" placeholder="Optional note about this account">${isEdit ? escapeHtml(account.description) : ''}</textarea>
        </div>
        <div class="field full">
          <label><input type="checkbox" name="is_active" ${!isEdit || account.is_active ? 'checked' : ''} /> Active account</label>
        </div>
      </div>`,
    onSubmit: async (form) => {
      const values = formToObject(form);
      const payload = {
        code: values.code,
        name: values.name,
        type: values.type,
        normal_balance: values.normal_balance,
        description: values.description,
        is_active: form.querySelector('[name="is_active"]').checked,
      };
      if (isEdit) {
        await api(`/accounts/${account.id}`, { method: 'PUT', body: payload });
        showToast('Account updated.');
      } else {
        await api('/accounts', { method: 'POST', body: payload });
        showToast('Account created.');
      }
      await refresh();
    },
  });

  const form = modalEl.querySelector('form');
  const typeSelect = form.querySelector('[name="type"]');
  const balanceSelect = form.querySelector('[name="normal_balance"]');
  typeSelect.addEventListener('change', () => {
    const defaults = { asset: 'debit', expense: 'debit', liability: 'credit', equity: 'credit', revenue: 'credit' };
    balanceSelect.value = defaults[typeSelect.value] || 'debit';
  });
}

async function editAccountById(id) {
  const account = await api(`/accounts/${id}`);
  await openAccountModal(account);
}

async function deleteAccountById(id) {
  if (!window.confirm('Delete this account? Accounts with journal activity cannot be deleted.')) return;
  await api(`/accounts/${id}`, { method: 'DELETE' });
  showToast('Account deleted.');
  await refresh();
}

async function journalView() {
  setHeader(
    'Journal',
    'Every transaction balances to the cent',
    '<button class="btn primary" data-action="new-entry">New entry</button>'
  );
  const [entries, accounts] = await Promise.all([api('/entries'), api('/accounts')]);
  state.accounts = accounts;

  const rows = entries
    .map(
      (entry) => `<tr>
        <td>${escapeHtml(formatDate(entry.date))}</td>
        <td>
          <div class="strong">${escapeHtml(entry.memo || '—')}</div>
          <div class="muted">${entry.reference ? `${escapeHtml(entry.reference)} · ` : ''}${entry.line_count} lines</div>
        </td>
        <td class="num">${escapeHtml(money(entry.total_cents))}</td>
        <td class="num">
          <div class="row-actions">
            <button class="btn small ghost" data-action="view-entry" data-id="${entry.id}">View</button>
            <button class="btn small danger" data-action="delete-entry" data-id="${entry.id}">Delete</button>
          </div>
        </td>
      </tr>`
    )
    .join('');

  viewEl.innerHTML = `<section class="panel">
    <div class="panel-head"><h2>Journal entries</h2><span class="muted">${entries.length} shown</span></div>
    ${
      entries.length > 0
        ? `<div class="table-wrap"><table class="table">
            <thead><tr><th>Date</th><th>Memo</th><th class="num">Amount</th><th></th></tr></thead>
            <tbody>${rows}</tbody>
          </table></div>`
        : emptyState('The journal is empty', 'Post a balanced entry to record your first transaction.')
    }
  </section>`;
}

function entryLineRow(accounts) {
  const options = accounts
    .map((account) => `<option value="${account.id}">${escapeHtml(`${account.code} — ${account.name}`)}</option>`)
    .join('');
  return `<div class="line-row" data-line>
    <select class="line-account" aria-label="Account">${options}</select>
    <input class="line-desc" placeholder="Description (optional)" aria-label="Description" />
    <input class="line-debit" inputmode="decimal" placeholder="0.00" aria-label="Debit" />
    <input class="line-credit" inputmode="decimal" placeholder="0.00" aria-label="Credit" />
    <button type="button" class="icon-btn" data-remove-line aria-label="Remove line">×</button>
  </div>`;
}

function updateEntryTotals(form) {
  const rows = [...form.querySelectorAll('[data-line]')];
  let debit = 0;
  let credit = 0;
  for (const row of rows) {
    const debitValue = parseMoney(row.querySelector('.line-debit').value);
    const creditValue = parseMoney(row.querySelector('.line-credit').value);
    if (Number.isFinite(debitValue)) debit += debitValue;
    if (Number.isFinite(creditValue)) credit += creditValue;
  }
  const balanced = debit === credit && debit > 0;
  const box = form.querySelector('#entry-totals');
  if (!box) return;
  box.classList.toggle('balanced', balanced);
  box.innerHTML = `<span>${balanced ? '<span class="badge ok">Balanced</span>' : '<span class="badge warn">Not balanced</span>'}</span>
    <div class="totals-figures">
      <span>Debits <strong class="debit">${escapeHtml(money(debit))}</strong></span>
      <span>Credits <strong class="credit">${escapeHtml(money(credit))}</strong></span>
    </div>`;
}

function collectEntryLines(form) {
  const rows = [...form.querySelectorAll('[data-line]')];
  const lines = [];
  for (const row of rows) {
    const debitText = row.querySelector('.line-debit').value.trim();
    const creditText = row.querySelector('.line-credit').value.trim();
    if (debitText === '' && creditText === '') continue;
    const debit = parseMoney(debitText);
    const credit = parseMoney(creditText);
    if (!Number.isFinite(debit) || !Number.isFinite(credit)) {
      throw new Error('Please enter valid amounts.');
    }
    if (debit < 0 || credit < 0) throw new Error('Amounts cannot be negative.');
    if (debit > 0 && credit > 0) throw new Error('A line can have a debit or a credit, not both.');
    lines.push({
      account_id: Number(row.querySelector('.line-account').value),
      description: row.querySelector('.line-desc').value.trim(),
      debit_cents: debit,
      credit_cents: credit,
    });
  }
  if (lines.length < 2) throw new Error('Add at least two lines with amounts.');
  const totalDebit = lines.reduce((sum, line) => sum + line.debit_cents, 0);
  const totalCredit = lines.reduce((sum, line) => sum + line.credit_cents, 0);
  if (totalDebit !== totalCredit) throw new Error('Total debits must equal total credits.');
  if (totalDebit === 0) throw new Error('Entry amounts must be greater than zero.');
  return lines;
}

function wireEntryForm(form, accounts) {
  const container = form.querySelector('#entry-lines');
  const addButton = form.querySelector('#add-line');

  addButton.addEventListener('click', () => {
    container.insertAdjacentHTML('beforeend', entryLineRow(accounts));
    updateEntryTotals(form);
  });

  container.addEventListener('input', (event) => {
    const input = event.target;
    const row = input.closest('[data-line]');
    if (input.classList.contains('line-debit') && input.value.trim() !== '') {
      row.querySelector('.line-credit').value = '';
    }
    if (input.classList.contains('line-credit') && input.value.trim() !== '') {
      row.querySelector('.line-debit').value = '';
    }
    updateEntryTotals(form);
  });

  container.addEventListener('click', (event) => {
    const button = event.target.closest('[data-remove-line]');
    if (!button) return;
    if (container.querySelectorAll('[data-line]').length <= 2) return;
    button.closest('[data-line]').remove();
    updateEntryTotals(form);
  });

  updateEntryTotals(form);
}

async function openEntryModal() {
  const accounts = state.accounts.length > 0 ? state.accounts : await api('/accounts');
  const active = accounts.filter((account) => account.is_active);
  if (active.length < 2) {
    showToast('Add at least two active accounts before posting entries.', 'error');
    return;
  }

  openModal({
    title: 'New journal entry',
    submitLabel: 'Post entry',
    body: `
      <div class="form-grid">
        <div class="field">
          <label>Date</label>
          <input type="date" name="date" required value="${todayISO()}" />
        </div>
        <div class="field">
          <label>Reference</label>
          <input name="reference" placeholder="Optional, e.g. check #1042" />
        </div>
        <div class="field full">
          <label>Memo</label>
          <input name="memo" placeholder="What is this transaction for?" />
        </div>
      </div>
      <div class="section-label">Lines</div>
      <div class="line-table">
        <div class="line-table-head"><span>Account</span><span>Description</span><span class="num">Debit</span><span class="num">Credit</span><span></span></div>
        <div id="entry-lines">${entryLineRow(active)}${entryLineRow(active)}</div>
      </div>
      <div style="margin-top: 10px"><button type="button" class="btn small" id="add-line">Add line</button></div>
      <div class="entry-totals" id="entry-totals"></div>`,
    onSubmit: async (form) => {
      const values = formToObject(form);
      const lines = collectEntryLines(form);
      await api('/entries', {
        method: 'POST',
        body: { date: values.date, memo: values.memo, reference: values.reference, lines },
      });
      showToast('Journal entry posted.');
      await refresh();
    },
  });

  wireEntryForm(modalEl.querySelector('form'), active);
}

async function openEntryView(id) {
  const entry = await api(`/entries/${id}`);
  const rows = entry.lines
    .map(
      (line) => `<tr class="ledger-lines">
        <td><span class="mono">${escapeHtml(line.account_code)}</span> ${escapeHtml(line.account_name)}</td>
        <td class="muted">${escapeHtml(line.description || '')}</td>
        <td class="num debit">${line.debit_cents ? escapeHtml(money(line.debit_cents)) : '—'}</td>
        <td class="num credit">${line.credit_cents ? escapeHtml(money(line.credit_cents)) : '—'}</td>
      </tr>`
    )
    .join('');

  openModal({
    title: `Journal entry #${entry.id}`,
    onSubmit: null,
    body: `
      <div class="detail-grid">
        <div><div class="k">Date</div><div class="v">${escapeHtml(formatDate(entry.date))}</div></div>
        <div><div class="k">Reference</div><div class="v">${escapeHtml(entry.reference || '—')}</div></div>
        <div><div class="k">Memo</div><div class="v">${escapeHtml(entry.memo || '—')}</div></div>
        <div><div class="k">Total</div><div class="v">${escapeHtml(money(entry.total_cents))}</div></div>
      </div>
      <div class="table-wrap">
        <table class="table">
          <thead><tr><th>Account</th><th>Description</th><th class="num">Debit</th><th class="num">Credit</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>`,
  });
}

async function deleteEntryById(id) {
  if (!window.confirm('Delete this journal entry? This cannot be undone.')) return;
  await api(`/entries/${id}`, { method: 'DELETE' });
  showToast('Journal entry deleted.');
  await refresh();
}

const reportState = {
  tab: 'trial-balance',
  asOf: todayISO(),
  from: yearStartISO(),
  to: todayISO(),
};

async function reportsView() {
  setHeader(
    'Reports',
    'Trial balance, income statement, and balance sheet',
    '<button class="btn" data-action="print-report">Print / PDF</button>'
  );

  const tabs = [
    ['trial-balance', 'Trial balance'],
    ['income-statement', 'Income statement'],
    ['balance-sheet', 'Balance sheet'],
  ]
    .map(
      ([value, label]) =>
        `<button type="button" class="tab${reportState.tab === value ? ' active' : ''}" data-action="report-tab" data-tab="${value}">${label}</button>`
    )
    .join('');

  viewEl.innerHTML = `<div class="tabs" id="report-tabs">${tabs}</div>
    <section class="panel">
      <div class="toolbar" id="report-toolbar"></div>
      <div id="report-body"></div>
    </section>`;

  await renderReport();
}

function reportLineRows(lines) {
  return lines
    .map(
      (line) => `<tr>
        <td><span class="mono">${escapeHtml(line.code)}</span> ${escapeHtml(line.name)}</td>
        <td class="num">${escapeHtml(money(line.amount_cents))}</td>
      </tr>`
    )
    .join('');
}

async function renderReport() {
  const toolbar = document.getElementById('report-toolbar');
  const body = document.getElementById('report-body');
  if (!toolbar || !body) return;

  if (reportState.tab === 'trial-balance') {
    toolbar.innerHTML = `<div class="field"><label>As of</label><input type="date" id="report-as-of" value="${reportState.asOf}" /></div>`;
    const data = await api(`/reports/trial-balance?as_of=${qs(reportState.asOf)}`);
    const rows = data.lines
      .map(
        (line) => `<tr>
          <td><span class="mono">${escapeHtml(line.code)}</span> ${escapeHtml(line.name)}</td>
          <td class="num debit">${line.debit_cents ? escapeHtml(money(line.debit_cents)) : '—'}</td>
          <td class="num credit">${line.credit_cents ? escapeHtml(money(line.credit_cents)) : '—'}</td>
        </tr>`
      )
      .join('');
    body.innerHTML = `<div class="report-title">
        <div><h2>Trial Balance</h2><div class="period">As of ${escapeHtml(data.as_of ? formatDate(data.as_of) : 'all time')}</div></div>
        ${balancedBadge(data.balanced)}
      </div>
      <div class="report">
        <table>
          <thead><tr><th>Account</th><th>Debit</th><th>Credit</th></tr></thead>
          <tbody>
            ${rows || '<tr><td colspan="3" class="muted">No balances to show.</td></tr>'}
            <tr class="grand"><td>Totals</td><td class="num">${escapeHtml(money(data.totals.debit_cents))}</td><td class="num">${escapeHtml(money(data.totals.credit_cents))}</td></tr>
          </tbody>
        </table>
      </div>`;
    toolbar.querySelector('#report-as-of').addEventListener('change', (event) => {
      reportState.asOf = event.target.value || todayISO();
      renderReport();
    });
    return;
  }

  if (reportState.tab === 'income-statement') {
    toolbar.innerHTML = `<div class="field"><label>From</label><input type="date" id="report-from" value="${reportState.from}" /></div>
      <div class="field"><label>To</label><input type="date" id="report-to" value="${reportState.to}" /></div>`;
    const data = await api(`/reports/income-statement?from=${qs(reportState.from)}&to=${qs(reportState.to)}`);
    body.innerHTML = `<div class="report-title">
        <div><h2>Income Statement</h2><div class="period">${escapeHtml(formatDate(data.from))} – ${escapeHtml(formatDate(data.to))}</div></div>
        <span class="badge ${data.net_income_cents >= 0 ? 'ok' : 'warn'}">Net ${escapeHtml(money(data.net_income_cents))}</span>
      </div>
      <div class="report">
        <div class="report-section">
          <h3>Revenue</h3>
          <table><tbody>
            ${reportLineRows(data.revenue) || '<tr><td class="muted">No revenue recorded.</td><td></td></tr>'}
            <tr class="total"><td>Total revenue</td><td class="num">${escapeHtml(money(data.total_revenue_cents))}</td></tr>
          </tbody></table>
        </div>
        <div class="report-section">
          <h3>Expenses</h3>
          <table><tbody>
            ${reportLineRows(data.expenses) || '<tr><td class="muted">No expenses recorded.</td><td></td></tr>'}
            <tr class="total"><td>Total expenses</td><td class="num">${escapeHtml(money(data.total_expenses_cents))}</td></tr>
          </tbody></table>
        </div>
        <table><tbody>
          <tr class="grand"><td>Net income</td><td class="num">${escapeHtml(money(data.net_income_cents))}</td></tr>
        </tbody></table>
      </div>`;
    toolbar.querySelector('#report-from').addEventListener('change', (event) => {
      reportState.from = event.target.value || yearStartISO();
      renderReport();
    });
    toolbar.querySelector('#report-to').addEventListener('change', (event) => {
      reportState.to = event.target.value || todayISO();
      renderReport();
    });
    return;
  }

  toolbar.innerHTML = `<div class="field"><label>As of</label><input type="date" id="report-as-of" value="${reportState.asOf}" /></div>`;
  const data = await api(`/reports/balance-sheet?as_of=${qs(reportState.asOf)}`);
  body.innerHTML = `<div class="report-title">
      <div><h2>Balance Sheet</h2><div class="period">As of ${escapeHtml(data.as_of ? formatDate(data.as_of) : 'all time')}</div></div>
      ${balancedBadge(data.balanced)}
    </div>
    <div class="report">
      <div class="report-section">
        <h3>Assets</h3>
        <table><tbody>
          ${reportLineRows(data.assets.lines) || '<tr><td class="muted">No assets recorded.</td><td></td></tr>'}
          <tr class="total"><td>Total assets</td><td class="num">${escapeHtml(money(data.total_assets_cents))}</td></tr>
        </tbody></table>
      </div>
      <div class="report-section">
        <h3>Liabilities</h3>
        <table><tbody>
          ${reportLineRows(data.liabilities.lines) || '<tr><td class="muted">No liabilities recorded.</td><td></td></tr>'}
          <tr class="total"><td>Total liabilities</td><td class="num">${escapeHtml(money(data.total_liabilities_cents))}</td></tr>
        </tbody></table>
      </div>
      <div class="report-section">
        <h3>Equity</h3>
        <table><tbody>
          ${reportLineRows(data.equity.lines)}
          <tr><td class="indent">Current earnings</td><td class="num">${escapeHtml(money(data.current_earnings_cents))}</td></tr>
          <tr class="total"><td>Total equity</td><td class="num">${escapeHtml(money(data.total_equity_cents))}</td></tr>
        </tbody></table>
      </div>
      <table><tbody>
        <tr class="grand"><td>Total liabilities and equity</td><td class="num">${escapeHtml(money(data.total_liabilities_and_equity_cents))}</td></tr>
      </tbody></table>
    </div>`;
  toolbar.querySelector('#report-as-of').addEventListener('change', (event) => {
    reportState.asOf = event.target.value || todayISO();
    renderReport();
  });
}

async function invoicesView() {
  setHeader(
    'Invoices',
    'Bill customers and post to the ledger',
    '<button class="btn primary" data-action="new-invoice">New invoice</button>'
  );
  const [invoices, contacts] = await Promise.all([api('/invoices'), api('/contacts')]);
  state.contacts = contacts;

  const rows = invoices
    .map((invoice) => {
      const actions = [];
      actions.push(`<button class="btn small ghost" data-action="view-invoice" data-id="${invoice.id}">View</button>`);
      if (invoice.status === 'draft') {
        actions.push(`<button class="btn small ghost" data-action="edit-invoice" data-id="${invoice.id}">Edit</button>`);
        actions.push(`<button class="btn small" data-action="post-invoice" data-id="${invoice.id}">Post</button>`);
        actions.push(`<button class="btn small danger" data-action="delete-invoice" data-id="${invoice.id}">Delete</button>`);
      }
      if (invoice.status === 'sent') {
        actions.push(`<button class="btn small" data-action="pay-invoice" data-id="${invoice.id}">Record payment</button>`);
      }
      if (invoice.status === 'draft' || invoice.status === 'sent') {
        actions.push(`<button class="btn small danger" data-action="void-invoice" data-id="${invoice.id}">Void</button>`);
      }
      return `<tr>
        <td class="mono">${escapeHtml(invoice.number)}</td>
        <td>${escapeHtml(invoice.contact_name || '—')}</td>
        <td>${escapeHtml(formatDate(invoice.issue_date))}</td>
        <td>${invoice.due_date ? escapeHtml(formatDate(invoice.due_date)) : '—'}</td>
        <td class="num">${escapeHtml(money(invoice.total_cents))}</td>
        <td>${statusBadge(invoice.status)}</td>
        <td class="num"><div class="row-actions">${actions.join('')}</div></td>
      </tr>`;
    })
    .join('');

  viewEl.innerHTML = `<section class="panel">
    <div class="panel-head"><h2>Invoices</h2><span class="muted">${invoices.length} total</span></div>
    ${
      invoices.length > 0
        ? `<div class="table-wrap"><table class="table">
            <thead><tr><th>Number</th><th>Customer</th><th>Issued</th><th>Due</th><th class="num">Total</th><th>Status</th><th></th></tr></thead>
            <tbody>${rows}</tbody>
          </table></div>`
        : emptyState('No invoices yet', 'Create an invoice to bill a customer, then post it to the ledger.')
    }
  </section>`;
}

function invoiceLineRow(line) {
  return `<div class="invoice-line-row" data-inv-line>
    <input class="inv-desc" placeholder="Description" value="${line ? escapeHtml(line.description) : ''}" />
    <input class="inv-qty" inputmode="decimal" value="${line ? escapeHtml(String(line.quantity)) : '1'}" aria-label="Quantity" />
    <input class="inv-price" inputmode="decimal" placeholder="0.00" value="${line ? moneyInput(line.unit_price_cents) : ''}" aria-label="Unit price" />
    <div class="amount-cell">${escapeHtml(money(line ? line.amount_cents : 0))}</div>
    <button type="button" class="icon-btn" data-remove-inv-line aria-label="Remove line">×</button>
  </div>`;
}

function updateInvoiceTotals(form) {
  const container = form.querySelector('#invoice-lines');
  const rows = [...container.querySelectorAll('[data-inv-line]')];
  let total = 0;
  for (const row of rows) {
    const quantity = Number(row.querySelector('.inv-qty').value) || 0;
    const price = parseMoney(row.querySelector('.inv-price').value);
    const amount = Number.isFinite(price) ? Math.round(quantity * price) : 0;
    row.querySelector('.amount-cell').textContent = money(amount);
    total += amount;
  }
  const target = form.querySelector('#invoice-total');
  if (target) target.textContent = money(total);
}

function collectInvoiceLines(form) {
  const rows = [...form.querySelectorAll('[data-inv-line]')];
  const lines = [];
  for (const row of rows) {
    const description = row.querySelector('.inv-desc').value.trim();
    const priceText = row.querySelector('.inv-price').value.trim();
    if (description === '' && priceText === '') continue;
    if (description === '') throw new Error('Every invoice line needs a description.');
    const quantity = Number(row.querySelector('.inv-qty').value || 1);
    if (!Number.isFinite(quantity) || quantity <= 0) {
      throw new Error('Quantities must be greater than zero.');
    }
    const price = parseMoney(priceText);
    if (!Number.isFinite(price) || price < 0) throw new Error('Enter valid unit prices.');
    lines.push({ description, quantity, unit_price_cents: price });
  }
  if (lines.length === 0) throw new Error('Add at least one invoice line.');
  return lines;
}

function contactOptions(contacts, selectedId) {
  const eligible = contacts.filter((contact) => contact.kind === 'customer' || contact.kind === 'both');
  return `<option value="">— No customer —</option>${eligible
    .map(
      (contact) =>
        `<option value="${contact.id}"${contact.id === selectedId ? ' selected' : ''}>${escapeHtml(contact.name)}</option>`
    )
    .join('')}`;
}

async function openInvoiceModal(invoice) {
  const contacts = state.contacts.length > 0 ? state.contacts : await api('/contacts');
  const number = invoice ? invoice.number : (await api('/invoices/next-number')).number;
  const lines = invoice ? invoice.lines : [];
  const isEdit = Boolean(invoice);

  openModal({
    title: isEdit ? `Edit ${invoice.number}` : 'New invoice',
    submitLabel: isEdit ? 'Save invoice' : 'Create invoice',
    body: `
      <div class="form-grid">
        <div class="field">
          <label>Invoice number</label>
          <input name="number" required value="${escapeHtml(number)}" />
        </div>
        <div class="field">
          <label>Customer</label>
          <select name="contact_id">${contactOptions(contacts, invoice ? invoice.contact_id : null)}</select>
        </div>
        <div class="field">
          <label>Issue date</label>
          <input type="date" name="issue_date" value="${invoice ? invoice.issue_date : todayISO()}" />
        </div>
        <div class="field">
          <label>Due date</label>
          <input type="date" name="due_date" value="${invoice ? invoice.due_date : ''}" />
        </div>
        <div class="field full">
          <label>Notes</label>
          <textarea name="notes" placeholder="Payment terms or a note to the customer">${invoice ? escapeHtml(invoice.notes) : ''}</textarea>
        </div>
      </div>
      <div class="section-label">Line items</div>
      <div class="line-table">
        <div class="invoice-line-head"><span>Description</span><span>Qty</span><span>Unit price</span><span class="num">Amount</span><span></span></div>
        <div id="invoice-lines">${(lines.length > 0 ? lines : [null, null]).map(invoiceLineRow).join('')}</div>
      </div>
      <div style="margin-top: 10px"><button type="button" class="btn small" id="add-invoice-line">Add line</button></div>
      <div class="entry-totals">
        <span class="strong">Invoice total</span>
        <div class="totals-figures"><strong id="invoice-total">${escapeHtml(money(0))}</strong></div>
      </div>`,
    onSubmit: async (form) => {
      const values = formToObject(form);
      const invoiceLines = collectInvoiceLines(form);
      const payload = {
        number: values.number,
        contact_id: values.contact_id === '' ? null : Number(values.contact_id),
        issue_date: values.issue_date,
        due_date: values.due_date,
        notes: values.notes,
        lines: invoiceLines,
      };
      if (isEdit) {
        await api(`/invoices/${invoice.id}`, { method: 'PUT', body: payload });
        showToast('Invoice updated.');
      } else {
        await api('/invoices', { method: 'POST', body: payload });
        showToast('Invoice created.');
      }
      await refresh();
    },
  });

  const form = modalEl.querySelector('form');
  const container = form.querySelector('#invoice-lines');
  form.querySelector('#add-invoice-line').addEventListener('click', () => {
    container.insertAdjacentHTML('beforeend', invoiceLineRow(null));
    updateInvoiceTotals(form);
  });
  container.addEventListener('input', () => updateInvoiceTotals(form));
  container.addEventListener('click', (event) => {
    const button = event.target.closest('[data-remove-inv-line]');
    if (!button) return;
    if (container.querySelectorAll('[data-inv-line]').length <= 1) return;
    button.closest('[data-inv-line]').remove();
    updateInvoiceTotals(form);
  });
  updateInvoiceTotals(form);
}

async function editInvoiceById(id) {
  const invoice = await api(`/invoices/${id}`);
  await openInvoiceModal(invoice);
}

async function openInvoiceView(id) {
  const invoice = await api(`/invoices/${id}`);
  const rows = invoice.lines
    .map(
      (line) => `<tr class="ledger-lines">
        <td>${escapeHtml(line.description)}</td>
        <td class="num">${escapeHtml(String(line.quantity))}</td>
        <td class="num">${escapeHtml(money(line.unit_price_cents))}</td>
        <td class="num">${escapeHtml(money(line.amount_cents))}</td>
      </tr>`
    )
    .join('');

  openModal({
    title: `Invoice ${invoice.number}`,
    onSubmit: null,
    body: `
      <div class="detail-grid">
        <div><div class="k">Customer</div><div class="v">${escapeHtml(invoice.contact_name || '—')}</div></div>
        <div><div class="k">Status</div><div class="v">${statusBadge(invoice.status)}</div></div>
        <div><div class="k">Issued</div><div class="v">${escapeHtml(formatDate(invoice.issue_date))}</div></div>
        <div><div class="k">Due</div><div class="v">${invoice.due_date ? escapeHtml(formatDate(invoice.due_date)) : '—'}</div></div>
        <div><div class="k">Ledger entry</div><div class="v">${invoice.journal_entry_id ? `#${invoice.journal_entry_id}` : 'Not posted'}</div></div>
        <div><div class="k">Paid</div><div class="v">${invoice.paid_date ? escapeHtml(formatDate(invoice.paid_date)) : '—'}</div></div>
      </div>
      ${invoice.notes ? `<p class="muted">${escapeHtml(invoice.notes)}</p>` : ''}
      <div class="table-wrap">
        <table class="table">
          <thead><tr><th>Description</th><th class="num">Qty</th><th class="num">Unit price</th><th class="num">Amount</th></tr></thead>
          <tbody>${rows}
            <tr><td class="strong">Total</td><td></td><td></td><td class="num strong">${escapeHtml(money(invoice.total_cents))}</td></tr>
          </tbody>
        </table>
      </div>`,
  });
}

async function postInvoiceById(id) {
  if (!window.confirm('Post this invoice to the ledger? This creates a journal entry debiting Accounts Receivable.')) return;
  await api(`/invoices/${id}/post`, { method: 'POST' });
  showToast('Invoice posted to the ledger.');
  await refresh();
}

async function openPaymentModal(id) {
  const invoice = await api(`/invoices/${id}`);
  const accounts = await api('/accounts');
  const assets = accounts.filter((account) => account.is_active && account.type === 'asset');
  const preferred = assets.find((account) => account.code === '1000') || assets[0];
  const options = assets
    .map(
      (account) =>
        `<option value="${account.id}"${preferred && account.id === preferred.id ? ' selected' : ''}>${escapeHtml(`${account.code} — ${account.name}`)}</option>`
    )
    .join('');

  openModal({
    title: `Record payment for ${invoice.number}`,
    submitLabel: 'Record payment',
    body: `
      <div class="detail-grid">
        <div><div class="k">Customer</div><div class="v">${escapeHtml(invoice.contact_name || '—')}</div></div>
        <div><div class="k">Amount due</div><div class="v">${escapeHtml(money(invoice.total_cents))}</div></div>
      </div>
      <div class="form-grid">
        <div class="field">
          <label>Payment date</label>
          <input type="date" name="date" value="${todayISO()}" />
        </div>
        <div class="field">
          <label>Deposit to</label>
          <select name="payment_account_id">${options}</select>
        </div>
      </div>`,
    onSubmit: async (form) => {
      const values = formToObject(form);
      await api(`/invoices/${id}/payments`, {
        method: 'POST',
        body: { date: values.date, payment_account_id: Number(values.payment_account_id) },
      });
      showToast('Payment recorded.');
      await refresh();
    },
  });
}

async function voidInvoiceById(id) {
  if (!window.confirm('Void this invoice? Any posted ledger entry will be reversed.')) return;
  await api(`/invoices/${id}/void`, { method: 'POST' });
  showToast('Invoice voided.');
  await refresh();
}

async function deleteInvoiceById(id) {
  if (!window.confirm('Delete this draft invoice? This cannot be undone.')) return;
  await api(`/invoices/${id}`, { method: 'DELETE' });
  showToast('Invoice deleted.');
  await refresh();
}

async function contactsView() {
  setHeader(
    'Contacts',
    'Customers and vendors in one place',
    '<button class="btn primary" data-action="new-contact">Add contact</button>'
  );
  const contacts = await api('/contacts');
  state.contacts = contacts;

  const rows = contacts
    .map(
      (contact) => `<tr>
        <td>
          <div class="strong">${escapeHtml(contact.name)}</div>
          ${contact.notes ? `<div class="muted">${escapeHtml(contact.notes)}</div>` : ''}
        </td>
        <td><span class="badge">${escapeHtml(capitalize(contact.kind))}</span></td>
        <td>${escapeHtml(contact.email || '—')}</td>
        <td>${escapeHtml(contact.phone || '—')}</td>
        <td class="num">
          <div class="row-actions">
            <button class="btn small ghost" data-action="edit-contact" data-id="${contact.id}">Edit</button>
            <button class="btn small danger" data-action="delete-contact" data-id="${contact.id}">Delete</button>
          </div>
        </td>
      </tr>`
    )
    .join('');

  viewEl.innerHTML = `<section class="panel">
    <div class="panel-head"><h2>Contacts</h2><span class="muted">${contacts.length} total</span></div>
    ${
      contacts.length > 0
        ? `<div class="table-wrap"><table class="table">
            <thead><tr><th>Name</th><th>Type</th><th>Email</th><th>Phone</th><th></th></tr></thead>
            <tbody>${rows}</tbody>
          </table></div>`
        : emptyState('No contacts yet', 'Add a customer or vendor to use on invoices.')
    }
  </section>`;
}

function kindOptions(selected) {
  return ['customer', 'vendor', 'both']
    .map((kind) => `<option value="${kind}"${kind === selected ? ' selected' : ''}>${capitalize(kind)}</option>`)
    .join('');
}

async function openContactModal(contact) {
  const isEdit = Boolean(contact);
  openModal({
    title: isEdit ? `Edit ${contact.name}` : 'Add contact',
    submitLabel: isEdit ? 'Save contact' : 'Create contact',
    body: `
      <div class="form-grid">
        <div class="field">
          <label>Name</label>
          <input name="name" required value="${isEdit ? escapeHtml(contact.name) : ''}" placeholder="Customer or vendor name" />
        </div>
        <div class="field">
          <label>Type</label>
          <select name="kind">${kindOptions(isEdit ? contact.kind : 'customer')}</select>
        </div>
        <div class="field">
          <label>Email</label>
          <input type="email" name="email" value="${isEdit ? escapeHtml(contact.email) : ''}" placeholder="name@example.com" />
        </div>
        <div class="field">
          <label>Phone</label>
          <input name="phone" value="${isEdit ? escapeHtml(contact.phone) : ''}" placeholder="(555) 010-0100" />
        </div>
        <div class="field full">
          <label>Address</label>
          <input name="address" value="${isEdit ? escapeHtml(contact.address) : ''}" placeholder="Street, city, state, postal code" />
        </div>
        <div class="field full">
          <label>Notes</label>
          <textarea name="notes" placeholder="Payment terms, account number, or other notes">${isEdit ? escapeHtml(contact.notes) : ''}</textarea>
        </div>
      </div>`,
    onSubmit: async (form) => {
      const values = formToObject(form);
      if (isEdit) {
        await api(`/contacts/${contact.id}`, { method: 'PUT', body: values });
        showToast('Contact updated.');
      } else {
        await api('/contacts', { method: 'POST', body: values });
        showToast('Contact created.');
      }
      await refresh();
    },
  });
}

async function editContactById(id) {
  const contact = await api(`/contacts/${id}`);
  await openContactModal(contact);
}

async function deleteContactById(id) {
  if (!window.confirm('Delete this contact? Invoices will keep their amounts but lose the customer link.')) return;
  await api(`/contacts/${id}`, { method: 'DELETE' });
  showToast('Contact deleted.');
  await refresh();
}

async function settingsView() {
  setHeader('Settings', 'Company profile and preferences');
  const settings = await api('/settings');
  state.settings = settings;
  updateCompanyLabel();

  viewEl.innerHTML = `<div class="split">
    <section class="panel">
      <div class="panel-head"><h2>Company profile</h2></div>
      <div class="panel-body">
        <form id="settings-form">
          <div class="form-grid">
            <div class="field full">
              <label>Company name</label>
              <input name="company_name" value="${escapeHtml(settings.company_name)}" />
            </div>
            <div class="field">
              <label>Currency</label>
              <input name="currency" value="${escapeHtml(settings.currency)}" placeholder="USD" />
              <span class="help">ISO 4217 code used in reports.</span>
            </div>
            <div class="field">
              <label>Fiscal year start</label>
              <input name="fiscal_year_start" value="${escapeHtml(settings.fiscal_year_start)}" placeholder="01-01" />
              <span class="help">Month and day, such as 01-01.</span>
            </div>
            <div class="field">
              <label>Email</label>
              <input type="email" name="email" value="${escapeHtml(settings.email)}" />
            </div>
            <div class="field">
              <label>Phone</label>
              <input name="phone" value="${escapeHtml(settings.phone)}" />
            </div>
            <div class="field">
              <label>Tax ID</label>
              <input name="tax_id" value="${escapeHtml(settings.tax_id)}" />
            </div>
            <div class="field full">
              <label>Address</label>
              <textarea name="address">${escapeHtml(settings.address)}</textarea>
            </div>
            <div class="field full" style="align-items: flex-end">
              <button type="submit" class="btn primary">Save settings</button>
            </div>
          </div>
        </form>
      </div>
    </section>
    <div class="stack">
      <section class="panel">
        <div class="panel-head"><h2>About</h2></div>
        <div class="panel-body">
          <p class="muted" style="margin-top: 0">Accountant keeps your books in a local SQLite database. All amounts are stored as whole cents so reports add up exactly.</p>
          <div class="mini-stats">
            <div class="mini-row"><span class="k">Data model</span><span class="v">Double-entry</span></div>
            <div class="mini-row"><span class="k">API base</span><span class="v mono">/api</span></div>
            <div class="mini-row"><span class="k">Storage</span><span class="v">SQLite</span></div>
          </div>
        </div>
      </section>
      <section class="panel">
        <div class="panel-head"><h2>Quick tips</h2></div>
        <div class="panel-body">
          <p class="muted" style="margin-top: 0">Use the journal for balanced adjustments. Invoices can post revenue and payments to Accounts Receivable automatically.</p>
        </div>
      </section>
    </div>
  </div>`;

  document.getElementById('settings-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    button.textContent = 'Saving…';
    try {
      const updated = await api('/settings', { method: 'PUT', body: formToObject(form) });
      state.settings = updated;
      updateCompanyLabel();
      showToast('Settings saved.');
    } catch (error) {
      showToast(error.message, 'error');
    } finally {
      button.disabled = false;
      button.textContent = 'Save settings';
    }
  });
}

const actions = {
  'new-entry': () => openEntryModal(),
  'view-entry': (data) => openEntryView(Number(data.id)),
  'delete-entry': (data) => deleteEntryById(Number(data.id)),
  'new-account': () => openAccountModal(null),
  'edit-account': (data) => editAccountById(Number(data.id)),
  'delete-account': (data) => deleteAccountById(Number(data.id)),
  'new-contact': () => openContactModal(null),
  'edit-contact': (data) => editContactById(Number(data.id)),
  'delete-contact': (data) => deleteContactById(Number(data.id)),
  'new-invoice': () => openInvoiceModal(null),
  'edit-invoice': (data) => editInvoiceById(Number(data.id)),
  'view-invoice': (data) => openInvoiceView(Number(data.id)),
  'post-invoice': (data) => postInvoiceById(Number(data.id)),
  'pay-invoice': (data) => openPaymentModal(Number(data.id)),
  'void-invoice': (data) => voidInvoiceById(Number(data.id)),
  'delete-invoice': (data) => deleteInvoiceById(Number(data.id)),
  'report-tab': (data) => {
    reportState.tab = data.tab;
    return reportsView();
  },
  'print-report': () => window.print(),
};

document.addEventListener('click', (event) => {
  const button = event.target.closest('[data-action]');
  if (!button) return;
  const handler = actions[button.dataset.action];
  if (!handler) return;
  event.preventDefault();
  Promise.resolve(handler(button.dataset, button)).catch((error) => showToast(error.message, 'error'));
});

async function boot() {
  try {
    const meta = await api('/meta');
    state.meta = meta;
    state.settings = meta.settings || {};
  } catch (error) {
    showToast('Could not reach the API. Is the server running?', 'error');
  }
  updateCompanyLabel();
  if (!location.hash) location.hash = '#/dashboard';
  window.addEventListener('hashchange', renderRoute);
  await renderRoute();
}

boot();
