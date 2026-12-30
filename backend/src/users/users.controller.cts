import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Query, Res } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { Current, Roles, Write } from '../auth/access.cjs';
import { DisplayNameDto } from '../auth/auth.dto.cjs';
import type { Identity } from '../auth/security.cjs';
import { Tokens } from '../auth/tokens.cjs';
import { ListUsersDto, PasswordDto, RoleDto, StatusDto } from './users.dto.cjs';
import { UsersService } from './users.service.cjs';

@ApiTags('users')
@ApiCookieAuth('cx_access')
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService, private readonly tokens: Tokens) {}

  @Get('profile')
  profile(@Current() current: Identity) {
    return current.user;
  }

  @Patch('profile') @Write()
  updateProfile(@Current() current: Identity, @Body() dto: DisplayNameDto) {
    return this.users.updateProfile(current.user.id, dto.displayName);
  }

  @Patch('change-password') @Write() @HttpCode(204)
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  async changePassword(@Current() current: Identity, @Body() dto: PasswordDto,
    @Res({ passthrough: true }) res: Response) {
    await this.users.changePassword(current.user.id, dto);
    this.tokens.clear(res);
  }

  @Get() @Roles('ADMIN')
  @ApiOperation({ summary: 'Search users by name or email (ADMIN)' })
  list(@Query() query: ListUsersDto) {
    return this.users.list(query);
  }

  @Get(':id') @Roles('ADMIN')
  @ApiOperation({ summary: 'Get a user by ID (ADMIN)' })
  find(@Param('id', ParseUUIDPipe) id: string) {
    return this.users.find(id);
  }

  @Patch(':id/status') @Roles('ADMIN') @Write()
  @ApiOperation({ summary: 'Change another account status and revoke sessions (ADMIN)' })
  changeStatus(@Current() current: Identity, @Param('id', ParseUUIDPipe) id: string, @Body() dto: StatusDto) {
    return this.users.changeAccess(current, id, dto);
  }

  @Patch(':id/role') @Roles('ADMIN') @Write()
  @ApiOperation({ summary: 'Change another account role and revoke sessions (ADMIN)' })
  changeRole(@Current() current: Identity, @Param('id', ParseUUIDPipe) id: string, @Body() dto: RoleDto) {
    return this.users.changeAccess(current, id, dto);
  }
}
