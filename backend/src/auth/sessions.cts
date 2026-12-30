import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.cjs';
import { publicFields, type Identity } from './security.cjs';
import { Tokens } from './tokens.cjs';

export type SessionTicket = ReturnType<Tokens['read']>;

@Injectable()
export class Sessions {
  constructor(private readonly tokens: Tokens, private readonly db: PrismaService) {}

  ticket(access?: string): SessionTicket {
    return this.tokens.read('access', access);
  }

  async resolve(ticket: SessionTicket): Promise<Identity> {
    const { sessionId, userId, expiresAt } = ticket;
    if (expiresAt <= Date.now()) throw new UnauthorizedException();
    const session = await this.db.userSession.findFirst({
      where: { id: sessionId, userId, revokedAt: null, expiresAt: { gt: new Date() } },
      select: { user: { select: publicFields } },
    });
    if (session?.user.status !== 'ACTIVE') throw new UnauthorizedException();
    return { user: session.user, sessionId };
  }
}
