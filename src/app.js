import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { ACCOUNT_TYPES } from './db.js';
import {
  createAccount,
  deleteAccount,
  getAccount,
  listAccounts,
  updateAccount,
} from './accounts.js';
import { createEntry, deleteEntry, getEntry, listEntries, updateEntryMeta } from './entries.js';
import {
  createContact,
  deleteContact,
  getContact,
  listContacts,
  updateContact,
} from './contacts.js';
import {
  createInvoice,
  deleteInvoice,
  getInvoice,
  listInvoices,
  nextInvoiceNumber,
  postInvoice,
  recordInvoicePayment,
  updateInvoice,
  voidInvoice,
} from './invoices.js';
import {
  balanceSheet,
  dashboardSummary,
  incomeStatement,
  trialBalance,
} from './reports.js';
import { getSettings, updateSettings } from './settings.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.resolve(here, '..', 'public');

const INVOICE_STATUSES = ['draft', 'sent', 'paid', 'void'];

function route(handler) {
  return (req, res, next) => {
    try {
      handler(req, res, next);
    } catch (error) {
      next(error);
    }
  };
}

function idParam(req) {
  return Number(req.params.id);
}

export function createApp(db) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', time: new Date().toISOString() });
  });

  app.get(
    '/api/meta',
    route((req, res) => {
      res.json({
        account_types: ACCOUNT_TYPES,
        invoice_statuses: INVOICE_STATUSES,
        settings: getSettings(db),
      });
    })
  );

  app.get(
    '/api/dashboard',
    route((req, res) => {
      res.json(dashboardSummary(db, { today: req.query.today }));
    })
  );

  app.get(
    '/api/accounts',
    route((req, res) => {
      const includeInactive = req.query.include_inactive !== 'false';
      res.json(listAccounts(db, { includeInactive }));
    })
  );

  app.get(
    '/api/accounts/:id',
    route((req, res) => {
      res.json(getAccount(db, idParam(req)));
    })
  );

  app.post(
    '/api/accounts',
    route((req, res) => {
      res.status(201).json(createAccount(db, req.body ?? {}));
    })
  );

  app.put(
    '/api/accounts/:id',
    route((req, res) => {
      res.json(updateAccount(db, idParam(req), req.body ?? {}));
    })
  );

  app.delete(
    '/api/accounts/:id',
    route((req, res) => {
      deleteAccount(db, idParam(req));
      res.status(204).end();
    })
  );

  app.get(
    '/api/entries',
    route((req, res) => {
      res.json(
        listEntries(db, {
          from: req.query.from,
          to: req.query.to,
          search: req.query.search,
          limit: req.query.limit,
          offset: req.query.offset,
        })
      );
    })
  );

  app.get(
    '/api/entries/:id',
    route((req, res) => {
      res.json(getEntry(db, idParam(req)));
    })
  );

  app.post(
    '/api/entries',
    route((req, res) => {
      res.status(201).json(createEntry(db, req.body ?? {}));
    })
  );

  app.patch(
    '/api/entries/:id',
    route((req, res) => {
      res.json(updateEntryMeta(db, idParam(req), req.body ?? {}));
    })
  );

  app.delete(
    '/api/entries/:id',
    route((req, res) => {
      deleteEntry(db, idParam(req));
      res.status(204).end();
    })
  );

  app.get(
    '/api/reports/trial-balance',
    route((req, res) => {
      res.json(trialBalance(db, { asOf: req.query.as_of }));
    })
  );

  app.get(
    '/api/reports/income-statement',
    route((req, res) => {
      res.json(incomeStatement(db, { from: req.query.from, to: req.query.to }));
    })
  );

  app.get(
    '/api/reports/balance-sheet',
    route((req, res) => {
      res.json(balanceSheet(db, { asOf: req.query.as_of }));
    })
  );

  app.get(
    '/api/contacts',
    route((req, res) => {
      res.json(listContacts(db, { search: req.query.search, kind: req.query.kind }));
    })
  );

  app.get(
    '/api/contacts/:id',
    route((req, res) => {
      res.json(getContact(db, idParam(req)));
    })
  );

  app.post(
    '/api/contacts',
    route((req, res) => {
      res.status(201).json(createContact(db, req.body ?? {}));
    })
  );

  app.put(
    '/api/contacts/:id',
    route((req, res) => {
      res.json(updateContact(db, idParam(req), req.body ?? {}));
    })
  );

  app.delete(
    '/api/contacts/:id',
    route((req, res) => {
      deleteContact(db, idParam(req));
      res.status(204).end();
    })
  );

  app.get(
    '/api/invoices/next-number',
    route((req, res) => {
      res.json({ number: nextInvoiceNumber(db) });
    })
  );

  app.get(
    '/api/invoices',
    route((req, res) => {
      res.json(listInvoices(db, { status: req.query.status }));
    })
  );

  app.get(
    '/api/invoices/:id',
    route((req, res) => {
      res.json(getInvoice(db, idParam(req)));
    })
  );

  app.post(
    '/api/invoices',
    route((req, res) => {
      res.status(201).json(createInvoice(db, req.body ?? {}));
    })
  );

  app.put(
    '/api/invoices/:id',
    route((req, res) => {
      res.json(updateInvoice(db, idParam(req), req.body ?? {}));
    })
  );

  app.delete(
    '/api/invoices/:id',
    route((req, res) => {
      deleteInvoice(db, idParam(req));
      res.status(204).end();
    })
  );

  app.post(
    '/api/invoices/:id/post',
    route((req, res) => {
      res.json(postInvoice(db, idParam(req)));
    })
  );

  app.post(
    '/api/invoices/:id/payments',
    route((req, res) => {
      res.json(recordInvoicePayment(db, idParam(req), req.body ?? {}));
    })
  );

  app.post(
    '/api/invoices/:id/void',
    route((req, res) => {
      res.json(voidInvoice(db, idParam(req)));
    })
  );

  app.get(
    '/api/settings',
    route((req, res) => {
      res.json(getSettings(db));
    })
  );

  app.put(
    '/api/settings',
    route((req, res) => {
      res.json(updateSettings(db, req.body ?? {}));
    })
  );

  app.use(express.static(publicDir));

  app.use('/api', (req, res) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  app.use((req, res) => {
    res.sendFile(path.join(publicDir, 'index.html'));
  });

  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    const status = error.status && Number.isInteger(error.status) ? error.status : 500;
    if (status >= 500) console.error(error);
    res.status(status).json({ error: error.message || 'Unexpected server error.' });
  });

  return app;
}
