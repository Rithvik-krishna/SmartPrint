import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { IsInt, IsOptional, IsString, Min } from 'class-validator';
import { RazorpayService } from './razorpay.service';

class CreateRazorpayOrderDto {
  @IsInt()
  @Min(100, { message: 'Amount must be at least 100 paise' })
  amount!: number;

  @IsOptional()
  @IsString()
  currency?: string;

  @IsOptional()
  @IsString()
  receipt?: string;
}

class VerifyRazorpayPaymentDto {
  @IsString()
  razorpay_order_id!: string;

  @IsString()
  razorpay_payment_id!: string;

  @IsString()
  razorpay_signature!: string;

  @IsOptional()
  @IsString()
  publicToken?: string;

  @IsOptional()
  @IsInt()
  @Min(100)
  amountPaise?: number;
}

@Controller('api')
export class RazorpayController {
  constructor(private readonly razorpayService: RazorpayService) {}

  @Post('create-order')
  @HttpCode(HttpStatus.OK)
  createOrder(@Body() body: CreateRazorpayOrderDto) {
    return this.razorpayService.createOrder(body);
  }

  @Post('verify-payment')
  @HttpCode(HttpStatus.OK)
  verifyPayment(@Body() body: VerifyRazorpayPaymentDto) {
    return this.razorpayService.verifyPayment(body);
  }
}
