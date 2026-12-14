import { afterEach, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET } from '@/app/api/assets/[ticker]/logo/route';

const lookup = vi.hoisted(() => vi.fn());
vi.mock('@/lib/prisma', () => ({
  default: { asset: { findUnique: lookup } },
  withRetry: (fn: () => unknown) => fn(),
}));

afterEach(() => { vi.unstubAllGlobals(); lookup.mockReset(); });

it('resolves EWY via the fixed iShares icon, without a database or user-supplied URL', async () => {
  const fetchIcon = vi.fn().mockResolvedValue(new Response('icon', { headers: { 'Content-Type': 'image/x-icon' } }));
  vi.stubGlobal('fetch', fetchIcon);
  const response = await GET(new NextRequest('https://folio.test/api/assets/ewy/logo?v=https://other.invalid'), {
    params: Promise.resolve({ ticker: 'ewy' }),
  });
  expect(response.status).toBe(200);
  expect(response.headers.get('content-type')).toBe('image/x-icon');
  expect(fetchIcon.mock.calls[0][0]).toBe('https://www.ishares.com/blk-one02-c-assets/ishares-favicon.ico');
  expect(lookup).not.toHaveBeenCalled();
});

it('does not assign a fund issuer to unrelated or similarly named securities', async () => {
  lookup.mockResolvedValue(null);
  const fetchIcon = vi.fn();
  vi.stubGlobal('fetch', fetchIcon);
  const response = await GET(new NextRequest('https://folio.test/api/assets/EWYB/logo'), {
    params: Promise.resolve({ ticker: 'EWYB' }),
  });
  expect(response.status).toBe(404);
  expect(lookup).toHaveBeenCalledOnce();
  expect(fetchIcon).not.toHaveBeenCalled();
});
