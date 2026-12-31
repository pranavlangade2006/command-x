import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Current, Roles, Write } from '../auth/access.cjs';
import type { Identity } from '../auth/security.cjs';
import { JoinDto, manager } from '../common/management.cjs';
import { CreateExerciseDto, ExerciseQuery, UpdateExerciseDto, VersionDto } from './exercises.dto.cjs';
import { ExercisesService } from './exercises.service.cjs';

@ApiTags('exercises')
@ApiCookieAuth('cx_access')
@Controller('exercises')
export class ExercisesController {
  constructor(private readonly service: ExercisesService) {}

  @Post() @Write() @Roles(...manager)
  @ApiOperation({ summary: 'create exercise (ADMIN or authorized INSTRUCTOR)' })
  create(@Current() actor: Identity, @Body() dto: CreateExerciseDto) {
    return this.service.create(actor, dto);
  }

  @Get()
  @ApiOperation({ summary: 'List exercises (scoped to caller)' })
  list(@Current() actor: Identity, @Query() dto: ExerciseQuery) {
    return this.service.list(actor, dto);
  }

  @Get(':id')
  @ApiOperation({ summary: 'find exercise (scoped to caller)' })
  find(@Current() actor: Identity, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.find(actor, id);
  }

  @Patch(':id') @Write() @Roles(...manager)
  @ApiOperation({ summary: 'Set duration, schedule or replace a roster using the current version (ADMIN or authorized INSTRUCTOR)' })
  configure(@Current() actor: Identity, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateExerciseDto) {
    return this.service.configure(actor, id, dto);
  }

  @Post('join') @Write() @Roles('TRAINEE')
  @Throttle({ default: { limit: 15, ttl: 60000 } })
  @ApiOperation({ summary: 'join exercise (TRAINEE)' })
  join(@Current() actor: Identity, @Body() dto: JoinDto) {
    return this.service.join(actor, dto.code);
  }

  @Post(':id/leave') @Write() @Roles('TRAINEE')
  @ApiOperation({ summary: 'leave exercise (TRAINEE)' })
  leave(@Current() actor: Identity, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.leave(actor, id);
  }

  @Post(':id/start') @Write() @Roles(...manager)
  @ApiOperation({ summary: 'start exercise (ADMIN or authorized INSTRUCTOR)' })
  start(@Current() actor: Identity, @Param('id', ParseUUIDPipe) id: string, @Body() dto: VersionDto) {
    return this.service.transition(actor, id, 'start', dto.version);
  }

  @Post(':id/pause') @Write() @Roles(...manager)
  @ApiOperation({ summary: 'pause exercise (ADMIN or authorized INSTRUCTOR)' })
  pause(@Current() actor: Identity, @Param('id', ParseUUIDPipe) id: string, @Body() dto: VersionDto) {
    return this.service.transition(actor, id, 'pause', dto.version);
  }

  @Post(':id/resume') @Write() @Roles(...manager)
  @ApiOperation({ summary: 'resume exercise (ADMIN or authorized INSTRUCTOR)' })
  resume(@Current() actor: Identity, @Param('id', ParseUUIDPipe) id: string, @Body() dto: VersionDto) {
    return this.service.transition(actor, id, 'resume', dto.version);
  }

  @Post(':id/complete') @Write() @Roles(...manager)
  @ApiOperation({ summary: 'complete exercise (ADMIN or authorized INSTRUCTOR)' })
  complete(@Current() actor: Identity, @Param('id', ParseUUIDPipe) id: string, @Body() dto: VersionDto) {
    return this.service.transition(actor, id, 'complete', dto.version);
  }

  @Post(':id/cancel') @Write() @Roles(...manager)
  @ApiOperation({ summary: 'cancel exercise (ADMIN or authorized INSTRUCTOR)' })
  cancel(@Current() actor: Identity, @Param('id', ParseUUIDPipe) id: string, @Body() dto: VersionDto) {
    return this.service.transition(actor, id, 'cancel', dto.version);
  }

  @Get(':id/participants')
  @ApiOperation({ summary: 'List exercise participants (scoped to caller)' })
  participants(@Current() actor: Identity, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.participants(actor, id);
  }

  @Get(':id/history')
  @ApiOperation({ summary: 'View exercise history (scoped to caller)' })
  history(@Current() actor: Identity, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.history(actor, id);
  }
}
