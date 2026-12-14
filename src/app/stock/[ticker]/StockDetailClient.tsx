'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import {
  XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  AreaChart, Area, ReferenceLine,
} from 'recharts';
import {
  RefreshCw, TrendingUp, Plus, Newspaper, BarChart2, History, ChevronRight,
  Wallet, ArrowUpRight, ArrowDownRight, Globe, Search, User, Share2
} from 'lucide-react';
import GlobalSearch from '../../components/GlobalSearch';
import AddTransactionModal from '@/app/components/AddTransactionModal';
import ShareCardModal from '@/app/components/ShareCardModal';
import CachedAssetLogo from '@/app/components/CachedAssetLogo';
import Link from 'next/link';
import { useCurrency } from '@/lib/useCurrency';
import { usePreferences } from '@/lib/usePreferences';
import type { PersonalDataState, PersonalPositionPayload } from '@/lib/stock-personal-data';
import { toPortfolioSelectionHref } from '@/lib/portfolio-links';
import { parsePortfolioIdList } from '@/lib/portfolio-selection';

// ─── Types ───────────────────────────────────────────────────────────────────

interface Transaction {
  id: string;
  date: string;
  type: string;
  quantity: number;
  price: number;
  fee: number;
  portfolioName: string;
}

interface ChartPoint {
  date: string;
  price: number;
}

interface CustomXAxisTickProps {
  x?: number;
  y?: number;
  payload?: {
    value: string;
  };
  visibleTicksCount?: number;
  index?: number;
}

interface CompanyProfile {
  country: string;
  currency: string;
  exchange: string;
  ipo: string;
  logo: string;
  marketCapitalization: number;
  name: string;
  weburl: string;
  finnhubIndustry: string;
}

interface StockMetrics {
  week52High: number;
  week52Low: number;
  peRatio: number;
  eps: number;
  beta: number;
  dividendYield: number;
}

interface NewsArticle {
  id: number;
  headline: string;
  summary: string;
  source: string;
  datetime: number;
  url: string;
  image: string;
}

interface StockData {
  ticker: string;
  name: string;
  market: string;
  currentPrice: number;
  priceChange: number;
  priceChangePercent: number;
  dayHigh: number;
  dayLow: number;
  dayOpen: number;
  prevClose: number;
  lastUpdated: Date;
  personalDataState: PersonalDataState;
  totalQty: number;
  currentValue: number;
  costBasis: number;
  gains?: PersonalPositionPayload['gains'];
  totalReturn: number;
  totalReturnPercent: number;
  totalDividend: number;
  avgBuyPrice: number;
  totalFees: number;
  chartData: ChartPoint[];
  transactions: Transaction[];
  requestedPortfolioId: string;
  requestedPortfolioIds?: string;
  portfolioId: string;
  portfolioName: string;
  profile: CompanyProfile | null;
  metrics: StockMetrics | null;
  userDisplayName: string;
  userInitial: string;
}

type PersonalPositionState = Pick<
  StockData,
  'personalDataState'
  | 'totalQty'
  | 'currentValue'
  | 'costBasis'
  | 'gains'
  | 'totalReturn'
  | 'totalReturnPercent'
  | 'totalDividend'
  | 'avgBuyPrice'
  | 'totalFees'
  | 'transactions'
  | 'portfolioId'
  | 'portfolioName'
>

// ─── Helper Components ────────────────────────────────────────────────────────

function StatRow({ label, value, highlight, subValue }: { label: string; value: string; highlight?: 'green' | 'red'; subValue?: string }) {
  return (
    <div className="flex justify-between items-center py-3 border-b border-border last:border-0 hover:bg-element/50 px-1 transition-colors rounded-md group">
      <span className="text-[13px] text-secondary font-semibold uppercase tracking-wider">{label}</span>
      <div className="text-right">
        <div className={`text-[15px] font-bold tracking-tight ${
          highlight === 'green' ? 'text-emerald-600' :
          highlight === 'red' ? 'text-rose-500' :
          'text-primary'
        }`}>{value}</div>
        {subValue && <div className="text-[11px] text-secondary font-medium">{subValue}</div>}
      </div>
    </div>
  );
}

