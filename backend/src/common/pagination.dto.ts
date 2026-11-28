import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';

export type SortOrder = 'asc' | 'desc';

/** ?page=&limit=&sort=&order= — every list endpoint's query DTO extends this. */
// Defaults make these non-optional in TypeScript, so tell Swagger explicitly that clients may omit them.
export class PageQueryDto {
  /** 1-based page number */
  @ApiPropertyOptional({ default: 1 })
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page: number = 1;
  /** Rows per page (max 100) */
  @ApiPropertyOptional({ default: 10 })
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit: number = 10;
  /** Field to sort by; each endpoint allows its own list (unknown fields return 400) */
  @IsOptional() @IsString() sort?: string;
  @ApiPropertyOptional({ enum: ['asc', 'desc'], default: 'desc' })
  @IsOptional() @IsIn(['asc', 'desc']) order: SortOrder = 'desc';
}

/** Common search field shared by most list endpoints. */
export class SearchQueryDto extends PageQueryDto {
  /** Case-insensitive match on name / email */
  @IsOptional() @IsString() search?: string;
}
