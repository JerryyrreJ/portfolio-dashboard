import { expect, it } from 'vitest';
import { applyDashboardPrices, deriveCurrencyReports, type AggregationTransaction } from '@/lib/portfolio-aggregation';

const buy: AggregationTransaction = {
  portfolioId: 'p', date: '2026-01-01', type: 'BUY', quantity: 4, price: 100, fee: 0, currency: 'USD',
  asset: { ticker: 'AAPL', name: 'Apple', currency: 'USD', lastPrice: 100 },
};

it('prices the latest edited quantity while retaining realized gains and dividends', () => {
  const [edited] = deriveCurrencyReports([
    buy, { ...buy, type: 'SELL', quantity: 1, price: 117 }, { ...buy, type: 'DIVIDEND', quantity: 1, price: 9 },
  ]);
  const result = applyDashboardPrices(edited, { AAPL: 110 });
  expect(result.positions[0]).toMatchObject({ name: 'Apple', qty: 3, value: 330 });
  expect(result.summary).toMatchObject({ totalValue: 330, totalCapGain: 30, totalRealizedGain: 17, totalDividendIncome: 9, totalGain: 56 });
  expect(edited.summary.totalValue).toBe(300);
});

it('cannot resurrect a deleted holding when an older quote arrives', () => {
  const [current] = deriveCurrencyReports([{ ...buy, type: 'DIVIDEND', quantity: 1, price: 9 }]);
  const result = applyDashboardPrices(current, { AAPL: 110 });
  expect(result.positions.filter(p => p.qty > 0)).toEqual([]);
  expect(result.summary.totalValue).toBe(0);
  expect(result.summary.totalGain).toBe(9);
});

it('does not substitute a trade, dividend or zero for an absent market quote', () => {
  const missing = { ...buy, asset: { ...buy.asset, lastPrice: null } };
  const [report] = deriveCurrencyReports([missing, { ...missing, type: 'DIVIDEND', quantity: 1, price: 5 }]);
  for (const quote of [NaN, 0, -1, Infinity]) {
    expect(applyDashboardPrices(report, { AAPL: quote }).summary).toMatchObject({
      totalValue: null, totalCapGain: null, totalGain: null, totalDividendIncome: 5,
    });
  }
  expect(applyDashboardPrices(report, { AAPL: 99 }).summary.totalGain).toBe(1);
});

it('keeps currencies separate including a payout declared in another currency', () => {
  const reports = deriveCurrencyReports([
    buy, { ...buy, type: 'DIVIDEND', currency: 'HKD', quantity: 1, price: 9 },
    { ...buy, currency: 'KRW', asset: { ...buy.asset, ticker: 'TEST.KS', currency: 'KRW', lastPrice: 250 } },
  ]);
  const summary = (currency: string) => reports.find(r => r.currency === currency)?.summary;
  expect(summary('USD')).toMatchObject({ totalValue: 400, totalGain: 0 });
  expect(summary('HKD')).toMatchObject({ totalValue: 0, totalGain: 9 });
  expect(summary('KRW')).toMatchObject({ totalValue: 1000, totalGain: 600 });
});

it.each(['FIFO', 'AVCO'] as const)('handles fees, partial sales, DRIP and full exit under %s', method => {
  const rows: AggregationTransaction[] = [
    { ...buy, quantity: 1, fee: 2 }, { ...buy, quantity: 1, price: 200, fee: 2 },
    { ...buy, quantity: 1, type: 'SELL', price: 220, fee: 3 },
    { ...buy, quantity: 1, type: 'DIVIDEND', price: 5 },
    { ...buy, quantity: 0.05, price: 100 }, // reinvest the payout
  ];
  const calculate = () => deriveCurrencyReports(rows, { getCostBasisMethodForPortfolio: () => method })[0].summary;
  expect(calculate()).toMatchObject({
    totalValue: 105, totalGain: 18, totalFees: 7,
    totalCapGain: method === 'FIFO' ? -102 : -52,
    totalRealizedGain: method === 'FIFO' ? 115 : 65,
  });
  rows.push({ ...buy, quantity: 1.05, type: 'SELL', price: 100, fee: 1 });
  expect(calculate()).toMatchObject({ totalValue: 0, totalGain: 17, totalFees: 8, totalCapGainPercentage: null });
});

it('keeps the same symbol in different portfolios on separate cost bases', () => {
  const [report] = deriveCurrencyReports([
    buy, { ...buy, portfolioId: 'second', price: 50 },
    { ...buy, portfolioId: 'second', type: 'SELL', quantity: 1, price: 75 },
  ], { getCostBasisMethodForPortfolio: id => id === 'second' ? 'AVCO' : 'FIFO' });
  expect(report.summary).toMatchObject({ totalValue: 700, totalRealizedGain: 25, totalCapGain: 150, totalGain: 175 });
  expect(report.methods).toEqual(['FIFO', 'AVCO']);
});

it('closes fractional lots without counting rounding dust as an open holding', () => {
  const [report] = deriveCurrencyReports([{ ...buy, quantity: 0.1 }, { ...buy, quantity: 0.2 },
    { ...buy, type: 'SELL', quantity: 0.3 }]);
  expect(report.issues).toEqual([]);
  expect(report.positions[0].qty).toBe(0);
});

it('suppresses unsupported ledgers instead of mixing units or assuming zero basis', () => {
  const mixed = deriveCurrencyReports([buy, { ...buy, type: 'SELL', currency: 'HKD' }]);
  expect(mixed).toHaveLength(2);
  for (const group of mixed) {
    expect(group.issues[0].reason).toBe('currency');
    expect(group.summary.totalGain).toBeNull();
  }
  expect(deriveCurrencyReports([{ ...buy, type: 'SELL' }])[0].issues[0].reason).toBe('oversold');
  expect(deriveCurrencyReports([{ ...buy, quantity: NaN }])[0].issues[0].reason).toBe('invalid');
  expect(deriveCurrencyReports([])).toEqual([]);
});

it('distinguishes cached prices, a returned batch quote and unknown prices', () => {
  const [report] = deriveCurrencyReports([buy]);
  expect(report.positions[0].quoteSource).toBe('cached');
  expect(applyDashboardPrices(report, { AAPL: 101 }).positions[0].quoteSource).toBe('batch');
  expect(applyDashboardPrices(report, { AAPL: NaN }).positions[0].quoteSource).toBe('cached');
  const [missing] = deriveCurrencyReports([{ ...buy, asset: { ...buy.asset, lastPrice: null } }]);
  expect(missing.positions[0].quoteSource).toBeNull();
});
