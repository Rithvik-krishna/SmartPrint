import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';

@Injectable()
export class LoginRateLimitGuard implements CanActivate {
  private readonly attempts = new Map<string, number[]>();
  private readonly windowMs = 60_000;
  private readonly maxAttempts = 10;

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest();
    const ip: string =
      req.ip || req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown';
    const email: string = typeof req.body?.email === 'string' ? req.body.email.toLowerCase() : '';
    const key = `${ip}:${email}`;
    const now = Date.now();
    const windowStart = now - this.windowMs;

    const recent = (this.attempts.get(key) || []).filter((ts) => ts > windowStart);
    if (recent.length >= this.maxAttempts) {
      throw new HttpException(
        'Too many authentication attempts. Please try again in a minute.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    if (this.attempts.size > 5000) {
      for (const [k, times] of this.attempts.entries()) {
        if (!times.some((ts) => ts > windowStart)) this.attempts.delete(k);
      }
    }

    recent.push(now);
    this.attempts.set(key, recent);
    return true;
  }
}
