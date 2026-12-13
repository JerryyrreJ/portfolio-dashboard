import { expect, it } from 'vitest';
import { buildDashboardChartData, rebaseChart } from '@/lib/dashboard-chart';
import type { AggregationTransaction } from '@/lib/portfolio-aggregation';

const day = (n: number) => '2026-01-0' + n;
const buy: AggregationTransaction = {
  date: day(1), type: 'BUY', portfolioId: 'one', currency: 'USD', price: 99, quantity: 10, fee: 1,
  asset: { name: 'One', ticker: 'ONE', currency: 'USD' },
};
const prices = (values: number[]) => values.map((price, i) => ({ price, date: day(i + 1) }));
const fixtures = { priceHistories: { ONE: prices([100, 110, 105]) }, indexPriceHistories: { SPY: prices([200, 250, 225]) } };

it('distinguishes a fall in holdings value from a price gain, preserving a zero close on sale', () => {
  const history = buildDashboardChartData({ ...fixtures, transactions: [
    buy, { ...buy, date: day(2), type: 'SELL', quantity: 9, fee: 3 },
    { ...buy, date: day(2), type: 'DIVIDEND', price: 500 },
    { ...buy, date: day(3), type: 'SELL', quantity: 1 },
  ] });
  expect(history.map(p => p.Total)).toEqual([1000, 110, 0]);
  expect(history[1].Return).toBeCloseTo(10);
  expect(history[2].Return).toBeCloseTo(5);
  expect(history[2].date).toBe(day(3));
  const lastTwo = rebaseChart(history.slice(1));
  expect(lastTwo[0].SPY).toBe(0);
  expect(lastTwo[1].SPY).toBeCloseTo(-10);
  expect(lastTwo[1].Return).toBeCloseTo(-100 * 5 / 110);
});

it('does not invent a flat trend, a partial total, a mixed currency series or a benchmark baseline', () => {
  const missing = { ...buy, asset: { ...buy.asset, ticker: 'TWO' } };
  expect(buildDashboardChartData({ ...fixtures, transactions: [buy, missing] })).toEqual([]);
  expect(buildDashboardChartData({ ...fixtures, transactions: [buy, { ...buy, currency: 'HKD' }] })).toEqual([]);
  expect(buildDashboardChartData({ ...fixtures, transactions: [buy], priceHistories: {} })).toEqual([]);
  const noStart = buildDashboardChartData({ ...fixtures, transactions: [buy],
    indexPriceHistories: { SPY: [{ date: day(2), price: 10 }] } });
  expect(noStart.every(p => p.SPY === null)).toBe(true);
});
