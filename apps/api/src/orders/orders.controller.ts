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
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { OrderStatus, PaymentMethod, PrintJobStatus } from '@prisma/client';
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
  @Max(500)
  copies!: number;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  pageRange?: string;
}

class ManualItemDto {
  @IsString()
  label!: string;

  @IsInt()
  @Min(1)
  quantity!: number;

  @IsInt()
  @Min(0)
  unitPricePaise!: number;

  @IsString()
  reason!: string;
}

class CreateOrderDto {
  @IsString()
  shopId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  customerReference?: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  customerPhone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  notes?: string;

  @IsOptional()
  @IsString()
  idempotencyKey?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  addonIds?: string[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => OrderDocumentItemDto)
  items?: OrderDocumentItemDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ManualItemDto)
  manualItems?: ManualItemDto[];
}

class RecordPrintJobDto {
  @IsString()
  documentId!: string;

  @IsEnum(PrintJobStatus)
  printStatus!: PrintJobStatus;

  @IsOptional()
  @IsString()
  notes?: string;
}

class PaymentCorrectionDto {
  @IsEnum(['VOID', 'REFUND'])
  entryType!: 'VOID' | 'REFUND';

  @IsInt()
  @Min(1)
  amountPaise!: number;

  @IsEnum(PaymentMethod)
  paymentMethod!: PaymentMethod;

  @IsString()
  reason!: string;

  @IsOptional()
  @IsString()
  relatedPaymentId?: string;
}

class UpdateOrderStatusDto {
  @IsEnum(OrderStatus)
  status!: OrderStatus;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsString()
  holdReason?: string;
}

class ReorderDto {
  @IsEnum(['UP', 'DOWN'])
  direction!: 'UP' | 'DOWN';
}

class ReprintDto {
  @IsOptional()
  @IsString()
  reason?: string;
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

  @UseGuards(TrackRateLimitGuard)
  @Post()
  createOrder(@Body() dto: CreateOrderDto) {
    return this.ordersService.createOrder({
      ...dto,
      items: dto.items || [],
    });
  }

  @UseGuards(JwtAuthGuard)
  @Post('walk-in')
  createWalkInOrder(
    @Req() req: { user: { userId: string } },
    @Body() dto: CreateOrderDto,
  ) {
    return this.ordersService.createWalkInOrder(req.user.userId, dto);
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

  @UseGuards(TrackRateLimitGuard)
  @Post('track/:publicToken/cancel')
  cancelByCustomer(@Param('publicToken') publicToken: string) {
    return this.ordersService.cancelOrderByPublicToken(publicToken);
  }

  @UseGuards(JwtAuthGuard)
  @Get('shop/:shopId/lookup')
  lookupOrders(
    @Param('shopId') shopId: string,
    @Query('q') q = '',
    @Req() req: { user: { userId: string } },
  ) {
    return this.ordersService.lookupOrders(shopId, req.user.userId, q);
  }

  @UseGuards(JwtAuthGuard)
  @Get('shop/:shopId/summary')
  getTodaySummary(
    @Param('shopId') shopId: string,
    @Req() req: { user: { userId: string } },
  ) {
    return this.ordersService.getTodaySummary(shopId, req.user.userId);
  }

  @UseGuards(JwtAuthGuard)
  @Get('shop/:shopId/export.csv')
  async exportTodayCsv(
    @Param('shopId') shopId: string,
    @Req() req: { user: { userId: string } },
    @Res() res: Response,
  ) {
    const csv = await this.ordersService.exportTodayCsv(shopId, req.user.userId);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="smartprint-today.csv"');
    return res.send(csv);
  }

  @UseGuards(JwtAuthGuard)
  @Get('shop/:shopId')
  getShopQueue(
    @Param('shopId') shopId: string,
    @Query('view') view: 'active' | 'ready' | 'unpaid' | 'completed' | 'all' = 'active',
    @Query('page') page = '1',
    @Query('pageSize') pageSize = '20',
    @Req() req: { user: { userId: string } },
  ) {
    return this.ordersService.getShopQueue(
      shopId,
      req.user.userId,
      view,
      parseInt(page, 10) || 1,
      parseInt(pageSize, 10) || 20,
    );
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
      dto.holdReason,
    );
  }

  @UseGuards(JwtAuthGuard)
  @Post(':orderId/skip')
  skipOrder(
    @Param('orderId') orderId: string,
    @Req() req: { user: { userId: string } },
  ) {
    return this.ordersService.skipOrder(orderId, req.user.userId);
  }

  @UseGuards(JwtAuthGuard)
  @Post(':orderId/reorder')
  reorderOrder(
    @Param('orderId') orderId: string,
    @Req() req: { user: { userId: string } },
    @Body() dto: ReorderDto,
  ) {
    return this.ordersService.reorderOrder(orderId, req.user.userId, dto.direction);
  }

  @UseGuards(JwtAuthGuard)
  @Post(':orderId/reprint')
  reprintOrder(
    @Param('orderId') orderId: string,
    @Req() req: { user: { userId: string } },
    @Body() dto: ReprintDto,
  ) {
    return this.ordersService.reprintOrder(orderId, req.user.userId, dto.reason);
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
  @Post(':orderId/print-jobs')
  recordPrintJob(
    @Param('orderId') orderId: string,
    @Req() req: { user: { userId: string } },
    @Body() dto: RecordPrintJobDto,
  ) {
    return this.ordersService.recordPrintJob(orderId, req.user.userId, dto);
  }

  @UseGuards(JwtAuthGuard)
  @Post(':orderId/payments/correction')
  recordPaymentCorrection(
    @Param('orderId') orderId: string,
    @Req() req: { user: { userId: string } },
    @Body() dto: PaymentCorrectionDto,
  ) {
    return this.ordersService.recordPaymentCorrection(
      orderId,
      req.user.userId,
      dto,
    );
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
