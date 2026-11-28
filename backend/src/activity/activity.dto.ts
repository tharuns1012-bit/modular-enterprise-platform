import { IsISO8601, IsIn, IsOptional, IsUUID } from 'class-validator';
import { SearchQueryDto } from '../common/pagination.dto';

/** Areas match the first part of `action` (auth.login -> auth). */
export const ACTIVITY_AREAS = ['auth', 'enterprises', 'users', 'sellers', 'buyers', 'products', 'orders', 'crm', 'finance', 'reviews'] as const;

export class ActivityQueryDto extends SearchQueryDto {
  @IsOptional() @IsIn(ACTIVITY_AREAS) area?: (typeof ACTIVITY_AREAS)[number];
  @IsOptional() @IsUUID() enterpriseId?: string;
  @IsOptional() @IsUUID() actorId?: string;
  /** ISO date-time, inclusive */
  @IsOptional() @IsISO8601() from?: string;
  /** ISO date-time, inclusive */
  @IsOptional() @IsISO8601() to?: string;
}
