// Start/stop the project's password-free PostgreSQL (../.local-db, port 5433).
//   npm run db:start   |   npm run db:stop
// Runs pg_ctl directly (no shell), so the space in "Program Files" can't break it.
// Set PG_BIN if PostgreSQL is installed somewhere else.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const action = process.argv[2];
if (!['start', 'stop', 'status'].includes(action)) {
  console.error('Usage: node scripts/db.mjs start|stop|status');
  process.exit(1);
}
const dataDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../.local-db');
const pgCtl = path.join(process.env.PG_BIN ?? 'C:\\Program Files\\PostgreSQL\\18\\bin', 'pg_ctl.exe');
const args = ['-D', dataDir, ...(action === 'start' ? ['-l', path.join(dataDir, 'server.log'), '-w'] : []), action];

const r = spawnSync(pgCtl, args, { stdio: 'inherit' });
if (r.error) {
  console.error(`Could not run ${pgCtl}: ${r.error.message}. Set PG_BIN to your PostgreSQL bin folder.`);
  process.exit(1);
}
process.exit(r.status ?? 0);
