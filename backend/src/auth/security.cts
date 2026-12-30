import { randomBytes } from 'node:crypto';
import { argon2id, hash, verify } from 'argon2';
import { Prisma } from '@prisma/client';

export const publicFields = {
  id: true, email: true, displayName: true, role: true, status: true,
  createdAt: true, updatedAt: true,
} satisfies Prisma.UserSelect;
export type Profile = Prisma.UserGetPayload<{ select: typeof publicFields }>;
export type Identity = { user: Profile; sessionId: string };

export function hashPassword(password: string) {
  return hash(password, { type: argon2id, memoryCost: 65536, timeCost: 3, parallelism: 1 });
}

export function validPassword(encoded: string, password: string) {
  return verify(encoded, password);
}

// Keep the same verification work for unknown users and accounts with no password.
let dummy: Promise<string> | undefined;
export function dummyHash() {
  return dummy ??= hashPassword(randomBytes(32).toString('hex'));
}

export function audit(tx: Prisma.TransactionClient, action: string, actorId: string | null,
  entityId = actorId ?? 'unknown', entityType = 'User') {
  return tx.auditLog.create({ data: { actorId, action, entityId, entityType } });
}

export async function lockUser(tx: Prisma.TransactionClient, userId: string) {
  await tx.$queryRaw`SELECT id FROM User WHERE id = ${userId} FOR UPDATE`;
}

export function revokeSessions(tx: Prisma.TransactionClient, userId: string) {
  return tx.userSession.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
}
