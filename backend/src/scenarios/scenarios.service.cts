import { ConflictException, Injectable } from '@nestjs/common';
import { Prisma, type Scenario } from '@prisma/client';
import { audit, type Identity } from '../auth/security.cjs';
import { PrismaService } from '../database/prisma.service.cjs';
import { assertChange, code, mutate, paging, required, term } from '../common/management.cjs';
import type { ScenarioDto, ScenarioQuery, UpdateScenarioDto } from './scenarios.dto.cjs';

export function snapshot(s: Scenario) {
  return {
    id: s.id, title: s.name, code: s.code, authorId: s.authorId, description: s.description,
    learningObjectives: s.learningObjectives ?? [], domain: s.domain, difficulty: s.difficulty,
    durationMinutes: s.durationMinutes, capacity: s.capacity, environment: s.environment ?? '',
    informationSources: s.informationSources ?? [],
  };
}

function present(s: Scenario) {
  return { ...snapshot(s), status: s.status, createdAt: s.createdAt, updatedAt: s.updatedAt };
}

function access({ user }: Identity, edit = false): Prisma.ScenarioWhereInput {
  if (user.role === 'ADMIN') return {};
  return edit ? { authorId: user.id } : { OR: [{ authorId: user.id }, { status: 'PUBLISHED' }] };
}

@Injectable()
export class ScenariosService {
  constructor(private readonly db: PrismaService) {}

  async list(actor: Identity, query: ScenarioQuery) {
    const { page, limit, difficulty, domain, status } = query;
    const search = term(query.search);
    const where: Prisma.ScenarioWhereInput = {
      AND: [access(actor), { difficulty, domain, status: status ?? { not: 'ARCHIVED' } }],
      ...(search && { OR: [{ name: { contains: search } }, { description: { contains: search } }] }),
    };
    const [items, total] = await this.db.$transaction([
      this.db.scenario.findMany({ where, ...paging(query), orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }] }),
      this.db.scenario.count({ where }),
    ]);
    return { items: items.map(present), page, limit, total };
  }

  async find(actor: Identity, id: string) {
    return present(required(await this.db.scenario.findFirst({ where: { id, ...access(actor) } })));
  }

  create(actor: Identity, dto: ScenarioDto) {
    return mutate(this.db, actor, async tx => {
      const { title, ...fields } = dto;
      const row = await tx.scenario.create({ data: {
        ...fields, name: title, code: 'SC-' + code(), authorId: actor.user.id,
      } });
      await audit(tx, 'SCENARIO_CREATED', actor.user.id, row.id, 'Scenario');
      return present(row);
    });
  }

  change(actor: Identity, id: string, action: 'EDIT' | 'ARCHIVE' | 'PUBLISH' | 'DUPLICATE', dto?: UpdateScenarioDto) {
    return mutate(this.db, actor, async tx => {
      await tx.$queryRaw`SELECT id FROM Scenario WHERE id = ${id} FOR UPDATE`;
      const old = required(await tx.scenario.findFirst({ where: { id, ...access(actor, action !== 'DUPLICATE') } }));
      if (old.status === 'ARCHIVED') throw new ConflictException();
      let row: Scenario;
      if (action === 'DUPLICATE') {
        row = await tx.scenario.create({ data: {
          name: ('Copy of ' + old.name).slice(0, 150), code: 'SC-' + code(), authorId: actor.user.id,
          domain: old.domain, description: old.description, difficulty: old.difficulty,
          learningObjectives: old.learningObjectives ?? [], informationSources: old.informationSources ?? [],
          environment: old.environment, durationMinutes: old.durationMinutes, capacity: old.capacity,
        } });
      } else if (dto) {
        assertChange(dto);
        const { title, ...fields } = dto;
        row = await tx.scenario.update({ where: { id }, data: { name: title, ...fields, status: 'DRAFT' } });
      } else {
        if (action === 'PUBLISH' && old.status === 'PUBLISHED') return present(old);
        row = await tx.scenario.update({ where: { id }, data: {
          status: action === 'PUBLISH' ? 'PUBLISHED' : 'ARCHIVED',
        } });
      }
      await audit(tx, 'SCENARIO_' + action, actor.user.id, row.id, 'Scenario');
      return present(row);
    });
  }
}
