import { Injectable, ConflictException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
  ) {}

  async register(data: { name: string; email: string; phone?: string; password: string }) {
    const existing = await this.prisma.user.findUnique({ where: { email: data.email.toLowerCase() } });
    if (existing) {
      throw new ConflictException('Email is already registered');
    }

    const passwordHash = await bcrypt.hash(data.password, 10);
    const user = await this.prisma.user.create({
      data: {
        name: data.name,
        email: data.email.toLowerCase(),
        phone: data.phone,
        passwordHash,
      },
    });

    const token = this.signToken(user.id, user.email, user.name);
    return {
      accessToken: token,
      user: { id: user.id, name: user.name, email: user.email, phone: user.phone },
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
