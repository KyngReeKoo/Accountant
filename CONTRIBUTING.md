# Contributing to Accountant

Thanks for taking the time to improve Accountant. This guide keeps changes consistent and easy to review.

## Development setup

```bash
git clone https://github.com/KyngReeKoo/Accountant.git
cd Accountant
npm install
npm run dev
```

`npm run dev` uses `node --watch`, so the server restarts when backend files change. Reload the browser for frontend edits.

The app creates `data/accountant.db` on first run. To work against a throwaway database:

```bash
DB_PATH=/tmp/accountant-dev.db npm run dev
```

## Project conventions

### Backend

- ES modules (`import` / `export`), Node 20+.
- Keep HTTP concerns in `src/app.js`; put business rules in the domain module.
- Validate input with helpers from `src/validation.js`. Throw `httpError(400, ...)` for user errors.
- Use **integer cents** for money. Never introduce floats into the ledger.
- Use prepared statements. Never interpolate user input into SQL.
- Wrap multi-statement writes in `db.transaction(...)`.
- Return `404` for missing resources and `409` for state conflicts.
- Do not add dependencies for small tasks; the current footprint is intentionally tiny.

### Frontend

- Plain HTML, CSS, and JavaScript. No framework, no bundler, no build step.
- Escape all interpolated data with `escapeHtml` before inserting HTML.
- Re-fetch after a mutation instead of maintaining a client-side store.
- Keep views as functions that set the header, fetch, and render `viewEl`.
- Use existing CSS classes and variables in `public/styles.css` before adding new ones.

### Style

- Clear names, explicit data flow, minimal cleverness.
- Prefer small functions with one job.
- Keep comments rare. Code should explain itself.
- Two-space indentation, semicolons, single quotes in JavaScript.

## Tests

Every behavior change should come with a test.

```bash
npm test
```

Guidelines:

- Use `createDatabase(':memory:')` and close the database in `t.after`.
- Test the domain layer directly for logic, not only through HTTP.
- Cover both the happy path and the failure mode, such as an unbalanced entry.
- Keep tests readable: arrange, act, assert.

## Pull request checklist

- [ ] `npm test` passes locally.
- [ ] New behavior is covered by tests.
- [ ] No secrets, credentials, or personal data committed.
- [ ] Database files (`data/*.db`) and `node_modules/` are not staged.
- [ ] Docs updated when the API or behavior changes (`README.md`, `API.md`, `ARCHITECTURE.md`).
- [ ] The change is focused; unrelated refactors are split out.

## Reporting bugs

When opening an issue, include:

- What you expected to happen.
- What actually happened.
- Steps to reproduce.
- Your OS and Node version (`node --version`).
- Relevant server output, with any personal data removed.

## Feature proposals

Open an issue describing the problem before writing a large change. It is easier to agree on the shape of a feature than to rework a finished pull request.

## License

By contributing, you agree that your contributions are licensed under the MIT License.
