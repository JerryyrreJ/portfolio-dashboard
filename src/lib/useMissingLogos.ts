'use client';

import { useEffect, useState } from 'react';
import { issuerLogo } from '@/lib/issuer-logo';

// Existing images always win. Only fill missing marks after the report
// has settled. A logo response must never invalidate holdings or history.
export function useMissingLogos(tickers: string[]) {
  const [logos, setLogos] = useState<Record<string, string>>({});
  const key = JSON.stringify([...new Set(tickers)].filter(ticker => ticker && !issuerLogo(ticker)).sort());
  useEffect(() => {
    const pending: string[] = JSON.parse(key);
    if (!pending.length) return;
    const controller = new AbortController();
    const { signal } = controller;
    const worker = async () => {
      while (!signal.aborted && pending.length > 0) {
        const ticker = pending.shift()!;
        try {
          const res = await fetch('/api/assets/' + encodeURIComponent(ticker) + '/sync?force=logo', {
            method: 'POST', signal,
          });
          if (!res.ok) continue;
          const { logo } = await res.json();
          if (!signal.aborted && typeof logo === 'string' && logo) {
            setLogos(current => ({ ...current, [ticker]: logo }));
          }
        } catch { /* Keep the existing ticker initial as fallback. */ }
      }
    };
    const timer = window.setTimeout(() => {
      void worker();
      void worker();
    }, 1500);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [key]);
  return logos;
}
