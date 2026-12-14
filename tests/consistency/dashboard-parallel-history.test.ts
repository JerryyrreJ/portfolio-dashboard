import { expect, it, vi } from 'vitest';
import { getDashboardChartData } from '@/lib/dashboard-chart-server';

const db = vi.hoisted(() => ({ prices: vi.fn(), indexes: vi.fn() }));
vi.mock('@/lib/prisma', () => ({
  default: {
    assetPriceHistory: { findMany: db.prices },
    indexPriceHistory: { findFirst: vi.fn(), findMany: db.indexes },
  },
  withRetry: (operation: () => Promise<unknown>) => operation(),
}));

it('starts history reads together but never uses an index close from before the chart window', async () => {
  const row = (day: number, ticker: string, close: number) => ({ ticker, date: new Date(Date.UTC(2026, 9, day)), close });
  let release!: () => void;
  db.prices.mockImplementation(() => new Promise(resolve => {
    release = () => resolve([row(2, 'EX', 100), row(3, 'EX', 110)]);
  }));
  db.indexes.mockResolvedValue([row(1, 'SPY', 100), row(3, 'SPY', 110), row(2, 'QQQ', 100), row(3, 'QQQ', 125)]);
  const result = getDashboardChartData({
    selectedPortfolioIds: ['demo'],
    transactions: [{ portfolioId: 'demo', type: 'BUY', date: '2026-10-02', quantity: 1, price: 100, fee: 0,
      currency: 'USD', asset: { ticker: 'EX', name: 'Test', currency: 'USD' } }],
  });
  expect(db.prices).toHaveBeenCalledOnce();
  expect(db.indexes).toHaveBeenCalledOnce();
  release();
  const history = await result;
  expect(history).toHaveLength(2);
  expect(history[1]).toMatchObject({ Total: 110, SPY: null, QQQ: 25 });
});
