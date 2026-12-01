import type { JSX } from 'react';
import { formatMoney, type DistributionRowView } from '@cc/core';
import { useT } from '@cc/web-i18n';
import { Amount } from '@cc/web-ui/components/Amount';
import { cn } from '@cc/web-ui/lib/utils';

export interface KindBarsProps {
  rows: DistributionRowView[];
  onSelect: (row: DistributionRowView) => void;
}

function formatPct(pct: number): string {
  const rounded = Math.round(pct * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

export function KindBars({ rows, onSelect }: KindBarsProps): JSX.Element {
  const t = useT();
  const totalVnd = rows.reduce((sum, r) => sum + r.vnd, 0);

  return (
    <div className="rounded-xl bg-card divide-y divide-border overflow-hidden">
      {rows.map((row) => {
        const pendingVnd = Math.max(0, Math.min(row.pending, row.vnd));
        const solidVnd = Math.max(0, row.vnd - pendingVnd);
        const pendingPct =
          totalVnd > 0 && pendingVnd > 0 ? Math.round((pendingVnd * 100) / totalVnd) : 0;

        const solidWidthPct =
          totalVnd > 0
            ? Math.min(100, Math.max(0, (solidVnd * 100) / totalVnd))
            : Math.min(100, Math.max(0, row.pct));
        const pendingWidthPct =
          totalVnd > 0 && pendingVnd > 0
            ? Math.min(100 - solidWidthPct, Math.max(0, (pendingVnd * 100) / totalVnd))
            : 0;

        let leftMeta: string;
        if (row.targetPct === null) {
          leftMeta = t('alloc.pctNoTarget', { pct: formatPct(row.pct) });
        } else if (pendingPct > 0) {
          leftMeta = t('alloc.pctTargetPending', {
            pct: formatPct(row.pct),
            target: formatPct(row.targetPct),
            pendingPct,
          });
        } else {
          leftMeta = t('alloc.pctAndTarget', {
            pct: formatPct(row.pct),
            target: formatPct(row.targetPct),
          });
        }

        let gapText = '';
        let gapIsShort = false;
        if (row.targetPct !== null && row.gap !== null) {
          if (row.gap === 0) {
            gapText = t('alloc.gapExact');
          } else if (Math.abs(row.pct - row.targetPct) <= 2) {
            gapText = t('alloc.gapClose');
          } else if (row.gap < 0) {
            gapText = t('alloc.gapShort', { amount: formatMoney(Math.abs(row.gap), 'VND') });
            gapIsShort = true;
          } else {
            gapText = t('alloc.gapOver', { amount: formatMoney(row.gap, 'VND') });
          }
        }

        return (
          <button
            key={row.id}
            type="button"
            data-testid={`alloc-bar-${row.id}`}
            onClick={() => onSelect(row)}
            className="w-full text-left px-4 py-3 min-h-11 flex flex-col gap-1.5 bg-card hover:bg-accent transition-colors cursor-pointer border-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            <div className="flex items-baseline gap-2 w-full">
              <span className="font-semibold text-sm text-foreground flex-1 min-w-0 truncate">
                {row.name}
              </span>
              <Amount value={row.vnd} currency="VND" size="sm" tone="neutral" />
            </div>

            <div className="relative h-2.5 rounded-full bg-muted w-full">
              {solidWidthPct > 0 && (
                <span
                  className={cn(
                    'absolute left-0 top-0 bottom-0 bg-primary',
                    pendingWidthPct > 0 ? 'rounded-l-full' : 'rounded-full',
                  )}
                  style={{ width: `${solidWidthPct}%` }}
                />
              )}
              {pendingWidthPct > 0 && (
                <span
                  className={cn(
                    'absolute top-0 bottom-0',
                    solidWidthPct > 0 ? 'rounded-r-full' : 'rounded-full',
                  )}
                  style={{
                    left: `${solidWidthPct}%`,
                    width: `${pendingWidthPct}%`,
                    backgroundImage:
                      'repeating-linear-gradient(135deg, color-mix(in srgb, var(--primary) 45%, transparent) 0 4px, transparent 4px 8px)',
                  }}
                />
              )}
              {row.targetPct !== null && (
                <span
                  data-testid={`alloc-tick-${row.id}`}
                  className="absolute -top-1 -bottom-1 w-[3px] rounded-sm bg-foreground"
                  style={{ left: `calc(${Math.min(100, Math.max(0, row.targetPct))}% - 1px)` }}
                />
              )}
            </div>

            <div className="flex items-baseline gap-2 w-full text-xs text-muted-foreground">
              <span className="flex-1 min-w-0 tabular-nums">{leftMeta}</span>
              {gapText !== '' && (
                <span
                  data-testid={`alloc-gap-${row.id}`}
                  className={cn(
                    'tabular-nums whitespace-nowrap',
                    gapIsShort ? 'text-foreground font-semibold' : 'text-muted-foreground font-normal',
                  )}
                >
                  {gapText}
                </span>
              )}
            </div>
          </button>
        );
      })}
    </div>
  );
}
