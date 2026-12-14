// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import CachedAssetLogo from '@/app/components/CachedAssetLogo';
import IbkrPage from '@/app/transactions/ibkr/page';
import { isIbkrPreviewEnabled } from '@/lib/transactions/ibkr/enabled';

const locale = vi.hoisted(() => ({ value: 'en' }));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams('pids=p1,p2&next=https://elsewhere.test'),
  redirect: (url: string) => { throw new Error('Redirect ' + url); },
}));
vi.mock('next-intl', () => ({
  useLocale: () => locale.value,
  useTranslations: () => (key: string) => key,
}));

afterEach(() => { cleanup(); vi.unstubAllEnvs(); });

it.each([undefined, 'false', '1', 'TRUE'])('closes IBKR by default for flag %s and keeps portfolio selection', async flag => {
  vi.stubEnv('FOLIO_IBKR_PREVIEW', flag);
  expect(isIbkrPreviewEnabled()).toBe(false);
  await expect(IbkrPage({ searchParams: Promise.resolve({ pids: 'a,b,a', next: 'https://elsewhere.test' }) }))
    .rejects.toThrow(/^Redirect \/transactions\?pids=a%2Cb$/);
});

it.each([
  ['en', 'Preview IBKR trades', 'Back to transactions'],
  ['zh-CN', '预览 IBKR 交易', '返回交易记录'],
])('offers a clearly labelled preview and a fixed, local back link in %s when opted in', async (lang, title, back) => {
  vi.stubEnv('FOLIO_IBKR_PREVIEW', 'true');
  locale.value = lang;
  const page = render(await IbkrPage({ searchParams: Promise.resolve({}) }));
  expect(page.getByRole('heading', { name: title })).toBeTruthy();
  expect(page.getByRole('link', { name: back }).getAttribute('href')).toBe('/transactions?pids=p1%2Cp2');
});

it('uses the local logo proxy for EWY even without a quote-provider logo, retaining an offline issuer label', () => {
  const view = render(React.createElement(CachedAssetLogo, { ticker: 'EWY', size: 36 }));
  const image = view.getByRole('img', { name: 'EWY · iShares' });
  expect(image.getAttribute('src')).toMatch(/^\/api\/assets\/EWY\/logo\?/);
  fireEvent.error(image);
  expect(view.container.textContent).toBe('iShares');
  view.rerender(React.createElement(CachedAssetLogo, { ticker: 'OTHER', size: 36 }));
  expect(view.container.textContent).toBe('O');
});
