import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Current, Roles, Write } from '../auth/access.cjs';
import type { Identity } from '../auth/security.cjs';
import { manager, PageQuery } from '../common/management.cjs';
import { ReportDto, SimulationDto, UpdateSimulationDto } from './simulation.dto.cjs';
import { SimulationService } from './simulation.service.cjs';

@ApiTags('fictional simulations')
@ApiCookieAuth('cx_access')
@Controller('simulations/:exerciseId')
export class SimulationController {
  constructor(private readonly service: SimulationService) {}

  @Get()
  @ApiOperation({ summary: 'Read feed status. Only the exercise instructor and admins see the rule.' })
  state(@Current() actor: Identity, @Param('exerciseId', ParseUUIDPipe) id: string) {
    return this.service.state(actor, id);
  }

  @Post() @Write() @Roles(...manager)
  @ApiOperation({ summary: 'Create the fictional delivery rule for a nonterminal exercise (owner or admin)' })
  create(@Current() actor: Identity, @Param('exerciseId', ParseUUIDPipe) id: string, @Body() dto: SimulationDto) {
    return this.service.configure(actor, id, 'create', dto);
  }

  @Patch() @Write() @Roles(...manager)
  @ApiOperation({ summary: 'Update future delivery decisions (owner or admin)' })
  update(@Current() actor: Identity, @Param('exerciseId', ParseUUIDPipe) id: string, @Body() dto: UpdateSimulationDto) {
    return this.service.configure(actor, id, 'update', dto);
  }

  @Post('enable') @Write() @Roles(...manager)
  @ApiOperation({ summary: 'Enable the configured rule (owner or admin)' })
  enable(@Current() actor: Identity, @Param('exerciseId', ParseUUIDPipe) id: string) {
    return this.service.configure(actor, id, 'enable');
  }

  @Post('disable') @Write() @Roles(...manager)
  @ApiOperation({ summary: 'Disable the rule for new reports (owner or admin)' })
  disable(@Current() actor: Identity, @Param('exerciseId', ParseUUIDPipe) id: string) {
    return this.service.configure(actor, id, 'disable');
  }

  @Post('restore') @Write() @Roles(...manager)
  @ApiOperation({ summary: 'Restore normal delivery and release pending reports in a running exercise (owner or admin)' })
  restore(@Current() actor: Identity, @Param('exerciseId', ParseUUIDPipe) id: string) {
    return this.service.configure(actor, id, 'restore');
  }

  @Post('reports') @Write() @Roles(...manager)
  @ApiOperation({ summary: 'Issue one fictional report to an assigned trainee during RUNNING (owner or admin)' })
  report(@Current() actor: Identity, @Param('exerciseId', ParseUUIDPipe) id: string, @Body() dto: ReportDto) {
    return this.service.createReport(actor, id, dto);
  }

  @Get('reports')
  @ApiOperation({ summary: 'Review reports. Trainees see only their own delivered copies.' })
  reports(@Current() actor: Identity, @Param('exerciseId', ParseUUIDPipe) id: string, @Query() page: PageQuery) {
    return this.service.reports(actor, id, page);
  }

  @Get('history') @Roles(...manager)
  @ApiOperation({ summary: 'Review simulation decisions and outcomes (owner or admin)' })
  history(@Current() actor: Identity, @Param('exerciseId', ParseUUIDPipe) id: string, @Query() page: PageQuery) {
    return this.service.history(actor, id, page);
  }
}
