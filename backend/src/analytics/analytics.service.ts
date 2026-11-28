import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { AuthUser } from '../common/auth';
import { PrismaService } from '../prisma/prisma.service';

/** Same definitions as Finance, so the charts and the Finance page always agree. */
const LIVE = Prisma.sql`o.status NOT IN ('CANCELLED', 'RETURNED')`; // sales exclude cancelled + returned

/**
 * Charts data, grouped in SQL. Buckets (days, months) are cut in the viewer's time zone, so an
 * order placed at 00:30 IST counts for that IST day, not the previous UTC one.
 * Timestamps are stored as UTC: `col AT TIME ZONE 'UTC' AT TIME ZONE tz` gives local time.
 */
@Injectable()
export class AnalyticsService {
  constructor(private prisma: PrismaService) {}

  /** Row filter for the caller: seller = own orders, enterprise = its orders, Super Admin = all. */
  private scope(u: AuthUser) {
    if (u.role === Role.SELLER) return Prisma.sql`AND o."sellerId" = ${u.sellerId}`;
    if (u.role === Role.ENTERPRISE) return Prisma.sql`AND o."enterpriseId" = ${u.enterpriseId}`;
    return Prisma.empty;
  }

  async overview(user: AuthUser, tz = 'UTC') {
    // Only real Postgres zone names get through (they're also passed as bind parameters, never concatenated).
    const known = await this.prisma.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM pg_timezone_names WHERE name = ${tz}`;
    if (!known[0].n) throw new BadRequestException(`Unknown time zone "${tz}"`);
    const scope = this.scope(user);

    const [monthly, daily, topProducts] = await Promise.all([
      // Last 12 calendar months (incl. this one), zero-filled.
      this.prisma.$queryRaw<{ month: string; sales: number; revenue: number; orders: number }[]>`
        WITH months AS (
          SELECT generate_series(date_trunc('month', now() AT TIME ZONE ${tz}) - interval '11 months',
                                 date_trunc('month', now() AT TIME ZONE ${tz}), interval '1 month') AS m
        ), sales AS (
          SELECT date_trunc('month', o."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE ${tz}) AS m,
                 SUM(o."totalAmount") AS sales, COUNT(*) AS orders
          FROM "Order" o WHERE ${LIVE} ${scope} GROUP BY 1
        ), revenue AS (
          SELECT date_trunc('month', p."paidAt" AT TIME ZONE 'UTC' AT TIME ZONE ${tz}) AS m, SUM(p.amount) AS revenue
          FROM "Payment" p JOIN "Order" o ON o.id = p."orderId" WHERE p.status = 'PAID' ${scope} GROUP BY 1
        )
        SELECT to_char(months.m, 'YYYY-MM') AS month,
               COALESCE(sales.sales, 0)::float AS sales, COALESCE(revenue.revenue, 0)::float AS revenue,
               COALESCE(sales.orders, 0)::int AS orders
        FROM months LEFT JOIN sales USING (m) LEFT JOIN revenue USING (m) ORDER BY months.m`,

      // Orders placed per day, last 30 days, zero-filled (every status: this is demand, not money).
      this.prisma.$queryRaw<{ day: string; orders: number }[]>`
        WITH days AS (
          SELECT generate_series((now() AT TIME ZONE ${tz})::date - 29, (now() AT TIME ZONE ${tz})::date, interval '1 day')::date AS d
        ), placed AS (
          SELECT (o."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE ${tz})::date AS d, COUNT(*) AS orders
          FROM "Order" o WHERE true ${scope} GROUP BY 1
        )
        SELECT to_char(days.d, 'YYYY-MM-DD') AS day, COALESCE(placed.orders, 0)::int AS orders
        FROM days LEFT JOIN placed USING (d) ORDER BY days.d`,

      // Best sellers by sales value over the same 12 months.
      this.prisma.$queryRaw<{ id: string; name: string; units: number; sales: number }[]>`
        SELECT p.id, p.name, SUM(i.quantity)::int AS units, SUM(i.subtotal)::float AS sales
        FROM "OrderItem" i JOIN "Order" o ON o.id = i."orderId" JOIN "Product" p ON p.id = i."productId"
        WHERE ${LIVE} ${scope}
          AND o."createdAt" >= ((date_trunc('month', now() AT TIME ZONE ${tz}) - interval '11 months') AT TIME ZONE ${tz}) AT TIME ZONE 'UTC'
        GROUP BY p.id, p.name ORDER BY sales DESC, p.name LIMIT 5`,
    ]);

    const sum = (rows: Record<string, any>[], k: string) => Math.round(rows.reduce((s, r) => s + Number(r[k]), 0) * 100) / 100;
    const sales = sum(monthly, 'sales');
    const orders = sum(monthly, 'orders');
    return {
      timeZone: tz,
      totals: { sales, revenue: sum(monthly, 'revenue'), orders, averageOrder: orders ? Math.round((sales / orders) * 100) / 100 : 0, ordersLast30Days: sum(daily, 'orders') },
      monthly, daily, topProducts,
    };
  }
}
