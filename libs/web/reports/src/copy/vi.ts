import type { en } from './en';

// Vietnamese copy only this library uses. House style: the top of libs/web/i18n/src/vi.ts.
export const vi: Record<keyof typeof en, string> = {
  'wallets.whereMoneyIs': 'Tiền đang ở đâu', // REVIEW
  'wallets.other': 'Khác', // REVIEW
  'walletForm.excludeFromReports': 'Không tính vào báo cáo tổng', // REVIEW
  'wallet.holdingAvgPrice': '~{price}/{unit}', // REVIEW
  'wallet.holdingsTotal': 'Tổng vốn · {count} tài sản', // REVIEW
  'wallet.holdingsTotalWithCash': 'Tổng · {count} tài sản + tiền mặt', // REVIEW
  'reports.title': 'Báo cáo', // REVIEW
  'reports.backToBook': 'Sổ chi tiêu', // REVIEW
  'reports.backToReports': 'Báo cáo', // REVIEW
  'reports.categoryDrilldownTitle': '{name}', // REVIEW
  'reports.modeWeek': 'Tuần', // REVIEW
  'reports.modeMonth': 'Tháng', // REVIEW
  'reports.modeYear': 'Năm', // REVIEW
  'reports.modeCustom': 'Tùy chọn', // REVIEW
  'reports.prevPeriod': 'Kỳ trước', // REVIEW
  'reports.nextPeriod': 'Kỳ sau', // REVIEW
  'reports.customFrom': 'Từ ngày', // REVIEW
  'reports.customTo': 'Đến ngày', // REVIEW
  'reports.applyCustom': 'Áp dụng', // REVIEW
  'reports.monthLabel': 'Tháng {month}', // REVIEW
  'reports.yearLabel': 'Năm {year}', // REVIEW
  'reports.weekLabel': '{from} – {to}', // REVIEW
  'reports.customLabel': '{from} – {to}', // REVIEW
  'reports.allWallets': 'Tất cả ví', // REVIEW
  'reports.walletScope': 'Ví: {name}', // REVIEW
  'reports.groupsToggle': 'Tiền nhóm', // REVIEW
  'reports.approximateVnd': '≈ VND', // REVIEW
  'reports.vsSamePeriod': 'so với cùng thời điểm kỳ trước', // REVIEW
  'reports.vsSamePeriodMonth': 'so với cùng thời điểm tháng trước', // REVIEW
  'reports.vsPreviousPeriod': 'so với {label}', // REVIEW
  'reports.noBaselineYet': 'Chưa đủ dữ liệu kỳ trước để so sánh', // REVIEW
  'reports.summaryMore': 'Chi nhiều hơn {pct}% so với {target}', // REVIEW
  'reports.summaryLess': 'Chi ít hơn {pct}% so với {target}', // REVIEW
  'reports.summarySame': 'Chi bằng với {target}', // REVIEW
  'reports.summaryNoPrevSpend': 'Không có khoản chi nào {target}', // REVIEW
  'reports.summaryTargetSamePoint': 'cùng thời điểm kỳ trước', // REVIEW
  'reports.summaryTargetSamePointMonth': 'cùng thời điểm tháng trước', // REVIEW
  'reports.summaryTargetSamePointYear': 'cùng thời điểm năm trước', // REVIEW
  'reports.summaryTargetSamePointWeek': 'cùng thời điểm tuần trước', // REVIEW
  'reports.summaryTargetSamePointAt': 'vào cùng thời điểm kỳ trước', // REVIEW
  'reports.summaryTargetPeriod': '{label}', // REVIEW
  'reports.summaryTargetPeriodMonth': 'tháng {label}', // REVIEW
  'reports.summaryTargetPeriodYear': 'năm {label}', // REVIEW
  'reports.summaryTargetInPeriod': 'trong {label}', // REVIEW
  'reports.summaryTargetInPeriodMonth': 'trong tháng {label}', // REVIEW
  'reports.summaryTargetInPeriodYear': 'trong năm {label}', // REVIEW
  'reports.summaryUsual': 'Mức thường ({count} kỳ trước): {amount}', // REVIEW
  'reports.healthTitle': 'Thu & Chi trong kỳ', // REVIEW
  'reports.cumulativeSubtitle': 'Cộng dồn', // REVIEW
  'reports.legendAvgIncome': 'Thu thường ({count} kỳ trước)', // REVIEW
  'reports.legendAvgExpense': 'Chi thường ({count} kỳ trước)', // REVIEW
  'reports.healthChartSummary': 'Biểu đồ cộng dồn: đã chi {spent}, đã thu {income} trong kỳ.', // REVIEW
  'reports.categoryTitle': 'Theo danh mục', // REVIEW
  'reports.tabExpense': 'Chi tiêu', // REVIEW
  'reports.tabIncome': 'Thu nhập', // REVIEW
  'reports.generalParentBucket': '{name} (chung)', // REVIEW
  'reports.subCategoriesTitle': 'Chi tiết theo mục con', // REVIEW
  'reports.allSubCategoriesFilter': 'Tất cả', // REVIEW
  'reports.clearSubFilter': 'Xóa lọc', // REVIEW
  'reports.matchingTransactions': 'Giao dịch ({count})', // REVIEW
  'reports.noMatchingTransactions': 'Không có giao dịch nào trong kỳ này.', // REVIEW
  'reports.previousPeriodTotal': 'Kỳ trước', // REVIEW
  'reports.baselineAvgLabel': 'Mức thường ({count} kỳ trước)', // REVIEW
  'reports.viewCategoryHint': 'Nhấn để xem chi tiết', // REVIEW
  'reports.tagsTitle': 'Theo thẻ', // REVIEW
  'reports.tagsShowAll': 'Xem tất cả ({count} thẻ)', // REVIEW
  'reports.tagsCollapse': 'Thu gọn', // REVIEW
  'reports.tagsSearchPlaceholder': 'Tìm thẻ...', // REVIEW
  'reports.tagsNoSearchMatch': 'Không tìm thấy thẻ phù hợp', // REVIEW
  'reports.tagsMultiOverlapNote': 'Một giao dịch có thể gắn nhiều thẻ, nên cộng các thanh lại có thể lớn hơn tổng của kỳ.', // REVIEW
  'reports.noTagsData': 'Chưa có giao dịch gắn thẻ trong kỳ', // REVIEW
  'reports.tagsEntryCount': '{count} giao dịch', // REVIEW
  'reports.tagsViewTransactions': 'Xem giao dịch', // REVIEW
  'reports.tagFilterClear': 'Bỏ lọc tag', // REVIEW
  'reports.tagReportAria': 'Xem báo cáo cho {tag}', // REVIEW
  'reports.walletBalanceTitle': 'Số dư theo thời gian', // REVIEW
  'reports.balanceOpening': 'Đầu kỳ', // REVIEW
  'reports.balanceClosing': 'Cuối kỳ', // REVIEW
  'reports.balanceNetChange': 'Tăng/giảm', // REVIEW
  'reports.balanceMin': 'Thấp nhất', // REVIEW
  'reports.balanceMax': 'Cao nhất', // REVIEW
  'reports.balanceChartSummary': 'Biểu đồ số dư: từ {opening} đến {closing}, thấp nhất {min}, cao nhất {max}.', // REVIEW
  'reports.excludedWalletBanner': 'Ví này không tính vào báo cáo tổng — đang xem riêng ví này', // REVIEW
  'reports.unratedNoticeTitle': 'Một số giao dịch ngoại tệ chưa có tỷ giá', // REVIEW
  'reports.unratedNoticeBody': '{name} ({currency}) chưa có tỷ giá sang VND nên chưa gộp vào biểu đồ VND.', // REVIEW
  'reports.unratedInspectWallet': 'Xem ví {name}', // REVIEW
  'reports.unratedOnlyNote': 'Các giao dịch trong kỳ hiện thuộc ví ngoại tệ chưa có tỷ giá sang VND.', // REVIEW
  'reports.emptyTitle': 'Chưa có giao dịch trong kỳ này', // REVIEW
  'reports.emptyBody': 'Thử chuyển sang kỳ khác hoặc xóa bộ lọc ví để xem dữ liệu.', // REVIEW
  'reports.clearFilters': 'Xóa bộ lọc', // REVIEW
  'reports.perCurrencyBreakdown': 'Chi tiết theo tiền tệ', // REVIEW
  'reports.loadError': 'Không tải được dữ liệu báo cáo.', // REVIEW
  'reports.retry': 'Thử lại', // REVIEW
  'budgets.viewBudget': 'Xem ngân sách', // REVIEW
  'budgets.setForCategory': 'Đặt ngân sách cho {name}', // REVIEW
  'budgets.setForCategoryWithLastMonth': 'Đặt ngân sách cho {name} · tháng trước {amount}', // REVIEW
  'alloc.tabIncome': 'Thu chi', // REVIEW
  'alloc.tabAlloc': 'Phân bổ', // REVIEW
};
