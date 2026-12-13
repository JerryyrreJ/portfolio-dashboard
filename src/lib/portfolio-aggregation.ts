import { normalizeSupportedCurrency } from '@/lib/currency';

export type CostBasisMethod = 'FIFO' | 'AVCO';

export interface AggregationAsset {
  ticker: string;
  name: string;
  currency: string;
  market?: string | null;
  logo?: string | null;
  lastPrice?: number | null;
}

export interface AggregationTransaction {
  portfolioId: string;
  date: Date | string;
  type: 'BUY' | 'SELL' | 'DIVIDEND';
  quantity: number;
  price: number;
  fee: number;
  currency: string;
  asset: AggregationAsset;
}

export type Position = {
  ticker: string;
  name: string;
  market: string;
  logo?: string | null;
  qty: number;
  totalCost: number;
  realizedGain: number;
  dividendIncome: number;
  fees: number;
  price: number | null;
  quoteSource: 'cached' | 'batch' | null;
  value: number | null;
  capGain: number | null;
  return: number | null;
  totalGain: number | null;
};

export type ReportIssue = {
  ticker: string;
  reason: 'currency' | 'oversold' | 'invalid';
};

export type CurrencyReport = {
  currency: string;
  start: string;
  through: string;
  count: number;
  methods: CostBasisMethod[];
  issues: ReportIssue[];
  // Includes closed positions and stand-alone dividends.
  positions: Position[];
  summary: ReturnType<typeof summarize>;
};

type Options = {
  livePrices?: Record<string, number>;
  getCostBasisMethodForPortfolio?: (portfolioId: string) => CostBasisMethod;
};

type Basis = Pick<Position, 'qty' | 'totalCost' | 'realizedGain' | 'dividendIncome' | 'fees'>;
type Lot = { qty: number; unitCost: number };
type Balance = Basis & { asset: AggregationAsset; lots: Lot[] };

export function parseCostBasisMethod(preferences?: string | null): CostBasisMethod {
  if (!preferences) return 'FIFO';

  try {
    const parsed = JSON.parse(preferences) as { costBasisMethod?: string };
    return parsed.costBasisMethod === 'AVCO' ? 'AVCO' : 'FIFO';
  } catch {
    return 'FIFO';
  }
}

// A legacy KRW record can be reported in won without enabling new imports or
// adding a speculative rate to the app-wide exchange-rate table.
export function reportCurrency(code: string) {
  return code?.trim().toUpperCase() === 'KRW' ? 'KRW' : normalizeSupportedCurrency(code);
}

function zeroBasis(): Basis {
  return { qty: 0, totalCost: 0, realizedGain: 0, dividendIncome: 0, fees: 0 };
}

function hasPrice(price: number | null | undefined): price is number {
  return price != null && Number.isFinite(price) && price > 0;
}

// A sale releases cost from the same portfolio only. Never price unowned shares at zero.
function sell(balance: Balance, tx: AggregationTransaction, method: CostBasisMethod) {
  const tolerance = Number.EPSILON * 16 * Math.max(balance.qty, tx.quantity);
  if (tx.quantity > balance.qty + tolerance) return false;
  const closes = Math.abs(balance.qty - tx.quantity) <= tolerance;
  let released = balance.totalCost;
  if (closes) {
    balance.lots = [];
  } else if (method === 'AVCO') {
    released = balance.totalCost * (tx.quantity / balance.qty);
  } else {
    released = 0;
    let remaining = tx.quantity;
    while (remaining > 0 && balance.lots.length) {
      const lot = balance.lots[0];
      const consumed = Math.min(remaining, lot.qty);
      released += consumed * lot.unitCost;
      lot.qty -= consumed;
      remaining -= consumed;
      if (lot.qty <= 0) balance.lots.shift();
    }
  }
  balance.qty = closes ? 0 : balance.qty - tx.quantity;
  balance.totalCost = closes ? 0 : balance.totalCost - released;
  balance.realizedGain += tx.price * tx.quantity - tx.fee - released;
  return true;
}

function mark(position: Omit<Position, 'value' | 'capGain' | 'return' | 'totalGain'>): Position {
  const { qty, price, totalCost, realizedGain, dividendIncome } = position;
  const value = qty === 0 ? 0 : price == null ? null : price * qty;
  const capGain = value == null ? null : value - totalCost;
  return {
    ...position,
    value,
    capGain,
    return: capGain != null && totalCost > 0 ? (capGain / totalCost) * 100 : null,
    totalGain: capGain == null ? null : capGain + realizedGain + dividendIncome,
  };
}

function summarize(positions: Position[], issues: ReportIssue[]) {
  const sum = (key: keyof Basis) => positions.reduce((n, p) => n + p[key], 0);
  const valid = issues.length === 0;
  const priced = valid && positions.every(p => p.value != null);
  const cost = sum('totalCost');
  const totalValue = priced ? positions.reduce((n, p) => n + (p.value ?? 0), 0) : null;
  const totalCapGain = totalValue == null ? null : totalValue - cost;
  const totalRealizedGain = valid ? sum('realizedGain') : null;
  const totalDividendIncome = valid ? sum('dividendIncome') : null;
  return {
    totalValue, totalCapGain, totalRealizedGain, totalDividendIncome,
    totalFees: valid ? sum('fees') : null,
    totalCapGainPercentage: totalCapGain != null && cost > 0 ? totalCapGain / cost * 100 : null,
    totalGain: totalCapGain == null || totalRealizedGain == null || totalDividendIncome == null
      ? null : totalCapGain + totalRealizedGain + totalDividendIncome,
  };
}

