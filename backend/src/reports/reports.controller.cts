import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, StreamableFile } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiProduces, ApiPropertyOptional, ApiTags, IntersectionType } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';
import { AnalyticsService } from '../analytics/analytics.service.cjs';
import { Current, Roles, Write } from '../auth/access.cjs';
import type { Identity } from '../auth/security.cjs';
import { manager, optional, PageQuery } from '../common/management.cjs';
import { ReportsService } from './reports.service.cjs';

class Audience {
  @ApiPropertyOptional({ format: 'uuid', description: 'Manager only. Mutually exclusive with participantId.' })
  @optional() @IsUUID() teamId?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Trainees are always restricted to their own ID.' })
  @optional() @IsUUID() participantId?: string;
}
class HistoryQuery extends IntersectionType(PageQuery, Audience) {}
const exercise = () => Param('exerciseId', ParseUUIDPipe);
const revision = () => Param('revisionId', ParseUUIDPipe);

@ApiTags('after-action reviews')
@ApiCookieAuth('cx_access')
@Controller('reviews')
export class ReportsController {
  constructor(private readonly analytics: AnalyticsService, private readonly reports: ReportsService) {}

  @Get('participation') @Roles('TRAINEE')
  @ApiOperation({ summary: 'Page through own completed assignments and decision counts' })
  history(@Current() actor: Identity, @Query() page: PageQuery) {
    return this.analytics.history(actor, page);
  }

  @Get(':exerciseId/statistics')
  @ApiOperation({ summary: 'Descriptive statistics and participant summaries for an authorized completed exercise' })
  async stats(@Current() actor: Identity, @exercise() id: string, @Query() filter: Audience) {
    const { participants, stats, status, title, audience, teams, label } = await this.analytics.read(actor, id, filter);
    return { participants, stats, status, title, audience, teams, label };
  }

  @Get(':exerciseId/groups/:teamId') @Roles(...manager)
  @ApiOperation({ summary: 'Team summary for the owner or administrator' })
  async group(@Current() actor: Identity, @exercise() id: string, @Param('teamId', ParseUUIDPipe) teamId: string) {
    const { label, participants, stats } = await this.analytics.read(actor, id, { teamId });
    return { label, participants, stats };
  }

  @Get(':exerciseId/reflections')
  @ApiOperation({ summary: 'Local extractive summary and decision references within the selected audience' })
  async reflections(@Current() actor: Identity, @exercise() id: string, @Query() filter: Audience) {
    return (await this.analytics.read(actor, id, filter)).reflection;
  }

  @Post(':exerciseId/reports') @Write()
  @ApiOperation({ summary: 'Generate a completed AAR or return the matching immutable revision. Send {} for default scope.' })
  generate(@Current() actor: Identity, @exercise() id: string, @Body() body: Audience) {
    return this.reports.generate(actor, id, body);
  }

  @Get(':exerciseId/reports')
  @ApiOperation({ summary: 'Page through authorized report versions, newest first' })
  list(@Current() actor: Identity, @exercise() id: string, @Query() query: HistoryQuery) {
    return this.reports.list(actor, id, query);
  }

  @Get(':exerciseId/reports/:revisionId')
  @ApiOperation({ summary: 'Read the full authorized historical snapshot' })
  retrieve(@Current() actor: Identity, @exercise() id: string, @revision() version: string) {
    return this.reports.retrieve(actor, id, version);
  }

  @Get(':exerciseId/reports/:revisionId/pdf')
  @ApiProduces('application/pdf')
  @ApiOperation({ summary: 'Download the selected AAR version as a private PDF' })
  async pdf(@Current() actor: Identity, @exercise() id: string, @revision() version: string) {
    const bytes = await this.reports.export(actor, id, version);
    return new StreamableFile(bytes, { type: 'application/pdf',
      disposition: 'attachment; filename="Command-X-AAR-' + version + '.pdf"', length: bytes.length });
  }
}
