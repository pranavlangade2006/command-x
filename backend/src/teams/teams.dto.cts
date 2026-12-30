import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { TeamStatus } from '@prisma/client';
import { IsEnum, IsIn, IsInt, IsString, IsUUID, Length, Max, Min, IsEmail } from 'class-validator';
import { PageQuery, optional, trim } from '../common/management.cjs';

export class TeamDto {
  @ApiProperty() @trim() @IsString() @Length(1, 100)
  name!: string;

  @ApiPropertyOptional({ description: 'Active instructor UUID' }) @optional() @IsUUID()
  instructorId?: string;

  @ApiPropertyOptional({ enum: ['ACTIVE', 'STANDBY'] }) @optional() @IsIn(['ACTIVE', 'STANDBY'])
  status?: 'ACTIVE' | 'STANDBY';
}

export class UpdateTeamDto extends PartialType(TeamDto, { skipNullProperties: false }) {}

export class TeamQuery extends PageQuery {
  @ApiPropertyOptional({ enum: TeamStatus }) @optional() @IsEnum(TeamStatus)
  status?: TeamStatus;
}

export class MemberDto {
  @ApiPropertyOptional() @optional() @IsUUID()
  userId?: string;

  @ApiPropertyOptional() @optional() @trim() @IsEmail()
  email?: string;
}

export class InviteDto {
  @ApiPropertyOptional({ default: 1440, minimum: 1, maximum: 10080 })
  @IsInt() @Min(1) @Max(10080)
  expiresInMinutes = 1440;
}
