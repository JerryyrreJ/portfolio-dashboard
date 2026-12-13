# IBKR trade preview

Go to **Transactions → IBKR preview** (`/transactions/ibkr`). **Try a sample** runs the same parser as the file picker, using synthetic data. No connected broker, credentials, upload endpoint, ledger reconciliation or write operation is involved. Use HTTPS or localhost for Web Crypto.

## Supported CSV profiles

- **Activity Flex Query**: choose one account (account ID, not alias), **Trades → Executions**, exclude cancelled trades, include English column headers, use `yyyyMMdd` or `yyyy-MM-dd`. Export either just this table or include section codes and line descriptors (`TRNT,HEADER` / `TRNT,DATA`). Do not enable head/trailer records without section codes. Column order is free. Required columns:
  ```text
  ClientAccountID,AssetClass,CurrencyPrimary,Symbol,ListingExchange,TradeDate,Buy/Sell,Quantity,TradePrice,IBCommission,IBCommissionCurrency,Taxes,TransactionType,LevelOfDetail,TradeID
  ```
- **Standard Activity Statement**: English `Trades,Header` and `Trades,Data,Order` stock lines are **view-only**. Direction is inferred from signed quantity. These order summaries do not carry a reliable execution identity. Non-trade sections and totals are counted as skipped, not converted.
- UTF-8 (optional BOM), comma separator, double quotes for fields containing commas. Dot decimal with optional comma thousands grouping. Caps: 2 MiB, 10,000 nonblank records, 256 columns, 250,000 cells. Broken CSV or ambiguous headers invalidate the file.

[IBKR Flex fields](https://ibkrguides.com/reportingreference/reportguide/tradesfq.htm) · [CSV configuration](https://www.ibkrguides.com/reportingreference/reportguide/delivery%20configuration%20and%20general%20configuration.htm) · [Activity statement](https://www.ibkrguides.com/reportingreference/reportguide/trades_default.htm)

## Review rules and handoff

Only `STK` / `ExchTrade` / `EXECUTION` with matching side and quantity sign are eligible. A commission debit becomes a positive fee. Rebates, mixed-currency commissions and nonzero or missing taxes need review. USD listings are restricted to simple symbols on NASDAQ, NYSE, ARCA, AMEX, BATS and NYSEARCA. Numeric SEHK listings in HKD use Folio's minimum four-digit `.HK` format (`700` → `0700.HK`). No FX conversion. Other listings, ambiguous symbols, unsupported currencies including KRW, and derivative contracts stay out of the JSON.

Each eligible execution uses `ibkr:trade:` plus the lowercase SHA-256 hex digest of UTF-8 `JSON.stringify([accountID, tradeID])`. Both are strings, never floating-point IDs. Use one account with a letters-then-digits ID. The broker trade ID must be positive decimal digits. This is structural validation, not verification with IBKR. Never use an order ID, ticker or date as the key. Identical normalized repeats retain the first occurrence. Conflicting IDs and detected corrections are withheld, including the referenced original where available. Source lines are shown for manual review.

The optional download is a [Folio import API](api-transactions.md) request **template**. It includes only eligible trades, in file order, at most 100 per selectable batch, with `dryRun: true` and a placeholder `portfolioId`. Replace the placeholder with the intended Folio portfolio ID before using it in existing tooling. The date is the broker trade date, not an intraday timestamp. Check same-day ordering, corrections and any existing records separately. A local pass cannot establish uniqueness against the ledger, verify FX rates, or confirm portfolio ownership.

The page does not persist the statement. Downloaded JSON contains sensitive trade data and pseudonymous keys; keep it private. It omits raw account IDs, trade IDs, descriptions, file names and unrelated statement sections.

## Verification

Run `npm test -- --run tests/consistency/ibkr-preview.test.ts`. The tests use synthetic examples and validate the resulting JSON with the API's own parser. Before broader deployment, confirm the export profile with a redacted broker-generated file; other report configurations are not promised to work.
