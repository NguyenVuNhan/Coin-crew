/**
 * Contract (bank) loans — future schedule and prepayment fee.
 * Spec: docs/superpowers/specs/2026-12-02-loan-planner-design.md §5.3, §5.5.
 */

export interface ScheduleRow {
  date: string;
  payment: number;
  principal: number;
  interest: number;
  balanceAfter: number;
}

export interface LoanEndLump {
  date: string;
  amount: number;
}
