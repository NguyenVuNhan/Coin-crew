import type { en } from './en';

// Vietnamese copy only this library uses. House style: the top of libs/web/i18n/src/vi.ts.
export const vi: Record<keyof typeof en, string> = {
  'loanManual.replaceMatching': 'Thay thế các kỳ trùng ngày và loại',
  'loanManual.discardPreview': 'Bỏ lịch xem trước',
  'loanManual.reconfirmRefreshed': 'Tôi đã kiểm tra thông tin khoản vay vừa cập nhật',
  'loanManual.reversalUnavailable': 'Hoạt động này không còn có thể hoàn tác.',
  'loanManual.settlementUnavailable': 'Khoản vay vừa cập nhật không còn đủ điều kiện tất toán.',
  'loanManual.reviewSchedule': 'Xác nhận lịch trả nợ ngân hàng.',
  'loanManual.reviewTarget': 'Xác nhận mục tiêu tiết kiệm hằng tháng.',
  'loanManual.reviewReservations': 'Xác nhận tiền tiết kiệm dành riêng cho khoản vay.',
  'loanManual.reviewBankFigure': 'Dư nợ ngân hàng từng ghi nhận khác với dư nợ tính toán.',
  'loanManual.reviewLegacyEstimate': 'Dự tính trước đây chưa đầy đủ. Hãy nhập các kỳ trả nợ sắp tới theo ngân hàng.',
  'loanManual.reviewPlanLinks': 'Một số kế hoạch phân bổ đã liên kết với khoản vay này.',
  'loanManual.reviewPlans': 'Kiểm tra kế hoạch phân bổ bị ảnh hưởng ({count})',
  'loanManual.targetMissing': 'Đặt mục tiêu tiết kiệm hằng tháng trong phần Sửa khoản vay.',
  'loanManual.checkPayment': 'Kiểm tra ngày thanh toán, số tiền còn lại và xác nhận dư nợ nếu được yêu cầu.',
  'loanManual.note': 'Ghi chú',
  'loanManual.create': 'Tạo khoản vay',
  'loanManual.edit': 'Sửa khoản vay',
  'loanManual.name': 'Tên khoản vay',
  'loanManual.openingDate': 'Ngày bắt đầu',
  'loanManual.startDate': 'Ngày bắt đầu',
  'loanManual.openingPrincipal': 'Dư nợ gốc ban đầu',
  'loanManual.openingWallet': 'Ví nhận tiền vay ban đầu',
  'loanManual.openingWalletNone': 'Không chọn ví',
  'loanManual.target': 'Mục tiêu tiết kiệm hằng tháng',
  'loanManual.bankEnd': 'Ngày đáo hạn theo ngân hàng',
  'loanManual.optional': 'Không bắt buộc',
  'loanManual.schedule': 'Lịch trả nợ ngân hàng',
  'loanManual.editSchedule': 'Sửa lịch trả nợ',
  'loanManual.dueType': 'Loại kỳ trả',
  'loanManual.monthly': 'Lãi hằng tháng',
  'loanManual.annual': 'Kỳ trả hằng năm',
  'loanManual.firstDue': 'Ngày đến hạn đầu tiên',
  'loanManual.date': 'Ngày',
  'loanManual.occurrences': 'Số kỳ',
  'loanManual.monthsCount': 'Số tháng',
  'loanManual.yearsCount': 'Số năm',
  'loanManual.repeatHint': 'Tạo nhanh các kỳ lặp theo lịch ngân hàng, rồi chỉnh từng ngày cụ thể bên dưới nếu cần.',
  'loanManual.modeManual': 'Nhập số tiền',
  'loanManual.modeRate': 'Tính theo lãi suất',
  'loanManual.rateHint': 'Ước tính lịch trả theo lãi suất hợp đồng và gốc tối thiểu mỗi năm. Bạn vẫn có thể sửa từng kỳ sau.',
  'loanManual.rateBase': 'Tính trên dư nợ {amount}',
  'loanManual.initialRate': 'Lãi suất (%/năm)',
  'loanManual.fixedMonths': 'Thời gian cố định (tháng)',
  'loanManual.floatingRate': 'Lãi suất thả nổi sau đó (%/năm)',
  'loanManual.minAnnualPrincipal': 'Gốc tối thiểu / năm',
  'loanManual.invalidRate': 'Nhập dư nợ gốc, lãi suất và số tháng hợp lệ.',
  'loanManual.readinessSummary': 'Tiết kiệm & sẵn sàng',
  'loanManual.assumptionsToggle': 'Cách tính dự báo này',
  'loanManual.reviewNeeded': 'Cần kiểm tra',
  'loanManual.preview': 'Xem trước các kỳ trả',
  'loanManual.previewList': 'Danh sách kỳ trả xem trước',
  'loanManual.apply': 'Áp dụng lịch xem trước',
  'loanManual.removeDue': 'Bỏ kỳ trả ngày {date}',
  'loanManual.invalidDue': 'Nhập ngày và số tiền VND nguyên hợp lệ cho mỗi kỳ. Mỗi loại kỳ chỉ xuất hiện một lần mỗi ngày.',
  'loanManual.invalidRepeat': 'Nhập ngày đầu tiên, số tiền và số kỳ hợp lệ.',
  'loanManual.paidProtected': 'Kỳ này đã có thanh toán. Không thể đổi ngày hoặc giảm số tiền xuống dưới mức đã trả.',
  'loanManual.remaining': 'Còn lại',
  'loanManual.outstanding': 'Dư nợ gốc',
  'loanManual.contributions': 'Đã dành tháng này',
  'loanManual.monthlyRemaining': 'Còn cần dành tháng này',
  'loanManual.totalReserved': 'Tổng tiền dành riêng',
  'loanManual.earnings': 'Lãi đã nhận còn giữ',
  'loanManual.annualCoverage': 'Nguồn trả kỳ hằng năm',
  'loanManual.covered': 'Đủ tiền trước hạn',
  'loanManual.annualGap': 'Còn thiếu trước {date}',
  'loanManual.cashNow': 'Cần tiền mặt ngay',
  'loanManual.latestMaturity': 'Ngày đáo hạn tiết kiệm muộn nhất',
  'loanManual.maxMonths': 'Tối đa {count} tháng',
  'loanManual.maxDays': 'Tối đa {count} ngày',
  'loanManual.noDeadline': 'Không có hạn trả tiếp theo đã nhập',
  'loanManual.nextMonthly': 'Kỳ lãi tháng tiếp theo',
  'loanManual.overdue': 'Quá hạn',
  'loanManual.partial': 'Đã trả một phần',
  'loanManual.paid': 'Đã trả',
  'loanManual.incomplete': 'Lịch trả nợ chưa đầy đủ. Hãy thêm các kỳ còn thiếu để dự báo chính xác hơn.',
  'loanManual.noSchedule': 'Chưa nhập kỳ trả nợ ngân hàng.',
  'loanManual.inconsistent': 'Tổng gốc phải trả trong tương lai vượt dư nợ gốc. Hãy kiểm tra số liệu ngân hàng.',
  'loanManual.review': 'Kiểm tra dư nợ ban đầu, mục tiêu tháng, các kỳ trả sắp tới và tiền dành riêng.',
  'loanManual.confirmReview': 'Tôi đã kiểm tra số liệu khoản vay được chuyển sang',
  'loanManual.projection': 'Dự báo khả năng tất toán',
  'loanManual.ready': 'Dự kiến đủ tiền vào {date}',
  'loanManual.projectionReason': 'Cần thêm thông tin ngân hàng hoặc tiền tiết kiệm để dự báo.',
  'loanManual.projectedGap': 'Dự kiến thiếu {amount} vào {date}.',
  'loanManual.payoffGap': 'Dự kiến thiếu {amount} để tất toán.',
  'loanManual.projectionAssumptions': 'Giả định tiền dành được góp cuối mỗi tháng và giữ ở dạng tiền mặt, lãi tháng trả từ lương, không có tiền lãi thêm, phí hay trả gốc trước hạn.',
  'loanManual.holdings': 'Tiền dành riêng',
  'loanManual.noHoldings': 'Chưa có tiền dành riêng.',
  'loanManual.liquid': 'Tiền mặt dành riêng',
  'loanManual.locked': 'Tiền gửi có kỳ hạn',
  'loanManual.maturity': 'Đáo hạn {date}',
  'loanManual.availabilityPending': 'Đang chờ ghi nhận đáo hạn',
  'loanManual.history': 'Lịch sử khoản vay',
  'loanManual.noHistory': 'Chưa có hoạt động khoản vay.',
  'loanManual.opening': 'Dư nợ ban đầu',
  'loanManual.cutover': 'Dư nợ khi chuyển đổi',
  'loanManual.correction': 'Điều chỉnh dư nợ',
  'loanManual.reversed': 'Đã hoàn tác',
  'loanManual.reverse': 'Hoàn tác',
  'loanManual.superseded': 'Dư nợ đã được thay thế',
  'loanManual.payment': 'Thanh toán',
  'loanManual.other': 'Người khác trả',
  'loanManual.entry': 'Xem giao dịch liên kết',
  'loanManual.recordPrincipal': 'Ghi trả gốc',
  'loanManual.recordInterest': 'Ghi trả lãi',
  'loanManual.more': 'Thêm',
  'loanManual.bankPrincipal': 'Dư nợ gốc theo ngân hàng',
  'loanManual.calculated': 'Dư nợ tính đến ngày này',
  'loanManual.confirmBank': 'Xác nhận dư nợ ngân hàng vào ngày này',
  'loanManual.saveCorrection': 'Lưu điều chỉnh',
  'loanManual.baseline': 'Xác nhận dư nợ gốc vào {date}',
  'loanManual.reviewDraw': 'Kiểm tra lịch trả nợ sau khi nhận khoản giải ngân này.',
  'loanManual.receivingWallet': 'Ví nhận tiền',
  'loanManual.chooseWallet': 'Chọn ví VND',
  'loanManual.drawAmount': 'Số tiền giải ngân',
  'loanManual.saveDraw': 'Ghi nhận giải ngân',
  'loanManual.selectDue': 'Kỳ trả theo lịch',
  'loanManual.noDue': 'Không theo kỳ trả',
  'loanManual.savePayment': 'Ghi nhận thanh toán',
  'loanManual.reverseConfirm': 'Xác nhận hoàn tác',
  'loanManual.reverseHelp': 'Tính lại dư nợ và khôi phục khoản thanh toán hoặc nguồn tiền bị ảnh hưởng.',
  'loanManual.archived': 'Đã lưu trữ',
  'loanManual.settlement': 'Tất toán khoản vay',
  'loanManual.settleInterest': 'Thanh toán lãi đến hạn đến hôm nay trước khi tất toán.',
  'loanManual.cancelFuture': 'Hủy các kỳ chưa trả trong tương lai',
  'loanManual.confirmSettled': 'Tôi xác nhận khoản vay đã tất toán',
  'loanManual.keepSurplus': 'Giữ thành khoản dành riêng độc lập',
  'loanManual.releaseSurplus': 'Bỏ dành riêng toàn bộ số tiền',
  'loanManual.surplus': 'Số tiền dành riêng còn lại',
  'loanManual.confirmSettlement': 'Xác nhận tất toán',
  'loanExpense.purpose': 'Mục đích thanh toán',
  'loanExpense.choosePurpose': 'Chọn kỳ trả theo lịch hoặc mục khác',
  'loanExpense.scheduledGroup': 'Kỳ trả theo lịch',
  'loanExpense.otherGroup': 'Khoản trả khác',
  'loanExpense.readyError': 'Không tải được thông tin khoản vay.',
  'loanExpense.archivedLoan': 'Khoản vay này đã lưu trữ nên không thể thêm thanh toán mới.',
  'loanExpense.confirmUpdated': 'Tôi đã kiểm tra thông tin mới',
  'loanExpense.reconfirmHint': 'Khoản vay vừa thay đổi ở nơi khác. Hãy kiểm tra lại số tiền trước khi lưu.',
  'loanExpense.vndOnly': 'Chọn ví VND và nhập khoản chi bằng VND để liên kết khoản vay.',
  'loanExpense.checkAmounts': 'Kiểm tra lại số tiền trong giới hạn còn nợ.',
  'loanExpense.errMismatch': 'Tổng chia khoản vay ({total}) chưa khớp khoản chi ({expense}).',
  'loanExpense.errOverPrincipal': 'Tiền gốc vượt quá dư nợ còn lại ({limit}).',
  'loanExpense.errOverDue': 'Số tiền vượt quá phần còn lại của kỳ trả này.',
  'loanExpense.errOverReserve': 'Chỉ có thể dùng tối đa {limit} tiền tiết kiệm cho khoản vay trong ví này.',
  'loanExpense.errBackdate': 'Không thể ghi nhận khoản trả trước ngày {date} tại đây. Hãy thêm điều chỉnh dư nợ trong trang khoản vay.',
  'loanExpense.openLoan': 'Mở khoản vay',
  'loanExpense.payOther': 'Người khác trả',
  'loanExpense.unlink': 'Bỏ liên kết',
  'loanExpense.removeLoan': 'Bỏ khoản vay ngân hàng',
  'loanExpense.unlinkTitle': 'Bỏ khỏi khoản vay này?',
  'loanExpense.unlinkBody': 'Khoản chi vẫn giữ nguyên trong Sổ.',
  'loanExpense.unlinkRelease': 'Khoản chi vẫn giữ nguyên trong Sổ và tiền tiết kiệm cho khoản vay đã dùng sẽ được giải phóng.',
  'loanExpense.relinkFunding': 'Tiền tiết kiệm đã dùng từ khoản vay cũ sẽ được hoàn về khoản vay đó.',
  'loanExpense.priorFunding': '{amount} từ {purpose}',
  'loanExpense.fundingLimit': 'Tối đa {amount} trong ví này',
  'loanExpense.otherWallet': 'Ví khác cũng có tiền tiết kiệm cho khoản vay này. Đổi sang ví đó để trả, hoặc chuyển tiền về ví này trước.',
  'loanExpense.fundingPreserved': 'Giữ nguyên nguồn tiền cũ trừ khi bạn đổi số tiền này.',
  'loanExpense.useReserved': 'Dùng tiền tiết kiệm cho khoản vay',
  'loanExpense.shortfall': 'Ví này cần thêm {amount} tiền khả dụng hoặc tiền tiết kiệm cho khoản vay.',
  'loanExpense.paymentTotal': 'Tổng chia {amount}',
  'loanExpense.useTotal': 'Đặt khoản chi thành {amount}',
  'loanExpense.addExtraOrFee': 'Thêm trả thêm gốc hoặc phí',
  'loanExpense.none': 'Không',
  'wallet.goalTitle': 'Mục tiêu tiết kiệm', // REVIEW
  'wallet.goalTarget': 'Đạt {amount} trước {date}', // REVIEW
  'wallet.goalReached': 'Đã đủ', // REVIEW
  'wallet.goalPerMonth': '≈ {amount}/tháng', // REVIEW
  'wallet.goalRemaining': 'Còn thiếu', // REVIEW
  'loans.sectionTitle': 'Khoản vay', // REVIEW
  'loans.addShort': '+ Thêm', // REVIEW
  'loans.addLoan': 'Thêm khoản vay', // REVIEW
  'loans.principalLeftLabel': 'Còn nợ gốc', // REVIEW
  'loans.principalLeftSub': 'còn nợ gốc', // REVIEW
  'loans.otherPayerBadge': 'Người khác trả', // REVIEW
  'loans.listMeta': 'hợp đồng đến {end} · lãi {rate}', // REVIEW
  'loans.paidOff': 'Đã trả xong', // REVIEW
  'loans.endByPlanner': 'Xong nợ {end} · theo kế hoạch', // REVIEW
  'loans.endByContract': 'Xong nợ {end} · theo hợp đồng (chưa chọn kế hoạch)', // REVIEW
  'loans.upcomingTitle': 'Sắp tới', // REVIEW
  'loans.upcomingInterest': '{date} · Lãi kỳ này', // REVIEW
  'loans.upcomingInterestMeta': 'bắt buộc · ước tính, chờ ngân hàng báo', // REVIEW
  'loans.recordShort': 'Ghi', // REVIEW
  'loans.recordInterestFor': 'Ghi trả lãi kỳ {date}', // REVIEW
  'loans.houseFund': 'Quỹ nhà', // REVIEW
  'loans.coverSub': 'Giữ đủ {months} tháng lãi (lãi +{stress}%)', // REVIEW
  'loans.coverOk': 'Đủ dự phòng', // REVIEW
  'loans.coverShort': 'Thiếu dự phòng {amount}', // REVIEW
  'loans.rateTitle': 'Lãi suất', // REVIEW
  'loans.rateSummary': '{total}% = {partA}% + {partB}% · từ {date}', // REVIEW
  'loans.planRowTitle': 'Kế hoạch trả nợ', // REVIEW
  'loans.enterBankFigure': 'Nhập số liệu ngân hàng', // REVIEW
  'loans.contractSchedule': 'Lịch theo hợp đồng', // REVIEW
  'loans.disclaimer': 'Số liệu ước tính từ dữ liệu bạn nhập. Ngân hàng là nơi quyết định.', // REVIEW
  'loans.recordPrincipal': 'Ghi trả gốc',
  'loans.recordInterest': 'Ghi trả lãi',
  'loans.planUnavailable': 'Chưa tải được kế hoạch',
  'loans.contractMaturity': 'Đáo hạn hợp đồng {end}',
  'loans.recordPayment': 'Ghi khoản trả', // REVIEW
  'loans.entrySection': 'Khoản vay ngân hàng', // REVIEW
  'loans.entryPartInterest': 'Trả lãi', // REVIEW
  'loans.entryPartFee': 'Phí trả trước', // REVIEW
  'loans.entryHintInterest':
    'Tham khảo: lãi kỳ này app ước tính khoảng {amount}. Nhập số trên thông báo ngân hàng.', // REVIEW
  'loans.payTo': 'Trả vào: {loan}', // REVIEW
  'loans.receiveFrom': 'Nhận từ: {loan}', // REVIEW
  'loans.linkLoan': 'Khoản vay', // REVIEW
  'loans.disburseMore': 'Nhận thêm tiền vay', // REVIEW
  'loans.disburseMoreTitle': 'Nhận thêm tiền vay · {loan}', // REVIEW
  'loans.disburseSave': 'Ghi vào ví', // REVIEW
  'loans.disburseSaveTo': 'Ghi {amount} vào {wallet}', // REVIEW
  'loans.disbursePreview': 'Còn nợ gốc: {before} → {after} · {wallet} +{amount}', // REVIEW
  'loans.disburseAmountMin': 'Nhập tối thiểu {min}', // REVIEW
  'loans.disburseDateBeforeStart': 'Ngày không thể trước ngày bắt đầu vay ({date})', // REVIEW
  'loans.disburseDateAfterEnd': 'Ngày này sau ngày đáo hạn khoản vay ({date})', // REVIEW
  'loans.disbursementSavedDetail': 'Đã ghi {amount}, còn nợ gốc {after}', // REVIEW
  'loans.disbursementsTitle': 'Các lần nhận tiền vay', // REVIEW
  'loans.disbursementOriginal': 'Lần đầu', // REVIEW
  'loans.disbursementOriginalMeta': 'giải ngân {date}', // REVIEW
  'loans.disbursementOrdinal': 'Lần {n}', // REVIEW
  'loans.disbursedTotal': 'Tổng đã vay: {amount}', // REVIEW
  'loans.disbursementDeleteLabel': 'Xóa lần nhận {amount} ngày {date}', // REVIEW
  'loans.disbursementDeleteTitle': 'Xóa lần nhận {amount} ngày {date}?', // REVIEW
  'loans.disbursementDeleteConfirm': 'Xóa lần giải ngân này và khoản thu trong ví?', // REVIEW
  'loans.disbursementDeleteConfirmDetail': 'Nợ gốc sẽ giảm còn {after} và khoản thu trong ví {wallet} sẽ bị xóa.', // REVIEW
  'loans.disbursementDeleteConfirmNoWallet': 'Nợ gốc sẽ giảm còn {after} và khoản thu trong ví sẽ bị xóa.', // REVIEW
  'loans.kindLabel': 'Loại', // REVIEW
  'loans.kindInstallment': 'Trả góp kỳ này', // REVIEW
  'loans.kindPrepay': 'Trả trước gốc', // REVIEW
  'loans.remainingAfter': 'Còn nợ sau lần này: {amount}', // REVIEW
  'loans.installmentSplit': 'Lãi {interest} · gốc {principal}', // REVIEW
  'loans.planRowDetail': 'lãi {interest} · gốc {principal}', // REVIEW
  'loans.adoptConfirmCancel': 'Thôi', // REVIEW
  'loans.fundInWallet': 'Trong quỹ', // REVIEW
  'loans.fundTarget': 'Mục tiêu', // REVIEW
  'loans.fundTargetAutoNote': 'Mục tiêu tính từ khoản vay, không cần tự nhập.', // REVIEW
  'loans.fundCalcTitle': 'Cách tính mục tiêu', // REVIEW
  'loans.fundCoverMonthsTitle': 'Giữ đủ lãi cho', // REVIEW
  'loans.fundCoverMonthsSub': 'khi không có thu nhập', // REVIEW
  'loans.fundCoverMonthsValue': '{months} tháng', // REVIEW
  'loans.fundStressTitle': 'Phòng lãi suất tăng thêm', // REVIEW
  'loans.fundStressSub': 'tính lãi cao hơn hiện tại', // REVIEW
  'loans.fundSheetTitle': 'Cách tính quỹ nhà', // REVIEW
  'loans.fundSheetMonthsLabel': 'Giữ đủ lãi cho (tháng)', // REVIEW
  'loans.fundSheetStressLabel': 'Phòng lãi suất tăng thêm (%)', // REVIEW
  'loans.fundSheetFormula':
    'Mục tiêu = lãi {months} tháng tới tính ở {base}% + {stress}% = {total}%.', // REVIEW
  'loans.formAddTitle': 'Thêm khoản vay', // REVIEW
  'loans.formEditTitle': 'Sửa khoản vay', // REVIEW
  'loans.formName': 'Tên', // REVIEW
  'loans.formLender': 'Ngân hàng', // REVIEW
  'loans.formPrincipal': 'Số tiền vay', // REVIEW
  'loans.formStartDate': 'Ngày giải ngân', // REVIEW
  'loans.formEndDate': 'Ngày hết hạn', // REVIEW
  'loans.formInterestSchedule': 'Trả lãi', // REVIEW
  'loans.formIntervalWeekly': 'Tuần', // REVIEW
  'loans.formIntervalMonthly': 'Tháng', // REVIEW
  'loans.formIntervalYearly': 'Năm', // REVIEW
  'loans.formIntervalCustom': 'Tự nhập', // REVIEW
  'loans.formPrincipalMode': 'Trả gốc', // REVIEW
  'loans.formModeFree': 'Tự do', // REVIEW
  'loans.formModeEqual': 'Gốc đều', // REVIEW
  'loans.formModeAnnuity': 'Trả đều', // REVIEW
  'loans.formRateLabel': 'Lãi suất = phần cố định + phần thả nổi', // REVIEW
  'loans.formFundWallet': 'Ví tiết kiệm để trả lãi', // REVIEW
  'loans.formOtherPayerTitle': 'Người khác trả', // REVIEW
  'loans.formOtherPayerSub': 'Không tính vào kế hoạch và quỹ', // REVIEW
  'loans.formAdvancedTitle': 'Nâng cao', // REVIEW
  'loans.formAdvancedSub': 'Hết ân hạn gốc', // REVIEW
  'loans.formSave': 'Lưu khoản vay', // REVIEW
  'loans.formDelete': 'Xóa khoản vay', // REVIEW
  'loans.rateSheetTitle': 'Đổi lãi suất', // REVIEW
  'loans.rateSheetSub': 'Nhập khi ngân hàng báo lãi suất mới.', // REVIEW
  'loans.rateSheetFromDate': 'Từ ngày', // REVIEW
  'loans.rateSheetParts': 'Phần cố định · Phần thả nổi', // REVIEW
  'loans.rateSheetInvalid': 'Nhập tỷ lệ từ 0 đến 100, ví dụ 7,5.',
  'loans.rateSheetTotal': '= {total}% / năm', // REVIEW
  'loans.rateSheetSave': 'Lưu lãi suất', // REVIEW
  'loans.bankSheetTitle': 'Nhập số liệu ngân hàng', // REVIEW
  'loans.bankSheetSub': 'Lấy từ ứng dụng ngân hàng. Số ngân hàng luôn đúng hơn.', // REVIEW
  'loans.bankSheetDate': 'Ngày', // REVIEW
  'loans.bankPrincipalHelp': 'Nhập dư nợ gốc theo sao kê. Nhập 0 nếu đã trả hết gốc.',
  'loans.planForecast': '{amount}/tháng · dự kiến xong {end}',
  'loans.jumpToFinal': 'Đến kỳ cuối',
  'loans.bankSheetPrincipalLeft': 'Dư nợ gốc (bắt buộc)', // REVIEW
  'loans.bankSheetInterestDue': 'Lãi kỳ này (nếu có)', // REVIEW
  'loans.bankSheetDiff':
    'Ngân hàng: {bank} · App: {app} · lệch {diff}. Từ giờ app dùng số của ngân hàng.', // REVIEW
  'loans.emptyBody': 'Theo dõi dư nợ gốc, ngày trả lãi và kế hoạch trả nợ sớm.', // REVIEW
  'loans.changeSummary':
    'Lãi kỳ tới {beforeInterest} → {afterInterest} · xong nợ {beforeEnd} → {afterEnd}', // REVIEW
  'loans.changeCoverShort': ' · quỹ cần thêm {short}', // REVIEW
  'loans.scheduleEmpty': 'Không còn kỳ trả nào.', // REVIEW
  'loans.scheduleBalanceAfter': 'Còn lại {amount}', // REVIEW
  'loans.formInterestDay': 'Ngày trả lãi', // REVIEW
  'loans.formInterestWeekday': 'Thứ trả lãi hằng tuần (0 CN – 6 T7)', // REVIEW
  'loans.formInterestYearly': 'Ngày/tháng trả lãi hằng năm (MM-DD)', // REVIEW
  'loans.formInterestYearlyInvalid': 'Nhập tháng-ngày hợp lệ dạng MM-DD (ví dụ 12-25).', // REVIEW
  'loans.formInterestDates': 'Danh sách ngày (YYYY-MM-DD, cách nhau bằng dấu phẩy)', // REVIEW
  'loans.formRatePartA': 'Phần cố định (%)', // REVIEW
  'loans.formRatePartB': 'Phần thả nổi (%)', // REVIEW
  'loans.formNoFundWallet': 'Chưa chọn ví tiết kiệm', // REVIEW
  'loans.formGraceEnd': 'Hết ân hạn gốc (tùy chọn)', // REVIEW
  'loans.formDeleteConfirm': 'Xóa khoản vay này? Lịch sử trả nợ của khoản vay sẽ bị xóa.', // REVIEW
  'loans.bankSheetSave': 'Lưu số liệu', // REVIEW
  'loans.bankSheetSavedTitle': 'Số liệu đã nhập', // REVIEW
  'loans.bankSheetDeleteAria': 'Xóa số liệu ngày {date}', // REVIEW
  'loans.bankSheetDeleteTitle': 'Xóa số liệu ngân hàng?', // REVIEW
  'loans.bankSheetDeleteConfirm':
    'Xóa số liệu ngày {date} (dư nợ {principal})? Ứng dụng sẽ tính lại từ lịch sử trả nợ.', // REVIEW
  'loans.bankSheetDeleteCta': 'Xóa số liệu', // REVIEW
  'loans.fundSave': 'Lưu', // REVIEW
  'loans.fundSaved': 'Đã lưu cách tính quỹ nhà', // REVIEW
  'loans.fundOpenWallet': 'Xem ví và giao dịch', // REVIEW
  'loans.maturityLump': 'Đáo hạn hợp đồng {date} · trả gốc {amount}', // REVIEW
  'loans.endLumpMeta': 'Trả một lần cuối kỳ {date}: {amount}', // REVIEW
  'loans.endLumpContractMeta': 'Theo hợp đồng: trả hết gốc một lần ngày {date}', // REVIEW
  'loans.otherPayerHeroMeta': 'Người khác trả · không lập kế hoạch', // REVIEW
  'loans.fundVerdictOk': 'Đủ, dư {amount}', // REVIEW
  'loans.fundVerdictExact': 'Vừa đủ mục tiêu', // REVIEW
  'loans.fundVerdictShort': 'Còn thiếu {amount}', // REVIEW
  'loans.formSaveReasonName': 'Nhập tên khoản vay để lưu.', // REVIEW
  'loans.formSaveReasonPrincipal': 'Nhập số tiền vay lớn hơn 0.', // REVIEW
  'loans.formSaveReasonEndDate': 'Chọn ngày hết hạn sau ngày giải ngân.', // REVIEW
  'loans.formSaveReasonInterest': 'Nhập lịch trả lãi hợp lệ.', // REVIEW
  'loans.formSaveReasonRate': 'Nhập lãi suất hợp lệ (0–100%).', // REVIEW
  'loans.disburseLabel': 'Ghi tiền vay vào ví', // REVIEW
  'loans.disburseHint': 'Tạo một khoản thu “Đi vay” bằng số tiền gốc vào ví trả nợ, vào ngày giải ngân', // REVIEW
  'loans.disburseNote': 'Giải ngân khoản vay', // REVIEW
  'loans.disburseFailed': 'Đã lưu khoản vay nhưng chưa ghi được tiền vào ví. Hãy thêm từ nút +.', // REVIEW
  'loans.planner.title': 'Kế hoạch trả nợ', // REVIEW
  'loans.planner.saveInterest': 'Mỗi kỳ để dành lãi', // REVIEW
  'loans.planner.payPrincipal': 'Mỗi kỳ trả gốc', // REVIEW
  'loans.planner.depositMaturity': 'Ngày đáo hạn gợi ý: {example}.',
  'loans.planner.depositHint': 'Gửi tiết kiệm kỳ hạn đáo hạn trước {date} (ví dụ {example})', // REVIEW
  'loans.planner.projectedEnd': 'Xong nợ dự kiến', // REVIEW
  'loans.planner.byContract': 'Theo hợp đồng', // REVIEW
  'loans.planner.totalRemainingInterest': 'Tổng lãi còn lại', // REVIEW
  'loans.planner.upcomingInterest': 'Các kỳ lãi sau', // REVIEW
  'loans.planner.shortInterest': 'Chưa đủ để dành lãi · thiếu {amount}/tháng', // REVIEW
  'loans.planner.shortRequiredPrincipal': 'Chưa đủ gốc bắt buộc · thiếu {amount}', // REVIEW
  'loans.planner.calcAmountError': 'Nhập số tiền VND lớn hơn 0.',
  'loans.planner.calcRateError': 'Nhập lãi suất từ 0 đến 100%.',
  'loans.planner.calcTermError': 'Nhập thời hạn dương, tối đa 600 tháng và làm tròn được ít nhất 1 ngày.',
  'loans.planner.calcTermHint': 'Tối đa 600 tháng, thời hạn làm tròn phải ít nhất 1 ngày.',
  'loans.planner.quickCalcShortcut': 'Máy tính nhanh',
  'loans.planner.quickCalcTitle': 'Máy tính nhanh: gửi tiết kiệm hay trả trước?', // REVIEW
  'loans.planner.quickCalcNote': 'Không ảnh hưởng kế hoạch', // REVIEW
  'loans.planner.rowCurrent': '{amount}/tháng · xong {end}', // REVIEW
  'loans.planner.rowCurrentNoEnd': '{amount}/tháng', // REVIEW
  'loans.planner.rowUnset': 'Chưa đặt', // REVIEW
  'loans.planner.projectedEndSub': 'nếu mỗi kỳ trả gốc như trên · lãi suất hiện tại {rate}%', // REVIEW
  'loans.planner.contractInterestSub': '(hợp đồng {amount})', // REVIEW
  'loans.planner.billFirstSub': 'tính trên gốc đã trả · chờ ngân hàng xác nhận', // REVIEW
  'loans.planner.billPlannedSub': 'nếu theo kế hoạch trên', // REVIEW
  'loans.planner.noActiveLoans': 'Chưa có khoản vay nào đang trả.', // REVIEW
  'loans.planner.quickCalcAmount': 'Số tiền', // REVIEW
  'loans.planner.quickCalcSavingsRate': 'Lãi suất tiết kiệm (%/năm)', // REVIEW
  'loans.planner.quickCalcTerm': 'Kỳ hạn (tháng)', // REVIEW
  'loans.planner.quickCalcLoanRate': 'Lãi suất vay (%/năm)', // REVIEW
  'loans.planner.quickCalcSavingsResult': 'Lãi tiết kiệm', // REVIEW
  'loans.planner.quickCalcLoanResult': 'Lãi vay tiết kiệm được', // REVIEW
  'loans.planner.quickCalcDaysNote': 'Tính cho cùng {days} ngày ({months} tháng).', // REVIEW
  'loans.planner.inPlanPill': 'Trong kế hoạch “{plan}”', // REVIEW
  'loans.planner.notInPlanPill': 'Chưa trong kế hoạch', // REVIEW
  'loans.planner.notInPlanHint': 'Chọn số cố định hoặc tỷ lệ để dành mỗi kỳ.', // REVIEW
  'loans.planner.addToPlan': 'Thêm vào kế hoạch phân bổ', // REVIEW
  'loans.planner.editInPlan': 'Sửa trong kế hoạch', // REVIEW
  'loans.planner.perPaydayFixed': 'Mỗi kỳ: {amount} (số cố định)', // REVIEW
  'loans.planner.perPaydayPercent': 'Mỗi kỳ: {pct}% thu nhập ≈ {amount}', // REVIEW
  'loans.planner.nextBillLabel': 'Lãi phải trả {date}', // REVIEW
  'loans.planner.nextBill': 'Kỳ lãi kế tiếp',
  'loans.planner.stillNeeded': 'Còn thiếu {amount}',
  'loans.planner.billUnknown': 'Chưa có ước tính cho kỳ lãi kế tiếp.',
  'loans.planner.noIncomeForecast': 'Thu nhập ước tính bằng 0 nên chưa có tiền phân bổ theo tỷ lệ. Bổ sung khoản thu VND còn thiếu trong 3 tháng trọn vẹn gần nhất hoặc sửa kế hoạch để dùng số tiền cố định.',
  'loans.planner.zeroForecast': 'Mỗi kỳ chưa dành tiền cho khoản vay. Hãy sửa mức phân bổ để xem dự kiến trả hết nợ.',
  'loans.planner.noForecast': 'Chưa có dự kiến trả hết nợ cho khoản vay này.',
  'loans.planner.walletUnavailable': 'Chưa tải được thông tin ví tiết kiệm.',
  'loans.planner.rateSource': 'Khoản vay lấy lãi suất',
  'loans.billFullySaved': 'Đã để dành đủ', // REVIEW
  'loans.planner.billReached': 'Đã đủ', // REVIEW
  'loans.planner.billSavedOf': 'Đã có {saved} / cần {bill}', // REVIEW
  'loans.planner.billReachedNext': 'Tiền để dành tiếp theo cho kỳ {next}.', // REVIEW
  'loans.planner.coveredThenNext': 'Tiền để dành mỗi kỳ sẽ dùng cho kỳ lãi {next}.', // REVIEW
  'loans.planner.savedNow': 'Đang có trong {wallet}', // REVIEW
  'loans.formInterestEvery': 'Chu kỳ', // REVIEW
  'loans.intervalEveryMonths': 'mỗi {n} tháng', // REVIEW
  'loans.intervalEveryYears': 'mỗi {n} năm', // REVIEW
  'loans.formMinPrincipalPerYear': 'Gốc tối thiểu mỗi năm', // REVIEW
  'loans.formCreateSavingWallet': 'Tạo ví tiết kiệm', // REVIEW
  'loans.formNoSavingWallets': 'Chưa có ví tiết kiệm', // REVIEW
  'loans.viewPaid': 'Xem các khoản đã trả', // REVIEW
  'loans.planner.recordSavedBefore': 'Ghi số đã để dành trước đây', // REVIEW
  'loans.planner.recordSavedBeforeAmount': 'Số đã có trong {wallet}', // REVIEW
  'loans.planner.startDateRequired': 'Chọn ngày để lưu số dư ban đầu.',
  'loans.planner.recordSavedBeforeHint': 'Ghi là số dư ban đầu của ví, không tính là thu nhập.', // REVIEW
  'loans.planner.minPrincipal': 'Gốc tối thiểu: {amount}/năm', // REVIEW
  'loans.planner.noFundWallet': 'Chưa chọn ví tiết kiệm', // REVIEW
  'loans.planner.pickFundWallet': 'Chọn ví tiết kiệm', // REVIEW
  'reservation.reserveFor': 'Dành tiền cho',
  'reservation.none': 'Không dành riêng',
  'reservation.newPurpose': 'Mục đích mới',
  'reservation.purposeName': 'Tên mục đích',
  'reservation.createPurpose': 'Tạo mục đích',
  'reservation.reserveCash': 'Dành riêng tiền mặt',
  'reservation.confirmReservation': 'Xác nhận dành riêng',
  'reservation.reservedCash': 'Tiền mặt dành riêng',
  'reservation.freeCash': 'Có thể chi tiêu',
  'reservation.liquidCash': 'Số dư khả dụng trước khi dành riêng',
  'reservation.lockedDeposits': 'Tiền gửi có kỳ hạn',
  'reservation.releaseCash': 'Bỏ dành riêng',
  'reservation.releaseFor': 'Bỏ dành riêng cho {name}',
  'reservation.releaseBody': 'Bạn có thể chi tiêu lại số tiền này trong ví.',
  'reservation.confirmRelease': 'Xác nhận bỏ dành riêng',
  'reservation.assignDeposit': 'Đổi mục đích tiền gửi',
  'reservation.assignConfirm': 'Lưu mục đích',
  'reservation.depositRelease': 'Khoản tiền gửi vẫn có kỳ hạn. Mục đích dành riêng sẽ được bỏ.',
  'reservation.reinvest': 'Tái tục',
  'reservation.transfer': 'Chuyển tiền',
  'reservation.monthlyRemaining': 'Còn cần dành trong tháng',
  'reservation.monthlyProgress': 'Đã dành trong tháng',
  'reservation.latestMaturity': 'Ngày đáo hạn phù hợp muộn nhất',
  'reservation.maturityWarning': 'Khoản gửi đáo hạn sau kỳ thanh toán ngày {date}. Bạn vẫn có thể lưu.',
  'reservation.projection': 'Dự kiến cả gốc và lãi',
  'reservation.releaseFunding': 'Bỏ dành riêng để thanh toán',
  'reservation.editLots': 'Chọn phần tiền sử dụng',
  'reservation.freshCash': 'Tiền chưa dành riêng',
  'reservation.principalLot': 'Tiền gốc ngày {date}',
  'reservation.interestLot': 'Tiền lãi ngày {date}',
  'reservation.lotAvailable': '{source} · còn {amount}',
  'reservation.shortfall': 'Chọn ít nhất {amount} từ tiền dành riêng.',
  'reservation.depositAssign': 'Gán mục đích cho tiền gửi',
  'reservation.confirmTransfer': 'Xác nhận chuyển tiền',
  'reservation.movePurpose': 'Chuyển sang mục đích khác',
  'reservation.confirmMove': 'Xác nhận thay đổi',
  'deposit.rate': 'Lãi suất',
  'deposit.ratePerYear': '{rate}%/năm', // REVIEW
  'deposit.startDate': 'Ngày gửi',
  'deposit.endDate': 'Ngày đáo hạn',
  'deposit.term': 'Kỳ hạn',
  'deposit.months': '{n} tháng',
  'deposit.pickDate': 'hoặc chọn ngày',
  'deposit.summaryTitle': 'Ngày {date} tiền tự về lại ví:',
  'deposit.principal': 'Tiền gốc',
  'deposit.interestEstimate': 'Lãi (ước tính)',
  'deposit.notCounted': 'Trước ngày đó, khoản này chưa tính vào số dư ví.', // REVIEW
  'wallet.lockedLine': '{amount} đang gửi có kỳ hạn, chưa tính vào số dư', // REVIEW
  'wallet.depositsTitle': 'Đang gửi · {n} khoản',
  'wallet.depositEnds': 'Đáo hạn {date}',
  'wallet.depositMeta': '{term} · {rate}%/năm · gửi {start}',
  'wallet.daysLeft': 'còn {n} ngày',
  'wallet.interestLine': '+{amount} lãi',
  'deposit.closeEarly': 'Tất toán trước hạn',
  'deposit.closeEarlyBody': 'Gốc {amount} về ví {date}; bỏ lãi ước tính {interest}.', // REVIEW
  'deposit.delete': 'Xóa khoản gửi',
  'deposit.edit': 'Sửa',
  'deposit.perYearSuffix': '%/năm', // REVIEW
  'deposit.days': '{n} ngày', // REVIEW
  'deposit.deleteBodyActive': 'Khoản gửi và giao dịch gửi tiền sẽ bị xóa; {amount} tính lại vào số dư ví.', // REVIEW
  'deposit.deleteBodyActivePaidFrom': 'Khoản gửi và giao dịch gửi tiền sẽ bị xóa; {amount} trả lại {wallet}.', // REVIEW
  'deposit.deleteBodyDone': 'Khoản gửi và các giao dịch gửi, về ví, tiền lãi sẽ bị xóa.', // REVIEW
  'deposit.rateFormat': 'Nhập lãi suất dạng 5,2', // REVIEW
  'deposit.startWay': 'Gửi tiết kiệm có kỳ hạn', // REVIEW
  'deposit.note': 'Ghi chú', // REVIEW
  'deposit.statusMatured': 'Đã về ví {date}', // REVIEW
  'deposit.statusClosed': 'Đã tất toán trước hạn', // REVIEW
  'deposit.interest': 'Lãi', // REVIEW
  'wallet.endsToday': 'Hôm nay đáo hạn', // REVIEW
  'deposit.months_one': '1 tháng', // REVIEW
  'deposit.days_one': '1 ngày', // REVIEW
  'wallet.daysLeft_one': 'còn 1 ngày', // REVIEW
  'wallet.interestEstimateLine': '~+{amount} lãi', // REVIEW
  'deposit.ratePlaceholder': '5,2', // REVIEW
  'deposit.alreadyEnded': 'Đã đáo hạn: lưu xong, gốc + lãi về ví ngay (ghi ngày {date}).', // REVIEW
  'deposit.closedSnack': 'Đã tất toán · {amount} về ví {date}', // REVIEW
  'deposit.deletedSnack': 'Đã xóa khoản gửi', // REVIEW
  'deposit.closeDate': 'Ngày tất toán', // REVIEW
  'loans.planner.monthShort': 'Th{m}', // REVIEW
  'loans.planner.lockedNote': 'Khoản {amount} đáo hạn {date}, sau kỳ này nên chưa tính.',
  'loans.planner.upcomingTitle': 'Tiền tiết kiệm sắp về',
  'loans.planner.upcomingFoot': 'Gốc + lãi ước tính, về lại ví vào ngày đáo hạn.',
  'loans.planner.lockedFor': 'Dùng cho kỳ {date}.',
  'loans.planner.lockedForOther': 'Dùng cho kỳ {date} của {loan}.',
  'loans.planner.depositBillIn': 'Tiết kiệm về {date}: +{amount}',
  'loans.planner.depositBillEnough': 'Đủ',
  'loans.planner.depositBillShort': 'còn thiếu {amount}',
  'loans.planner.returnFor': 'Kỳ lãi {date} · {loan}',
  'loans.planner.returnEnough': 'đủ',
  'loans.planner.returnPart': 'góp {amount} / {total}',
  'loans.planner.returnMore': '+{n} kỳ sau',
  'loans.planner.returnNoLoan': 'Ví này không trả khoản vay nào',
  'loans.planner.returnNoBill': 'Chưa cần cho kỳ lãi nào',
};
