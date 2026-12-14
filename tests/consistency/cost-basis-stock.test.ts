import { beforeEach, expect, it, vi } from 'vitest';
import { loadPersonalStockPosition } from '@/lib/stock-personal-data';

const asset = vi.hoisted(() => vi.fn());
vi.mock('@/lib/prisma', () => ({
  default: { asset: { findUnique: asset }, portfolio: { findFirst: vi.fn() } },
  withRetry: (task: () => unknown) => task(),
}));

function trades(id: string, method: 'FIFO' | 'AVCO') {
  return [100, 200, 180].map((price, i) => ({
    portfolioId: id, id: id + i, portfolio: { name: id, preferences: JSON.stringify({ costBasisMethod: method }) },
    type: i < 2 ? 'BUY' : 'SELL', date: new Date('2026-01-01'), price, quantity: 2, fee: 0, currency: 'USD',
  }));
}

beforeEach(() => { asset.mockReset(); });

it('uses the dashboard tie-break and separate lot queues for each portfolio', async () => {
  const first = trades('one', 'FIFO');
  const second = trades('two', 'AVCO');
  asset.mockResolvedValue({ name: 'Demo', currency: 'USD', transactions: [
    first[0], second[0], first[1], second[1], first[2], second[2],
  ] });
  const result = await loadPersonalStockPosition('me', 'DEMO', 180, undefined, 'one,two');
  expect(asset.mock.calls[0][0].include.transactions.orderBy).toEqual([
    { date: 'asc' }, { createdAt: 'asc' }, { id: 'asc' },
  ]);
  expect(result).toMatchObject({
    totalQty: 4, costBasis: 700, avgBuyPrice: 175, currentValue: 720,
    gains: { realized: 220, unrealized: 20, total: 240, buyCost: 1200 },
  });
});

it('retains known realized gain without marking an unquoted stock to zero', async () => {
  asset.mockResolvedValue({ name: 'Demo', currency: 'USD', transactions: trades('one', 'FIFO') });
  const result = await loadPersonalStockPosition('me', 'DEMO', 0);
  expect(result.gains).toMatchObject({ realized: 160, unrealized: null, total: null });
});

it('does not pool different currencies to fabricate stock gains', async () => {
  asset.mockResolvedValue({ name: 'Demo', currency: 'HKD', transactions: trades('one', 'FIFO') });
  const result = await loadPersonalStockPosition('me', 'DEMO', 180);
  expect(result.personalDataState).toBe('unavailable');
  expect(result.transactions).toHaveLength(3);
  expect(result.gains).toBeUndefined();
});
