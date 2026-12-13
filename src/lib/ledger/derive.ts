import type { LedgerPortfolioRecord, LedgerTransactionRecord } from '@/lib/ledger/types';
import { deriveCurrencyReports } from '@/lib/portfolio-aggregation';

export function derivePortfolioDashboard(
  transactions: LedgerTransactionRecord[],
  livePrices: Record<string, number>,
  costBasisMethod: 'FIFO' | 'AVCO' = 'FIFO',
) {
  return {
    reports: deriveCurrencyReports(transactions, {
      livePrices,
      getCostBasisMethodForPortfolio: () => costBasisMethod,
    }),
  };
}

// The guest trade editor needs units, not a valuation. A missing currency or quote
// must not make an existing position disappear from its sell picker.
export function getOpenQuantities(transactions: LedgerTransactionRecord[]) {
  const quantities = new Map<string, { ticker: string; name: string; quantity: number }>();
  const sorted = [...transactions].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  for (const { asset: { ticker, name }, type, quantity } of sorted) {
    if (type === 'DIVIDEND') continue;
    const previous = quantities.get(ticker)?.quantity ?? 0;
    const next = type === 'BUY' ? previous + quantity : Math.max(0, previous - quantity);
    quantities.set(ticker, { ticker, name, quantity: next });
  }
  return Array.from(quantities.values()).filter(p => p.quantity > 0);
}

export function derivePortfolioName(
  portfolios: LedgerPortfolioRecord[],
  portfolioId?: string,
) {
  if (portfolioId) {
    return portfolios.find((portfolio) => portfolio.id === portfolioId)?.name ?? portfolios[0]?.name ?? 'My Portfolio';
  }
  return portfolios[0]?.name ?? 'My Portfolio';
}
