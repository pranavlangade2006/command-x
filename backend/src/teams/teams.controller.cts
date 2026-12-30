import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Current, Roles, Write } from '../auth/access.cjs';
import type { Identity } from '../auth/security.cjs';
import { JoinDto, manager } from '../common/management.cjs';
import { InviteDto, MemberDto, TeamDto, TeamQuery, UpdateTeamDto } from './teams.dto.cjs';
import { TeamsService } from './teams.service.cjs';

@ApiTags('teams')
@ApiCookieAuth('cx_access')
@Controller('teams')
export class TeamsController {
  constructor(private readonly service: TeamsService) {}

  @Post() @Write() @Roles(...manager)
  @ApiOperation({ summary: 'create team (ADMIN or authorized INSTRUCTOR)' })
  create(@Current() actor: Identity, @Body() dto: TeamDto) {
    return this.service.create(actor, dto);
  }

  @Get()
  @ApiOperation({ summary: 'List teams (scoped to caller)' })
  list(@Current() actor: Identity, @Query() dto: TeamQuery) {
    return this.service.list(actor, dto);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get team and member directory (scoped to caller)' })
  find(@Current() actor: Identity, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.find(actor, id);
  }

  @Patch(':id') @Write() @Roles(...manager)
  @ApiOperation({ summary: 'update team (ADMIN or authorized INSTRUCTOR)' })
  update(@Current() actor: Identity, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateTeamDto) {
    return this.service.update(actor, id, dto);
  }

  @Delete(':id') @Write() @Roles(...manager)
  @ApiOperation({ summary: 'archive team (ADMIN or authorized INSTRUCTOR)' })
  archive(@Current() actor: Identity, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.update(actor, id, { status: 'ARCHIVED' });
  }

  @Post(':id/members') @Write() @Roles(...manager)
  @ApiOperation({ summary: 'Add a registered trainee (ADMIN or authorized INSTRUCTOR)' })
  addMember(@Current() actor: Identity, @Param('id', ParseUUIDPipe) id: string, @Body() dto: MemberDto) {
    return this.service.add(actor, id, dto);
  }

  @Delete(':id/members/:userId') @Write() @Roles(...manager)
  @ApiOperation({ summary: 'Remove a member (ADMIN or authorized INSTRUCTOR)' })
  removeMember(@Current() actor: Identity, @Param('id', ParseUUIDPipe) id: string, @Param('userId', ParseUUIDPipe) userId: string) {
    return this.service.remove(actor, id, userId);
  }

  @Post(':id/invitations') @Write() @Roles(...manager)
  @ApiOperation({ summary: 'Generate a single-use invitation (ADMIN or authorized INSTRUCTOR)' })
  invite(@Current() actor: Identity, @Param('id', ParseUUIDPipe) id: string, @Body() dto: InviteDto) {
    return this.service.invite(actor, id, dto.expiresInMinutes);
  }

  @Post('join') @Write() @Roles('TRAINEE')
  @Throttle({ default: { limit: 15, ttl: 60000 } })
  @ApiOperation({ summary: 'join team (TRAINEE)' })
  join(@Current() actor: Identity, @Body() dto: JoinDto) {
    return this.service.join(actor, dto.code);
  }

  @Post(':id/leave') @Write() @Roles('TRAINEE')
  @ApiOperation({ summary: 'leave team (TRAINEE)' })
  leave(@Current() actor: Identity, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.remove(actor, id, actor.user.id);
  }
}
