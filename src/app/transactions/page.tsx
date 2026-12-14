import type { Prisma } from '@prisma/client';
import { createServerProfiler } from '@/lib/perf';
import type { PortfolioClientRecord } from '@/lib/portfolio-client';
import { getUserWithOptions } from '@/lib/supabase-server';
import prisma, { withRetry } from '@/lib/prisma';
import { isIbkrPreviewEnabled } from '@/lib/transactions/ibkr/enabled';
import TransactionsClient from './TransactionsClient';
import {
  buildPortfolioSelectionLabel,
  resolvePortfolioSelection,
} from '@/lib/portfolio-selection';

interface TransactionWithAsset {
  id: string;
  type: string;
  pendingDividendId?: string | null;
  eventId?: string | null;
  source?: string | null;
  subtype?: string | null;
  isSystemGenerated?: boolean;
  quantity: number;
  price: number;
  priceUSD: number;
  fee: number;
  currency: string;
  date: Date;
  notes?: string | null;
  asset: {
    id: string;
    ticker: string;
    name: string;
    market: string;
    logo?: string | null;
  };
  portfolio: {
    id: string;
    name: string;
  };
}


async function getPortfolioWithTransactions(
  portfolioIds: string[],
  searchParams: { [key: string]: string | undefined }
): Promise<{ transactions: TransactionWithAsset[]; total: number }> {
  const perf = createServerProfiler('transactions/data', `pids=${portfolioIds.join(',')}`);
  const page = parseInt(searchParams.page || '1');
  const limit = parseInt(searchParams.limit || '20');
  const ticker = searchParams.ticker;
  const type = searchParams.type;

  const where: Prisma.TransactionWhereInput = { portfolioId: { in: portfolioIds } };
  if (ticker) where.asset = { ticker: { contains: ticker, mode: 'insensitive' } };
  if (type && ['BUY', 'SELL', 'DIVIDEND'].includes(type)) where.type = type;

  const [transactions, total] = await perf.time('transactions.findMany+count', () => Promise.all([
    withRetry(() => prisma.transaction.findMany({
      where,
      include: { asset: true, portfolio: true },
      orderBy: { date: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    })),
    withRetry(() => prisma.transaction.count({ where })),
  ]));

  perf.flush(`portfolios=${portfolioIds.join(',')} rows=${transactions.length} total=${total}`);
  return {
    transactions: transactions.map((transaction) => ({
      id: transaction.id,
      type: transaction.type,
      pendingDividendId: transaction.pendingDividendId,
      eventId: transaction.eventId,
      source: transaction.source,
      subtype: transaction.subtype,
      isSystemGenerated: transaction.isSystemGenerated,
      quantity: transaction.quantity,
      price: transaction.price,
      priceUSD: transaction.priceUSD,
      fee: transaction.fee,
      currency: transaction.currency,
      date: transaction.date,
      notes: transaction.notes,
      asset: {
        id: transaction.asset.id,
        ticker: transaction.asset.ticker,
        name: transaction.asset.name,
        market: transaction.asset.market,
        logo: transaction.asset.logo,
      },
      portfolio: {
        id: transaction.portfolioId,
        name: transaction.portfolio.name,
      },
    })),
    total,
  };
}

export default async function TransactionsPage(props: {
  searchParams: Promise<{ [key: string]: string | undefined; pids?: string }>;
}) {
  const perf = createServerProfiler('transactions/page');
  // Parallelize user auth and searchParams resolution
  const [user, searchParams] = await Promise.all([
    getUserWithOptions({ retries: 1, delayMs: 150 }),
    props.searchParams,
  ]);
  const isLoggedIn = !!user;

  let portfolioId = '';
  let portfolioName = 'Portfolio';
  let selectedPortfolioIds: string[] = [];
  let selectionMode: 'single' | 'multi' = 'single';
  let initialPortfolios: PortfolioClientRecord[] = [];
  let transactions: TransactionWithAsset[] = [];
  let total = 0;

  if (isLoggedIn) {
    try {
      const portfolios = await perf.time('portfolio.findMany', () => withRetry(() => prisma.portfolio.findMany({
        where: { userId: user!.id },
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          name: true,
          currency: true,
          preferences: true,
          settingsUpdatedAt: true,
        },
      }), 2, 300));
      initialPortfolios = portfolios.map((portfolio) => ({
        id: portfolio.id,
        name: portfolio.name,
        currency: portfolio.currency,
        preferences: portfolio.preferences,
        settingsUpdatedAt: portfolio.settingsUpdatedAt?.toISOString() ?? null,
      }));

      const selection = resolvePortfolioSelection(initialPortfolios, {
        pid: searchParams.pid,
        pids: searchParams.pids,
      });
      selectedPortfolioIds = selection.portfolioIds;
      selectionMode = selection.mode;
      const resolvedPortfolio = selection.primaryPortfolioId
        ? initialPortfolios.find((portfolio) => portfolio.id === selection.primaryPortfolioId) ?? initialPortfolios[0]
        : initialPortfolios[0];

      if (resolvedPortfolio) {
        portfolioId = resolvedPortfolio.id;
        portfolioName = buildPortfolioSelectionLabel(selection, initialPortfolios, {
          allLabel: 'All Portfolios',
          countLabel: (count) => `${count} Portfolios`,
        }) ?? (resolvedPortfolio.name ?? 'Portfolio');
        const data = await perf.time('getPortfolioWithTransactions', () => getPortfolioWithTransactions(selectedPortfolioIds, searchParams));
        transactions = data.transactions;
        total = data.total;
      }
    } catch {
      // DB unreachable — leave transactions empty
    }
  }

  const uniqueAssets = Array.from(new Map(transactions.map(t => [t.asset.ticker, t.asset])).values());
  const logoMap: Record<string, string | null> = {};

  for (const asset of uniqueAssets) {
    logoMap[asset.ticker] = asset.logo || null;
  }

  const currentPage = parseInt(searchParams.page || '1');
  const limit = parseInt(searchParams.limit || '20');
  const totalPages = Math.ceil(total / limit);
  const buyCount = transactions.filter(t => t.type === 'BUY').length;
  const sellCount = transactions.filter(t => t.type === 'SELL').length;
  const totalVolume = transactions.reduce((sum, t) => sum + (t.price * t.quantity), 0);

  const userDisplayName = user
    ? (user.user_metadata?.display_name || user.email?.split('@')[0] || '')
    : ''

  perf.flush(`loggedIn=${isLoggedIn} rows=${transactions.length} page=${currentPage}`);
  return (
    <TransactionsClient
      ibkrPreviewEnabled={isIbkrPreviewEnabled()}
      transactions={transactions}
      total={total}
      totalPages={totalPages}
      currentPage={currentPage}
      limit={limit}
      portfolioId={portfolioId}
      portfolioName={portfolioName}
      selectedPortfolioIds={selectedPortfolioIds}
      selectionMode={selectionMode}
      initialPortfolios={initialPortfolios}
      logoMap={logoMap}
      searchTicker={searchParams.ticker}
      searchType={searchParams.type}
      buyCount={buyCount}
      sellCount={sellCount}
      totalVolume={totalVolume}
      userDisplayName={userDisplayName}
      userId={user?.id}
    />
  );
}
