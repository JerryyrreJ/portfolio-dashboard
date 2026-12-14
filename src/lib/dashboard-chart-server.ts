import type { AggregationTransaction } from '@/lib/portfolio-aggregation';
import prisma, { withRetry } from '@/lib/prisma';
import { buildDashboardChartData } from '@/lib/dashboard-chart';
import { createServerProfiler } from '@/lib/perf';

function getIndexPriceHistoryDelegate() {
  const delegate = (prisma as typeof prisma & {
    indexPriceHistory?: typeof prisma.assetPriceHistory
  }).indexPriceHistory;

  return delegate && typeof delegate.findFirst === 'function' && typeof delegate.findMany === 'function'
    ? delegate
    : null;
}

function isIndexPriceHistoryUnavailable(error: unknown) {
  const prismaError = error as { code?: string; message?: string };
  const code = prismaError.code;
  const message = String(prismaError.message || '');
  return code === 'P2021' || message.includes('IndexPriceHistory');
}

export async function getDashboardChartData(
  options: {
    selectedPortfolioIds: string[];
    transactions: AggregationTransaction[];
  },
  perf = createServerProfiler('dashboard/chart-data', `pids=${options.selectedPortfolioIds.join(',')}`),
) {
  const { transactions } = options;
  if (transactions.length === 0) {
    perf.flush('tx=0');
    return [];
  }

  const tickers = Array.from(new Set(transactions.map((transaction) => transaction.asset.ticker)));
  const oneYearAgo = new Date();
  oneYearAgo.setFullYear(oneYearAgo.getFullYear() - 1);

  const indexPriceHistory = getIndexPriceHistoryDelegate();
  // Both tables have the same one-year lower bound. Start them together,
  // then preserve the exact first priced day as the benchmark cutoff.
  const [priceRows, indexRows] = await Promise.all([
    perf.time('assetPriceHistory.findMany', () => withRetry(() => prisma.assetPriceHistory.findMany({
      where: { ticker: { in: tickers }, date: { gte: oneYearAgo } },
      orderBy: { date: 'asc' },
      select: { ticker: true, date: true, close: true },
    }), 2, 300)),
    indexPriceHistory ? perf.time('indexPriceHistory.findMany', () => withRetry(() => indexPriceHistory.findMany({
      where: { ticker: { in: ['SPY', 'QQQ'] }, date: { gte: oneYearAgo } },
      orderBy: { date: 'asc' },
      select: { ticker: true, date: true, close: true },
    }), 2, 300)).catch(error => {
      if (!isIndexPriceHistoryUnavailable(error)) throw error;
      console.warn('[Dashboard Chart] Skipping benchmark series because IndexPriceHistory is not available yet.');
      return [];
    }) : [],
  ]);

  const priceHistories: Record<string, { date: string; price: number }[]> = {};
  for (const row of priceRows) {
    const date = row.date.toISOString().split('T')[0];
    if (!priceHistories[row.ticker]) priceHistories[row.ticker] = [];
    priceHistories[row.ticker].push({ date, price: row.close });
  }

  const indexPriceHistories: Record<string, { date: string; price: number }[]> = {};
  const firstChartDate = priceRows[0]?.date;
  for (const row of indexRows) {
    if (!firstChartDate || row.date < firstChartDate) continue;
    const date = row.date.toISOString().split('T')[0];
    if (!indexPriceHistories[row.ticker]) indexPriceHistories[row.ticker] = [];
    indexPriceHistories[row.ticker].push({ date, price: row.close });
  }

  const chartData = buildDashboardChartData({ transactions, priceHistories, indexPriceHistories });
  perf.flush(`tx=${transactions.length} chart=${chartData.length}`);
  return chartData;
}
