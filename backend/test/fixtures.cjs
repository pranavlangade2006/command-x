const { randomUUID } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { requireDevelopment } = require('../dist/config/environment.cjs');
const { PrismaClient } = require('@prisma/client');
const { adapter } = require('../dist/database/prisma.service.cjs');
const { revokeSessions } = require('../dist/auth/security.cjs');

require('dotenv').config({ quiet: true });
const url = requireDevelopment(process.env.DATABASE_URL);
if (url.host !== '127.0.0.1:35001') throw new Error('Unexpected database host');

function fixtures() {
  const prefix = randomUUID();
  const accounts = {};
  const env = { ...process.env };
  for (const role of ['ADMIN', 'INSTRUCTOR', 'TRAINEE', 'PUBLIC']) {
    const password = randomUUID();
    const email = prefix + '-' + role.toLowerCase() + '@example.invalid';
    accounts[role] = { email, password };
    env['DEV_' + role + '_EMAIL'] = email;
    env['DEV_' + role + '_PASSWORD'] = password;
  }
  const db = new PrismaClient({ adapter: adapter(url, process.env.MYSQL_PUBLIC_KEY) });
  return {
    db, accounts,
    provision() {
      execFileSync(process.execPath, ['dist/database/provision.cjs'], { env, stdio: 'ignore' });
    },
    async close() {
      try {
        // Only retire these freshly generated test identities. Keep the audit trail.
        for (const { email } of Object.values(accounts)) {
          const user = await db.user.findUnique({ where: { email }, select: { id: true } });
          if (!user) continue;
          await db.$transaction(async tx => {
            await tx.user.update({ where: { id: user.id }, data: { status: 'DISABLED', passwordHash: null } });
            await revokeSessions(tx, user.id);
          });
        }
      } finally {
        await db.$disconnect();
      }
    },
  };
}
module.exports = { fixtures };
