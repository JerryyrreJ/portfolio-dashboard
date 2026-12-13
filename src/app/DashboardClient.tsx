"use client";

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import {
  Search,
  Plus,
  TrendingUp,
  RefreshCw,
  ChevronRight,
  Wallet,
  History as HistoryIcon,
  User,
  Bell
} from 'lucide-react';
import { applyDashboardPrices, type CurrencyReport } from '@/lib/portfolio-aggregation';
import AddTransactionModal from './components/AddTransactionModal';
import GlobalSearch from './components/GlobalSearch';
import PortfolioSwitcher from './components/PortfolioSwitcher';
import DividendConfirmationModal from './components/DividendConfirmationModal';
import DashboardReport from './components/DashboardReport';
import Link from 'next/link';
import PendingNavLink from './components/PendingNavLink';
import { usePreferences } from '@/lib/usePreferences';
import { usePortfolioDashboard } from '@/lib/ledger/react';
import type { User as SupabaseUser } from '@supabase/supabase-js';
import type { PortfolioClientRecord } from '@/lib/portfolio-client';
import { toPortfolioSelectionHref } from '@/lib/portfolio-links';
import { buildPortfolioSelectionLabel } from '@/lib/portfolio-selection';

interface DashboardClientProps {
  portfolioId: string;
  portfolioName: string;
  portfolios: { id: string; name: string }[];
  initialPortfolios?: PortfolioClientRecord[];
  selectedPortfolioIds?: string[];
  selectionMode?: 'single' | 'multi';
  selectionCanWrite?: boolean;
  isAllPortfoliosSelected?: boolean;
  reports: CurrencyReport[];
  initialPendingDividendCount?: number;
  userDisplayName?: string;
  user?: SupabaseUser | null;
}

