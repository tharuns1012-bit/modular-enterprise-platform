import { BadRequestException } from '@nestjs/common';
import { PageQueryDto, SortOrder } from './pagination.dto';

export * from './pagination.dto';

/** Whitelist of sortable fields: public name -> Prisma orderBy (can be nested, e.g. user.name). */
export type SortMap<T> = Record<string, (dir: SortOrder) => T>;

/**
 * skip/take/orderBy for Prisma. Unknown sort fields are rejected (no sorting on arbitrary columns),
 * and `id` is added as a tie-breaker so rows never jump between pages when values are equal.
 */
export function pageArgs<T>(q: PageQueryDto, sorts: SortMap<T>, fallback: string) {
  const key = q.sort ?? fallback;
  if (!sorts[key]) throw new BadRequestException(`Cannot sort by "${key}". Allowed: ${Object.keys(sorts).join(', ')}`);
  return { skip: (q.page - 1) * q.limit, take: q.limit, orderBy: [sorts[key](q.order), { id: 'asc' as const }] as T[] };
}

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
}

export const toPage = <T>([items, total]: [T[], number], q: PageQueryDto): Page<T> => ({ items, total, page: q.page, limit: q.limit });
