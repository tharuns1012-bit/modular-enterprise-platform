import { PartialType, OmitType } from '@nestjs/mapped-types';
import { ActiveStatus } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsEnum, IsInt, IsNumber, IsOptional, IsString, IsUUID, Max, Min, MinLength } from 'class-validator';
import { PageQueryDto } from '../common/pagination';

export class CreateProductDto {
  @IsString() @MinLength(2) name!: string;
  @IsOptional() @IsString() description?: string;
  @IsString() @MinLength(2) category!: string;
  @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(9999999999) price!: number;
  @Type(() => Number) @IsInt() @Min(0) stock!: number;
  @IsOptional() @IsEnum(ActiveStatus) status?: ActiveStatus;
  /** Alert the seller when stock falls to this level or below (default 5) */
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(100000) lowStockThreshold?: number;
  // Required when an Enterprise/Super Admin creates a product; sellers always own what they create.
  @IsOptional() @IsUUID() sellerId?: string;
}

export class UpdateProductDto extends PartialType(OmitType(CreateProductDto, ['sellerId'] as const)) {}

export class ProductQueryDto extends PageQueryDto {
  @IsOptional() @IsString() search?: string;
  @IsOptional() @IsString() category?: string;
  @IsOptional() @IsEnum(ActiveStatus) status?: ActiveStatus;
  @IsOptional() @IsUUID() sellerId?: string;
  /** Only products at or below their low-stock level */
  @IsOptional() @Transform(({ value }) => value === true || value === 'true') @IsBoolean() lowStock?: boolean;
}

export class RestockDto {
  /** Units to add (atomic increment) */
  @Type(() => Number) @IsInt() @Min(1) @Max(10000) add!: number;
}