export default function DashboardClient({
  portfolioId,
  portfolioName,
  portfolios,
  initialPortfolios,
  selectedPortfolioIds = [],
  selectionMode = 'single',
  selectionCanWrite = true,
  isAllPortfoliosSelected = false,
  reports,
  initialPendingDividendCount = 0,
  userDisplayName = '',
  user = null,
}: DashboardClientProps) {
  const router = useRouter();
  const t = useTranslations('dashboard');
  const isGuest = !user?.id;
  const { prefs, colors } = usePreferences({
    initialPortfolios,
    cloudSync: !isGuest,
  });
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isDividendModalOpen, setIsDividendModalOpen] = useState(false);
  const [pendingDividendCountOverride, setPendingDividendCountOverride] = useState<{
    portfolioId: string;
    count: number;
  } | null>(null);
  const [userInitial] = useState<string>(userDisplayName[0]?.toUpperCase() || '');
  const [displayName] = useState<string>(userDisplayName);

  // 搜索栏状态
  const [showMobileSearch, setShowMobileSearch] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isRateLimited, setIsRateLimited] = useState(false);
  const [selectedCurrency, setSelectedCurrency] = useState<string | null>(null);
  const [refreshId, setRefreshId] = useState(0);
  const [livePrices, setLivePrices] = useState<Record<string, number>>({});
  const effectiveSelectedPortfolioIds = useMemo(
    () => (selectedPortfolioIds.length > 0
      ? selectedPortfolioIds
      : (portfolioId ? [portfolioId] : [])),
    [portfolioId, selectedPortfolioIds],
  );
  const ledgerPortfolioId = isGuest ? undefined : portfolioId;
  const ledger = usePortfolioDashboard(
    user,
    ledgerPortfolioId,
    livePrices,
    prefs.costBasisMethod ?? 'FIFO',
    effectiveSelectedPortfolioIds,
  );
  const activePortfolioId = isGuest ? ledger.activePortfolioId : portfolioId;
  const isLocalPortfolio = isGuest;
  const activePortfolioName = selectionMode === 'multi'
    ? buildPortfolioSelectionLabel(
        {
          portfolioIds: effectiveSelectedPortfolioIds,
          primaryPortfolioId: activePortfolioId ?? null,
          mode: selectionMode,
          isAllSelected: isAllPortfoliosSelected,
          canWrite: selectionCanWrite,
          selectedCount: effectiveSelectedPortfolioIds.length,
          rawRequestedIds: effectiveSelectedPortfolioIds,
        },
        portfolios,
        {
          allLabel: 'All Portfolios',
          countLabel: (count) => `${count} Portfolios`,
        },
      )
    : (isGuest ? ledger.portfolios.find((portfolio) => portfolio.id === activePortfolioId)?.name ?? portfolioName : portfolioName);
  const activePortfolios = useMemo(
    () => {
      if (!isGuest) return portfolios;
      const merged = new Map(portfolios.map((portfolio) => [portfolio.id, portfolio]));

      ledger.portfolios.forEach((portfolio) => {
        merged.set(portfolio.id, { id: portfolio.id, name: portfolio.name });
      });

      return merged.size > 0 ? Array.from(merged.values()) : portfolios;
    },
    [isGuest, ledger.portfolios, portfolios],
  );
  const selectionHref = !isLocalPortfolio
    ? toPortfolioSelectionHref('/app', effectiveSelectedPortfolioIds)
    : '/app';
  const transactionsHref = !isLocalPortfolio
    ? toPortfolioSelectionHref('/transactions', effectiveSelectedPortfolioIds)
    : '/transactions';
  const sources = isGuest ? ledger.reports : reports;
  const preferred = initialPortfolios?.find(p => p.id === activePortfolioId)?.currency ?? 'USD';
  const source = sources.find(r => r.currency === selectedCurrency)
    ?? sources.find(r => r.currency === preferred) ?? sources[0];
  const report = useMemo(() => (source && !isGuest ? applyDashboardPrices(source, livePrices) : source),
    [isGuest, source, livePrices]);
  const quoteSymbols = [...new Set(sources.flatMap(r => r.positions.filter(p => p.qty > 0).map(p => p.ticker)))]
    .sort().join(',');

  // Existing queued writes still drain during migration. Refresh the cloud view
  // when that queue settles, without ever displaying the stale local snapshot.
  useEffect(() => {
    if (!isGuest && ledger.ready && !ledger.hasPendingSync) router.refresh();
  }, [isGuest, ledger.ready, ledger.hasPendingSync, router]);
  const refreshedProfileLogosForPortfolioRef = useRef<string | null>(null);
  useEffect(() => {
    if (!activePortfolioId || isLocalPortfolio || !quoteSymbols) return;
    const key = activePortfolioId + ':' + quoteSymbols;
    if (refreshedProfileLogosForPortfolioRef.current === key) return;
    const tickers = quoteSymbols.split(',');
    refreshedProfileLogosForPortfolioRef.current = key;
    let cancelled = false;

    const refreshVisibleAssetProfiles = async () => {
      const results = await Promise.allSettled(
        tickers.map((ticker) => fetch(`/api/assets/${encodeURIComponent(ticker)}/sync?force=profile`, {
          method: 'POST',
        }))
      );

      if (cancelled) return;

      const hasSuccessfulRefresh = results.some(
        (result) => result.status === 'fulfilled' && result.value.ok
      );

      if (hasSuccessfulRefresh) {
        router.refresh();
      }
    };

    void refreshVisibleAssetProfiles();

    return () => {
      cancelled = true;
    };
  }, [activePortfolioId, quoteSymbols, isLocalPortfolio, router]);

  // A price update must never trigger another quote fetch.
  const quotePortfolioKey = effectiveSelectedPortfolioIds.join(',');
  useEffect(() => {
    if (!quoteSymbols) return;
    const controller = new AbortController();
    const fetchLivePrices = async () => {
      try {
        const res = await fetch(`/api/stock/batch-quote?symbols=${quoteSymbols}`, { signal: controller.signal });

        if (controller.signal.aborted) return;
        setIsRateLimited(res.headers.get('X-RateLimit-Exhausted') === 'true' || res.status === 429);

        if (!res.ok) { setLivePrices({}); return; }

        const livePrices: Record<string, number> = await res.json();
        if (controller.signal.aborted) return;
        setLivePrices(livePrices);

      } catch (err) {
        if (!controller.signal.aborted) {
          setLivePrices({});
          console.error("Failed to fetch prices:", err);
        }
      }
    };

    const timer = window.setTimeout(() => {
      void fetchLivePrices();
    }, 400);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [quotePortfolioKey, quoteSymbols, refreshId]);

  // 获取待确认分红数量
  const pendingDividendKey = effectiveSelectedPortfolioIds.join(',');
  const pendingDividendCount = pendingDividendCountOverride?.portfolioId === pendingDividendKey
    ? pendingDividendCountOverride.count
    : initialPendingDividendCount;

  useEffect(() => {
    let cancelled = false;

    const syncAndRefreshDividendStats = async () => {
      if (isLocalPortfolio || effectiveSelectedPortfolioIds.length === 0) return;

      // 客户端节流：与服务端 6 小时节流保持一致，避免每次加载都发请求
      const THROTTLE_MS = 6 * 60 * 60 * 1000;
      const storageKey = `dividend_sync_at_${pendingDividendKey}`;
      const lastSyncAt = Number(localStorage.getItem(storageKey) || 0);
      const shouldSync = Date.now() - lastSyncAt >= THROTTLE_MS;

      if (!shouldSync) return;

      try {
        await fetch('/api/transactions/dividends/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(
            effectiveSelectedPortfolioIds.length === 1
              ? { portfolioId: effectiveSelectedPortfolioIds[0] }
              : { portfolioIds: effectiveSelectedPortfolioIds }
          ),
        });
        localStorage.setItem(storageKey, String(Date.now()));
      } catch (err) {
        console.error('Failed to sync dividends automatically:', err);
        return;
      }

      try {
        const params = new URLSearchParams();
        if (effectiveSelectedPortfolioIds.length === 1) {
          params.set('portfolioId', effectiveSelectedPortfolioIds[0]);
        } else {
          params.set('pids', effectiveSelectedPortfolioIds.join(','));
        }
        const response = await fetch(`/api/transactions/dividends/stats?${params.toString()}`);
        if (!cancelled && response.ok) {
          const data = await response.json();
          setPendingDividendCountOverride({
            portfolioId: pendingDividendKey,
            count: data.pendingCount || 0,
          });
        }
      } catch (err) {
        console.error('Failed to fetch dividend stats:', err);
      }
    };

    const timer = window.setTimeout(() => {
      void syncAndRefreshDividendStats();
    }, 1200);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [effectiveSelectedPortfolioIds, isLocalPortfolio, pendingDividendKey]);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      setRefreshId(id => id + 1);
      await ledger.syncNow();
      if (!isGuest) router.refresh();
    } finally {
      setIsRefreshing(false);
    }
  };

  return (
    <div className="min-h-screen bg-page text-primary font-sans antialiased">
      <header className="bg-card/70 backdrop-blur-xl border-b border-border px-6 h-[56px] flex items-center justify-between sticky top-0 z-50">
        <div className="flex items-center space-x-8">
            <div className="flex items-center space-x-2 text-primary font-bold text-[17px] tracking-tight">
              <div className="bg-primary text-on-primary p-1 rounded-md">
                <TrendingUp className="w-4 h-4" />
              </div>
              <span>Folio</span>
            </div>
          <nav className="hidden md:flex space-x-7 text-[14px] font-semibold text-secondary">
            <PendingNavLink
              href={selectionHref}
              className="text-primary border-b-2 border-primary py-[16px]"
              pendingLabel="Opening..."
              indicatorClassName="inline-flex items-center gap-1 text-primary/70"
            >
              {t('nav.investments')}
            </PendingNavLink>
            <PendingNavLink
              href={transactionsHref}
              className="hover:text-primary transition-colors py-[16px]"
              pendingLabel="Loading..."
              indicatorClassName="inline-flex items-center gap-1 text-current/70"
            >
              {t('nav.transactions')}
            </PendingNavLink>
          </nav>
        </div>
        <div className="flex items-center space-x-5">
          <div className="hidden sm:block">
            <GlobalSearch />
          </div>
          <div className="flex items-center space-x-2.5">
            <div className="hidden md:block">
              {/* Removed LanguageSwitcher */}
            </div>
            {/* Mobile Search Trigger */}
            <button 
              onClick={() => setShowMobileSearch(true)}
              className="sm:hidden w-7 h-7 rounded-full bg-element-hover border border-border flex items-center justify-center text-secondary active:bg-gray-200 transition-colors shadow-sm"
              title={t('header.search')}
            >
              <Search className="w-3.5 h-3.5" />
            </button>

            {/* Mobile Transactions Link */}
            <PendingNavLink
              href={transactionsHref}
              className="md:hidden w-7 h-7 rounded-full bg-element-hover border border-border flex items-center justify-center text-secondary active:bg-gray-200 transition-colors shadow-sm"
              title={t('nav.transactions')}
              showIndicator={false}
            >
              <HistoryIcon className="w-3.5 h-3.5" />
            </PendingNavLink>

            {/* Account Link - Direct navigation to settings */}
            <Link
              href="/settings"
              className="flex items-center space-x-2.5 group transition-all"
            >
              {userInitial ? (
                <>
                  <div className="w-7 h-7 rounded-full bg-primary text-on-primary flex items-center justify-center font-bold text-[12px] group-hover:bg-primary-hover transition-colors shadow-sm shrink-0">
                    {userInitial}
                  </div>
                  <span className="text-[13px] font-bold text-secondary group-hover:text-primary transition-colors hidden sm:block">
                    {displayName}
                  </span>
                </>
              ) : (
                <>
                  <div className="w-7 h-7 rounded-full bg-element-hover border border-border text-secondary flex items-center justify-center group-hover:bg-gray-200 transition-colors shadow-sm shrink-0">
                    <User className="w-3.5 h-3.5" />
                  </div>
                  <span className="text-[13px] font-bold text-secondary group-hover:text-primary transition-colors hidden sm:block">
                    {t('account.guest')}
                  </span>
                </>
              )}
            </Link>
          </div>
        </div>
      </header>

      {/* Mobile Search Overlay */}
      {showMobileSearch && (
        <GlobalSearch isMobileOnly onClose={() => setShowMobileSearch(false)} />
      )}

        {/* 主内容区域 */}
      <main className="flex-1 max-w-[1400px] w-full mx-auto px-6 py-6">
        
        {/* 标题 & 操作按钮 - 紧凑布局 */}
        <div className="flex justify-between items-center mb-6 gap-4">
          <div className="flex items-center space-x-3 min-w-0">
            {activePortfolios.length > 1 ? (
              <PortfolioSwitcher
                portfolios={activePortfolios}
                selectedIds={effectiveSelectedPortfolioIds}
                variant="title"
              />
            ) : (
              <h1 className="text-[24px] sm:text-[28px] font-bold text-primary tracking-tight leading-tight">
                {activePortfolioName || t('header.portfolioFallback')}
              </h1>
            )}
            {isRateLimited && <span className="text-xs text-rose-500">{t('header.apiLimitReached')}</span>}
          </div>
          <div className="flex items-center space-x-2 sm:space-x-2.5 shrink-0">
            <button
              onClick={handleRefresh}
              disabled={isRefreshing}
              className="h-9 w-9 flex items-center justify-center bg-card text-secondary rounded-xl border border-border hover:text-primary hover:bg-element-hover transition-all active:scale-90 disabled:opacity-50 shadow-sm"
              title={t('header.refresh')}
            >
              <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
            </button>
            <button
              onClick={() => setIsModalOpen(true)}
              disabled={!selectionCanWrite}
              aria-label={t('header.addTrade')}
              className="h-9 px-2.5 sm:px-4 bg-primary text-on-primary text-[13px] font-bold rounded-xl hover:bg-primary-hover transition-all active:scale-95 shadow-sm flex items-center space-x-0 sm:space-x-2"
            >
              <Plus className="w-4 h-4" />
              <span className="hidden sm:inline-block">{t('header.addTrade')}</span>
            </button>
          </div>
        </div>

        {/* Pending Dividends Notification Banner */}
        {pendingDividendCount > 0 && !isLocalPortfolio && (
          <div className="mb-8 animate-in fade-in slide-in-from-top-4 duration-700 ease-out">
            <div 
              onClick={() => {
                if (!isLocalPortfolio) {
                  setIsDividendModalOpen(true);
                }
              }}
              className="group relative overflow-hidden bg-card/70 backdrop-blur-xl border border-border/50 rounded-3xl p-4 sm:p-5 flex items-center justify-between transition-all shadow-[0_8px_32px_rgba(0,0,0,0.06)] dark:shadow-[0_8px_32px_rgba(0,0,0,0.2)] cursor-pointer hover:scale-[1.01] active:scale-[0.98]"
            >
              {/* Subtle background glow */}
              <div className="absolute -left-10 -top-10 w-32 h-32 bg-primary/5 rounded-full blur-3xl opacity-0 group-hover:opacity-100 transition-opacity duration-500" />
              
              <div className="flex items-center space-x-4 relative z-10">
                <div className="w-12 h-12 rounded-2xl bg-primary flex items-center justify-center text-on-primary shadow-lg shadow-primary/20 group-hover:rotate-6 transition-transform duration-500">
                  <Bell className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-[15px] font-bold text-primary tracking-tight leading-tight mb-0.5">{t('pendingDividends.title')}</h3>
                  <p className="text-[13px] text-secondary font-medium opacity-80">
                    {t('pendingDividends.description', { count: pendingDividendCount })}
                  </p>
                </div>
              </div>
              
              <div className="flex items-center space-x-3 relative z-10">
                <div className="hidden sm:flex px-4 py-1.5 bg-element text-primary text-[12px] font-bold rounded-full transition-colors group-hover:bg-element-hover">
                  {t('pendingDividends.reviewNow')}
                </div>
                <div className="w-8 h-8 rounded-full flex items-center justify-center text-secondary group-hover:translate-x-1 transition-transform">
                  <ChevronRight className="w-5 h-5" />
                </div>
              </div>
            </div>
          </div>
        ) }

        {!report ? (
          /* 空状态面板 */
          <div className="flex flex-col items-center justify-center py-20 bg-card rounded-2xl border border-border shadow-sm relative w-full my-4">
            <div className="w-16 h-16 bg-element rounded-full flex items-center justify-center mb-6">
              <Wallet className="w-8 h-8 text-secondary" />
            </div>
            <h2 className="text-2xl font-bold text-primary tracking-tight mb-2">{t('empty.title')}</h2>
            <p className="text-sm text-secondary mb-8 max-w-[280px] text-center">
              {t('empty.description')}
            </p>
            <button
              onClick={() => setIsModalOpen(true)}
              disabled={!selectionCanWrite}
              className="px-8 py-3 bg-primary text-on-primary text-sm font-semibold rounded-full hover:bg-primary-hover transition-all shadow-sm flex items-center space-x-2"
            >
              <Plus className="w-4 h-4" />
              <span>{t('empty.cta')}</span>
            </button>
            <p className="text-xs text-secondary mt-6 font-medium">{isLocalPortfolio ? t('empty.localHint') : t('empty.accountHint')}</p>
          </div>
        ) : (
          <DashboardReport report={report} source={source} currencies={sources.map(r => r.currency)}
            onCurrencyChange={setSelectedCurrency} portfolioIds={effectiveSelectedPortfolioIds.join(',')}
            transactionsHref={transactionsHref} guest={isGuest} colors={colors} />
        )}
      </main>

      <AddTransactionModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        portfolioName={activePortfolioName}
        portfolioId={activePortfolioId}
        storage={isGuest ? 'local' : 'cloud'}
        userId={user?.id}
      />

      {!isLocalPortfolio && (
        <DividendConfirmationModal
          isOpen={isDividendModalOpen}
          onClose={() => setIsDividendModalOpen(false)}
          portfolioIds={effectiveSelectedPortfolioIds}
          onConfirmed={(nextPendingCount) => {
            setPendingDividendCountOverride({
              portfolioId: pendingDividendKey,
              count: nextPendingCount,
            });
            void router.refresh();
          }}
        />
      )}
    </div>
  );
}
