import { BadRequestException } from '@nestjs/common';
import { stockAlert } from '../products/products.service';
import { publicName } from '../reviews/reviews.service';
import { PageQueryDto, SortMap, pageArgs } from './pagination';

describe('pagination + sorting', () => {
  const sorts: SortMap<Record<string, 'asc' | 'desc'>> = { name: (d) => ({ name: d }), createdAt: (d) => ({ createdAt: d }) };
  const q = (over: Partial<PageQueryDto>) => Object.assign(new PageQueryDto(), over);

  it('turns page/limit into skip/take', () => {
    expect(pageArgs(q({ page: 3, limit: 10 }), sorts, 'createdAt')).toMatchObject({ skip: 20, take: 10 });
  });

  it('always adds id as a tie-breaker so rows never repeat or vanish between pages', () => {
    expect(pageArgs(q({ sort: 'name', order: 'asc' }), sorts, 'createdAt').orderBy).toEqual([{ name: 'asc' }, { id: 'asc' }]);
  });

  it('defaults to the fallback sort, newest first', () => {
    expect(pageArgs(q({}), sorts, 'createdAt').orderBy[0]).toEqual({ createdAt: 'desc' });
  });

  it('refuses to sort by anything not whitelisted (e.g. passwordHash)', () => {
    expect(() => pageArgs(q({ sort: 'passwordHash' }), sorts, 'createdAt')).toThrow(BadRequestException);
  });
});

describe('low-stock alerts', () => {
  const p = { id: 'p1', name: 'Lamp', lowStockThreshold: 5, seller: { userId: 'seller-user' } };

  it('fires once when stock crosses the level', () => {
    expect(stockAlert(p, 6, 5)).toMatchObject({ userId: 'seller-user', type: 'LOW_STOCK', title: 'Low stock: Lamp', body: 'Only 5 left (your alert level is 5).' });
    expect(stockAlert(p, 5, 4)).toBeNull(); // already low: no repeat
    expect(stockAlert(p, 20, 10)).toBeNull(); // still healthy
  });

  it('sends "Out of stock" when it reaches zero (even jumping straight past the level)', () => {
    expect(stockAlert(p, 9, 0)?.title).toBe('Out of stock: Lamp');
    expect(stockAlert(p, 0, 0)).toBeNull();
  });

  it('raising the alert level above current stock counts as crossing it', () => {
    expect(stockAlert({ ...p, lowStockThreshold: 10 }, 8, 8, 5)?.title).toBe('Low stock: Lamp');
    expect(stockAlert({ ...p, lowStockThreshold: 10 }, 8, 8, 10)).toBeNull(); // was already low under the old level
  });

  it('links the seller straight to the low-stock filter', () => {
    expect(stockAlert(p, 6, 5)?.link).toBe('/products?lowStock=true');
  });
});

describe('public reviewer names', () => {
  it('shows first name + last initial only', () => {
    expect(publicName('Pooja Patel')).toBe('Pooja P.');
    expect(publicName('  Asha   Rao  ')).toBe('Asha R.');
    expect(publicName('Mary Anne Smith')).toBe('Mary S.');
    expect(publicName('Cher')).toBe('Cher');
  });
});
