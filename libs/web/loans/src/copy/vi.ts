import type { en } from './en';

// Vietnamese copy only this library uses. House style: the top of libs/web/i18n/src/vi.ts.
export const vi: Record<keyof typeof en, string> = {
  'loanManual.reconfirmRefreshed': 'Tôi đã kiểm tra thông tin khoản vay vừa cập nhật',
  'loanManual.reversalUnavailable': 'Hoạt động này không còn có thể hoàn tác.',
  'loanManual.settlementUnavailable': 'Khoản vay vừa cập nhật không còn đủ điều kiện tất toán.',
  'loanManual.reviewSchedule': 'Xác nhận lịch trả nợ ngân hàng.',
  'loanManual.reviewTarget': 'Xác nhận mục tiêu tiết kiệm hằng tháng.',
  'loanManual.reviewReservations': 'Xác nhận tiền tiết kiệm dành riêng cho khoản vay.',
  'loanManual.reviewBankFigure': 'Dư nợ ngân hàng từng ghi nhận khác với dư nợ tính toán.',
  'loanManual.reviewLegacyEstimate': 'Ước tính trước đây chưa đủ. Nhập thông tin khoản vay trong phần Sửa khoản vay.',
  'loanManual.reviewPlanLinks': 'Một số kế hoạch phân bổ đã liên kết với khoản vay này.',
  'loanManual.reviewPlans': 'Kiểm tra kế hoạch phân bổ bị ảnh hưởng ({count})',
  'loanManual.targetMissing': 'Đặt mục tiêu tiết kiệm hằng tháng trong phần Sửa khoản vay.',
  'loanManual.checkPayment': 'Kiểm tra ngày thanh toán, số tiền còn lại và xác nhận dư nợ nếu được yêu cầu.',
  'loanManual.note': 'Ghi chú',
  'loanManual.create': 'Tạo khoản vay',
  'loanManual.edit': 'Sửa khoản vay',
  'loanManual.name': 'Tên khoản vay',
  'loanManual.startDate': 'Ngày bắt đầu',
  'loanManual.openingPrincipal': 'Dư nợ gốc ban đầu',
  'loanManual.openingWallet': 'Ví nhận tiền vay ban đầu',
  'loanManual.openingWalletNone': 'Không chọn ví',
  'loanManual.target': 'Mục tiêu tiết kiệm hằng tháng',
  'loanManual.bankEnd': 'Ngày đáo hạn theo ngân hàng',
  'loanManual.schedule': 'Lịch trả nợ ngân hàng',
  'loanManual.monthly': 'Trả lãi',
  'loanManual.annual': 'Kỳ trả hằng năm',
  'loanManual.date': 'Ngày',
  'loanManual.minAnnualPrincipal': 'Gốc tối thiểu / năm',
  'loanManual.rate': 'Lãi suất (%/năm)',
  'loanManual.dueDay': 'Ngày trả lãi',
  'loanManual.interestEvery': 'Kỳ trả lãi',
  'loanManual.everyMonth': 'Hằng tháng',
  'loanManual.everyMonths': '{count} tháng một lần',
  'loanManual.termsIncomplete': 'Để lưu, hãy nhập lãi suất, ngày trả lãi từ 1 đến 31, và ngày kết thúc sau hôm nay, trong vòng 50 năm từ ngày bắt đầu.',
  'loanManual.suggestedTarget': 'Mức tối thiểu gợi ý mỗi tháng',
  'loanManual.useSuggested': 'Dùng số này',
  'loanManual.suggestedNeedsTerms': 'Nhập thông tin khoản vay ở trên để xem mức tối thiểu gợi ý.',
  'loanManual.estimate': 'Ước tính ngày trả xong',
  'loanManual.paidOffAround': 'Trả xong khoảng {month}',
  'loanManual.readinessSummary': 'Tiết kiệm & sẵn sàng',
  'loanManual.assumptionsToggle': 'Cách tính dự báo này',
  'loanManual.reviewNeeded': 'Cần kiểm tra',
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
  'loanManual.nextMonthly': 'Kỳ trả lãi tiếp theo',
  'loanManual.overdue': 'Quá hạn',
  'loanManual.partial': 'Đã trả một phần',
  'loanManual.incomplete': 'Lịch trả nợ chưa đủ. Nhập thông tin khoản vay trong phần Sửa khoản vay để ước tính tốt hơn.',
  'loanManual.noSchedule': 'Chưa nhập kỳ trả nợ ngân hàng.',
  'loanManual.inconsistent': 'Lịch trả nhiều gốc hơn số bạn còn nợ. Mở Sửa khoản vay và lưu để tính lại.',
  'loanManual.review': 'Kiểm tra dư nợ ban đầu, mục tiêu tháng và các kỳ trả sắp tới.',
  'loanManual.confirmReview': 'Tôi đã kiểm tra số liệu khoản vay được chuyển sang',
  'loanManual.projection': 'Dự báo khả năng tất toán',
  'loanManual.ready': 'Dự kiến đủ tiền vào {date}',
  'loanManual.projectionReason': 'Cần thêm thông tin ngân hàng hoặc tiền tiết kiệm để dự báo.',
  'loanManual.projectedGap': 'Dự kiến thiếu {amount} vào {date}.',
  'loanManual.payoffGap': 'Dự kiến thiếu {amount} để tất toán.',
  'loanManual.projectionAssumptions': 'Giả định tiền dành được góp cuối mỗi tháng và giữ ở dạng tiền mặt, lãi trả từ lương, không có tiền lãi thêm, phí hay trả gốc trước hạn.',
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
  'loanManual.reviewDraw': 'Sau khi ghi khoản giải ngân này, mở Sửa khoản vay và lưu để tính lại lịch trả.',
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
  'loanExpense.unlink': 'Bỏ liên kết',
  'loanExpense.removeLoan': 'Bỏ khoản vay ngân hàng',
  'loanExpense.unlinkTitle': 'Bỏ khỏi khoản vay này?',
  'loanExpense.unlinkBody': 'Khoản chi vẫn giữ nguyên trong Sổ.',
  'loanExpense.unlinkRelease': 'Khoản chi vẫn giữ nguyên trong Sổ và tiền tiết kiệm cho khoản vay đã dùng sẽ được giải phóng.',
  'loanExpense.relinkFunding': 'Tiền tiết kiệm đã dùng từ khoản vay cũ sẽ được hoàn về khoản vay đó.',
  'loanExpense.priorFunding': '{amount} từ {purpose}',
  'loanExpense.fundingLimit': 'Tối đa {amount} trong ví này',
  'loanExpense.otherWallet': 'Ví khác cũng có tiền tiết kiệm cho khoản vay này. Đổi sang ví đó để trả, hoặc chuyển tiền về ví này trước.',
  'loanExpense.useReserved': 'Dùng tiền tiết kiệm cho khoản vay',
  'loanExpense.shortfall': 'Ví này cần thêm {amount} tiền khả dụng hoặc tiền tiết kiệm cho khoản vay.',
  'loanExpense.paymentTotal': 'Tổng chia {amount}',
  'loanExpense.useTotal': 'Đặt khoản chi thành {amount}',
  'loanExpense.addExtraOrFee': 'Thêm trả thêm gốc hoặc phí',
  'loanExpense.none': 'Không',
  'wallet.goalTitle': 'Mục tiêu tiết kiệm', // REVIEW
  'wallet.goalTarget': 'Đạt {amount} trước {date}', // REVIEW
  'wallet.goalTargetNoDate': 'Đạt {amount}', // REVIEW
  'wallet.goalReached': 'Đã đủ', // REVIEW
  'wallet.goalPerMonth': '≈ {amount}/tháng', // REVIEW
  'wallet.goalRemaining': 'Còn thiếu', // REVIEW
  'wallet.goalStartNew': 'Đặt mục tiêu mới', // REVIEW
  'wallet.goalOpenPlan': 'Mở kế hoạch', // REVIEW
  'loans.sectionTitle': 'Khoản vay', // REVIEW
  'loans.addShort': '+ Thêm', // REVIEW
  'loans.addLoan': 'Thêm khoản vay', // REVIEW
  'loans.principalLeftSub': 'còn nợ gốc', // REVIEW
  'loans.entrySection': 'Khoản vay ngân hàng', // REVIEW
  'loans.disbursePreview': 'Còn nợ gốc: {before} → {after} · {wallet} +{amount}', // REVIEW
  'loans.remainingAfter': 'Còn nợ sau lần này: {amount}', // REVIEW
  'loans.rateSheetTitle': 'Đổi lãi suất', // REVIEW
  'loans.rateSheetSub': 'Nhập khi ngân hàng báo lãi suất mới.', // REVIEW
  'loans.rateSheetFromDate': 'Từ ngày', // REVIEW
  'loans.rateSheetParts': 'Phần cố định · Phần thả nổi', // REVIEW
  'loans.rateSheetInvalid': 'Nhập tỷ lệ từ 0 đến 100, ví dụ 7,5.',
  'loans.rateSheetTotal': '= {total}% / năm', // REVIEW
  'loans.rateSheetSave': 'Lưu lãi suất', // REVIEW
  'loans.formRatePartA': 'Phần cố định (%)', // REVIEW
  'loans.formRatePartB': 'Phần thả nổi (%)', // REVIEW
  'loans.planner.calcAmountError': 'Nhập số tiền VND lớn hơn 0.',
  'loans.planner.calcRateError': 'Nhập lãi suất từ 0 đến 100%.',
  'loans.planner.calcTermError': 'Nhập thời hạn dương, tối đa 600 tháng và làm tròn được ít nhất 1 ngày.',
  'loans.planner.calcTermHint': 'Tối đa 600 tháng, thời hạn làm tròn phải ít nhất 1 ngày.',
  'loans.planner.quickCalcTitle': 'Máy tính nhanh: gửi tiết kiệm hay trả trước?', // REVIEW
  'loans.planner.quickCalcNote': 'Không ảnh hưởng kế hoạch', // REVIEW
  'loans.planner.quickCalcAmount': 'Số tiền', // REVIEW
  'loans.planner.quickCalcSavingsRate': 'Lãi suất tiết kiệm (%/năm)', // REVIEW
  'loans.planner.quickCalcTerm': 'Kỳ hạn (tháng)', // REVIEW
  'loans.planner.quickCalcLoanRate': 'Lãi suất vay (%/năm)', // REVIEW
  'loans.planner.quickCalcSavingsResult': 'Lãi tiết kiệm', // REVIEW
  'loans.planner.quickCalcLoanResult': 'Lãi vay tiết kiệm được', // REVIEW
  'loans.planner.quickCalcDaysNote': 'Tính cho cùng {days} ngày ({months} tháng).', // REVIEW
  'loans.planner.rateSource': 'Khoản vay lấy lãi suất',
  'loans.planner.billSavedOf': 'Đã có {saved} / cần {bill}', // REVIEW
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
  'depositLoan.label': 'Để dành cho khoản vay',
  'depositLoan.none': 'Không',
  'depositLoan.pick': 'Tiết kiệm cho khoản vay nào?',
  'depositLoan.remove': 'Bỏ liên kết với {name}',
  'depositLoan.hint': 'Được tính cho khoản vay này đến khi đáo hạn. Sau đó tiền về ví.',
  'depositLoan.endsAfterBill': 'Khoản gửi kết thúc sau kỳ trả nợ ngày {date}, kỳ này cần số tiền đó. Bạn vẫn có thể lưu.',
  'depositLoan.stopsCounting': 'Khoản này sẽ không còn tính là tiền để dành cho {name}.',
  'loanSavings.settleUnlinks': 'Các khoản đang gửi sẽ được gỡ khỏi khoản vay này và vẫn gửi như bình thường.',
  'loanSavings.title': 'Tiết kiệm cho khoản vay này',
  'loanSavings.savedSoFar': 'Đã để dành',
  'loanSavings.empty': 'Chưa có khoản nào. Hãy chọn khoản vay này khi gửi tiết kiệm.',
  'loanSavings.monthRule': 'Tính các khoản gửi mới trong tháng. Không tính tiền gửi lại từ khoản đã đáo hạn.',
  'loanSavings.returned': '{amount} đã về ví {wallet} ngày {date}, sẵn sàng cho kỳ trả tới.',
  'loanSavings.saveAgain': 'Gửi lại',
};
