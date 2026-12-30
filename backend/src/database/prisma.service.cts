import { Subject } from 'rxjs';
import type { Change } from './changes.cjs';
import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import type { Environment } from '../config/environment.cjs';

export function adapter(url: URL, publicKey?: string) {
  return new PrismaMariaDb({
    host: url.hostname,
    port: Number(url.port || 3306),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: url.pathname.slice(1),
    cachingRsaPublicKey: publicKey,
    connectionLimit: 5,
    connectTimeout: 2000,
    acquireTimeout: 3000,
    socketTimeout: 5000,
    timezone: 'Z',
  });
}

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  readonly commits = new Subject<Change>();

  constructor(config: ConfigService<Environment, true>) {
    super({
      adapter: adapter(
        new URL(config.get('DATABASE_URL', { infer: true })),
        config.get('MYSQL_PUBLIC_KEY', { infer: true }),
      ),
    });
  }

  async ping(): Promise<void> {
    await this.$queryRaw`SELECT 1`;
  }

  async onModuleDestroy() {
    this.commits.complete();
    await this.$disconnect();
  }
}
