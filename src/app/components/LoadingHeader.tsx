import { useTranslations } from 'next-intl';
import { History, Search, TrendingUp } from 'lucide-react';

type Section = 'investments' | 'transactions';

// The route and locale are known before the user's account is available.
export default function LoadingHeader({ active }: { active?: Section }) {
  const t = useTranslations(active === 'transactions' ? 'transactions.nav' : 'dashboard.nav');

  return (
    <header aria-hidden="true" className="bg-card/70 backdrop-blur-xl border-b border-border px-4 sm:px-6 h-[56px] flex items-center justify-between sticky top-0 z-50">
      <div className="flex items-center space-x-8">
        <div className="flex items-center space-x-2 text-primary font-bold text-[17px] tracking-tight">
          <div className="bg-primary text-on-primary p-1 rounded-md">
            <TrendingUp className="w-4 h-4" />
          </div>
          <span>Folio</span>
        </div>
        <div className="hidden md:flex space-x-7 text-[14px] font-semibold text-secondary">
          {(['investments', 'transactions'] as const).map(section => (
            <span key={section} className={section === active ? 'py-4 text-primary border-b-2 border-primary' : 'py-4'}>
              {t(section)}
            </span>
          ))}
        </div>
      </div>
      <div className="flex items-center gap-2.5 sm:gap-5 text-secondary">
        <div className="flex items-center justify-center sm:justify-start sm:pl-3 w-7 h-7 sm:w-44 sm:h-8 rounded-full sm:rounded-lg bg-element-hover">
          <Search className="w-3.5 h-3.5" />
        </div>
        {active === 'investments' && <History className="md:hidden w-3.5 h-3.5" />}
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-full bg-element-hover border border-border" />
          <div className="hidden sm:block h-3 w-14 rounded bg-border" />
        </div>
      </div>
    </header>
  );
}
