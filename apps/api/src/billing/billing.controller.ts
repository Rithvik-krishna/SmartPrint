import {
  BadRequestException,
  Body,
  Controller,
  Headers,
  Param,
  Post,
  RawBodyRequest,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Request } from 'express';
import { IsString } from 'class-validator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { BillingService } from './billing.service';

class VerifySubscriptionDto {
  @IsString()
  razorpay_payment_id!: string;

  @IsString()
  razorpay_subscription_id!: string;

  @IsString()
  razorpay_signature!: string;
}

type AuthenticatedRequest = Request & { user: { userId: string } };

@Controller('billing')
export class BillingController {
  constructor(private readonly billingService: BillingService) {}

  @UseGuards(JwtAuthGuard)
  @Post('shop/:shopId/subscribe')
  createSubscription(
    @Param('shopId') shopId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.billingService.createSubscription(shopId, req.user.userId);
  }

  @UseGuards(JwtAuthGuard)
  @Post('shop/:shopId/verify')
  verifySubscription(
    @Param('shopId') shopId: string,
    @Req() req: AuthenticatedRequest,
    @Body() body: VerifySubscriptionDto,
  ) {
    return this.billingService.verifySubscriptionPayment(
      shopId,
      req.user.userId,
      body,
    );
  }

  @UseGuards(JwtAuthGuard)
  @Post('shop/:shopId/cancel')
  cancelSubscription(
    @Param('shopId') shopId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.billingService.cancelSubscription(shopId, req.user.userId);
  }

  @Post('webhook')
  handleWebhook(
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-razorpay-signature') signature?: string,
  ) {
    const rawBody =
      req.rawBody || Buffer.from(JSON.stringify(req.body || {}), 'utf8');
    if (!rawBody || rawBody.length === 0) {
      throw new BadRequestException('Empty webhook body');
    }
    return this.billingService.handleWebhook(rawBody, signature);
  }
}
