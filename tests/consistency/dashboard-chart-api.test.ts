import { beforeEach, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({
  auth: vi.fn(), portfolios: vi.fn(), transactions: vi.fn(), history: vi.fn(),
}));
vi.mock('@/lib/supabase-server', () => ({ getUserWithOptions: mock.auth }));
vi.mock('@/lib/prisma', () => ({
  default: { portfolio: { findMany: mock.portfolios }, transaction: { findMany: mock.transactions } },
  withRetry: (fn: () => Promise<unknown>) => fn(),
}));
vi.mock('@/lib/dashboard-chart-server', () => ({ getDashboardChartData: mock.history }));
import { GET } from '@/app/api/dashboard/chart/route';

const trade = (ticker: string, currency: string) => ({
  portfolioId: 'mine', date: new Date('2026-01-01'), type: 'BUY', currency, quantity: 1,
  fee: 0, price: 50, asset: { ticker, currency, market: 'TEST', name: ticker },
});
const usd = trade('AAA', 'USD');
const hkd = trade('BBB', 'HKD');
const fetchChart = async (query: string) => (
  await GET(new Request('http://localhost/api/dashboard/chart?pids=mine,other' + query))
).json();

beforeEach(() => {
  vi.resetAllMocks();
  mock.auth.mockResolvedValue({ id: 'owner' });
  mock.portfolios.mockResolvedValue([{ id: 'mine', name: 'Test' }]);
  mock.transactions.mockResolvedValue([usd, hkd, { ...usd, type: 'DIVIDEND' }]);
  mock.history.mockResolvedValue([{ date: '2026-01-01', Total: 50 }]);
});

it('scopes closes to the selected user, portfolio and currency', async () => {
  const result = await fetchChart('&currency=hkd');
  expect(mock.portfolios).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: 'owner' } }));
  expect(mock.transactions).toHaveBeenCalledWith(expect.objectContaining({ where: { portfolioId: { in: ['mine'] } } }));
  expect(mock.history.mock.calls[0][0]).toEqual({ selectedPortfolioIds: ['mine'], transactions: [hkd] });
  expect(result.currency).toBe('HKD');
  expect(result.chartData).toHaveLength(1);
});

it('keeps single-currency compatibility and excludes income from price changes', async () => {
  mock.transactions.mockResolvedValue([usd, { ...usd, type: 'DIVIDEND' }]);
  expect((await fetchChart('')).currency).toBe('USD');
  expect(mock.history.mock.calls[0][0].transactions).toEqual([usd]);
});

it.each(['', '&currency=XXX', '&currency=EUR'])('refuses ambiguous or absent currency: %s', async query => {
  expect(await fetchChart(query)).toEqual({ chartData: [] });
  expect(mock.history).not.toHaveBeenCalled();
});

it('detects a sale in the wrong currency before filtering out that currency', async () => {
  mock.transactions.mockResolvedValue([usd, { ...usd, type: 'SELL', currency: 'HKD' }]);
  expect(await fetchChart('&currency=USD')).toEqual({ chartData: [] });
  expect(mock.history).not.toHaveBeenCalled();
});

it('does not query the database for guests', async () => {
  mock.auth.mockResolvedValue(null);
  expect(await fetchChart('&currency=USD')).toEqual({ chartData: [] });
  expect(mock.portfolios).not.toHaveBeenCalled();
});
