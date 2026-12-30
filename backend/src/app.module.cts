import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { validateEnvironment, type Environment } from './config/environment.cjs';
import { RealtimeModule } from './realtime/realtime.module.cjs';
import { HealthModule } from './health/health.module.cjs';
import { AuthModule } from './auth/auth.module.cjs';
import { UsersModule } from './users/users.module.cjs';
import { TeamsModule } from './teams/teams.module.cjs';
import { ScenariosModule } from './scenarios/scenarios.module.cjs';
import { ExercisesModule } from './exercises/exercises.module.cjs';
import { CommunicationsModule } from './communications/communications.module.cjs';
import { DecisionsModule } from './decisions/decisions.module.cjs';
import { AnalyticsModule } from './analytics/analytics.module.cjs';
import { ReportsModule } from './reports/reports.module.cjs';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnvironment }),
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Environment, true>) => [{
        ttl: config.get('RATE_WINDOW_MS', { infer: true }),
        limit: config.get('RATE_LIMIT', { infer: true }),
      }],
    }),
    HealthModule,
    RealtimeModule,
    AuthModule,
    UsersModule,
    TeamsModule,
    ScenariosModule,
    ExercisesModule,
    CommunicationsModule,
    DecisionsModule,
    AnalyticsModule,
    ReportsModule,
  ],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
