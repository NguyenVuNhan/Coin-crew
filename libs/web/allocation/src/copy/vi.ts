import type { en } from './en';

// Vietnamese copy only this library uses. House style: the top of libs/web/i18n/src/vi.ts.
export const vi: Record<keyof typeof en, string> = {
  'alloc.paydayTitle': '{name} đã về', // REVIEW
  'alloc.paydayReady': 'Gợi ý theo kế hoạch “{plan}” đã sẵn sàng', // REVIEW
  'alloc.freeTitle': 'Có tiền rảnh?', // REVIEW
  'alloc.freePlaceholder': 'Nhập số tiền', // REVIEW
  'alloc.freeAction': 'Chia', // REVIEW
  'alloc.freePlanHint': 'Theo kế hoạch {plan} · đổi khi xem gợi ý', // REVIEW
  'alloc.heldSection': 'Tiền bạn đã bỏ vào', // REVIEW
  'alloc.plansSettingsAria': 'Kế hoạch phân bổ', // REVIEW
  'alloc.byKind': 'Theo danh mục', // REVIEW
  'alloc.byWallet': 'Theo nơi giữ', // REVIEW
  'alloc.pctAndTarget': '{pct}% · mục tiêu {target}%', // REVIEW
  'alloc.pctTargetPending': '{pct}% · mục tiêu {target}% · {pendingPct}% đang chờ mua', // REVIEW
  'alloc.pctNoTarget': '{pct}% · không có mục tiêu', // REVIEW
  'alloc.gapShort': 'thiếu {amount}', // REVIEW
  'alloc.gapOver': 'vượt {amount}', // REVIEW
  'alloc.gapClose': 'gần đúng', // REVIEW
  'alloc.gapExact': 'đúng mục tiêu', // REVIEW
  'alloc.costBasisNote':
    'Tính theo số tiền bạn đã trả cho phần đang giữ, không phải giá trị thị trường. Ví USDT tính theo tỷ giá lúc bạn chuyển tiền.', // REVIEW
  'alloc.unratedTitle': '{count} ví chưa có tỷ giá', // REVIEW
  'alloc.unratedRow': '{wallet} ({currency}) chưa được tính', // REVIEW
  'alloc.unratedAction': 'Đặt', // REVIEW
  'alloc.noPlanTitle': 'Chưa có kế hoạch phân bổ', // REVIEW
  'alloc.noPlanCta': 'Đặt tỷ lệ mong muốn', // REVIEW
  'alloc.emptyHeld': 'Chưa có khoản nào được phân bổ.', // REVIEW
  'alloc.breakdownTitle': '{name} · {amount}', // REVIEW
  'alloc.breakdownMeta': '{pct}% số tiền đã bỏ vào · mục tiêu {target}%', // REVIEW
  'alloc.breakdownMetaNoTarget': '{pct}% số tiền đã bỏ vào · không có mục tiêu', // REVIEW
  'alloc.breakdownByWallet': 'Theo nơi giữ', // REVIEW
  'alloc.breakdownByAsset': 'Theo tài sản', // REVIEW
  'alloc.breakdownByKind': 'Theo danh mục', // REVIEW
  'alloc.pendingBuy': 'đang chờ mua', // REVIEW
  'alloc.viewTransactions': 'Xem giao dịch', // REVIEW
  'alloc.suggestTitle': 'Gợi ý phân bổ', // REVIEW
  'alloc.suggestEditAmountAria': 'Đổi số tiền', // REVIEW
  'alloc.suggestLeanLabel': 'Nghiêng: {preset}', // REVIEW
  'alloc.sectionTop': 'Lấy ra trước', // REVIEW
  'alloc.sectionSplit': 'Chia theo mục tiêu', // REVIEW
  'alloc.billsToDate': 'Hóa đơn đến {date}', // REVIEW
  'alloc.mergedWallets': '{kinds} ở {wallet}', // REVIEW
  'alloc.lockAria': 'Khóa số tiền {name}', // REVIEW
  'alloc.lockMismatch': 'còn lệch {diff}', // REVIEW
  'alloc.adviceBody':
    'Lệnh mua {label} {current}/tháng đang đẩy {kind} vượt mục tiêu. Khoảng {suggested} sẽ khớp kế hoạch.', // REVIEW
  'alloc.adviceAction': 'Sửa lệnh', // REVIEW
  'alloc.disclaimer':
    'Đây là phép tính trên mục tiêu của chính bạn, không phải lời khuyên tài chính. CoinCrew không chuyển tiền.', // REVIEW
  'alloc.transfersCount': '{count} lệnh chuyển sẽ vào Chờ xác nhận', // REVIEW
  'alloc.acceptAction': 'Đưa vào Chờ xác nhận', // REVIEW
  'alloc.acceptSuccess': 'Đã đưa {count} lệnh chuyển vào Chờ xác nhận', // REVIEW
  'alloc.reason.fixed': 'Cố định', // REVIEW
  'alloc.reason.fixed_rule': 'Cố định · đã có lệnh định kỳ', // REVIEW
  'alloc.reason.bill': 'Hóa đơn đến {date}', // REVIEW
  'alloc.reason.priority_fund': 'Ưu tiên lấp đầy', // REVIEW
  'alloc.reason.on_target': 'Gần đúng mục tiêu', // REVIEW
  'alloc.reason.under': 'Đang dưới mục tiêu {pct}% nên được nhiều hơn', // REVIEW
  'alloc.reason.over': 'Đang vượt mục tiêu {pct}% nên được ít hơn lần này', // REVIEW
  'alloc.reason.recurring': 'Lệnh mua định kỳ', // REVIEW
  'alloc.reason.not_in_plan': 'Không có trong kế hoạch', // REVIEW
  'alloc.reason.short': 'Không đủ', // REVIEW
  'alloc.plansTitle': 'Kế hoạch ngày lương', // REVIEW
  'alloc.newPlan': 'Kế hoạch mới', // REVIEW
  'alloc.fixTarget': 'Kiểm tra tỷ lệ của {name}',
  'alloc.invalidPct': 'Nhập từ 0 đến 100%, tối đa hai chữ số thập phân',
  'alloc.targetPctLabel': 'Tỷ lệ mục tiêu của {name} (%)',
  'alloc.walletPctLabel': 'Tỷ lệ chia cho ví {name} (%)',
  'alloc.loanPctLabel': 'Tỷ lệ thu nhập mỗi kỳ dành cho {name} (%)',
  'alloc.deleteSuccessor': 'Xóa “{name}”? “{next}” sẽ trở thành kế hoạch đang dùng.',
  'alloc.deleteInactive': 'Xóa “{name}”? “{next}” vẫn là kế hoạch đang dùng.',
  'alloc.deleteLast': 'Xóa “{name}”? Bạn sẽ không còn kế hoạch đang dùng.',
  'alloc.activateFailed': 'Không thể đặt làm kế hoạch đang dùng',
  'alloc.deleteFailed': 'Không thể xóa kế hoạch',
  'alloc.allPlans': 'Tất cả kế hoạch ({count})',
  'alloc.saveBeforeActivate': 'Lưu thay đổi trước khi dùng kế hoạch này.',
  'alloc.amountRule': 'Quy tắc định kỳ',
  'alloc.fixedAmountFor': 'Số tiền cố định cho {name} (₫)',
  'alloc.moreWallets': '+{count} ví',
  'alloc.savedWithNewEdits': 'Đã lưu thay đổi trước đó. Các chỉnh sửa mới chưa được lưu.',
  'alloc.planOptions': 'Tùy chọn kế hoạch',
  'alloc.planName': 'Tên kế hoạch',
  'alloc.makeCurrent': 'Dùng làm kế hoạch hiện tại',
  'alloc.discardPrompt': 'Bỏ các thay đổi chưa lưu của kế hoạch này?',
  'alloc.fixLoanAmount': 'Nhập số tiền từ 0 đồng cho {name}',
  'alloc.fixLoanPercent': 'Nhập tỷ lệ từ 0,01% đến 100% cho {name}',
  'alloc.fixSplit': 'Chỉnh tỷ lệ chia ví của {name} cho đủ 100%',
  'alloc.fixTotal': 'Chỉnh tổng tỷ lệ mong muốn cho đủ 100%',
  'alloc.renamePlan': 'Đổi tên kế hoạch', // REVIEW
  'alloc.deletePlan': 'Xóa kế hoạch', // REVIEW
  'alloc.targetPctSection': 'Tỷ lệ mong muốn', // REVIEW
  'alloc.pctExact': '100% ✓', // REVIEW
  'alloc.pctRemaining': 'còn {pct}%', // REVIEW
  'alloc.pctOver': 'thừa {pct}%', // REVIEW
  'alloc.addKind': 'Thêm danh mục đầu tư', // REVIEW
  'alloc.addKindToPlan': 'Thêm vào kế hoạch', // REVIEW
  'alloc.addTabCategory': 'Danh mục', // REVIEW
  'alloc.addTabAsset': 'Tài sản', // REVIEW
  'alloc.addTabWallet': 'Ví', // REVIEW
  'alloc.addTabLoan': 'Khoản vay', // REVIEW
  'alloc.addLoanNoneLeft': 'Mọi khoản vay đã có trong kế hoạch', // REVIEW
  'alloc.fixedSection': 'Số cố định mong muốn', // REVIEW
  'alloc.fixedSectionTotal': '{amount} / kỳ', // REVIEW
  'alloc.addFixedRow': 'Thêm số cố định', // REVIEW
  'alloc.loanModeFixed': 'Số cố định', // REVIEW
  'alloc.loanModePercent': '% thu nhập', // REVIEW
  'alloc.loanPctNote': '% thu nhập', // REVIEW
  'alloc.loanLineMeta': 'Lãi + gốc · xong dự kiến {end}', // REVIEW
  'alloc.loanLineMetaNone': 'Lãi + gốc', // REVIEW
  'alloc.loanPerPayday': 'Mỗi kỳ', // REVIEW
  'alloc.newKindCategory': 'Tạo danh mục mới', // REVIEW
  'alloc.newKindNotOnHint': 'Bật danh mục này cho ví đang giữ nó trong Danh mục', // REVIEW
  'alloc.excludedKindNote': '{names} không có trong kế hoạch nên không được chia thêm.', // REVIEW
  'alloc.advancedSection': 'Nâng cao', // REVIEW
  'alloc.fixedLinesTitle': 'Thêm số cố định', // REVIEW
  'alloc.leanTitle': 'Mức nghiêng', // REVIEW
  'alloc.leanNormalDesc': 'Vừa · danh mục nào dưới mục tiêu được nhiều hơn, nhưng danh mục nào cũng có phần', // REVIEW
  'alloc.leanNone': 'Không nghiêng', // REVIEW
  'alloc.leanGentle': 'Nhẹ', // REVIEW
  'alloc.leanNormal': 'Vừa', // REVIEW
  'alloc.leanStrong': 'Mạnh', // REVIEW
  'alloc.leanFastest': 'Nhanh nhất', // REVIEW
  'alloc.triggerTitle': 'Tự gợi ý khi', // REVIEW
  'alloc.roundingTitle': 'Làm tròn', // REVIEW
  'alloc.savePlan': 'Lưu kế hoạch', // REVIEW
  'alloc.addFixedLine': 'Thêm số cố định', // REVIEW
  'alloc.triggerWallet': 'Ví nhận', // REVIEW
  'alloc.pickWalletFirst': 'Chọn ví trước', // REVIEW
  'alloc.addServiceWallet': 'Thêm ví', // REVIEW
  'alloc.emergencySixMonths': '6 tháng chi tiêu', // REVIEW
  'alloc.walletSectionTitle': 'Dùng cho phân bổ', // REVIEW
  'alloc.walletKindLabel': 'Danh mục đầu tư', // REVIEW
  'alloc.walletIsFundLabel': 'Là một quỹ', // REVIEW
  'alloc.fundTargetLabel': 'Mục tiêu', // REVIEW
  'alloc.fundTargetHint':
    'Gốc năm nay + lãi bạn ước tính. Sau này phần vay nhà sẽ tự điền.', // REVIEW
  'alloc.fundNoDue': 'Không hạn', // REVIEW
  'alloc.fundYearlyDue': 'Hạn mỗi năm', // REVIEW
  'alloc.fundDueRangeLabel': 'Khoảng ngày', // REVIEW
  'alloc.fundDueYearly': '{date} hằng năm', // REVIEW
  'alloc.fundPaydayLine':
    'Đã có {saved}. Còn {count} lần lương đến hạn → cần {need} lần này.', // REVIEW
  'alloc.fundPriorityLabel': 'Ưu tiên lấp đầy', // REVIEW
  'alloc.rateTitle': 'Đặt tỷ giá cho {wallet}', // REVIEW
  'alloc.ratePrompt': 'Ví đang có {amount}. Số này đáng bao nhiêu tiền Việt?', // REVIEW
  'alloc.rateImplied': '≈ 1 {currency} = {rate} · chỉ dùng cho tiền trong ví trước hôm nay', // REVIEW
  'alloc.rateSave': 'Lưu tỷ giá', // REVIEW
  'alloc.fundTargetFromLoan': 'Tính từ khoản vay', // REVIEW
  'alloc.fundOpenLoanFund': 'Xem quỹ nhà', // REVIEW
  'alloc.triggerModeIncome': 'Khi có khoản thu', // REVIEW
  'alloc.triggerModeDay': 'Ngày cố định mỗi tháng', // REVIEW
  'alloc.triggerDayLabel': 'Ngày trong tháng', // REVIEW
  'alloc.plansSectionTitle': 'Kế hoạch phân bổ', // REVIEW
  'alloc.loanMinPrincipal': 'Gốc tối thiểu {amount}/năm', // REVIEW
  'alloc.loanMoveToFixed': 'Chuyển sang số cố định', // REVIEW
  'alloc.loanMoveToPercent': 'Chuyển sang %', // REVIEW
  'alloc.loanSummary.incomeActual': 'Thu nhập kỳ này: {amount}', // REVIEW
  'alloc.loanSummary.incomeEstimate': 'Thu nhập ước tính mỗi kỳ: {amount} (TB 3 tháng)', // REVIEW
  'alloc.loanSummary.paydayInterest': 'Phân bổ {amount} để dành lãi {loan}', // REVIEW
  'alloc.loanSummary.estimateInterest': 'Có thể phân bổ {amount} để dành lãi {loan}', // REVIEW
  'alloc.loanSummary.paydayPrincipal': 'Phân bổ {amount} trả gốc {loan}', // REVIEW
  'alloc.loanSummary.estimatePrincipal': 'Có thể phân bổ {amount} trả gốc {loan}', // REVIEW
  'alloc.loanSummary.paydayAssets': 'Phân bổ {amount} vào tài sản', // REVIEW
  'alloc.loanSummary.estimateAssets': 'Có thể phân bổ {amount} vào tài sản', // REVIEW
  'alloc.loanSummary.depositBefore': '→ gửi kỳ hạn đáo hạn trước {date}', // REVIEW
  'alloc.loanSummary.coverOk': '{wallet} đã đủ phần dự phòng {months} tháng lãi (lãi +{stress}) · không cần bổ sung dự phòng', // REVIEW
  'alloc.loanSummary.coverTopUp': '{wallet} · thêm {amount} để giữ đủ {months} tháng lãi (lãi suất {rate} +{stress})', // REVIEW
  'alloc.loanSummary.shortSuffix': '· thiếu {amount}', // REVIEW
  'alloc.loanSummary.noFund': 'Chưa chọn ví tiết kiệm cho khoản vay này — chọn ở trang khoản vay', // REVIEW
  'alloc.loanSummary.unknownLoan': 'Khoản vay', // REVIEW
  'alloc.confirmGroupTitle': 'Phân bổ {date}', // REVIEW
  'alloc.confirmGroupMeta': '{count} chuyển khoản · {total}', // REVIEW
  'alloc.confirmEmptyTitle': 'Đã xác nhận hết', // REVIEW
  'alloc.confirmBackRecurring': 'Quay lại Định kỳ', // REVIEW
  'alloc.confirmSummaryTotal': 'Tổng phân bổ', // REVIEW
  'alloc.confirmSummaryCover': '{wallet} · bổ sung {amount}', // REVIEW
  'alloc.confirmSelectedCount': '{total} chuyển khoản · đã chọn {selected}', // REVIEW
  'alloc.confirmRowHint': 'Bấm vào dòng để sửa số tiền, ví, ngày hoặc ghi chú. Bỏ chọn = bỏ qua kỳ này, không ghi.', // REVIEW
  'alloc.rowInterestTitle': 'Để dành lãi', // REVIEW
  'alloc.rowPrincipalTitle': 'Trả gốc', // REVIEW
  'alloc.confirmRowInterest': 'Lãi · {loan}', // REVIEW
  'alloc.confirmRowPrincipal': 'Gốc · {loan}', // REVIEW
  'alloc.confirmRowLoanBoth': 'Lãi + gốc · {loan}', // REVIEW
  'alloc.confirmRowCover': 'Bổ sung quỹ · {wallet}', // REVIEW
  'alloc.confirmRowAssets': 'Vào tài sản', // REVIEW
  'alloc.confirmCountsToSaved': 'tính vào Đã để dành', // REVIEW
  'alloc.confirmSubmit': 'Xác nhận {count} chuyển khoản · {total}', // REVIEW
  'alloc.confirmSkipAll': 'Bỏ qua {count} chuyển khoản', // REVIEW
  'alloc.confirmDoneToast': 'Đã xác nhận {count} chuyển khoản', // REVIEW
  'alloc.confirmSkippedToast': 'Đã bỏ qua {count} chuyển khoản', // REVIEW
  'alloc.confirmPartialError': 'Đã xong {ok} khoản. {failed} chuyển khoản chưa được ghi, vẫn nằm trong danh sách bên dưới.', // REVIEW
  'alloc.confirmFailedError': '{failed} chuyển khoản chưa được ghi. Thử lại nhé.', // REVIEW
};
