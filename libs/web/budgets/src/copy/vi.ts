import type { en } from './en';

// Vietnamese copy only this library uses. House style: the top of libs/web/i18n/src/vi.ts.
export const vi: Record<keyof typeof en, string> = {
  'book.allBudgets': 'Tất cả ngân sách',
  'budgets.title': 'Ngân sách', // REVIEW
  'budgets.groupOver': 'Đã vượt mức · {count}', // REVIEW
  'budgets.groupFast': 'Đang chi nhanh quá · {count}', // REVIEW
  'budgets.groupOnPace': 'Trong mức · {count}', // REVIEW
  'budgets.groupEnded': 'Đã kết thúc', // REVIEW
  'budgets.overBy': 'Vượt {pct}%', // REVIEW
  'budgets.willOverBy': 'Sẽ vượt khoảng {amount}', // REVIEW
  'budgets.stateOver': 'Đã vượt mức', // REVIEW
  'budgets.stateFast': 'Chi nhanh quá', // REVIEW
  'budgets.near': 'Sắp chạm mức', // REVIEW
  'budgets.fineMostLeft': 'Còn nhiều', // REVIEW
  'budgets.fineOverHalf': 'Còn hơn một nửa', // REVIEW
  'budgets.fineAboutHalf': 'Còn khoảng một nửa', // REVIEW
  'budgets.fineThird': 'Còn gần một phần ba', // REVIEW
  'budgets.fineLittle': 'Còn ít', // REVIEW
  'budgets.stopUntilEnd': 'Nên dừng đến hết kỳ', // REVIEW
  'budgets.timeLeftDays': 'còn {n} ngày', // REVIEW
  'budgets.timeLeftMonths': 'còn {y} năm {m} tháng', // REVIEW
  'budgets.add': 'Đặt ngân sách', // REVIEW
  'budgets.emptyTitle': 'Chưa có ngân sách nào', // REVIEW
  'budgets.emptyBody': 'Đặt mức chi cho danh mục hoặc thẻ để biết mỗi ngày còn chi được bao nhiêu.', // REVIEW
  'budgets.remaining': 'Còn lại', // REVIEW
  'budgets.limit': 'Mức', // REVIEW
  'budgets.spent': 'Đã chi', // REVIEW
  'budgets.recentPeriods': '6 kỳ gần đây', // REVIEW
  'budgets.chartCaption': 'Cột là đã chi, vạch đứt là mức của kỳ đó.', // REVIEW
  'budgets.periodTx': 'Giao dịch kỳ này ({count})', // REVIEW
  'budgets.suggestRaise': '6 kỳ liền bạn chi khoảng {avg}, nhiều hơn mức {limit}', // REVIEW
  'budgets.suggestLower': '6 kỳ liền bạn chỉ chi khoảng {avg}, ít hơn nhiều so với mức {limit}', // REVIEW
  'budgets.suggestAction': 'Đổi mức thành {amount}', // REVIEW
  'budgets.suggestMark': 'Có gợi ý đổi mức', // REVIEW
  'budgets.formWhat': 'Danh mục hoặc thẻ', // REVIEW
  'budgets.formAmount': 'Mức ngân sách', // REVIEW
  'budgets.formWallets': 'Ví tính vào', // REVIEW
  'budgets.formPeriod': 'Chu kỳ', // REVIEW
  'budgets.periodWeek': 'Hằng tuần', // REVIEW
  'budgets.periodMonth': 'Hằng tháng', // REVIEW
  'budgets.monthStartDay': 'Bắt đầu ngày', // REVIEW
  'budgets.periodYear': 'Hằng năm', // REVIEW
  'budgets.periodOnce': 'Một lần', // REVIEW
  'budgets.remove': 'Xóa ngân sách', // REVIEW
  'budgets.removeConfirm': 'Xóa ngân sách này và toàn bộ lịch sử của nó?', // REVIEW
  'budgets.warnFast': 'Khoản này làm {name} chi nhanh quá', // REVIEW
  'budgets.warnNear': 'Khoản này làm {name} sắp chạm mức', // REVIEW
  'budgets.warnOver': 'Khoản này làm {name} vượt mức {amount}', // REVIEW
  'budgets.warnAlreadyOver': '{name} đã vượt mức, giờ vượt {amount}', // REVIEW
  'budgets.warnAfter': 'Sau khoản này còn {left}, khoảng {pace}', // REVIEW
  'budgets.warnAlso': '{name} cũng sẽ {state}.', // REVIEW
  'budgets.see': 'Xem', // REVIEW
  'budgets.savedFast': '{name} đang chi nhanh quá', // REVIEW
  'budgets.savedNear': '{name} sắp chạm mức', // REVIEW
  'budgets.savedOver': '{name} đã vượt mức', // REVIEW
  'budgets.edit': 'Sửa ngân sách', // REVIEW
  'budgets.notFound': 'Không tìm thấy ngân sách', // REVIEW
  'budgets.notFoundBody': 'Ngân sách này có thể đã bị xóa.', // REVIEW
  'budgets.prevPeriod': 'Kỳ trước', // REVIEW
  'budgets.nextPeriod': 'Kỳ sau', // REVIEW
  'budgets.timeLeftLabel': 'Còn', // REVIEW
  'budgets.timeLeftDaysShort': '{n} ngày', // REVIEW
  'budgets.timeLeftMonthsShort': '{y} năm {m} tháng', // REVIEW
  'budgets.periodEnded': 'Đã xong', // REVIEW
  'budgets.noteFine': 'Đang chi đúng nhịp.', // REVIEW
  'budgets.noteFast': 'Đang chi nhanh hơn thời gian. Giữ nhịp này sẽ vượt khoảng {amount}.', // REVIEW
  'budgets.noteNear': 'Sắp chạm mức, chi nhẹ tay đến {end}.', // REVIEW
  'budgets.noteOver': 'Mọi khoản chi thêm đều cộng vào phần vượt.', // REVIEW
  'budgets.noteOverOnce': 'Đã chi quá mức ngân sách này.', // REVIEW
  'budgets.notePastOver': 'Đã vượt {amount} so với mức {limit}.', // REVIEW
  'budgets.notePastNear': 'Sát mức {limit}, đã chi {spent}.', // REVIEW
  'budgets.notePastFine': 'Trong mức, còn dư {left}.', // REVIEW
  'budgets.pastOver': 'Vượt {amount}', // REVIEW
  'budgets.pastNear': 'Sát mức', // REVIEW
  'budgets.pastFine': 'Trong mức', // REVIEW
  'budgets.ofLimit': 'trên {limit}', // REVIEW
  'budgets.suggestDismiss': 'Bỏ qua', // REVIEW
  'budgets.byYear': 'Theo năm', // REVIEW
  'budgets.chartAria': 'Chi tiêu {count} kỳ gần đây so với mức của từng kỳ', // REVIEW
  'budgets.chartAriaByYear': 'Chi tiêu theo năm trong {count} năm', // REVIEW
  'budgets.chartBarAria': '{label}: đã chi {spent} trên {limit}', // REVIEW
  'budgets.chartBarYearAria': '{label}: đã chi {spent}', // REVIEW
  'budgets.noTxInPeriod': 'Chưa có giao dịch nào được tính trong kỳ này.', // REVIEW
  'budgets.seeAll': 'Tất cả ›', // REVIEW
  'budgets.paceUnitDay': '{amount} mỗi ngày', // REVIEW
  'budgets.paceUnitMonth': '{amount} mỗi tháng', // REVIEW
  'budgets.save': 'Lưu', // REVIEW
  'budgets.formName': 'Tên ngân sách', // REVIEW
  'budgets.formNamePlaceholder': 'Mặc định theo tên danh mục hoặc thẻ', // REVIEW
  'budgets.targetCategory': 'Danh mục', // REVIEW
  'budgets.targetTag': 'Thẻ', // REVIEW
  'budgets.noTags': 'Chưa có thẻ nào. Hãy gắn thẻ khi ghi chép giao dịch.', // REVIEW
  'budgets.noWallets': 'Chưa có ví nào cho loại tiền này.', // REVIEW
  'budgets.walletExcludedHint': 'Không tính vào báo cáo', // REVIEW
  'budgets.monthStartDayError': 'Nhập ngày từ 1 đến 31', // REVIEW
  'budgets.duplicateError': 'Đã có ngân sách cho {name} với chu kỳ này rồi.', // REVIEW
  'budgets.bookEmptyLine': 'Đặt mức chi cho một danh mục để biết mỗi ngày còn chi được bao nhiêu', // REVIEW
  'budgets.starterHeading': 'Gợi ý từ tháng trước', // REVIEW
  'budgets.starterLastMonth': 'Tháng trước {amount}', // REVIEW
  'budgets.starterSet': 'Đặt', // REVIEW
  'budgets.starterSetAria': 'Đặt ngân sách cho {name}', // REVIEW
  'budgets.starterAmountAria': 'Mức ngân sách cho {name}', // REVIEW
  'budgets.starterPickOther': 'Chọn danh mục khác', // REVIEW
  'budgets.moreOptions': 'Thêm tùy chọn', // REVIEW
  'budgets.createdToast': 'Đã đặt ngân sách {name}', // REVIEW
  'budgets.perDayLeft': 'mỗi ngày còn', // REVIEW
  'budgets.perMonthLeft': 'mỗi tháng còn', // REVIEW
  'budgets.todayLeft': 'hôm nay còn', // REVIEW
  'budgets.leftOver': 'Còn dư', // REVIEW
  'budgets.overShort': 'Vượt', // REVIEW
  'budgets.nextPeriodFrom': 'Kỳ mới từ {date}', // REVIEW
  'budgets.endsOn': 'Kết thúc {date}', // REVIEW
  'budgets.perDayShort': 'mỗi ngày', // REVIEW
  'budgets.perMonthShort': 'mỗi tháng', // REVIEW
  'budgets.rowNextPeriod': 'Kỳ mới từ {date}', // REVIEW
  'budgets.rowEndsOn': 'Kết thúc {date}', // REVIEW
  'budgets.tickHint': 'Vạch đen là hôm nay. Thanh dài quá vạch là "Chi nhanh quá"; đã dùng từ 85% mức là "Sắp chạm mức".', // REVIEW
  'budgets.tickHintDismiss': 'Đã hiểu', // REVIEW
  'budgets.stopShort': 'Nên dừng', // REVIEW
  'budgets.parentOver': '{name} đã vượt', // REVIEW
  'budgets.parentOverNote': '{name} (gồm cả mục này) đã vượt {amount}', // REVIEW
  'budgets.overAmountAria': 'vượt mức {amount}', // REVIEW
  'budgets.withinParent': 'trong {name}', // REVIEW
  'budgets.includesChildren': 'Gồm cả ngân sách {names}', // REVIEW
  'budgets.defaultsFromDay': 'từ ngày {day}', // REVIEW
  'budgets.defaultsAllWallets': 'mọi ví {symbol}', // REVIEW
  'budgets.defaultsSomeWallets': '{n} ví', // REVIEW
  'budgets.periodLockedHint': 'Muốn đổi chu kỳ? Xóa ngân sách này rồi đặt lại.', // REVIEW
  'budgets.amountPlaceholder': 'VD: 3tr hoặc 3.000.000', // REVIEW
  'budgets.alreadySet': 'Đã có', // REVIEW
  'budgets.existingNote': '{name} đã có ngân sách với chu kỳ này.', // REVIEW
  'budgets.viewExisting': 'Xem ngân sách', // REVIEW
  'budgets.missingTarget': 'Chọn danh mục hoặc thẻ để lưu.', // REVIEW
  'budgets.missingAmount': 'Nhập mức ngân sách để lưu.', // REVIEW
  'budgets.stillDueDetail': 'Còn {count} khoản định kỳ sắp tới · {amount}', // REVIEW
  'budgets.stillDuePace': 'Sau đó, mỗi ngày còn khoảng {amount} ({days} ngày)', // REVIEW
  'budgets.stillDueRow': 'Còn {count} khoản định kỳ · {amount}', // REVIEW
};
