import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';
import { expect, it } from 'vitest';
import en from '../../messages/en.json';
import zh from '../../messages/zh-CN.json';
import Dashboard from '@/app/app/loading';
import Root from '@/app/loading';
import Transactions from '@/app/transactions/loading';
import Stock from '@/app/stock/[ticker]/loading';
import Settings from '@/app/settings/loading';

function text(Page: React.ComponentType, locale: string, messages: typeof en) {
  const props = { locale, messages, timeZone: 'UTC', children: React.createElement(Page) };
  const html = renderToStaticMarkup(React.createElement(NextIntlClientProvider, props));
  return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

for (const [locale, messages] of [['en', en], ['zh-CN', zh]] as const) {
  for (const Page of [Root, Dashboard, Transactions, Stock]) {
    it(`${Page.name} shows the ${locale} navigation without guessing the user is a guest`, () => {
      const nav = Page === Transactions ? messages.transactions.nav : messages.dashboard.nav;
      expect(text(Page, locale, messages)).toBe(`Folio ${nav.investments} ${nav.transactions}`);
    });
  }

  it(`uses the settings catalog in ${locale}, without stale placeholder copy`, () => {
    const { backToDashboard, title, portfolio, preferences } = messages.settings;
    expect(text(Settings, locale, messages)).toBe([
      backToDashboard, title, title, portfolio.managementTitle, portfolio.managementDescription,
      portfolio.portfoliosTitle, portfolio.createPortfolio, portfolio.dataManagementTitle,
      portfolio.exportData, preferences.title, preferences.appearance,
    ].join(' '));
  });
}
