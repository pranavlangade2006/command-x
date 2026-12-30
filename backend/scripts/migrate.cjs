const { execFileSync } = require('node:child_process');
const dotenv = require('dotenv');
const mysql = require('mysql2/promise');
const { requireDevelopment } = require('../dist/config/environment.cjs');

async function main() {
  dotenv.config({ quiet: true, path: ['.env', '.env.migration'] });
  const runtime = requireDevelopment(process.env.DATABASE_URL);
  const migration = requireDevelopment(process.env.MIGRATION_DATABASE_URL);
  if (runtime.host !== '127.0.0.1:35001' || runtime.host !== migration.host || runtime.username === migration.username) {
    throw new Error('Use separate accounts on the same development instance');
  }

  const db = await mysql.createConnection({
    uri: migration.href,
    serverPublicKey: process.env.MYSQL_PUBLIC_KEY
      ? require('node:fs').readFileSync(process.env.MYSQL_PUBLIC_KEY) : undefined,
  });
  try {
    const [tables] = await db.query('SHOW TABLES');
    if (tables.length) {
      const [history] = await db.execute(
        'SELECT 1 FROM _prisma_migrations WHERE migration_name = ? AND finished_at IS NOT NULL AND rolled_back_at IS NULL',
        ['20261229000000_init'],
      );
      if (!history.length) throw new Error('Unrecognized schema');
    }
  } finally {
    await db.end();
  }

  execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], { stdio: 'inherit' });
}

main().catch(error => {
  console.error('Migration refused or failed. Check development settings, grants and migration history.',
    error.code || '');
  process.exitCode = 1;
});
