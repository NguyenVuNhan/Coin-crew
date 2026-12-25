import { useState, useId, useRef, useEffect, type ChangeEvent, type JSX, type FormEvent } from 'react';
import {
  BANK_APPS,
  BANKS,
  CURRENCIES,
  formatMoney,
  formatVnd,
  parseMoney,
  parseVnd,
  type CurrencyCode,
  type WalletDetailView,
  type WalletKind,
} from '@cc/core';
import { useLang } from '@cc/web-i18n';
import { useT } from '../copy';
import { useSetWalletCredit } from '@cc/web-capture/data/captureKeys';
import { useAddWallet, useUpdateWallet } from '@cc/web-data-access/personalMoney';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { Button } from '@cc/web-ui/components/Button';
import { Icon } from '@cc/web-ui/components/icons';
import { Input } from '@cc/web-ui/components/ui/input';
import { Label } from '@cc/web-ui/components/ui/label';
import { Switch } from '@cc/web-ui/components/ui/switch';
import { InlineError } from '@cc/web-ui/components/InlineError';
import { cn } from '@cc/web-ui/lib/utils';
import { AmountField, evaluateAmountExpression, formatKeypadValue } from '@cc/web-shared/components/AmountField';
import { BankPickerSheet } from '@cc/web-shared/components/BankPickerSheet';
import { CurrencyBadge } from '@cc/web-shared/components/CurrencyBadge';
import { CurrencyPickerSheet } from '@cc/web-shared/components/CurrencyPickerSheet';
import { WalletIcon, resolveWalletIcon } from '@cc/web-shared/components/WalletIcon';
import { WalletIconPickerSheet } from './WalletIconPickerSheet';
import { deviceBankApps } from '@cc/web-shared/lib/bankApps';
import { WalletAllocSection } from '@cc/web-allocation/components/WalletAllocSection';
import {
  caretAfterGrouping,
  formatMinorInput,
  groupAmountInput,
  isPlainAmountText,
  regroupForCurrency,
} from '@cc/web-util/amountInput';

export { walletIconClass } from '@cc/web-shared/components/WalletIcon';

const ZERO_TEXT_RE = /^(?:0+(?:[.,]0{1,2})?)?$/;

function startAmountText(wallet: WalletDetailView | undefined): string {
  return wallet
    ? groupAmountInput(formatMinorInput(wallet.startAmount, wallet.currency), '', wallet.currency)
    : '';
}

function startCostText(wallet: WalletDetailView | undefined): string {
  return wallet?.startCostVnd ? groupAmountInput(String(wallet.startCostVnd), '', 'VND') : '';
}

/** The field's new text with thousands dots. Written to the input here so React leaves the caret where we put it. */
function readGroupedAmount(
  e: ChangeEvent<HTMLInputElement>,
  previous: string,
  currency: CurrencyCode,
): string {
  const input = e.target;
  const raw = input.value;
  const grouped = groupAmountInput(raw, previous, currency);
  if (grouped !== raw) {
    const caret = caretAfterGrouping(raw, input.selectionStart ?? raw.length, grouped);
    input.value = grouped;
    input.setSelectionRange(caret, caret);
  }
  return grouped;
}

