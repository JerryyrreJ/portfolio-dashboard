'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import {
  CheckCircle2, ChevronRight, CircleAlert, Copy, Download, FileSpreadsheet,
  ListFilter, ShieldCheck, TrendingUp, X,
} from 'lucide-react';
import { downloadTextFile } from '@/lib/local-transaction-export';
import { readPortfolioIdsFromSearchParams, toPortfolioSelectionHref } from '@/lib/portfolio-links';
import { MAX_FILE_BYTES, StatementError } from '@/lib/transactions/ibkr/csv';
import {
  dryRunJson, FLEX_FIELDS, previewIbkr, type PreviewRow, type StatementPreview,
} from '@/lib/transactions/ibkr/preview';
import { labels } from './labels';

const SAMPLE = [
  FLEX_FIELDS.join(','),
  'DU000000,STK,USD,LUMA,NASDAQ,20261102,BUY,12,104.25,-0.35,USD,0,ExchTrade,EXECUTION,101',
  'DU000000,STK,HKD,1144,SEHK,20261103,BUY,200,39.5,-12,HKD,0,ExchTrade,EXECUTION,102',
  'DU000000,STK,USD,NOVA,NYSE,20261104,SELL,-4.5,87.6,-0.38,USD,0,ExchTrade,EXECUTION,103',
  'DU000000,STK,USD,NOVA,NYSE,20261104,SELL,-4.5,87.6,-0.38,USD,0,ExchTrade,EXECUTION,103',
  'DU000000,STK,KRW,090909,KSE,20261105,BUY,3,87500,-250,KRW,0,ExchTrade,EXECUTION,104',
  'DU000000,STK,USD,RILL,ARCA,20261106,BUY,0.5,55.18,-0.15,USD,0,ExchTrade,EXECUTION,105',
  'DU000000,STK,USD,WIND,NASDAQ,20261109,BUY,6,23.2,-1,HKD,0,ExchTrade,EXECUTION,106',
].join('\n');

const primary = 'inline-flex items-center justify-center gap-2 h-10 px-4 bg-primary hover:bg-primary-hover text-on-primary text-sm font-semibold rounded-xl disabled:opacity-50';
const muted = 'text-slate-600 dark:text-zinc-400';
const colors = {
  all: 'text-text-primary',
  ready: 'text-emerald-700 dark:text-emerald-400',
  review: 'text-amber-800 dark:text-amber-400',
  duplicate: 'text-indigo-700 dark:text-indigo-300',
};
const tabs = { all: ListFilter, ready: CheckCircle2, review: CircleAlert, duplicate: Copy };
const PAGE_SIZE = 10;
const number = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 15 });

function status(row: PreviewRow) {
  return row.trade ? 'ready' : row.issue === 'duplicate' ? 'duplicate' : 'review';
}

