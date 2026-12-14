// @vitest-environment jsdom
import { IDBFactory } from 'fake-indexeddb';
import { useMissingLogos } from '@/lib/useMissingLogos';
import { createPortfolio, pushPendingLedgerChanges } from '@/lib/ledger/db';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { act, cleanup, fireEvent, render, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { deriveCurrencyReports, type AggregationTransaction } from '@/lib/portfolio-aggregation';
import type { User } from '@supabase/supabase-js';
const mock = vi.hoisted(() => ({ refresh: vi.fn(), ledger: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: mock.refresh, push: vi.fn() }) }));
vi.mock('next-intl', () => ({ useLocale: () => 'en', useTranslations: () => (key: string) => key }));
vi.mock('@/lib/useCurrency', () => ({ useCurrency: () => ({ symbol: '$', convert: (n: number) => n, fmt: (n: number) => String(n) }) }));
vi.mock('@/lib/usePreferences', () => ({ usePreferences: () => ({ prefs: { costBasisMethod: 'FIFO' }, colors: {
  gain: { hex: '#0f0', tailwind: { text: '', bgLight: '' } }, loss: { hex: '#f00', tailwind: { text: '', bgLight: '' } },
} }) }));
vi.mock('@/lib/ledger/react', () => ({ usePortfolioDashboard: mock.ledger }));
vi.mock('@/app/components/AddTransactionModal', () => ({ default: () => null }));
vi.mock('@/app/components/GlobalSearch', () => ({ default: () => null }));
vi.mock('@/app/components/PortfolioSwitcher', () => ({ default: () => null }));
vi.mock('@/app/components/DividendConfirmationModal', () => ({ default: () => null }));
vi.mock('@/app/components/CachedAssetLogo', () => ({ default: () => null }));
vi.mock('@/app/components/PendingNavLink', () => ({ default: ({ children }: { children: React.ReactNode }) => children }));
vi.mock('recharts', () => Object.fromEntries(['AreaChart', 'Area', 'Line', 'XAxis', 'YAxis', 'CartesianGrid', 'Tooltip', 'ResponsiveContainer', 'ReferenceLine', 'Legend'].map(key => [key, () => null])));
import Dashboard from '@/app/DashboardClient';
import Transactions from '@/app/transactions/TransactionsClient';
const trade = (ticker: string, currency = 'USD'): AggregationTransaction => ({
  portfolioId: 'p', date: '2026-01-01', type: 'BUY', quantity: 1, price: 100, fee: 0, currency,
  asset: { ticker, name: ticker, currency, market: 'US', lastPrice: 100 },
});
const report = (ticker: string) => deriveCurrencyReports([trade(ticker)]);
const dashboardProps = { portfolioId: 'p', portfolioName: 'Cloud', portfolios: [{ id: 'p', name: 'Cloud' }], reports: report('CLOUD') };
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });
it('logged-in Dashboard ignores a populated stale local ledger, including after deletion of the last cloud holding', () => {
  mock.ledger.mockReturnValue({ activePortfolioId: 'old', portfolios: [{ id: 'old', name: 'STALE' }], ready: true,
    transactions: [{ id: 'old' }], reports: report('STALE'), hasPendingSync: false });
  const props = { ...dashboardProps, user: { id: 'user' } as User };
  const html = renderToStaticMarkup(React.createElement(Dashboard, props));
  expect(html).toContain('CLOUD'); expect(html).not.toContain('STALE');
  const empty = renderToStaticMarkup(React.createElement(Dashboard, { ...props, reports: [] }));
  expect(empty).not.toContain('STALE'); expect(empty).not.toContain('CLOUD');
});
it('guest Dashboard continues to display its local holdings', () => {
  mock.ledger.mockReturnValue({ activePortfolioId: 'local', portfolios: [], ready: true,
    transactions: [], reports: report('LOCAL'), hasPendingSync: false });
  const html = renderToStaticMarkup(React.createElement(Dashboard, { ...dashboardProps, user: null }));
  expect(html).toContain('LOCAL'); expect(html).not.toContain('CLOUD');
});
it('transaction list replaces client state when refreshed server props change, including an empty list', () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false }));
  const row = { id: 'tx', type: 'BUY', quantity: 1, price: 100, priceUSD: 100, fee: 0, currency: 'USD',
    date: new Date('2026-10-08'), asset: { id: 'a', ticker: 'BEFORE', name: 'Before', market: 'US' }, portfolio: { id: 'p', name: 'Cloud' } };
  const props = { transactions: [row], total: 1, totalPages: 1, currentPage: 1, limit: 20,
    portfolioId: 'p', portfolioName: 'Cloud', initialPortfolios: [], logoMap: {}, buyCount: 1, sellCount: 0, totalVolume: 100 };
  const result = render(React.createElement(Transactions, props));
  expect(result.container.textContent).toContain('BEFORE');
  result.rerender(React.createElement(Transactions, { ...props, transactions: [{ ...row, asset: { ...row.asset, ticker: 'AFTER' } }] }));
  expect(result.container.textContent).toContain('AFTER'); expect(result.container.textContent).not.toContain('BEFORE');
  result.rerender(React.createElement(Transactions, { ...props, transactions: [], total: 0 }));
  expect(result.container.textContent).not.toContain('AFTER');
});

