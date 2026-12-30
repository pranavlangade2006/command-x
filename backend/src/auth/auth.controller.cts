import { Body, Controller, Get, HttpCode, Post, Req, Res, UnauthorizedException } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { Current, Public, Write } from './access.cjs';
import { Credentials, RegisterDto } from './auth.dto.cjs';
import { AuthService } from './auth.service.cjs';
import type { Identity } from './security.cjs';
import { Tokens } from './tokens.cjs';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService, private readonly tokens: Tokens) {}

  @Public() @Post('register') @Write()
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @ApiOperation({ summary: 'Register an active TRAINEE' })
  register(@Body() dto: RegisterDto) {
    return this.auth.register(dto);
  }

  @Public() @Post('login') @HttpCode(200) @Write()
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @ApiUnauthorizedResponse({ description: 'Authentication failed' })
  async login(@Body() dto: Credentials, @Res({ passthrough: true }) res: Response) {
    const { user, pair } = await this.auth.login(dto);
    this.tokens.set(res, pair);
    return user;
  }

  @Public() @Post('refresh') @HttpCode(200) @Write() @ApiCookieAuth('cx_refresh')
  @ApiOperation({ summary: 'Rotate both cookies without extending the session deadline' })
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    try {
      const { user, pair } = await this.auth.refresh(req.cookies.cx_refresh);
      this.tokens.set(res, pair);
      return user;
    } catch (error) {
      if (error instanceof UnauthorizedException) this.tokens.clear(res);
      throw error;
    }
  }

  @Get('me') @ApiCookieAuth('cx_access')
  me(@Current() current: Identity) {
    return current.user;
  }

  @Post('logout') @HttpCode(204) @Write() @ApiCookieAuth('cx_access')
  async logout(@Current() current: Identity, @Res({ passthrough: true }) res: Response) {
    await this.auth.logout(current, false);
    this.tokens.clear(res);
  }

  @Post('logout-all') @HttpCode(204) @Write() @ApiCookieAuth('cx_access')
  async logoutAll(@Current() current: Identity, @Res({ passthrough: true }) res: Response) {
    await this.auth.logout(current, true);
    this.tokens.clear(res);
  }
}
