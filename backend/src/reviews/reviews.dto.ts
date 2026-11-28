import { PartialType, PickType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';

export class CreateReviewDto {
  /** The purchased line being reviewed (from a completed order) */
  @IsUUID() orderItemId!: string;
  /** 1 to 5 stars */
  @Type(() => Number) @IsInt() @Min(1) @Max(5) rating!: number;
  @IsOptional() @IsString() @MaxLength(1000) comment?: string;
}

export class UpdateReviewDto extends PartialType(PickType(CreateReviewDto, ['rating', 'comment'] as const)) {}
