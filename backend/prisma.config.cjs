require('dotenv').config({ quiet: true });
const { defineConfig } = require('prisma/config');

module.exports = defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations', seed: 'node dist/database/seed.cjs' },
  datasource: { url: process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL },
});
