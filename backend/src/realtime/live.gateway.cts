import { Catch, Injectable, UnauthorizedException, UseFilters, type ArgumentsHost } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SkipThrottle } from '@nestjs/throttler';
import {
  ConnectedSocket, MessageBody, SubscribeMessage, WebSocketGateway,
  type OnGatewayConnection, type OnGatewayDisconnect, type OnGatewayInit,
} from '@nestjs/websockets';
import { parse } from 'cookie';
import { z } from 'zod';
import type { Reply, LiveError } from '../../../shared/realtime';
import { Sessions } from '../auth/sessions.cjs';
import { WindowLimit } from './live.adapter.cjs';
import { LiveRooms } from './live.rooms.cjs';
import { meta, type LiveServer, type Peer } from './live.types.cjs';

const command = z.strictObject({ exerciseId: z.uuid() });
const allowed = new Set(['exercise:join', 'exercise:leave', 'exercise:state']);

function reject(peer: Peer, code: LiveError): Reply {
  peer.emit('connection:error', { ...meta(), code });
  return { ok: false, code };
}

@Catch()
@Injectable()
class LiveErrors {
  catch(_error: unknown, context: ArgumentsHost) {
    reject(context.switchToWs().getClient<Peer>(), 'UNAVAILABLE');
  }
}

@WebSocketGateway()
@SkipThrottle()
@UseFilters(LiveErrors)
export class LiveGateway implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect {
  private readonly budget = new WindowLimit();

  constructor(private readonly sessions: Sessions, private readonly rooms: LiveRooms,
    private readonly config: ConfigService) {}

  afterInit(server: LiveServer) {
    server.use(async (peer, next) => {
      try {
        if (peer.handshake.headers.origin !== this.config.get('FRONTEND_ORIGIN')) {
          throw new UnauthorizedException();
        }
        peer.data.ticket = this.sessions.ticket(parse(peer.handshake.headers.cookie ?? '').cx_access);
        peer.data.actor = await this.sessions.resolve(peer.data.ticket);
        next();
      } catch (error) {
        next(new Error(error instanceof UnauthorizedException ? 'UNAUTHORIZED' : 'UNAVAILABLE'));
      }
    });
  }

  handleConnection(peer: Peer) {
    const limit = this.config.getOrThrow<number>('WS_EVENTS_PER_MINUTE');
    peer.use((packet, next) => {
      const permitted = this.budget.take(peer.data.ticket.userId, limit);
      if (permitted && allowed.has(packet[0])) return next();
      const result = reject(peer, permitted ? 'INVALID' : 'LIMIT');
      const ack = packet.at(-1);
      if (typeof ack === 'function') ack(result);
      if (!permitted) peer.disconnect(true);
    });
    void this.rooms.connect(peer, peer.data.actor).catch(() => {
      reject(peer, 'UNAVAILABLE');
      peer.disconnect(true);
    });
  }

  handleDisconnect(peer: Peer) {
    this.rooms.disconnect(peer);
  }

  private async dispatch(peer: Peer, input: unknown, action: 'join' | 'leave' | 'state') {
    const parsed = command.safeParse(input);
    if (!parsed.success) return reject(peer, 'INVALID');
    const result = await this.rooms.command({ peer, action, id: parsed.data.exerciseId.toLowerCase() });
    return result.ok ? result : reject(peer, result.code);
  }

  @SubscribeMessage('exercise:join')
  join(@ConnectedSocket() peer: Peer, @MessageBody() input: unknown) {
    return this.dispatch(peer, input, 'join');
  }

  @SubscribeMessage('exercise:leave')
  leave(@ConnectedSocket() peer: Peer, @MessageBody() input: unknown) {
    return this.dispatch(peer, input, 'leave');
  }

  @SubscribeMessage('exercise:state')
  state(@ConnectedSocket() peer: Peer, @MessageBody() input: unknown) {
    return this.dispatch(peer, input, 'state');
  }
}
