'use client';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import type { CurrencyReport } from '@/lib/portfolio-aggregation';
import type { usePreferences } from '@/lib/usePreferences';
import DashboardHistory from './DashboardHistory';
import { useMissingLogos } from '@/lib/useMissingLogos';
import CachedAssetLogo from './CachedAssetLogo';

type Props = {
  report: CurrencyReport;
  source: CurrencyReport;
  currencies: string[];
  onCurrencyChange: (code: string) => void;
  portfolioIds: string;
  transactionsHref: string;
  guest: boolean;
  colors: ReturnType<typeof usePreferences>['colors'];
};

const toggle = 'rounded-lg text-xs px-3 py-1.5 font-semibold aria-pressed:bg-primary aria-pressed:text-on-primary';
const card = 'min-w-0 rounded-2xl shadow-sm border border-border bg-card';
const label = 'text-xs opacity-70 font-medium';
const cell = 'px-4 py-3 text-right tabular-nums whitespace-nowrap';

export default function DashboardReport({
  report, source, currencies, onCurrencyChange, portfolioIds, transactionsHref, guest, colors,
}: Props) {
  const t = useTranslations('dashboard');
  const locale = useLocale();
  const { currency, summary, positions, issues } = report;
  const [showGains, setShowGains] = useState(false);
  const [percent, setPercent] = useState(true);
  const money = new Intl.NumberFormat(locale, { style: 'currency', currency: issues.length ? 'USD' : currency,
    minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fmt = (value: number | null) => value == null ? '—' : money.format(Math.abs(value) < 0.005 ? 0 : value);
  const gain = (n: number | null, pct = false) => {
    if (n == null) return <span className="opacity-60">—</span>;
    const value = Math.abs(n) < 0.005 ? 0 : n;
    const color = value === 0 ? '' : value > 0 ? colors.gain.tailwind.text : colors.loss.tailwind.text;
    return <span className={color}>{value > 0 && '+'}{pct ? value.toFixed(2) + '%' : fmt(value)}</span>;
  };

  const open = positions.filter(p => p.qty > 0);
  const cached = open.filter(p => p.quoteSource === 'cached').length;
  const missing = open.filter(p => p.price == null).map(p => p.ticker);
  const breakdown = showGains || open.length === 0;
  const rows = breakdown ? positions : open;
  const hasHistory = !guest && open.length > 0;
  const logos = useMissingLogos(guest ? [] : rows.filter(row => !row.logo).map(row => row.ticker));
  const table = (
    <section className={card + ' self-start overflow-hidden'}>
      <div className="flex flex-wrap gap-3 items-center justify-between p-4 border-b border-border">
        <div className="flex gap-1">
          {open.length > 0 && (
            <button className={toggle} aria-pressed={!breakdown} onClick={() => setShowGains(false)}>
              {t('holdings.title')} · {open.length}
            </button>
          )}
          <button className={toggle} aria-pressed={breakdown} onClick={() => setShowGains(true)}>
            {t('holdings.breakdown')}
          </button>
        </div>
        {breakdown ? <p className={label}>{t('holdings.includesClosed')}</p> : (
          <div className="flex bg-element-hover rounded-xl p-1">
            <button className={toggle} aria-pressed={percent} onClick={() => setPercent(true)}>%</button>
            <button className={toggle} aria-pressed={!percent} onClick={() => setPercent(false)}>{t('holdings.amount')}</button>
          </div>
        )}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-[13px] text-left">
          <thead className="text-xs bg-element">
            <tr>
              <th className="px-4 py-3">{t('holdings.asset')}</th>
              {breakdown ? (
                <>
                  <th className={cell}>{t('summary.unrealizedPnL')}</th>
                  <th className={cell}>{t('summary.realizedPnL')}</th>
                  <th className={cell}>{t('summary.dividendsCollected')}</th>
                  <th className={cell}>{t('summary.fees')}</th>
                  <th className={cell}>{t('summary.totalGain')}</th>
                </>
              ) : (
                <>
                  <th className={cell + ' hidden sm:table-cell'}>{t('holdings.marketPrice')}</th>
                  <th className={cell + ' hidden md:table-cell'}>{t('holdings.position')}</th>
                  <th className={cell}>{t('holdings.value')}</th>
                  <th className={cell}>{t('summary.unrealizedPnL')}</th>
                </>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map(p => (
              <tr key={p.ticker} className="hover:bg-element">
                <td className="px-4 py-3">
                  <Link prefetch={false} href={`/stock/${encodeURIComponent(p.ticker)}`} className="inline-flex items-center gap-2 group">
                    <span className="hidden sm:grid place-items-center size-8 rounded-full border border-border overflow-hidden">
                      <CachedAssetLogo ticker={p.ticker} logoUrl={p.logo || logos[p.ticker]} loading="lazy" size={32} />
                    </span>
                    <span>
                      <strong className="group-hover:underline">{p.ticker}</strong>
                      <span className="block text-[11px] opacity-70 truncate max-w-24 sm:max-w-56">
                        {p.qty === 0 ? t('holdings.noPosition') : p.market + ' · ' + p.name}
                      </span>
                    </span>
                  </Link>
                </td>
                {breakdown ? (
                  <>
                    <td className={cell}>{gain(p.capGain)}</td>
                    <td className={cell}>{gain(p.realizedGain)}</td>
                    <td className={cell}>{gain(p.dividendIncome)}</td>
                    <td className={cell}>{fmt(p.fees)}</td>
                    <td className={cell + ' font-bold'}>{gain(p.totalGain)}</td>
                  </>
                ) : (
                  <>
                    <td className={cell + ' hidden sm:table-cell'}>
                      {fmt(p.price)}
                      {p.quoteSource === 'cached' && (
                        <span className="block text-[11px] opacity-70">{t('summary.cacheLabel')}</span>
                      )}
                    </td>
                    <td className={cell + ' hidden md:table-cell'}>{p.qty.toLocaleString(locale, { maximumFractionDigits: 8 })}</td>
                    <td className={cell + ' font-semibold'}>{fmt(p.value)}</td>
                    <td className={cell + ' font-semibold'}>{gain(percent ? p.return : p.capGain, percent)}</td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
          <tfoot className="bg-element font-semibold border-t border-border">
            <tr>
              <td className="px-4 py-3">{t('holdings.total')} · {currency}</td>
              {breakdown ? (
                <>
                  <td className={cell}>{gain(summary.totalCapGain)}</td>
                  <td className={cell}>{gain(summary.totalRealizedGain)}</td>
                  <td className={cell}>{gain(summary.totalDividendIncome)}</td>
                  <td className={cell}>{fmt(summary.totalFees)}</td>
                  <td className={cell}>{gain(summary.totalGain)}</td>
                </>
              ) : (
                <>
                  <td className="hidden sm:table-cell" />
                  <td className="hidden md:table-cell" />
                  <td className={cell}>{fmt(summary.totalValue)}</td>
                  <td className={cell}>{gain(percent ? summary.totalCapGainPercentage : summary.totalCapGain, percent)}</td>
                </>
              )}
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-3 justify-between items-center">
        <div className="flex flex-wrap gap-1 items-center" role="group" aria-label={t('summary.currency')}>
          {currencies.map(code => (
            <button key={code} className={toggle} aria-pressed={code === currency} onClick={() => onCurrencyChange(code)}>
              {code}
            </button>
          ))}
          <span className={label + ' ml-1'}>{t('summary.native')}</span>
        </div>
        <Link href={transactionsHref} className="flex items-center gap-1 text-xs font-medium hover:underline">
          {t('summary.records', { count: report.count, start: report.start, end: report.through })}
          <ChevronRight className="size-3" />
        </Link>
      </div>
      {issues.length > 0 ? (
        <section role="alert" className={card + ' p-6 text-sm space-y-2'}>
          <h2 className="font-semibold">{t('summary.review')}</h2>
          {issues.map(i => <p key={i.ticker}>{i.ticker} · {t(`summary.${i.reason}Issue`)}</p>)}
          <Link className="inline-block underline" href={transactionsHref}>{t('nav.transactions')}</Link>
        </section>
      ) : (
        <>
          {missing.length > 0 && (
            <p role="status" className="rounded-xl px-4 py-3 text-sm bg-amber-500/10">
              {t('summary.missingPrices', { tickers: missing.join(', ') })}
            </p>
          )}
          <div className="grid gap-4 grid-cols-1 lg:grid-cols-[minmax(300px,0.42fr)_minmax(0,1fr)]">
            <section className={card + ' p-5 sm:p-6 tabular-nums'}>
              <p className={label}>{t('summary.holdingsValue')} · {currency}</p>
              <p className="text-3xl font-bold tracking-tight my-1 break-words">{fmt(summary.totalValue)}</p>
              <p className={label}>
                {t('summary.noCash')}
                {cached > 0 && ' · ' + t('summary.cached', { count: cached })}
              </p>
              <div className="my-5 border-t border-border pt-5">
                <p className={label}>{t('summary.totalGain')} · {t('summary.allTrades')}</p>
                <p className="text-2xl font-bold tracking-tight my-1">{gain(summary.totalGain)}</p>
              </div>
              <dl className="text-sm space-y-3">
                {([
                  ['unrealizedPnL', summary.totalCapGain],
                  ['realizedPnL', summary.totalRealizedGain],
                  ['dividendsCollected', summary.totalDividendIncome],
                ] as const).map(([key, value]) => (
                  <div key={key} className="flex gap-2 items-baseline justify-between">
                    <dt>{t(`summary.${key}`)}</dt><dd className="font-semibold">{gain(value)}</dd>
                  </div>
                ))}
              </dl>
              <div className="text-xs leading-5 mt-5 pt-4 border-t border-border">
                <div className="flex justify-between gap-2 mb-1 font-medium">
                  <span>{report.methods.join(' / ')}</span>
                  <span>{t('summary.fees')} {fmt(summary.totalFees)}</span>
                </div>
                <p className="opacity-70">{t('summary.method')}{hasHistory && ' ' + t('summary.range')}</p>
              </div>
            </section>
            {hasHistory ? (
              <DashboardHistory source={source} portfolioIds={portfolioIds} fmt={fmt}
                gain={colors.gain.hex} loss={colors.loss.hex} />
            ) : table}
          </div>
          {hasHistory && table}
        </>
      )}
    </div>
  );
}
