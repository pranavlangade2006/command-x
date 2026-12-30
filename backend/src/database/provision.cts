import 'reflect-metadata';
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { config } from 'dotenv';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { Prisma, PrismaClient, Role } from '@prisma/client';
import { Credentials } from '../auth/auth.dto.cjs';
import { audit, hashPassword } from '../auth/security.cjs';
import { requireDevelopment } from '../config/environment.cjs';
import { adapter } from './prisma.service.cjs';

async function provision() {
  config({ quiet: true });
  const url = requireDevelopment(process.env.DATABASE_URL);
  if (url.host !== '127.0.0.1:35001') throw new Error('Wrong database');
  if (process.argv.includes('--generate')) {
    const entries = Object.values(Role).flatMap(role => {
      const prefix = 'DEV_' + role;
      if (process.env[prefix + '_EMAIL'] || process.env[prefix + '_PASSWORD']) {
        throw new Error('Account environment already configured');
      }
      return [
        prefix + '_EMAIL=dev-' + role.toLowerCase() + '@example.invalid',
        prefix + '_PASSWORD=' + randomBytes(32).toString('base64url'),
      ];
    });
    writeFileSync('.env.accounts', entries.join('\n') + '\n', { flag: 'wx', mode: 0o600 });
  }
  const file = config({ path: '.env.accounts', quiet: true, processEnv: {} }).parsed;
  const env = { ...file, ...process.env };
  const rows: Prisma.UserCreateInput[] = [];
  const passwords = new Set<string>();
  for (const role of Object.values(Role)) {
    const input = plainToInstance(Credentials, {
      email: env['DEV_' + role + '_EMAIL'], password: env['DEV_' + role + '_PASSWORD'],
    });
    if ((await validate(input)).length || passwords.has(input.password)) throw new Error('Invalid inputs');
    passwords.add(input.password);
    rows.push({ role, email: input.email, passwordHash: await hashPassword(input.password),
      displayName: 'Development ' + role.toLowerCase(), status: 'ACTIVE' as const });
  }
  const db = new PrismaClient({ adapter: adapter(url, process.env.MYSQL_PUBLIC_KEY) });
  try {
    await db.$transaction(async tx => {
      for (const data of rows) {
        const user = await tx.user.create({ data, select: { id: true } });
        await audit(tx, 'PROVISIONED_' + data.role, null, user.id);
      }
    });
    console.log('Created one development account for each role.');
  } finally {
    await db.$disconnect();
  }
}

provision().catch(() => {
  console.error('Provisioning failed. Check the development target, unique new emails and distinct passwords.');
  process.exitCode = 1;
});
