import type { en } from './en';

// Vietnamese copy only this library uses. House style: the top of libs/web/i18n/src/vi.ts.
export const vi: Record<keyof typeof en, string> = {
  'loanManual.borrowLinkHelp': 'Chọn khoản vay sẽ cộng số tiền này vào dư nợ gốc. Để ghi tiền vay ban đầu, chọn ví nhận tiền khi tạo khoản vay.',
  'reservation.reviewUpdatedFunding': 'Xác nhận nguồn tiền mới',
  'loanExpense.deleteBody': 'Xóa khoản chi này sẽ hoàn tác khoản trả nợ và hoàn lại tiền tiết kiệm đã dùng.',
  'loanExpense.paymentDetails': 'Khoản trả nợ',
  'loanExpense.undoFailed': 'Không thể hoàn tác thay đổi khoản trả nợ. Hãy mở khoản chi để kiểm tra.',
  'landing.headline': 'Chia tiền chuyến đi. Trả nhau bằng VietQR.',
  'landing.tagline': 'Bạn bè vào từ một link trong nhóm chat, không cần tài khoản.',
  'landing.howItWorks': 'Cách hoạt động',
  'landing.step1': 'Tạo chuyến đi',
  'landing.step1Body': 'Thêm những ai đi cùng.',
  'landing.step2': 'Gửi một link',
  'landing.step2Body': 'Mỗi người tự thêm khoản mình đã trả.',
  'landing.step3': 'Trả nhau bằng VietQR',
  'landing.step3Body': 'Chuyển khoản cho nhau bằng mã VietQR.',
  'book.partialBalance': 'Tổng tạm tính · chưa quy đổi: {wallets}',
  'book.allTransactions': 'Tất cả giao dịch',
  'book.title': 'Sổ chi tiêu', // REVIEW
  'book.emptyTitle': 'Bắt đầu bằng một chiếc ví', // REVIEW
  'book.emptyBody': 'Ví là nơi bạn giữ tiền: tiền mặt, tài khoản ngân hàng, quỹ đầu tư. Tạo ví đầu tiên để bắt đầu.', // REVIEW
  'book.createWallet': 'Tạo ví đầu tiên', // REVIEW
  'book.walletSheetTitle': 'Ví đầu tiên của bạn', // REVIEW
  'book.walletSheetBody': 'Ví này sẽ là ví mặc định. Các khoản chi nhanh và phần của bạn trong nhóm sẽ được ghi vào đây.', // REVIEW
  'book.walletName': 'Tên ví', // REVIEW
  'book.walletNameDefault': 'Tiền mặt', // REVIEW
  'book.walletAmount': 'Bạn đang có bao nhiêu?', // REVIEW
  'book.walletAmountHint': 'Để trống nếu muốn bắt đầu từ 0₫.', // REVIEW
  'book.walletCreate': 'Tạo ví', // REVIEW
  'book.total': 'Tổng tiền', // REVIEW
  'book.inboxRow': 'Chờ xem lại', // REVIEW
  'book.peopleOwe': 'Mọi người nợ bạn', // REVIEW
  'book.reportsTitle': 'Báo cáo', // REVIEW
  'book.reportsDesc': 'Thu & chi theo danh mục, thẻ', // REVIEW
  'book.monthSpent': 'Tháng này chi', // REVIEW
  'book.monthIncome': 'Thu', // REVIEW
  'book.peopleOweIn': 'Bạn nợ {amount} ở {group}', // REVIEW
  'book.peopleOweInMany': 'Bạn nợ {amount} ở {count} nhóm', // REVIEW
  'book.reviewCaptures': '{count} giao dịch thẻ', // REVIEW
  'book.reviewPlanned': '{count} khoản định kỳ', // REVIEW
  'recurring.countRules': '{count} quy tắc', // REVIEW
  'recurring.countPlans': '{count} kế hoạch lương', // REVIEW
  'recurring.countLoans': '{count} khoản vay', // REVIEW
  'recurring.rulesTitle': 'Quy tắc', // REVIEW
  'recurring.plansTitle': 'Kế hoạch ngày lương', // REVIEW
  'recurring.advanced': 'Nâng cao', // REVIEW
  'recurring.plansEmpty': 'Chưa có kế hoạch ngày lương.', // REVIEW
  'recurring.plansCreate': 'Tạo kế hoạch', // REVIEW
  'recurring.loansTitle': 'Khoản vay', // REVIEW
  'recurring.addMenu': 'Thêm', // REVIEW
  'recurring.addNewRule': 'Quy tắc mới', // REVIEW
  'recurring.addNewRuleHint': 'Khoản thu chi lặp lại theo lịch', // REVIEW
  'recurring.addNewPlan': 'Kế hoạch ngày lương', // REVIEW
  'recurring.addNewPlanHint': 'Chia lương vào các ví', // REVIEW
  'recurring.addNewLoan': 'Khoản vay', // REVIEW
  'recurring.addNewLoanHint': 'Theo dõi khoản vay và tiền lãi', // REVIEW
  'consent.title': 'Trước khi bắt đầu',
  'consent.body': 'Chúng tôi lưu tên, email, các nhóm bạn tham gia và thông tin ngân hàng bạn thêm, để cả nhóm có thể chia tiền và trả tiền cho nhau.',
  'consent.agree': 'Tôi đồng ý với thông báo quyền riêng tư',
  'consent.readNotice': 'Đọc thông báo quyền riêng tư',
  'activity.loadMore': 'Xem thêm',
  'auth.failed': 'Chưa đăng nhập được — hãy thử lại',
  'auth.linked': 'Đã liên kết {provider}',
  'auth.mergeRequested': 'Tài khoản {provider} này đã gắn với một tài khoản CoinCrew khác. Đăng nhập vào tài khoản đó để xác nhận gộp (hết hạn sau 7 ngày).',
  'wallets.title': 'Ví', // REVIEW
  'wallets.viewAll': 'Ví', // REVIEW
  'wallets.add': 'Thêm ví', // REVIEW
  'wallets.everyday': 'Hằng ngày', // REVIEW
  'wallets.investment': 'Đầu tư', // REVIEW
  'wallets.saving': 'Tiết kiệm', // REVIEW
  'walletForm.goal': 'Mục tiêu', // REVIEW
  'walletForm.goalTarget': 'Mục tiêu số tiền', // REVIEW
  'walletForm.goalLoan': 'Gắn khoản vay', // REVIEW
  'walletForm.goalAmount': 'Số tiền mục tiêu', // REVIEW
  'walletForm.goalDate': 'Đạt trước ngày', // REVIEW
  'walletForm.goalLoansEmpty': 'Chưa có khoản vay nào để gắn', // REVIEW
  'walletForm.goalLinkNewLoanNote': 'Ví này sẽ gắn với khoản vay đang tạo', // REVIEW
  'walletForm.goalRequiredHint': 'Chọn mục tiêu số tiền kèm ngày đạt, hoặc gắn ít nhất một khoản vay.',
  'wallet.goalBill': 'Lãi phải trả {date}: {amount}', // REVIEW
  'wallet.goalBillCovered': 'Đã đủ cho kỳ này. Cứ giữ trong ví đến {date}.', // REVIEW
  'wallet.goalNoBill': 'Chưa có kỳ lãi sắp tới', // REVIEW
  'wallets.archived': 'Đã lưu trữ', // REVIEW
  'wallets.defaultBadge': 'Mặc định', // REVIEW
  'wallets.noRate': 'chưa có tỷ giá', // REVIEW
  'wallets.emptyTitle': 'Chưa có ví nào', // REVIEW
  'wallets.emptyBody': 'Tạo ví đầu tiên để bắt đầu theo dõi số dư.', // REVIEW
  'wallets.moveUp': 'Lên', // REVIEW
  'wallets.moveDown': 'Xuống', // REVIEW
  'wallets.reorder': 'Đổi thứ tự', // REVIEW
  'wallets.done': 'Xong', // REVIEW
  'wallets.totalWithAssets': 'Tổng gồm tài sản ≈ {total}', // REVIEW
  'wallet.notFound': 'Không tìm thấy ví', // REVIEW
  'wallet.costBasis': 'giá vốn ≈ {amount}', // REVIEW
  'wallet.entriesThisMonth': 'Giao dịch tháng này', // REVIEW
  'wallet.seeAll': 'Xem tất cả', // REVIEW
  'wallet.noEntries': 'Chưa có giao dịch trong tháng này', // REVIEW
  'wallet.actions': 'Tùy chọn ví', // REVIEW
  'wallet.edit': 'Sửa ví', // REVIEW
  'wallet.makeDefault': 'Đặt làm mặc định', // REVIEW
  'wallet.archive': 'Lưu trữ', // REVIEW
  'wallet.restore': 'Khôi phục', // REVIEW
  'wallet.delete': 'Xóa ví', // REVIEW
  'wallet.deleteConfirmTitle': 'Xóa ví?', // REVIEW
  'wallet.deleteConfirmBody': 'Ví "{name}" chưa có giao dịch nào và sẽ bị xóa vĩnh viễn.', // REVIEW
  'wallet.holdings': 'Đang nắm giữ', // REVIEW
  'wallet.holdingsSubtitle': 'Giá vốn, chưa tính giá thị trường', // REVIEW
  'wallet.noHoldings': 'Chưa nắm giữ tài sản nào', // REVIEW
  'walletForm.newTitle': 'Thêm ví mới', // REVIEW
  'walletForm.editTitle': 'Sửa ví', // REVIEW
  'walletForm.name': 'Tên ví', // REVIEW
  'walletForm.kind': 'Loại ví', // REVIEW
  'walletForm.currency': 'Tiền tệ', // REVIEW
  'walletForm.startAmount': 'Số dư ban đầu', // REVIEW
  'walletForm.negativeToggle': 'Số âm', // REVIEW
  'walletForm.startDate': 'Ngày bắt đầu', // REVIEW
  'walletForm.startCostVnd': 'Giá trị quy đổi (VND)', // REVIEW
  'walletForm.startCostVndHint': 'Để trống nếu chưa biết tỷ giá.', // REVIEW
  'walletForm.icon': 'Biểu tượng', // REVIEW
  'walletForm.changeIcon': 'Đổi biểu tượng ví', // REVIEW
  'walletForm.pickIcon': 'Chọn biểu tượng', // REVIEW
  'walletForm.searchIcon': 'Tìm biểu tượng hoặc nhóm...', // REVIEW
  'walletForm.iconTone': 'Màu nền biểu tượng', // REVIEW
  'walletForm.options': 'Tùy chọn', // REVIEW
  'walletForm.excludeFromReportsHint': 'Bỏ qua giao dịch của ví này ở tổng quan và báo cáo', // REVIEW
  'walletForm.includeInReports': 'Tính giao dịch vào tổng quan và báo cáo',
  'walletForm.create': 'Tạo ví',
  'walletForm.save': 'Lưu', // REVIEW
  'walletForm.lockedHint': 'Không thể đổi loại ví và tiền tệ khi đã có giao dịch.', // REVIEW
  'personalEntry.newTitle': 'Thêm giao dịch', // REVIEW
  'personalEntry.editTitle': 'Sửa giao dịch', // REVIEW
  'personalEntry.loanDebt': 'Vay/Nợ', // REVIEW
  'personalEntry.transferTab': 'Chuyển',
  'personalEntry.recentCategories': 'Gần đây',
  'personalEntry.transferToWallet': 'Chuyển sang ví', // REVIEW
  'personalEntry.transferFromWallet': 'Nhận từ ví', // REVIEW
  'personalEntry.fromWallet': 'Từ ví', // REVIEW
  'personalEntry.amountSent': 'Số gửi', // REVIEW
  'personalEntry.amountReceived': 'Số nhận được', // REVIEW
  'personalEntry.time': 'Giờ', // REVIEW
  'personalEntry.excludeFromReportsHint': 'Ngân sách cũng bỏ qua khoản này',
  'personalEntry.pickCategoryError': 'Hãy chọn một danh mục.', // REVIEW
  'personalEntry.amountReceivedError': 'Hãy nhập số tiền nhận được.', // REVIEW
  'personalEntry.differentWalletsError': 'Hãy chọn hai ví khác nhau.', // REVIEW
  'personalEntry.enterAmountReceived': 'Nhập số nhận được', // REVIEW
  'personalEntry.enterAmountSent': 'Nhập số gửi', // REVIEW
  'personalEntry.chooseDifferentWallets': 'Chọn hai ví khác nhau', // REVIEW
  'personalEntry.saveSummary': 'Lưu {amount} · {what}', // REVIEW
  'personalEntry.amountNotEntered': 'chưa nhập', // REVIEW
  'personalEntry.notFound': 'Không tìm thấy giao dịch', // REVIEW
  'personalEntry.archivedWalletNotice': 'Ví này đã lưu trữ. Khôi phục ví để sửa giao dịch.', // REVIEW
  'personalEntry.noWalletTitle': 'Tạo ví trước', // REVIEW
  'personalEntry.goToWallets': 'Đến trang ví', // REVIEW
  'personalEntry.walletChip': 'Ví: {name}, {currency}', // REVIEW
  'personalEntry.walletChipText': '{name} · {currency}', // REVIEW
  'personalEntry.foreignTitle': 'Lưu bằng {currency}?', // REVIEW
  'personalEntry.foreignBody': 'Bạn đang lưu {amount} từ ví {wallet}.', // REVIEW
  'personalEntry.foreignSave': 'Lưu {amount}', // REVIEW
  'personalEntry.foreignChangeWallet': 'Đổi ví', // REVIEW
  'personalEntry.savedExpense': 'Đã chi {amount} · {category}', // REVIEW
  'personalEntry.savedIncome': 'Đã thu {amount} · {category}', // REVIEW
  'personalEntry.savedTransfer': 'Đã chuyển {amount} → {wallet}', // REVIEW
  'personalEntry.discardTitle': 'Bỏ khoản đang nhập?', // REVIEW
  'personalEntry.discardConfirm': 'Bỏ', // REVIEW
  'personalEntry.discardKeepEditing': 'Tiếp tục nhập', // REVIEW
  'personalEntry.buyTab': 'Mua', // REVIEW
  'personalEntry.sellTab': 'Bán', // REVIEW
  'personalEntry.feePill': 'Phí', // REVIEW
  'personalEntry.dividendPill': 'Cổ tức', // REVIEW
  'personalEntry.heldQuantity': 'Đang có: {qty} {unit}', // REVIEW
  'personalEntry.oversellError': 'Chỉ còn {qty} {unit}', // REVIEW
  'personalEntry.savedBuy': 'Đã mua {qty} {asset}', // REVIEW
  'personalEntry.savedSell': 'Đã bán {qty} {asset}', // REVIEW
  'personalEntry.chooseAsset': 'Chọn tài sản', // REVIEW
  'personalEntry.enterQuantity': 'Nhập số lượng', // REVIEW
  'personalEntry.fixQuantity': 'Sửa số lượng để lưu', // REVIEW
  'personalEntry.cashWalletReason': '{wallet} chỉ còn {amount}, nên trả từ {payer}', // REVIEW
  'personalEntry.cashWalletShortfall': '{wallet} thiếu {amount}', // REVIEW
  'personalEntry.cashWalletReservedBlocked': 'Khoản này sẽ dùng tới tiền đã dành riêng trong {wallet}', // REVIEW
  'personalEntry.tradeBuySummary': '{payer} −{amount} → ví {wallet} thêm {qty}', // REVIEW
  'personalEntry.tradeBuyOwnSummary': 'Ví {wallet}: −{amount}, thêm {qty}', // REVIEW
  'personalEntry.tradeSellSummary': 'Ví {wallet} −{qty} → {receiver} +{amount}', // REVIEW
  'personalEntry.tradeSellOwnSummary': 'Ví {wallet}: −{qty}, +{amount} tiền mặt', // REVIEW
  'personalEntry.tradeUnitPrice': '{price} / {unit}', // REVIEW
  'personalEntry.saveBuyAmount': 'Mua · {amount}', // REVIEW
  'personalEntry.saveSellAmount': 'Bán · {amount}', // REVIEW
  'personalEntry.newExpenseTitle': 'Khoản chi mới',
  'personalEntry.newIncomeTitle': 'Khoản thu mới',
  'personalEntry.newTransferTitle': 'Chuyển tiền mới',
  'personalEntry.tagsEmpty': 'Thêm thẻ',
  'personalEntry.chooseCategory': 'Chọn danh mục',
  'personalEntry.draftBannerTitle': 'Tiếp tục khoản đang nhập dở?',
  'personalEntry.draftContinue': 'Tiếp tục',
  'personalEntry.draftStartOver': 'Nhập mới',
  'personalEntry.saveAndAdd': 'Lưu & thêm', // REVIEW
  'personalEntry.saveAndAddHint': 'Lưu rồi mở trang nhập khoản mới', // REVIEW
  'personalEntry.savedWithOutcome': 'Đã lưu · {outcome}',
  'transactions.title': 'Giao dịch', // REVIEW
  'transactions.recentTitle': 'Giao dịch gần đây', // REVIEW
  'transactions.byDay': 'Theo ngày', // REVIEW
  'transactions.byCategory': 'Theo danh mục', // REVIEW
  'transactions.switchToCategory': 'Đang xem theo ngày. Nhấn để xem theo danh mục', // REVIEW
  'transactions.switchToDay': 'Đang xem theo danh mục. Nhấn để xem theo ngày', // REVIEW
  'transactions.beforeStartDivider': 'Trước ngày bắt đầu {wallet} ({date}) · không tính vào số dư', // REVIEW
  'transactions.backToThisMonth': 'Về tháng này', // REVIEW
  'transactions.addEntry': 'Thêm giao dịch', // REVIEW
  'transactions.filters': 'Bộ lọc', // REVIEW
  'transactions.searchPlaceholder': 'Tìm theo ghi chú hoặc #thẻ', // REVIEW
  'transactions.searchSubmit': 'Tìm', // REVIEW
  'transactions.clearSearch': 'Xóa nội dung tìm', // REVIEW
  'transactions.advancedFilters': 'Bộ lọc nâng cao', // REVIEW
  'transactions.noTagMatch': 'Không có thẻ nào khớp', // REVIEW
  'transactions.allTime': 'Mọi lúc', // REVIEW
  'transactions.clearRange': 'Bỏ khoảng thời gian', // REVIEW
  'transactions.whenTitle': 'Chọn thời gian', // REVIEW
  'transactions.quickThisWeek': 'Tuần này', // REVIEW
  'transactions.quickLastWeek': 'Tuần trước', // REVIEW
  'transactions.quickThisMonth': 'Tháng này', // REVIEW
  'transactions.quickLastMonth': 'Tháng trước', // REVIEW
  'transactions.quickLast30': '30 ngày qua', // REVIEW
  'transactions.customRange': 'Tùy chọn', // REVIEW
  'transactions.loadingHistory': 'Đang tải toàn bộ lịch sử để tìm…', // REVIEW
  'transactions.loadMore': 'Xem thêm', // REVIEW
  'transactions.clearFilters': 'Xóa bộ lọc', // REVIEW
  'transactions.noMatch': 'Không có giao dịch nào khớp bộ lọc.', // REVIEW
  'transactions.emptyTitle': 'Chưa có giao dịch nào', // REVIEW
  'transactions.emptyBody': 'Ghi chép khoản chi, thu hoặc chuyển tiền để theo dõi.', // REVIEW
  'transactions.loadOlder': 'Xem tháng trước', // REVIEW
  'transactions.backToTop': 'Lên đầu trang', // REVIEW
  'transactions.prevMonth': 'Tháng trước', // REVIEW
  'transactions.nextMonth': 'Tháng sau', // REVIEW
  'transactions.monthLabel': 'Tháng {month}, {year}', // REVIEW
  'transactions.deleteConfirmBody': 'Giao dịch này sẽ bị xóa. Bạn có thể hoàn tác trong 5 giây.', // REVIEW
  'transactions.deleteTransferBody': 'Cả hai bên của giao dịch chuyển tiền sẽ bị xóa. Bạn có thể hoàn tác trong 5 giây.', // REVIEW
  'transactions.pricePerUnit': 'Giá mỗi {unit}', // REVIEW
  'settings.groupCategory': 'Danh mục cho khoản nhóm', // REVIEW
  'settings.countLoans': 'Tính khoản vay vào chi tiêu', // REVIEW
  'settings.groupCategoryHint': 'Dùng khi khoản từ nhóm chưa có danh mục riêng', // REVIEW
  'settings.countLoansHint': 'Cho vay tính là chi, được trả lại tính là thu', // REVIEW
  'balanceCheck.question': 'Số dư có khớp với ngân hàng không?', // REVIEW
  'balanceCheck.enter': 'Nhập số dư thật', // REVIEW
  'balanceCheck.skip': 'Bỏ qua', // REVIEW
  'balanceCheck.saved': 'Đã điều chỉnh số dư', // REVIEW
  'personalSettings.title': 'Cài đặt sổ chi tiêu', // REVIEW
  'personalSettings.wallets': 'Ví', // REVIEW
  'personalSettings.categories': 'Nhóm chi tiêu', // REVIEW
  'personalSettings.assets': 'Tài sản', // REVIEW
  'personalSettings.tags': 'Thẻ', // REVIEW
  'personalSettings.budgets': 'Ngân sách', // REVIEW
  'personalSettings.recurring': 'Khoản định kỳ', // REVIEW
  'categories.title': 'Danh mục chi tiêu', // REVIEW
  'categories.tabs': 'Loại danh mục', // REVIEW
  'categories.add': 'Thêm danh mục', // REVIEW
  'categories.edit': 'Sửa', // REVIEW
  'categories.hide': 'Ẩn', // REVIEW
  'categories.show': 'Hiện', // REVIEW
  'categories.emptyTitle': 'Chưa có danh mục nào', // REVIEW
  'categories.emptyBody': 'Thêm danh mục để phân loại thu chi.', // REVIEW
  'categories.deleteConfirmTitle': 'Xóa danh mục?', // REVIEW
  'categories.deleteConfirmBody': 'Bạn có chắc muốn xóa danh mục “{name}”?', // REVIEW
  'categories.hasChildrenError': 'Danh mục này đang có danh mục con. Hãy chuyển hoặc xóa các danh mục con trước.', // REVIEW
  'categories.deleteParentTitle': 'Xóa “{name}”', // REVIEW
  'categories.deleteParentBody': 'Danh mục này đang có {count} danh mục con. Chọn nơi chuyển các danh mục con trước khi xóa:', // REVIEW
  'categories.deleteParentMoreChildren': '+{count} danh mục nữa', // REVIEW
  'categories.promoteChildren': 'Lên làm danh mục chính', // REVIEW
  'categories.promoteChildrenDesc': 'Các danh mục con sẽ tách ra thành danh mục chính độc lập.', // REVIEW
  'categories.moveChildrenToParent': 'Chuyển sang danh mục cha khác', // REVIEW
  'categories.moveChildrenTargetLabel': 'Chọn danh mục cha mới', // REVIEW
  'categories.deleteParentDirectTx': '“{name}” cũng đang có {count} giao dịch trực tiếp. Chọn danh mục để chuyển các giao dịch này:', // REVIEW
  'categories.moveChildrenAndDelete': 'Chuyển danh mục con và xóa', // REVIEW
  'categories.deletedParentPromotedToast': 'Đã xóa “{name}” và đưa {count} danh mục con lên danh mục chính', // REVIEW
  'categories.deletedParentMovedToast': 'Đã xóa “{name}” và chuyển {count} danh mục con sang “{parent}”', // REVIEW
  'categories.inUseTitle': 'Đang có {count} giao dịch', // REVIEW
  'categories.moveToOther': 'Chuyển sang danh mục khác', // REVIEW
  'categories.moveAndDelete': 'Chuyển và xóa', // REVIEW
  'categories.hideInstead': 'Ẩn danh mục, giữ lịch sử', // REVIEW
  'categories.editAria': 'Sửa {name}', // REVIEW
  'categories.hideAria': 'Ẩn {name}', // REVIEW
  'categories.showAria': 'Hiện {name}', // REVIEW
  'tags.title': 'Thẻ', // REVIEW
  'tags.useCount': '{count} giao dịch', // REVIEW
  'tags.rename': 'Đổi tên', // REVIEW
  'tags.delete': 'Xóa', // REVIEW
  'tags.renameTitle': 'Đổi tên thẻ', // REVIEW
  'tags.name': 'Tên thẻ', // REVIEW
  'tags.save': 'Lưu', // REVIEW
  'tags.renameConflict': 'Đã có thẻ tên này', // REVIEW
  'tags.deleteConfirmTitle': 'Xóa thẻ?', // REVIEW
  'tags.deleteConfirmBody': 'Thẻ sẽ bị gỡ khỏi {count} giao dịch', // REVIEW
  'tags.emptyTitle': 'Chưa có thẻ nào', // REVIEW
  'tags.emptyBody': 'Gắn thẻ khi thêm giao dịch để lọc nhanh hơn.', // REVIEW
  'loanDebt.enterAmount': 'Nhập số tiền', // REVIEW
  'assets.title': 'Tài sản', // REVIEW
  'assets.add': 'Thêm tài sản', // REVIEW
  'assets.newTitle': 'Thêm tài sản', // REVIEW
  'assets.editTitle': 'Sửa tài sản', // REVIEW
  'assets.decimals': 'Số chữ số thập phân', // REVIEW
  'assets.decimalsDecrease': 'Giảm số chữ số thập phân', // REVIEW
  'assets.decimalsIncrease': 'Tăng số chữ số thập phân', // REVIEW
  'assets.emptyTitle': 'Chưa có tài sản nào', // REVIEW
  'assets.hiddenSection': 'Đã ẩn', // REVIEW
  'assets.hiddenBadge': 'Đã ẩn', // REVIEW
  'assets.edit': 'Sửa', // REVIEW
  'assets.hide': 'Ẩn', // REVIEW
  'assets.show': 'Hiện', // REVIEW
  'assets.delete': 'Xóa', // REVIEW
  'assets.deleteConfirmTitle': 'Xóa tài sản?', // REVIEW
  'assets.deleteConfirmBody': 'Bạn có chắc muốn xóa tài sản "{name}"?', // REVIEW
  'assets.inUseTitle': 'Đang có {count} giao dịch', // REVIEW
  'assets.moveToOther': 'Chuyển giao dịch sang…', // REVIEW
  'assets.noSameDecimalsTarget': 'Không có tài sản nào cùng số chữ số thập phân.', // REVIEW
  'assets.hideInstead': 'Ẩn và giữ lịch sử', // REVIEW
  'assets.decimalsSummary': '{decimals} số thập phân', // REVIEW
  'assets.editAria': 'Sửa {name}', // REVIEW
  'assets.hideAria': 'Ẩn {name}', // REVIEW
  'assets.showAria': 'Hiện {name}', // REVIEW
  'wallet.balanceLabel': 'Số dư', // REVIEW
  'wallet.totalInclAssets': 'Tổng gồm tài sản', // REVIEW
  'entry.fromWho': 'Từ ai', // REVIEW
  'entry.loanCategoryNote': 'Khoản vay không tính vào chi tiêu',
  'entry.noteRequiredReason': 'Bắt buộc khi chia, để {name} biết khoản này là gì',
  'entry.loanNoteRequiredReason': 'Để {name} biết khoản vay này là gì',
  'entry.splitNoteThey': 'mọi người',
  'entry.splitNoteGroup': 'cả nhóm',
  'entry.saveGroup': 'Thêm {amount} vào {group}',
  'entry.groupUnavailableReason': 'Không tải được nhóm này',
  'entry.groupPickSomeoneReason': 'Chọn ít nhất một người trong nhóm',
  'entry.saveLent': 'Lưu · Cho {name} vay {amount}',
  'entry.saveBorrowed': 'Lưu · Vay {name} {amount}',
  'entry.partOfThisHintPaidBy': 'Bật: {name} trả nên bạn có phần',
  'entry.saveOwe': 'Lưu · Bạn nợ {name} {amount}',
  'entry.categoryGuessTag': 'đoán', // REVIEW
  'entry.heldDatePill': 'Ghi cho {date}', // REVIEW
  'entry.heldDateClear': 'Về hôm nay', // REVIEW
  'entry.savedOnDay': '{message} · {day}', // REVIEW
  'categories.builtIn': 'Có sẵn', // REVIEW
  'categories.hiddenSection': 'Đã ẩn', // REVIEW
  'categories.mergeTitle': 'Gộp “{name}” vào…', // REVIEW
  'categories.mergeEmpty': 'Chưa có danh mục cố định nào.', // REVIEW
  'categories.mergeSearchPlaceholder': 'Tìm danh mục…', // REVIEW
  'categories.mergeNoResults': 'Không tìm thấy danh mục phù hợp.', // REVIEW
  'categories.mergeConfirmTitle': 'Gộp danh mục?', // REVIEW
  'categories.mergeConfirmBody': 'Gộp “{from}” vào “{to}”? Các giao dịch sẽ chuyển sang “{to}”.', // REVIEW
  'categories.mergeConfirmAction': 'Gộp', // REVIEW
  'categories.hiddenToast': 'Đã ẩn “{name}”', // REVIEW
  'categories.shownToast': 'Đã hiện “{name}”', // REVIEW
  'recurring.addRule': 'Thêm quy tắc', // REVIEW
  'recurring.homeTitle': 'Định kỳ', // REVIEW
  'recurring.homeDesc': '{count} quy tắc · 30 ngày tới chi {amount}', // REVIEW
  'recurring.homeEmptyDesc': 'Quy tắc lặp lại, kế hoạch ngày lương và khoản vay', // REVIEW
  'recurring.homeWaitingPill': '{count} chờ', // REVIEW
  'recurring.waitingHeading': 'Chờ xác nhận · {count}', // REVIEW
  'recurring.notCountedNote': 'Chưa tính vào số dư', // REVIEW
  'recurring.upcomingHeading': '30 ngày tới', // REVIEW
  'recurring.upcomingEmpty': 'Không có khoản nào trong 30 ngày tới', // REVIEW
  'recurring.upcomingTotalBoth': 'chi {out} · thu {in}', // REVIEW
  'recurring.upcomingTotalOut': 'chi {out}', // REVIEW
  'recurring.upcomingTotalIn': 'thu {in}', // REVIEW
  'recurring.rulesHeading': 'Quy tắc · {count}', // REVIEW
  'recurring.emptyBody': 'Tiền nhà, lương, Netflix… ghi một lần, CoinCrew tự ghi các lần sau.', // REVIEW
  'recurring.rulePausedMeta': 'Đã tạm dừng · {reason}', // REVIEW
  'recurring.nextDue': 'lần tới {date}', // REVIEW
  'recurring.alwaysAsk': 'luôn hỏi', // REVIEW
  'recurring.ended': 'Đã kết thúc', // REVIEW
  'recurring.typeShortExpense': 'Chi', // REVIEW
  'recurring.typeShortIncome': 'Thu', // REVIEW
  'recurring.typeShortTransfer': 'Chuyển', // REVIEW
  'recurring.typeShortBuy': 'Mua', // REVIEW
  'recurring.detailNextDue': 'Lần tới {date}', // REVIEW
  'recurring.detailConfirmed': 'đã xác nhận {date}', // REVIEW
  'recurring.recordedHeading': 'Đã ghi', // REVIEW
  'recurring.recordedEmpty': 'Chưa ghi lần nào', // REVIEW
  'recurring.deleteRule': 'Xóa quy tắc', // REVIEW
  'recurring.deleteConfirmTitle': 'Xóa quy tắc này?', // REVIEW
  'recurring.deleteKeepsNote': 'Xóa quy tắc không xóa các giao dịch đã ghi.', // REVIEW
  'recurring.notFoundTitle': 'Không tìm thấy quy tắc', // REVIEW
  'recurring.notFoundBody': 'Quy tắc này không tồn tại hoặc đã bị xóa.', // REVIEW
  'recurring.autoRecordedBy': 'Tự ghi theo quy tắc “{name}”', // REVIEW
  'recurring.ruleDeleted': 'Quy tắc đã bị xóa', // REVIEW
  'recurring.repeatThis': 'Lặp lại giao dịch này', // REVIEW
  'recurring.repeatLabel': 'Lặp lại', // REVIEW
  'recurring.repeatNone': 'Không lặp', // REVIEW
  'recurring.presetMonthly': 'Ngày {day} hàng tháng', // REVIEW
  'recurring.presetMonthlyLast': 'Ngày cuối hàng tháng', // REVIEW
  'recurring.presetCustom': 'Tùy chỉnh…', // REVIEW
  'recurring.sheetHint': 'Từ lần này, CoinCrew tự ghi khoản này đúng ngày. Lần tới: {date}.', // REVIEW
  'recurring.sheetHintNoNext': 'Từ lần này, CoinCrew tự ghi khoản này đúng ngày.', // REVIEW
  'recurring.customTitle': 'Tùy chỉnh lặp lại', // REVIEW
  'recurring.every': 'Mỗi', // REVIEW
  'recurring.everyInputAria': 'Khoảng cách lặp lại', // REVIEW
  'recurring.unitCapWeek': 'Tuần', // REVIEW
  'recurring.unitCapYear': 'Năm', // REVIEW
  'recurring.monthDayDate': 'Ngày {day}', // REVIEW
  'recurring.monthDayLast': 'Ngày cuối tháng', // REVIEW
  'recurring.shortMonthNote': 'Tháng không có ngày {day} sẽ ghi vào ngày cuối tháng.', // REVIEW
  'recurring.endLabel': 'Kết thúc', // REVIEW
  'recurring.endNever': 'Không bao giờ', // REVIEW
  'recurring.endOnDate': 'Vào ngày', // REVIEW
  'recurring.endAfterCount': 'Sau', // REVIEW
  'recurring.endCountSuffix': 'lần', // REVIEW
  'recurring.endAfterCountAria': 'Số lần lặp lại', // REVIEW
  'recurring.endDateAria': 'Ngày kết thúc', // REVIEW
  'recurring.askMeTitle': 'Hỏi số tiền mỗi lần', // REVIEW
  'recurring.askMeHint': 'Dùng khi số tiền thay đổi (điện, nước). Khoản sẽ chờ bạn xác nhận.', // REVIEW
  'recurring.askMeBuyHint': 'Mua tài sản luôn chờ bạn nhập số lượng.', // REVIEW
  'recurring.checkInNote': 'Thỉnh thoảng CoinCrew sẽ hỏi bạn còn dùng khoản này không, để không ghi mãi một khoản đã hủy.', // REVIEW
  'recurring.editRuleTitle': 'Sửa quy tắc', // REVIEW
  'recurring.editRuleHint': 'Thay đổi chỉ áp dụng cho các lần sau.', // REVIEW
  'recurring.toastRuleUpdated': 'Đã cập nhật quy tắc', // REVIEW
  'recurring.confirmTitle': 'Xác nhận khoản định kỳ', // REVIEW
  'recurring.alreadyResolvedError': 'Khoản này đã được xử lý.', // REVIEW
  'recurring.backToRecurring': 'Về trang Định kỳ', // REVIEW
  'recurring.plannedNotFoundTitle': 'Không tìm thấy khoản chờ xác nhận', // REVIEW
  'recurring.plannedNotFoundBody': 'Khoản này có thể đã được xác nhận hoặc bỏ qua.', // REVIEW
  'inbox.confirmTitle': 'Xác nhận giao dịch', // REVIEW
  'inbox.backToInbox': 'Về Chờ xác nhận', // REVIEW
  'inbox.dismissedMatchHint': 'Bạn đã bỏ qua một khoản giống vậy ngày {date},', // REVIEW
  'inbox.dismissedMatchRestore': 'khôi phục?', // REVIEW
  'personalSettings.captureKeys': 'Khóa nhập tự động', // REVIEW
  'walletForm.creditLimit': 'Hạn mức tín dụng', // REVIEW
  'walletForm.creditLimitHint': 'Tùy chọn — dùng để kiểm tra hạn mức còn lại trên thẻ.', // REVIEW
  'walletForm.addCreditLimit': 'Thêm hạn mức tín dụng',
  'walletForm.bankLink': 'Liên kết ngân hàng', // REVIEW
  'walletForm.bankLinkNone': 'Chưa liên kết', // REVIEW
  'walletForm.bankLinkClear': 'Bỏ liên kết', // REVIEW
  'fx.ageToday': 'hôm nay', // REVIEW
  'fx.ageDays': '{n} ngày trước', // REVIEW
  'fx.ageMonths': '{n} tháng trước', // REVIEW
  'fx.needRate': 'Nhập tỷ giá {code} để lưu.', // REVIEW
  'loans.entrySavedSnack': 'Đã ghi khoản trả', // REVIEW
  'loans.entryClearLoan': 'Bỏ chọn khoản vay', // REVIEW
  'loans.linkLoanHint': 'Tiền vay không dùng lặp lại, thẻ hay cài đặt báo cáo', // REVIEW
  'loans.linkLoanNone': 'Không gắn khoản vay', // REVIEW
  'loans.disbursementSaved': 'Đã ghi tiền vay vào ví', // REVIEW
  'personalEntry.depositOnlyHint': 'Trong ví tiết kiệm, tiền ra chỉ ghi là khoản gửi có kỳ hạn.', // REVIEW
  'reservation.renewalFunding': 'Nguồn tiền gửi',
  'reservation.fundingUnavailable': 'Ví không có đủ tiền có thể chi tiêu và tiền dành riêng phù hợp.',
  'reservation.transferUnsupported': 'Giao dịch này không thể chuyển kèm tiền dành riêng.',
  'deposit.saveAmount': 'Gửi tiết kiệm · {amount}', // REVIEW
  'deposit.entrySummary': '{payer} −{amount} → ví {wallet}', // REVIEW
  'deposit.entrySummaryTerm': '{term} · lãi ước tính +{interest}', // REVIEW
  'deposit.savedSnack': 'Đã gửi tiết kiệm {amount} · đáo hạn {date}', // REVIEW
  'deposit.needRate': 'Nhập lãi suất', // REVIEW
  'deposit.needEndDate': 'Chọn ngày đáo hạn', // REVIEW
  'deposit.savedEndedSnack': 'Đã ghi khoản gửi đã đáo hạn · +{interest} lãi', // REVIEW
  'deposit.undoFailed': 'Không hoàn tác được. Hãy xóa khoản gửi trong ví.', // REVIEW
  'deposit.linkedNote': 'Giao dịch này thuộc một khoản gửi. Sửa hoặc xóa trong khoản gửi.', // REVIEW
  'overview.lockedLine': '+ {amount} đang gửi tiết kiệm',
  'notFound.title': 'Không tìm thấy trang này', // REVIEW
  'notFound.body': 'Có thể link đã cũ hoặc bị gõ nhầm.', // REVIEW
  'notFound.home': 'Về trang chính', // REVIEW
  'book.monthNet': 'Chênh lệch', // REVIEW
  'activity.book.autoTag': 'Tự động', // REVIEW
  'activity.book.deletedTag': 'Đã xóa', // REVIEW
  'activity.book.seeAll': 'Xem cả {count} mục trong Sổ', // REVIEW
  'activity.book.showEntries': 'Xem các mục', // REVIEW
  'activity.book.emptyBook': 'Những gì bạn thêm, sửa hay xóa trong Sổ chi tiêu từ nay sẽ hiện ở đây.', // REVIEW
  'activity.book.entryFallback': 'Mục không có ghi chú', // REVIEW
  'activity.book.srBefore': 'trước:', // REVIEW
  'activity.book.srAfter': 'sau:', // REVIEW
  'activity.book.filter.label': 'Lọc hoạt động', // REVIEW
  'activity.book.filter.all': 'Tất cả', // REVIEW
  'activity.book.filter.book': 'Sổ chi tiêu', // REVIEW
  'activity.book.filter.group': 'Nhóm', // REVIEW
  'activity.book.filter.mine': 'Của tôi', // REVIEW
};
