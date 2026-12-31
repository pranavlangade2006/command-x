import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ExerciseStatus } from '@prisma/client';
import {
  ArrayMaxSize, ArrayUnique, IsArray, IsDateString, IsEnum, IsInt, IsUUID, Matches, Min, Max,
} from 'class-validator';
import { optional, PageQuery } from '../common/management.cjs';

export class VersionDto {
  @ApiPropertyOptional({ description: 'Reject stale changes when supplied' })
  @optional() @IsInt() @Min(1)
  version?: number;
}

export class ConfigureDto {
  @ApiPropertyOptional({ minimum: 1, maximum: 86400, description: 'Defaults to the frozen scenario duration' })
  @optional() @IsInt() @Min(1) @Max(86400)
  durationSeconds?: number;

  @ApiPropertyOptional({ format: 'date-time' })
  @optional() @IsDateString({ strict: true }) @Matches(/T.*(Z|[+-]\d\d:\d\d)$/)
  scheduledAt?: string;

  @ApiPropertyOptional({ type: [String], description: 'Full roster of active team members' })
  @optional() @IsArray() @ArrayMaxSize(500) @ArrayUnique() @IsUUID('all', { each: true })
  participantIds?: string[];
}

export class CreateExerciseDto extends ConfigureDto {
  @ApiProperty() @IsUUID()
  scenarioId!: string;

  @ApiProperty() @IsUUID()
  teamId!: string;

  @ApiPropertyOptional({ type: [String] })
  @optional() @IsArray() @ArrayMaxSize(19) @ArrayUnique() @IsUUID('all', { each: true })
  additionalTeamIds?: string[];

  @ApiPropertyOptional({ description: 'UUID for safe retries' }) @optional() @IsUUID()
  requestId?: string;
}

export class UpdateExerciseDto extends ConfigureDto {
  @ApiProperty({ minimum: 1 }) @IsInt() @Min(1)
  version!: number;
}

export class ExerciseQuery extends PageQuery {
  @ApiPropertyOptional({ enum: ExerciseStatus }) @optional() @IsEnum(ExerciseStatus)
  status?: ExerciseStatus;

  @ApiPropertyOptional() @optional() @IsUUID()
  teamId?: string;
}