function NewsCard({ article }: { article: NewsArticle }) {
  return (
    <a
      href={article.url}
      target="_blank"
      rel="noopener noreferrer"
      className="flex gap-4 p-4 hover:bg-element transition-all border-b border-border last:border-0 group"
    >
      {article.image ? (
        <div className="flex-shrink-0 w-24 h-16 rounded-xl overflow-hidden bg-element-hover border border-border">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={article.image}
            alt=""
            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
            onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
          />
        </div>
      ) : (
        <div className="flex-shrink-0 w-24 h-16 rounded-xl bg-element border border-border flex items-center justify-center">
          <Newspaper className="w-5 h-5 text-secondary" />
        </div>
      )}
      <div className="flex-1 min-w-0">
        <h4 className="font-bold text-primary text-[14px] leading-tight line-clamp-2 mb-1 group-hover:underline underline-offset-2">
          {article.headline}
        </h4>
        <div className="flex items-center gap-2 text-[11px] text-secondary font-semibold uppercase tracking-wider">
          <span>{article.source}</span>
          <span>·</span>
          <span>{new Date(article.datetime * 1000).toLocaleDateString()}</span>
        </div>
      </div>
    </a>
  );
}

const ChartTooltip = ({ active, payload, label, fmt }: {
  active?: boolean;
  payload?: Array<{ value: number }>;
  label?: string;
  fmt?: (n: number) => string;
}) => {
  if (!active || !payload || !payload.length) return null;
  const display = fmt ? fmt(Number(payload[0].value)) : `$${Number(payload[0].value).toFixed(2)}`;
  return (
    <div className="bg-primary/90 backdrop-blur-md border border-white/10 rounded-xl shadow-2xl px-3 py-2 text-sm">
      <p className="text-secondary text-[10px] font-bold uppercase tracking-wider mb-0.5">{label}</p>
      <p className="font-bold text-on-primary text-[15px] tracking-tight tabular-nums">{display}</p>
    </div>
  );
};

// ─── Constants ────────────────────────────────────────────────────────────────

const CustomXAxisTick = ({ x, y, payload, visibleTicksCount, index }: CustomXAxisTickProps) => {
  if (
    typeof x !== 'number'
    || typeof y !== 'number'
    || !payload
    || typeof visibleTicksCount !== 'number'
    || typeof index !== 'number'
  ) {
    return null;
  }
  
  // Custom format the date
  let dateText = payload.value;
  if (dateText && dateText !== 'Today') {
    const d = new Date(dateText);
    if (!isNaN(d.getTime())) {
      dateText = d.toLocaleDateString('en-US', { month: 'short', year: '2-digit' });
    }
  }

  // Determine text alignment based on position
  let textAnchor: 'start' | 'middle' | 'end' = 'middle';
  
  // If it's the very first tick rendered, align it to the start (left)
  if (index === 0) {
    textAnchor = 'start';
  } 
  // If it's the very last tick rendered, align it to the end (right)
  else if (index === visibleTicksCount - 1) {
    textAnchor = 'end';
  }

  return (
    <g transform={`translate(${x},${y})`}>
      <text
        x={0}
        y={0}
        dy={15}
        dx={0}
        textAnchor={textAnchor}
        fill="#94a3b8"
        fontSize={10}
        fontWeight={600}
      >
        {dateText}
      </text>
    </g>
  );
};

// ─── Main Component ───────────────────────────────────────────────────────────

