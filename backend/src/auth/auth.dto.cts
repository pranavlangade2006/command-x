import { Transform } from 'class-transformer';
import { IsEmail, IsString, Length, Matches, MaxLength } from 'class-validator';
import { ApiProperty, IntersectionType } from '@nestjs/swagger';

export class DisplayNameDto {
  @ApiProperty({ minLength: 1, maxLength: 100 })
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString() @Length(1, 100) @Matches(/^[^\p{Cc}]+$/u)
  displayName!: string;
}

export class Credentials {
  @ApiProperty({ format: 'email' })
  @Transform(({ value }) => typeof value === 'string' ? value.trim().toLowerCase() : value)
  @IsEmail() @MaxLength(254)
  email!: string;

  @ApiProperty({ format: 'password', minLength: 12, maxLength: 128, writeOnly: true })
  @IsString() @Length(12, 128) @Matches(/\S/)
  password!: string;
}

export class RegisterDto extends IntersectionType(Credentials, DisplayNameDto) {}
