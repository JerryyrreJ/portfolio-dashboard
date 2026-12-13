import { getPriceOnOrBefore, type HistoricalPricePoint } from '@/lib/portfolio-chart';
import type { AggregationTransaction } from '@/lib/portfolio-aggregation';

export interface DashboardChartPoint {
  date: string;
  Total: number;
  Return: number;
  SPY: number | null;
  QQQ: number | null;
}

type Histories = Record<string, HistoricalPricePoint[]>;

function close(histories: Histories, ticker: string, day: string) {
  const value = getPriceOnOrBefore(histories[ticker], day);
  return value != null && Number.isFinite(value) && value > 0 ? value : null;
}

// The series ends at a priced close, never at an invented "Today" point. Each
// step uses the previous close's quantities; no cash, fees or dividend entries.
// A market holiday carries the last known price. Never drop a missing position
// from a total: resume at a new baseline only once every open asset has a quote.
export function buildDashboardChartData({
  transactions, priceHistories, indexPriceHistories,
}: {
  transactions: AggregationTransaction[];
  priceHistories: Histories;
  indexPriceHistories: Histories;
}): DashboardChartPoint[] {
  const trades = transactions.filter(tx => tx.type !== 'DIVIDEND')
    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  if (new Set(trades.map(tx => tx.currency.trim().toUpperCase())).size !== 1) return [];
  const tickers = [...new Set(trades.map(tx => tx.asset.ticker))];
  const days = [...new Set(tickers.flatMap(t => (priceHistories[t] ?? []).map(p => p.date)))].sort();
  const units = new Map<string, number>();
  const series: DashboardChartPoint[] = [];
  let next = 0;
  let factor = 1;

  for (const day of days) {
    const previous = series[series.length - 1];
    let previousBasket = 0;
    let valid = true;
    for (const [ticker, qty] of units) {
      const price = close(priceHistories, ticker, day);
      if (price == null) valid = false;
      else previousBasket += qty * price;
    }
    const end = Date.parse(day + 'T23:59:59.999Z');
    while (next < trades.length && new Date(trades[next].date).getTime() <= end) {
      const tx = trades[next++];
      const ticker = tx.asset.ticker;
      const prior = units.get(ticker) ?? 0;
      const qty = prior + (tx.type === 'BUY' ? tx.quantity : -tx.quantity);
      if (qty > Number.EPSILON * 16 * prior) units.set(ticker, qty);
      else units.delete(ticker);
    }
    let total = 0;
    for (const [ticker, qty] of units) {
      const price = close(priceHistories, ticker, day);
      if (price == null) valid = false;
      else total += qty * price;
    }
    if (!valid) {
      series.length = 0;
      factor = 1;
      continue;
    }
    if (!previous && total === 0) continue;
    if (previous && previous.Total > 0) factor *= previousBasket / previous.Total;
    // Store raw benchmark closes until the UI selects a common date window.
    series.push({
      date: day, Total: total, Return: (factor - 1) * 100,
      SPY: close(indexPriceHistories, 'SPY', day),
      QQQ: close(indexPriceHistories, 'QQQ', day),
    });
  }
  return rebaseChart(series, true);
}

// A later first benchmark quote cannot stand in for the start of the window.
export function rebaseChart(series: DashboardChartPoint[], rawBenchmarks = false): DashboardChartPoint[] {
  if (series.length === 0) return [];
  const first = series[0];
  const change = (value: number | null, base: number | null) => {
    if (value == null || base == null) return null;
    const offset = rawBenchmarks ? 0 : 100;
    return base + offset > 0 ? ((value + offset) / (base + offset) - 1) * 100 : null;
  };
  return series.map(point => ({
    ...point,
    Return: ((100 + point.Return) / (100 + first.Return) - 1) * 100,
    SPY: change(point.SPY, first.SPY),
    QQQ: change(point.QQQ, first.QQQ),
  }));
}
