import { normalizeSupportedCurrency } from '@/lib/currency';
import { MAX_IMPORT_TRANSACTIONS, parseImportItem, parseIsoDate, type TradeType } from '../parse';
import { normalizeTicker } from '../ticker';
import { readCsv, StatementError } from './csv';

export const FLEX_FIELDS = [
  'ClientAccountID', 'AssetClass', 'CurrencyPrimary', 'Symbol', 'ListingExchange',
  'TradeDate', 'Buy/Sell', 'Quantity', 'TradePrice', 'IBCommission',
  'IBCommissionCurrency', 'Taxes', 'TransactionType', 'LevelOfDetail', 'TradeID',
];
const ACTIVITY_FIELDS = [
  'DataDiscriminator', 'Asset Category', 'Currency', 'Symbol', 'Date/Time',
  'Quantity', 'T. Price', // Other asset classes may use a different fee heading.
];

function column(name: string) {
  const key = name.toLowerCase().replace(/[\s./]/g, '');
  if (key === 'accountid') return 'clientaccountid';
  if (key === 'currency') return 'currencyprimary';
  if (key === 'ibexecutionid') return 'ibexecid';
  if (key === 'originaltradeid') return 'origtradeid';
  return key;
}

function readTrades(text: string) {
  const records = readCsv(text);
  const activity = records.some(({ cells: [a, b] }) => a === 'Trades' && b === 'Header');
  const sectioned = records.some(({ cells: [a, b] }) => a === 'TRNT' && b === 'HEADER');
  if (activity && sectioned) throw new StatementError('header');
  const expected = (activity ? ACTIVITY_FIELDS : FLEX_FIELDS).map(column);
  const rows = [];
  let header: string[] | undefined;
  let skipped = 0;
  for (const { line, cells } of records) {
    const [section, kind] = cells;
    if ((activity && (section !== 'Trades' || !['Header', 'Data'].includes(kind))) ||
        (sectioned && (section !== 'TRNT' || !['HEADER', 'DATA'].includes(kind)))) {
      skipped++;
      continue;
    }
    const values = activity || sectioned ? cells.slice(2) : cells;
    const isHeader = activity ? kind === 'Header' : sectioned ? kind === 'HEADER' : !header;
    if (isHeader) {
      if (values.some(value => value.length > 256)) throw new StatementError('header');
      header = values.map(column);
      const names = new Set(header);
      if (expected.some(key => !names.has(key)) || names.size !== header.length) {
        throw new StatementError('header');
      }
      continue;
    }
    if (!header) throw new StatementError('header');
    const fields: Record<string, string> = Object.fromEntries(header.map((key, i) => [key, values[i] ?? '']));
    rows.push({ line, fields, badWidth: values.length !== header.length });
  }
  if (!header) throw new StatementError('header');
  if (!activity) {
    const accounts = new Set(rows.map(r => r.fields.clientaccountid));
    if (accounts.size > 1 || rows.some(({ fields }) => !/^[A-Z]+[0-9]+$/.test(fields.clientaccountid))) {
      throw new StatementError('account');
    }
  }
  return { activity, skipped, rows };
}

type InputRow = ReturnType<typeof readTrades>['rows'][number];
type Trade = {
  ticker: string; type: TradeType; date: string; currency: string;
  quantity: number; price: number; fee: number; clientKey: string;
};
type Issue = 'width' | 'asset' | 'level' | 'date' | 'numbers' | 'side' | 'currency' | 'fee'
  | 'feeCurrency' | 'tax' | 'event' | 'ticker' | 'identity' | 'bounds' | 'activity' | 'conflict' | 'duplicate';
export type PreviewRow = {
  line: number; ticker: string; currency: string; date?: string;
  type?: TradeType; quantity?: number; price?: number; fee?: number; feeCurrency?: string;
  issue?: Issue; duplicateOf?: number; trade?: Trade;
};
export type StatementPreview = {
  activity: boolean; skipped: number; rows: PreviewRow[]; batches: Trade[][];
};

// Avoid Number('') -> 0, exponential notation, malformed grouping and silent rounding.
function decimal(raw: string) {
  if (raw.length > 64 || !/^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,15})?$/.test(raw)) return undefined;
  const plain = raw.replaceAll(',', '');
  const significant = plain.replace(/[+.-]/g, '').replace(/^0+|0+$/g, '');
  const value = Number(plain);
  if (significant.length > 15 || !Number.isFinite(value) || (value === 0 && significant)) return undefined;
  return value;
}

// The import API infers shared market metadata from ticker suffixes, not trade currency.
function mappedTicker(symbol: string, currency: string, exchange: string) {
  if (currency === 'USD' && ['NASDAQ', 'NYSE', 'ARCA', 'AMEX', 'BATS', 'NYSEARCA'].includes(exchange)
      && /^[A-Z][A-Z0-9-]{0,14}$/.test(symbol)) return symbol;
  if (currency === 'HKD' && exchange === 'SEHK' && /^\d{1,5}$/.test(symbol) && Number(symbol)) {
    return `${String(Number(symbol)).padStart(4, '0')}.HK`;
  }
}

