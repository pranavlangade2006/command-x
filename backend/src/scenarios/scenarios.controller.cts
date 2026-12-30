import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Current, Roles, Write } from '../auth/access.cjs';
import type { Identity } from '../auth/security.cjs';
import { manager } from '../common/management.cjs';
import { ScenarioDto, ScenarioQuery, UpdateScenarioDto } from './scenarios.dto.cjs';
import { ScenariosService } from './scenarios.service.cjs';

@ApiTags('scenarios')
@ApiCookieAuth('cx_access')
@Roles(...manager)
@Controller('scenarios')
export class ScenariosController {
  constructor(private readonly service: ScenariosService) {}

  @Post() @Write()
  @ApiOperation({ summary: 'create scenario (ADMIN or authorized INSTRUCTOR)' })
  create(@Current() actor: Identity, @Body() dto: ScenarioDto) {
    return this.service.create(actor, dto);
  }

  @Get()
  @ApiOperation({ summary: 'Search the scenario library (ADMIN or authorized INSTRUCTOR)' })
  list(@Current() actor: Identity, @Query() dto: ScenarioQuery) {
    return this.service.list(actor, dto);
  }

  @Get(':id')
  @ApiOperation({ summary: 'find scenario (ADMIN or authorized INSTRUCTOR)' })
  find(@Current() actor: Identity, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.find(actor, id);
  }

  @Patch(':id') @Write()
  @ApiOperation({ summary: 'update scenario (ADMIN or authorized INSTRUCTOR)' })
  update(@Current() actor: Identity, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateScenarioDto) {
    return this.service.change(actor, id, 'EDIT', dto);
  }

  @Delete(':id') @Write()
  @ApiOperation({ summary: 'archive scenario (ADMIN or authorized INSTRUCTOR)' })
  archive(@Current() actor: Identity, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.change(actor, id, 'ARCHIVE');
  }

  @Post(':id/duplicate') @Write()
  @ApiOperation({ summary: 'duplicate scenario (ADMIN or authorized INSTRUCTOR)' })
  duplicate(@Current() actor: Identity, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.change(actor, id, 'DUPLICATE');
  }

  @Post(':id/publish') @Write()
  @ApiOperation({ summary: 'publish scenario (ADMIN or authorized INSTRUCTOR)' })
  publish(@Current() actor: Identity, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.change(actor, id, 'PUBLISH');
  }
}
