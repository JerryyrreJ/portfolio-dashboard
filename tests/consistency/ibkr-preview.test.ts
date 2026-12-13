import { describe, expect, it } from 'vitest';
import { MAX_FILE_BYTES, readCsv } from '@/lib/transactions/ibkr/csv';
import { dryRunJson, previewIbkr } from '@/lib/transactions/ibkr/preview';
import { parseImportRequest } from '@/lib/transactions/parse';

// Deliberately independent of the app's example, with different order and optional columns.
const fields = [
  'TradeID', 'ClientAccountID', 'Symbol', 'ListingExchange', 'AssetClass', 'Quantity', 'TradeDate',
  'Buy/Sell', 'CurrencyPrimary', 'TradePrice', 'Taxes', 'IBCommissionCurrency', 'IBCommission',
  'LevelOfDetail', 'TransactionType', 'IBOrderID', 'Description', 'OrigTradeID', 'IBExecID', 'Notes/Codes',
];
const base = [
  '784516293847561234', 'DU123456', 'LUMA', 'NASDAQ', 'STK', '2.75', '20240229',
  'BUY', 'USD', '123.456', '0', 'USD', '-0.35', 'EXECUTION', 'ExchTrade', '999', 'Demo stock', '', '', 'O',
];
type Patch = Record<string, string | undefined>;
const line = (patch: Patch = {}) => fields.map((name, i) => patch[name] ?? base[i]).join(',');
const csv = (...rows: Patch[]) => [fields.join(','), ...rows.map(line)].join('\r\n');

describe('IBKR preview: bounded CSV', () => {
  it('supports BOM, quoted headers, CRLF, escapes and embedded newlines with physical source lines', async () => {
    const text = '\uFEFF' + csv({ Description: '"Example, ""quoted""\r\nstock"', Quantity: '"1,200"' },
      { TradeID: '12' }).replace('TradeID,', '"TradeID",');
    const p = await previewIbkr(text);
    expect(p.rows.map(r => r.line)).toEqual([2, 4]);
    expect(p.batches[0][0]).toMatchObject({ quantity: 1200, price: 123.456, date: '2024-02-29' });
  });

  it.each(['"unclosed', '"abc"x,1', 'un"quoted', 'a\0b', 'a\uFFFDb'])('rejects malformed input', text => {
    expect(() => readCsv(text)).toThrow('csv');
  });

  it('bounds file size, rows, columns and cells', () => {
    for (const text of ['x'.repeat(MAX_FILE_BYTES + 1), '1\n'.repeat(10001), ','.repeat(256), (','.repeat(250) + '\n').repeat(1000)]) {
      expect(() => readCsv(text)).toThrow('limit');
    }
  });

  it('rejects ambiguous or missing headers and mixed accounts', async () => {
    for (const text of ['', 'x,y', csv({}).replace('TradeID', 'IBOrderID'), csv({}).replace('TradeID', 'ID'),
      csv({}).replace('TradeID', 'Currency')]) {
      await expect(previewIbkr(text)).rejects.toThrow('header');
    }
    await expect(previewIbkr(csv({}, { ClientAccountID: 'DU111' }))).rejects.toThrow('account');
    await expect(previewIbkr(csv({ ClientAccountID: '' }))).rejects.toThrow('account');
    expect((await previewIbkr(csv({}) + ',extra')).rows[0].issue).toBe('width');
  });
});

