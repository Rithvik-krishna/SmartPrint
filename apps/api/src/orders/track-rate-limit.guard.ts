import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';

@Injectable()
export class TrackRateLimitGuard implements CanActivate {
  private readonly hits = new Map<string, number[]>();
  private readonly windowMs = 60_000;
  private readonly maxRequests = 60;

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest();
    const ip: string =
      req.ip || req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown';
    const now = Date.now();
    const windowStart = now - this.windowMs;

    const recent = (this.hits.get(ip) || []).filter((ts) => ts > windowStart);
    if (recent.length >= this.maxRequests) {
      throw new HttpException(
        'Too many tracking requests. Please try again shortly.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    if (this.hits.size > 5000) {
      for (const [k, times] of this.hits.entries()) {
        if (!times.some((ts) => ts > windowStart)) this.hits.delete(k);
      }
    }

    recent.push(now);
    this.hits.set(ip, recent);
    return true;
  }
}
