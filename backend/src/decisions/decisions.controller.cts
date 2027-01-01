import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { IsIn, IsInt, IsString, IsUUID, Length, Max, Min } from 'class-validator';
import { Type } from 'class-transformer';
import { Current, Roles, Write } from '../auth/access.cjs';
import type { Identity } from '../auth/security.cjs';
import { manager, optional, trim } from '../common/management.cjs';
import { DecisionsService } from './decisions.service.cjs';

const responses = ['Continue Mission', 'Request Information', 'Hold Position', 'Change Plan'];

export class DecisionDto {
  @ApiProperty({ format: 'uuid', description: 'Reuse this UUID for retries of the same submission' })
  @IsUUID() requestId!: string;

  @ApiPropertyOptional({ minimum: 0, default: 0, description: 'Number of decisions already in personal history' })
  @IsInt() @Min(0) expectedCount = 0;

  @ApiProperty({ enum: responses }) @IsIn(responses) action!: string;
  @ApiProperty({ minLength: 1, maxLength: 4000 }) @trim() @IsString() @Length(1, 4000) rationale!: string;
  @ApiProperty({ minimum: 0, maximum: 100 }) @IsInt() @Min(0) @Max(100) confidence!: number;
}

class DecisionPage {
  @ApiPropertyOptional({ minimum: 1 }) @optional() @Type(() => Number) @IsInt() @Min(1) @Max(1000000)
  page?: number;

  @ApiPropertyOptional({ maximum: 100 }) @optional() @Type(() => Number) @IsInt() @Min(1) @Max(100)
  limit?: number;
}

export class Filters extends DecisionPage {
  @ApiPropertyOptional({ format: 'uuid' }) @optional() @IsUUID() participantId?: string;
  @ApiPropertyOptional({ format: 'uuid' }) @optional() @IsUUID() teamId?: string;
}

const exercise = () => Param('exerciseId', ParseUUIDPipe);

@ApiTags('decisions and timing')
@ApiCookieAuth('cx_access')
@Controller('decisions/:exerciseId')
export class DecisionsController {
  constructor(private readonly service: DecisionsService) {}

  @Post() @Write() @Roles('TRAINEE')
  @ApiOperation({ summary: 'Record an immutable decision during RUNNING. Stale or conflicting submissions return 409.' })
  submit(@Current() actor: Identity, @exercise() id: string, @Body() dto: DecisionDto) {
    return this.service.submit(actor, id, dto);
  }

  @Get('mine') @Roles('TRAINEE')
  @ApiOperation({ summary: 'Personal history with the fictional reports available at submission' })
  mine(@Current() actor: Identity, @exercise() id: string, @Query() page: DecisionPage) {
    return this.service.list(actor, id, { ...page, participantId: actor.user.id });
  }

  @Get() @Roles(...manager)
  @ApiOperation({ summary: 'Exercise decisions by participant or team (owner or admin)' })
  list(@Current() actor: Identity, @exercise() id: string, @Query() filters: Filters) {
    return this.service.list(actor, id, filters);
  }

  @Get('teams/:teamId') @Roles(...manager)
  @ApiOperation({ summary: 'Team decisions for this exercise (owner or admin)' })
  team(@Current() actor: Identity, @exercise() id: string, @Param('teamId', ParseUUIDPipe) teamId: string,
    @Query() page: DecisionPage) {
    return this.service.list(actor, id, { ...page, teamId });
  }

  @Get('timer')
  @ApiOperation({ summary: 'Server clock sample, deadline and remaining active time in milliseconds' })
  timer(@Current() actor: Identity, @exercise() id: string) {
    return this.service.clock(actor, id);
  }

  @Get('monitoring') @Roles(...manager)
  @ApiOperation({ summary: 'Exercise roster, pending participants and submissions (owner or admin)' })
  monitoring(@Current() actor: Identity, @exercise() id: string) {
    return this.service.monitoring(actor, id);
  }

  @Get('timeline') @Roles(...manager)
  @ApiOperation({ summary: 'Chronological lifecycle, simulation, delivered reports and decisions (owner or admin)' })
  timeline(@Current() actor: Identity, @exercise() id: string) {
    return this.service.timeline(actor, id);
  }
}
