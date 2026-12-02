import { useEffect, useMemo, useRef, useState, type JSX } from 'react';
import { useParams } from 'react-router';
import { formatMoney } from '@cc/core';
import { useLang, useT } from '@cc/web-i18n';
import { useLoanFund, useLoans, useSaveLoanFund } from '@cc/web-data-access/contractLoans';
import { useWalletDetails } from '@cc/web-data-access/personalMoney';
import { Button } from '@cc/web-ui/components/Button';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { Pill } from '@cc/web-ui/components/Pill';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { SkeletonList } from '@cc/web-ui/components/Skeleton';
import { Snackbar } from '@cc/web-ui/components/Snackbar';
import { Icon } from '@cc/web-ui/components/icons';
import { Input } from '@cc/web-ui/components/ui/input';
import { Label } from '@cc/web-ui/components/ui/label';
import { Screen } from '../components/Screen';
import {
  formatLoanRatePct,
  latestLoanRate,
  microToInput,
  parsePctToMicro,
} from '../components/loans/loanRates';

export function LoanFundScreen(): JSX.Element {
  const { walletId } = useParams<{ walletId: string }>();
  const t = useT();
  const [lang] = useLang();

  const fundQuery = useLoanFund(walletId);
  const saveFund = useSaveLoanFund(walletId ?? '');
  const loansQuery = useLoans();
  const walletsQuery = useWalletDetails();

  const [sheetOpen, setSheetOpen] = useState(false);
  const [monthsText, setMonthsText] = useState('12');
  const [stressText, setStressText] = useState(() => microToInput(20_000, lang));
  const [toast, setToast] = useState<string | null>(null);
  const monthsInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(id);
  }, [toast]);

  const wallet = useMemo(
    () => (walletsQuery.data?.wallets ?? []).find((w) => w.id === walletId) ?? null,
    [walletsQuery.data?.wallets, walletId],
  );
  const linkedLoan = useMemo(
    () =>
      (loansQuery.data?.loans ?? []).find(
        (l) => l.fundWalletId === walletId && l.paidBy === 'owner' && !l.archivedAt,
      ) ?? null,
    [loansQuery.data?.loans, walletId],
  );

  const title = wallet?.name ?? t('loans.houseFund');
  const backHref = linkedLoan ? `/loans/${encodeURIComponent(linkedLoan.id)}` : '/allocation/plans';

  if (fundQuery.isPending) {
    return (
      <Screen title={title} back={backHref}>
        <SkeletonList rows={4} />
      </Screen>
    );
  }

  if (fundQuery.error || !fundQuery.data || !walletId) {
    return (
      <Screen title={title} back={backHref}>
        <InlineError error={fundQuery.error} onRetry={fundQuery.refetch} />
      </Screen>
    );
  }

  const fund = fundQuery.data;

  const openEditSheet = () => {
    setMonthsText(String(fund.coverMonths));
    setStressText(microToInput(fund.stressMicro, lang));
    saveFund.reset();
    setSheetOpen(true);
  };

  const parsedMonths = (() => {
    const n = Number(monthsText.trim());
    if (!Number.isInteger(n) || n < 1 || n > 120) return null;
    return n;
  })();
  const parsedStressMicro = parsePctToMicro(stressText);
  const canSave = parsedMonths !== null && parsedStressMicro !== null;

  const latestRate = linkedLoan ? latestLoanRate(linkedLoan.rates) : null;
  const baseRateMicro = latestRate ? latestRate.partAMicro + latestRate.partBMicro : null;

  const handleSave = () => {
    if (!canSave || saveFund.isPending) return;
    saveFund.mutate(
      {
        coverMonths: parsedMonths,
        stressMicro: parsedStressMicro,
      },
      {
        onSuccess: () => {
          setSheetOpen(false);
          setToast(t('loans.fundSaved'));
        },
      },
    );
  };

  return (
    <Screen title={title} back={backHref}>
      <div className="flex flex-col gap-4 w-full pb-4">
        {/* Fund summary card */}
        <div className="rounded-xl bg-card border border-border p-5 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <div className="text-sm font-medium text-muted-foreground">{t('loans.fundInWallet')}</div>
            <Pill
              tone={fund.have >= fund.target ? 'success' : 'warning'}
              data-testid="loan-fund-verdict"
            >
              {fund.have > fund.target
                ? t('loans.fundVerdictOk', { amount: formatMoney(fund.have - fund.target, 'VND') })
                : fund.have === fund.target
                  ? t('loans.fundVerdictExact')
                  : t('loans.fundVerdictShort', {
                      amount: formatMoney(fund.target - fund.have, 'VND'),
                    })}
            </Pill>
          </div>
          <div
            data-testid="loan-fund-have"
            className="text-3xl font-bold leading-tight tabular-nums text-foreground"
          >
            {formatMoney(fund.have, 'VND')}
          </div>

          <div className="divide-y divide-border text-sm mt-2">
            <div className="flex items-baseline justify-between gap-2 py-2.5">
              <span className="text-muted-foreground">
                {t('loans.coverSub', {
                  months: String(fund.coverMonths),
                  stress: formatLoanRatePct(fund.stressMicro, lang),
                })}
              </span>
              <span data-testid="loan-fund-cover" className="font-semibold text-foreground tabular-nums">
                {formatMoney(fund.cover, 'VND')}
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-2 py-2.5">
              <span className="text-muted-foreground">{t('loans.fundPrincipalCollected')}</span>
              <span
                data-testid="loan-fund-collected"
                className="font-semibold text-foreground tabular-nums"
              >
                {formatMoney(fund.collected, 'VND')}
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-2 py-2.5 last:pb-0">
              <span className="text-muted-foreground">{t('loans.fundTarget')}</span>
              <span
                data-testid="loan-fund-target"
                className="font-semibold text-foreground tabular-nums"
              >
                {formatMoney(fund.target, 'VND')}
              </span>
            </div>
          </div>

          <p className="m-0 pt-2 text-xs text-muted-foreground">{t('loans.fundTargetAutoNote')}</p>
        </div>

        {/* How target is calculated */}
        <section className="flex flex-col gap-2">
          <h2 className="m-0 px-1 text-sm font-semibold text-muted-foreground">
            {t('loans.fundCalcTitle')}
          </h2>
          <div className="rounded-xl bg-card divide-y divide-border overflow-hidden">
            <button
              type="button"
              data-testid="loan-fund-months"
              onClick={openEditSheet}
              className="flex items-center justify-between gap-3 w-full min-h-14 px-4 py-3 text-left bg-transparent border-0 hover:bg-accent cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <div className="flex-1 min-w-0">
                <div className="font-semibold text-sm text-foreground">
                  {t('loans.fundCoverMonthsTitle')}
                </div>
                <div className="text-xs text-muted-foreground">{t('loans.fundCoverMonthsSub')}</div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="font-semibold text-sm text-foreground tabular-nums">
                  {t('loans.fundCoverMonthsValue', { months: String(fund.coverMonths) })}
                </span>
                <Icon name="edit" size={16} className="text-muted-foreground" />
              </div>
            </button>

            <button
              type="button"
              data-testid="loan-fund-stress"
              onClick={openEditSheet}
              className="flex items-center justify-between gap-3 w-full min-h-14 px-4 py-3 text-left bg-transparent border-0 hover:bg-accent cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <div className="flex-1 min-w-0">
                <div className="font-semibold text-sm text-foreground">
                  {t('loans.fundStressTitle')}
                </div>
                <div className="text-xs text-muted-foreground">{t('loans.fundStressSub')}</div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="font-semibold text-sm text-foreground tabular-nums">
                  {`+${formatLoanRatePct(fund.stressMicro, lang)}%`}
                </span>
                <Icon name="edit" size={16} className="text-muted-foreground" />
              </div>
            </button>
          </div>
        </section>

        <Button
          variant="ghost"
          block
          href={`/wallets/${encodeURIComponent(walletId)}`}
          data-testid="loan-fund-open-wallet"
        >
          {t('loans.fundOpenWallet')}
        </Button>
      </div>

      {/* Edit cover months & stress sheet */}
      <Sheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title={t('loans.fundSheetTitle')}
        initialFocusRef={monthsInputRef}
      >
        <div data-testid="loan-fund-sheet" className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="loan-fund-months-input">{t('loans.fundSheetMonthsLabel')}</Label>
            <Input
              ref={monthsInputRef}
              id="loan-fund-months-input"
              data-testid="loan-fund-months-input"
              type="text"
              inputMode="numeric"
              value={monthsText}
              onChange={(e) => setMonthsText(e.target.value)}
              className="text-base font-semibold tabular-nums text-right min-h-11 rounded-xl"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="loan-fund-stress-input">{t('loans.fundSheetStressLabel')}</Label>
            <Input
              id="loan-fund-stress-input"
              data-testid="loan-fund-stress-input"
              type="text"
              inputMode="decimal"
              value={stressText}
              onChange={(e) => setStressText(e.target.value)}
              className="text-base font-semibold tabular-nums text-right min-h-11 rounded-xl"
            />
          </div>

          {baseRateMicro !== null && parsedMonths !== null && parsedStressMicro !== null && (
            <p className="m-0 text-xs text-muted-foreground leading-relaxed tabular-nums">
              {t('loans.fundSheetFormula', {
                months: String(parsedMonths),
                base: formatLoanRatePct(baseRateMicro, lang),
                stress: formatLoanRatePct(parsedStressMicro, lang),
                total: formatLoanRatePct(baseRateMicro + parsedStressMicro, lang),
              })}
            </p>
          )}

          {saveFund.error && <InlineError error={saveFund.error} />}

          <Button
            type="button"
            variant="primary"
            block
            data-testid="loan-fund-save"
            disabled={!canSave || saveFund.isPending}
            loading={saveFund.isPending}
            onClick={handleSave}
          >
            {t('loans.fundSave')}
          </Button>
        </div>
      </Sheet>

      {toast && <Snackbar message={toast} />}
    </Screen>
  );
}
