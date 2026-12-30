import { config } from 'dotenv';
import { PrismaClient, type Prisma, type Difficulty } from '@prisma/client';
import { requireDevelopment } from '../config/environment.cjs';
import { snapshot } from '../scenarios/scenarios.service.cjs';
import { code } from '../common/management.cjs';
import { adapter } from './prisma.service.cjs';

config({ quiet: true });

// Stable fixture keys and empty updates preserve edits on every rerun.
const id = (n: number) => 'b69e643f-26ae-4be9-ae55-' + String(n).padStart(12, '0');

const examples: [string, string, Difficulty, string, string, string[]][] = [
  ['Two Timetables', 'Reliability', 'EASY', 'Resolve two different opening times for the Luma fair.',
    'Compare publication dates before deciding.', ['Fair newsletter', 'Updated venue notice']],
  ['Quiet Gallery', 'Communication', 'MEDIUM', 'Organize a tour of the imaginary Fern Museum when messages arrive late.',
    'Confirm shared understanding despite missing replies.', ['Guide notes', 'Delayed messages']],
  ['The Garden Vote', 'Collaboration', 'MEDIUM', 'Choose a shared garden design for the town of Alder Bay.',
    'Explain how competing preferences informed the decision.', ['Resident survey', 'Garden club minutes']],
  ['Festival Forecast', 'Reliability', 'HARD', 'Choose an indoor or outdoor location for a fictional island festival.',
    'Agree on a plan and state uncertainty in conflicting forecasts.', ['Radio bulletin', 'Weather board', 'Organizer notes']],
];

async function managementFixtures(tx: Prisma.TransactionClient) {
  const file = config({ path: '.env.accounts', quiet: true, processEnv: {} }).parsed;
  const lookup = async (role: 'INSTRUCTOR' | 'TRAINEE') => {
    const key = 'DEV_' + role + '_EMAIL';
    const email = process.env[key] ?? file?.[key];
    if (!email) return null;
    const user = await tx.user.findFirst({ where: { role, email, status: 'ACTIVE' }, select: { id: true } });
    if (!user || !await tx.auditLog.count({ where: {
      entityId: user.id, entityType: 'User', action: 'PROVISIONED_' + role,
    } })) return null;
    return user.id;
  };
  const instructorId = await lookup('INSTRUCTOR') ?? id(2);
  const userId = await lookup('TRAINEE') ?? id(3);
  await tx.team.updateMany({ where: { id: id(4), ownerId: null, instructorId: null },
    data: { ownerId: instructorId, instructorId } });
  await tx.scenario.updateMany({ where: { id: id(5), environment: null }, data: {
    environment: 'A fictional community fair with delayed messages.',
    learningObjectives: ['Choose a reliable way to share updates.'],
    informationSources: ['Venue noticeboard', 'Organizer messages'],
  } });
  for (const [index, name] of ['Harbor Group', 'Willow Group'].entries()) {
    const teamId = id(20 + index);
    await tx.team.upsert({ where: { id: teamId }, update: {},
      create: { id: teamId, name, ownerId: instructorId, instructorId, members: { create: { userId } } } });
  }
  for (const [index, [name, domain, difficulty, description, objective, sources]] of examples.entries()) {
    const scenarioId = id(30 + index);
    const scenario = await tx.scenario.upsert({ where: { id: scenarioId }, update: {}, create: {
      id: scenarioId, code: 'SC-00' + (index + 2), name, domain, difficulty, description,
      learningObjectives: [objective], environment: description, informationSources: sources,
      authorId: instructorId, durationMinutes: 15 + index * 5, capacity: 8, status: 'PUBLISHED',
    } });
    if (index > 1) continue;
    const exerciseId = id(40 + index);
    if (await tx.exercise.count({ where: { id: exerciseId } })) continue;
    const when = new Date();
    when.setUTCDate(when.getUTCDate() + index + 1);
    when.setUTCHours(10, 0, 0, 0);
    await tx.exercise.create({ data: {
      id: exerciseId, teamId: id(20 + index), scenarioId, instructorId, scenarioSnapshot: snapshot(scenario),
      status: 'SCHEDULED', joinCode: code(), scheduledAt: when,
      participants: { create: { userId } }, events: { create: { type: 'CREATED', sequence: 1 } },
    } });
  }
}

