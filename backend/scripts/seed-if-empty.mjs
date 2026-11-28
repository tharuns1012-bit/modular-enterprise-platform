// Container start-up: seed the demo accounts ONLY on a brand-new, empty database.
// The seed wipes every table, so it must never run against a database that already has users.
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const users = await prisma.user.count();
await prisma.$disconnect();

if (users > 0) {
  console.log(`Database already has ${users} users: not seeding.`);
} else {
  console.log('Empty database: seeding demo accounts...');
  const require = createRequire(import.meta.url);
  await require('../dist-seed/seed.js').done; // compiled prisma/seed.ts (runs on load)

  // Then, once the API is up, add the larger demo batch through the API (extra enterprises, users, orders).
  const waitForApi = `until node -e "fetch('http://127.0.0.1:4000/api/docs-json').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"; do sleep 2; done`;
  spawn('sh', ['-c', `${waitForApi}; node scripts/add-demo-data.mjs`], { stdio: 'inherit', detached: true }).unref();
}
