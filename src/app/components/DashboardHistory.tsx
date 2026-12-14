'use client';

import React, { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { rebaseChart, type DashboardChartPoint } from '@/lib/dashboard-chart';
import type { CurrencyReport } from '@/lib/portfolio-aggregation';

// Start the chart library in parallel with history, only for a priced
// cloud portfolio. Never block guest holdings or the surrounding report.
const loadPlot = () => import('./DashboardPlot');
const DashboardPlot = React.lazy(loadPlot);

type Benchmark = 'SPY' | 'QQQ';
const ranges = ['1M', '3M', '6M', '1Y', 'All'] as const;
type Range = (typeof ranges)[number];
const segment = 'rounded-lg px-3 py-1.5 font-semibold text-xs aria-pressed:bg-primary aria-pressed:text-on-primary';

function selectRange(data: DashboardChartPoint[], range: Range) {
  if (range === 'All' || !data.length) return data;
  // Anchor to the last available close, not a user's local wall clock.
  const start = new Date(data[data.length - 1].date);
  const day = start.getUTCDate();
  start.setUTCDate(1);
  start.setUTCMonth(start.getUTCMonth() - (range === '1Y' ? 12 : parseInt(range)));
  const endOfMonth = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0));
  start.setUTCDate(Math.min(day, endOfMonth.getUTCDate()));
  const cutoff = start.toISOString().slice(0, 10);
  return rebaseChart(data.filter(row => row.date >= cutoff));
}

export default function DashboardHistory({
  source, portfolioIds, fmt, gain, loss,
}: {
  source: CurrencyReport;
  portfolioIds: string;
  fmt: (n: number) => string;
  gain: string;
  loss: string;
}) {
  const t = useTranslations('dashboard.chart');
  const [range, setRange] = useState<Range>('All');
  const [returns, setReturns] = useState(false);
  const [benchmark, setBenchmark] = useState<Benchmark | null>(null);
  const [result, setResult] = useState<{
    source: CurrencyReport; portfolioIds: string; data: DashboardChartPoint[] | null;
  } | null>(null);
  const currency = source.currency;
  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ currency, pids: portfolioIds });
    async function load() {
      try {
        const response = await fetch(`/api/dashboard/chart?${params}`, {
          signal: controller.signal, cache: 'no-store',
        });
        if (!response.ok) throw new Error('Chart unavailable');
        const body = await response.json();
        // A late response or older API version must never relabel one currency as another.
        const data = body.currency === currency && Array.isArray(body.chartData) ? body.chartData : [];
        if (!controller.signal.aborted) setResult({ source, portfolioIds, data });
      } catch {
        if (!controller.signal.aborted) setResult({ source, portfolioIds, data: null });
      }
    }
    void load();
    void loadPlot().catch(() => {});
    return () => controller.abort();
  }, [source, currency, portfolioIds]);

  const loading = result?.source !== source || result.portfolioIds !== portfolioIds;
  const data = selectRange(loading ? [] : result.data ?? [], range);
  const first = data[0];
  const last = data[data.length - 1];
  const enough = data.length > 1;
  const color = returns ? (last?.Return < 0 ? loss : gain) : '#4172da';
  const percent = (n: number) => `${n > 0 ? '+' : ''}${n.toFixed(2)}%`;
  const showBenchmark = returns && currency === 'USD';

  return (
    <section className="min-w-0 rounded-2xl border border-border bg-card shadow-sm p-4 sm:p-6 flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold">{t('history')} · {currency}</h2>
          <p className="text-xs opacity-70 mt-1 tabular-nums">{enough && `${first.date} – ${last.date}`}</p>
        </div>
        <div className="bg-element-hover p-1 rounded-xl flex">
          <button className={segment} aria-pressed={!returns} onClick={() => setReturns(false)}>{t('value')}</button>
          <button className={segment} aria-pressed={returns} onClick={() => setReturns(true)}>{t('priceReturn')}</button>
        </div>
      </div>
      {enough && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 tabular-nums">
          <strong className="text-xl" style={{ color: returns ? color : undefined }}>
            {returns ? percent(last.Return) : fmt(last.Total)}
          </strong>
          {showBenchmark && (['SPY', 'QQQ'] as const).map(key => (
            <button key={key} className={segment + ' border border-border disabled:opacity-50'}
              aria-pressed={benchmark === key} disabled={last[key] == null}
              onClick={() => setBenchmark(benchmark === key ? null : key)}>
              {key} {last[key] == null ? '—' : percent(last[key])}
            </button>
          ))}
        </div>
      )}
      <div className="grow min-h-[215px] relative">
        {enough ? (
          <React.Suspense fallback={<p role="status" className="absolute inset-0 grid place-items-center text-sm opacity-70">{t('loading')}</p>}>
            <DashboardPlot data={data} returns={returns} benchmark={showBenchmark ? benchmark : null} color={color} fmt={fmt} />
          </React.Suspense>
        ) : (
          <p role="status" className="absolute inset-0 grid place-items-center text-sm opacity-70">
            {loading ? t('loading') : result.data == null ? t('error') : t('notEnough')}
          </p>
        )}
      </div>
      <div className="flex justify-center flex-wrap gap-1">
        {ranges.map(r => (
          <button key={r} className={segment} aria-pressed={range === r} onClick={() => setRange(r)}>
            {r === 'All' ? t('all') : r}
          </button>
        ))}
      </div>
      <p className="text-xs leading-5 opacity-70">{returns ? t('priceMethod') : t('valueMethod')}</p>
    </section>
  );
}