// Re-apply quotes to the latest server snapshot, not the one that started the request.
// A missing quote is not a zero valuation or a reason to substitute an execution price.
export function applyDashboardPrices(report: CurrencyReport, prices: Record<string, number>): CurrencyReport {
  const positions = report.positions.map(p => {
    const price = prices[p.ticker];
    return p.qty > 0 && hasPrice(price) ? mark({ ...p, price, quoteSource: 'batch' }) : p;
  });
  return { ...report, positions, summary: summarize(positions, report.issues) };
}

function buildReport(
  currency: string,
  transactions: AggregationTransaction[],
  tradeCurrencies: Map<string, Set<string>>,
  options: Options,
): CurrencyReport {
  const balances = new Map<string, Balance>();
  const methods = new Set<CostBasisMethod>();
  const problems = new Map<string, ReportIssue>();
  let start = '';
  let through = '';
  for (const tx of transactions) {
    const { portfolioId, asset, fee, quantity, price } = tx;
    const ticker = asset.ticker;
    const key = JSON.stringify([portfolioId, ticker]);
    const invalid = (reason: ReportIssue['reason']) => {
      if (!problems.has(ticker)) problems.set(ticker, { ticker, reason });
    };
    const date = new Date(tx.date);
    if (!Number.isFinite(date.getTime()) || !Number.isFinite(quantity) || quantity <= 0
      || !hasPrice(price) || !Number.isFinite(fee) || fee < 0 || !Number.isFinite(quantity * price)
      || !['BUY', 'SELL', 'DIVIDEND'].includes(tx.type)) {
      invalid('invalid');
      continue;
    }
    const day = date.toISOString().slice(0, 10);
    if (!start || day < start) start = day;
    if (day > through) through = day;

    // Income belongs to its payout currency. A cross-currency buy/sell or a quote in
    // another unit needs actual FX evidence; the display preference is not that rate.
    if (!reportCurrency(currency) || (tx.type !== 'DIVIDEND'
      && (reportCurrency(asset.currency) !== currency || (tradeCurrencies.get(key)?.size ?? 0) > 1))) {
      invalid('currency');
      continue;
    }
    const balance: Balance = balances.get(key) ?? { asset, ...zeroBasis(), lots: [] };
    balances.set(key, balance);
    balance.fees += fee;
    if (tx.type === 'DIVIDEND') {
      balance.dividendIncome += price * quantity - fee;
      continue;
    }

    const method = options.getCostBasisMethodForPortfolio?.(portfolioId) ?? 'FIFO';
    methods.add(method);
    balance.asset = asset;
    if (tx.type === 'BUY') {
      const cost = price * quantity + fee;
      balance.qty += quantity;
      balance.totalCost += cost;
      if (method === 'FIFO') balance.lots.push({ qty: quantity, unitCost: cost / quantity });
    } else if (!sell(balance, tx, method)) {
      invalid('oversold');
    }
  }

  const merged = new Map<string, Basis & { asset: AggregationAsset }>();
  for (const balance of balances.values()) {
    const { asset } = balance;
    const position = merged.get(asset.ticker) ?? { asset, ...zeroBasis() };
    if (balance.qty > 0) position.asset = asset;
    position.qty += balance.qty;
    position.totalCost += balance.totalCost;
    position.realizedGain += balance.realizedGain;
    position.dividendIncome += balance.dividendIncome;
    position.fees += balance.fees;
    merged.set(asset.ticker, position);
  }

  const issues = Array.from(problems.values());
  // Do not expose partial results as an audited report if the trade history is broken.
  const positions = issues.length ? [] : Array.from(merged.values(), ({ asset, ...basis }) => {
    const live = options.livePrices?.[asset.ticker];
    const quote = hasPrice(live) ? live : asset.lastPrice;
    return mark({
      ...basis, ticker: asset.ticker, name: asset.name, market: asset.market || 'US',
      logo: asset.logo, price: basis.qty > 0 && hasPrice(quote) ? quote : null,
      quoteSource: basis.qty === 0 || !hasPrice(quote) ? null : hasPrice(live) ? 'batch' : 'cached',
    });
  });

  return {
    currency, start, through, count: transactions.length, methods: [...methods], issues, positions,
    summary: summarize(positions, issues),
  };
}

export function deriveCurrencyReports(transactions: AggregationTransaction[], options: Options = {}): CurrencyReport[] {
  const buckets = new Map<string, AggregationTransaction[]>();
  const tradeCurrencies = new Map<string, Set<string>>();
  for (const tx of transactions) {
    const currency = reportCurrency(tx.currency) ?? '???';
    const rows = buckets.get(currency) ?? [];
    rows.push(tx);
    buckets.set(currency, rows);
    if (tx.type !== 'DIVIDEND') {
      const key = JSON.stringify([tx.portfolioId, tx.asset.ticker]);
      const currencies = tradeCurrencies.get(key) ?? new Set<string>();
      currencies.add(currency);
      tradeCurrencies.set(key, currencies);
    }
  }
  return Array.from(buckets, ([currency, rows]) => buildReport(
    currency,
    rows.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()),
    tradeCurrencies,
    options,
  )).sort((a, b) => a.currency.localeCompare(b.currency));
}
