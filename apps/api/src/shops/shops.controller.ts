import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { IsArray, IsBoolean, IsInt, IsObject, IsOptional, IsString } from 'class-validator';
import { ShopPricingConfig } from '@smartprint/shared';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { ShopsService } from './shops.service';

class CreateShopDto {
  @IsString()
  name!: string;

  @IsString()
  slug!: string;

  @IsOptional()
  @IsString()
  address?: string;

  @IsOptional()
  @IsString()
  contact?: string;

  @IsOptional()
  @IsObject()
  operatingHours?: Record<string, string>;

  @IsOptional()
  @IsObject()
  pricingConfig?: ShopPricingConfig;

  @IsOptional()
  @IsObject()
  supportedServices?: Record<string, boolean>;

  @IsOptional()
  @IsString()
  upiId?: string;

  @IsOptional()
  @IsBoolean()
  customerUpiEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  isOpen?: boolean;

  @IsOptional()
  @IsBoolean()
  isPaused?: boolean;

  @IsOptional()
  @IsString()
  pauseMessage?: string;

  @IsOptional()
  @IsInt()
  secondsPerPage?: number;

  @IsOptional()
  @IsArray()
  addonsConfig?: unknown[];
}

class UpdateShopDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  slug?: string;

  @IsOptional()
  @IsString()
  address?: string;

  @IsOptional()
  @IsString()
  contact?: string;

  @IsOptional()
  @IsObject()
  operatingHours?: Record<string, string>;

  @IsOptional()
  @IsObject()
  pricingConfig?: ShopPricingConfig;

  @IsOptional()
  @IsObject()
  supportedServices?: Record<string, boolean>;

  @IsOptional()
  @IsString()
  upiId?: string;

  @IsOptional()
  @IsBoolean()
  customerUpiEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  isOpen?: boolean;

  @IsOptional()
  @IsBoolean()
  isPaused?: boolean;

  @IsOptional()
  @IsString()
  pauseMessage?: string;

  @IsOptional()
  @IsInt()
  secondsPerPage?: number;

  @IsOptional()
  @IsArray()
  addonsConfig?: unknown[];
}

@Controller('shops')
export class ShopsController {
  constructor(private readonly shopsService: ShopsService) {}

  @Get('public/:slug')
  getPublicShop(@Param('slug') slug: string) {
    return this.shopsService.getPublicShopBySlug(slug);
  }

  @UseGuards(JwtAuthGuard)
  @Post()
  createShop(
    @Req() req: { user: { userId: string } },
    @Body() dto: CreateShopDto,
  ) {
    return this.shopsService.createShop(req.user.userId, dto);
  }

  @UseGuards(JwtAuthGuard)
  @Get('my')
  getMyShops(@Req() req: { user: { userId: string } }) {
    return this.shopsService.getMyShops(req.user.userId);
  }

  @UseGuards(JwtAuthGuard)
  @Patch(':id')
  updateShop(
    @Param('id') id: string,
    @Req() req: { user: { userId: string } },
    @Body() dto: UpdateShopDto,
  ) {
    return this.shopsService.updateShop(id, req.user.userId, dto);
  }

  @UseGuards(JwtAuthGuard)
  @Get(':id/staff')
  getStaff(
    @Param('id') id: string,
    @Req() req: { user: { userId: string } },
  ) {
    return this.shopsService.getShopStaff(id, req.user.userId);
  }

  @UseGuards(JwtAuthGuard)
  @Post(':id/staff')
  addStaff(
    @Param('id') id: string,
    @Req() req: { user: { userId: string } },
    @Body() dto: { email: string; role: 'OWNER' | 'OPERATOR' },
  ) {
    return this.shopsService.addStaffMember(id, req.user.userId, dto);
  }

  @UseGuards(JwtAuthGuard)
  @Get(':id/qrcode')
  getQrCode(
    @Param('id') id: string,
    @Req() req: { user: { userId: string } },
  ) {
    return this.shopsService.getShopQrCode(id, req.user.userId);
  }
}
