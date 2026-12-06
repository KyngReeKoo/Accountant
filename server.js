import { createApp } from './src/app.js';
import { createDatabase, DEFAULT_DB_PATH } from './src/db.js';

const port = Number(process.env.PORT) || 3000;
const host = process.env.HOST || '127.0.0.1';
const databasePath = process.env.DB_PATH || DEFAULT_DB_PATH;

const db = createDatabase(databasePath);
const app = createApp(db);

const server = app.listen(port, host, () => {
  console.log(`Accountant is running at http://${host}:${port}`);
  console.log(`Database: ${databasePath}`);
});

function shutdown() {
  server.close(() => {
    db.close();
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
