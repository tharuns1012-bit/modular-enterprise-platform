import { CallHandler, ExecutionContext, Injectable, NestInterceptor, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { mergeMap } from 'rxjs';
import { AuthUser } from '../common/auth';
import { ActivityService, actorOf } from './activity.service';

const MUTATING = new Set(['POST', 'PATCH', 'PUT', 'DELETE']);

/** Opt a controller or route out of the activity log (e.g. marking notifications read). */
export const SkipActivity = () => SetMetadata('skipActivity', true);

/** Controller -> what the record is called in a sentence. */
const ENTITY: Record<string, string> = {
  Enterprises: 'enterprise', Users: 'user', Sellers: 'seller', Buyers: 'buyer',
  Products: 'product', Orders: 'order', Crm: 'customer', Finance: 'order', Reviews: 'review',
};

/** Handler -> verb. Unlisted handlers fall back to "did <handler> on". */
const VERB: Record<string, string> = {
  create: 'Created', update: 'Updated', remove: 'Deleted', updateStatus: 'Changed status of',
  addNote: 'Added a note to', initiate: 'Started payment for', simulate: 'Completed payment for', restock: 'Restocked', requestReturn: 'Requested a return for', approve: 'Approved', reject: 'Rejected',
};

const shortId = (id?: string) => (id ? `#${id.slice(0, 8).toUpperCase()}` : '');

/**
 * Records every successful create/update/delete made by a logged-in user, so new endpoints are
 * audited without extra code. Public routes (login, refresh, logout, PayU callback) have no
 * req.user and are logged explicitly where they happen instead.
 * Only whitelisted fields go into `meta`; request bodies (passwords!) are never stored.
 */
@Injectable()
export class ActivityInterceptor implements NestInterceptor {
  constructor(private activity: ActivityService, private reflector: Reflector) {}

  intercept(ctx: ExecutionContext, next: CallHandler) {
    const req = ctx.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    if (ctx.getType() !== 'http' || !MUTATING.has(req.method)) return next.handle();
    if (this.reflector.getAllAndOverride<boolean>('skipActivity', [ctx.getHandler(), ctx.getClass()])) return next.handle();

    const controller = ctx.getClass().name.replace(/Controller$/, '');
    const handler = ctx.getHandler().name;
    // Awaited before the response is sent, so the entry exists as soon as the client sees success.
    return next.handle().pipe(
      mergeMap(async (res: any) => {
        if (req.user) await this.activity.record(this.describe(req, req.user, controller, handler, res));
        return res;
      }),
    );
  }

  private describe(req: Request, user: AuthUser, controller: string, handler: string, res: any) {
    const entity = ENTITY[controller] ?? controller.toLowerCase();
    // CRM notes are about the customer in the URL, not the note row itself.
    const id: string | undefined = controller === 'Crm' ? req.params.id : res?.orderId ?? res?.id ?? req.params.id ?? req.params.orderId;
    const name: string | undefined = res?.name ?? res?.user?.name ?? res?.buyer?.user?.name;
    const label = entity === 'order' ? shortId(id) : name ? `“${name}”` : shortId(id);
    const status: string | undefined = req.body?.status;

    let summary = `${VERB[handler] ?? `Did ${handler} on`} ${entity} ${label}`.trim();
    if (handler === 'updateStatus' && status) summary = `Changed order ${label} status to ${status}`;
    if (handler === 'simulate') summary = `Payment ${req.body?.success ? 'succeeded' : 'failed'} for order ${label}`;
    if (handler === 'decideReturn') summary = `${req.body?.decision === 'APPROVE' ? 'Approved' : 'Rejected'} the return of order ${label}`;
    if (controller === 'Reviews' && res?.product) summary = `${handler === 'create' ? 'Reviewed' : 'Updated the review of'} product “${res.product.name}” (${res.rating}★)`;
    if (handler === 'restock') summary = `Restocked product ${label} (+${req.body?.add}, now ${res?.stock})`;
    if (handler === 'checkout' && Array.isArray(res?.orders)) {
      const n = res.orders.length;
      summary = `Checked out a cart: ${n} order${n > 1 ? 's' : ''} (${res.orders.map((o: any) => shortId(o.id)).join(', ')})`;
      res = { ...res, enterpriseId: res.orders[0]?.enterpriseId, id: res.orders[0]?.id };
    }

    return {
      action: `${controller.toLowerCase()}.${handler}`,
      summary,
      actor: actorOf(user),
      // The data's enterprise (a Super Admin acting on Acme logs Acme), else the actor's own.
      enterpriseId: (entity === 'enterprise' ? id : res?.enterpriseId) ?? user.enterpriseId,
      // Taken from the response when present: after a delete the row is gone and can't be looked up.
      enterpriseName: entity === 'enterprise' ? name : res?.enterprise?.name,
      entityType: entity,
      entityId: id,
      meta: { method: req.method, path: req.originalUrl.split('?')[0], ...(status && { status }) },
      ip: req.ip,
    };
  }
}
