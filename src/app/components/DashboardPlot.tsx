'use client';

import { useLocale, useTranslations } from 'next-intl';
import { Area, AreaChart, CartesianGrid, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { DashboardChartPoint } from '@/lib/dashboard-chart';

type Props = {
  data: DashboardChartPoint[];
  returns: boolean;
  benchmark: 'SPY' | 'QQQ' | null;
  color: string;
  fmt: (value: number) => string;
};

export default function DashboardPlot({ data, returns, benchmark, color, fmt }: Props) {
  const last = data[data.length - 1];
  const t = useTranslations('dashboard.chart');
  const locale = useLocale();
  const percent = (n: number) => `${n > 0 ? '+' : ''}${n.toFixed(2)}%`;
  const shortDate = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const ticks = new Intl.NumberFormat(locale, { maximumSignificantDigits: 4, notation: 'compact' });
  return (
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
          {benchmark && last[benchmark] != null && (
            <Line type="linear" dataKey={benchmark} stroke="var(--text-secondary)" strokeDasharray="4 3"
              dot={false} isAnimationActive={false} />
          )}
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
