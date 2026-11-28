import { Module } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { AuthGuard } from './common/auth';
import { ActivityInterceptor } from './activity/activity.interceptor';
import { ActivityModule } from './activity/activity.module';
import { NotificationsModule } from './notifications/notifications.module';
import { ReviewsModule } from './reviews/reviews.module';
import { AnalyticsModule } from './analytics/analytics.module';
import { PrismaModule } from './prisma/prisma.service';
import { AuthModule } from './auth/auth.module';
import { UsersModule } from './users/users.module';
import { EnterprisesModule } from './enterprises/enterprises.module';
import { SellersModule } from './sellers/sellers.module';
import { BuyersModule } from './buyers/buyers.module';
import { ProductsModule } from './products/products.module';
import { OrdersModule } from './orders/orders.module';
import { CrmModule } from './crm/crm.module';
import { FinanceModule } from './finance/finance.module';
import { DashboardModule } from './dashboard/dashboard.module';

@Module({
  imports: [
    JwtModule.registerAsync({
      global: true,
      // Access tokens are short-lived; the refresh cookie (auth module) renews them silently.
      useFactory: () => ({ secret: process.env.JWT_SECRET ?? 'dev-secret', signOptions: { expiresIn: (process.env.ACCESS_TOKEN_TTL || '15m') as any } }),
    }),
    PrismaModule, ActivityModule, NotificationsModule, AuthModule, UsersModule, EnterprisesModule, SellersModule, BuyersModule,
    ProductsModule, OrdersModule, ReviewsModule, AnalyticsModule, CrmModule, FinanceModule, DashboardModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_INTERCEPTOR, useClass: ActivityInterceptor },
  ],
})
export class AppModule {}
