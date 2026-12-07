import { describe, expect, it } from 'vitest';
import { en } from '../en';
import { vi } from '../vi';

describe('Loan planner v3 i18n keys', () => {
  const requiredKeys = [
    'loans.planner.title',
    'loans.planner.saveInterest',
    'loans.planner.payPrincipal',
    'loans.planner.depositHint',
    'loans.planner.projectedEnd',
    'loans.planner.byContract',
    'loans.planner.totalRemainingInterest',
    'loans.planner.upcomingInterest',
    'loans.planner.shortInterest',
    'loans.planner.shortRequiredPrincipal',
    'loans.planner.quickCalcTitle',
    'loans.planner.quickCalcNote',
    'loans.planner.inPlanPill',
    'loans.planner.notInPlanPill',
    'loans.planner.addToPlan',
    'loans.planner.editInPlan',
    'loans.planner.perPaydayFixed',
    'loans.planner.perPaydayPercent',
    'loans.planner.recordSavedBefore',
    'loans.planner.recordSavedBeforeAmount',
    'loans.planner.recordSavedBeforeHint',
    'loans.planner.minPrincipal',
    'loans.planner.noFundWallet',
    'loans.planner.pickFundWallet',
    'loans.planner.billSavedOf',
    'loans.planner.billReachedNext',
    'loans.planner.coveredThenNext',
    'loans.planner.savedNow',
    'loans.endLumpContractMeta',
    'loans.recordInterestFor',
    'wallet.goalBillCovered',
    'alloc.rowInterestTitle',
    'alloc.rowPrincipalTitle',
    'loans.formMinPrincipalPerYear',
    'loans.formCreateSavingWallet',
    'loans.formNoSavingWallets',
    'loans.viewPaid',
    'loans.intervalEveryMonths',
    'loans.intervalEveryYears',
    'alloc.loanSummary.incomeActual',
    'alloc.loanSummary.incomeEstimate',
    'alloc.loanSummary.paydayInterest',
    'alloc.loanSummary.estimateInterest',
    'alloc.loanSummary.paydayPrincipal',
    'alloc.loanSummary.estimatePrincipal',
    'alloc.loanSummary.paydayAssets',
    'alloc.loanSummary.estimateAssets',
    'alloc.loanSummary.depositBefore',
    'alloc.loanSummary.coverOk',
    'alloc.loanSummary.coverTopUp',
    'alloc.loanSummary.shortSuffix',
  ] as const;

  it('defines all planner v3 keys in both vi and en', () => {
    for (const key of requiredKeys) {
      expect(vi[key as keyof typeof vi]).toBeDefined();
      expect(en[key as keyof typeof en]).toBeDefined();
    }
  });

  it('uses the exact Vietnamese copy from the v3 spec', () => {
    expect(vi['loans.planner.depositHint' as keyof typeof vi]).toBe(
      'Gửi tiết kiệm kỳ hạn đáo hạn trước {date} (ví dụ {example})',
    );
    expect(vi['loans.planner.shortInterest' as keyof typeof vi]).toBe(
      'Chưa đủ để dành lãi · thiếu {amount}/tháng',
    );
    expect(vi['alloc.loanSummary.incomeEstimate' as keyof typeof vi]).toBe(
      'Thu nhập ước tính mỗi kỳ: {amount} (TB 3 tháng)',
    );
    expect(vi['alloc.loanSummary.coverOk' as keyof typeof vi]).toBe(
      '{wallet} đã đủ phần dự phòng {months} tháng lãi (lãi +{stress}) · không cần bổ sung dự phòng',
    );
    expect(vi['loans.intervalEveryMonths' as keyof typeof vi]).toBe('mỗi {n} tháng');
    expect(vi['loans.intervalEveryYears' as keyof typeof vi]).toBe('mỗi {n} năm');
  });
});