function Results({ preview, sample }: { preview: StatementPreview; sample: boolean }) {
  const t = useTranslations('transactions');
  const s = labels(useLocale());
  const [filter, setFilter] = useState<keyof typeof tabs>('all');
  const [page, setPage] = useState(0);
  const [batch, setBatch] = useState(0);
  const { batches, rows, activity, skipped } = preview;
  const counts = { all: rows.length, ready: 0, review: 0, duplicate: 0 };
  for (const row of rows) counts[status(row)]++;
  const visible = filter === 'all' ? rows : rows.filter(row => status(row) === filter);
  const start = page * PAGE_SIZE;
  const trades = batches[batch];

  function download() {
    const name = `folio-ibkr-${sample ? 'sample-' : ''}dry-run-${batch + 1}-of-${batches.length}.json`;
    downloadTextFile(name, dryRunJson(trades), 'application/json');
  }

  return (
    <section className="rounded-2xl overflow-hidden shadow-sm bg-card border border-border">
      <div className="px-4 sm:px-6 py-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <span className="font-semibold">{activity ? 'Activity Statement' : 'Activity Flex'}</span>
        {sample && <span className="text-xs font-semibold bg-sky-500/10 text-sky-800 dark:text-sky-300 px-2 py-1 rounded-md">{s.sample}</span>}
        <span className={`sm:ml-auto text-xs ${muted}`}>{s.scope} {skipped > 0 && `${s.skipped}${skipped}`}</span>
      </div>
      {activity && <p className="mx-4 sm:mx-6 mb-4 rounded-lg p-3 text-sm bg-amber-500/10 text-amber-800 dark:text-amber-400">{s.activeNote}</p>}
      <div className="grid grid-cols-4 border-y border-border divide-x divide-border" role="group" aria-label={t('filter')}>
        {(Object.keys(tabs) as (keyof typeof tabs)[]).map(key => {
          const Icon = tabs[key];
          return (
            <button key={key} type="button" aria-pressed={filter === key} onClick={() => { setFilter(key); setPage(0); }}
              className={`flex flex-col justify-center px-1 sm:px-6 py-3 items-center sm:items-start transition-colors hover:bg-element-hover border-b-2 ${filter === key ? 'bg-element border-b-primary' : 'border-b-transparent'}`}>
              <span className={`flex gap-2 items-center text-xs sm:text-sm font-medium ${colors[key]}`}>
                <Icon className="hidden sm:block" size={16} />{s[key]}
              </span>
              <span className="font-semibold text-2xl sm:text-3xl tabular-nums mt-1">{counts[key]}</span>
            </button>
          );
        })}
      </div>
      <table className="w-full block md:table text-sm text-left tabular-nums">
        <thead className={`max-md:sr-only text-xs bg-element ${muted}`}>
          <tr className="[&>th]:py-3 [&>th]:px-2 [&>th]:font-medium">
            <th className="pl-6!">{s.line}</th><th>{t('asset')}</th><th>{t('date')}</th>
            <th className="text-right">{t('shares')}</th><th className="text-right">{t('unitPrice')}</th>
            <th className="text-right">{t('fee')}</th><th className="pl-6!">{s.result}</th>
          </tr>
        </thead>
        <tbody className="block md:table-row-group divide-y divide-border">
          {visible.slice(start, start + PAGE_SIZE).map(row => {
            const key = status(row);
            const Icon = tabs[key];
            return (
              <tr key={row.line} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,1fr)] gap-y-1 p-4 md:table-row md:[&>td]:py-4 md:[&>td]:px-2 hover:bg-element">
                <td className={`md:pl-6! text-xs max-md:col-start-3 max-md:text-right ${muted}`}>#{row.line}</td>
                <td className="max-md:row-start-1 max-md:col-span-2 break-all">
                  <strong>{row.ticker || '–'}</strong> <span className={`ml-1 text-xs ${muted}`}>{row.currency}</span>
                </td>
                <td className={`max-md:row-start-2 max-md:col-span-3 max-md:text-xs ${muted}`}>{row.date || '–'}</td>
                <td className="md:text-right wrap-anywhere">
                  {row.type ? <><span className={`text-xs mr-2 ${muted}`}>{t(row.type === 'BUY' ? 'types.buy' : 'types.sell')}</span>{row.quantity}</> : '–'}
                </td>
                <td className="text-right wrap-anywhere">
                  <span className={`md:hidden text-xs mr-1 ${muted}`}>{s.price}</span>
                  {row.price == null ? '–' : number.format(row.price)}
                </td>
                <td className="text-right wrap-anywhere">
                  <span className={`md:hidden text-xs mr-1 ${muted}`}>{t('fee')}</span>
                  {row.feeCurrency && <span className={`text-xs mr-1 ${muted}`}>{row.feeCurrency}</span>}
                  {row.fee == null ? '–' : number.format(row.fee)}
                </td>
                <td className={`col-span-3 md:pl-6! max-md:mt-1 text-[13px] font-medium ${colors[key]}`}>
                  <span className="flex items-center gap-1.5"><Icon size={15} className="shrink-0" />
                    {row.issue ? s.issues[row.issue] : s.passed}{row.duplicateOf && ` #${row.duplicateOf}`}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {!visible.length && <p className={`text-center py-10 text-sm ${muted}`}>{s.none}</p>}
      {visible.length > PAGE_SIZE && (
        <div className="flex items-center gap-4 justify-end py-3 px-4 sm:px-6 border-t border-border text-sm">
          <span className={`mr-auto text-xs ${muted}`}>{t('showing', { from: start + 1, to: Math.min(start + PAGE_SIZE, visible.length), total: visible.length })}</span>
          <button disabled={!page} className="disabled:opacity-40" onClick={() => setPage(page - 1)}>{t('previous')}</button>
          <button disabled={start + PAGE_SIZE >= visible.length} className="disabled:opacity-40" onClick={() => setPage(page + 1)}>{t('next')}</button>
        </div>
      )}
      {trades && (filter === 'all' || filter === 'ready') && (
        <div className="border-t border-border bg-element px-4 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center gap-3">
          <p className={`text-xs leading-5 max-w-xl mr-auto ${muted}`}>{s.downloadHint}</p>
          {batches.length > 1 && (
            <select aria-label={s.batch} value={batch} className="p-2 rounded-lg border border-border bg-card shrink-0 text-sm" onChange={e => setBatch(Number(e.target.value))}>
              {batches.map((_, i) => <option key={i} value={i}>{s.batch} {i + 1}/{batches.length}</option>)}
            </select>
          )}
          <button className={`${primary} shrink-0`} onClick={download}><Download size={16} />{s.download} ({trades.length})</button>
        </div>
      )}
    </section>
  );
}

export default function IbkrPage() {
  const t = useTranslations('transactions');
  const s = labels(useLocale());
  const search = useSearchParams();
  const back = toPortfolioSelectionHref('/transactions', readPortfolioIdsFromSearchParams(search));
  const input = useRef<HTMLInputElement>(null);
  const [result, setResult] = useState<{ preview: StatementPreview; sample: boolean }>();
  const [error, setError] = useState<StatementError['code']>();
  const [busy, setBusy] = useState(false);

  async function inspect(file?: File) {
    if (busy) return;
    setBusy(true);
    setResult(undefined);
    setError(undefined);
    try {
      if (file && file.size > MAX_FILE_BYTES) throw new StatementError('limit');
      const text = file ? new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()) : SAMPLE;
      setResult({ preview: await previewIbkr(text), sample: !file });
    } catch (e) {
      setError(e instanceof StatementError ? e.code : 'unreadable');
    } finally {
      setBusy(false);
    }
  }

  const choose = (
    <button disabled={busy} className={primary} onClick={() => input.current?.click()}>
      <FileSpreadsheet size={16} />{s.open}
    </button>
  );
  return (
    <div className="min-h-screen bg-page text-text-primary font-sans antialiased">
      <header className="bg-card border-b border-border px-4 sm:px-6 h-14 flex items-center gap-3 text-sm">
        <span className="flex items-center gap-2 text-[17px] font-bold tracking-tight"><TrendingUp className="p-1 bg-primary text-on-primary rounded-md" size={24} />Folio</span>
        <ChevronRight className={muted} size={14} />
        <Link href={back} prefetch={false} className="font-semibold hover:underline">{t('nav.transactions')}</Link>
        <span className={`ml-auto flex items-center gap-1.5 text-xs font-medium ${colors.ready}`}><ShieldCheck size={16} />{s.local}</span>
      </header>
      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-7 sm:py-10">
        <input hidden ref={input} type="file" accept=".csv,text/csv" aria-label={s.open} disabled={busy} onChange={e => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void inspect(file);
        }} />
        <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-bold text-[28px] sm:text-[32px] tracking-tight leading-tight mb-2">{s.title}</h1>
            <p className={`text-sm ${muted}`}>{s.intro}</p>
          </div>
          {result && (
            <div className="flex items-center gap-4">
              <button className={`flex items-center gap-1 text-sm ${muted}`} onClick={() => setResult(undefined)}><X size={16} />{s.clear}</button>
              {choose}
            </div>
          )}
        </div>
        {error && <p role="alert" className="mb-4 p-4 text-sm rounded-xl bg-red-500/10 text-red-800 dark:text-red-300">{s.errors[error]}</p>}
        {result ? <Results {...result} /> : (
          <section className="flex flex-col items-center gap-2 text-center bg-card border border-border shadow-sm rounded-2xl py-12 px-4">
            <FileSpreadsheet size={44} className="mb-3 p-2.5 rounded-xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" />
            <h2 className="font-semibold text-lg" role="status">{busy ? s.loading : s.file}</h2>
            <p className={`text-sm ${muted}`}>{s.fileHint}</p>
            <div className="flex items-center gap-4 mt-4">
              {choose}
              <button className="text-sm font-medium hover:underline" disabled={busy} onClick={() => void inspect()}>{s.demo}</button>
            </div>
          </section>
        )}
        <details className={`mt-5 text-sm leading-relaxed ${muted}`} open={!result}>
          <summary className="cursor-pointer font-semibold text-text-primary">{s.settings}</summary>
          <p className="mt-2">{s.setup}</p>
          <p>{s.limits}</p>
          <p className="mt-2 text-xs leading-5 break-words">{s.fields}: <code>{FLEX_FIELDS.join(', ')}</code></p>
        </details>
      </main>
    </div>
  );
}
