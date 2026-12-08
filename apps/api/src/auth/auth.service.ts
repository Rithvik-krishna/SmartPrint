import {
  Injectable,
  ConflictException,
  UnauthorizedException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { randomBytes } from 'crypto';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.service';
import { ReferralsService } from '../referrals/referrals.service';

interface GoogleUserInfo {
  email?: string;
  email_verified?: boolean;
  name?: string;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly referralsService: ReferralsService,
  ) {}

  getWebBaseUrl(): string {
    return (process.env.WEB_URL || process.env.APP_BASE_URL || 'http://localhost:3000').replace(
      /\/+$/,
      '',
    );
  }

  private getGoogleConfig(requestOrigin?: string) {
    const clientId = (process.env.GOOGLE_CLIENT_ID || process.env.CLIENT_ID || '').trim();
    const clientSecret = (
      process.env.GOOGLE_CLIENT_SECRET ||
      process.env.CLIENT_SECRET ||
      ''
    ).trim();

    if (!clientId || !clientSecret) {
      throw new ServiceUnavailableException(
        'Google OAuth is not configured on the server (missing CLIENT_ID / CLIENT_SECRET).',
      );
    }

    const apiPort = process.env.PORT || process.env.API_PORT || '4000';
    const apiBaseUrl = (
      process.env.API_BASE_URL ||
      requestOrigin ||
      `http://localhost:${apiPort}`
    ).replace(/\/+$/, '');
    const redirectUri = (
      process.env.GOOGLE_REDIRECT_URI || `${apiBaseUrl}/auth/google/callback`
    ).trim();

    return { clientId, clientSecret, redirectUri };
  }

  getGoogleAuthUrl(referralCode?: string, requestOrigin?: string): string {
    const { clientId, redirectUri } = this.getGoogleConfig(requestOrigin);
    const state = this.jwtService.sign(
      {
        purpose: 'google-oauth',
        nonce: randomBytes(16).toString('hex'),
        ...(referralCode?.trim() ? { ref: referralCode.trim().toUpperCase() } : {}),
      },
      { expiresIn: '10m' },
    );

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      access_type: 'online',
      prompt: 'select_account',
    });

    return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  }

  async handleGoogleCallback(code: string, state: string, requestOrigin?: string) {
    let refCode: string | undefined;
    try {
      const payload = this.jwtService.verify<{ purpose?: string; ref?: string }>(state);
      if (payload.purpose !== 'google-oauth') {
        throw new UnauthorizedException('Invalid OAuth state');
      }
      refCode = payload.ref;
    } catch {
      throw new UnauthorizedException('Invalid or expired OAuth state');
    }

    const { clientId, clientSecret, redirectUri } = this.getGoogleConfig(requestOrigin);

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }),
    });

    if (!tokenRes.ok) {
      throw new UnauthorizedException('Failed to exchange Google authorization code');
    }

    const tokenData = (await tokenRes.json()) as { access_token?: string };
    if (!tokenData.access_token) {
      throw new UnauthorizedException('Missing Google access token');
    }

    const userInfoRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });

    if (!userInfoRes.ok) {
      throw new UnauthorizedException('Failed to fetch Google user profile');
    }

    const profile = (await userInfoRes.json()) as GoogleUserInfo;
    if (!profile.email || !profile.email_verified) {
      throw new UnauthorizedException('Google account email is missing or not verified');
    }

    return this.loginWithGoogle({
      email: profile.email,
      name: profile.name,
      referralCode: refCode,
    });
  }

  async loginWithGoogle(data: { email: string; name?: string; referralCode?: string }) {
    const email = data.email.toLowerCase();
    let user = await this.prisma.user.findUnique({ where: { email } });

    if (!user) {
      const referrer = data.referralCode?.trim()
        ? await this.referralsService.resolveReferrerByCode(data.referralCode).catch(() => null)
        : null;
      const ownReferralCode = await this.referralsService.generateUniqueReferralCode();
      const placeholderHash = await bcrypt.hash(randomBytes(32).toString('hex'), 10);
      user = await this.prisma.user.create({
        data: {
          name: data.name?.trim() || email.split('@')[0],
          email,
          passwordHash: placeholderHash,
          referralCode: ownReferralCode,
        },
      });
      if (referrer) {
        await this.referralsService.recordReferral(user.id, referrer.id);
      }
    }

    const token = this.signToken(user.id, user.email, user.name);
    return {
      accessToken: token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        referralCode: user.referralCode,
      },
    };
  }

  async register(data: {
    name: string;
    email: string;
    phone?: string;
    password: string;
    referralCode?: string;
  }) {
    const existing = await this.prisma.user.findUnique({ where: { email: data.email.toLowerCase() } });
    if (existing) {
      throw new ConflictException('Email is already registered');
    }

    const referrer = data.referralCode?.trim()
      ? await this.referralsService.resolveReferrerByCode(data.referralCode)
      : null;

    const ownReferralCode = await this.referralsService.generateUniqueReferralCode();
    const passwordHash = await bcrypt.hash(data.password, 10);
    const user = await this.prisma.user.create({
      data: {
        name: data.name,
        email: data.email.toLowerCase(),
        phone: data.phone,
        passwordHash,
        referralCode: ownReferralCode,
      },
    });

    if (referrer) {
      await this.referralsService.recordReferral(user.id, referrer.id);
    }

    const token = this.signToken(user.id, user.email, user.name);
    return {
      accessToken: token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        referralCode: user.referralCode,
      },
    };
  }

  async login(data: { email: string; password: string }) {
    const user = await this.prisma.user.findUnique({ where: { email: data.email.toLowerCase() } });
    if (!user) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const valid = await bcrypt.compare(data.password, user.passwordHash);
    if (!valid) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const token = this.signToken(user.id, user.email, user.name);
    return {
      accessToken: token,
      user: { id: user.id, name: user.name, email: user.email, phone: user.phone },
    };
  }

  async getProfile(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        ownedShops: {
          select: { id: true, name: true, slug: true, status: true },
        },
        staffRoles: {
          include: {
            shop: { select: { id: true, name: true, slug: true, status: true } },
          },
        },
      },
    });
    return user;
  }

  private signToken(userId: string, email: string, name: string) {
    return this.jwtService.sign({ sub: userId, email, name });
  }
}
