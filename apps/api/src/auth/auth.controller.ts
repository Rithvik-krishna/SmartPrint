import {
  Body,
  Controller,
  Get,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { IsEmail, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { Request, Response } from 'express';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { LoginRateLimitGuard } from './login-rate-limit.guard';

class RegisterDto {
  @IsString()
  @MaxLength(100)
  name!: string;

  @IsEmail()
  @MaxLength(200)
  email!: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  phone?: string;

  @IsString()
  @MinLength(6)
  @MaxLength(128)
  password!: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  referralCode?: string;
}

class LoginDto {
  @IsEmail()
  @MaxLength(200)
  email!: string;

  @IsString()
  @MaxLength(128)
  password!: string;
}

function getRequestOrigin(req: Request): string | undefined {
  const forwardedHost = req.headers['x-forwarded-host'];
  const host = (Array.isArray(forwardedHost) ? forwardedHost[0] : forwardedHost) || req.get('host');
  if (!host) return undefined;
  const forwardedProto = req.headers['x-forwarded-proto'];
  const proto =
    (Array.isArray(forwardedProto) ? forwardedProto[0] : forwardedProto)?.split(',')[0]?.trim() ||
    req.protocol ||
    'http';
  return `${proto}://${host}`;
}

function setSessionCookie(res: Response, token: string) {
  res.cookie('smartprint_session', token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/',
  });
}

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @UseGuards(LoginRateLimitGuard)
  @Post('register')
  async register(
    @Body() dto: RegisterDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.register(dto);
    setSessionCookie(res, result.accessToken);
    return result;
  }

  @UseGuards(LoginRateLimitGuard)
  @Post('login')
  async login(
    @Body() dto: LoginDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.login(dto);
    setSessionCookie(res, result.accessToken);
    return result;
  }

  @Post('logout')
  logout(@Res({ passthrough: true }) res: Response) {
    res.clearCookie('smartprint_session', { path: '/' });
    return { ok: true };
  }

  @UseGuards(JwtAuthGuard)
  @Get('me')
  me(@Req() req: { user: { userId: string } }) {
    return this.authService.getProfile(req.user.userId);
  }

  @Get('google')
  googleAuth(
    @Query('ref') ref: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    try {
      const url = this.authService.getGoogleAuthUrl(ref, getRequestOrigin(req));
      return res.redirect(url);
    } catch (err) {
      const webBaseUrl = this.authService.getWebBaseUrl();
      const message = err instanceof Error ? err.message : 'Google sign-in is unavailable';
      return res.redirect(`${webBaseUrl}/login?error=${encodeURIComponent(message)}`);
    }
  }

  @Get('google/callback')
  async googleCallback(
    @Req() req: Request,
    @Query('code') code: string | undefined,
    @Query('state') state: string | undefined,
    @Query('error') oauthError: string | undefined,
    @Res() res: Response,
  ) {
    const webBaseUrl = this.authService.getWebBaseUrl();

    if (oauthError) {
      return res.redirect(
        `${webBaseUrl}/login?error=${encodeURIComponent('Google sign-in was cancelled or denied')}`,
      );
    }

    if (!code || !state) {
      return res.redirect(
        `${webBaseUrl}/login?error=${encodeURIComponent('Missing Google OAuth callback parameters')}`,
      );
    }

    try {
      const result = await this.authService.handleGoogleCallback(
        code,
        state,
        getRequestOrigin(req),
      );
      setSessionCookie(res, result.accessToken);
      return res.redirect(
        `${webBaseUrl}/login#googleToken=${encodeURIComponent(result.accessToken)}`,
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Google sign-in failed';
      return res.redirect(`${webBaseUrl}/login?error=${encodeURIComponent(message)}`);
    }
  }
}
