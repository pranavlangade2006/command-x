import type { INestApplication } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { IoAdapter } from '@nestjs/platform-socket.io';
import type { ServerOptions } from 'socket.io';
import type { Environment } from '../config/environment.cjs';

// Local, fixed-window budgets. A distributed deployment can replace this store.
export class WindowLimit {
  private readonly hits = new Map<string, number>();
  private end = 0;

  take(key: string, limit: number) {
    if (Date.now() >= this.end) {
      this.end = Date.now() + 60000;
      this.hits.clear();
    }
    const count = (this.hits.get(key) ?? 0) + 1;
    this.hits.set(key, count);
    return count <= limit;
  }
}

export class LiveAdapter extends IoAdapter {
  constructor(app: INestApplication, private readonly config: ConfigService<Environment, true>) {
    super(app, { maxConcurrentMessages: 2, maxWaitingMessages: 16 });
  }

  override createIOServer(port: number | undefined, options?: ServerOptions) {
    const origin = this.config.get('FRONTEND_ORIGIN', { infer: true });
    const budget = new WindowLimit();
    const max = this.config.get('WS_CONNECTIONS_PER_MINUTE', { infer: true });
    const settings: Partial<ServerOptions> = {
      ...options,
      transports: ['websocket'],
      serveClient: false,
      pingInterval: this.config.get('WS_PING_MS', { infer: true }),
      pingTimeout: this.config.get('WS_TIMEOUT_MS', { infer: true }),
      maxHttpBufferSize: 4096,
      cors: { origin, credentials: true },
      allowRequest(req, done) {
        const allowed = req.headers.origin === origin && budget.take(req.socket.remoteAddress ?? '', max);
        done(null, allowed);
      },
    };
    return super.createIOServer(port, settings as ServerOptions);
  }
}
