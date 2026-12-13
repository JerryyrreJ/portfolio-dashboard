# Reconciling the dashboard

The dashboard answers two separate questions: **how much did I gain across my recorded trades?** and **how did the prices of the securities I held change during the selected window?** They can have different signs. The date span beside the currency selector is the first and last ledger entry (UTC); the history panel labels its own first and last available closes. Switching chart windows does not recompute the all-time gain.

## All-time ledger

- Each report is in one transaction currency; the preferred portfolio currency selects an available report, never a spot FX conversion. KRW is accepted here for existing records only. A dividend goes to its payout currency, including reinvested dividends; the corresponding reinvestment purchase has its own normal cost.
- Holdings value = current units × available quote, summed over open securities. No cash balance. A batch quote is not guaranteed to be real time. Cached quotes are flagged and may be stale. Without a quote, the row's value, total holdings value, open gain and combined gain are unavailable; realized gains and income remain available.
- Cost is kept per portfolio and ticker before aggregation. Buy fees increase acquisition cost; sale fees reduce proceeds; any explicit dividend fee reduces income. Fees shown are informational and are not deducted again. Partial sales release cost using the portfolio's FIFO or moving average (AVCO) method.
- Total gain = unrealized P&L + realized P&L + dividends. **Gain by asset** includes closed positions. The holdings percentage is unrealized P&L divided by open cost only. There is no total gain percentage, annualized return, or cash-flow-adjusted total return.
- Unknown units, contradictory trade or quote currencies, malformed trades, or sales beyond prior purchases suppress the affected report. Resolve the underlying rows instead of inferring a zero basis. The model assumes long positions, correctly denominated quotes and a complete ledger; it does not infer missing corporate actions or verify broker adjustments.

## Price history

The authenticated chart uses cached daily closes for up to one year. Value includes the effect of buys and sells. Price return chains close-to-close price relatives weighted by the previous close's positions, with no additional dividend or fee entries. A day with no starting positions contributes no price change. The most recent available close is carried forward across missing dates; a missing initial quote for an open asset resets the series to avoid partial totals. Intraday quotes and execution prices are not appended as invented closes. USD-only SPY / QQQ comparisons use available ETF prices, not total-return indices. A missing baseline disables that comparison. The guest ledger has no authenticated price history, so it shows the ledger and asset breakdown only.

## Synthetic verification

Run `npm ci`, `npx prisma generate`, `npm test -- --run`, `npx tsc --noEmit`, `npm run lint`, and `npm run build`. The tests mock authentication and storage; no account, live transactions, live data provider, or database is required for the report tests.

1. Buy 40 units at 16 with a 2 fee. Sell 40 at 22.50 with another 2 fee. Record a dividend of 18.20. Check zero holdings, realized +256, total +274.20, and no fabricated 0% rate.
2. Add an HKD security alongside USD. Switch reports, verify no combined raw-currency total, then open **Gain by asset** to inspect the closed rows.
3. A sale of 9 of 10 units coinciding with a price move from 100 to 110 reduces holdings value from 1,000 to 110 while price return is +10%. Rebase both portfolio and benchmark on the same dates when shortening the window.
