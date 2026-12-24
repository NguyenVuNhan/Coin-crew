import { useState, useEffect, useRef } from 'react';
import { BANKS, normalizeName } from '@cc/core';
import { toTransferNote } from '@cc/core-groups';
import { cn } from '@cc/web-ui/lib/utils';
import { useT } from '../copy';
import { Input } from '@cc/web-ui/components/ui/input';
import { Label } from '@cc/web-ui/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@cc/web-ui/components/ui/popover';
import { Sheet } from '@cc/web-ui/components/Sheet';
import { useMinWidth640 } from '@cc/web-ui/components/ui/responsive-sheet';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@cc/web-ui/components/ui/command';
import { ChevronDown } from 'lucide-react';

export interface BankFieldsValue {
  bin: string;
  accountNumber: string;
  holderName: string;
}

const POPULAR_BINS = [
  '970436', // Vietcombank
  '970407', // Techcombank
  '970422', // MBBank
  '970415', // VietinBank
  '970418', // BIDV
  '970416', // ACB
  '970432', // VPBank
  '970423', // TPBank
  '970403', // Sacombank
  '970443', // SHB
  '970441', // VIB
];

const POPULAR_BANKS = POPULAR_BINS.map((bin) =>
  BANKS.find((b) => b.bin === bin),
).filter((b): b is NonNullable<typeof b> => Boolean(b));

const ALL_BANKS_SORTED = [...BANKS].sort((a, b) =>
  a.shortName.localeCompare(b.shortName),
);