export default function StockDetailClient({ stockData, userId }: { stockData: StockData; userId?: string }) {
  const dashboard = useTranslations('dashboard');
  const router = useRouter();
  const { fmt, symbol, convert } = useCurrency();
  const { colors } = usePreferences();
  const [activeTab, setActiveTab] = useState('summary');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isRateLimited, setIsRateLimited] = useState(false);
  const [isAddTradeOpen, setIsAddTradeOpen] = useState(false);
  const [isShareModalOpen, setIsShareModalOpen] = useState(false);
  const [chartData, setChartData] = useState<ChartPoint[]>(stockData.chartData);
  const isChartLoading = false;
  const [news, setNews] = useState<NewsArticle[]>([]);
  const [isNewsLoading, setIsNewsLoading] = useState(false);
  const [newsLoaded, setNewsLoaded] = useState(false);
  const [showMobileSearch, setShowMobileSearch] = useState(false);
  const hasSynced = useRef(false);
  const hasRequestedPersonalData = useRef(false);


  const {
    ticker, name, market,
    currentPrice, priceChange, priceChangePercent,
    dayHigh, dayLow, dayOpen, prevClose, lastUpdated,
    requestedPortfolioId,
    requestedPortfolioIds = '',
    profile, metrics,
    userDisplayName, userInitial
  } = stockData;
  const parsedRequestedPortfolioIds = parsePortfolioIdList(requestedPortfolioIds);
  const selectedPortfolioIds = parsedRequestedPortfolioIds.length > 0
    ? parsedRequestedPortfolioIds
    : (requestedPortfolioId ? [requestedPortfolioId] : []);
  const appHref = selectedPortfolioIds.length > 0 ? toPortfolioSelectionHref('/app', selectedPortfolioIds) : '/app';
  const transactionsHref = selectedPortfolioIds.length > 0 ? toPortfolioSelectionHref('/transactions', selectedPortfolioIds) : '/transactions';

  const [personalPosition, setPersonalPosition] = useState<PersonalPositionState>(() => ({
    personalDataState: stockData.personalDataState,
    totalQty: stockData.totalQty,
    currentValue: stockData.currentValue,
    costBasis: stockData.costBasis,
    totalReturn: stockData.totalReturn,
    totalReturnPercent: stockData.totalReturnPercent,
    totalDividend: stockData.totalDividend,
    avgBuyPrice: stockData.avgBuyPrice,
    totalFees: stockData.totalFees,
    transactions: stockData.transactions,
    portfolioId: stockData.portfolioId,
    portfolioName: stockData.portfolioName,
  }));

  const lastUpdatedMs = lastUpdated instanceof Date ? lastUpdated.getTime() : Number(lastUpdated);

  useEffect(() => {
    setPersonalPosition({
      personalDataState: stockData.personalDataState,
      totalQty: stockData.totalQty,
      currentValue: stockData.currentValue,
      costBasis: stockData.costBasis,
      totalReturn: stockData.totalReturn,
      totalReturnPercent: stockData.totalReturnPercent,
      totalDividend: stockData.totalDividend,
      avgBuyPrice: stockData.avgBuyPrice,
      totalFees: stockData.totalFees,
      transactions: stockData.transactions,
      portfolioId: stockData.portfolioId,
      portfolioName: stockData.portfolioName,
    });
    hasRequestedPersonalData.current = false;
  }, [stockData]);

  useEffect(() => {
    if (personalPosition.personalDataState !== 'loading' || hasRequestedPersonalData.current) {
      return;
    }

    hasRequestedPersonalData.current = true;
    const controller = new AbortController();

    const fetchPersonalPosition = async () => {
      try {
        const params = new URLSearchParams();
        if (requestedPortfolioIds) {
          params.set('pids', requestedPortfolioIds);
        } else if (requestedPortfolioId) {
          params.set('pid', requestedPortfolioId);
        }
        const query = params.toString();
        const response = await fetch(`/api/assets/${encodeURIComponent(ticker)}/position${query ? `?${query}` : ''}`, {
          signal: controller.signal,
        });

        if (!response.ok) {
          throw new Error('Failed to load personal stock position');
        }

        const data = await response.json() as PersonalPositionState;
        setPersonalPosition(data);
      } catch (error) {
        if ((error as Error).name === 'AbortError') {
          return;
        }
        setPersonalPosition((current) => ({
          ...current,
          personalDataState: 'unavailable',
          portfolioId: current.portfolioId,
          portfolioName: current.portfolioName,
        }));
      }
    };

    void fetchPersonalPosition();

    return () => {
      controller.abort();
      hasRequestedPersonalData.current = false;
    };
  }, [personalPosition.personalDataState, requestedPortfolioId, requestedPortfolioIds, ticker]);

  const {
    totalQty,
    currentValue,
    costBasis,
    gains,
    avgBuyPrice,
    totalFees,
    transactions,
    portfolioId,
    portfolioName,
  } = personalPosition;

  const isUp = priceChange >= 0;
  const gain = gains?.total;
  const isProfit = gain != null && gain >= 0;
  const gainVsBuys = gain != null && gains && gains.buyCost > 0 ? gain / gains.buyCost * 100 : null;
  const positionMoney = (amount?: number | null) => !gains || amount == null ? '—' :
    amount.toLocaleString('en-US', { style: 'currency', currency: gains.currency, minimumFractionDigits: 2 });
  const upColor = isUp ? colors.gain : colors.loss;

  const fetchNews = useCallback(async () => {
    if (newsLoaded) return;
    setIsNewsLoading(true);
    try {
      const to = new Date().toISOString().split('T')[0];
      const from = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
      const res = await fetch(`/api/stock/news?symbol=${ticker}&from=${from}&to=${to}`);
      const data = await res.json();
      if (Array.isArray(data)) {
        setNews(data.filter((a: NewsArticle) => a.headline).slice(0, 10));
        setNewsLoaded(true);
      }
    } catch (e) {
      console.warn('News fetch error:', e);
    } finally {
      setIsNewsLoading(false);
    }
  }, [ticker, newsLoaded]);

  useEffect(() => {
    setChartData(stockData.chartData);
  }, [stockData.chartData]);

  useEffect(() => { if (activeTab === 'news') fetchNews(); }, [activeTab, fetchNews]);

  // Background Sync Effect (Stale-While-Revalidate)
  useEffect(() => {
    if (hasSynced.current) return;

    const checkAndSyncData = async () => {
      if (!lastUpdatedMs) return;

      const diffMinutes = (Date.now() - lastUpdatedMs) / (1000 * 60);

      // If data is older than 60 minutes, sync silently
      if (diffMinutes > 60) {
        hasSynced.current = true;
        try {
          console.log('Data is stale. Syncing silently in background...');
          const res = await fetch(`/api/assets/${ticker}/sync`, { method: 'POST' });
          if (res.headers.get('X-RateLimit-Exhausted') === 'true' || res.status === 429) {
            setIsRateLimited(true);
          }
          if (res.ok) {
            router.refresh();
          }
        } catch (error) {
          hasSynced.current = false;
          console.error('Background sync failed:', error);
        }
      }
    };

    checkAndSyncData();
  }, [lastUpdatedMs, ticker, router]);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      const res = await fetch(`/api/assets/${ticker}/sync`, { method: 'POST' });
      if (res.headers.get('X-RateLimit-Exhausted') === 'true' || res.status === 429) {
        setIsRateLimited(true);
      }
      router.refresh();
    } catch (e) {
      console.error(e);
    }
    setTimeout(() => setIsRefreshing(false), 500);
  };

  const prices = chartData.map((d) => d.price);
  const chartMin = prices.length ? Math.min(...prices) * 0.98 : 0;
  const chartMax = prices.length ? Math.max(...prices) * 1.02 : 100;

  return (
    <div className="min-h-screen bg-page text-primary font-sans antialiased">
      
      {/* 顶部导航栏 - 同步首页 */}
      <header className="bg-card/70 backdrop-blur-xl border-b border-border px-4 sm:px-6 h-[56px] flex items-center justify-between sticky top-0 z-50">
        <div className="flex items-center space-x-8">
          <Link href="/" className="flex items-center space-x-2 text-primary font-bold text-[17px] tracking-tight">
            <div className="bg-primary text-on-primary p-1 rounded-md">
              <TrendingUp className="w-4 h-4" />
            </div>
            <span>Folio</span>
          </Link>
          <nav className="hidden md:flex space-x-7 text-[14px] font-semibold text-secondary">
            <Link href={appHref} className="hover:text-primary transition-colors py-[16px]">{dashboard('nav.investments')}</Link>
            <Link href={transactionsHref} className="hover:text-primary transition-colors py-[16px]">{dashboard('nav.transactions')}</Link>
          </nav>
        </div>
        <div className="flex items-center space-x-5">
          <div className="hidden sm:block">
            <GlobalSearch />
          </div>
          <div className="flex items-center space-x-2.5">
            {/* Mobile Search Trigger */}
            <button 
              onClick={() => setShowMobileSearch(true)}
              className="sm:hidden w-7 h-7 rounded-full bg-element-hover border border-border flex items-center justify-center text-secondary active:bg-gray-200 transition-colors shadow-sm"
              title={dashboard('header.search')}
            >
              <Search className="w-3.5 h-3.5" />
            </button>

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
                    {userDisplayName}
                  </span>
                </>
              ) : (
                <>
                  <div className="w-7 h-7 rounded-full bg-element-hover border border-border flex items-center justify-center text-secondary group-hover:bg-gray-200 transition-colors shadow-sm shrink-0">
                    <User className="w-3.5 h-3.5" />
                  </div>
                  <span className="text-[13px] font-bold text-secondary group-hover:text-primary transition-colors hidden sm:block">{dashboard('account.guest')}</span>
                </>
              )}
            </Link>          </div>
        </div>
      </header>

      {/* Mobile Search Overlay */}
      {showMobileSearch && (
        <GlobalSearch isMobileOnly onClose={() => setShowMobileSearch(false)} />
      )}

      <main className="max-w-[1400px] w-full mx-auto px-4 sm:px-6 py-4 sm:py-6">
        
        {/* Header: Logo, Name, Price & Actions */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between mb-6 sm:mb-8 gap-6 sm:gap-6">
          <div className="flex items-start sm:items-center gap-4 sm:gap-5">
            <div className="w-12 h-12 sm:w-16 sm:h-16 rounded-full bg-card border border-border shadow-sm flex items-center justify-center overflow-hidden flex-shrink-0 mt-1 sm:mt-0">
              <CachedAssetLogo
                ticker={ticker}
                logoUrl={profile?.logo}
                size={64}
                loading="eager"
                fallbackClassName="font-bold text-xl sm:text-2xl text-gray-800"
              />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1 sm:gap-2 text-secondary text-[11px] sm:text-[13px] font-bold uppercase tracking-widest mb-1 truncate">
                <Link href={appHref} className="hover:text-primary shrink-0">Dashboard</Link>
                <ChevronRight className="w-3 h-3 shrink-0" />
                <span className="truncate">{market}</span>
              </div>
              <h1 className="text-[24px] sm:text-[32px] font-bold text-primary tracking-tight leading-none flex flex-wrap items-baseline gap-2 sm:gap-3">
                <span>{ticker}</span>
                <span className="text-secondary font-light hidden sm:inline-block">|</span>
                <span className="text-[16px] sm:text-[20px] text-secondary font-medium truncate w-full sm:w-auto mt-1 sm:mt-0">{name}</span>
              </h1>
            </div>
          </div>

          <div className="flex items-center justify-between sm:justify-end gap-4 sm:gap-8 w-full sm:w-auto bg-card sm:bg-transparent p-4 sm:p-0 rounded-2xl sm:rounded-none border sm:border-none border-border shadow-sm sm:shadow-none">
            <div className="text-left sm:text-right">
              <div className="flex items-center justify-start sm:justify-end gap-2 sm:gap-3">
                <span className="text-[28px] sm:text-[36px] font-bold text-primary tracking-tighter tabular-nums leading-none">{fmt(currentPrice)}</span>
                <button onClick={handleRefresh} className="p-1 sm:p-1.5 text-secondary hover:text-primary transition-colors rounded-lg border border-border hover:border-border">
                  <RefreshCw className={`w-3.5 h-3.5 sm:w-4 sm:h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
                </button>
              </div>
              <div className={`flex items-center justify-start sm:justify-end gap-1.5 mt-1 font-bold ${upColor.tailwind.text}`}>
                {isUp ? <ArrowUpRight className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> : <ArrowDownRight className="w-3.5 h-3.5 sm:w-4 sm:h-4" />}
                <span className="text-[15px] sm:text-[17px] tracking-tight tabular-nums">{fmt(Math.abs(priceChange))} ({priceChangePercent.toFixed(2)}%)</span>
              </div>
            </div>
            <div className="h-10 w-px bg-element-hover hidden sm:block"></div>
            <div className="flex items-center shrink-0 gap-3">
              <button 
                disabled={gainVsBuys == null} onClick={() => setIsShareModalOpen(true)}
                className="p-3 sm:p-2.5 bg-element-hover text-secondary rounded-xl hover:bg-gray-200 transition-all flex items-center justify-center shadow-sm"
                title="Share position"
              >
                <Share2 className="w-4 h-4" />
              </button>
              <button onClick={() => setIsAddTradeOpen(true)} disabled={selectedPortfolioIds.length !== 1} className="px-4 py-3 sm:px-5 sm:py-2 bg-primary text-on-primary text-[13px] sm:text-[14px] font-bold rounded-xl hover:bg-primary-hover transition-all shadow-md flex items-center gap-1.5 disabled:opacity-50">
                <Plus className="w-4 h-4" /> <span className="hidden sm:inline-block">Add Trade</span><span className="sm:hidden">Trade</span>
              </button>
            </div>
          </div>
        </div>

        {/* Grid Layout: Main info & Sidebar */}
        <div className="grid grid-cols-12 gap-6">
          
          {/* Main Content Area */}
          <div className="col-span-12 lg:col-span-9 space-y-6">
            
            {/* Chart Section */}
            <div className="bg-card rounded-[24px] sm:rounded-[32px] border border-border shadow-sm p-4 sm:p-8 pb-4 relative overflow-hidden group/chart">
              <div className="flex justify-between items-center mb-6 sm:mb-10">
                <div>
                  <h3 className="text-[15px] sm:text-[16px] font-bold text-primary tracking-tight flex items-center gap-2">
                    Performance
                    <span className="text-[10px] font-bold text-secondary px-2 py-0.5 bg-element rounded-full border border-border uppercase tracking-widest hidden sm:inline-block">12 Months</span>
                  </h3>
                </div>
              </div>
              
              <div className="h-[280px] sm:h-[340px] w-full relative">
                {isChartLoading && (
                  <div className="absolute inset-0 flex items-center justify-center bg-card/40 backdrop-blur-[2px] z-20 transition-all duration-500">
                    <div className="flex flex-col items-center gap-3">
                      <RefreshCw className="w-6 h-6 animate-spin text-primary/20" />
                      <span className="text-[10px] font-bold text-secondary uppercase tracking-widest">Updating Market Data</span>
                    </div>
                  </div>
                )}
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartData} margin={{ top: 10, right: 0, left: 0, bottom: 0 }}>
                    <defs>
                      <linearGradient id="colorPrice" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor={upColor.hex} stopOpacity={0.12}/>
                        <stop offset="95%" stopColor={upColor.hex} stopOpacity={0}/>
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="0" vertical={false} stroke="var(--border-subtle)" strokeWidth={1} />
                    <XAxis
                      dataKey="date"
                      axisLine={false}
                      tickLine={false}
                      tick={<CustomXAxisTick />}
                      interval="equidistantPreserveStart"
                      minTickGap={20}
                    />
                    <YAxis 
                      hide={true}
                      domain={[chartMin * 0.98, chartMax * 1.02]} 
                    />
                    <Tooltip
                      content={<ChartTooltip fmt={fmt} />}
                      cursor={{ stroke: 'var(--border-subtle)', strokeWidth: 1.5 }}
                    />
                    <Area
                      type="monotone"
                      dataKey="price"
                      stroke={upColor.hex}
                      strokeWidth={3}
                      fill="url(#colorPrice)"
                      dot={false}
                      activeDot={{ r: 5, strokeWidth: 0, fill: upColor.hex }}
                      animationDuration={1500}
                    />
                    {avgBuyPrice > 0 && avgBuyPrice >= chartMin * 0.9 && avgBuyPrice <= chartMax * 1.1 && (
                      <ReferenceLine 
                        y={avgBuyPrice} 
                        stroke="var(--text-primary)" 
                        strokeDasharray="6 6" 
                        strokeWidth={1} 
                        strokeOpacity={0.15}
                        label={{ 
                          value: `AVG ${positionMoney(avgBuyPrice)}`,
                          fill: '#94a3b8', 
                          fontSize: 9, 
                          fontWeight: 700, 
                          position: 'insideBottomRight',
                          offset: 10
                        }} 
                      />
                    )}
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Content Tabs */}
            <div className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden">
              <div className="flex border-b border-border px-2 overflow-x-auto no-scrollbar">
                {[
                  { id: 'summary', label: 'Overview', icon: BarChart2 },
                  { id: 'news', label: 'News Feed', icon: Newspaper },
                  { id: 'trades', label: 'Transaction Log', icon: History },
                ].map((tab) => (
                  <button key={tab.id} onClick={() => setActiveTab(tab.id)} className={`flex items-center gap-2 px-4 sm:px-6 py-4 text-[12px] sm:text-[13px] font-bold uppercase tracking-widest transition-colors border-b-2 whitespace-nowrap shrink-0 ${activeTab === tab.id ? 'border-primary text-primary' : 'border-transparent text-secondary hover:text-primary'}`}>
                    <tab.icon className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> {tab.label}
                  </button>
                ))}
              </div>

              <div className="p-0">
                {activeTab === 'summary' && (
                  <div className="p-4 sm:p-6">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-12 gap-y-6 sm:gap-y-2">
                      <div className="space-y-1">
                        <h4 className="text-[11px] font-bold text-secondary uppercase tracking-widest mb-4">Market Metrics</h4>
                        <StatRow label="Open" value={dayOpen > 0 ? fmt(dayOpen) : '--'} />
                        <StatRow label="Prev Close" value={prevClose > 0 ? fmt(prevClose) : '--'} />
                        <StatRow label="Day Range" value={dayLow > 0 && dayHigh > 0 ? `${fmt(dayLow)} – ${fmt(dayHigh)}` : '--'} />
                        <StatRow label="52W Range" value={metrics && metrics.week52Low > 0 && metrics.week52High > 0 ? `${fmt(metrics.week52Low)} – ${fmt(metrics.week52High)}` : '--'} />
                      </div>
                      <div className="space-y-1">
                        <h4 className="text-[11px] font-bold text-secondary uppercase tracking-widest mb-4">Key Statistics</h4>
                        <StatRow label="P/E Ratio" value={metrics && metrics.peRatio > 0 ? metrics.peRatio.toFixed(2) : '--'} />
                        <StatRow label="EPS (TTM)" value={metrics && metrics.eps !== 0 ? metrics.eps.toFixed(2) : '--'} />
                        <StatRow label="Dividend Yield" value={metrics && metrics.dividendYield > 0 ? `${metrics.dividendYield.toFixed(2)}%` : '--'} />
                        <StatRow label="Beta" value={metrics && metrics.beta > 0 ? metrics.beta.toFixed(2) : '--'} />
                        <StatRow label="Market Cap" value={profile?.marketCapitalization && profile.marketCapitalization > 0 ? `${symbol}${(convert(profile.marketCapitalization) / 1000).toFixed(2)}B` : '--'} />
                      </div>
                    </div>
                    {profile && (
                      <div className="mt-8 pt-6 border-t border-border">
                        <h4 className="text-[11px] font-bold text-secondary uppercase tracking-widest mb-4">Company Profile</h4>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-12 gap-y-2">
                          <StatRow label="Industry" value={profile.finnhubIndustry || '--'} />
                          <StatRow label="Exchange" value={profile.exchange || '--'} />
                          <StatRow label="Country" value={profile.country || '--'} />
                          <StatRow label="IPO Date" value={profile.ipo || '--'} />
                        </div>
                        <div className="mt-4 flex items-center gap-4">
                          {profile.weburl && (
                            <a href={profile.weburl} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 text-[12px] font-bold text-primary hover:underline underline-offset-4">
                              <Globe className="w-3.5 h-3.5" /> Official Website
                            </a>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {activeTab === 'news' && (
                  <div className="divide-y divide-border">
                    {isNewsLoading ? <div className="py-20 text-center"><RefreshCw className="w-6 h-6 animate-spin mx-auto text-gray-200" /></div> : news.map(a => <NewsCard key={a.id} article={a} />)}
                  </div>
                )}

                {activeTab === 'trades' && (
                  <div className="overflow-x-auto no-scrollbar">
                    <table className="w-full text-left min-w-[500px]">
                      <thead className="bg-element/50 text-[10px] font-bold text-secondary uppercase tracking-widest">
                        <tr>
                          <th className="px-4 sm:px-6 py-3">Date</th>
                          <th className="px-4 sm:px-6 py-3">Type</th>
                          <th className="px-4 sm:px-6 py-3 text-right">Shares</th>
                          <th className="px-4 sm:px-6 py-3 text-right">Price</th>
                          <th className="px-4 sm:px-6 py-3 text-right">Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border text-[13px]">
                        {transactions.map(tx => (
                          <tr key={tx.id} className="hover:bg-element/50">
                            <td className="px-4 sm:px-6 py-4 font-semibold">{new Date(tx.date).toLocaleDateString()}</td>
                            <td className="px-4 sm:px-6 py-4">
                              <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                                tx.type === 'BUY' ? `bg-${colors.gain.tw}-50 text-${colors.gain.tw}-700` : 
                                tx.type === 'SELL' ? `bg-${colors.loss.tw}-50 text-${colors.loss.tw}-700` :
                                'bg-indigo-50 text-indigo-700'
                              }`}>{tx.type}</span>
                            </td>
                            <td className="px-4 sm:px-6 py-4 text-right font-medium tabular-nums">
                              {tx.type === 'DIVIDEND' ? '--' : tx.quantity.toLocaleString()}
                            </td>
                            <td className="px-4 sm:px-6 py-4 text-right font-medium tabular-nums">
                              {tx.type === 'DIVIDEND' ? '--' : fmt(tx.price)}
                            </td>
                            <td className="px-4 sm:px-6 py-4 text-right font-bold tabular-nums">
                              {fmt(tx.type === 'DIVIDEND' ? tx.price : tx.price * tx.quantity)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Sidebar Area */}
          <div className="col-span-12 lg:col-span-3 space-y-6">
            
            {/* Position Summary Card */}
            <div className="bg-card rounded-2xl p-6 border border-border shadow-[0_4px_20px_rgba(0,0,0,0.03)] relative overflow-hidden group">
              <div className="absolute top-0 right-0 p-4 opacity-5 group-hover:scale-110 transition-transform">
                <Wallet className="w-16 h-16 text-primary" />
              </div>
              <p className="text-[11px] font-bold text-secondary uppercase tracking-widest mb-1">Your Position</p>
              <div className="text-[32px] font-bold tracking-tight mb-5 tabular-nums text-primary">
                {positionMoney(gain == null ? null : currentValue)}
              </div>
              
              <div className="space-y-3">
                <div className="flex justify-between items-center text-[13px] bg-element/80 p-2.5 rounded-lg border border-border/50">
                  <span className="text-secondary font-semibold">Total Shares</span>
                  <span className="font-bold text-primary tabular-nums">{gains ? totalQty.toLocaleString() : '—'}</span>
                </div>
                <div className="flex justify-between items-center text-[13px] bg-element/80 p-2.5 rounded-lg border border-border/50">
                  <span className="text-secondary font-semibold">Avg. Cost</span>
                  <span className="font-bold text-primary tabular-nums">{positionMoney(totalQty > 0 ? avgBuyPrice : null)}</span>
                </div>
                
                {gain == null ? (
                  <p className="text-secondary text-sm">{personalPosition.personalDataState === 'loading' ? 'Loading…'
                    : personalPosition.personalDataState === 'unavailable' ? 'Check your trades and currencies.'
                    : gains ? 'Quote unavailable' : 'No position'}</p>
                ) : <div className={`mt-2 p-3 rounded-xl border transition-colors ${
                  isProfit 
                    ? `bg-emerald-500/10 border-emerald-500/20` 
                    : `bg-rose-500/10 border-rose-500/20`
                }`}>
                  <div className="flex justify-between items-center">
                    <span className={`text-[12px] font-bold uppercase tracking-wider ${isProfit ? 'text-emerald-600 dark:text-emerald-500' : 'text-rose-600 dark:text-rose-500'}`}>
                      Total Gain
                    </span>
                    <div className="text-right">
                      <div className={`text-[16px] font-bold tracking-tight tabular-nums ${isProfit ? 'text-emerald-600 dark:text-emerald-500' : 'text-rose-600 dark:text-rose-500'}`}>
                        {isProfit ? '+' : ''}{positionMoney(gain)}
                      </div>
                      <div className={`text-[11px] font-bold ${isProfit ? 'text-emerald-600/80 dark:text-emerald-400/80' : 'text-rose-600/80 dark:text-rose-400/80'}`}>
                        {gainVsBuys != null && `Gain vs buys: ${isProfit ? '+' : ''}${gainVsBuys.toFixed(2)}%`}
                      </div>
                    </div>
                  </div>
                </div>}
              </div>
            </div>

            {/* Secondary Stats */}
            <div className="bg-card rounded-2xl border border-border shadow-sm p-6 space-y-4">
              <h4 className="text-[11px] font-bold text-secondary uppercase tracking-widest">Investment Details</h4>
              <StatRow label="Cost Basis" value={positionMoney(costBasis)} />
              <StatRow label="Brokerage" value={positionMoney(totalFees)} />
              <StatRow label="Realized" value={positionMoney(gains?.realized)} />
              <StatRow label="Unrealized" value={positionMoney(gains?.unrealized)} />
              <StatRow label="Net dividends" value={positionMoney(gains?.netDividend)} />
              {metrics && <StatRow label="Dividend Yield" value={`${metrics.dividendYield.toFixed(2)}%`} />}
            </div>

            {/* Market Status Bar */}
            <div className="bg-element-hover/50 rounded-2xl p-5 border border-border text-center">
              <div className="flex items-center justify-center gap-2 text-[11px] font-bold uppercase tracking-widest">
                <div className={`w-1.5 h-1.5 rounded-full ${isRateLimited ? 'bg-rose-500' : 'bg-emerald-500 animate-pulse'}`}></div>
                <span className={isRateLimited ? 'text-rose-500' : 'text-secondary'}>
                  {isRateLimited ? 'API Limit Reached' : 'Market Data Live'}
                </span>
              </div>
              <p className="text-[10px] text-secondary font-medium mt-1">Last synced {new Date(lastUpdated).toLocaleTimeString()}</p>
            </div>

          </div>
        </div>
      </main>

      {portfolioId && selectedPortfolioIds.length === 1 && (
        <AddTransactionModal
          isOpen={isAddTradeOpen}
          onClose={() => setIsAddTradeOpen(false)}
          portfolioName={portfolioName}
          portfolioId={portfolioId}
          storage="cloud"
          userId={userId}
          defaultTicker={ticker}
          defaultTickerName={name}
        />
      )}

      <ShareCardModal 
        isOpen={isShareModalOpen}
        onClose={() => setIsShareModalOpen(false)}
        stockData={{
          ticker,
          name,
          currentPrice,
          avgBuyPrice,
          totalReturn: gain ?? 0,
          totalReturnPercent: gainVsBuys ?? 0,
          logo: profile?.logo,
          currencySymbol: gains ? gains.currency + ' ' : symbol,
          chartData: chartData // Pass the real price history data
        }}
      />
    </div>
  );
}
