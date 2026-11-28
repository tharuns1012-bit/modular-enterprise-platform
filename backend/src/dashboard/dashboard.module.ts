import { Module } from '@nestjs/common';
import { FinanceService } from '../finance/finance.service';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';

@Module({ controllers: [DashboardController], providers: [DashboardService, FinanceService] })
export class DashboardModule {}
