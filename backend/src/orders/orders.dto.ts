import { OrderStatus, ReturnStatus } from '@prisma/client';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsEnum, IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { PageQueryDto } from '../common/pagination';

export class CreateOrderDto {
  @IsUUID() productId!: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(1000) quantity!: number;
}

/** A cart: each product once. Checkout creates one order per seller. */
export class CheckoutDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50)
  @ArrayUnique((i: CreateOrderDto) => i.productId, { message: 'Each product can appear only once in the cart' })
  @ValidateNested({ each: true }) @Type(() => CreateOrderDto)
  items!: CreateOrderDto[];
}

export class UpdateOrderStatusDto {
  @IsEnum(OrderStatus) status!: OrderStatus;
}

export class OrderQueryDto extends PageQueryDto {
  @IsOptional() @IsEnum(OrderStatus) status?: OrderStatus;
  @IsOptional() @IsString() search?: string;
  /** Only orders whose return request is in this state (e.g. REQUESTED = waiting for a decision) */
  @IsOptional() @IsEnum(ReturnStatus) returns?: ReturnStatus;
}

export class RequestReturnDto {
  /** Why the buyer is sending it back */
  @IsString() @MinLength(10, { message: 'Please describe the reason in at least 10 characters' }) @MaxLength(500) reason!: string;
}

export class DecideReturnDto {
  @IsIn(['APPROVE', 'REJECT']) decision!: 'APPROVE' | 'REJECT';
  /** Shown to the buyer. Required when rejecting */
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}
