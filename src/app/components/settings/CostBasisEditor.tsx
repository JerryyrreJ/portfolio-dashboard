'use client';

import React, { useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Check, Loader2 } from 'lucide-react';
import { previewCostBasis, type CostBasisPreview } from '@/lib/cost-basis-preview';
import type { CostBasisMethod } from '@/lib/portfolio-aggregation';

type Preview = { method: CostBasisMethod; rows: CostBasisPreview };
type Portfolio = { id: string; name: string };
type Props = {
  portfolios: Portfolio[];
  portfolioId: string;
  localMethod: CostBasisMethod | null;
  onSelect: (id: string) => void;
  onApply: (method: CostBasisMethod, previous: CostBasisMethod) => Promise<void>;
  saving: boolean;
};

async function loadPreview(id: string, local: CostBasisMethod | null, signal: AbortSignal): Promise<Preview> {
  if (local) {
    const { listTransactions } = await import('@/lib/ledger/db');
    // Matches the guest dashboard's single local portfolio (app/page.tsx).
    const transactions = await listTransactions('guest', 'local-portfolio');
    return { method: local, rows: previewCostBasis(transactions) };
  }
  const response = await fetch('/api/portfolio/cost-basis?id=' + encodeURIComponent(id), { cache: 'no-store', signal });
  if (!response.ok) throw new Error('Unable to load preview');
  const payload = await response.json();
  if (payload.id !== id || !['AVCO', 'FIFO'].includes(payload.method) || !Array.isArray(payload.rows)) {
    throw new Error('Invalid preview');
  }
  return payload;
}

const methods = ['FIFO', 'AVCO'] as const;
const metrics = ['basis', 'realized', 'unrealized', 'gain'] as const;

export default function CostBasisEditor({ portfolios, portfolioId, localMethod, onSelect, onApply, saving }: Props) {
  const locale = useLocale();
  const t = useTranslations('settings.preferences.basis');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [draft, setDraft] = useState<CostBasisMethod | null>(null);
  const [error, setError] = useState<'loadError' | 'saveError' | null>(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    loadPreview(portfolioId, localMethod, controller.signal).then(value => {
      if (!controller.signal.aborted) { setPreview(value); setDraft(value.method); }
    }).catch(() => { if (!controller.signal.aborted) setError('loadError'); });
    return () => controller.abort();
  }, [portfolioId, localMethod, retry]);

  const apply = async () => {
    if (!draft || !preview || draft === preview.method || saving) return;
    setError(null);
    try { await onApply(draft, preview.method); } catch { setError('saveError'); }
  };

  return (
    <div className="space-y-4 border-t border-border bg-card p-4 md:p-5 text-[13px]">
      {!localMethod && (
        <label className="flex items-center justify-between gap-3 font-semibold">
          <span className="shrink-0">{t('portfolio')}</span>
          <select className="min-w-0 max-w-[70%] rounded-lg border border-border bg-element px-2 py-1.5 text-primary"
            disabled={saving} value={portfolioId} onChange={e => onSelect(e.target.value)}>
            {portfolios.map(portfolio => <option key={portfolio.id} value={portfolio.id}>{portfolio.name}</option>)}
          </select>
        </label>
      )}
      {error && <div role="alert" className="text-rose-600 dark:text-rose-400">{t(error)}{' '}
        <button type="button" className="font-bold underline" onClick={() => {
          setError(null); setPreview(null); setDraft(null); setRetry(n => n + 1);
        }}>{t('retry')}</button></div>}
      {!preview && !error && <div role="status" className="flex gap-2 items-center text-secondary">
        <Loader2 className="size-4 animate-spin"/>{t('loading')}</div>}
      {preview && (
        <>
          <div className="grid grid-cols-2 gap-2" role="group" aria-label={t('choice')}>
            {methods.map(method => (
              <button type="button" key={method} disabled={saving} aria-pressed={draft === method}
                onClick={() => setDraft(method)}
                className={`rounded-xl border p-3 text-left transition-colors ${draft === method
                  ? 'bg-primary text-on-primary border-primary' : 'bg-element text-primary border-border hover:bg-element-hover'}`}>
                <span className="flex justify-between items-center gap-1 text-[14px] font-bold">
                  {method}{draft === method && <Check aria-hidden="true" className="size-4" />}
                </span>
                <span className="block mt-1 text-xs opacity-85">{t(method)}</span>
              </button>
            ))}
          </div>
          {!preview.rows.length && <p className="text-secondary">{t('empty')}</p>}
          {preview.rows.map(row => {
            const fmt = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
            return <section key={row.currency} className="space-y-1.5">
              <h4 className="text-xs font-semibold text-secondary">{t('summary')} · {row.currency}</h4>
              {row.invalid ? <p className="text-secondary">{t('invalid')}</p> : (
                <div className="overflow-x-auto">
                  <table className="w-full text-right tabular-nums whitespace-nowrap">
                    <thead><tr className="text-[11px] text-secondary">
                      <th scope="col" className="text-left py-1.5">{t('metric')}</th>
                      {methods.map(m => <th key={m} scope="col" className="py-1.5 ps-2">
                        {m}{preview.method === m ? ' · ' + t('current') : ''}
                      </th>)}
                    </tr></thead>
                    <tbody>{metrics.map(key => (
                      <tr key={key} className="border-t border-border/70">
                        <th scope="row" className={`text-left py-2 ${key === 'gain' ? 'font-bold' : 'font-medium'}`}>{t(key)}</th>
                        {methods.map(m => {
                          const n = row[m][key];
                          return <td key={m} className={`ps-2 py-2 ${draft === m ? 'font-bold text-primary' : 'text-secondary'}`}>
                            {n === null ? '—' : (key !== 'basis' && n >= 0.005 ? '+' : '') + fmt.format(Math.abs(n) < 0.005 ? 0 : n)}
                          </td>;
                        })}
                      </tr>
                    ))}</tbody>
                  </table>
                  {row.FIFO.gain === null && <p className="text-xs text-secondary">{t('noPrice')}</p>}
                </div>
              )}
            </section>;
          })}
          <p className="text-xs text-secondary leading-relaxed">{t('explain')}</p>
          <button type="button" onClick={apply} disabled={!!error || saving || !draft || draft === preview.method}
            className="block ms-auto rounded-xl px-5 py-2.5 font-semibold text-on-primary bg-primary disabled:opacity-45 disabled:cursor-not-allowed">
            {saving ? t('saving') : t('apply', { method: draft || preview.method })}
          </button>
        </>
      )}
    </div>
  );
}
