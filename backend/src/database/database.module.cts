import { Module } from '@nestjs/common';
import { PrismaService } from './prisma.service.cjs';

@Module({ providers: [PrismaService], exports: [PrismaService] })
export class DatabaseModule {}