describe('IBKR preview: conservative trade normalization', () => {
  it('parses sectioned Flex trade rows without carrying unrelated information into the result', async () => {
    const report = ['BOF,DU123456', 'ACCT,DATA,not-for-export', 'TRNT,HEADER,' + fields.join(','),
      'TRNT,DATA,' + line({ Quantity: '-0.5', 'Buy/Sell': 'SELL', ListingExchange: 'SEHK',
        Symbol: '700', CurrencyPrimary: 'HKD', IBCommissionCurrency: 'HKD' }),
      'TRNT,EOS,1', 'EOF,DU123456'].join('\n');
    const p = await previewIbkr(report);
    expect(p.skipped).toBe(4);
    expect(p.batches[0][0]).toMatchObject({ ticker: '0700.HK', type: 'SELL', currency: 'HKD', fee: 0.35,
      quantity: 0.5, clientKey: expect.stringMatching(/^ibkr:trade:[0-9a-f]{64}$/) });
    expect(JSON.stringify(p)).not.toMatch(/DU123456|not-for-export|784516293847561234|Demo stock/);
  });

  it('keeps Activity statement orders view-only, even when amounts coincide', async () => {
    const p = await previewIbkr([
      'Statement,Data,Title,Activity Statement',
      'Trades,Header,DataDiscriminator,Asset Category,Currency,Symbol,Date/Time,Quantity,T. Price,Comm/Fee',
      'Trades,Data,Order,Stocks,USD,LUMA,"2026-11-16, 23:30:12",-1.25,10.01,-0.21',
      'Trades,Data,Order,Stocks,USD,LUMA,"2026-11-16, 23:30:12",-1.25,10.01,-0.21',
      'Trades,Data,Order,Forex,USD,HKD.USD,2026-11-16,1,0.13,-2',
      'Trades,SubTotal,Stocks,USD', 'Dividends,Data,USD',
    ].join('\n'));
    expect(p.skipped).toBe(3);
    expect(p.rows.map(r => r.issue)).toEqual(['activity', 'activity', 'asset']);
    expect(p.rows[0]).toMatchObject({ date: '2026-11-16', type: 'SELL', quantity: 1.25, fee: 0.21 });
    expect(p.batches).toEqual([]);
  });

  it.each<[Patch, string]>([
    [{ TradeID: '' }, 'identity'], [{ TradeID: '0' }, 'identity'],
    [{ AssetClass: 'OPT' }, 'asset'], [{ LevelOfDetail: 'ORDER' }, 'level'],
    [{ CurrencyPrimary: 'KRW' }, 'currency'], [{ CurrencyPrimary: '' }, 'currency'],
    [{ TradeDate: '20260229' }, 'date'], [{ TradeDate: '01/02/2026' }, 'date'],
    [{ Quantity: '0' }, 'numbers'], [{ Quantity: '1e5' }, 'numbers'], [{ Quantity: '"1,2"' }, 'numbers'],
    [{ TradePrice: '-1' }, 'numbers'], [{ TradePrice: '' }, 'numbers'], [{ 'Buy/Sell': 'SELL' }, 'side'],
    [{ IBCommissionCurrency: 'HKD' }, 'feeCurrency'], [{ IBCommission: '' }, 'fee'], [{ IBCommission: '+0.01' }, 'fee'],
    [{ Taxes: '-0.12' }, 'tax'], [{ TransactionType: 'TradeCancel' }, 'event'], [{ 'Notes/Codes': 'O;Ca' }, 'event'],
    [{ Symbol: '=FORMULA' }, 'ticker'], [{ ListingExchange: 'LSE' }, 'ticker'],
    [{ Quantity: '1000000000000', TradePrice: '1001' }, 'bounds'],
  ])('holds %j for review (%s)', async (patch, issue) => {
    const p = await previewIbkr(csv(patch));
    expect(p.rows[0].issue).toBe(issue);
    expect(p.batches).toEqual([]);
  });

  it('deduplicates identical fills, never order IDs or equal economics, and hashes IDs consistently', async () => {
    const p = await previewIbkr(csv({}, {}, { TradeID: '784516293847561235' }));
    expect(p.rows[1]).toMatchObject({ issue: 'duplicate', duplicateOf: 2 });
    expect(p.batches[0]).toHaveLength(2);
    const key = p.batches[0][0].clientKey;
    expect(key).not.toBe(p.batches[0][1].clientKey);
    expect((await previewIbkr(csv({ TradePrice: '99' }))).batches[0][0].clientKey).toBe(key);
    expect((await previewIbkr(csv({ ClientAccountID: 'DU999' }))).batches[0][0].clientKey).not.toBe(key);
  });

  it('holds the whole affected group for conflicts, corrections and collisions with invalid rows', async () => {
    for (const patch of [{ Quantity: '3' }, { Quantity: '' }, { IBExecID: 'changed' }, { CurrencyPrimary: 'KRW' }]) {
      const p = await previewIbkr(csv({}, {}, patch));
      expect(p.rows.map(r => r.issue)).toEqual(['conflict', 'conflict', 'conflict']);
      expect(p.batches).toEqual([]);
    }
    const p = await previewIbkr(csv({}, { OrigTradeID: base[0], TradeID: '2' }));
    expect(p.rows.map(r => r.issue)).toEqual(['conflict', 'event']);
    expect(p.batches).toEqual([]);
  });

  it('does not export two Trade IDs claiming the same IB execution', async () => {
    const p = await previewIbkr(csv({ IBExecID: 'abc.1' }, { IBExecID: 'abc.1', TradeID: '9' }));
    expect(p.rows.map(r => r.issue)).toEqual(['conflict', 'conflict']);
    expect(p.batches).toEqual([]);
  });

  it('holds sub-display precision, overlong amounts and mismatched fee currencies without guessing', async () => {
    const p = await previewIbkr(csv({ Quantity: '0.0000000000000001' },
      { TradeID: '2', Quantity: '1' + '0'.repeat(20000) + '1' }, { TradeID: '3', IBCommissionCurrency: 'HKD' }));
    expect(p.rows.map(r => r.issue)).toEqual(['numbers', 'numbers', 'feeCurrency']);
    expect(p.rows[2]).toMatchObject({ currency: 'USD', feeCurrency: 'HKD', fee: 0.35 });
    expect(p.batches).toEqual([]);
  });

  it('splits only after global deduplication; every JSON passes the actual API parser as a dry run', async () => {
    const rows = Array.from({ length: 201 }, (_, i) => ({ TradeID: String(i + 1) }));
    const p = await previewIbkr(csv(...rows, rows[0]));
    expect(p.batches.map(b => b.length)).toEqual([100, 100, 1]);
    for (const batch of p.batches) {
      const req = parseImportRequest(JSON.parse(dryRunJson(batch)));
      expect(req).toMatchObject({ errors: [], portfolioId: 'REPLACE_WITH_PORTFOLIO_ID', dryRun: true });
      expect(req.items).toHaveLength(batch.length);
    }
  });
});