it('does not refetch quotes when recalculating guest holdings after a quote arrives', async () => {
  vi.useFakeTimers();
  const fetchMock = vi.fn().mockResolvedValue({ ok: true, headers: new Headers(), json: async () => ({ LOCAL: 110 }) });
  vi.stubGlobal('fetch', fetchMock);
  mock.ledger.mockImplementation(() => ({ activePortfolioId: 'local', portfolios: [], ready: true,
    transactions: [], reports: report('LOCAL'), hasPendingSync: false }));
  render(React.createElement(Dashboard, { ...dashboardProps, user: null }));
  await act(async () => { await vi.advanceTimersByTimeAsync(500); });
  await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it('distinguishes a liquidated portfolio from an empty ledger and never prints a fake rate', () => {
  const buy = trade('EXIT');
  const reports = deriveCurrencyReports([
    buy, { ...buy, type: 'SELL', price: 118, fee: 1 }, { ...buy, type: 'DIVIDEND', price: 9 },
  ]);
  const html = renderToStaticMarkup(React.createElement(Dashboard, {
    ...dashboardProps, user: { id: 'user' } as User, reports,
  }));
  expect(html).toContain('+$26.00');
  expect(html).toContain('EXIT');
  expect(html).not.toContain('empty.title');
  expect(html).not.toContain('0.00%');
});

it('changes the actual holdings, total and breakdown when switching currencies', () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false }));
  const reports = deriveCurrencyReports([trade('FIRST'), trade('OTHER', 'HKD'),
    { ...trade('CLOSED', 'HKD'), type: 'DIVIDEND', price: 17 }]);
  mock.ledger.mockReturnValue({ activePortfolioId: 'local', portfolios: [], reports, ready: true });
  const view = render(React.createElement(Dashboard, { ...dashboardProps, user: null }));
  expect(view.container.textContent).toContain('FIRST');
  expect(view.container.textContent).not.toContain('OTHER');
  fireEvent.click(view.getByRole('button', { name: 'HKD' }));
  expect(view.container.textContent).toContain('OTHER');
  expect(view.container.textContent).not.toContain('FIRST');
  expect(view.container.textContent).toContain('+HK$17.00');
  expect(view.container.textContent).not.toContain('CLOSED');
  fireEvent.click(view.getByRole('button', { name: 'holdings.breakdown' }));
  expect(view.container.textContent).toContain('CLOSED');
});

it('names missing quotes and rejects a broken ledger rather than hiding it as empty', () => {
  const noQuote = trade('NOQUOTE');
  noQuote.asset.lastPrice = null;
  const renderRows = (rows: AggregationTransaction[]) => renderToStaticMarkup(React.createElement(Dashboard, {
    ...dashboardProps, user: { id: 'u' } as User, reports: deriveCurrencyReports(rows),
  }));
  expect(renderRows([noQuote])).toContain('summary.missingPrices');
  const invalid = renderRows([{ ...trade('OVER'), type: 'SELL' }]);
  expect(invalid).toContain('summary.oversoldIssue');
  expect(invalid).not.toContain('empty.title');
  expect(invalid).not.toContain('$100');
});

it('does not reload a clean report; refreshes only for an acknowledged write by this owner', async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  const request = vi.fn(async (input: string, options?: RequestInit) => {
    if (input === '/api/sync/push') {
      const body = JSON.parse(options?.body as string);
      return Response.json({ appliedOperationIds: body.operations.map((row: { id: string }) => row.id) });
    }
    return Response.json({ currency: 'USD', chartData: [] });
  });
  vi.stubGlobal('fetch', request);
  mock.refresh.mockClear();
  mock.ledger.mockReturnValue({ ready: true, hasPendingSync: false, portfolios: [], reports: [] });
  const input = trade('SYNTH');
  input.asset.logo = 'https://example.invalid/logo.png';
  const view = render(React.createElement(Dashboard, {
    ...dashboardProps, user: { id: 'owner' }, reports: deriveCurrencyReports([input]),
  }));
  expect(mock.refresh).not.toHaveBeenCalled();
  expect(request.mock.calls.filter(([url]) => url.startsWith('/api/assets/'))).toHaveLength(0);
  for (const id of ['other', 'owner']) {
    await act(async () => {
      await createPortfolio({ namespace: `user:${id}`, id: 'local', name: 'Synthetic', currency: 'USD' });
      await pushPendingLedgerChanges(id);
    });
    expect(mock.refresh).toHaveBeenCalledTimes(id === 'owner' ? 1 : 0);
  }
  await act(async () => { await pushPendingLedgerChanges('owner'); });
  expect(mock.refresh).toHaveBeenCalledTimes(1);
  expect(view.container.textContent).toContain('SYNTH');
});

it('defers missing marks, caps concurrency at two and applies a logo without reloading', async () => {
  vi.useFakeTimers();
  const replies: Array<() => void> = [];
  const request = vi.fn(() => new Promise<Response>(resolve => replies.push(() =>
    resolve(Response.json({ logo: 'https://example.invalid/demo.png' })))));
  vi.stubGlobal('fetch', request);
  const { result } = renderHook(() => useMissingLogos(['A', 'B', 'C', 'A']));
  expect(request).not.toHaveBeenCalled();
  await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
  expect(request).toHaveBeenCalledTimes(2);
  await act(async () => { replies.shift()!(); });
  expect(request).toHaveBeenCalledTimes(3);
  expect(result.current.A).toBe('https://example.invalid/demo.png');
});

it('renders the IBKR preview action only when enabled by the server', () => {
  const props = { transactions: [], total: 0, totalPages: 0, currentPage: 1, limit: 20,
    portfolioId: 'p', portfolioName: 'Cloud', selectedPortfolioIds: ['p', 'q'], initialPortfolios: [],
    logoMap: {}, buyCount: 0, sellCount: 0, totalVolume: 0 };
  const html = (enabled?: boolean) => renderToStaticMarkup(
    React.createElement(Transactions, { ...props, ibkrPreviewEnabled: enabled })
  );
  expect(html()).not.toContain('/transactions/ibkr');
  expect(html(false)).not.toContain('IBKR');
  expect(html(true)).toContain('/transactions/ibkr?pids=p%2Cq');
});
