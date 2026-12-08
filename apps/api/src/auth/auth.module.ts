import { Global, Module, OnModuleInit } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { LoginRateLimitGuard } from './login-rate-limit.guard';
import { ReferralsModule } from '../referrals/referrals.module';

@Global()
@Module({
  imports: [
    ReferralsModule,
    JwtModule.registerAsync({
      useFactory: () => {
        const secret = process.env.JWT_SECRET;
        if (!secret || secret.length < 32) {
          throw new Error(
            'JWT_SECRET env variable is required and must be at least 32 characters long.',
          );
        }
        return {
          secret,
          signOptions: { expiresIn: '7d' },
        };
      },
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, JwtAuthGuard, LoginRateLimitGuard],
  exports: [JwtModule, JwtAuthGuard, AuthService],
})
export class AuthModule implements OnModuleInit {
  onModuleInit() {
    const secret = process.env.JWT_SECRET;
    if (!secret || secret.length < 32) {
      throw new Error(
        'JWT_SECRET env variable is required and must be at least 32 characters long.',
      );
    }
  }
}
