
export type ReasonCode =
  | 'fixed'
  | 'fixed_rule'
  | 'bill'
  | 'priority_fund'
  | 'on_target'
  | 'under'
  | 'over'
  | 'recurring'
  | 'not_in_plan'
  | 'short';

export interface SuggestLine {
  key: string;
  section: 'fixed' | 'bills' | 'split';
  kindId: string | null;
  walletId: string | null;
  amount: number;
  reason: ReasonCode;
  pctOff?: number;
  locked: boolean;
}

export interface RuleAdvice {
  ruleId: string;
  kindId: string;
  current: number;
  suggested: number;
}

export interface Suggestion {
  total: number;
  lines: SuggestLine[];
  transfers: {
    walletId: string;
    amount: number;
    parts: { kindId: string | null; amount: number }[];
  }[];
  advice: RuleAdvice[];
}
