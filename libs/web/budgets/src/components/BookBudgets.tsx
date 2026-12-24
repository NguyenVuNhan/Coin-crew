import { useMemo, type JSX } from 'react';
import { Link } from 'react-router';
import type { BudgetProgress, CurrencyCode } from '@cc/core';
import { useT } from '@cc/web-i18n';
import { useBudgetsProgress } from '@cc/web-data-access/budgets';
import { Button } from '@cc/web-ui/components/Button';
import { Icon } from '@cc/web-ui/components/icons';
import { cn } from '@cc/web-ui/lib/utils';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { GroupedList } from '@cc/web-ui/components/GroupedList';
import { BudgetBar } from '@cc/web-shared/components/BudgetBar';
import { budgetStateWords, type BudgetStateWordsResult } from './budgetWords';

function cardStateWords(
  progress: BudgetProgress,
  t: ReturnType<typeof useT>,
  currency: CurrencyCode,
): BudgetStateWordsResult {
  if (progress.state === 'over') {
    return {
      text: t('budgets.stateOver'),
      icon: 'ban',
      className: 'text-danger font-semibold',
    };
  }
  if (progress.state === 'fast') {
    return {
      text: t('budgets.stateFast'),
      icon: 'zap',
      className: 'text-warning font-semibold',
    };
  }
  return budgetStateWords(progress, t, currency);
}

/**
 * Quiet overview budgets card on Sổ chi tiêu: shows up to two most urgent
 * active budgets with name, plain-language state, and progress bar (no amounts).
 */
export function BookBudgets({ show = true }: { show?: boolean }): JSX.Element | null {
  const t = useT();
  const { groups, defs, isPending, error, retry } = useBudgetsProgress({
    enabled: show,
    skipWalletsIfCached: true,
  });

  const defById = useMemo(() => new Map(defs.map((d) => [d.id, d])), [defs]);

  if (!show || (isPending && !error)) {
    return null;
  }

  const top = [...groups.over, ...groups.fast, ...groups.onPace].slice(0, 2);

  return (
    <section
      data-testid="book-budgets"
      className="fsl-book__budgets flex flex-col gap-2 w-full"
    >
      <div className="flex items-center justify-between px-1">
        <h2 className="m-0 text-sm font-semibold text-muted-foreground">
          {t('budgets.title')}
        </h2>
        <Link
          to="/budgets"
          aria-label={t('book.allBudgets')}
          data-testid="book-budgets-all"
          className="inline-flex min-h-11 items-center gap-0.5 text-sm font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md px-2 -my-2 -mr-2"
        >
          <span>{t('transactions.allLink')}</span>
          <Icon name="chevronRight" size={16} />
        </Link>
      </div>
      <GroupedList>
        {error ? <InlineError error={error} onRetry={retry} /> : top.length === 0 ? (
          <div
            data-testid="book-budgets-empty"
            className="fsl-book__budgets-empty p-5 flex flex-col items-start gap-4 text-left w-full text-card-foreground"
          >
            <div className="flex items-center gap-3 w-full">
              <span className="size-12 rounded-2xl bg-secondary text-secondary-foreground flex items-center justify-center shrink-0">
                <Icon name="piggy-bank" size={24} />
              </span>
              <p className="m-0 text-sm text-muted-foreground min-w-0">
                {t('budgets.bookEmptyLine')}
              </p>
            </div>
            <Button
              variant="secondary"
              block
              href="/budgets?new=1"
              data-testid="book-budgets-add"
            >
              {t('budgets.add')}
            </Button>
          </div>
        ) : (
          top.map((progress) => {
          const def = defById.get(progress.budgetId);
          if (!def) return null;
          const words = cardStateWords(progress, t, def.currency);
          const usedPct =
            progress.limit > 0
              ? Math.min(100, Math.round((progress.spent / progress.limit) * 100))
              : progress.spent > 0
                ? 100
                : 0;
          const todayPct = Math.round(progress.elapsed * 100);

          return (
            <Link
              key={def.id}
              to={`/budgets/${encodeURIComponent(def.id)}`}
              data-testid={`book-budget-row-${def.id}`}
              className="fsl-book__budget-row flex flex-col gap-2 min-h-11 px-4 py-3 text-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset transition-colors motion-reduce:transition-none no-underline"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-foreground truncate">
                  {def.name}
                </span>
                <span
                  data-testid="book-budget-state"
                  className={cn(
                    'inline-flex items-center gap-1 text-sm shrink-0',
                    words.className,
                  )}
                >
                  <Icon name={words.icon} size={14} className="shrink-0" />
                  <span>{words.text}</span>
                </span>
              </div>
              <BudgetBar state={progress.state} used={usedPct} today={todayPct} />
            </Link>
          );
          })
        )}
      </GroupedList>
    </section>
  );
}
