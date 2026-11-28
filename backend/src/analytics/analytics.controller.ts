import { Controller, Get, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { AuthUser, CurrentUser, Roles } from '../common/auth';
import { AnalyticsService } from './analytics.service';

class AnalyticsQueryDto {
  /** IANA time zone for day/month buckets, e.g. Asia/Kolkata (default UTC) */
  @IsOptional() @IsString() @MaxLength(64) @Matches(/^[A-Za-z][A-Za-z0-9_+/-]*$/) tz?: string;
}

@ApiTags('Analytics')
@Controller('analytics')
@Roles(Role.SUPER_ADMIN, Role.ENTERPRISE, Role.SELLER)
export class AnalyticsController {
  constructor(private service: AnalyticsService) {}

  /** 12-month sales vs revenue, orders per day (30 days), top products: scoped to your role */
  @Get()
  overview(@CurrentUser() user: AuthUser, @Query() q: AnalyticsQueryDto) {
    return this.service.overview(user, q.tz);
  }
}
