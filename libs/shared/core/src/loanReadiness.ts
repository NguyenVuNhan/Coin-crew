
export interface AnnualCoverage {
  id: string;
  date: string;
  outstanding: number;
  covered: number;
  /** Amount lacking funds on the original deadline. */
  shortfall: number;
  /** Amount still needed today for a due or overdue bill. Zero for future bills. */
  cashNeededNow: number;
}

export type ReadinessReason =
  | 'missing-schedule'
  | 'unfunded-annual-bill'
  | 'insufficient-funds'
  | 'inconsistent-schedule'
  | 'projection-out-of-range';

export interface PayoffProjection {
  readyOn: string | null;
  reason: ReadinessReason | null;
  projectionGap: Pick<AnnualCoverage, 'id' | 'date' | 'shortfall'> | null;
  payoffShortfall: number | null;
}

export interface ReadinessResult extends PayoffProjection {
  monthlyRemaining: number;
  annualGaps: AnnualCoverage[];
  latestMaturity: string | null;
  maxMonths: number | null;
  /** Calendar days for a sub-month window, including zero for an overdue cutoff. */
  maxDays: number | null;
  /** Annual schedule missing or the estimate extends past its last entered row. */
  scheduleIncomplete: boolean;
}
