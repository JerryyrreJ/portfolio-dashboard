'use client';

import { useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Area, AreaChart, CartesianGrid, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { rebaseChart, type DashboardChartPoint } from '@/lib/dashboard-chart';
import type { CurrencyReport } from '@/lib/portfolio-aggregation';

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
  const locale = useLocale();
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
    return () => controller.abort();
  }, [source, currency, portfolioIds]);

  const loading = result?.source !== source || result.portfolioIds !== portfolioIds;
  const data = selectRange(loading ? [] : result.data ?? [], range);
  const first = data[0];
  const last = data[data.length - 1];
  const enough = data.length > 1;
  const color = returns ? (last?.Return < 0 ? loss : gain) : '#4172da';
  const percent = (n: number) => `${n > 0 ? '+' : ''}${n.toFixed(2)}%`;
  const shortDate = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const ticks = new Intl.NumberFormat(locale, { maximumSignificantDigits: 4, notation: 'compact' });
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
          <div className="absolute inset-0">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data} margin={{ top: 8, bottom: 0, left: 5, right: 0 }}>
                <defs>
                  <linearGradient id="historyColor" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={color} stopOpacity={0.18} />
                    <stop offset="100%" stopColor={color} stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} stroke="var(--border-subtle)" strokeDasharray="4 4" />
                <XAxis dataKey="date" axisLine={false} tickLine={false} minTickGap={36}
                  tick={{ fontSize: 11 }} tickFormatter={value => shortDate.format(new Date(value))} />
                <YAxis orientation="right" axisLine={false} tickLine={false} tick={{ fontSize: 11 }} width={60}
                  domain={['auto', 'auto']} tickFormatter={n => returns ? n.toFixed(1) + '%' : ticks.format(n)} />
                <Tooltip contentStyle={{ backgroundColor: 'var(--bg-card)', borderRadius: 10, fontSize: 12 }}
                  formatter={(v, name) => [returns ? percent(Number(v)) : fmt(Number(v)),
                    name === 'Return' ? t('priceReturn') : name === 'Total' ? t('value') : name]} />
                <Area dataKey={returns ? 'Return' : 'Total'} type="linear" strokeWidth={2}
                  stroke={color} fill="url(#historyColor)" isAnimationActive={false} />
                {showBenchmark && benchmark && last[benchmark] != null && (
                  <Line type="linear" dataKey={benchmark} stroke="var(--text-secondary)" strokeDasharray="4 3"
                    dot={false} isAnimationActive={false} />
                )}
              </AreaChart>
            </ResponsiveContainer>
          </div>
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
