/** Query keys that every money write refreshes (`financialQueries.ts`). The hooks that read them live with their feature. */
export const DEPOSITS_KEY = ['me', 'personal', 'deposits'] as const;
export const RESERVATIONS_KEY = ['me', 'personal', 'reservations'] as const;
