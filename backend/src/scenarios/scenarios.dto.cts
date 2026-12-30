import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Difficulty, ScenarioStatus } from '@prisma/client';
import {
  ArrayMaxSize, ArrayNotEmpty, IsArray, IsEnum, IsInt, IsString, Length, Matches, Max, Min,
} from 'class-validator';
import { optional, PageQuery, trim } from '../common/management.cjs';

export class ScenarioDto {
  @ApiProperty() @trim() @IsString() @Length(1, 150)
  title!: string;

  @ApiProperty() @trim() @IsString() @Length(1, 5000)
  description!: string;

  @ApiProperty({ type: [String] }) @IsArray() @ArrayNotEmpty() @ArrayMaxSize(20)
  @Matches(/\S/, { each: true }) @Length(1, 300, { each: true })
  learningObjectives!: string[];

  @ApiProperty() @trim() @IsString() @Length(1, 80)
  domain!: string;

  @ApiProperty({ enum: Difficulty }) @IsEnum(Difficulty)
  difficulty!: Difficulty;

  @ApiProperty({ minimum: 1, maximum: 1440 }) @IsInt() @Min(1) @Max(1440)
  durationMinutes!: number;

  @ApiProperty({ minimum: 1, maximum: 500 }) @IsInt() @Min(1) @Max(500)
  capacity!: number;

  @ApiProperty() @trim() @IsString() @Length(1, 5000)
  environment!: string;

  @ApiProperty({ type: [String] }) @IsArray() @ArrayNotEmpty() @ArrayMaxSize(20)
  @Matches(/\S/, { each: true }) @Length(1, 300, { each: true })
  informationSources!: string[];
}

export class UpdateScenarioDto extends PartialType(ScenarioDto, { skipNullProperties: false }) {}

export class ScenarioQuery extends PageQuery {
  @ApiPropertyOptional({ enum: Difficulty }) @optional() @IsEnum(Difficulty)
  difficulty?: Difficulty;

  @ApiPropertyOptional({ enum: ScenarioStatus }) @optional() @IsEnum(ScenarioStatus)
  status?: ScenarioStatus;

  @ApiPropertyOptional() @optional() @trim() @IsString() @Length(1, 80)
  domain?: string;
}