function bankCodeFromIcon(icon: string): string | null {
  if (!icon.startsWith('bank:')) return null;
  const appId = icon.slice(5);
  const app = [...BANK_APPS.ios, ...BANK_APPS.android].find((a) => a.appId === appId);
  if (app?.bankCode) return app.bankCode.toUpperCase();
  const bank = BANKS.find((b) => b.code.toLowerCase() === appId.toLowerCase());
  return bank ? bank.code.toUpperCase() : appId.toUpperCase();
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const KIND_LABEL_KEY = {
  everyday: 'wallets.everyday',
  investment: 'wallets.investment',
  saving: 'wallets.saving',
} as const;

export interface WalletFormProps {
  open: boolean;
  onClose: () => void;
  wallet?: WalletDetailView;
  /** Kind preselected when creating a wallet. */
  initialKind?: WalletKind;
  /** Called with the new wallet's id once a create finished. */
  onCreated?: (walletId: string) => void;
}

/** A wallet with entries may switch between everyday and saving (same balance logic); never to or from investment (issue 123 §18). */
function canSwitchLockedKind(current: string | undefined, next: string): boolean {
  if (current === undefined || current === next) return false;
  return (current === 'everyday' || current === 'saving') && (next === 'everyday' || next === 'saving');
}

export function WalletForm({
  open,
  onClose,
  wallet,
  initialKind,
  onCreated,
}: WalletFormProps): JSX.Element {
  const t = useT();
  const [lang] = useLang();
  const addWallet = useAddWallet();
  const updateWallet = useUpdateWallet();
  const setWalletCredit = useSetWalletCredit();

  const isEdit = Boolean(wallet);
  const locked = Boolean(wallet && wallet.entryCount > 0);

  const formId = useId();
  const nameId = useId();
  const amountId = useId();
  const amountErrorId = useId();
  const costVndId = useId();
  const creditLimitId = useId();
  const creditLimitSectionId = useId();
  const creditLimitErrorId = useId();
  const excludeId = useId();
  const goalToggleId = useId();
  const goalDateId = useId();

  const [name, setName] = useState(wallet?.name ?? '');
  const [kind, setKind] = useState<WalletKind>(wallet?.kind ?? initialKind ?? 'everyday');
  const [currency, setCurrency] = useState<CurrencyCode>(wallet?.currency ?? 'VND');
  const [amountText, setAmountText] = useState(() => startAmountText(wallet));
  const [costVndText, setCostVndText] = useState(() => startCostText(wallet));
  const [creditLimitText, setCreditLimitText] = useState('');
  const [creditLimitDirty, setCreditLimitDirty] = useState(false);
  const [creditLimitOpen, setCreditLimitOpen] = useState(isEdit);
  const creditLimitInputRef = useRef<HTMLInputElement>(null);
  const [icon, setIcon] = useState<string>(wallet?.icon ?? 'bg-avatar-5');
  const [linkedBankCode, setLinkedBankCode] = useState<string | null>(
    wallet?.linkedBankCode ?? null,
  );
  const [excludeFromReports, setExcludeFromReports] = useState<boolean>(
    Boolean(wallet?.excludeFromReports),
  );
  const [hasGoal, setHasGoal] = useState(Boolean(wallet?.savingGoal));
  const [goalAmountText, setGoalAmountText] = useState(() =>
    wallet?.savingGoal ? formatKeypadValue(wallet.savingGoal.targetAmount, wallet.currency) : '',
  );
  const [goalDate, setGoalDate] = useState(wallet?.savingGoal?.targetDate ?? '');
  /** Set once a create succeeded, so a retry after a failed credit limit update does not add the wallet again. */
  const [createdWalletId, setCreatedWalletId] = useState<string | null>(null);
  const [currencyPickerOpen, setCurrencyPickerOpen] = useState(false);
  const [iconPickerOpen, setIconPickerOpen] = useState(false);
  const [bankPickerOpen, setBankPickerOpen] = useState(false);

  const prevOpenRef = useRef(open);
  useEffect(() => {
    if (open && !prevOpenRef.current) {
      setName(wallet?.name ?? '');
      setKind(wallet?.kind ?? initialKind ?? 'everyday');
      setCurrency(wallet?.currency ?? 'VND');
      setAmountText(startAmountText(wallet));
      setCostVndText(startCostText(wallet));
      setCreditLimitText('');
      setCreditLimitDirty(false);
      setCreditLimitOpen(Boolean(wallet));
      setIcon(wallet?.icon ?? 'bg-avatar-5');
      setLinkedBankCode(wallet?.linkedBankCode ?? null);
      setExcludeFromReports(Boolean(wallet?.excludeFromReports));
      setHasGoal(Boolean(wallet?.savingGoal));
      setGoalAmountText(
        wallet?.savingGoal ? formatKeypadValue(wallet.savingGoal.targetAmount, wallet.currency) : '',
      );
      setGoalDate(wallet?.savingGoal?.targetDate ?? '');
      setCreatedWalletId(null);
      setCurrencyPickerOpen(false);
      setIconPickerOpen(false);
      setBankPickerOpen(false);
      addWallet.reset();
      updateWallet.reset();
      setWalletCredit.reset();
    }
    prevOpenRef.current = open;
  }, [open, wallet, initialKind, addWallet, updateWallet, setWalletCredit]);

  const isSaving = kind === 'saving';
  const goalAmount = hasGoal && goalAmountText.trim()
    ? evaluateAmountExpression(goalAmountText.trim(), currency)
    : null;
  const goalComplete = !isSaving || !hasGoal || (goalAmount !== null && DATE_RE.test(goalDate));

  const trimmedAmount = amountText.trim();
  const hasMinus = trimmedAmount.startsWith('-') || trimmedAmount.startsWith('−');
  const unsignedAmount = hasMinus ? trimmedAmount.slice(1).trim() : trimmedAmount;
  const isZeroAmount = !hasMinus && ZERO_TEXT_RE.test(unsignedAmount);
  let resolvedAmount: number | null = null;
  let isAmountValid = false;

  if (isZeroAmount) {
    resolvedAmount = 0;
    isAmountValid = true;
  } else if (hasMinus && ZERO_TEXT_RE.test(unsignedAmount) && unsignedAmount !== '') {
    resolvedAmount = 0;
    isAmountValid = true;
  } else if (!(hasMinus && unsignedAmount === '')) {
    const parsed = parseMoney(unsignedAmount, currency);
    if (parsed !== null) {
      resolvedAmount = hasMinus ? -parsed : parsed;
      isAmountValid = true;
    }
  }

  const showCostVnd = currency !== 'VND' && resolvedAmount !== null && resolvedAmount !== 0;
  const trimmedCostVnd = costVndText.trim();
  let resolvedCostVnd: number | null = null;
  let isCostVndValid = true;

  if (showCostVnd && trimmedCostVnd !== '') {
    const parsedCost = parseVnd(trimmedCostVnd);
    if (parsedCost !== null) {
      resolvedCostVnd = parsedCost;
    } else {
      isCostVndValid = false;
    }
  }

  const resolvedIcon = resolveWalletIcon(icon);
  const isCashWallet =
    resolvedIcon.kind === 'basic' &&
    (resolvedIcon.glyph === 'cash' || resolvedIcon.glyph === 'coins');
  const showCreditLimit = !isCashWallet && kind === 'everyday';

  const trimmedCreditLimit = creditLimitText.trim();
  let resolvedCreditLimit: number | null = null;
  let isCreditLimitValid = true;
  if (showCreditLimit && trimmedCreditLimit !== '') {
    if (ZERO_TEXT_RE.test(trimmedCreditLimit)) {
      resolvedCreditLimit = 0;
    } else {
      const parsedLimit = parseMoney(trimmedCreditLimit, currency);
      if (parsedLimit !== null) {
        resolvedCreditLimit = parsedLimit;
      } else {
        isCreditLimitValid = false;
      }
    }
  }

  const trimmedName = name.trim();
  const canSubmit =
    trimmedName.length >= 1 &&
    trimmedName.length <= 40 &&
    isAmountValid &&
    resolvedAmount !== null &&
    isCostVndValid &&
    (!showCostVnd || resolvedCostVnd !== null) &&
    isCreditLimitValid &&
    goalComplete;

  const isPending =
    addWallet.isPending || updateWallet.isPending || setWalletCredit.isPending;
  const activeError =
    (isEdit ? updateWallet.error : addWallet.error) ?? setWalletCredit.error;
  const currencyInfo = CURRENCIES[currency];
  const currencyName = lang === 'vi' ? currencyInfo.nameVi : currencyInfo.nameEn;

  const bankApps = isEdit ? deviceBankApps() : [];
  const selectedBankApp =
    isEdit && linkedBankCode
      ? (bankApps.find((a) => a.bankCode?.toUpperCase() === linkedBankCode.toUpperCase()) ?? null)
      : null;
  const linkedBankName = linkedBankCode
    ? (BANKS.find((b) => b.code.toUpperCase() === linkedBankCode.toUpperCase())?.shortName ??
      linkedBankCode)
    : null;

  const savingGoalInput =
    isSaving && hasGoal && goalAmount !== null
      ? { targetAmount: goalAmount, targetDate: goalDate }
      : null;

  const finishCreate = (walletId: string) => {
    if (showCreditLimit && resolvedCreditLimit !== null) {
      setWalletCredit.mutate({ walletId, creditLimit: resolvedCreditLimit }, { onSuccess: onClose });
      return;
    }
    onClose();
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!canSubmit || isPending || resolvedAmount === null) return;

    if (!wallet && createdWalletId) {
      finishCreate(createdWalletId);
      return;
    }

    if (wallet) {
      updateWallet.mutate(
        {
          id: wallet.id,
          input: {
            name: trimmedName,
            startAmount: resolvedAmount,
            startCostVnd: showCostVnd ? resolvedCostVnd : null,
            icon,
            excludeFromReports,
            linkedBankCode,
            ...(locked
              ? kind !== wallet.kind && canSwitchLockedKind(wallet.kind, kind)
                ? { kind }
                : {}
              : { kind, currency }),
            ...(isSaving ? { savingGoal: savingGoalInput } : {}),
          },
        },
        {
          onSuccess: () => {
            if (showCreditLimit && (creditLimitDirty || resolvedCreditLimit !== null)) {
              setWalletCredit.mutate(
                { walletId: wallet.id, creditLimit: resolvedCreditLimit },
                { onSuccess: onClose },
              );
              return;
            }
            onClose();
          },
        },
      );
      return;
    }

    const derivedBankCode = bankCodeFromIcon(icon);
    addWallet.mutate(
      {
        name: trimmedName,
        kind,
        currency,
        startAmount: resolvedAmount,
        startCostVnd: showCostVnd ? resolvedCostVnd : null,
        icon,
        excludeFromReports,
        ...(derivedBankCode ? { linkedBankCode: derivedBankCode } : {}),
        ...(isSaving ? { savingGoal: savingGoalInput } : {}),
      },
      {
        onSuccess: (res) => {
          const newId = res?.wallet?.id;
          if (!newId) {
            onClose();
            return;
          }
          setCreatedWalletId(newId);
          onCreated?.(newId);
          finishCreate(newId);
        },
      },
    );
  };

  return (
    <>
      <Sheet
        open={open}
        onClose={onClose}
        title={isEdit ? t('walletForm.editTitle') : t('walletForm.newTitle')}
        footer={
          <Button
            type="submit"
            form={formId}
            variant="primary"
            block
            loading={isPending}
            disabled={!canSubmit || isPending}
            data-testid="wallet-form-submit"
          >
            {isEdit ? t('walletForm.save') : t('walletForm.create')}
          </Button>
        }
      >
        <form
          id={formId}
          className="fsl-wallet-form flex flex-col gap-4"
          data-testid="wallet-form"
          noValidate
          onSubmit={handleSubmit}
        >
          {/* Row 1: Logo + Wallet Name */}
          <div className="fsl-field flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor={nameId}>{t('walletForm.name')}</Label>
              <span className="text-xs text-muted-foreground tabular-nums">
                {`${name.length}/40`}
              </span>
            </div>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                data-testid="wallet-form-icon-trigger"
                aria-label={t('walletForm.changeIcon')}
                onClick={() => setIconPickerOpen(true)}
                className="relative size-11 min-h-11 min-w-11 shrink-0 rounded-xl grid place-items-center cursor-pointer transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <WalletIcon icon={icon} size="md" />
                <span
                  aria-hidden="true"
                  className="absolute -bottom-0.5 -right-0.5 size-4 rounded-full bg-card border border-border grid place-items-center text-muted-foreground"
                >
                  <Icon name="edit" size={10} />
                </span>
              </button>
              <Input
                id={nameId}
                data-testid="wallet-form-name"
                maxLength={40}
                autoComplete="off"
                className="fsl-input flex-1 text-base"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
          </div>

          {/* Wallet kind */}
          <div className="fsl-field flex flex-col gap-1.5">
            <Label>{t('walletForm.kind')}</Label>
            <div
              className="grid grid-cols-3 gap-2"
              role="group"
              aria-label={t('walletForm.kind')}
            >
              {(['everyday', 'investment', 'saving'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  disabled={locked && !canSwitchLockedKind(wallet?.kind, k)}
                  data-testid={`wallet-form-kind-${k}`}
                  aria-pressed={kind === k}
                  onClick={() => setKind(k)}
                  className={cn(
                    'min-h-11 rounded-xl border px-3 text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed',
                    kind === k
                      ? 'border-primary bg-secondary text-secondary-foreground'
                      : 'border-border bg-card text-foreground hover:bg-muted',
                  )}
                >
                  {t(KIND_LABEL_KEY[k])}
                </button>
              ))}
            </div>
          </div>

          {isSaving && (
            <div className="fsl-field flex flex-col gap-1.5" data-testid="wallet-form-goal">
              <div className="flex min-h-11 items-center justify-between gap-3">
                <Label htmlFor={goalToggleId}>{t('walletForm.goalTarget')}</Label>
                <Switch
                  id={goalToggleId}
                  data-testid="wallet-form-goal-target"
                  checked={hasGoal}
                  onCheckedChange={setHasGoal}
                />
              </div>
              {hasGoal && (
                <div className="flex flex-col gap-3 pt-1">
                  <AmountField
                    label={t('walletForm.goalAmount')}
                    testId="wallet-form-goal-amount"
                    inputTestId="wallet-form-goal-amount-input"
                    currency={currency}
                    value={goalAmountText}
                    onChange={setGoalAmountText}
                  />
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor={goalDateId}>{t('walletForm.goalDate')}</Label>
                    <Input
                      id={goalDateId}
                      data-testid="wallet-form-goal-date"
                      type="date"
                      className="fsl-input text-base min-h-11 tabular-nums"
                      value={goalDate}
                      onChange={(e) => setGoalDate(e.target.value)}
                    />
                  </div>
                </div>
              )}

            </div>
          )}

          {/* Row 2: Currency */}
          <div className="fsl-field flex flex-col gap-1.5">
            <Label>{t('walletForm.currency')}</Label>
            <button
              type="button"
              disabled={locked}
              data-testid="wallet-form-currency-trigger"
              onClick={() => setCurrencyPickerOpen(true)}
              className="min-h-12 w-full rounded-xl border border-border bg-card px-3 py-2 flex items-center justify-between gap-3 text-left transition-colors hover:bg-muted cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="flex items-center gap-3 min-w-0">
                <CurrencyBadge code={currency} size="sm" />
                <span className="flex flex-col min-w-0">
                  <span className="text-sm font-semibold text-foreground truncate">
                    {currencyName}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {`${currency} · ${currencyInfo.symbol}`}
                  </span>
                </span>
              </span>
              {!locked && (
                <Icon name="chevronRight" size={18} className="text-muted-foreground shrink-0" />
              )}
            </button>
            {locked && (
              <p className="m-0 text-xs text-muted-foreground">{t('walletForm.lockedHint')}</p>
            )}
          </div>

          {/* Row 3: Starting balance + conditional VND cost basis */}
          <div className="fsl-field flex flex-col gap-1.5">
            <Label htmlFor={amountId}>{t('walletForm.startAmount')}</Label>
            <div className="relative">
              <Input
                id={amountId}
                data-testid="wallet-form-amount"
                type="text"
                inputMode="text"
                placeholder="0"
                className="fsl-input fsl-input--amount pr-14 text-base font-semibold tabular-nums"
                aria-describedby={!isAmountValid ? amountErrorId : undefined}
                value={amountText}
                onChange={(e) => setAmountText(readGroupedAmount(e, amountText, currency))}
              />
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm font-semibold text-muted-foreground select-none"
              >
                {currencyInfo.symbol}
              </span>
            </div>
            {trimmedAmount !== '' && !isPlainAmountText(trimmedAmount) && isAmountValid && resolvedAmount !== null && (
              <div className="fsl-amount-preview text-sm font-semibold tabular-nums text-muted-foreground">
                {formatMoney(resolvedAmount, currency)}
              </div>
            )}
            {!isAmountValid && (
              <div id={amountErrorId} role="alert" className="fsl-field-error text-sm text-danger">
                {t('expenseForm.amountInvalid')}
              </div>
            )}
          </div>

          {showCostVnd && (
            <div className="fsl-field flex flex-col gap-1.5">
              <Label htmlFor={costVndId}>{t('walletForm.startCostVnd')}</Label>
              <Input
                id={costVndId}
                data-testid="wallet-form-cost-vnd"
                type="text"
                inputMode="decimal"
                className="fsl-input fsl-input--amount text-base font-semibold tabular-nums"
                value={costVndText}
                onChange={(e) => setCostVndText(readGroupedAmount(e, costVndText, 'VND'))}
              />
              {trimmedCostVnd !== '' && !isPlainAmountText(trimmedCostVnd) && isCostVndValid && resolvedCostVnd !== null && (
                <div className="text-sm font-semibold tabular-nums text-muted-foreground">
                  {formatVnd(resolvedCostVnd)}
                </div>
              )}
              {!isCostVndValid ? (
                <div role="alert" className="fsl-field-error text-sm text-danger">
                  {t('expenseForm.amountInvalid')}
                </div>
              ) : (
                <div className="fsl-field-hint text-sm text-muted-foreground">
                  {t('walletForm.startCostVndHint')}
                </div>
              )}
            </div>
          )}

          {/* Credit limit (optional, hidden for cash/investment wallets) */}
          {showCreditLimit &&
            (!creditLimitOpen ? (
              <button
                type="button"
                data-testid="wallet-form-credit-limit-add"
                aria-expanded={false}
                aria-controls={creditLimitSectionId}
                onClick={() => {
                  setCreditLimitOpen(true);
                  requestAnimationFrame(() => creditLimitInputRef.current?.focus());
                }}
                className="min-h-11 w-full rounded-xl border border-dashed border-border bg-card px-3.5 py-2.5 flex items-center gap-2 text-left text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Icon name="plus" size={16} className="shrink-0" />
                <span>{t('walletForm.addCreditLimit')}</span>
              </button>
            ) : (
              <div id={creditLimitSectionId} className="fsl-field flex flex-col gap-1.5">
                <Label htmlFor={creditLimitId}>{t('walletForm.creditLimit')}</Label>
                <Input
                  ref={creditLimitInputRef}
                  id={creditLimitId}
                  data-testid="wallet-form-credit-limit"
                  type="text"
                  inputMode={CURRENCIES[currency].decimals === 0 ? 'numeric' : 'decimal'}
                  className="fsl-input fsl-input--amount text-base font-semibold tabular-nums"
                  aria-describedby={!isCreditLimitValid ? creditLimitErrorId : undefined}
                  value={creditLimitText}
                  onChange={(e) => {
                    setCreditLimitText(readGroupedAmount(e, creditLimitText, currency));
                    setCreditLimitDirty(true);
                  }}
                />
                {trimmedCreditLimit !== '' && !isPlainAmountText(trimmedCreditLimit) && isCreditLimitValid && resolvedCreditLimit !== null && (
                  <div className="fsl-amount-preview text-sm font-semibold tabular-nums text-muted-foreground">
                    {formatMoney(resolvedCreditLimit, currency)}
                  </div>
                )}
                {!isCreditLimitValid ? (
                  <div
                    id={creditLimitErrorId}
                    role="alert"
                    className="fsl-field-error text-sm text-danger"
                  >
                    {t('expenseForm.amountInvalid')}
                  </div>
                ) : (
                  <div className="fsl-field-hint text-xs text-muted-foreground">
                    {t('walletForm.creditLimitHint')}
                  </div>
                )}
              </div>
            ))}

          {/* Bank link (edit mode only) */}
          {isEdit && (
            <div className="fsl-field flex flex-col gap-1.5">
              <Label>{t('walletForm.bankLink')}</Label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  data-testid="wallet-form-bank-link"
                  onClick={() => setBankPickerOpen(true)}
                  className="min-h-11 flex-1 rounded-xl border border-border bg-card px-3 py-2 flex items-center justify-between gap-2 text-left transition-colors hover:bg-muted cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="text-sm font-medium text-foreground truncate">
                    {linkedBankName ?? t('walletForm.bankLinkNone')}
                  </span>
                  <Icon name="chevronRight" size={18} className="text-muted-foreground shrink-0" />
                </button>
                {linkedBankCode && (
                  <Button
                    type="button"
                    variant="ghost"
                    data-testid="wallet-form-bank-clear"
                    onClick={() => setLinkedBankCode(null)}
                  >
                    {t('walletForm.bankLinkClear')}
                  </Button>
                )}
              </div>
            </div>
          )}

          <div className="flex min-h-11 items-center justify-between gap-3">
            <Label htmlFor={excludeId}>{t('walletForm.includeInReports')}</Label>
            <Switch
              id={excludeId}
              data-testid="wallet-form-exclude-reports"
              checked={!excludeFromReports}
              onCheckedChange={(checked) => setExcludeFromReports(!checked)}
            />
          </div>

          {activeError && <InlineError error={activeError} />}
        </form>
        {wallet && <WalletAllocSection walletId={wallet.id} />}
      </Sheet>

      <CurrencyPickerSheet
        open={currencyPickerOpen}
        onClose={() => setCurrencyPickerOpen(false)}
        value={currency}
        onSelect={(next) => {
          setAmountText((text) => regroupForCurrency(text, currency, next));
          setCreditLimitText((text) => regroupForCurrency(text, currency, next));
          setCurrency(next);
        }}
      />

      <WalletIconPickerSheet
        open={iconPickerOpen}
        onClose={() => setIconPickerOpen(false)}
        value={icon}
        onSelect={setIcon}
      />

      {isEdit && (
        <BankPickerSheet
          open={bankPickerOpen}
          onClose={() => setBankPickerOpen(false)}
          apps={bankApps}
          recent={selectedBankApp}
          onPick={(app) => {
            if (app.bankCode) setLinkedBankCode(app.bankCode.toUpperCase());
            setBankPickerOpen(false);
          }}
        />
      )}
    </>
  );
}
