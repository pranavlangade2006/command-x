import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { STATUS_CODES } from 'node:http';
import type { NextFunction, Request, Response } from 'express';

const logger = new Logger('HTTP');

export function logRequest(req: Request, res: Response, next: NextFunction) {
  const start = performance.now();
  const requestId = randomUUID();
  res.setHeader('X-Request-Id', requestId);
  res.setHeader('Cache-Control', 'no-store');
  res.once('finish', () => logger.log({
    requestId,
    method: req.method,
    route: req.route?.path ?? 'unmatched',
    statusCode: res.statusCode,
    durationMs: Math.round(performance.now() - start),
  }));
  next();
}

@Catch()
export class HttpErrorFilter implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>();
    const statusCode = error instanceof HttpException ? error.getStatus() : 500;
    const requestId = response.getHeader('X-Request-Id');
    if (statusCode >= 500) logger.error({ requestId, statusCode });
    response.status(statusCode).json({ statusCode, error: STATUS_CODES[statusCode], requestId });
  }
}
