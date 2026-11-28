import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Res } from '@nestjs/common';
import { Role } from '@prisma/client';
import type { Response } from 'express';
import { AuthUser, CurrentUser, Public, Roles } from '../common/auth';
import { PageQueryDto } from '../common/pagination';
import { SimulatePaymentDto } from './finance.dto';
import { FinanceService } from './finance.service';
import { ApiTags } from '@nestjs/swagger';

@ApiTags('Finance & payments')
@Controller()
export class FinanceController {
  constructor(private service: FinanceService) {}

  /** Total sales, revenue (paid), pending payments, refunds for your scope */
  @Get('finance/summary') @Roles(Role.SUPER_ADMIN, Role.ENTERPRISE, Role.SELLER)
  summary(@CurrentUser() user: AuthUser) {
    return this.service.summary(user);
  }

  @Get('finance/payments') @Roles(Role.SUPER_ADMIN, Role.ENTERPRISE, Role.SELLER)
  payments(@CurrentUser() user: AuthUser, @Query() q: PageQueryDto) {
    return this.service.payments(user, q);
  }

  /** Start paying an order: returns the signed PayU form, or simulator mode without PayU keys */
  @Post('payments/:orderId/initiate') @Roles(Role.BUYER) @HttpCode(200)
  initiate(@Param('orderId', ParseUUIDPipe) orderId: string, @CurrentUser() user: AuthUser) {
    return this.service.initiate(orderId, user);
  }

  /** Complete a payment in simulator mode (success or failure) */
  @Post('payments/simulate') @Roles(Role.BUYER) @HttpCode(200)
  simulate(@Body() dto: SimulatePaymentDto, @CurrentUser() user: AuthUser) {
    return this.service.simulate(dto.txnid, dto.success, user);
  }

  /** PayU redirect callback (form POST). No JWT: authenticity is the reverse sha512 hash */
  @Public() @Post('payments/payu/callback')
  async payuCallback(@Body() body: Record<string, string>, @Res() res: Response) {
    res.redirect(303, await this.service.payuCallback(body));
  }
}
