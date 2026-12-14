import { redirect } from 'next/navigation';
import { toPortfolioSelectionHref } from '@/lib/portfolio-links';
import { getRequestedPortfolioIds } from '@/lib/portfolio-selection';
import { isIbkrPreviewEnabled } from '@/lib/transactions/ibkr/enabled';
import IbkrPreview from './IbkrPreview';

type SearchParams = { pid?: string | string[]; pids?: string | string[] };

export default async function IbkrPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  if (!isIbkrPreviewEnabled()) {
    // Old bookmarks go back to the ledger. Never follow a user-supplied redirect.
    const { pid, pids } = await searchParams;
    const ids = getRequestedPortfolioIds({
      pid: typeof pid === 'string' ? pid : undefined,
      pids: typeof pids === 'string' ? pids : undefined,
    });
    redirect(toPortfolioSelectionHref('/transactions', ids));
  }

  return <IbkrPreview />;
}
