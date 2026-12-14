import type { Portfolio, Transaction } from '@prisma/client'
import { deriveCurrencyReports, parseCostBasisMethod, type AggregationTransaction } from '@/lib/portfolio-aggregation'
import prisma, { withRetry } from '@/lib/prisma'
import { parsePortfolioIdList } from '@/lib/portfolio-selection'

export type PersonalDataState = 'ready' | 'loading' | 'unavailable' | 'empty' | 'guest'

export interface PositionTransaction {
  id: string
  date: string
  type: string
  quantity: number
  price: number
  fee: number
  portfolioName: string
}

export interface PersonalPositionPayload {
  personalDataState: PersonalDataState
  totalQty: number
  currentValue: number
  costBasis: number
  totalReturn: number
  gains?: { realized: number; unrealized: number | null; total: number | null; netDividend: number; buyCost: number; currency: string }
  totalReturnPercent: number
  totalDividend: number
  avgBuyPrice: number
  totalFees: number
  transactions: PositionTransaction[]
  portfolioId: string
  portfolioName: string
}

type StockTransaction = Transaction & { portfolio: Portfolio }

export function createEmptyPersonalPosition(
  state: PersonalDataState,
  context?: { portfolioId?: string; portfolioName?: string }
): PersonalPositionPayload {
  return {
    personalDataState: state,
    totalQty: 0,
    currentValue: 0,
    costBasis: 0,
    totalReturn: 0,
    totalReturnPercent: 0,
    totalDividend: 0,
    avgBuyPrice: 0,
    totalFees: 0,
    transactions: [],
    portfolioId: context?.portfolioId ?? '',
    portfolioName: context?.portfolioName ?? '',
  }
}

// The dashboard and stock detail must release the same lots. Never pool
// transactions across portfolios before applying each portfolio's method.
function buildPositionSummary(transactions: StockTransaction[], asset: AggregationTransaction['asset']) {
  const methods = new Map(transactions.map(tx => [tx.portfolioId, parseCostBasisMethod(tx.portfolio.preferences)]))
  const reports = deriveCurrencyReports(transactions.map(tx => ({
    ...tx, type: tx.type as AggregationTransaction['type'], asset,
  })), { getCostBasisMethodForPortfolio: id => methods.get(id) ?? 'FIFO' })
  const position = reports[0]?.positions[0]
  if (reports.length !== 1 || !position || reports[0].currency !== asset.currency) return null
  return {
    totalQty: position.qty, totalCost: position.totalCost, totalFees: position.fees,
    totalDividend: transactions.reduce((sum, tx) => tx.type === 'DIVIDEND' ? sum + tx.price * tx.quantity : sum, 0),
    gains: {
      realized: position.realizedGain, unrealized: position.capGain, total: position.totalGain,
      currency: reports[0].currency, netDividend: position.dividendIncome,
      buyCost: transactions.reduce((sum, tx) => tx.type === 'BUY' ? sum + tx.quantity * tx.price + tx.fee : sum, 0),
    },
  }
}

export async function getDefaultPortfolioContext(userId: string, pid?: string) {
  const portfolio = pid
    ? await withRetry(() => prisma.portfolio.findFirst({ where: { id: pid, userId } }))
    : await withRetry(() => prisma.portfolio.findFirst({
        where: { userId },
        orderBy: { createdAt: 'asc' },
      }))

  return {
    portfolioId: portfolio?.id ?? '',
    portfolioName: portfolio?.name ?? '',
  }
}

export async function loadPersonalStockPosition(
  userId: string,
  ticker: string,
  currentPrice: number,
  pid?: string,
  pids?: string
): Promise<PersonalPositionPayload> {
  const selectedPortfolioIds = parsePortfolioIdList(pids).length > 0
    ? parsePortfolioIdList(pids)
    : (pid ? [pid] : []);

  const [asset, defaultPortfolio] = await Promise.all([
    withRetry(() => prisma.asset.findUnique({
      where: { ticker },
      include: {
        transactions: {
          where: {
            portfolio: { userId },
            ...(selectedPortfolioIds.length > 0 ? { portfolioId: { in: selectedPortfolioIds } } : {}),
          },
          include: { portfolio: true },
          orderBy: [{ date: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
        },
      },
    })),
    getDefaultPortfolioContext(userId, pid),
  ])

  if (!asset || !asset.transactions.length) {
    return createEmptyPersonalPosition('empty', defaultPortfolio)
  }

  const transactions = asset.transactions.map(tx => ({
    id: tx.id, date: tx.date.toISOString(), type: tx.type, quantity: tx.quantity, price: tx.price,
    fee: tx.fee, portfolioName: tx.portfolio.name,
  }))
  const summary = buildPositionSummary(asset.transactions, {
    ticker, name: asset.name, currency: asset.currency, lastPrice: currentPrice,
  })
  if (!summary) return { ...createEmptyPersonalPosition('unavailable', defaultPortfolio), transactions }
  const { totalQty, totalCost, totalFees, totalDividend, gains } = summary
  const currentValue = currentPrice * totalQty
  const costBasis = totalCost
  const capitalGain = currentValue - costBasis
  // Preserve the existing return fields for legacy callers. The UI uses gains instead.
  const totalReturn = capitalGain + totalDividend
  const totalReturnPercent = costBasis > 0 ? (totalReturn / costBasis) * 100 : 0
  const avgBuyPrice = totalQty > 0 ? costBasis / totalQty : 0

  const portfolioContext = asset.transactions.length > 0
    ? {
        portfolioId: selectedPortfolioIds.length === 1 ? asset.transactions[0].portfolioId : '',
        portfolioName: selectedPortfolioIds.length === 1 ? asset.transactions[0].portfolio.name : '',
      }
    : defaultPortfolio

  return {
    personalDataState: 'ready',
    gains,
    totalQty,
    currentValue,
    costBasis,
    totalReturn,
    totalReturnPercent,
    totalDividend,
    avgBuyPrice,
    totalFees,
    transactions,
    portfolioId: portfolioContext.portfolioId,
    portfolioName: portfolioContext.portfolioName,
  }
}
