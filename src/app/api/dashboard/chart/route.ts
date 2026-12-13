import { NextResponse } from 'next/server';
import { createServerProfiler } from '@/lib/perf';
import prisma, { withRetry } from '@/lib/prisma';
import { getUserWithOptions } from '@/lib/supabase-server';
import { getDashboardChartData } from '@/lib/dashboard-chart-server';
import { resolvePortfolioSelection } from '@/lib/portfolio-selection';
import { deriveCurrencyReports, reportCurrency } from '@/lib/portfolio-aggregation';

export async function GET(request: Request) {
  const perf = createServerProfiler('api/dashboard/chart');

  try {
    const user = await perf.time('getUser', () => getUserWithOptions({ retries: 1, delayMs: 150 }));
    if (!user) {
      perf.flush('guest');
      return NextResponse.json({ chartData: [] });
    }

    const url = new URL(request.url);
    const portfolios = await perf.time('portfolio.findMany', () => withRetry(() => prisma.portfolio.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        name: true,
      },
    }), 2, 300));

    const selection = resolvePortfolioSelection(portfolios, {
      pid: url.searchParams.get('pid'),
      pids: url.searchParams.get('pids'),
    });

    if (selection.portfolioIds.length === 0) {
      perf.flush('no-portfolios');
      return NextResponse.json({ chartData: [] });
    }

    const summaryTransactions = await perf.time('transaction.findManyForSummary', () => withRetry(() => prisma.transaction.findMany({
      where: { portfolioId: { in: selection.portfolioIds } },
      select: {
        portfolioId: true,
        type: true,
        date: true,
        quantity: true,
        price: true,
        fee: true,
        currency: true,
        asset: {
          select: {
            ticker: true,
            name: true,
            market: true,
            currency: true,
          },
        },
      },
      orderBy: [{ date: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    }), 2, 300));

    // Validate the whole selection BEFORE filtering: a sale in another currency
    // must not make the buy look like an untouched position in this chart.
    const transactions = summaryTransactions.map(({ type, ...tx }) => ({
      ...tx, type: type as 'BUY' | 'SELL' | 'DIVIDEND',
    }));
    const reports = deriveCurrencyReports(transactions);
    const requested = url.searchParams.get('currency');
    const currency = requested == null && reports.length === 1
      ? reports[0].currency : reportCurrency(requested ?? '');
    const report = reports.find(r => r.currency === currency);
    if (!currency || !report || report.issues.length) {
      return NextResponse.json({ chartData: [] });
    }
    const chartData = await getDashboardChartData({
      selectedPortfolioIds: selection.portfolioIds,
      transactions: transactions.filter(tx => tx.type !== 'DIVIDEND' && reportCurrency(tx.currency) === currency),
    }, perf);
    perf.flush(`user=${user.id} chart=${chartData.length}`);
    return NextResponse.json({ currency, chartData });
  } catch (error) {
    console.error('Failed to load dashboard chart data:', error);
    perf.flush('error');
    return NextResponse.json({ error: 'Failed to load dashboard chart data' }, { status: 500 });
  }
}
