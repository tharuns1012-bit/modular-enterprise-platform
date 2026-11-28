import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { Role } from '@prisma/client';
import { AuthUser, CurrentUser, Roles } from '../common/auth';
import { CheckoutDto, CreateOrderDto, DecideReturnDto, OrderQueryDto, RequestReturnDto, UpdateOrderStatusDto } from './orders.dto';
import { OrdersService } from './orders.service';
import { ApiTags } from '@nestjs/swagger';

// Every role can list/read orders; the service scopes them (buyer: own, seller: own, enterprise: tenant).
@ApiTags('Orders')
@Controller('orders')
export class OrdersController {
  constructor(private service: OrdersService) {}

  /** List orders in your scope (buyer: own, seller: own, enterprise: tenant) */
  @Get()
  findAll(@CurrentUser() user: AuthUser, @Query() q: OrderQueryDto) {
    return this.service.findAll(user, q);
  }

  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.service.findOne(id, user);
  }

  /** Buyer places an order: reserves stock and creates a pending payment */
  /** Buyer checks out a cart: one order per seller, each with its own pending payment. All-or-nothing on stock */
  /** Invoice for a paid order (409 until it is paid). Same visibility as the order itself */
  @Get(':id/invoice')
  invoice(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.service.invoice(id, user);
  }

  /** Buyer requests a return for a completed order (within the return window) */
  @Post(':id/return') @Roles(Role.BUYER)
  requestReturn(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RequestReturnDto, @CurrentUser() user: AuthUser) {
    return this.service.requestReturn(id, dto.reason, user);
  }

  /** Seller / enterprise approves (refund + restock) or rejects (with a note) a return request */
  @Patch(':id/return') @Roles(Role.SUPER_ADMIN, Role.ENTERPRISE, Role.SELLER)
  decideReturn(@Param('id', ParseUUIDPipe) id: string, @Body() dto: DecideReturnDto, @CurrentUser() user: AuthUser) {
    return this.service.decideReturn(id, dto.decision, dto.note, user);
  }

  @Post('checkout') @Roles(Role.BUYER)
  async checkout(@Body() dto: CheckoutDto, @CurrentUser() user: AuthUser) {
    return { orders: await this.service.checkout(dto, user) };
  }

  @Post() @Roles(Role.BUYER)
  create(@Body() dto: CreateOrderDto, @CurrentUser() user: AuthUser) {
    return this.service.create(dto, user);
  }

  /** Move an order along PENDING > CONFIRMED > PROCESSING > SHIPPED > COMPLETED (or CANCELLED) */
  @Patch(':id/status')
  updateStatus(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateOrderStatusDto, @CurrentUser() user: AuthUser) {
    return this.service.updateStatus(id, dto.status, user);
  }
}
