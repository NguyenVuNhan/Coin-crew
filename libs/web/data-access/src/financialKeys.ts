/** Query keys that every money write refreshes (`financialQueries.ts`). The hooks that read them live with their feature. */
export const DEPOSITS_KEY = ['me', 'personal', 'deposits'] as const;

export const PERSONAL_SUMMARY_KEY = ['me', 'personal', 'summary'] as const;
export const PERSONAL_CATEGORIES_KEY = ['me', 'personal', 'categories'] as const;
export const PERSONAL_TAGS_KEY = ['me', 'personal', 'tags'] as const;
export const PERSONAL_LIST_KEY = ['me', 'personal', 'list'] as const;
export const PERSONAL_ENTRY_KEY = ['me', 'personal', 'entry'] as const;
export const PERSONAL_ASSETS_KEY = ['me', 'personal', 'assets'] as const;
export const PERSONAL_HOLDINGS_KEY = ['me', 'personal', 'holdings'] as const;
export const PERSONAL_GROUP_SETTINGS_KEY = ['me', 'personal', 'group-settings'] as const;
export const PERSONAL_BALANCE_CHECKS_KEY = ['me', 'personal', 'balance-checks'] as const;
export const PERSONAL_REPORT_KEY = ['me', 'personal', 'report'] as const;
export const PERSONAL_BUDGETS_KEY = ['me', 'personal', 'budgets'] as const;
export const PERSONAL_RECURRING_KEY = ['me', 'personal', 'recurring'] as const;
export const PERSONAL_PLANNED_KEY = ['me', 'personal', 'planned'] as const;
export const PERSONAL_FX_LAST_RATES_KEY = ['me', 'personal', 'fx', 'last-rates'] as const;
