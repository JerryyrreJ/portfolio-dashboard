'use client';

import React, { memo, useState } from 'react';
import { issuerLogo } from '@/lib/issuer-logo';

type CachedAssetLogoProps = {
  ticker: string;
  logoUrl?: string | null;
  size: number;
  alt?: string;
  className?: string;
  fallbackClassName?: string;
  loading?: 'eager' | 'lazy';
};

export function buildProxyImageUrl(ticker: string, logoUrl?: string | null) {
  const searchParams = new URLSearchParams();

  if (logoUrl) {
    searchParams.set('v', logoUrl);
  }

  const query = searchParams.toString();
  return `/api/assets/${encodeURIComponent(ticker)}/logo${query ? `?${query}` : ''}`;
}

const CachedAssetLogo = memo(function CachedAssetLogo({
  ticker,
  logoUrl,
  size,
  alt,
  className,
  fallbackClassName,
  loading = 'eager',
}: CachedAssetLogoProps) {
  const [failedTicker, setFailedTicker] = useState<string | null>(null);
  const hasError = failedTicker === ticker;

  const issuer = issuerLogo(ticker);
  const source = issuer?.url ?? logoUrl;

  if (!ticker || !source || hasError) {
    if (issuer) {
      return (
        <span className="flex h-full w-full items-center justify-center bg-white font-bold tracking-tight text-black"
          style={{ fontSize: Math.max(8, Math.round(size * 0.23)) }}>
          {issuer.name}
        </span>
      );
    }
    return (
      <span
        className={fallbackClassName ?? 'font-bold'}
        style={{ fontSize: `${Math.max(11, Math.round(size * 0.3))}px` }}
      >
        {ticker.charAt(0)}
      </span>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={buildProxyImageUrl(ticker, source)}
      alt={alt ?? (issuer ? `${ticker} · ${issuer.name}` : ticker)}
      title={issuer?.name}
      width={size}
      height={size}
      className={className ?? 'w-full h-full object-cover'}
      style={issuer ? { padding: '18%', backgroundColor: 'white', objectFit: 'contain' } : undefined}
      loading={loading}
      decoding="async"
      draggable={false}
      onError={() => setFailedTicker(ticker)}
    />
  );
});

export default CachedAssetLogo;
