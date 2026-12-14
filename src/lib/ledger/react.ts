'use client';

import { useEffect, useMemo, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import {
  clearNamespace,
  bootstrapUserLedger,
  createPortfolio,
  createTransaction,
  deletePortfolio,
  deleteTransaction,
  ensureLegacyMigration,
  getDefaultActivePortfolioId,
  getNamespaceForUser,
  getNamespaceSnapshot,
  pushPendingLedgerChanges,
  readSyncQueueSize,
  subscribeLedger,
  updatePortfolio,
  updateTransaction,
} from '@/lib/ledger/db';
import { derivePortfolioDashboard } from '@/lib/ledger/derive';
import type {
  CreateLedgerPortfolioInput,
  CreateLedgerTransactionInput,
  LedgerNamespace,
  LedgerPortfolioRecord,
  LedgerTransactionRecord,
  UpdateLedgerPortfolioInput,
  UpdateLedgerTransactionInput,
} from '@/lib/ledger/types';

type LedgerState = {
  ready: boolean;
  namespace: LedgerNamespace;
  portfolios: LedgerPortfolioRecord[];
  transactions: LedgerTransactionRecord[];
  hasPendingSync: boolean;
  unavailable?: boolean;
};

const EMPTY_STATE: LedgerState = {
  ready: false,
  namespace: 'guest',
  portfolios: [],
  transactions: [],
  hasPendingSync: false,
};

async function loadState(namespace: LedgerNamespace, statusOnly: boolean): Promise<LedgerState> {
  if (statusOnly && namespace !== 'guest') {
    return { ...EMPTY_STATE, namespace, ready: true, hasPendingSync: await readSyncQueueSize(namespace) > 0 };
  }
  const { portfolios, transactions } = await getNamespaceSnapshot(namespace);
  const hasPendingSync = namespace === 'guest' ? false : (await readSyncQueueSize(namespace)) > 0;
  return {
    ready: true,
    namespace,
    portfolios,
    transactions,
    hasPendingSync,
  };
}

export function useLedger(user: Pick<User, 'id'> | null, statusOnly = false) {
  const userId = user?.id;
  const namespace = getNamespaceForUser(userId);
  const [state, setState] = useState<LedgerState>(EMPTY_STATE);

  useEffect(() => {
    let cancelled = false;

    const refresh = async () => {
      const nextState = await loadState(namespace, statusOnly);
      if (!cancelled) setState(nextState);
    };

    const load = () => {
      void refresh().catch(() => {
        if (!cancelled) setState({ ...EMPTY_STATE, namespace, ready: true, unavailable: true });
      });
    };
    load();
    const unsubscribe = subscribeLedger(load);

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [namespace, statusOnly]);

  useEffect(() => {
    let cancelled = false;

    // Guest snapshots already run migration. Avoid a second full read on entry.
    if (!userId) return;
    const bootstrap = async () => {
      try {
        await ensureLegacyMigration();
        await bootstrapUserLedger(userId);
        if (!cancelled) {
          const nextState = await loadState(namespace, statusOnly);
          setState(nextState);
        }
      } catch {
        // Keep local data available; a later mount can retry initialization.
      }
    };

    void bootstrap();

    return () => {
      cancelled = true;
    };
  }, [namespace, userId, statusOnly]);

  useEffect(() => {
    if (!userId) return undefined;

    const flush = () => {
      void pushPendingLedgerChanges(userId);
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') flush();
    };

    const intervalId = window.setInterval(flush, 15000);
    window.addEventListener('online', flush);
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('online', flush);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [userId]);

  const actions = useMemo(() => ({
    createPortfolio: (input: Omit<CreateLedgerPortfolioInput, 'namespace'>) =>
      createPortfolio({ ...input, namespace }),
    updatePortfolio: (input: Omit<UpdateLedgerPortfolioInput, 'namespace'>) =>
      updatePortfolio({ ...input, namespace }),
    deletePortfolio: (id: string) => deletePortfolio(namespace, id),
    createTransaction: (input: Omit<CreateLedgerTransactionInput, 'namespace'>) =>
      createTransaction({ ...input, namespace }),
    updateTransaction: (input: Omit<UpdateLedgerTransactionInput, 'namespace'>) =>
      updateTransaction({ ...input, namespace }),
    deleteTransaction: (id: string) => deleteTransaction(namespace, id),
    syncNow: async () => {
      if (!userId) return false;
      const success = await pushPendingLedgerChanges(userId);
      const nextState = await loadState(namespace, statusOnly);
      setState(nextState);
      return success;
    },
    resetUserNamespace: () => userId ? clearNamespace(namespace) : Promise.resolve(),
  }), [namespace, userId, statusOnly]);

  return {
    ...(state.namespace === namespace ? state : EMPTY_STATE),
    ...actions,
  };
}

export function usePortfolioLedger(user: Pick<User, 'id'> | null, portfolioId?: string, selectedPortfolioIds?: string[], statusOnly = false) {
  const ledger = useLedger(user, statusOnly);
  const resolvedSelection = useMemo(
    () => (selectedPortfolioIds && selectedPortfolioIds.length > 0
      ? selectedPortfolioIds
      : (portfolioId ? [portfolioId] : [])),
    [portfolioId, selectedPortfolioIds],
  );
  const activePortfolioId = resolvedSelection[0] || portfolioId || ledger.portfolios[0]?.id;
  const transactions = useMemo(
    () => {
      const selectedIdsSet = new Set(resolvedSelection);
      return ledger.transactions.filter((transaction) => {
        if (selectedIdsSet.size > 0) {
          return selectedIdsSet.has(transaction.portfolioId);
        }
        return !activePortfolioId || transaction.portfolioId === activePortfolioId;
      });
    },
    [activePortfolioId, ledger.transactions, resolvedSelection],
  );

  return {
    ...ledger,
    activePortfolioId,
    selectedPortfolioIds: resolvedSelection.length > 0
      ? resolvedSelection
      : (activePortfolioId ? [activePortfolioId] : []),
    transactions,
  };
}

export function usePortfolioDashboard(
  user: Pick<User, 'id'> | null,
  portfolioId: string | undefined,
  livePrices: Record<string, number>,
  costBasisMethod: 'FIFO' | 'AVCO' = 'FIFO',
  selectedPortfolioIds?: string[],
) {
  // A cloud dashboard renders the server report, never a second local copy.
  const ledger = usePortfolioLedger(user, portfolioId, selectedPortfolioIds, !!user?.id);
  const derived = useMemo(
    () => derivePortfolioDashboard(ledger.transactions, livePrices, costBasisMethod),
    [costBasisMethod, ledger.transactions, livePrices],
  );

  return {
    ...ledger,
    ...derived,
  };
}

export async function resolveActivePortfolioId(user: Pick<User, 'id'> | null) {
  const namespace = getNamespaceForUser(user?.id);
  return getDefaultActivePortfolioId(namespace);
}
