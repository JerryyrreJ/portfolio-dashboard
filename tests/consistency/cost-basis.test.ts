import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET } from '@/app/api/portfolio/cost-basis/route';
import { PATCH } from '@/app/api/portfolio/route';
import { previewCostBasis } from '@/lib/cost-basis-preview';
import type { AggregationTransaction } from '@/lib/portfolio-aggregation';

const db = vi.hoisted(() => ({
  getUser: vi.fn(), findFirst: vi.fn(), findUnique: vi.fn(), update: vi.fn(),
}));
vi.mock('@/lib/supabase-server', () => ({ getUser: db.getUser }));
vi.mock('@/lib/prisma', () => ({ default: { portfolio: db } }));

const asset = { ticker: 'DEMO', name: 'Demo', currency: 'USD', lastPrice: 180 };
const trade = (day: number, type: AggregationTransaction['type'], price: number): AggregationTransaction => ({
  portfolioId: 'one', date: '2026-01-0' + day, type, quantity: 2, price, fee: 0, currency: 'USD', asset,
});
const trades = [trade(1, 'BUY', 100), trade(2, 'BUY', 200), trade(3, 'SELL', 180)];
const golden = {
  currency: 'USD', invalid: false,
  FIFO: { basis: 400, realized: 160, unrealized: -40, gain: 120 },
  AVCO: { basis: 300, realized: 60, unrealized: 60, gain: 120 },
};

describe('cost basis comparison', () => {
  it('compares the same snapshot in time order, without altering it', () => {
    const rows = trades.slice().reverse();
    expect(previewCostBasis(rows)).toEqual([golden]);
    expect(rows).toEqual(trades.slice().reverse());
    expect(previewCostBasis([])).toEqual([]);
  });

  it('accounts for trading fees once and reports net dividends in both totals', () => {
    const rows = trades.map(t => ({ ...t, fee: t.type === 'SELL' ? 1 : 2 }));
    rows.push({ ...trade(4, 'DIVIDEND', 5), fee: 1 });
    expect(previewCostBasis(rows)[0]).toMatchObject({
      FIFO: { basis: 402, realized: 157, unrealized: -42, gain: 124 },
      AVCO: { basis: 302, realized: 57, unrealized: 58, gain: 124 },
    });
  });

  it('keeps currencies separate and unknown prices out of valuation', () => {
    const hkd = { ...trades[0], currency: 'HKD', asset: { ...asset, ticker: 'HK', currency: 'HKD', lastPrice: null } };
    const [hk, usd] = previewCostBasis([...trades, hkd]);
    expect(hk).toMatchObject({ currency: 'HKD', FIFO: { basis: 200, realized: 0, unrealized: null, gain: null } });
    expect(usd).toEqual(golden);
    expect(previewCostBasis([trades[2]])[0]).toMatchObject({ invalid: true, AVCO: { basis: null, gain: null } });
  });

  it('converges on closure, including with no cached quote', () => {
    const closed = [...trades, trade(4, 'SELL', 190)].map(row => ({ ...row, asset: { ...asset, lastPrice: null } }));
    const totals = { basis: 0, realized: 140, unrealized: 0, gain: 140 };
    expect(previewCostBasis(closed)[0]).toMatchObject({ FIFO: totals, AVCO: totals });
  });
});

const url = 'http://localhost/api/portfolio';
const change = { costBasisMethod: 'AVCO', expectedMethod: 'FIFO' };
const patch = (body: unknown = change, query = '?id=one') => PATCH(new NextRequest(url + query, {
  method: 'PATCH', body: JSON.stringify(body),
}));
const preview = () => GET(new Request(url + '/cost-basis?id=one'));
const stored = { id: 'one', userId: 'me', preferences: '{"theme":"dark","other":1}' };
describe('portfolio scoped cost settings', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    db.getUser.mockResolvedValue({ id: 'me' });
    db.findFirst.mockResolvedValue({ ...stored, transactions: trades });
    db.findUnique.mockResolvedValue(stored);
    db.update.mockImplementation(({ data }) => ({ ...stored, ...data }));
  });

  it('requires a session and portfolio ownership on read and write', async () => {
    db.getUser.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
    expect((await preview()).status).toBe(401);
    expect((await patch()).status).toBe(401);
    db.findFirst.mockResolvedValue(null);
    db.findUnique.mockResolvedValue({ ...stored, userId: 'other' });
    expect((await preview()).status).toBe(404);
    expect((await patch()).status).toBe(404);
    expect(db.update).not.toHaveBeenCalled();
  });

  it('previews aggregates only and does not save a default', async () => {
    const res = await preview();
    expect(res.headers.get('cache-control')).toContain('no-store');
    expect(await res.json()).toEqual({ id: 'one', method: 'FIFO', rows: [golden] });
    expect(db.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'one', userId: 'me' },
      select: expect.objectContaining({ transactions: expect.objectContaining({
        orderBy: [{ date: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
      }) }),
    }));
    expect(db.update).not.toHaveBeenCalled();
  });

  it('does not fall back to the first portfolio or accept unknown methods', async () => {
    expect((await patch(change, '')).status).toBe(400);
    expect((await patch({ ...change, costBasisMethod: 'LIFO' })).status).toBe(400);
    expect((await patch({ ...change, preferences: {} })).status).toBe(400);
    expect(db.update).not.toHaveBeenCalled();
  });

  it('writes only the chosen method and preserves other preferences', async () => {
    expect((await patch()).status).toBe(200);
    expect(db.update).toHaveBeenCalledWith({
      where: stored,
      data: { preferences: JSON.stringify({ theme: 'dark', other: 1, costBasisMethod: 'AVCO' }), settingsUpdatedAt: expect.any(Date) },
    });
  });

  it('does not overwrite another tab’s changes or corrupt preferences', async () => {
    db.findUnique.mockResolvedValueOnce({ ...stored, preferences: '{"costBasisMethod":"AVCO"}' })
      .mockResolvedValueOnce({ ...stored, preferences: '{' });
    expect((await patch()).status).toBe(409);
    expect((await patch()).status).toBe(409);
    expect(db.update).not.toHaveBeenCalled();
    db.update.mockRejectedValueOnce({ code: 'P2025' });
    expect((await patch()).status).toBe(409);
  });

  it('ignores stale global accounting defaults when syncing appearance', async () => {
    db.findUnique.mockResolvedValue({ ...stored, preferences: '{"costBasisMethod":"AVCO","other":1}' });
    const res = await patch({ appearanceOnly: true, preferences: { theme: 'light', costBasisMethod: 'FIFO' } });
    const { portfolio } = await res.json();
    expect(JSON.parse(portfolio.preferences)).toEqual({ theme: 'light', costBasisMethod: 'AVCO', other: 1 });
  });
});
