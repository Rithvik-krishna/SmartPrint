import { Body, Controller, Get, Post, Req, UseGuards } from '@nestjs/common';
import { IsString } from 'class-validator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { ReferralsService } from './referrals.service';

class ClaimReferralDto {
  @IsString()
  shopId!: string;
}

type AuthenticatedRequest = { user: { userId: string } };

@Controller('referrals')
@UseGuards(JwtAuthGuard)
export class ReferralsController {
  constructor(private readonly referralsService: ReferralsService) {}

  @Get('me')
  getMySummary(@Req() req: AuthenticatedRequest) {
    return this.referralsService.getMyReferralSummary(req.user.userId);
  }

  @Post('claim')
  claimToShop(@Req() req: AuthenticatedRequest, @Body() dto: ClaimReferralDto) {
    return this.referralsService.claimRewardToShop(req.user.userId, dto.shopId);
  }
}
