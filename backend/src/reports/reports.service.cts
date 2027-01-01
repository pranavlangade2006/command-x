import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { access, AnalyticsService, audienceOf, type Selection } from '../analytics/analytics.service.cjs';
import { audit, type Identity } from '../auth/security.cjs';
import { mutate, paging, required, type PageQuery } from '../common/management.cjs';
import { PrismaService } from '../database/prisma.service.cjs';
import { renderPdf } from './pdf.cjs';

const metadata = { id: true, version: true, status: true, generatedAt: true, audience: true };

@Injectable()
export class ReportsService {
  constructor(private readonly db: PrismaService, private readonly analytics: AnalyticsService) {}

  generate(actor: Identity, exerciseId: string, filter: Selection) {
    return mutate(this.db, actor, async tx => {
      required(await tx.exercise.findFirst({ where: access(actor, exerciseId), select: { id: true } }));
      await tx.$queryRaw`SELECT id FROM Exercise WHERE id = ${exerciseId} FOR UPDATE`;
      const snapshot = await this.analytics.snapshot(tx, actor, exerciseId, filter);
      const { audience } = snapshot;
      const authorId = actor.user.id;
      const parent = await tx.afterActionReport.upsert({
        where: { exerciseId }, update: {}, create: {
          authorId, exerciseId, status: 'FINAL', summary: 'Completed exercise review. See authorized report versions.',
        },
      });
      const key = { reportId: parent.id, audience };
      const fingerprint = createHash('sha256').update(JSON.stringify(snapshot)).digest('hex');
      const existing = await tx.reportRevision.findUnique({
        where: { reportId_audience_fingerprint: { ...key, fingerprint } }, select: metadata,
      });
      if (existing) return existing;
      const previous = await tx.reportRevision.findFirst({
        where: key, orderBy: { version: 'desc' }, select: { version: true },
      });
      const revision = await tx.reportRevision.create({ data: {
        ...key, authorId, fingerprint, version: (previous?.version ?? 0) + 1, snapshot,
      }, select: metadata });
      const measurements = snapshot.participants.flatMap(p => [
        { exerciseId, userId: p.id, name: 'aar.v1.decisions', value: p.decisions, unit: 'count' },
        ...(p.firstResponseMs === null ? [] : [{
          exerciseId, userId: p.id, name: 'aar.v1.firstResponse', value: p.firstResponseMs, unit: 'milliseconds',
        }]),
      ]);
      if (measurements.length) await tx.performanceMetric.createMany({ data: measurements, skipDuplicates: true });
      await audit(tx, 'AAR_GENERATED', authorId, revision.id, 'ReportRevision');
      return revision;
    });
  }

  list(actor: Identity, id: string, page: PageQuery & Selection) {
    const audience = actor.user.role === 'TRAINEE' || page.teamId || page.participantId
      ? audienceOf(actor, page) : undefined;
    return this.db.$transaction(async tx => {
      const exercise = required(await tx.exercise.findFirst({ where: access(actor, id), select: { id: true } }));
      const where = { report: { exerciseId: exercise.id }, audience, status: 'FINAL' as const };
      const items = await tx.reportRevision.findMany({
        where, ...paging(page), select: metadata, orderBy: [{ generatedAt: 'desc' }, { id: 'desc' }],
      });
      return { items, total: await tx.reportRevision.count({ where }), page: page.page, limit: page.limit };
    });
  }

  async retrieve(actor: Identity, exerciseId: string, id: string) {
    const audience = actor.user.role === 'TRAINEE' ? audienceOf(actor, {}) : undefined;
    return required(await this.db.reportRevision.findFirst({
      where: { id, audience, status: 'FINAL', report: { exercise: access(actor, exerciseId) } },
      select: { ...metadata, snapshot: true },
    }));
  }

  async export(actor: Identity, exerciseId: string, id: string) {
    const revision = await this.retrieve(actor, exerciseId, id);
    const bytes = await renderPdf(revision);
    // Recheck both the session and access after potentially lengthy rendering.
    await mutate(this.db, actor, async tx => {
      required(await tx.exercise.findFirst({ where: access(actor, exerciseId), select: { id: true } }));
      await audit(tx, 'AAR_PDF_EXPORTED', actor.user.id, revision.id, 'ReportRevision');
    });
    return bytes;
  }
}
