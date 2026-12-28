// `npm run migrate`: applies pending migrations to DATABASE_URL and exits.
// Run by GitHub Actions before each release (.github/workflows/ci.yml).
import { initializeDatabase, closeDatabase } from '.';

initializeDatabase()
  .then(closeDatabase)
  .catch((err) => {
    console.error('[DB]', err.message);
    process.exit(1);
  });