async function seed() {
  const url = requireDevelopment(process.env.DATABASE_URL);
  if (url.host !== '127.0.0.1:35001') throw new Error('Wrong database');
  const prisma = new PrismaClient({ adapter: adapter(url, process.env.MYSQL_PUBLIC_KEY) });
  try {
    await prisma.$transaction(async tx => {
      const migration = await tx.$queryRaw<unknown[]>`
        SELECT 1 FROM _prisma_migrations
        WHERE migration_name = '20261230000000_management'
        AND finished_at IS NOT NULL AND rolled_back_at IS NULL`;
      if (!migration.length) throw new Error('Missing initial migration');

      const instructorId = id(2);
      const userId = id(3);
      const teamId = id(4);
      const scenarioId = id(5);
      const exerciseId = id(6);
      const startedAt = new Date('2026-01-15T10:00:00Z');
      const endedAt = new Date('2026-01-15T10:15:00Z');
      const participant = { exerciseId, userId };
      const users = [
        { id: id(1), displayName: 'Ava Moss', role: 'ADMIN', email: 'admin@example.invalid' },
        { id: instructorId, displayName: 'Jules Reed', role: 'INSTRUCTOR', email: 'instructor@example.invalid' },
        { id: userId, displayName: 'Kai Bell', role: 'TRAINEE', email: 'trainee@example.invalid' },
      ] as const;
      for (const user of users) {
        await tx.user.upsert({ where: { id: user.id }, create: user, update: {} });
      }
      await tx.team.upsert({
        where: { id: teamId }, create: { id: teamId, name: 'Alpha Team' }, update: {},
      });
      await tx.teamMember.upsert({
        where: { teamId_userId: { teamId, userId } }, create: { teamId, userId }, update: {},
      });
      await tx.scenario.upsert({
        where: { id: scenarioId }, update: {},
        create: {
          id: scenarioId, code: 'SC-001', name: 'Silent Network', difficulty: 'MEDIUM',
          domain: 'Communication', durationMinutes: 15, authorId: instructorId,
          description: 'Coordinate a fictional community event during a network outage.',
          status: 'PUBLISHED',
        },
      });
      const original = await tx.scenario.findUniqueOrThrow({ where: { id: scenarioId } });
      await tx.exercise.upsert({
        where: { id: exerciseId }, update: {},
        create: { id: exerciseId, teamId, scenarioId, instructorId, startedAt, endedAt, status: 'COMPLETED', scenarioSnapshot: snapshot(original) },
      });
      await tx.exerciseParticipant.upsert({
        where: { exerciseId_userId: participant }, create: { ...participant, status: 'FINISHED' }, update: {},
      });
      await tx.exerciseEvent.upsert({
        where: { id: id(7) }, update: {},
        create: { id: id(7), exerciseId, type: 'STARTED', occurredAt: startedAt },
      });
      await tx.informationReport.upsert({
        where: { id: id(8) }, update: {},
        create: { id: id(8), exerciseId, title: 'Report Alpha', content: 'Messages delayed.',
          reliability: 'HIGH', issuedAt: startedAt },
      });
      await tx.decision.upsert({
        where: { id: id(9) }, update: {},
        create: { id: id(9), ...participant, action: 'Use the venue noticeboard.',
          decidedAt: new Date('2026-01-15T10:02:00Z') },
      });
      await tx.communicationEvent.upsert({
        where: { id: id(10) }, update: {},
        create: { id: id(10), exerciseId, senderId: userId, channel: 'Noticeboard',
          message: 'Meet at the welcome desk.', occurredAt: new Date('2026-01-15T10:03:00Z') },
      });
      await tx.performanceMetric.upsert({
        where: { id: id(11) }, update: {},
        create: { id: id(11), ...participant, name: 'responseTime', value: 120, unit: 'seconds' },
      });
      await tx.afterActionReport.upsert({
        where: { id: id(12) }, update: {},
        create: { id: id(12), exerciseId, authorId: instructorId, status: 'FINAL',
          summary: 'The team shared an offline meeting point.' },
      });
      await tx.auditLog.upsert({
        where: { id: id(13) }, update: {},
        create: { id: id(13), action: 'DEMO_CREATED', entityType: 'Exercise', entityId: exerciseId },
      });
      await managementFixtures(tx);
    }, { timeout: 15000 });
    console.log('Development fixtures present.');
  } finally {
    await prisma.$disconnect();
  }
}

seed().catch(error => {
  console.error('Seed refused or failed. Check development settings and database state.', error.code ?? '');
  process.exitCode = 1;
});
