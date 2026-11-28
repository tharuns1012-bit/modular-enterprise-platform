import { Controller, Get } from '@nestjs/common';
import { AuthUser, CurrentUser } from '../common/auth';
import { DashboardService } from './dashboard.service';
import { ApiTags } from '@nestjs/swagger';

@ApiTags('Dashboard')
@Controller('dashboard')
export class DashboardController {
  constructor(private service: DashboardService) {}

  /** Role-based stat cards, orders by status, recent orders (live from the DB) */
  @Get()
  stats(@CurrentUser() user: AuthUser) {
    return this.service.stats(user);
  }
}
