import { Controller, Get, Module } from '@nestjs/common';
import { PrismaModule } from './prisma/prisma.module';
import { RealtimeModule } from './realtime/realtime.module';
import { AuthModule } from './auth/auth.module';
import { ShopsModule } from './shops/shops.module';
import { DocumentsModule } from './documents/documents.module';
import { OrdersModule } from './orders/orders.module';
import { BillingModule } from './billing/billing.module';
import { RazorpayModule } from './payments/razorpay.module';
import { ReferralsModule } from './referrals/referrals.module';

@Controller('health')
class HealthController {
  @Get()
  check() {
    return { status: 'ok', service: 'smartprint-api', timestamp: new Date().toISOString() };
  }
}

@Module({
  imports: [
    PrismaModule,
    RealtimeModule,
    AuthModule,
    ShopsModule,
    DocumentsModule,
    OrdersModule,
    BillingModule,
    RazorpayModule,
    ReferralsModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