export function BankFields({
  value,
  onChange,
}: {
  value: BankFieldsValue;
  onChange(v: BankFieldsValue): void;
}) {
  const t = useT();
  const isWide = useMinWidth640();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [rawHolderName, setRawHolderName] = useState(value.holderName);
  const accountRef = useRef<HTMLInputElement | null>(null);

  const selectedBank = BANKS.find((b) => b.bin === value.bin);

  useEffect(() => {
    setRawHolderName(value.holderName);
  }, [value.holderName]);

  const handleHolderChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const text = e.target.value;
    setRawHolderName(text);
    onChange({ ...value, holderName: text });
  };

  const handleHolderBlur = () => {
    const converted = toTransferNote(rawHolderName, 50);
    setRawHolderName(converted);
    onChange({ ...value, holderName: converted });
  };

  const closeChooser = () => {
    setOpen(false);
    setQuery('');
  };

  const handleSelectBank = (bin: string) => {
    onChange({ ...value, bin });
    closeChooser();
    if (isWide) {
      accountRef.current?.focus();
    }
  };

  const renderBankItem = (b: (typeof BANKS)[number], prefix: 'pop' | 'all') => (
    <CommandItem
      key={`${prefix}-${b.bin}`}
      value={`${prefix}-${b.bin}`}
      keywords={[b.shortName, b.name, b.code]}
      data-checked={b.bin === value.bin}
      onSelect={() => handleSelectBank(b.bin)}
      className="min-h-11 text-base"
    >
      <span className="flex min-w-0 flex-col">
        <span className="font-semibold truncate">{b.shortName}</span>
        <span className="text-sm text-muted-foreground truncate">{b.name}</span>
      </span>
    </CommandItem>
  );

  const renderBankList = (listClassName: string) => (
    <Command
      className={cn(
        !isWide &&
          'bg-transparent p-0 [&_[data-slot=command-input-wrapper]]:p-0 [&_[data-slot=input-group]]:h-11 [&_[data-slot=input-group]]:min-h-11 [&_[data-slot=input-group]]:rounded-xl [&_[data-slot=input-group]]:border [&_[data-slot=input-group]]:border-input [&_[data-slot=input-group]]:bg-card [&_[cmdk-group-heading]]:px-0',
      )}
      filter={(itemValue, search, keywords) =>
        normalizeName([...(keywords ?? [])].join(' ')).includes(normalizeName(search)) ? 1 : 0
      }
    >
      <CommandInput
        value={query}
        onValueChange={setQuery}
        placeholder={t('bank.search')}
        className={cn('text-base', !isWide && 'h-11 min-h-11')}
      />
      <CommandList className={listClassName}>
        <CommandEmpty>{t('bank.noResults')}</CommandEmpty>
        {query.trim() === '' && (
          <CommandGroup heading={t('bank.popular')}>
            {POPULAR_BANKS.map((b) => renderBankItem(b, 'pop'))}
          </CommandGroup>
        )}
        <CommandGroup heading={t('bank.allBanks')}>
          {ALL_BANKS_SORTED.map((b) => renderBankItem(b, 'all'))}
        </CommandGroup>
      </CommandList>
    </Command>
  );

  const trigger = (
    <button
      type="button"
      id="fsl-bank-select"
      role="combobox"
      aria-expanded={open}
      aria-haspopup={isWide ? undefined : 'dialog'}
      onClick={isWide ? undefined : () => setOpen(true)}
      className={cn(
        'fsl-bank-fields__select h-11 w-full rounded-xl border border-input bg-card px-3 text-base text-left flex items-center justify-between gap-2 outline-none transition-colors focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50',
      )}
    >
      {selectedBank ? (
        <span className="truncate">{`${selectedBank.shortName} — ${selectedBank.name}`}</span>
      ) : (
        <span className="text-muted-foreground">{t('bank.choose')}</span>
      )}
      <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
    </button>
  );

  return (
    <div className={cn('fsl-bank-fields flex flex-col gap-4 w-full')}>
      <div className={cn('fsl-bank-fields__group flex flex-col gap-1.5')}>
        <Label htmlFor="fsl-bank-select" className={cn('fsl-bank-fields__label text-foreground')}>
          {t('bank.bank')}
        </Label>
        {isWide ? (
          <Popover
            open={open}
            onOpenChange={(next) => {
              if (next) {
                setOpen(true);
              } else {
                closeChooser();
              }
            }}
          >
            <PopoverTrigger asChild>{trigger}</PopoverTrigger>
            <PopoverContent
              className="w-(--radix-popover-trigger-width) p-0"
              align="start"
              collisionPadding={8}
            >
              {renderBankList(
                'max-h-[min(18rem,calc(var(--radix-popover-content-available-height)-3.5rem))]',
              )}
            </PopoverContent>
          </Popover>
        ) : (
          <>
            {trigger}
            <Sheet
              open={open}
              onClose={closeChooser}
              title={t('bank.choose')}
              autoFocusField
              finalFocusRef={accountRef}
              className="fsl-bank-fields__sheet"
            >
              {renderBankList('max-h-none')}
            </Sheet>
          </>
        )}
      </div>

      <div className={cn('fsl-bank-fields__group flex flex-col gap-1.5')}>
        <Label htmlFor="fsl-bank-account-number" className={cn('fsl-bank-fields__label text-foreground')}>
          {t('bank.accountNumber')}
        </Label>
        <Input
          ref={accountRef}
          id="fsl-bank-account-number"
          type="text"
          inputMode="numeric"
          pattern="\d*"
          maxLength={19}
          value={value.accountNumber}
          onChange={(e) => {
            const digitsOnly = e.target.value.replace(/\D/g, '').slice(0, 19);
            onChange({ ...value, accountNumber: digitsOnly });
          }}
          className={cn('fsl-bank-fields__input')}
        />
      </div>

      <div className={cn('fsl-bank-fields__group flex flex-col gap-1.5')}>
        <Label htmlFor="fsl-bank-holder-name" className={cn('fsl-bank-fields__label text-foreground')}>
          {t('bank.holderName')}
        </Label>
        <span id="fsl-bank-holder-hint" className={cn('fsl-bank-fields__hint text-sm text-muted-foreground')}>
          {t('bank.holderHint')}
        </span>
        <Input
          id="fsl-bank-holder-name"
          type="text"
          aria-describedby="fsl-bank-holder-hint"
          autoCapitalize="characters"
          value={rawHolderName}
          onChange={handleHolderChange}
          onBlur={handleHolderBlur}
          className={cn('fsl-bank-fields__input')}
        />
      </div>
    </div>
  );
}
