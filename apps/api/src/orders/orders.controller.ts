import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Response } from 'express';
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { OrderStatus, PaymentMethod } from '@prisma/client';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OrdersService, OrderDocumentItemInput } from './orders.service';
import { TrackRateLimitGuard } from './track-rate-limit.guard';

class OrderDocumentItemDto implements OrderDocumentItemInput {
  @IsString()
  documentId!: string;

  @IsString()
  colourMode!: 'BW' | 'COLOUR';

  @IsString()
  duplexMode!: 'SINGLE_SIDED' | 'DOUBLE_SIDED';

  @IsString()
  paperSize!: 'A4' | 'A3';

  @IsString()
  orientation!: 'PORTRAIT' | 'LANDSCAPE';

  @IsNumber()
  @Min(1)
  copies!: number;

  @IsOptional()
  @IsString()
  pageRange?: string;
}

class CreateOrderDto {
  @IsString()
  shopId!: string;

  @IsOptional()
  @IsString()
  customerReference?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsString()
  idempotencyKey?: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => OrderDocumentItemDto)
  items!: OrderDocumentItemDto[];
}

class UpdateOrderStatusDto {
  @IsEnum(OrderStatus)
  status!: OrderStatus;

  @IsOptional()
  @IsString()
  notes?: string;
}

class AdjustPriceDto {
  @IsInt()
  amountPaise!: number;

  @IsString()
  reason!: string;

  @IsOptional()
  @IsBoolean()
  visibleToCustomer?: boolean;
}

class RecordPaymentDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  amountPaise?: number;

  @IsOptional()
  @IsNumber()
  @Min(0.01)
  amount?: number;

  @IsEnum(PaymentMethod)
  paymentMethod!: PaymentMethod;

  @IsOptional()
  @IsString()
  notes?: string;
}

@Controller('orders')
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Post()
  createOrder(@Body() dto: CreateOrderDto) {
    return this.ordersService.createOrder(dto);
  }

  @UseGuards(TrackRateLimitGuard)
  @Get('track/:publicToken')
  trackOrder(
    @Param('publicToken') publicToken: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Robots-Tag', 'noindex');
    res.setHeader('Cache-Control', 'no-store');
    return this.ordersService.trackOrderByPublicToken(publicToken);
  }

  @UseGuards(JwtAuthGuard)
  @Get('shop/:shopId')
  getShopQueue(
    @Param('shopId') shopId: string,
    @Query('view') view: 'active' | 'ready' | 'unpaid' | 'completed' | 'all' = 'active',
    @Req() req: { user: { userId: string } },
  ) {
    return this.ordersService.getShopQueue(shopId, req.user.userId, view);
  }

  @UseGuards(JwtAuthGuard)
  @Patch(':orderId/status')
  updateStatus(
    @Param('orderId') orderId: string,
    @Req() req: { user: { userId: string } },
    @Body() dto: UpdateOrderStatusDto,
  ) {
    return this.ordersService.updateOrderStatus(
      orderId,
      req.user.userId,
      dto.status,
      dto.notes,
    );
  }

  @UseGuards(JwtAuthGuard)
  @Post(':orderId/revert-status')
  revertStatus(
    @Param('orderId') orderId: string,
    @Req() req: { user: { userId: string } },
  ) {
    return this.ordersService.revertLastStatus(orderId, req.user.userId);
  }

  @UseGuards(JwtAuthGuard)
  @Post(':orderId/adjust-price')
  adjustPrice(
    @Param('orderId') orderId: string,
    @Req() req: { user: { userId: string } },
    @Body() dto: AdjustPriceDto,
  ) {
    return this.ordersService.addPriceAdjustment(orderId, req.user.userId, dto);
  }

  @UseGuards(JwtAuthGuard)
  @Post(':orderId/payments')
  recordPayment(
    @Param('orderId') orderId: string,
    @Req() req: { user: { userId: string } },
    @Body() dto: RecordPaymentDto,
  ) {
    return this.ordersService.recordPayment(orderId, req.user.userId, dto);
  }
}
