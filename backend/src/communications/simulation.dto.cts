import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Reliability, SimulationType } from '@prisma/client';
import {
  ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsBoolean, IsDateString, IsEnum, IsInt,
  IsNumber, IsString, IsUUID, Length, Matches, Max, Min, ValidateIf,
} from 'class-validator';
import { optional, trim } from '../common/management.cjs';

export class SimulationDto {
  @ApiProperty({ enum: SimulationType }) @IsEnum(SimulationType)
  type!: SimulationType;

  @ApiProperty({ type: [String], description: 'Exact fictional source labels affected by this rule' })
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(32) @ArrayUnique()
  @IsString({ each: true }) @Length(1, 80, { each: true })
  @Matches(/^\S(?:[^\r\n]*\S)?$/, { each: true })
  sources!: string[];

  @ApiPropertyOptional({ default: false }) @optional() @IsBoolean()
  enabled?: boolean;

  @ApiPropertyOptional({ minimum: 0, maximum: 86400000, description: 'Positive for DELAYED' })
  @optional() @IsInt() @Min(0) @Max(86400000)
  delayMs?: number;

  @ApiPropertyOptional({ minimum: 0, maximum: 1, default: 0 })
  @optional() @IsNumber() @Min(0) @Max(1)
  missingProbability?: number;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time' })
  @ValidateIf((_, v) => v != null) @IsDateString({ strict: true }) @Matches(/T.*(Z|[+-]\d\d:\d\d)$/)
  startsAt?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time', description: 'Required for UNAVAILABLE' })
  @ValidateIf((_, v) => v != null) @IsDateString({ strict: true }) @Matches(/T.*(Z|[+-]\d\d:\d\d)$/)
  endsAt?: string | null;
}

export class UpdateSimulationDto extends PartialType(SimulationDto, { skipNullProperties: false }) {}

export class ReportDto {
  @ApiPropertyOptional({ format: 'date-time', description: 'Earliest release time, with an explicit UTC offset' })
  @optional() @IsDateString({ strict: true }) @Matches(/T.*(Z|[+-]\d\d:\d\d)$/)
  releaseAt?: string;

  @ApiProperty({ format: 'uuid', description: 'Unique per exercise. Reuse for identical retries.' })
  @IsUUID() requestId!: string;

  @ApiProperty({ format: 'uuid' }) @IsUUID()
  recipientId!: string;

  @ApiProperty() @trim() @IsString() @Length(1, 80) @Matches(/^[^\r\n]+$/)
  source!: string;

  @ApiProperty() @trim() @IsString() @Length(1, 180)
  title!: string;

  @ApiProperty({ description: 'Fictional plain text' }) @trim() @IsString() @Length(1, 4000)
  content!: string;

  @ApiPropertyOptional({ description: 'Conflicting fictional account for CONTRADICTORY delivery' })
  @optional() @trim() @IsString() @Length(1, 4000)
  alternative?: string;

  @ApiPropertyOptional({ enum: Reliability, default: 'MEDIUM' }) @optional() @IsEnum(Reliability)
  reliability?: Reliability;
}
