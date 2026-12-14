import { deriveCurrencyReports, type AggregationTransaction, type CurrencyReport } from '@/lib/portfolio-aggregation';

function totals(report: CurrencyReport) {
  return {
    basis: report.issues.length ? null : report.positions.reduce((sum, item) => sum + item.totalCost, 0),
    realized: report.summary.totalRealizedGain,
    unrealized: report.summary.totalCapGain,
    gain: report.summary.totalGain,
  };
}

// Use the dashboard's exact fee, quote, issue and lot handling, twice on the same snapshot.
// Both runs bucket the same transactions by currency in the same order.
export function previewCostBasis(trades: AggregationTransaction[]) {
  const fifo = deriveCurrencyReports(trades, { getCostBasisMethodForPortfolio: () => 'FIFO' });
  const avco = deriveCurrencyReports(trades, { getCostBasisMethodForPortfolio: () => 'AVCO' });
  return fifo.map((report, i) => ({
    currency: report.currency,
    invalid: Boolean(report.issues.length || avco[i].issues.length),
    FIFO: totals(report),
    AVCO: totals(avco[i]),
  }));
}

export type CostBasisPreview = ReturnType<typeof previewCostBasis>;