function assess({ line, fields: f, badWidth }: InputRow, activity: boolean): PreviewRow {
  const currency = /^[A-Z]{3}$/.test(f.currencyprimary) ? f.currencyprimary : '';
  const ticker = normalizeTicker(f.symbol) ?? '';
  const row: PreviewRow = { line, ticker, currency };
  const hold = (issue: Issue) => ({ ...row, issue });
  if (badWidth) return hold('width');
  if (activity ? f.assetcategory !== 'Stocks' : f.assetclass !== 'STK') return hold('asset');
  if (activity ? f.datadiscriminator !== 'Order' : f.levelofdetail !== 'EXECUTION') return hold('level');

  const date = activity
    ? /^(\d{4}-\d\d-\d\d)(?:,? (?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d)?$/.exec(f.datetime)?.[1]
    : f.tradedate.replace(/^(\d{4})(\d\d)(\d\d)$/, '$1-$2-$3');
  if (!date || date.length !== 10 || !parseIsoDate(date)) return hold('date');
  row.date = date;

  const signed = decimal(f.quantity);
  const price = decimal(activity ? f.tprice : f.tradeprice);
  if (!signed || !price || price < 0) return hold('numbers');
  const type = signed < 0 ? 'SELL' : 'BUY';
  const quantity = Math.abs(signed);
  if (!activity && f.buysell !== type) return hold('side');
  Object.assign(row, { type, quantity, price });
  const debit = decimal(activity ? f.commfee ?? '' : f.ibcommission);
  const feeCurrency = activity ? currency : f.ibcommissioncurrency;
  if (debit !== undefined && debit <= 0 && /^[A-Z]{3}$/.test(feeCurrency)) {
    row.fee = Math.abs(debit);
    if (feeCurrency !== currency) row.feeCurrency = feeCurrency;
  }
  if (!normalizeSupportedCurrency(currency)) return hold('currency');
  if (feeCurrency !== currency) return hold('feeCurrency');
  if (row.fee === undefined) return hold('fee');
  if (activity) return hold('activity'); // No reliable execution ID on order summaries.
  if (decimal(f.taxes) !== 0) return hold('tax');
  const codes = (f.notescodes ?? f.notes ?? f.code ?? '').split(/[;,\s]+/);
  if (codes.some(code => ['Ca', 'Co', 'Adj', 'A', 'Ex', 'T', 'R', 'Rb'].includes(code))
    || f.transactiontype !== 'ExchTrade' || (f.multiplier && decimal(f.multiplier) !== 1)
    || (f.origtradeid && f.origtradeid !== '0')) return hold('event');
  if (!/^[1-9]\d{0,31}$/.test(f.tradeid)) return hold('identity');
  const symbol = mappedTicker(ticker, currency, f.listingexchange);
  if (!symbol) return hold('ticker');
  const trade: Trade = { ticker: symbol, type, date, currency, quantity, price, fee: row.fee, clientKey: '' };
  if (!parseImportItem(trade, line).item) return hold('bounds');
  return { ...row, ticker: symbol, trade };
}

// Exclude *all* representations of a conflicting ID, including the first one.
// Never collapse distinct executions on date/symbol/amount or on an order ID.
function reconcile(rows: PreviewRow[], source: InputRow[]) {
  const groups = new Map<string, number[]>();
  const disputed = new Set<string>();
  const executionIds = new Map<string, string>();
  source.forEach(({ fields: f }, i) => {
    if (f.origtradeid && f.origtradeid !== '0') disputed.add(f.origtradeid);
    if (!/^[1-9]\d{0,31}$/.test(f.tradeid)) return;
    if (f.ibexecid && f.ibexecid !== '0') {
      const previous = executionIds.get(f.ibexecid);
      if (previous && previous !== f.tradeid) {
        disputed.add(previous);
        disputed.add(f.tradeid);
      }
      executionIds.set(f.ibexecid, f.tradeid);
    }
    const group = groups.get(f.tradeid) ?? [];
    group.push(i);
    groups.set(f.tradeid, group);
  });
  for (const [id, indexes] of groups) {
    const first = indexes[0];
    const conflict = disputed.has(id) || (indexes.length > 1 && indexes.some(i =>
      !rows[i].trade || source[i].fields.ibexecid !== source[first].fields.ibexecid ||
      JSON.stringify(rows[i].trade) !== JSON.stringify(rows[first].trade)));
    for (const i of indexes) {
      if (!conflict && i === first) continue;
      delete rows[i].trade;
      rows[i].issue = conflict ? 'conflict' : 'duplicate';
      if (!conflict) rows[i].duplicateOf = rows[first].line;
    }
  }
}

async function tradeKey(f: InputRow['fields']) {
  if (!globalThis.crypto?.subtle) throw new StatementError('secure');
  const bytes = new TextEncoder().encode(JSON.stringify([f.clientaccountid, f.tradeid]));
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return 'ibkr:trade:' + Array.from(hash, n => n.toString(16).padStart(2, '0')).join('');
}

export async function previewIbkr(text: string): Promise<StatementPreview> {
  const { activity, skipped, rows: source } = readTrades(text);
  const rows = source.map(input => assess(input, activity));
  if (!activity) reconcile(rows, source);
  const batches: Trade[][] = [];
  const eligible = rows.flatMap(({ trade }, i) => trade ? [{ trade, fields: source[i].fields }] : []);
  for (let i = 0; i < eligible.length; i += MAX_IMPORT_TRANSACTIONS) {
    const batch = eligible.slice(i, i + MAX_IMPORT_TRANSACTIONS);
    batches.push(await Promise.all(batch.map(async ({ trade, fields }) => {
      trade.clientKey = await tradeKey(fields);
      return trade;
    })));
  }
  return { activity, skipped, rows, batches };
}

export function dryRunJson(trades: Trade[]) {
  return JSON.stringify({ portfolioId: 'REPLACE_WITH_PORTFOLIO_ID', dryRun: true, transactions: trades }, null, 2);
}
