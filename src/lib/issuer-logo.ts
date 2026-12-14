// EWY is a fund. Use its issuer's own icon, not an unrelated holding's logo.
// https://www.ishares.com/us/products/239681/ishares-msci-south-korea-etf
export function issuerLogo(ticker: string) {
  return ticker.toUpperCase() === 'EWY'
    ? { name: 'iShares', url: 'https://www.ishares.com/blk-one02-c-assets/ishares-favicon.ico' }
    : null;
}
