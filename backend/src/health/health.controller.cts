import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { ApiOkResponse, ApiServiceUnavailableResponse, ApiTags } from '@nestjs/swagger';
import { PrismaService } from '../database/prisma.service.cjs';
import { Public } from '../auth/access.cjs';

@Public()
@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(private readonly db: PrismaService) {}

  @Get()
  @ApiOkResponse({ description: 'API is running', schema: { example: { status: 'ok' } } })
  health() {
    return { status: 'ok' };
  }

  @Get('database')
  @ApiOkResponse({ description: 'MySQL answered SELECT 1', schema: { example: { status: 'ok', database: 'up' } } })
  @ApiServiceUnavailableResponse({ description: 'MySQL is unavailable' })
  async database() {
    try {
      await this.db.ping();
      return { status: 'ok', database: 'up' };
    } catch {
      throw new ServiceUnavailableException();
    }
  }
}
