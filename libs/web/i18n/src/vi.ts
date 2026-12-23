import type { MessageKey } from './en';
import { loanManualVi } from './loanManualVi';
import { loanExpenseVi } from './loanExpenseVi';

// Vietnamese copy, reviewed 2026-11 (issue #67). House style:
// - "nhóm" for the group (trips and sport groups alike); "chuyến đi" only where the copy is about travelling.
// - "link" for a URL; "liên kết" only for linking a sign-in account.
// - "Nhấn" for tap, "Tắt" / "Bật lại" for disable / enable, "Gộp" for merge, "quản trị viên" for admin.
// - "thông tin ngân hàng" for bank details; "tôi" when the user speaks, "bạn" when we speak to them.
// - Spelling: hủy, xóa, hóa (accent on the main vowel), lowercase "nam" / "nữ" inside sentences.
export const vi: Record<MessageKey, string> = {
  ...loanManualVi,
  ...loanExpenseVi,
  'common.retry': 'Thử lại',
  'common.cancel': 'Hủy',
  'common.continue': 'Tiếp tục',
  'common.back': 'Quay lại',
  'common.close': 'Đóng',
  'common.dismiss': 'Bỏ qua',
  'common.undo': 'Hoàn tác',

  'error.generic': 'Có lỗi xảy ra. Hãy thử lại.',
  'error.dailyLimit': 'CoinCrew đang bảo trì. Hãy thử lại sau 07:00.',
  'error.linkDead': 'Link này không còn dùng được. Hãy xin trưởng nhóm link mới.',
  'error.rateLimited': 'Có quá nhiều mục đang chờ duyệt. Hãy nhờ một thành viên duyệt trước.',
  'error.oversell': 'Lần bán sau đó sẽ vượt số đang có ({date})', // REVIEW
  'error.validation': 'Có chỗ chưa đúng. Hãy kiểm tra rồi thử lại.', // REVIEW
  'validation.signInExpired': 'Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.', // REVIEW
  'validation.nameLength': 'Hãy nhập tên, tối đa 40 ký tự.', // REVIEW
  'validation.groupNameLength': 'Hãy nhập tên nhóm, tối đa 60 ký tự.', // REVIEW
  'validation.descriptionLength': 'Hãy nhập nội dung, tối đa 80 ký tự.', // REVIEW
  'validation.reasonLength': 'Hãy nhập lý do, tối đa 140 ký tự.', // REVIEW
  'validation.amountInvalid': 'Hãy kiểm tra lại số tiền rồi thử lại.', // REVIEW
  'validation.rateSelf': 'Bạn không thể tự chấm sao cho mình.', // REVIEW
  'validation.pickDifferentPeople': 'Hãy chọn hai người khác nhau.', // REVIEW
  'validation.mergeSelf': 'Bạn không thể gộp với chính mình.', // REVIEW
  'validation.bothSignedIn': 'Cả hai người đều có tài khoản riêng nên không gộp được.', // REVIEW
  'validation.payToSelf': 'Người trả và người nhận phải là hai người khác nhau.', // REVIEW
  'validation.pendingFromFund': 'Khoản chi đang chờ duyệt chưa thể trả từ quỹ nhóm. Hãy duyệt trước.', // REVIEW
  'validation.tooManyGroups': 'Có quá nhiều nhóm cùng lúc. Hãy thanh toán từng nhóm một.', // REVIEW
  'validation.bankAccountNumber': 'Hãy nhập số tài khoản từ 6 đến 19 chữ số.', // REVIEW
  'validation.bankHolderName': 'Hãy nhập tên chủ tài khoản.', // REVIEW
  'validation.genderRequired': 'Hãy chọn nam hoặc nữ để vào nhóm này.', // REVIEW
  'validation.mapUrl': 'Hãy nhập link bản đồ bắt đầu bằng http:// hoặc https://.', // REVIEW
  'validation.imageTooLarge': 'Ảnh này quá lớn. Hãy thử ảnh nhỏ hơn.', // REVIEW
  'validation.depositExceedsBalance': 'Số tiền gửi lớn hơn số dư ví.', // REVIEW
  'validation.depositNeedsVnd': 'Khoản gửi có kỳ hạn hiện chỉ dùng cho ví tiết kiệm VND.', // REVIEW

  'noAccess.title': 'Bạn chưa có quyền vào nhóm này',
  'noAccess.body': 'Đăng nhập nếu bạn là thành viên, hoặc mở link mời mà nhóm đã gửi cho bạn.',

  'lang.vi': 'Tiếng Việt',
  'lang.en': 'English',
  'lang.switchTo': 'Chuyển sang {lang}',

  'time.justNow': 'vừa xong',
  'time.minutesAgo': '{n} phút trước',
  'time.hoursAgo': '{n} giờ trước',
  'time.daysAgo': '{n} ngày trước',

  'fewest.title': 'Ít lần chuyển khoản nhất',
  'fewest.explain': 'Gom các khoản nợ của mọi người lại để số lần chuyển khoản ít nhất có thể. Tổng số tiền mỗi người phải trả vẫn giữ nguyên.',

  'roundTransfers.title': 'Làm tròn số tiền chuyển khoản',
  'roundTransfers.explain': 'Làm tròn số tiền chuyển khoản gợi ý và mã QR đến 1.000 ₫ gần nhất.',

  'who.lastUsedHere': 'Lần trước bạn đã chọn tên này trên điện thoại này',
  'who.activeElsewhere': 'Đang dùng trên điện thoại khác · {ago}',
  'who.areYou': 'Bạn là {name} phải không?',
  'who.yesIm': 'Đúng, tôi là {name}',
  'who.noAddMe': 'Không phải, thêm tôi vào',

  'expenses.disabledBy': '{name} đã tắt khoản này',
  'expense.sendForApproval': 'Gửi chờ duyệt',

  'approvals.paidYou': '{name} báo đã chuyển cho bạn {amount}',
  'approvals.didItArrive': 'Bạn đã nhận được tiền chưa?',

  'pay.payWithVietQr': 'Thanh toán bằng VietQR',
  'pay.keepNote': 'Giữ nguyên nội dung chuyển khoản để người nhận biết bạn trả khoản nào.',
  'pay.bankPending': 'Thông tin ngân hàng của {name} đang chờ duyệt',
  'pay.bankNone': '{name} chưa thêm thông tin ngân hàng',
  'pay.openBankApp': 'Mở ứng dụng ngân hàng',
  'pay.openApp': 'Mở {app}',
  'pay.switchBank': 'Đổi ngân hàng',
  'pay.downloadQr': 'Tải mã QR',
  'pay.pickBank': 'Chọn ngân hàng của bạn',
  'pay.searchBank': 'Tìm: vcb, techcom, Á Châu…',
  'pay.recentBank': 'Dùng gần đây',
  'pay.popularBanks': 'Phổ biến',
  'pay.noBankMatch': 'Không tìm thấy ngân hàng "{q}"',

  'landing.headline': 'Chia tiền chuyến đi. Trả nhau bằng VietQR.',
  'landing.tagline': 'Bạn bè vào từ một link trong nhóm chat, không cần tài khoản.',
  'landing.signIn': 'Đăng nhập bằng Google',
  'landing.howItWorks': 'Cách hoạt động',
  'landing.step1': 'Tạo chuyến đi',
  'landing.step1Body': 'Thêm những ai đi cùng.',
  'landing.step2': 'Gửi một link',
  'landing.step2Body': 'Mỗi người tự thêm khoản mình đã trả.',
  'landing.step3': 'Trả nhau bằng VietQR',
  'landing.step3Body': 'Chuyển khoản cho nhau bằng mã VietQR.',

  'trips.title': 'Nhóm của bạn',
  'trips.new': 'Tạo nhóm mới',
  'trips.emptyTitle': 'Tạo nhóm đầu tiên của bạn',
  'trips.emptyBody': 'Tạo nhóm đi chơi hoặc nhóm thể thao, rồi gửi một link cho cả nhóm.',
  'trips.youreOwed': 'Bạn được nhận',
  'trips.youOwe': 'Bạn cần trả',
  'trips.settled': 'Đã thanh toán xong',
  'trips.archived': 'đã lưu trữ',
  'trips.deleteInOneDay': 'Xóa sau 1 ngày', // REVIEW
  'trips.deleteInDays': 'Xóa sau {days} ngày', // REVIEW
  'trips.deleteToday': 'Xóa trong hôm nay', // REVIEW
  'trips.showHidden': 'Hiện nhóm đã ẩn',
  'trips.hideHidden': 'Ẩn nhóm đã ẩn',

  'account.label': 'Tài khoản',
  'account.language': 'Ngôn ngữ',
  'account.signOut': 'Đăng xuất',
  'account.changePhoto': 'Đổi ảnh đại diện',
  'account.cropTitle': 'Cắt & chỉnh ảnh đại diện',
  'account.zoom': 'Thu phóng',
  'account.savePhoto': 'Lưu ảnh',
  'account.removePhoto': 'Xóa ảnh',
  'account.saveProfile': 'Lưu hồ sơ',
  'account.displayName': 'Tên hiển thị',
  'account.gender': 'Giới tính',
  'account.book': 'Sổ chi tiêu', // REVIEW
  'account.bookHint': 'Ghi lại tiền của riêng bạn, cùng chỗ với các nhóm.', // REVIEW
  'account.bookBeta': 'Thử nghiệm', // REVIEW
  'account.reloadData': 'Tải lại dữ liệu', // REVIEW
  'account.reloadDataHint': 'Tải lại giao dịch đã lưu trên máy này', // REVIEW
  'account.reloadDataStarted': 'Đang tải lại dữ liệu…', // REVIEW
  'trips.accountAria': 'Tài khoản',
  'trips.signOut': 'Đăng xuất',

  'home.title': 'Khoản chi nhanh',
  'home.totalOwed': 'Mọi người nợ bạn · tất cả nhóm',
  'home.totalOwe': 'Bạn nợ {amount}',
  'home.byPerson': 'Theo từng người · tất cả nhóm',
  'home.tabPeople': 'Mọi người',
  'home.tabGroups': 'Nhóm',
  'home.tabActivity': 'Hoạt động',
  'home.newExpense': 'Thêm khoản chi',
  'home.owedToYou': 'Nợ bạn',
  'home.youOwe': 'Bạn nợ',
  'home.peopleEmptyTitle': 'Chưa có khoản nợ nào',
  'home.peopleEmptyBody': 'Thêm một khoản chi và chọn người cùng chia.',
  'home.stillCounting': 'Vẫn đang tính thêm vài nhóm…',
  'home.waiting': 'Đang chờ bạn xác nhận',

  'book.partialBalance': 'Tổng tạm tính · chưa quy đổi: {wallets}',
  'book.allBudgets': 'Tất cả ngân sách',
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
  'book.peopleTitle': 'Mọi người', // REVIEW
  'book.reportsTitle': 'Báo cáo', // REVIEW
  'book.reportsDesc': 'Thu & chi theo danh mục, thẻ', // REVIEW
  'book.monthSpent': 'Tháng này chi', // REVIEW
  'book.monthIncome': 'Thu', // REVIEW
  'people.viewByGroup': 'Theo nhóm', // REVIEW
  'people.viewByPerson': 'Theo người', // REVIEW
  'people.viewLabel': 'Xem số dư', // REVIEW
  'people.groupPeopleCount': '{count} người còn số dư', // REVIEW
  'people.settledHidden': 'Nhóm đã trả hết không hiện ở đây.', // REVIEW
  'people.allGroups': 'Xem tất cả nhóm', // REVIEW
  'people.quickLedger': 'Khoản chi nhanh', // REVIEW
  'people.openGroup': 'Mở {name}', // REVIEW
  'people.groupNet': '{label} {amount}', // REVIEW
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

  'person.title': 'Chi tiết',
  'person.owesYou': 'Nợ bạn',
  'person.youOwe': 'Bạn nợ',
  'person.settled': 'Đã thanh toán xong',
  'person.quickExpenses': 'Khoản chi nhanh',
  'person.request': 'Yêu cầu trả',
  'person.settleUp': 'Thanh toán',
  'person.paidInCash': 'Đã trả tiền mặt',
  'person.paidInCashTitle': '{name} đã trả bạn bao nhiêu?',
  'person.amountLabel': 'Số tiền',
  'person.save': 'Lưu',
  'person.linkCopied': 'Đã sao chép link',
  'person.shareTitle': '{owner} nhờ bạn trả tiền',
  'person.saysPaid': '{name} báo đã trả {amount}',
  'person.recordedFromYou': '{name} đã ghi nhận {amount} từ bạn',
  'person.confirm': 'Xác nhận',
  'person.nickname': 'Biệt danh',
  'person.nicknameHelp': 'Chỉ mình bạn thấy.',
  'person.edit': 'Sửa',
  'person.guestIn': 'Khách trong {group}',
  'person.nameIn': 'Tên trong {group}',
  'person.saved': 'Đã lưu',
  'history.title': 'Gồm những khoản nào',
  'history.betweenYou': 'Giữa hai bạn',
  'history.rerouted': 'Để bớt lượt chuyển, nhóm đổi số này thành {amount}.',
  'history.reroutedVia': '{amount} được chuyển sang {name} để bớt lượt chuyển.',
  'history.rounded': 'Làm tròn đến 1.000₫',
  'history.paidBy': '{name} trả {amount}',
  'history.shares': 'Bạn {mine} · {name} {theirs}',
  'history.youPaid': 'Bạn đã trả {name}',
  'history.theyPaid': '{name} đã trả bạn',
  'history.waiting': 'Đang chờ',
  'history.notApproved': 'Chờ duyệt',
  'history.inTheirLedger': 'Trong sổ của {name}',
  'history.seeAll': 'Xem tất cả với {name}',
  'history.seeHistory': 'Xem lịch sử với {name}',
  'history.covers': '{names} và {count} khoản khác',
  'history.total': 'Tổng',
  'history.openGroup': 'Mở {group}',
  'person.samePerson': 'Cùng một người?',
  'person.samePersonHelp': 'Gộp lại để cộng chung số tiền. Chỉ mình bạn thấy.',
  'person.mergeWith': 'Gộp với…',
  'person.mergeHelp': 'Ở đây họ sẽ thành một người, với một tổng chung. Các nhóm của bạn không thay đổi.',
  'person.mergeBothSignedIn': 'Cả hai đều có tài khoản',
  'person.unmerge': 'Tách {name} ra',
  'person.merged': 'Đã gộp',
  'person.unmerged': 'Đã tách {name} ra',
  'person.linkedTitle': 'Đã gộp vào đây',
  'person.notFound': 'Không còn khoản nào chưa xong với người này.',
  'person.notReceived': 'Chưa nhận được',
  'person.payTitle': 'Trả cho {name}',
  'person.paidThem': 'Tôi đã trả',
  'person.noBank': '{name} chưa thêm thông tin ngân hàng. Hãy trả bằng cách khác rồi nhấn "Tôi đã trả".',
  'quick.fromGroups': 'Từ các nhóm của bạn',
  'quick.addName': 'Thêm “{name}” là người mới',
  'quick.addFailed': 'Chưa thêm được. Hãy thử lại.',
  'request.title': 'Yêu cầu thanh toán',
  'request.askedYou': '{owner} nhờ bạn trả',
  'request.youOwe': 'Bạn nợ {owner}',
  'request.ownerOwes': '{owner} nợ bạn',
  'request.settled': 'Bạn và {owner} đã hết nợ nhau',
  'request.noBank': '{owner} chưa thêm thông tin ngân hàng — hãy trả trực tiếp.',
  'request.paid': 'Tôi đã trả',
  'request.cashHint': 'Trả tiền mặt? Báo {owner} để họ đánh dấu.',
  'request.waiting': 'Đang chờ {owner} xác nhận',
  'request.quickExpenses': 'Khoản chi với {owner}',
  'request.covers': 'Gồm những khoản nào ({count})',
  'request.notFound': 'Link này không còn dùng được. Hãy xin link mới.',
  'trip.tabExpenses': 'Chi tiêu',
  'trip.tabPayments': 'Thanh toán',
  'trip.tabs': 'Các tab của nhóm',
  'people.genderMale': 'Nam',
  'people.genderFemale': 'Nữ',

  'create.title': 'Tạo nhóm mới',
  'create.tripName': 'Tên nhóm',
  'create.tripNamePlaceholder': 'Đà Lạt · 10/2026',
  'create.presetLabel': 'Loại nhóm',
  'create.presetTrip': 'Chuyến đi / Chi tiêu chung',
  'create.presetSport': 'Nhóm thể thao',
  'create.sportNamePlaceholder': 'Cầu lông tối thứ 5',
  'create.myName': 'Tên của bạn',
  'create.others': 'Còn ai tham gia? (không bắt buộc)',
  'create.otherPlaceholder': 'Tên',
  'addBar.nameLabel': 'Tên người cần thêm',
  'addBar.add': '+ Thêm',
  'addBar.addM': '+ Nam',
  'addBar.addF': '+ Nữ',
  'addBar.added': 'Đã thêm {name}',
  'addBar.addedWithGender': 'Đã thêm {name} · {gender}',
  'addBar.addedMany': 'Đã thêm {count} người',
  'addBar.addedManyWithSkipped': 'Đã thêm {count} người (bỏ qua {skipped} tên trùng)',
  'addBar.duplicateHint': 'Tên này đã có trong nhóm. Thêm họ hoặc biệt danh để dễ phân biệt.',
  'create.removePerson': 'Xóa {name}',
  'create.bankTitle': 'Thông tin ngân hàng của bạn (không bắt buộc)',
  'create.bankHint': 'Để bạn bè chuyển khoản trả bạn qua VietQR. Bạn có thể thêm sau.',
  'create.submit': 'Tạo nhóm',
  'create.suggestTitle': 'Từ các nhóm gần đây',
  'create.hasAccount': '{name} · có tài khoản',
  'create.alreadyListed': '{name} đã có trong danh sách với tài khoản của họ.',

  'gender.label': 'Giới tính của {name}',
  'gender.pillM': 'Nam',
  'gender.pillF': 'Nữ',
  'gender.pillLabel': 'Giới tính của {name}: {gender}',
  'gender.set': 'Chọn giới tính',
  'gender.setFor': 'Chọn giới tính cho {name}',
  'gender.changed': '{name} · {gender}',

  'bank.bank': 'Ngân hàng',
  'bank.popular': 'Phổ biến',
  'bank.allBanks': 'Tất cả ngân hàng',
  'bank.choose': 'Chọn ngân hàng',
  'bank.search': 'Tìm ngân hàng',
  'bank.noResults': 'Không tìm thấy ngân hàng',
  'bank.accountNumber': 'Số tài khoản',
  'bank.holderName': 'Tên chủ tài khoản',
  'bank.holderHint': 'Ghi đúng như ngân hàng hiển thị, không dấu.',

  'consent.title': 'Trước khi bắt đầu',
  'consent.body': 'Chúng tôi lưu tên, email, các nhóm bạn tham gia và thông tin ngân hàng bạn thêm, để cả nhóm có thể chia tiền và trả tiền cho nhau.',
  'consent.agree': 'Tôi đồng ý với thông báo quyền riêng tư',
  'consent.readNotice': 'Đọc thông báo quyền riêng tư',

  'privacy.title': 'Thông báo quyền riêng tư',
  'privacy.draft': 'Bản nháp — đang chờ duyệt pháp lý',
  'privacy.summary.badge': '🌱 Tóm tắt nhanh',
  'privacy.summary.readTime': 'Đọc trong 30 giây',
  'privacy.summary.lead': 'CoinCrew chỉ lưu tên và số tài khoản ngân hàng để giúp các nhóm chia tiền và tạo mã VietQR thanh toán. Chúng tôi không bao giờ bán dữ liệu, không chạy quảng cáo, và bạn có thể xóa dữ liệu của mình bất cứ lúc nào.',
  'privacy.sectionLabel': 'Chi tiết theo quy định (Nghị định 13/2023 & Luật Bảo vệ dữ liệu cá nhân 2026)',
  'privacy.sections.operator.title': '1. Đơn vị vận hành',
  'privacy.sections.operator.body': 'CoinCrew (Tiền Đâu) được vận hành độc lập, là công cụ giúp nhóm chia chi phí và tạo mã VietQR để các thành viên chuyển khoản trực tiếp cho nhau.',
  'privacy.sections.data.title': '2. Dữ liệu thu thập & phân loại',
  'privacy.sections.data.basicLabel': 'Dữ liệu cá nhân cơ bản',
  'privacy.sections.data.basicBody': 'Tên và địa chỉ email khi đăng nhập bằng Google, hoặc Zalo user ID, tên hiển thị và ảnh đại diện khi đăng nhập bằng Zalo (Zalo không chia sẻ số điện thoại của bạn); tên nhóm, tên người tham gia, lịch sử chi tiêu và thanh toán.',
  'privacy.sections.data.sensitiveLabel': 'Dữ liệu cá nhân nhạy cảm (Điều 2.4 NĐ 13/2023/NĐ-CP)',
  'privacy.sections.data.sensitiveBody': 'Tên ngân hàng (hoặc mã BIN), số tài khoản và tên chủ tài khoản dùng để tạo mã chuyển khoản VietQR. Người nhập thông tin ngân hàng thay cho người khác phải được người đó đồng ý.',
  'privacy.sections.sharing.title': '3. Ai thấy thông tin của bạn?',
  'privacy.sections.sharing.body': 'Thành viên cùng nhóm có thể xem tên và các khoản chi. Thông tin tài khoản ngân hàng của bạn chỉ hiện cho người cần chuyển tiền cho bạn, khi họ mở màn hình thanh toán VietQR.',
  'privacy.sections.processors.title': '4. Hạ tầng lưu trữ & bên thứ ba',
  'privacy.sections.processors.body': 'Dữ liệu được lưu trên hạ tầng điện toán đám mây của Cloudflare (Workers & D1 Database). Dịch vụ đăng nhập do Google và VNG Zalo cung cấp. Máy chủ và nơi lưu trữ có thể đặt ngoài lãnh thổ Việt Nam.',
  'privacy.sections.risks.title': '5. Rủi ro ngoài ý muốn',
  'privacy.sections.risks.body': 'Bất kỳ ai có link tham gia nhóm (/j/...) đều có thể xem lịch sử chi tiêu của nhóm. Việc chuyển khoản đúng người phụ thuộc vào thông tin tài khoản do người dùng nhập.',
  'privacy.sections.retention.title': '6. Thời gian lưu trữ dữ liệu',
  'privacy.sections.retention.body': 'Dữ liệu được lưu cho đến khi bạn xóa nhóm, xóa thông tin ngân hàng hoặc yêu cầu xóa tài khoản.',
  'accountDelete.row': 'Xóa tài khoản', // REVIEW
  'accountDelete.title': 'Xóa tài khoản của bạn?', // REVIEW
  'accountDelete.warnData': 'Toàn bộ dữ liệu trong Sổ chi tiêu, các cách đăng nhập, thông tin ngân hàng và thông báo sẽ bị xóa vĩnh viễn vào {date}.', // REVIEW
  'accountDelete.warnShared': 'Trong các nhóm chung, tên và các khoản thanh toán của bạn vẫn được giữ để số dư của người khác không thay đổi.', // REVIEW
  'accountDelete.warnOrganiser': 'Các nhóm bạn làm trưởng nhóm sẽ chuyển cho một thành viên khác đã đăng nhập, hoặc bị xóa nếu không còn ai.', // REVIEW
  'accountDelete.warnCancel': 'Đổi ý? Đăng nhập trước ngày này và chạm Giữ tài khoản.', // REVIEW
  'accountDelete.confirm': 'Xóa tài khoản sau 30 ngày', // REVIEW
  'accountDelete.banner': 'Tài khoản của bạn sẽ bị xóa sau {days} ngày ({date})', // REVIEW
  'accountDelete.bannerOneDay': 'Tài khoản của bạn sẽ bị xóa sau 1 ngày ({date})', // REVIEW
  'accountDelete.bannerToday': 'Tài khoản của bạn sẽ bị xóa trong hôm nay', // REVIEW
  'accountDelete.bannerNote': 'Mọi thứ vẫn dùng bình thường cho đến lúc đó.', // REVIEW
  'accountDelete.keep': 'Giữ tài khoản', // REVIEW
  'privacy.sections.rights.title': '7. Quyền của bạn theo quy định pháp luật',
  'privacy.sections.rights.body': 'Bạn có đầy đủ 11 quyền theo Điều 9 Nghị định 13/2023 và Luật Bảo vệ dữ liệu cá nhân 2026: quyền được biết, đồng ý, truy cập, chỉnh sửa, xóa dữ liệu, rút lại sự đồng ý, hạn chế xử lý, nhận dữ liệu, phản đối xử lý, khiếu nại, tố cáo và yêu cầu bồi thường thiệt hại. Bạn có thể xóa tài khoản bất cứ lúc nào trong menu tài khoản; tài khoản sẽ bị xóa vĩnh viễn sau 30 ngày nếu bạn không đăng nhập lại để hủy.',
  'privacy.sections.contact.title': '8. Liên hệ & yêu cầu xóa dữ liệu',
  'privacy.sections.contact.body': 'Để hỏi về quyền riêng tư, thực hiện các quyền về dữ liệu hoặc yêu cầu xóa hẳn tài khoản, vui lòng liên hệ qua email:',

  'join.opening': 'Đang mở nhóm…',

  'who.title': 'Bạn là ai?',
  'who.subtitle': 'Chọn tên của bạn để tiếp tục.',
  'who.continueAs': 'Tiếp tục với tên {name}',
  'who.hasAccount': 'Đã có tài khoản · nhấn để đăng nhập',
  'who.search': 'Tìm tên',
  'who.clearSearch': 'Xóa tìm kiếm',
  'who.count': '{shown}/{total} người',
  'who.addNamed': 'Không có trong danh sách? Thêm "{name}"',
  'who.pending': 'Đang chờ duyệt',
  'who.nameLabel': 'Tên của bạn',
  'who.inTrip': 'Đã có trong nhóm này',
  'who.similar': '"{typed}" có vẻ giống "{name}", người đã có trong nhóm này.',
  'who.joinAs': 'Không có trong danh sách? Tham gia với tên {name}',
  'who.joinButton': 'Tham gia với tên {name}',
  'who.rejoinAs': 'Vào lại với tên {name}',
  'who.playAs': 'Bạn chơi suất',
  'who.playAsHint': 'Dùng để chia tiền sân. Bạn có thể đổi sau.',
  'who.rejoinHint': 'Bạn đã rời nhóm này · các khoản chi trước đây vẫn còn',
  'who.nameOrFriend': '{name} hoặc bạn của {name}',
  'who.slots': '{n} suất',

  'guest.viewingAs': 'Đang xem với tư cách {name}',
  'guest.switch': 'Không phải {name}? Đổi người',
  'guest.ifApprovedOwe': 'Nếu các khoản chi của bạn được duyệt, bạn sẽ cần trả {amount}',
  'guest.ifApprovedOwed': 'Nếu các khoản chi của bạn được duyệt, bạn sẽ được nhận {amount}',
  'guest.ifApprovedSettled': 'Nếu các khoản chi của bạn được duyệt, bạn sẽ hết nợ',
  'guest.yourShare': 'Phần của bạn được tính thế nào',
  'guest.yourTotal': 'Tổng của bạn',
  'guest.becomeMember': 'Đăng nhập bằng Google để trở thành thành viên',
  'guest.memberRequested': 'Bạn đã xin trở thành thành viên. Một thành viên sẽ duyệt yêu cầu này.',
  'guest.claimRequested': 'Bạn đã xin nhận tên {name}. Một thành viên sẽ duyệt yêu cầu này.', // REVIEW

  'trip.total': 'Tổng chi {amount}',
  'trip.people': '{n} người',
  'trip.balances': 'Số dư',
  'trip.expenses': 'Khoản chi',
  'trip.addExpense': '+ Thêm khoản chi',
  'trip.pays': '{from} → {to}',
  'trip.viewOnly': 'Chỉ xem',
  'trip.you': 'Bạn',
  'trip.allSettled': 'Mọi người đã thanh toán xong.',
  'trip.deleteBannerHeadlineOneDay': 'Nhóm sẽ bị xóa vĩnh viễn sau 1 ngày ({date})', // REVIEW
  'trip.deleteBannerHeadline': 'Nhóm sẽ bị xóa vĩnh viễn sau {days} ngày ({date})', // REVIEW
  'trip.deleteBannerHeadlineToday': 'Xóa trong hôm nay', // REVIEW
  'trip.deleteBannerBookNote': 'Giao dịch đã ngừng tính vào Sổ chi tiêu.', // REVIEW

  'expense.youPaid': 'Bạn đã trả',
  'expense.personPaid': '{name} đã trả',
  'split.equal': 'chia đều {n} người',
  'split.amounts': 'theo số tiền',
  'split.percent': 'theo phần trăm',
  'split.shares': 'theo số phần',
  'split.adjust': 'có điều chỉnh',
  'split.sport': 'chia theo buổi chơi',
  'status.waiting': 'Đang chờ',
  'status.rejected': 'Bị từ chối',
  'status.disabled': 'Đã tắt',
  'expense.rejectedBecause': 'Bị từ chối: {reason}',

  'expenseForm.titleNew': 'Thêm khoản chi',
  'expenseForm.titleEdit': 'Sửa khoản chi',
  'expenseForm.whatFor': 'Nội dung',
  'expenseForm.whatForPlaceholder': 'Bánh tráng nướng, chợ đêm',
  'expenseForm.amount': 'Số tiền',
  'expenseForm.amountHint': 'Bạn có thể nhập 180.000, 50k hoặc 1,5tr.',
  'expenseForm.amountInvalid': 'Nhập số tiền, ví dụ 180.000, 50k hoặc 1,5tr.',
  'expenseForm.date': 'Ngày',
  'expenseForm.paidBy': 'Người trả',
  'expenseForm.me': '{name} (tôi)',
  'expenseForm.choosePayer': 'Chọn người trả',
  'expenseForm.peopleLeft': '{names} đã rời nhóm nên được bỏ khỏi khoản chi này.',
  'expenseForm.personLeft': 'Có người trong khoản chi này đã rời nhóm. Kiểm tra lại cách chia rồi thử lại.',
  'expenseForm.split': 'Cách chia',
  'expenseForm.include': 'Tính cả {name}',
  'expenseForm.amountFor': 'Số tiền của {name}',
  'expenseForm.percentFor': 'Phần trăm của {name}',
  'expenseForm.sharesFor': 'Số phần của {name}',
  'expenseForm.adjustFor': 'Điều chỉnh cho {name}',
  'expenseForm.add': 'Thêm khoản chi',
  'expenseForm.save': 'Lưu thay đổi',
  'expenseForm.guestNote': 'Một thành viên trong nhóm sẽ duyệt trước khi khoản này được tính.',
  'split.tab.equal': 'Chia đều',
  'split.tab.sport': 'Chia theo buổi chơi',
  'split.mode.equal': 'Chia đều',
  'split.mode.exact': 'Theo số tiền',
  'split.mode.percent': 'Phần trăm',
  'split.mode.shares': 'Số phần',
  'split.mode.adjust': 'Điều chỉnh',
  'split.mode.sport': 'Thể thao',
  'split.captionEqual': 'Chia đều · {n} người · mỗi người {each}',
  'split.captionEqualAbout': 'Chia đều · {n} người · mỗi người khoảng {each}',
  'split.captionEqualNone': 'Chia đều · {n} người',
  'split.captionExact': 'Theo số tiền · {n} người',
  'split.captionExactLeft': 'Theo số tiền · {n} người · còn {amount} chưa chia',
  'split.captionExactOver': 'Theo số tiền · {n} người · thừa {amount}',
  'split.captionPercent': 'Theo phần trăm · {n} người',
  'split.captionPercentLeft': 'Theo phần trăm · {n} người · còn {pct}%',
  'split.captionPercentOver': 'Theo phần trăm · {n} người · thừa {pct}%',
  'split.captionShares': 'Theo số phần · {n} người',
  'split.captionAdjust': 'Chia đều có điều chỉnh · {n} người',
  'split.captionPercentShare': 'Theo phần trăm · {n} người · {k} người chia {pct}% còn lại',
  'split.captionPercentLeftFor': 'Theo phần trăm · {n} người · còn {pct}% cho {name}',
  'split.captionPercentNothing': 'Theo phần trăm · {n} người · {k} người không phải trả',
  'split.captionPercentNothingOne': 'Theo phần trăm · {n} người · {name} không phải trả',
  'split.captionExactShare': 'Theo số tiền · {n} người · {k} người chia {amount} còn lại',
  'split.captionExactLeftFor': 'Theo số tiền · {n} người · còn {amount} cho {name}',
  'split.captionExactNothing': 'Theo số tiền · {n} người · {k} người không phải trả',
  'split.captionExactNothingOne': 'Theo số tiền · {n} người · {name} không phải trả',
  'splitBetween.label': 'Chia cho · {n}/{total} người',
  'splitBetween.everyone': 'Chia cho · Mọi người ({n})',
  'splitBetween.empty': 'Chia cho', // REVIEW
  'splitBetween.count': 'Chia cho {n} người', // REVIEW
  'splitBetween.none': 'Chưa chọn ai',
  'splitBetween.change': 'Đổi',
  'splitBetween.you': 'Bạn',
  'splitBetween.andMore': 'và {n} người khác',
  'splitBetween.aria': '{label}. {names}. Đổi',
  'splitSheet.title': 'Chia cho',
  'splitSheet.count': '{n}/{total} người',
  'splitSheet.recent': 'Chọn lại như khoản trước',
  'splitSheet.recentMeta': '{date} · {n} người · {names}',
  'splitSheet.more': '+{n}',
  'splitSheet.use': 'Dùng',
  'splitSheet.useAria': 'Dùng danh sách người của {description}',
  'splitSheet.clearAll': 'Bỏ chọn hết',
  'splitSheet.addEveryone': 'Chọn cả nhóm',
  'splitSheet.searchLabel': 'Thêm người',
  'splitSheet.searchPlaceholder': 'Thêm người…',
  'splitSheet.remove': 'Bỏ {name}',
  'splitSheet.add': 'Thêm {name}',
  'splitSheet.alreadyIn': 'Đã chọn: {names}',
  'splitSheet.noMatch': 'Trong nhóm không có ai tên "{q}".',
  'splitSheet.allChosen': 'Đã chọn tất cả mọi người trong nhóm.',
  'splitSheet.matches': '{n} kết quả',
  'splitSheet.done': 'Xong',
  'expense.notYours': 'Chỉ người đã thêm khoản chi này mới sửa được.',
  'expense.historyTitle': 'Lịch sử chỉnh sửa',
  'expense.rollback': 'Khôi phục về phiên bản này',
  'expense.editedBy': '{name} đã sửa · {date}',
  'splitError.NO_PARTICIPANTS': 'Chọn ít nhất một người.',
  'splitError.INVALID_AMOUNT': 'Nhập số tiền trước.',
  'splitError.AMOUNTS_DONT_ADD_UP': 'Các số tiền cộng lại không bằng tổng.',
  'splitError.PERCENT_NOT_100': 'Tổng phần trăm phải bằng 100%.',
  'splitError.SHARES_NOT_POSITIVE': 'Mỗi phần phải lớn hơn 0.',
  'splitError.NEGATIVE_SHARE': 'Phần điều chỉnh lớn hơn tổng số tiền.',

  'sport.whatForPlaceholder': 'Cầu lông tối thứ 5 · Sân 3',
  'sport.costsTitle': 'Chi phí buổi chơi',
  'sport.court': 'Tiền sân',
  'sport.shuttlecocks': 'Tiền cầu',
  'sport.qty': 'SL',
  'sport.unitPrice': 'Đơn giá',
  'sport.addShuttlePrice': '+ Thêm giá cầu',
  'sport.addShuttlecock': 'Thêm giá cầu',
  'sport.addExtraFee': 'Thêm phụ phí',
  'sport.removeShuttleRow': 'Xóa dòng tiền cầu {n}',
  'sport.removeExtraFee': 'Xóa phụ phí',
  'sport.extra': 'Phụ phí (nước, gửi xe…)',
  'sport.totalBar': '{slots} suất ({f} Nữ, {m} Nam)',
  'sport.totalLabel': 'Tổng cộng',
  'sport.ruleTitle': 'Cách tính nam / nữ',
  'sport.ruleEqual': 'Như nhau',
  'sport.ruleDiscount': 'Chênh tiền',
  'sport.ruleRatio': 'Tỷ lệ',
  'sport.femaleDiscountLabel': 'Nữ được giảm mỗi suất',
  'sport.maleWeightLabel': 'Hệ số nam',
  'sport.femaleWeightLabel': 'Hệ số nữ',
  'sport.slotSummary': 'Nam: {m} · Nữ: {f}',
  'sport.slotsBadge': '{f} Nữ · {m} Nam',
  'sport.oneMale': '1 Nam',
  'sport.oneFemale': '1 Nữ',
  'sport.fixedBadge': 'Cố định',
  'sport.femaleSlotsFor': 'Số suất nữ của {name}',
  'sport.maleSlotsFor': 'Số suất nam của {name}',
  'sport.sameAsFemale': '= giá nữ',
  'sport.fixedFor': 'Số tiền cố định của {name}',
  'sport.clearFixed': 'Bỏ số tiền cố định của {name}',
  'sport.bringsGuest': 'Người chơi này có dẫn khách không?',
  'sport.femaleGuest': 'Khách nữ',
  'sport.maleGuest': 'Khách nam',
  'sport.orFixedAmount': 'Hoặc đặt số tiền cố định cho {name}',
  'sport.editGender': 'Đổi giới tính',
  'sport.shareBillQr': 'Chia sẻ bill & QR',
  'sport.shareCopied': 'Đã sao chép tin nhắn và link. Dán vào nhóm chat nhé.',
  'sport.zaloPreviewTitle': 'Tin nhắn Zalo & ảnh bill',
  'sport.tableColName': 'TÊN',
  'sport.tableColFemale': 'NỮ',
  'sport.tableColMale': 'NAM',
  'sport.tableColAmount': 'THÀNH TIỀN',
  'sport.tableTotalSlots': 'TỔNG SUẤT',
  'sport.tableCosts': 'CHI PHÍ',
  'sport.tablePerSlot': 'MỖI SUẤT',
  'sport.planSession': 'Lên lịch buổi chơi',
  'sport.planningBadge': 'Lên lịch',
  'sport.completeSession': 'Hoàn tất & chia tiền',
  'sport.sharePlanning': 'Chia sẻ lịch & danh sách',
  'sport.includeProofImage': 'Gửi kèm ảnh đặt sân',
  'sport.extractFromImage': '✨ Tự điền từ ảnh đặt sân',
  'sport.extracting': 'Đang đọc ảnh đặt sân…',
  'sport.locationLabel': 'Địa điểm',
  'sport.addLocation': '+ Thêm địa điểm mới',
  'sport.locationName': 'Tên sân',
  'sport.locationAddress': 'Địa chỉ',
  'sport.locationPhone': 'Số điện thoại',
  'sport.locationMapUrl': 'Link Google Maps',
  'sport.openMap': 'Mở bản đồ ↗',
  'sport.courtSlotsLabel': 'Sân & khung giờ',
  'sport.addCourtSlot': '+ Thêm sân',
  'sport.courtNamePlaceholder': 'VD: Sân 6',
  'sport.timeRangePlaceholder': 'VD: 05:00 - 07:00',
  'sport.startTimeLabel': 'Giờ bắt đầu',
  'sport.durationLabel': 'Thời lượng',
  'sport.courtNameIndex': 'Tên sân {index}',
  'sport.timeRangeIndex': 'Khung giờ sân {index}',
  'sport.removeCourtIndex': 'Xóa sân {index}',
  'sport.calculatedRange': 'Khung giờ tính được: {range}',
  'sport.totalDurationBanner': 'Thời lượng: {duration} ({range}) · {courts} sân',
  'sport.courtCount': '{count} sân',
  'sport.defaultCourtName': 'Sân {index}',
  'sport.bookingCodeLabel': 'Mã đặt sân',
  'sport.bookingCodePlaceholder': 'VD: BK-4139',
  'sport.totalDurationLabel': 'Thời lượng',
  'sport.totalDurationPlaceholder': 'VD: 2h',
  'sport.durationSuggestion': 'Gợi ý: {duration}',
  'sport.bookingCodeFact': 'Mã đặt sân',
  'sport.totalDurationFact': 'Thời lượng',
  'sport.savePlanning': 'Lưu lịch dự kiến',
  'sport.slotsCount': '{count} suất',

  'member.settings': 'Cài đặt nhóm',
  'member.peopleCount': '{count} người',
  'member.peopleEntry': '{count} người trong nhóm',

  'balance.owed': 'Bạn được nhận',
  'balance.owe': 'Bạn cần trả',
  'balance.oweName': 'Bạn cần trả {name}',
  'balance.settled': 'Bạn đã thanh toán xong',
  'balance.tripTotal': 'Tổng chi {total}',
  'balance.received': 'đã nhận {amount}',
  'balance.waitingFor': '{amount} đang chờ {name} xác nhận',

  'invite.button': 'Mời',
  'invite.title': 'Mời bạn bè',
  'invite.cardTitle': 'Mời nhóm của bạn',
  'invite.cardBody': 'Gửi link này vào nhóm chat. Bạn bè chọn tên của mình, không cần tài khoản.',
  'invite.share': 'Chia sẻ',
  'invite.shareText': 'Tham gia nhóm "{trip}" để chia tiền:',
  'invite.viewShareText': 'Xem chi tiêu nhóm {trip} trên CoinCrew', // REVIEW

  'share.inviteTitle': 'Tham gia nhóm {trip} trên CoinCrew',
  'share.inviteDescription': 'Chia tiền nhóm, trả nhau bằng VietQR.',
  'share.viewTitle': 'Xem chi tiêu nhóm {trip}', // REVIEW
  'share.viewDescription': 'Liên kết chỉ để xem, không sửa được.', // REVIEW
  'share.remindTitle': 'Nhắc thanh toán · {trip}',
  'share.sportTitle': 'Hóa đơn {trip}',
  'share.sportPlanningTitle': 'Lịch buổi chơi {trip}',
  'share.requestDescription': 'Mở để xem số tiền cần trả và trả bằng VietQR.',

  'expenses.emptyTitle': 'Thêm khoản chi đầu tiên',
  'expenses.emptyBody': 'Homestay, ăn uống, xăng xe: mọi thứ cả nhóm dùng chung.',
  'expenses.emptyViewer': 'Chưa có khoản chi nào.',

  'approvals.title': 'Cần duyệt',
  'approvals.allTitle': 'Đang chờ duyệt',
  'approvals.position': '{i}/{n} đang chờ',
  'approvals.previous': 'Trước',
  'approvals.next': 'Tiếp',
  'approvals.seeAll': 'Xem cả {n}',
  'approvals.addedBy': '{name} đã thêm · {amount} · {split}',
  'approvals.differentAmount': 'Nhận được số tiền khác?',
  'approvals.approve': 'Duyệt',
  'approvals.edit': 'Sửa',
  'approvals.reject': 'Từ chối',
  'approvals.rejectReason': 'Lý do từ chối?',
  'approvals.name': '{name} muốn tham gia',
  'approvals.looksLike': 'Có vẻ giống {name}',
  'approvals.sameAs': 'Chính là {name}',
  'approvals.bank': '{name} đã thêm thông tin ngân hàng',
  'approvals.confirm': 'Xác nhận',
  'approvals.didntArrive': 'Chưa nhận được',
  'approvals.amountReceived': 'Số tiền nhận được',
  'approvals.notArrived': '{name} báo chưa nhận được {amount} từ {payer}',
  'approvals.disable': 'Tắt',
  'approvals.keep': 'Giữ lại',
  'approvals.membership': '{name} muốn trở thành thành viên',
  'approvals.proposal': '{by} nói "{guest}" là {into}',
  'proposal.waitingFor': 'Đang chờ {who}',
  'proposal.theAdmin': 'quản trị viên {group}',
  'proposal.and': '{a} và {b}',
  'proposal.cancel': 'Hủy yêu cầu',
  'proposal.cancelled': 'Đã hủy yêu cầu',
  'proposal.declined': 'Yêu cầu gộp {guest} đã bị từ chối',
  'proposal.isThisYou': '{by} nói đây là bạn',
  'proposal.item': '"{guest}" trong {group}',
  'proposal.accept': 'Đồng ý',
  'proposal.decline': 'Từ chối',
  'proposal.acceptAll': 'Đồng ý tất cả',
  'proposal.accepted': 'Đã đồng ý',
  'proposal.alreadySaid': '{by} đã nói đây là bạn',
  'approvals.approveNameFirst': 'Duyệt {name} trước',

  'whoPays.remindCopied': 'Đã sao chép lời nhắc — dán vào nhóm chat nhé.',
  'whoPays.paid': 'Đã trả ✓',

  'transfers.mine': 'Các khoản chuyển của bạn',
  'transfers.all': 'Ai trả ai',
  'transfers.showAll': 'Xem tất cả',
  'transfers.showMine': 'Chỉ của tôi',
  'transfers.addBank': 'Thêm thông tin ngân hàng để có mã QR',
  'transfers.markReceived': 'Đánh dấu đã nhận {amount} từ {name}',
  'transfers.markPaid': 'Đánh dấu đã trả {amount} cho {name}',
  'transfers.received': 'Đã nhận',
  'transfers.paid': 'Tôi đã trả',
  'transfers.receivedSnack': '{name} đã trả {amount}',
  'transfers.paidSnack': 'Bạn đã trả {name} {amount}',
  'transfers.waitingFor': 'Đang chờ {name}',
  'transfers.nothingDue': '{name} hiện không nợ bạn khoản nào.',
  'transfers.alreadySettled': 'Khoản này đã được ghi nhận. Danh sách đã cập nhật.',
  'payments.title': 'Các khoản đã trả',
  'payments.disable': 'Tắt',
  'payments.enable': 'Bật lại',
  'payments.reported': 'Đã báo. Một thành viên sẽ kiểm tra.',
  'payments.notArrivedPill': 'Chưa nhận được',
  'remind.text': 'Chào {name}! Bạn còn {amount} cần trả cho {creditor} trong nhóm "{trip}". Xem chi tiết và chuyển khoản bằng VietQR tại đây nhé: {link}',

  'expenses.disable': 'Tắt',
  'expenses.enable': 'Bật lại',

  'share.groupLink': 'Link nhóm',
  'share.groupHint': 'Gửi vào nhóm chat của bạn. Bạn bè chọn tên của mình — không cần tài khoản.',
  'share.viewLink': 'Link chỉ xem',
  'share.viewHint': 'Ai có link này đều xem được, nhưng không sửa được gì.',
  'share.copy': 'Sao chép',
  'share.copied': 'Đã sao chép',
  'share.copyFailed': 'Không sao chép được — hãy chọn link ở trên để sao chép.', // REVIEW
  'share.imageTitle': 'Lưu ảnh',
  'share.longPress': 'Nhấn giữ ảnh (2 giây) để lưu về máy hoặc chia sẻ thẳng vào nhóm Zalo',
  'share.messageCopied': 'Đã sao chép tin nhắn — dán vào nhóm Zalo',
  'share.copyMessage': 'Sao chép tin nhắn',
  'share.openInBrowser': 'Không lưu được? Nhấn ⋯ → Mở bằng trình duyệt',
  'share.imageFailed': 'Không tạo được ảnh.',
  'share.regenerate': 'Tạo link mới',
  'share.regenerateTitle': 'Tạo link mới?', // REVIEW
  'share.regenerateConfirm': 'Link cũ sẽ không dùng được nữa. Tạo link mới?',

  'settings.title': 'Cài đặt nhóm',
  'settings.groupName': 'Tên nhóm',
  'settings.groupNameCount': '{count}/{max}',
  'settings.groupNameSave': 'Lưu',
  'settings.people': 'Thành viên',
  'settings.activity': 'Hoạt động',
  'settings.archive': 'Lưu trữ nhóm',
  'settings.archiveConfirm': 'Sẽ không ai thay đổi được nhóm này cho đến khi bạn bỏ lưu trữ. Lưu trữ nhóm?',
  'settings.archived': 'Nhóm này đã được lưu trữ. Bạn vẫn có thể xem.',
  'settings.unarchive': 'Bỏ lưu trữ nhóm',
  'settings.unarchiveHint': 'Mọi người lại có thể thay đổi.',
  'settings.bank': 'Thông tin ngân hàng của bạn',
  'settings.language': 'Ngôn ngữ',
  'settings.dangerZone': 'Vùng nguy hiểm',
  'settings.archiveHint': 'Không ai thay đổi được nhóm đã lưu trữ cho đến khi trưởng nhóm bỏ lưu trữ.',
  'settings.deleteGroup': 'Xóa nhóm', // REVIEW
  'settings.deleteGroupHint': 'Bắt đầu chờ 30 ngày trước khi xóa vĩnh viễn. Bạn có thể hủy bất cứ lúc nào.', // REVIEW
  'settings.deleteSheetTitle': 'Xóa nhóm "{group}"?', // REVIEW
  'settings.deleteWarnBook': 'Các giao dịch trong nhóm này sẽ ngừng tính vào Sổ chi tiêu ngay lập tức.', // REVIEW
  'settings.deleteWarnWait': 'Nhóm sẽ bị xóa vĩnh viễn vào {date}. Bạn có thể hủy bất cứ lúc nào trước ngày này.', // REVIEW
  'settings.deleteWarnPeople': 'Số dư trong mục Mọi người vẫn giữ trong 30 ngày và sẽ mất khi nhóm bị xóa hẳn.', // REVIEW
  'settings.deleteWarnUnsettled': 'Nhóm này vẫn còn khoản chưa thanh toán xong. Các số dư này — cùng các lần thanh toán trước đó trong mục Mọi người — sẽ bị xóa hẳn sau 30 ngày.', // REVIEW
  'settings.deleteConfirm': 'Xóa sau 30 ngày', // REVIEW
  'settings.cancelDelete': 'Hủy xóa nhóm', // REVIEW
  'settings.cancelDeleteShort': 'Hủy xóa', // REVIEW
  'settings.cancelDeleteHint': 'Đưa nhóm về trạng thái đã lưu trữ và khôi phục giao dịch trong Sổ chi tiêu.', // REVIEW
  'settings.cancelDeleteSuccess': 'Đã hủy xóa nhóm. Nhóm đã quay lại trạng thái lưu trữ.', // REVIEW
  'settings.leave': 'Rời nhóm',
  'settings.leaveHint': 'Nhóm sẽ không còn trong danh sách của bạn. Các khoản chi trước đây vẫn được giữ, và bạn có thể vào lại bằng link nhóm.',
  'settings.leaveConfirm': 'Rời {group}?',

  'people.title': 'Thành viên',
  'people.organiser': 'Trưởng nhóm',
  'people.admin': 'Quản trị viên',
  'people.adminBadge': 'Quản trị viên',
  'people.makeAdmin': 'Đặt làm quản trị viên',
  'people.member': 'Thành viên',
  'people.guest': 'Khách',
  'people.merge': 'Gộp',
  'people.mergeInto': 'Gộp {name} vào…',
  'people.mergeConfirm': 'Chuyển toàn bộ khoản chi và thanh toán của {from} sang {into}?',
  'people.likeHint': 'Giống {name}?',
  'people.likeMerge': 'Gộp',
  'people.likeDismiss': 'Không phải cùng một người',
  'people.addFailed': 'Chưa thêm được {names}.',
  'people.mergeExplain': 'Gộp sẽ chuyển mọi khoản chi và thanh toán từ tên này sang tên khác, dùng khi lỡ có tên bị trùng.',
  'people.inviteZalo': 'Mời bạn bè Zalo',
  'people.inviteLinks': 'Link nhóm',
  'people.remove': 'Xóa',
  'people.useMerge': 'Dùng Gộp thay vì xóa',
  'people.removeConfirm': 'Xóa {name} khỏi nhóm? Các khoản chi và thanh toán trước đây vẫn được giữ.',
  'people.cannotRemove': 'Bạn không thể xóa người này.',
  'people.leftTitle': 'Đã rời nhóm',
  'people.leftBadge': 'Đã rời',
  'people.leftOwes': 'Còn nợ {amount}',
  'people.leftOwed': 'Được nhận {amount}',
  'people.leftSettled': 'Đã thanh toán xong',
  'people.restore': 'Thêm lại',

  'activity.title': 'Hoạt động',
  'activity.empty': 'Chưa có hoạt động nào.',
  'activity.loadMore': 'Xem thêm',
  'activity.someone': 'Ai đó',
  'activity.line': '{actor} {action}',
  'activity.today': 'Hôm nay',
  'activity.yesterday': 'Hôm qua',
  'activity.device': 'thiết bị',
  'activity.expenseAdded': '{actor} đã thêm {description} · {amount}',
  'activity.expenseEdited': '{actor} đã sửa {description} · {amount}',
  'activity.expenseApproved': '{actor} đã duyệt {description}',
  'activity.expenseRejected': '{actor} đã từ chối {description}',
  'activity.paymentRecorded': '{from} đã trả {to} {amount}',
  'activity.paymentConfirmed': '{actor} đã xác nhận một khoản thanh toán · {amount}',
  'activity.nameAdded': '{actor} đã thêm {name}',
  'activity.nameApproved': '{actor} đã duyệt {name}',
  'activity.nameMerged': '{actor} đã gộp {from} vào {into}',
  'activity.personRemoved': '{actor} đã xóa {name}',
  'activity.personRestored': '{actor} đã thêm lại {name}',
  'activity.personUnlinked': '{actor} đã tách {name} ra',
  'activity.action.trip_created': 'đã tạo nhóm',
  'activity.action.expense_added': 'đã thêm một khoản chi',
  'activity.action.expense_edited': 'đã sửa một khoản chi',
  'activity.action.expense_deleted': 'đã xóa một khoản chi',
  'activity.action.expense_approved': 'đã duyệt một khoản chi',
  'activity.action.expense_rejected': 'đã từ chối một khoản chi',
  'activity.action.expense_disabled': 'đã tắt một khoản chi',
  'activity.action.expense_enabled': 'đã bật lại một khoản chi',
  'activity.action.name_added': 'đã thêm một tên',
  'activity.action.name_approved': 'đã duyệt một tên mới',
  'activity.action.name_merged': 'đã gộp hai tên',
  'activity.action.person_removed': 'đã xóa một người',
  'activity.action.person_left': 'đã rời nhóm',
  'activity.action.person_restored': 'đã thêm lại một người',
  'activity.action.person_unlinked': 'đã tách một người ra',
  'activity.action.member_joined': 'đã tham gia',
  'activity.action.member_rejoined': 'đã vào lại',
  'activity.action.bank_submitted': 'đã thêm thông tin ngân hàng',
  'activity.action.bank_approved': 'đã duyệt thông tin ngân hàng',
  'activity.action.bank_rejected': 'đã từ chối thông tin ngân hàng',
  'activity.action.payment_recorded': 'đã ghi nhận một khoản thanh toán',
  'activity.action.payment_confirmed': 'đã xác nhận một khoản thanh toán',
  'activity.action.payment_not_arrived': 'báo chưa nhận được tiền',
  'activity.action.payment_disabled': 'đã tắt một khoản thanh toán',
  'activity.action.payment_enabled': 'đã bật lại một khoản thanh toán',
  'activity.action.links_regenerated': 'đã tạo link mới',
  'activity.action.trip_archived': 'đã lưu trữ nhóm',
  'activity.action.trip_unarchived': 'đã bỏ lưu trữ nhóm',
  'activity.action.trip_delete_scheduled': 'đã hẹn xóa nhóm', // REVIEW
  'activity.action.trip_delete_cancelled': 'đã hủy xóa nhóm', // REVIEW
  'activity.action.fewest_changed': 'đã đổi cài đặt Ít lần chuyển khoản nhất',
  'activity.action.round_transfers_changed': 'đã đổi cài đặt làm tròn số tiền chuyển khoản',
  'activity.action.membership_requested': 'đã xin trở thành thành viên',
  'activity.action.membership_approved': 'đã duyệt một thành viên mới',
  'activity.action.membership_rejected': 'đã từ chối một thành viên mới',
  'activity.action.merge_proposed': 'đã đề nghị gộp hai tên',
  'activity.action.merge_proposal_accepted': 'đã đồng ý một yêu cầu gộp tên',
  'activity.action.merge_proposal_declined': 'đã từ chối một yêu cầu gộp tên',

  'pay.title': 'Trả cho {name}',
  'pay.titleGeneric': 'Trả tiền', // REVIEW
  'pay.toLine': 'cho {holder} · {bank}',
  'pay.iPaid': 'Tôi đã trả',
  'pay.iPaidHint': 'Nhấn sau khi bạn đã chuyển tiền xong.',
  'pay.sentTitle': 'Đã chuyển · {amount}',
  'pay.sentBody': 'Đang chờ {name} xác nhận đã nhận tiền. Trang này sẽ tự cập nhật.',
  'pay.mistake': 'Trả nhầm? Nhờ {name} nhấn "Chưa nhận được".',
  'pay.paidTitle': 'Đã trả · {amount} cho {name}',
  'pay.paidBody': 'Đã được tính ngay.',
  'pay.stillOwed': 'Còn thiếu {amount}',
  'pay.showQrRest': 'Hiện mã QR cho phần còn lại',
  'pay.bankAskThem': 'Nhờ họ thêm thông tin ngân hàng, rồi quay lại đây.',
  'pay.scanWithPhone': 'Quét mã QR bằng ứng dụng ngân hàng trên điện thoại của bạn.',
  'pay.account': 'Số tài khoản',
  'pay.covers': 'Gồm những khoản nào',
  'pay.note': 'Nội dung chuyển khoản',
  'pay.copyAccount': 'Sao chép số tài khoản',
  'pay.copyNote': 'Sao chép nội dung',
  'pay.copied': 'Đã sao chép',
  'pay.qrAlt': 'Mã VietQR để trả {name} {amount}',
  'pay.tapToCheck': 'Nhấn để kiểm tra lại',
  'pay.waitingConfirm': 'Đang chờ {name} xác nhận',
  'pay.nothingOwed': 'Hiện tại bạn không nợ {name} khoản nào.',
  'pay.remindThem': 'Nhắc {name}',
  'pay.share': 'Chia sẻ',
  'pay.shareSaved': 'Đã lưu mã QR và sao chép tin nhắn.',
  'pay.shareFailed': 'Không chia sẻ được. Hãy thử Lưu mã QR.',
  'pay.remindBankText': 'Chào {name}! Bạn nhớ thêm thông tin ngân hàng trong nhóm "{trip}" để mình chuyển khoản trả bạn qua VietQR nhé: {link}',
  'pay.savedToGallery': 'Đã lưu mã QR vào thư viện ảnh',
  'pay.handoffTitle': 'Thanh toán bằng {app}',
  'pay.saving': 'Đang lưu mã QR…',
  'pay.savingIos': 'Chọn "Lưu hình ảnh"',
  'pay.savedStep': 'Đã lưu mã QR',
  'pay.saveStep': 'Lưu mã QR',
  'pay.saveAction': 'Lưu',
  'pay.opening': 'Đang mở {app}…',
  'pay.openedStep': 'Đã mở {app}',
  'pay.openStep': 'Mở {app}',
  'pay.openAction': 'Mở',
  'pay.notOpened': 'Không mở được?',
  'pay.openManually': 'Tự mở {app}, rồi chọn Quét QR → tải ảnh lên',
  'pay.zaloAsks': 'Zalo sẽ hỏi: chọn "Tiếp tục"',
  'pay.handoffTip': 'Trong {app}: Quét QR → tải ảnh lên → chọn mã QR vừa lưu.',

  'expensePay.title': 'Trả cho {name}',
  'expensePay.rowLabel': 'Phần của {name}',
  'expensePay.allPaid': 'Đã trả đủ ✓',
  'expensePay.friendOf': 'Bạn của {name}',
  'expensePay.nameOrFriend': '{name} (hoặc bạn của {name})',
  'expensePay.paidLine': '{who} đã trả {amount}',
  'expensePay.notReceived': '{payer} chưa nhận được {amount}',
  'expensePay.viewBill': 'Xem bill',
  'expensePay.billTitle': 'Bill',
  'expensePay.nothingHere': 'Bill này không có phần nào của {name}',

  'owe.title': '{name} ơi, bạn cần trả',
  'owe.pay': 'Trả cho {name}',
  'owe.allSet': 'Bạn đã trả xong hết',
  'owe.allSetBody': 'Bạn không nợ ai trong {trip}.',
  'owe.waiting': 'Đang chờ {name} xác nhận',
  'owe.seeGroup': 'Xem nhóm',
  'owe.signInToSee': 'Đăng nhập để xem nhóm',
  'owe.joinToSee': 'Tham gia để xem cả nhóm',
  'owe.joinGroup': 'Tham gia nhóm',
  'owe.logIn': 'Đăng nhập',
  'owe.viewingAs': 'Đang xem: {name}', // REVIEW
  'owe.switch': 'Đổi người', // REVIEW

  'bankFirst.title': 'Thêm thông tin ngân hàng trước?',
  'bankFirst.body': 'Bạn bè mở link này chỉ thấy mã QR để trả bạn khi bạn đã thêm thông tin ngân hàng.',
  'bankFirst.add': 'Thêm thông tin ngân hàng',
  'bankFirst.anyway': 'Vẫn chia sẻ',

  'whoPaid.title': 'Bạn trả phần của ai?',
  'whoPaid.wholeRow': 'Cả phần của {name} · {amount}',
  'whoPaid.mySlot': 'Chỉ phần của tôi · {amount}',
  'whoPaid.other': 'Số khác',
  'whoPaid.otherConfirm': 'Đã trả {amount}',
  'whoPaid.tooMuch': 'Tối đa {amount}',

  'bankForm.title': 'Thông tin ngân hàng của bạn',
  'bankForm.guestNote': 'Một thành viên sẽ duyệt thông tin ngân hàng mới trước khi người khác có thể chuyển khoản cho bạn.',
  'bankForm.memberNote': 'Đã lưu vào hồ sơ của bạn và dùng cho tất cả các nhóm.',
  'bankForm.save': 'Lưu thông tin ngân hàng',
  'bankForm.saved': 'Đã lưu',
  'bankForm.pending': 'Đang chờ một thành viên duyệt thông tin ngân hàng của bạn.',
  'bankForm.consentLabel': 'Tôi đồng ý với {link}',
  'bankForm.privacyLink': 'thông báo quyền riêng tư',
  'bankForm.addPrompt': 'Thêm thông tin ngân hàng để bạn bè có thể chuyển khoản trả bạn qua VietQR.',

  'rows.swipeHint': 'Vuốt sang trái hoặc nhấn vào dòng để xem thêm tùy chọn',

  'details.expense': 'Khoản chi',
  'details.payment': 'Khoản thanh toán',
  'details.date': 'Ngày',
  'details.paidBy': 'Người trả',
  'details.addedBy': 'Người thêm',
  'details.split': 'Cách chia',
  'details.you': '{name} (bạn)',
  'details.amountClaimed': 'Số tiền đã chuyển',
  'details.amountConfirmed': 'Số tiền đã nhận',
  'details.recorded': 'Ghi lúc',
  'details.gone': 'Mục này không còn trong nhóm.',
  'details.backToTrip': 'Về nhóm',
  'status.approved': 'Đã duyệt',
  'who.guestLine': 'Bạn đang xem với tư cách khách (chỉ xem và trả khoản nợ của bạn). Đăng nhập để xem cả nhóm.', // REVIEW
  'who.hasAccountOnly': 'Đã có tài khoản', // REVIEW
  'signIn.zalo': 'Đăng nhập bằng Zalo',
  'signIn.googleInZalo': 'Đã dùng Google trước đây? Nhấn ⋯ → Mở bằng trình duyệt để đăng nhập Google, rồi liên kết Zalo trong menu tài khoản.',
  'signIn.zaloContinue': 'Tiếp tục với tài khoản Zalo',
  'signIn.zaloDeclined': 'Cần tên và ảnh Zalo của bạn để tạo tài khoản.',
  'signIn.zaloGoogleWarning': 'Bạn đã dùng CoinCrew bằng Google? Hãy liên kết Zalo trên bản web trước.',
  'guest.becomeMemberZalo': 'Đăng nhập bằng Zalo để trở thành thành viên',
  'who.guestSignInZalo': 'Đăng nhập bằng Zalo để dùng đầy đủ tính năng',
  'who.nameMatch': 'Đây là bạn phải không, {name}? Đã chọn sẵn theo tên tài khoản của bạn.',
  'who.zaloMatch': 'Bạn là {name} phải không?',
  'who.zaloMatchContinue': 'Tiếp tục với tên {name}',
  'who.signInTitle': 'Đăng nhập',
  'who.guestSignIn': 'Đăng nhập bằng Google để dùng đầy đủ tính năng',
  'myBank.title': 'Thông tin ngân hàng của bạn',
  'myBank.none': 'Chưa có thông tin ngân hàng',
  'myBank.add': 'Thêm',
  'myBank.pending': 'Đang chờ thành viên duyệt',
  'myBank.change': 'Đổi',
  'myBank.locked': 'Chỉ thành viên mới đổi được',
  'myBank.namePending': 'Bạn có thể thêm sau khi thành viên duyệt tên của bạn.',
  'guestBank.title': 'Thông tin ngân hàng của {name}',
  'guestBank.pending': 'Đang chờ thành viên duyệt.',
  'guestBank.note': 'Thông tin bạn lưu được dùng ngay. Chỉ nhập thông tin do {name} đưa cho bạn.',
  'guestBank.consent': '{name} đã đồng ý chia sẻ thông tin này. Xem {link}',
  'guestBank.change': 'Đổi',
  'guestBank.delete': 'Xóa',
  'guestBank.deleteConfirm': 'Xóa thông tin ngân hàng của {name}? Sẽ không ai chuyển tiền cho {name} bằng mã QR được cho đến khi có thông tin mới.',
  'guestBank.deleted': 'Đã xóa',
  'people.bank': 'Thông tin ngân hàng',
  'people.bankNone': 'Chưa có thông tin ngân hàng',
  'people.bankPending': 'Thông tin ngân hàng đang chờ duyệt',
  'people.bankWaitingSuffix': 'đang chờ duyệt',
  'transfers.addFor': 'Thêm thông tin ngân hàng cho {name}',
  'activity.bankSet': '{actor} đã lưu thông tin ngân hàng của {name}',
  'activity.bankRemoved': '{actor} đã xóa thông tin ngân hàng của {name}',
  'activity.action.bank_set': 'đã lưu thông tin ngân hàng',
  'activity.action.bank_removed': 'đã xóa thông tin ngân hàng',
  'payments.mine': 'Các khoản đã trả của bạn',
  'payments.all': 'Tất cả khoản đã trả',
  'payments.helper': 'Các khoản này dùng để thanh toán nợ giữa thành viên, không cộng thêm vào tổng chi tiêu của nhóm.', // REVIEW
  'payments.emptyMine': 'Chưa có khoản thanh toán nào liên quan đến bạn.',
  'payments.throughPeople': 'Đã tính vào tổng ở mục Mọi người',
  'payments.arrived': 'Đã nhận được',
  'expenses.mine': 'Khoản chi của bạn',
  'expenses.all': 'Tất cả khoản chi',
  'expenses.emptyMine': 'Chưa có khoản chi nào liên quan đến bạn.',
  'expense.youPaidTotal': 'Bạn đã trả {amount}',
  'expense.personPaidTotal': '{name} đã trả {amount}',
  'activity.paymentArrived': '{actor} báo đã nhận được một khoản thanh toán · {amount}',
  'activity.action.payment_arrived': 'báo đã nhận được một khoản thanh toán',
  'activity.adminPromoted': '{actor} đã đặt {name} làm quản trị viên nhóm',
  'activity.adminDemoted': '{actor} đã gỡ quyền quản trị viên của {name}',
  'activity.action.admin_promoted': 'đã đặt một quản trị viên nhóm',
  'activity.action.admin_demoted': 'đã gỡ một quản trị viên nhóm',
  'activity.expenseRolledBack': '{actor} đã khôi phục "{description}"',
  'activity.action.expense_rolled_back': 'đã khôi phục một khoản chi',
  'people.removeAdmin': 'Gỡ quyền quản trị viên',

  'updates.bannerTitle': 'Một số giao dịch liên quan đến bạn vừa được cập nhật',
  'updates.viewAll': 'Xem các giao dịch đã cập nhật',
  'updates.previous': 'Trước đó',
  'updates.now': 'Hiện tại',
  'updates.dismiss': 'Đã hiểu',
  'auth.failed': 'Chưa đăng nhập được — hãy thử lại',
  'auth.linked': 'Đã liên kết {provider}',
  'auth.mergeRequested': 'Tài khoản {provider} này đã gắn với một tài khoản CoinCrew khác. Đăng nhập vào tài khoản đó để xác nhận gộp (hết hạn sau 7 ngày).',
  'account.zaloAccount': 'Tài khoản Zalo',
  'error.lastIdentity': 'Hãy liên kết thêm một cách đăng nhập khác trước.',
  'error.mergeStale': 'Yêu cầu gộp này không còn hiệu lực.',
  'error.alreadyClaimed': 'Đã có người khác xin nhận tên này. Hãy hỏi quản trị viên nhóm.',
  'account.methods': 'Cách đăng nhập',
  'account.methodsHint': 'Quản lý các tài khoản bạn dùng để đăng nhập',
  'account.whyLink': 'Vì sao nên liên kết?',
  'account.notLinked': 'Chưa liên kết',
  'account.linked': 'Đã liên kết',
  'account.link': 'Liên kết',
  'account.change': 'Đổi',
  'account.unlink': 'Gỡ liên kết',
  'account.unlinkConfirm': 'Gỡ liên kết {provider}? Bạn sẽ đăng nhập bằng cách còn lại.',
  'account.backupNudgeZalo': 'Liên kết thêm Google để không mất tài khoản này nếu tài khoản Zalo của bạn thay đổi',
  'account.backupNudgeGoogle': 'Liên kết thêm Zalo để đăng nhập ngay trong ứng dụng Zalo',
  'account.manageOnWeb': 'Liên kết Google hoặc cách đăng nhập khác trên bản web:',
  'merge.cancel': 'Hủy',
  'merge.chipPending': 'Chờ xác nhận',
  'merge.chipDeclined': 'Bị từ chối',
  'merge.chipAccepted': 'Đã gộp',
  'merge.rowLabel': '{provider}: {status}, {name}. Xem chi tiết',
  'merge.incoming': '{name} ({who}) muốn gộp tài khoản này vào tài khoản của họ',
  'merge.review': 'Xem & gộp',
  'merge.decline': 'Từ chối',
  'merge.moves': '{groups} nhóm, thông tin ngân hàng và lịch sử của bạn sẽ chuyển sang tài khoản của {name}.',
  'merge.bookErased': 'Sổ chi tiêu của bạn (ví, giao dịch, ngân sách, khoản vay, các lần nhập bảng tính) sẽ bị xóa vĩnh viễn, không chuyển sang tài khoản của {name}.', // REVIEW
  'merge.released': '{provider} {email} sẽ không đăng nhập vào tài khoản này được nữa',
  'merge.dot': 'Có yêu cầu gộp tài khoản đang chờ',
  'merge.sheetTitle': 'Gộp với tài khoản {name}',
  'merge.sheetIntro': '{provider} này đã thuộc về tài khoản CoinCrew {name}. Khi gộp, các nhóm, thông tin ngân hàng và lịch sử của {name} sẽ chuyển sang tài khoản này.',
  'merge.step1': 'Bạn đã xác minh {provider} {label}',
  'merge.step2Pending': 'Xác nhận từ tài khoản {name}',
  'merge.step2Help': 'Đăng nhập bằng {provider} đó rồi nhấn "Xem & gộp". Hết hạn {date}.',
  'merge.step2Declined': '{name} đã từ chối gộp',
  'merge.step2Accepted': '{name} đã đồng ý',
  'merge.step3': 'Hai tài khoản gộp thành một',
  'merge.declinedHelp': 'Bạn có thể liên kết {provider} khác, hoặc thử lại nếu {name} đổi ý.',
  'merge.acceptedSummary': 'Các nhóm, thông tin ngân hàng và lịch sử của {name} đã chuyển sang tài khoản này.',
  'merge.confirmHere': 'Đăng nhập bằng {provider} để xác nhận',
  'merge.switchNote': 'Thiết bị này sẽ chuyển sang tài khoản {name}. Sau khi gộp, bạn quay lại tài khoản này với đầy đủ dữ liệu của cả hai.',
  'merge.cancelRequest': 'Hủy yêu cầu',
  'merge.linkAgain': 'Liên kết lại',
  'merge.gotIt': 'Đã hiểu',
  'merge.noRequestHere': 'Tài khoản này không có yêu cầu gộp nào đang chờ.',
  'merge.pickTitle': 'Gộp {name} với…',
  'merge.searchPlaceholder': 'Tìm tên, email hoặc nhóm',
  'merge.suggested': 'Có vẻ giống {name}',
  'merge.everyone': 'Những người khác',
  'merge.noResults': 'Không có ai khớp',
  'merge.tagOnlyYou': 'Chỉ mình bạn thấy',
  'merge.tagGroup': 'Gộp trong {group} cho mọi người',
  'merge.tagAskAdmin': 'Cần quản trị viên {group} đồng ý',
  'merge.tagAskUser': 'Cần {name} và quản trị viên {group} đồng ý',
  'merge.tagAskUserOnly': 'Cần {name} đồng ý',
  'merge.tagClaimPending': '{name} đã xin nhận tên này. Đang chờ quản trị viên {group}.',
  'merge.tagBusy': 'Đã có yêu cầu đang chờ trong {group}',
  'merge.pickConfirmTitle': 'Gộp {a} và {b}?',
  'merge.confirmTitle': 'Gộp tài khoản?',
  'merge.stepLink': 'Chỉ mình bạn: bạn sẽ thấy họ là một người. Các nhóm không thay đổi.',
  'merge.stepMerge': '{b} được gộp vào {a} trong {group}. Mọi người trong {group} sẽ thấy một người tên {a}.',
  'merge.stepAskAdmin': 'Quản trị viên {group} sẽ được hỏi để gộp.',
  'merge.stepAskUser': '{name} và quản trị viên {group} sẽ được hỏi ý kiến.',
  'merge.stepAskUserOnly': '{name} sẽ được hỏi ý kiến.',
  'merge.pickConfirm': 'Xác nhận',
  'merge.confirm': 'Gộp tài khoản',
  'merge.back': 'Quay lại',
  'merge.sent': 'Đã gửi yêu cầu',
  'entry.tabs': 'Bạn đang thêm gì?',
  'entry.expense': 'Khoản chi',
  'entry.income': 'Thu quỹ',
  'fund.title': 'Quỹ nhóm',
  'fund.pillLabel': 'Quỹ nhóm, {amount}',
  'fund.addTitle': 'Thêm vào quỹ',
  'fund.editTitle': 'Sửa khoản thu quỹ',
  'fund.add': 'Thêm vào quỹ',
  'fund.note': 'Ghi chú',
  'fund.notePlaceholder': 'VD: Thu 2 khách vãng lai',
  'fund.keepAtLeast': 'Phải giữ ít nhất {amount}: phần còn lại đã được chi.',
  'fund.payerOption': 'Quỹ nhóm · {amount}',
  'fund.paidTitle': 'Chi từ quỹ nhóm',
  'fund.noShares': 'Không ai phải góp.',
  'fund.after': 'Quỹ còn lại sau khoản này: {amount}',
  'fund.overLimit': 'Quỹ chỉ còn {amount}. Hãy giảm số tiền hoặc chọn người trả khác.',
  'fund.rowIncome': 'Thu quỹ · {name} thêm',
  'fund.rowIncomeMe': 'Thu quỹ · bạn thêm',
  'fund.rowPaid': 'Chi từ quỹ nhóm',
  'fund.added': 'Đã thu',
  'fund.spent': 'Đã chi',
  'fund.keptBy': 'Quản trị viên giữ',
  'fund.adminsOnly': 'Chỉ quản trị viên mới được thêm hoặc chi tiền quỹ.',
  'fund.emptyTitle': 'Quỹ đang trống.',
  'fund.emptyBody': 'Tiền khách vãng lai góp hoặc tiền tài trợ sẽ hiện ở đây.',
  'fund.addedBy': 'Người thêm',
  'fund.readOnly': 'Chỉ quản trị viên mới được sửa khoản thu quỹ.',
  'fund.cantDisable': 'Không thể tắt: {amount} trong khoản này đã được chi.',
  'fund.expenseNote': 'Không ai phải góp. Tiền được chi từ quỹ nhóm.',
  'details.income': 'Khoản thu quỹ',
  'error.fundShort': 'Quỹ nhóm không đủ cho khoản này. Kiểm tra quỹ rồi thử lại.',
  'activity.incomeAdded': '{actor} đã thêm {amount} vào quỹ · {description}',
  'activity.incomeEdited': '{actor} đã sửa khoản thu quỹ · {description} · {amount}',
  'activity.incomeDisabled': '{actor} đã tắt khoản thu quỹ · {description}',
  'activity.incomeEnabled': '{actor} đã bật lại khoản thu quỹ · {description}',
  'activity.incomeRolledBack': '{actor} đã khôi phục khoản thu quỹ · {description}',
  'activity.fundExpenseAdded': '{actor} đã chi {amount} từ quỹ · {description}',
  'activity.action.income_added': 'đã thêm tiền vào quỹ',
  'activity.action.income_edited': 'đã sửa một khoản thu quỹ',
  'activity.action.income_disabled': 'đã tắt một khoản thu quỹ',
  'activity.action.income_enabled': 'đã bật lại một khoản thu quỹ',
  'activity.action.income_rolled_back': 'đã khôi phục một khoản thu quỹ',
  'activity.ratingsEnabled': '{actor} đã bật đánh giá người chơi',
  'activity.ratingsDisabled': '{actor} đã tắt đánh giá người chơi',
  'activity.action.ratings_changed': 'đã đổi cài đặt đánh giá người chơi',
  'activity.action.theme_changed': 'đã đổi màu của nhóm',
  'error.ratingLimit': 'Bạn đã dùng hết sao. Hãy thu hồi một sao rồi thử lại.',
  'ratings.title': 'Đánh giá người chơi',
  'ratings.leaderboard': 'Bảng xếp hạng',
  'ratings.quote': 'Đánh hết mình, chấm công tâm — mỗi sao đều quý',
  'ratings.rateAction': 'Chấm sao',
  'ratings.coldTitle': 'Chưa có đánh giá nào',
  'ratings.coldBody': 'Hãy là người đầu tiên chấm sao ẩn danh cho đồng đội để lập bảng xếp hạng của CLB.',
  'ratings.coldCta': 'Nhấn vào đây để chấm sao đồng đội',
  'ratings.budgetTitle': 'Ví sao của bạn',
  'ratings.budgetLeft': 'Còn {remaining} / {max} ★',
  'ratings.budgetHint': 'Ẩn danh 100% · Nhấn ★ để tặng (tối đa {maxPerPlayer}★) · Giữ ★ để biến thành mặt trời và nổ về 0',
  'ratings.overBudgetTitle': 'Vượt số sao vì nhóm bớt người',
  'ratings.overBudgetHint': 'Bạn đã tặng {spent} ★ (giới hạn mới: {max} ★). Hãy thu hồi ít nhất {over} ★ trước khi tặng thêm.',
  'ratings.totalStars': 'Tổng {count} ★',
  'ratings.yours': 'Bạn tặng: {count}/{max} ★',
  'ratings.youBadge': 'Bạn',
  'ratings.giveStar': 'Tặng 1 sao cho {name}',
  'ratings.takeStar': 'Thu hồi 1 sao từ {name}',
  'ratings.searchPlaceholder': 'Tìm trong {count} người chơi…',
  'ratings.searchLabel': 'Tìm người chơi',
  'ratings.noSearchMatch': 'Không tìm thấy người chơi "{query}".',
  'ratings.showAll': 'Hiện tất cả {count} người chơi',
  'ratings.guestTitle': 'Đăng nhập để chấm sao',
  'ratings.guestBody': 'Chỉ thành viên đã đăng nhập mới có ví sao để chấm điểm ẩn danh.',
  'ratings.switchTitle': 'Đánh giá người chơi',
  'ratings.switchExplain': 'Cho phép thành viên đã đăng nhập tặng sao ẩn danh để đánh giá người chơi và hiện bảng xếp hạng CLB.',
  'ratings.collapse': 'Thu gọn bảng xếp hạng',
  'ratings.expand': 'Mở rộng bảng xếp hạng',
  'ratings.leaderboardBar': 'Tóm tắt bảng xếp hạng',

  'nav.home': 'Trang chủ', // REVIEW
  'nav.book': 'Sổ chi tiêu', // REVIEW
  'nav.groups': 'Nhóm',
  'nav.activity': 'Hoạt động',
  'nav.add': 'Thêm giao dịch',
  'nav.label': 'Menu chính',

  'feedback.menu': 'Gửi góp ý',
  'feedback.title': 'Gửi góp ý',
  'feedback.hint': 'Ẩn danh — chúng mình không biết bạn là ai.',
  'feedback.bug': 'Lỗi',
  'feedback.idea': 'Ý tưởng',
  'feedback.other': 'Khác',
  'feedback.placeholder': 'Có gì chưa ổn, hay điều gì giúp CoinCrew tốt hơn?',
  'feedback.contactMe': 'Có thể liên hệ với tôi về việc này (sẽ chia sẻ tên của bạn)',
  'feedback.contactField': 'Tên hoặc Zalo của bạn',
  'feedback.send': 'Gửi',
  'feedback.thanks': 'Cảm ơn bạn — chúng mình đọc mọi góp ý.',
  'feedback.error': 'Chưa gửi được. Vui lòng thử lại.',
  'feedback.rateLimited': 'Bạn vừa gửi nhiều quá — thử lại sau nhé.',

  'epa.reported': '{n} người báo đã trả',
  'epa.progress': '{got}/{total} đã nhận',
  'epa.notReported': 'còn {n} người chưa trả',
  'epa.confirmAll': 'Đã nhận tất cả · {sum}',
  'epa.confirmed': 'Đã xác nhận {name} · {amount}',
  'epa.undo': 'Hoàn tác',
  'epa.received': 'Đã nhận {amount}',
  'epa.other': 'Số khác',
  'epa.notReceived': 'Chưa nhận được',
  'epa.friendOf': 'Bạn của {name}',
  'epa.nameOrFriend': '{name} (hoặc bạn của {name})',

  'claim.title': 'Tiếp tục với tên {name}',
  'claim.body': 'Không đăng nhập Google được trong Zalo. Hãy đăng nhập bằng Zalo để tiếp tục. Nếu {name} dùng Google, tài khoản Google của {name} sẽ được hỏi để duyệt.',
  'claim.zalo': 'Đăng nhập bằng Zalo',
  'claim.openBrowser': 'Mở bằng trình duyệt',
  'claim.browserSteps': 'Nhấn ⋯ → Mở bằng trình duyệt',
  'claim.zaloOff': 'Hiện chưa đăng nhập bằng Zalo được. Mở bằng trình duyệt để dùng Google.',
  'claim.waiting': 'Đang chờ {name} duyệt trên trình duyệt',
  'claim.nothingToPay': '{name} không cần trả gì cho khoản chi này.',
  'claim.taken': '{name} đã đăng nhập bằng một tài khoản Zalo khác',
  'claim.waitingWho': 'Bạn đã xin liên kết với tài khoản của {name}. Đang chờ duyệt trên trình duyệt.',
  'claim.paymentFlag': 'Do tài khoản Zalo đang chờ liên kết với {name} đánh dấu',

  'join.banner': 'Tài khoản Zalo ({name}) muốn liên kết với tài khoản của bạn',
  'join.title': 'Yêu cầu liên kết',
  'join.body': 'Tài khoản Zalo này sẽ thành một cách đăng nhập vào tài khoản của bạn.',
  'join.groupsMove': 'Các nhóm này sẽ chuyển sang tài khoản của bạn:',
  'join.collapse': 'Trong {group}, {zaloPersonName} và {yourPersonName} sẽ trở thành một người',
  'join.autoConfirm': 'Các khoản mà tài khoản này đã đánh dấu sẽ được tính là đã trả:',
  'join.autoConfirmRow': '{amount} cho {to} · {group}',
  'join.accept': 'Đồng ý',
  'join.decline': 'Từ chối',
  'join.accepted': 'Đã liên kết tài khoản Zalo',

  'theme.title': 'Màu giao diện',
  'theme.personalExplain': 'Màu của bạn ở mọi nơi ngoài nhóm. Trong nhóm, màu do quản trị viên chọn sẽ được ưu tiên.',
  'theme.groupTitle': 'Màu của nhóm',
  'theme.groupExplain': 'Mọi người trong nhóm, kể cả khách, đều thấy màu này.',
  'theme.useOwn': 'Theo màu riêng của mỗi người',
  'theme.useOwnShort': 'Theo từng người',
  'theme.name.jade': 'Ngọc bích',
  'theme.name.pink': 'Hồng',
  'theme.name.orchid': 'Lan tím',
  'theme.name.sky': 'Xanh trời',
  'theme.name.indigo': 'Chàm',

  'notifications.title': 'Thông báo', // REVIEW
  'notifications.emailSection': 'Qua email', // REVIEW
  'notifications.transactionCrud': 'Thay đổi giao dịch',
  'notifications.transactionCrudDesc': 'Nhận email khi có giao dịch được tạo, sửa hoặc xóa trong nhóm',
  'notifications.loanReminders': 'Nhắc khoản nợ & số dư',
  'notifications.loanRemindersDesc': 'Email nhắc định kỳ về các khoản nợ chưa trả',
  'notifications.monthlyNotice': 'Tổng kết hằng tháng',
  'notifications.monthlyNoticeDesc': 'Tổng kết chi tiêu và số dư của các nhóm khi hết tháng',
  'notifications.noEmailWarning': 'Bạn chưa liên kết email. Hãy liên kết tài khoản Google để nhận thông báo qua email.',
  'notifications.linkGoogleInZalo': 'Zalo chặn liên kết Google ở đây. Nhấn ⋯ rồi Mở bằng trình duyệt, sau đó liên kết Google trong menu tài khoản.', // REVIEW

  'push.sectionLabel': 'Trên điện thoại này', // REVIEW
  'push.sectionHint': 'Chỉ áp dụng cho điện thoại này.', // REVIEW
  'push.unsupported': 'Trình duyệt này không gửi được thông báo. Mở CoinCrew bằng Chrome hoặc Safari để bật.', // REVIEW
  'push.iosInstallTitle': 'Thêm vào màn hình chính trước', // REVIEW
  'push.iosInstallDesc': 'iPhone chỉ gửi thông báo khi mở CoinCrew từ màn hình chính', // REVIEW
  'push.enableTitle': 'Bật thông báo trên điện thoại này', // REVIEW
  'push.enableDesc': 'Buổi chơi, lời nhắc và khoản chi có bạn', // REVIEW
  'push.enableButton': 'Bật thông báo', // REVIEW
  'push.blockedTitle': 'Điện thoại đang chặn thông báo của CoinCrew', // REVIEW
  'push.blockedStep1': 'Mở Cài đặt của điện thoại', // REVIEW
  'push.blockedStep2': 'Chọn Thông báo → CoinCrew', // REVIEW
  'push.blockedStep3': 'Bật Cho phép thông báo, rồi quay lại đây', // REVIEW
  'push.newSession': 'Buổi chơi mới có tên bạn', // REVIEW
  'push.newSessionDesc': 'Khi admin thêm bạn vào buổi chơi', // REVIEW
  'push.reminder': 'Nhắc trước buổi chơi', // REVIEW
  'push.reminderDesc': '{lead} trước giờ bắt đầu', // REVIEW
  'push.leadLabel': 'Nhắc trước bao lâu', // REVIEW
  'push.lead15': '15 phút', // REVIEW
  'push.lead30': '30 phút', // REVIEW
  'push.lead60': '1 giờ', // REVIEW
  'push.lead120': '2 giờ', // REVIEW
  'push.expense': 'Thay đổi giao dịch', // REVIEW
  'push.expenseDesc': 'Khoản chi mới tính phần của bạn', // REVIEW
  'push.pill': 'Nhận thông báo trên điện thoại', // REVIEW
  'push.askTitle': 'Nhận thông báo trên điện thoại', // REVIEW
  'push.askNewSessionDesc': 'Khi admin lên lịch buổi chơi và thêm bạn vào danh sách', // REVIEW
  'push.askExpenseDesc': 'Khi có khoản chi mới tính phần của bạn', // REVIEW
  'push.notNow': 'Để sau', // REVIEW
  'push.enabled': 'Đã bật thông báo', // REVIEW

  'install.title': 'Thêm CoinCrew vào màn hình chính',
  'install.pill': 'Thêm CoinCrew vào màn hình chính',
  'install.menuRow': 'Thêm vào màn hình chính',
  'install.promptBody': 'Mở chỉ với một chạm, toàn màn hình, không có thanh trình duyệt.',
  'install.installNow': 'Cài ngay',
  'install.notNow': 'Để sau',
  'install.gotIt': 'Đã hiểu',
  'install.installed': 'Đã thêm vào màn hình chính',
  'install.androidStep1': 'Nhấn ⋮ ở góc trên trình duyệt',
  'install.androidStep2': 'Chọn "Thêm vào màn hình chính" hoặc "Cài đặt ứng dụng"',
  'install.iosStepMore': 'Nhấn ⋯ trên thanh Safari',
  'install.iosStepShare': 'Chọn Chia sẻ',
  'install.iosStepShareOld': 'Nhấn Chia sẻ ở thanh dưới',
  'install.iosStepAdd': 'Kéo xuống, chọn "Thêm vào MH chính"',
  'install.iosChromeStep1': 'Nhấn Chia sẻ trên thanh địa chỉ',
  'install.iosChromeStep2': 'Chọn "Thêm vào MH chính"',
  'install.iosOtherStep': 'Mở menu của trình duyệt, chọn Chia sẻ → "Thêm vào MH chính"',
  'install.iosSignInNote': 'Lần đầu mở từ màn hình chính, bạn cần đăng nhập lại một lần.',
  'install.inAppTitle': 'Mở bằng trình duyệt để cài',
  'install.inAppZalo': 'Không thể cài CoinCrew từ trong Zalo.',
  'install.inAppOther': 'Không thể cài CoinCrew từ trong ứng dụng này.',
  'install.inAppStep1': 'Nhấn ⋯ ở góc trên',
  'install.inAppStep2': 'Chọn "Mở bằng trình duyệt", rồi nhấn lại "Thêm vào màn hình chính"',
  'install.copyLink': 'Sao chép link',
  'install.desktopStep': 'Nhấn biểu tượng cài đặt trên thanh địa chỉ',

  // Yêu cầu thanh toán của nhóm và chia sẻ hóa đơn một khoản chi (issue #93).
  'request.button': 'Yêu cầu thanh toán',
  'request.copied': 'Đã sao chép tin nhắn. Dán vào tin nhắn hoặc nhóm chat nhé.',
  'request.textHead': 'Nhóm "{trip}", cần chuyển cho {creditor}:',
  'request.textFoot': 'Chọn tên mình để xem mã QR: {link}',
  'request.cardTitle': '{trip} · Yêu cầu thanh toán',
  'request.cardMeta': '{date} · Nhận: {name}',
  'request.cardAmount': 'CẦN CHUYỂN',
  'request.cardTotal': 'TỔNG',
  'request.cardHint': 'Mở link để có mã QR đúng số tiền của bạn',
  'card.name': 'TÊN',
  'bill.button': 'Chia sẻ hóa đơn & mã QR',
  'bill.cardMeta': '{date} · {trip} · Trả trước: {name}',
  'bill.cardAmount': 'PHẦN CHIA',
  'bill.cardTotal': 'TỔNG HÓA ĐƠN',
  'bill.payerTag': '(người trả)',
  'bill.hintEqual': 'Quét mã để chuyển {amount}',
  'bill.hintUneven': 'Mở link để có mã QR đúng phần của bạn',
  'bill.textEqual': '{description}: {total}, mỗi người {amount}.',
  'bill.textUneven': '{description}: {total}. {list}.',
  'bill.textFoot': 'Mã QR & chi tiết: {link}',
  'share.requestTitle': 'Yêu cầu thanh toán · {trip}',
  'share.billTitle': 'Hóa đơn · {trip}',
  'share.pcHint': 'Nhấp chuột phải vào ảnh để sao chép hoặc lưu, rồi dán vào tin nhắn hoặc nhóm chat.',
  'turnout.title': 'Khả năng đến thật', // REVIEW
  'turnout.estimate': 'khoảng {likely}/{total}', // REVIEW
  'turnout.counts': '{sure} chắc đến · {unsure} chưa chắc · {flaky} hay bùng', // REVIEW
  'turnout.seeWho': 'Xem ai ›', // REVIEW
  'turnout.back': 'Đã trở lại!', // REVIEW
  'turnout.presence': 'Hay đến', // REVIEW
  'turnout.reliability': 'Giữ lời', // REVIEW
  'turnout.guest': 'Dắt khách', // REVIEW
  'attendance.label.new': 'Mới', // REVIEW
  'attendance.label.regular': 'Hay đến', // REVIEW
  'attendance.label.rare': 'Ít đến', // REVIEW
  'attendance.label.flaky': 'Hay bùng', // REVIEW
  'attendance.label.topGuest': 'Dắt nhiều khách', // REVIEW
  'attendance.label.back': 'Trở lại', // REVIEW
  'awards.title': 'Giải thưởng sân cầu', // REVIEW
  'awards.entry': 'Giải thưởng sân cầu', // REVIEW
  'awards.empty': 'Chưa có buổi tập nào được tính điểm. Hoàn tất một buổi tập để mở bảng trao giải.', // REVIEW
  'awards.replay': 'Xem lại', // REVIEW
  'awards.save': 'Lưu ảnh', // REVIEW
  'awards.share': 'Chia sẻ', // REVIEW
  'awards.saved': 'Đã lưu ảnh', // REVIEW
  'awards.saveFailed': 'Chưa lưu được ảnh. Hãy thử lại.', // REVIEW
  'awards.shareFailed': 'Chưa chia sẻ được ảnh. Hãy thử lại.', // REVIEW
  'awards.footer': 'CoinCrew · Tiền Đâu', // REVIEW
  'awards.heading': 'Lễ trao giải chuyên cần', // REVIEW
  'awards.subheading': 'ĐỘI CẦU CỦA CHÚNG TA', // REVIEW
  'awards.subheadingDate': 'BUỔI TẬP · {date}', // REVIEW
  'awards.title.regular': 'Vua chuyên cần', // REVIEW
  'awards.title.back': 'Sự trở lại ngoạn mục', // REVIEW
  'awards.title.guest': 'Đại sứ kéo khách', // REVIEW
  'awards.title.noShow': 'Thánh bùng kèo', // REVIEW
  'awards.stat.regular': '{n} trận liền, chưa vắng buổi nào', // REVIEW
  'awards.stat.regular_one': '{n} trận liền, chưa vắng buổi nào', // REVIEW
  'awards.stat.regularPlayed': '{n} buổi đã chơi', // REVIEW
  'awards.stat.regularPlayed_one': '{n} buổi đã chơi', // REVIEW
  'awards.stat.back': 'Vắng {n} buổi, nay đã về sân', // REVIEW
  'awards.stat.back_one': 'Vắng {n} buổi, nay đã về sân', // REVIEW
  'awards.stat.guest': 'Dẫn {n} khách ra sân', // REVIEW
  'awards.stat.guest_one': 'Dẫn {n} khách ra sân', // REVIEW
  'awards.stat.noShow': 'Bùng kèo {n} trận liên tiếp', // REVIEW
  'awards.stat.noShow_one': 'Bùng kèo {n} trận', // REVIEW
  'awards.wanted.heading': 'TRUY NÃ', // REVIEW
  'awards.wanted.crime': 'Tội danh: bùng kèo {n} trận liên tiếp', // REVIEW
  'awards.wanted.crime_one': 'Tội danh: bùng kèo {n} trận', // REVIEW
  'awards.wanted.lastSeen': 'Lần cuối thấy ra sân: {date}', // REVIEW
  'awards.wanted.neverSeen': 'Lần cuối thấy ra sân: chưa rõ', // REVIEW
  'awards.wanted.reward': 'TIỀN THƯỞNG: 1 QUẢ CẦU', // REVIEW
  'awards.wanted.stamp': 'ĐÃ RA SÂN!', // REVIEW
  'awards.verse.heading': 'Ca dao sân cầu', // REVIEW
  'awards.verse.month': 'mùa giải này', // REVIEW
  'awards.verse.seal': 'Tiền Đâu', // REVIEW
  'awards.verse.tag.regular': 'vua chuyên cần', // REVIEW
  'awards.verse.tag.back': 'người cũ trở về', // REVIEW
  'awards.verse.tag.noShow': 'thánh bùng kèo', // REVIEW
  'awards.verse.regular.1': 'Mưa rơi gió thổi mặc trời,\n{name} vẫn ra sân chẳng rời trận nào.', // REVIEW
  'awards.verse.regular.2': 'Tuần nào sân sáng đèn lên,\nThấy {name} có mặt vững bền đầu tiên.', // REVIEW
  'awards.verse.regular.3': 'Đường xa nắng sớm mưa chiều,\n{name} mê cầu tới đủ điều chẳng sai.', // REVIEW
  'awards.verse.back.1': 'Bao lâu vắng bóng sân nhà,\nHôm nay {name} lại ghé qua sân này.', // REVIEW
  'awards.verse.back.2': 'Vợt treo góc tủ bấy lâu,\nNay {name} tái xuất đánh cầu cực hăng.', // REVIEW
  'awards.verse.back.3': 'Tưởng đâu giải nghệ mất rồi,\nAi ngờ {name} lại sánh đôi vào kèo.', // REVIEW
  'awards.verse.noShow.1': 'Hẹn hò ra sân đánh cầu,\nĐến giờ chẳng thấy {name} đâu bóng hình.', // REVIEW
  'awards.verse.noShow.2': 'Lên kèo chốt chắc như đinh,\nTới giờ sân sáng một mình {name} quên.', // REVIEW
  'awards.verse.noShow.3': 'Trên nhóm đăng ký rõ nhanh,\nSân chờ mỏi mắt {name} đành ngủ quên.', // REVIEW
  'awards.board.heading': 'BẢNG VÀNG SÂN CẦU', // REVIEW
  'awards.board.subheading': 'BẢNG PHONG ĐỘ', // REVIEW
  'awards.board.subheadingDate': 'SAU TRẬN {date}', // REVIEW
  'awards.board.joinStreak': 'CHUỖI RA SÂN', // REVIEW
  'awards.board.comeback': 'TRỞ LẠI SAU (BUỔI)', // REVIEW
  'awards.board.guests': 'KHÁCH DẪN THEO', // REVIEW
  'awards.board.noShowStreak': 'CHUỖI BÙNG KÈO', // REVIEW
  'awards.board.tickerRegular': '{name} GIỮ CHUỖI {n} TRẬN', // REVIEW
  'awards.board.tickerBack': '{name} ĐÃ TRỞ LẠI SÂN SAU {n} BUỔI', // REVIEW
  'awards.board.tickerBack_one': '{name} ĐÃ TRỞ LẠI SÂN SAU {n} BUỔI', // REVIEW
  'awards.board.tickerGuest': '{name} DẪN THEO {n} KHÁCH', // REVIEW
  'awards.board.tickerGuest_one': '{name} DẪN THEO {n} KHÁCH', // REVIEW
  'awards.board.tickerNoShow': '{name}: HẸN GẶP TRẬN TỚI NHÉ?', // REVIEW
  'awards.cardTitle.awards': 'Lễ trao giải', // REVIEW
  'awards.cardTitle.wanted': 'Truy nã', // REVIEW
  'awards.cardTitle.verse': 'Ca dao sân cầu', // REVIEW
  'awards.cardTitle.board': 'Bảng vàng sân cầu', // REVIEW
  'awards.story.prev': 'Thẻ trước', // REVIEW
  'awards.story.next': 'Thẻ tiếp theo', // REVIEW
  'awards.story.pause': 'Tạm dừng', // REVIEW
  'awards.story.resume': 'Tiếp tục', // REVIEW

  'wallets.title': 'Ví', // REVIEW
  'wallets.whereMoneyIs': 'Tiền đang ở đâu', // REVIEW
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
  'wallet.goalTitle': 'Mục tiêu tiết kiệm', // REVIEW
  'wallet.goalTarget': 'Đạt {amount} trước {date}', // REVIEW
  'wallet.goalReached': 'Đã đủ', // REVIEW
  'wallet.goalPerMonth': '≈ {amount}/tháng', // REVIEW
  'wallet.goalRemaining': 'Còn thiếu', // REVIEW
  'wallet.goalBill': 'Lãi phải trả {date}: {amount}', // REVIEW
  'wallet.goalBillCovered': 'Đã đủ cho kỳ này. Cứ giữ trong ví đến {date}.', // REVIEW
  'wallet.goalNoBill': 'Chưa có kỳ lãi sắp tới', // REVIEW
  'wallets.archived': 'Đã lưu trữ', // REVIEW
  'wallets.other': 'Khác', // REVIEW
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
  'wallet.beforeStart': 'Trước ngày bắt đầu ví', // REVIEW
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
  'walletForm.pickCurrency': 'Chọn tiền tệ', // REVIEW
  'walletForm.searchCurrency': 'Tìm mã hoặc tên tiền tệ...', // REVIEW
  'walletForm.popularCurrencies': 'Phổ biến', // REVIEW
  'walletForm.allCurrencies': 'Tất cả tiền tệ', // REVIEW
  'walletForm.noCurrencyMatch': 'Không tìm thấy tiền tệ phù hợp', // REVIEW
  'walletForm.pickIcon': 'Chọn biểu tượng', // REVIEW
  'walletForm.searchIcon': 'Tìm biểu tượng hoặc nhóm...', // REVIEW
  'walletForm.noIconMatch': 'Không tìm thấy biểu tượng phù hợp', // REVIEW
  'walletForm.iconTone': 'Màu nền biểu tượng', // REVIEW
  'walletForm.options': 'Tùy chọn', // REVIEW
  'walletForm.excludeFromReports': 'Không tính vào báo cáo tổng', // REVIEW
  'walletForm.excludeFromReportsHint': 'Bỏ qua giao dịch của ví này ở tổng quan và báo cáo', // REVIEW
  'walletForm.includeInReports': 'Tính giao dịch vào tổng quan và báo cáo',
  'walletForm.create': 'Tạo ví',
  'walletForm.save': 'Lưu', // REVIEW
  'walletForm.lockedHint': 'Không thể đổi loại ví và tiền tệ khi đã có giao dịch.', // REVIEW
  'addMenu.expense': 'Khoản chi', // REVIEW
  'addMenu.income': 'Khoản thu', // REVIEW
  'addMenu.transfer': 'Chuyển tiền', // REVIEW
  'addMenu.withPeople': 'Với người khác', // REVIEW
  'personalEntry.newTitle': 'Thêm giao dịch', // REVIEW
  'personalEntry.editTitle': 'Sửa giao dịch', // REVIEW
  'personalEntry.tabs': 'Loại giao dịch', // REVIEW
  'personalEntry.expense': 'Chi', // REVIEW
  'personalEntry.income': 'Thu', // REVIEW
  'personalEntry.loanDebt': 'Vay/Nợ', // REVIEW
  'personalEntry.transfer': 'Chuyển tiền', // REVIEW
  'personalEntry.transferTab': 'Chuyển',
  'personalEntry.recentCategories': 'Gần đây',
  'personalEntry.recentCategoriesTap': 'Danh mục gần đây · chạm để chọn', // REVIEW
  'personalEntry.allCategories': 'Tất cả', // REVIEW
  'personalEntry.transferToWallet': 'Chuyển sang ví', // REVIEW
  'personalEntry.transferFromWallet': 'Nhận từ ví', // REVIEW
  'personalEntry.wallet': 'Ví', // REVIEW
  'personalEntry.fromWallet': 'Từ ví', // REVIEW
  'personalEntry.toWallet': 'Đến ví', // REVIEW
  'personalEntry.pickWallet': 'Chọn ví', // REVIEW
  'personalEntry.amountSent': 'Số gửi', // REVIEW
  'personalEntry.amountReceived': 'Số nhận được', // REVIEW
  'personalEntry.date': 'Ngày', // REVIEW
  'personalEntry.note': 'Ghi chú', // REVIEW
  'personalEntry.notePlaceholder': 'Thêm ghi chú', // REVIEW
  'personalEntry.time': 'Giờ', // REVIEW
  'personalEntry.tags': 'Thẻ', // REVIEW
  'personalEntry.tagsPlaceholder': 'Thêm thẻ...', // REVIEW
  'personalEntry.removeTag': 'Xóa thẻ {name}', // REVIEW
  'personalEntry.excludeFromReports': 'Không tính vào báo cáo', // REVIEW
  'personalEntry.excludeFromReportsHint': 'Ngân sách cũng bỏ qua khoản này',
  'personalEntry.moreCategories': 'Tất cả',
  'personalEntry.pickCategory': 'Tất cả danh mục', // REVIEW
  'personalEntry.pickCategoryError': 'Hãy chọn một danh mục.', // REVIEW
  'personalEntry.categoryLine': 'Danh mục', // REVIEW
  'personalEntry.amountReceivedError': 'Hãy nhập số tiền nhận được.', // REVIEW
  'personalEntry.differentWalletsError': 'Hãy chọn hai ví khác nhau.', // REVIEW
  'personalEntry.enterAmountReceived': 'Nhập số nhận được', // REVIEW
  'personalEntry.enterAmountSent': 'Nhập số gửi', // REVIEW
  'personalEntry.chooseDifferentWallets': 'Chọn hai ví khác nhau', // REVIEW
  'personalEntry.save': 'Lưu', // REVIEW
  'personalEntry.saveSummary': 'Lưu {amount} · {what}', // REVIEW
  'personalEntry.deleteDigit': 'Xóa', // REVIEW
  'personalEntry.hideKeypad': 'Ẩn bàn phím', // REVIEW
  'personalEntry.amountLabel': 'Số tiền: {amount}', // REVIEW
  'personalEntry.amountNotEntered': 'chưa nhập', // REVIEW
  'personalEntry.amountBoxLabel': 'Số tiền', // REVIEW
  'personalEntry.saved': 'Đã lưu', // REVIEW
  'personalEntry.notFound': 'Không tìm thấy giao dịch', // REVIEW
  'personalEntry.archivedWalletNotice': 'Ví này đã lưu trữ. Khôi phục ví để sửa giao dịch.', // REVIEW
  'personalEntry.noWalletTitle': 'Tạo ví trước', // REVIEW
  'personalEntry.goToWallets': 'Đến trang ví', // REVIEW
  'personalEntry.smallAmountTitle': 'Số tiền này đúng chưa?', // REVIEW
  'personalEntry.smallAmountBody': 'Bạn đang lưu {amount}.', // REVIEW
  'personalEntry.smallAmountMultiply': 'Lưu {amount}', // REVIEW
  'personalEntry.smallAmountKeep': 'Lưu {amount}', // REVIEW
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
  'personalEntry.buyAsset': 'Mua tài sản', // REVIEW
  'personalEntry.sellAsset': 'Bán tài sản', // REVIEW
  'personalEntry.buyTab': 'Mua', // REVIEW
  'personalEntry.sellTab': 'Bán', // REVIEW
  'personalEntry.feePill': 'Phí', // REVIEW
  'personalEntry.dividendPill': 'Cổ tức', // REVIEW
  'personalEntry.asset': 'Tài sản', // REVIEW
  'personalEntry.pickAsset': 'Chọn tài sản', // REVIEW
  'personalEntry.quantity': 'Số lượng', // REVIEW
  'personalEntry.heldQuantity': 'Đang có: {qty} {unit}', // REVIEW
  'personalEntry.oversellError': 'Chỉ còn {qty} {unit}', // REVIEW
  'personalEntry.savedBuy': 'Đã mua {qty} {asset}', // REVIEW
  'personalEntry.savedSell': 'Đã bán {qty} {asset}', // REVIEW
  'personalEntry.addAsset': 'Thêm tài sản', // REVIEW
  'personalEntry.searchAssets': 'Tìm tài sản...', // REVIEW
  'personalEntry.noAssets': 'Chưa có tài sản nào', // REVIEW
  'personalEntry.chooseAsset': 'Chọn tài sản', // REVIEW
  'personalEntry.enterQuantity': 'Nhập số lượng', // REVIEW
  'personalEntry.fixQuantity': 'Sửa số lượng để lưu', // REVIEW
  'personalEntry.paidFrom': 'Trả từ', // REVIEW
  'personalEntry.moneyGoesTo': 'Tiền về', // REVIEW
  'personalEntry.cashInWallet': 'Tiền trong ví {wallet}', // REVIEW
  'personalEntry.cashLeft': 'còn {amount}', // REVIEW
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
  'personalEntry.amountInvalid': 'Kiểm tra lại số tiền',
  'transactions.title': 'Giao dịch', // REVIEW
  'transactions.recentTitle': 'Giao dịch gần đây', // REVIEW
  'transactions.allLink': 'Tất cả', // REVIEW
  'transactions.byDay': 'Theo ngày', // REVIEW
  'transactions.byCategory': 'Theo danh mục', // REVIEW
  'transactions.switchToCategory': 'Đang xem theo ngày. Nhấn để xem theo danh mục', // REVIEW
  'transactions.switchToDay': 'Đang xem theo danh mục. Nhấn để xem theo ngày', // REVIEW
  'transactions.beforeStartDivider': 'Trước ngày bắt đầu {wallet} ({date}) · không tính vào số dư', // REVIEW
  'transactions.spendingNetLabel': 'Chi tiêu', // REVIEW
  'transactions.netLabel': 'Thu chi', // REVIEW
  'transactions.backToThisMonth': 'Về tháng này', // REVIEW
  'transactions.addEntry': 'Thêm giao dịch', // REVIEW
  'transactions.withPeople': 'Với {names}', // REVIEW
  'transactions.yourShare': 'phần của bạn', // REVIEW
  'transactions.filters': 'Bộ lọc', // REVIEW
  'transactions.filterTitle': 'Lọc giao dịch', // REVIEW
  'transactions.searchLabel': 'Tìm kiếm', // REVIEW
  'transactions.searchPlaceholder': 'Tìm theo ghi chú hoặc #thẻ', // REVIEW
  'transactions.searchSubmit': 'Tìm', // REVIEW
  'transactions.clearSearch': 'Xóa nội dung tìm', // REVIEW
  'transactions.advancedFilters': 'Bộ lọc nâng cao', // REVIEW
  'transactions.noTagMatch': 'Không có thẻ nào khớp', // REVIEW
  'transactions.categoryLabel': 'Danh mục', // REVIEW
  'transactions.clearAll': 'Xóa tất cả', // REVIEW
  'transactions.allTime': 'Mọi lúc', // REVIEW
  'transactions.clearRange': 'Bỏ khoảng thời gian', // REVIEW
  'transactions.whenTitle': 'Chọn thời gian', // REVIEW
  'transactions.quickThisWeek': 'Tuần này', // REVIEW
  'transactions.quickLastWeek': 'Tuần trước', // REVIEW
  'transactions.quickThisMonth': 'Tháng này', // REVIEW
  'transactions.quickLastMonth': 'Tháng trước', // REVIEW
  'transactions.quickLast30': '30 ngày qua', // REVIEW
  'transactions.customRange': 'Tùy chọn', // REVIEW
  'transactions.rangeFromAfterTo': 'Ngày bắt đầu phải trước ngày kết thúc', // REVIEW
  'transactions.rangeTooLong': 'Chọn tối đa 1 năm', // REVIEW
  'transactions.loadingHistory': 'Đang tải toàn bộ lịch sử để tìm…', // REVIEW
  'transactions.backToFilters': 'Quay lại bộ lọc', // REVIEW
  'transactions.loadMore': 'Xem thêm', // REVIEW
  'transactions.typeAll': 'Tất cả', // REVIEW
  'transactions.typeTrade': 'Mua / bán', // REVIEW
  'transactions.typePerson': 'Với người khác', // REVIEW
  'transactions.allWallets': 'Tất cả ví', // REVIEW
  'transactions.allCategories': 'Tất cả danh mục', // REVIEW
  'transactions.allAssets': 'Tất cả tài sản', // REVIEW
  'transactions.allTags': 'Tất cả thẻ', // REVIEW
  'transactions.fromDate': 'Từ ngày', // REVIEW
  'transactions.toDate': 'Đến ngày', // REVIEW
  'transactions.applyFilters': 'Áp dụng', // REVIEW
  'transactions.resetFilters': 'Đặt lại', // REVIEW
  'transactions.clearFilters': 'Xóa bộ lọc', // REVIEW
  'transactions.noMatch': 'Không có giao dịch nào khớp bộ lọc.', // REVIEW
  'transactions.emptyTitle': 'Chưa có giao dịch nào', // REVIEW
  'transactions.emptyBody': 'Ghi chép khoản chi, thu hoặc chuyển tiền để theo dõi.', // REVIEW
  'transactions.loadOlder': 'Xem tháng trước', // REVIEW
  'transactions.backToTop': 'Lên đầu trang', // REVIEW
  'transactions.otherCategory': 'Khác', // REVIEW
  'transactions.prevMonth': 'Tháng trước', // REVIEW
  'transactions.nextMonth': 'Tháng sau', // REVIEW
  'transactions.monthLabel': 'Tháng {month}, {year}', // REVIEW
  'transactions.detailTitle': 'Chi tiết giao dịch', // REVIEW
  'transactions.edit': 'Sửa', // REVIEW
  'transactions.delete': 'Xóa', // REVIEW
  'transactions.deleteConfirmTitle': 'Xóa giao dịch?', // REVIEW
  'transactions.deleteConfirmBody': 'Giao dịch này sẽ bị xóa. Bạn có thể hoàn tác trong 5 giây.', // REVIEW
  'transactions.deleteTransferBody': 'Cả hai bên của giao dịch chuyển tiền sẽ bị xóa. Bạn có thể hoàn tác trong 5 giây.', // REVIEW
  'transactions.deleted': 'Đã xóa', // REVIEW
  'transactions.removeFilter': 'Xóa bộ lọc {label}', // REVIEW
  'transactions.directionTo': '→ {wallet}', // REVIEW
  'transactions.directionFrom': '← {wallet}', // REVIEW
  'transactions.buyAssetTitle': 'Mua {asset}', // REVIEW
  'transactions.sellAssetTitle': 'Bán {asset}', // REVIEW
  'transactions.pricePerUnit': 'Giá mỗi {unit}', // REVIEW
  'transactions.transfersAndSettleUp': 'Chuyển khoản & Trả nợ', // REVIEW

  'groupRow.yourShare': 'phần của bạn', // REVIEW
  'groupRow.youPaid': 'Bạn trả {total} · {rest} mọi người nợ bạn', // REVIEW
  'groupRow.youPaidShort': 'Trả trước {total}', // REVIEW
  'groupRow.paidBy': '{name} trả', // REVIEW
  'groupRow.fund': 'Vào quỹ nhóm', // REVIEW
  'groupRow.payment': 'Thanh toán', // REVIEW
  'groupRow.paymentInMeta': 'Hoàn tiền nhóm', // REVIEW
  'groupRow.paymentOutMeta': 'Trả nợ nhóm', // REVIEW
  'groupRow.paymentTo': 'Bạn trả {name}', // REVIEW
  'groupRow.paymentFrom': '{name} trả bạn', // REVIEW
  'groupRow.notInSpending': 'Không tính chi tiêu', // REVIEW
  'groupRow.notInIncome': 'Không tính thu nhập', // REVIEW
  'groupRow.notFromWallet': 'Chưa trừ ví', // REVIEW
  'groupRow.paymentWalletOut': 'Trừ {amount} khỏi ví {wallet}', // REVIEW
  'groupRow.paymentWalletIn': 'Cộng {amount} vào ví {wallet}', // REVIEW
  'groupRow.paymentNotCountedNote': 'Không tính thêm vào chi tiêu (đã tính ở khoản chi gốc).', // REVIEW
  'groupRow.paymentNotCountedInNote': 'Không tính thêm vào thu nhập (hoàn lại khoản bạn đã trả hộ).', // REVIEW
  'groupRow.pending': 'Chờ duyệt · chưa tính', // REVIEW
  'groupRow.pendingShort': 'Chưa tính', // REVIEW
  'groupRow.openInGroup': 'Xem trong nhóm', // REVIEW
  'groupRow.sheetTitle': 'Khoản từ nhóm', // REVIEW
  'groupRow.editInGroup': 'Số tiền và người chia chỉ sửa được trong nhóm.', // REVIEW
  'groupRow.deleteConfirmBody': 'Khoản chi này sẽ bị xóa ngay và không thể hoàn tác.', // REVIEW
  'filters.group': 'Nhóm', // REVIEW
  'filters.showGroupRows': 'Hiện khoản từ nhóm', // REVIEW
  'filters.hidingGroupRows': 'Đã ẩn khoản từ nhóm', // REVIEW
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
  'categories.hiddenBadge': 'Đã ẩn', // REVIEW
  'categories.add': 'Thêm danh mục', // REVIEW
  'categories.edit': 'Sửa', // REVIEW
  'categories.hide': 'Ẩn', // REVIEW
  'categories.show': 'Hiện', // REVIEW
  'categories.delete': 'Xóa', // REVIEW
  'categories.newTitle': 'Thêm danh mục', // REVIEW
  'categories.editTitle': 'Sửa danh mục', // REVIEW
  'categories.name': 'Tên danh mục', // REVIEW
  'categories.icon': 'Biểu tượng', // REVIEW
  'categories.pickIcon': 'Chọn biểu tượng', // REVIEW
  'categories.iconSearch': 'Tìm biểu tượng...', // REVIEW
  'categories.noIconResults': 'Không tìm thấy biểu tượng phù hợp.', // REVIEW
  'categories.parent': 'Danh mục cha', // REVIEW
  'categories.pickParent': 'Chọn danh mục cha', // REVIEW
  'categories.noParent': 'Không có (danh mục chính)', // REVIEW
  'categories.parentLockedHasChildren': 'Đang có {count} danh mục con — chuyển các danh mục con trước để đổi danh mục cha.', // REVIEW
  'categories.parentNoOtherParents': 'Chưa có danh mục chính nào khác để chuyển vào.', // REVIEW
  'categories.visibilityShiftNote': 'Lưu xong sẽ đổi mặc định hiển thị ở: {wallets}. Bạn vẫn chỉnh riêng được ở “Hiện ở ví”.', // REVIEW
  'categories.visibilityShiftShow': 'hiện ở {wallet}', // REVIEW
  'categories.visibilityShiftHide': 'ẩn ở {wallet}', // REVIEW
  'categories.movedToParentToast': 'Đã chuyển “{name}” sang “{parent}”', // REVIEW
  'categories.promotedToast': 'Đã đưa “{name}” lên làm danh mục chính', // REVIEW
  'categories.save': 'Lưu', // REVIEW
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
  'loanDebt.withWho': 'Với ai', // REVIEW
  'loanDebt.choosePeople': 'Chọn người', // REVIEW
  'loanDebt.splitDifferently': 'Chia khác', // REVIEW
  'loanDebt.splitSummaryCount': '{mode} · {n} người', // REVIEW
  'loanDebt.enterAmount': 'Nhập số tiền', // REVIEW
  'loanDebt.chooseOnePerson': 'Chọn ít nhất một người', // REVIEW
  'loanDebt.splitMismatch': 'Cách chia chưa khớp với số tiền', // REVIEW
  'loanDebt.enterNote': 'Nhập ghi chú', // REVIEW
  'split.word.equal': 'Đều', // REVIEW
  'split.word.amounts': 'Số tiền', // REVIEW
  'split.word.percent': '%', // REVIEW
  'split.word.shares': 'Phần', // REVIEW
  'split.word.adjust': 'Cộng/trừ', // REVIEW
  'entryDate.today': 'Hôm nay', // REVIEW
  'entryDate.yesterday': 'Hôm qua', // REVIEW
  'entryDate.chipPick': 'Chọn ngày', // REVIEW
  'entryDate.changeTime': 'Đổi giờ', // REVIEW
  'entryDate.rowLabel': 'Ngày: {value}', // REVIEW
  'entryDate.withTime': '{day} · {time}', // REVIEW
  'entryDate.rowAria': '{day}, {time}', // REVIEW
  'entryDate.dayFormat': '{weekday}, {day}/{month}', // REVIEW
  'entryDate.dayFormatYear': '{weekday}, {day}/{month}/{year}', // REVIEW
  'entryDate.wd.0': 'Chủ Nhật', // REVIEW
  'entryDate.wd.1': 'Thứ Hai', // REVIEW
  'entryDate.wd.2': 'Thứ Ba', // REVIEW
  'entryDate.wd.3': 'Thứ Tư', // REVIEW
  'entryDate.wd.4': 'Thứ Năm', // REVIEW
  'entryDate.wd.5': 'Thứ Sáu', // REVIEW
  'entryDate.wd.6': 'Thứ Bảy', // REVIEW
  'entryDate.mon.0': '1', // REVIEW
  'entryDate.mon.1': '2', // REVIEW
  'entryDate.mon.2': '3', // REVIEW
  'entryDate.mon.3': '4', // REVIEW
  'entryDate.mon.4': '5', // REVIEW
  'entryDate.mon.5': '6', // REVIEW
  'entryDate.mon.6': '7', // REVIEW
  'entryDate.mon.7': '8', // REVIEW
  'entryDate.mon.8': '9', // REVIEW
  'entryDate.mon.9': '10', // REVIEW
  'entryDate.mon.10': '11', // REVIEW
  'entryDate.mon.11': '12', // REVIEW
  'assets.title': 'Tài sản', // REVIEW
  'assets.add': 'Thêm tài sản', // REVIEW
  'assets.newTitle': 'Thêm tài sản', // REVIEW
  'assets.editTitle': 'Sửa tài sản', // REVIEW
  'assets.name': 'Tên', // REVIEW
  'assets.unit': 'Đơn vị', // REVIEW
  'assets.group': 'Nhóm', // REVIEW
  'assets.otherGroup': 'Nhóm khác', // REVIEW
  'assets.otherGroupPlaceholder': 'Nhập tên nhóm', // REVIEW
  'assets.decimals': 'Số chữ số thập phân', // REVIEW
  'assets.decimalsDecrease': 'Giảm số chữ số thập phân', // REVIEW
  'assets.decimalsIncrease': 'Tăng số chữ số thập phân', // REVIEW
  'assets.decimalsLocked': 'Đã có giao dịch, không đổi được bước nhỏ nhất', // REVIEW
  'assets.icon': 'Biểu tượng', // REVIEW
  'assets.iconPick': 'Chọn biểu tượng', // REVIEW
  'assets.iconLetters': 'Chữ cái', // REVIEW
  'assets.iconSearch': 'Tìm biểu tượng', // REVIEW
  'assets.unitHelp': 'Số (vd 0,0001) là bước lẻ nhỏ nhất; chữ (vd chỉ) là tên đơn vị, lẻ đến 2 số thập phân', // REVIEW
  'assets.unitStepError': 'Nhập bước nhỏ nhất như 1, 0,1, 0,01…', // REVIEW
  'assets.unitRequired': 'Nhập đơn vị', // REVIEW
  'assets.duplicateName': 'Đã có tài sản tên này', // REVIEW
  'assets.save': 'Lưu', // REVIEW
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
  'assets.stepLot': 'lẻ đến {step}', // REVIEW
  'wallet.holdingAvgPrice': '~{price}/{unit}', // REVIEW
  'wallet.holdingsTotal': 'Tổng vốn · {count} tài sản', // REVIEW
  'wallet.holdingsTotalWithCash': 'Tổng · {count} tài sản + tiền mặt', // REVIEW
  'wallet.cashRow': 'Tiền mặt', // REVIEW
  'wallet.balanceLabel': 'Số dư', // REVIEW
  'wallet.totalInclAssets': 'Tổng gồm tài sản', // REVIEW
  'entry.shareWith': 'Chia với ai? (không bắt buộc)', // REVIEW
  'entry.lentToYouBy': 'Ai cho bạn vay? (không bắt buộc)',
  'entry.choAi': 'Cho ai', // REVIEW
  'entry.fromWho': 'Từ ai', // REVIEW
  'entry.required': 'bắt buộc', // REVIEW
  'entry.partOfThis': 'Tôi cũng chia phần',
  'entry.partOfThisHintOn': 'Bạn trả phần của mình',
  'entry.partOfThisHintOff': 'Tắt: họ nợ bạn toàn bộ (cho vay)',
  'entry.lentSubline': 'Cho vay · không tính vào chi tiêu',
  'entry.borrowedSubline': 'Đi vay',
  'entry.loanCategoryNote': 'Khoản vay không tính vào chi tiêu',
  'entry.whatFor': 'Cho việc gì',
  'entry.noteRequiredPlaceholder': 'Ví dụ: Cà phê',
  'entry.noteRequiredReason': 'Bắt buộc khi chia, để {name} biết khoản này là gì',
  'entry.loanNoteRequiredReason': 'Để {name} biết khoản vay này là gì',
  'entry.splitNoteThey': 'mọi người',
  'entry.splitNoteGroup': 'cả nhóm',
  'entry.yourGroups': 'Nhóm của bạn',
  'entry.groupMembersWithYou': 'Ai tham gia · {n}/{total} gồm bạn',
  'entry.groupMembers': 'Ai tham gia · {n}/{total}',
  'entry.groupSelectAll': 'Chọn hết',
  'entry.groupClearAll': 'Bỏ chọn hết',
  'entry.groupSummaryEveryone': '{group} · cả nhóm ({n})',
  'entry.groupSummaryCount': '{group} · {n}/{total}',
  'entry.groupSummaryShared': 'Phần bạn {mine} · họ nợ bạn {owed}',
  'entry.groupSummaryLoan': 'Họ nợ bạn toàn bộ {amount}',
  'entry.saveGroup': 'Thêm {amount} vào {group}',
  'entry.groupSavedPending': 'Đã gửi vào {group} chờ duyệt',
  'entry.groupLoadingReason': 'Đang tải thành viên nhóm…',
  'entry.groupUnavailableReason': 'Không tải được nhóm này',
  'entry.groupLoadFailedRetry': 'Không tải được nhóm · chạm để thử lại',
  'entry.groupPickSomeoneReason': 'Chọn ít nhất một người trong nhóm',
  'entry.saveLent': 'Lưu · Cho {name} vay {amount}',
  'entry.saveBorrowed': 'Lưu · Vay {name} {amount}',
  'entry.me': 'Bạn', // REVIEW
  'entry.paidBy': 'Người trả',
  'entry.whoPaid': 'Ai trả?',
  'entry.partOfThisHintPaidBy': 'Bật: {name} trả nên bạn có phần',
  'entry.saveOwe': 'Lưu · Bạn nợ {name} {amount}',
  'entry.notFromWallet': 'Không trừ ví',
  'entry.notInWallet': 'Không ghi vào ví', // REVIEW
  'entry.notInWalletHint': 'Cho khoản bạn ghi cách khác, như giao dịch thẻ', // REVIEW
  'entry.walletLinkFailed': 'Đã lưu vào nhóm nhưng chưa ghi vào ví. Mở từ Sổ chi tiêu để thử lại.', // REVIEW
  'entry.groupSummaryOwe': '{name} trả · phần bạn {mine}',
  'entry.flip': 'Đổi người trả', // REVIEW
  'entry.noteSuggestUsual': 'Hay dùng', // REVIEW
  'entry.noteSuggestUsualCategory': 'Hay dùng với {name}', // REVIEW
  'entry.noteSuggestUsualGroup': 'Hay dùng trong {name}', // REVIEW
  'entry.noteSuggestMatch': 'Khớp với “{q}”', // REVIEW
  'entry.noteUses': '{n} lần · {category}', // REVIEW
  'entry.noteUsesOnly': '{n} lần', // REVIEW
  'entry.categoryFromNote': 'theo ghi chú', // REVIEW
  'entry.groupNoteRequired': 'Thêm “Cho việc gì” để lưu vào nhóm', // REVIEW
  'entry.categoryGuessTag': 'đoán', // REVIEW
  'entry.heldDatePill': 'Ghi cho {date}', // REVIEW
  'entry.heldDateClear': 'Về hôm nay', // REVIEW
  'entry.heldDateTag': 'giữ đến khi mở lại app', // REVIEW
  'entry.savedOnDay': '{message} · {day}', // REVIEW
  'entry.groupRow': 'Nhóm', // REVIEW
  'outcome.myShare': 'Phần bạn {amount}', // REVIEW
  'outcome.owesMe': '{name} nợ bạn {amount}', // REVIEW
  'outcome.eachOwesMe': '{names} mỗi người nợ bạn {amount}', // REVIEW
  'outcome.iOwe': 'Bạn nợ {name} {amount}', // REVIEW
  'outcome.paidBy': '{name} trả', // REVIEW
  'loanDebt.withWhoQ': 'Với ai?', // REVIEW
  'visibility.walletSheetTitle': 'Hiện trong ví này', // REVIEW
  'visibility.categories': 'Danh mục', // REVIEW
  'visibility.expense': 'Chi', // REVIEW
  'visibility.income': 'Thu', // REVIEW
  'visibility.assets': 'Tài sản', // REVIEW
  'visibility.itemRowLabel': 'Hiện ở ví', // REVIEW
  'visibility.allWallets': 'Tất cả ví', // REVIEW
  'visibility.onlyWallet': 'Chỉ {wallet}', // REVIEW
  'visibility.nWallets': '{n} ví', // REVIEW
  'visibility.noWallets': 'Không ví nào', // REVIEW
  'visibility.saveFailed': 'Chưa lưu được thay đổi. Hãy thử lại.', // REVIEW
  'visibility.expand': 'Mở rộng {name}', // REVIEW
  'visibility.collapse': 'Thu gọn {name}', // REVIEW
  'visibility.save': 'Lưu', // REVIEW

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
  'reports.spent': 'Đã chi', // REVIEW
  'reports.income': 'Đã thu', // REVIEW
  'reports.net': 'Chênh lệch', // REVIEW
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
  'reports.legendIncome': 'Thu', // REVIEW
  'reports.legendExpense': 'Chi', // REVIEW
  'reports.legendAvgIncome': 'Thu thường ({count} kỳ trước)', // REVIEW
  'reports.legendAvgExpense': 'Chi thường ({count} kỳ trước)', // REVIEW
  'reports.healthChartSummary': 'Biểu đồ cộng dồn: đã chi {spent}, đã thu {income} trong kỳ.', // REVIEW
  'reports.categoryTitle': 'Theo danh mục', // REVIEW
  'reports.tabExpense': 'Chi tiêu', // REVIEW
  'reports.tabIncome': 'Thu nhập', // REVIEW
  'reports.noExpenseCategory': 'Chưa có chi tiêu trong kỳ', // REVIEW
  'reports.noIncomeCategory': 'Chưa có thu nhập trong kỳ', // REVIEW
  'reports.generalParentBucket': '{name} (chung)', // REVIEW
  'reports.uncategorized': 'Chưa phân loại', // REVIEW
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

  'sharedExpense.titleLabel': 'Tiêu đề', // REVIEW
  'sharedExpense.titlePlaceholder': 'VD: Ăn tối quán nướng', // REVIEW
  'sharedExpense.titleRequired': 'Nhập tiêu đề', // REVIEW
  'sharedExpense.pickCategory': 'Chọn danh mục', // REVIEW
  'sharedExpense.clearCategory': 'Bỏ chọn', // REVIEW
  'sharedExpense.searchCategory': 'Tìm danh mục…', // REVIEW
  'sharedExpense.payer': 'Người trả', // REVIEW
  'sharedExpense.note': 'Nội dung', // REVIEW
  'sharedExpense.notePlaceholder': 'Ghi chú thêm (không bắt buộc)', // REVIEW
  'categories.builtIn': 'Có sẵn', // REVIEW
  'categories.hiddenSection': 'Đã ẩn', // REVIEW
  'categories.mergeInto': 'Gộp vào…', // REVIEW
  'categories.mergeTitle': 'Gộp “{name}” vào…', // REVIEW
  'categories.mergeEmpty': 'Chưa có danh mục cố định nào.', // REVIEW
  'categories.mergeSearchPlaceholder': 'Tìm danh mục…', // REVIEW
  'categories.mergeNoResults': 'Không tìm thấy danh mục phù hợp.', // REVIEW
  'categories.mergeConfirmTitle': 'Gộp danh mục?', // REVIEW
  'categories.mergeConfirmBody': 'Gộp “{from}” vào “{to}”? Các giao dịch sẽ chuyển sang “{to}”.', // REVIEW
  'categories.mergeConfirmAction': 'Gộp', // REVIEW
  'categories.hiddenToast': 'Đã ẩn “{name}”', // REVIEW
  'categories.shownToast': 'Đã hiện “{name}”', // REVIEW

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
  'budgets.left': 'còn lại', // REVIEW
  'budgets.overLabel': 'vượt mức', // REVIEW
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
  'budgets.formCurrency': 'Tiền tệ', // REVIEW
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
  'budgets.viewBudget': 'Xem ngân sách', // REVIEW
  'budgets.setForCategory': 'Đặt ngân sách cho {name}', // REVIEW
  'budgets.setForCategoryWithLastMonth': 'Đặt ngân sách cho {name} · tháng trước {amount}', // REVIEW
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
  'events.bookIdle': 'Sự kiện', // REVIEW
  'events.bookIdleHint': 'Tự gắn thẻ chi tiêu cho chuyến đi, dự án', // REVIEW
  'events.bookOn': '{name} đang diễn ra', // REVIEW
  'events.bookOnMany': '{n} sự kiện đang diễn ra', // REVIEW
  'events.bookUpcoming': 'Sắp tới: {name}', // REVIEW
  'events.bookDayOf': 'ngày {day}/{of}', // REVIEW
  'events.bookDayOpen': 'ngày {day}', // REVIEW
  'events.bookDaysLeft': 'còn {n} ngày', // REVIEW
  'events.bookLeadSpent': 'Đã chi trước {amount}', // REVIEW
  'events.listTitle': 'Sự kiện', // REVIEW
  'events.listEmpty': 'Chưa có sự kiện nào. Tạo một sự kiện cho chuyến đi tới.', // REVIEW
  'events.sectionOn': 'Đang diễn ra', // REVIEW
  'events.sectionUpcoming': 'Sắp tới', // REVIEW
  'events.sectionDone': 'Đã xong', // REVIEW
  'events.newEvent': 'Sự kiện mới', // REVIEW
  'events.nameLabel': 'Tên sự kiện', // REVIEW
  'events.startLabel': 'Bắt đầu', // REVIEW
  'events.endLabel': 'Kết thúc', // REVIEW
  'events.noEndDate': 'Đến khi bạn dừng', // REVIEW
  'events.stoppedEndHint': 'Đã dừng · bấm Tiếp tục để đổi ngày kết thúc', // REVIEW
  'events.openRange': 'Từ {date} · chưa có ngày kết thúc', // REVIEW
  'events.pickedDate': '{weekday}, {day}/{month}/{year}', // REVIEW
  'events.wd.0': 'CN', // REVIEW
  'events.wd.1': 'T2', // REVIEW
  'events.wd.2': 'T3', // REVIEW
  'events.wd.3': 'T4', // REVIEW
  'events.wd.4': 'T5', // REVIEW
  'events.wd.5': 'T6', // REVIEW
  'events.wd.6': 'T7', // REVIEW
  'events.clearDate': 'Bỏ ngày', // REVIEW
  'events.limitNeedsEnd': 'Đặt ngày kết thúc để đặt hạn mức', // REVIEW
  'events.clearEndConfirm': 'Bỏ ngày kết thúc sẽ xóa hạn mức. Tiếp tục?', // REVIEW
  'events.countsFromLine': 'Tính cả chi tiêu trước sự kiện từ {date}', // REVIEW
  'events.groupsLabel': 'Cùng nhóm', // REVIEW
  'events.groupsHint': 'Bỏ trống nếu chỉ riêng bạn', // REVIEW
  'events.removeGroup': 'Bỏ {name}', // REVIEW
  'events.leftGroup': 'Nhóm đã rời', // REVIEW
  'events.limitLabel': 'Hạn mức (tùy chọn)', // REVIEW
  'events.save': 'Lưu sự kiện', // REVIEW
  'events.nameNeeded': 'Đặt tên để lưu', // REVIEW
  'events.stop': 'Dừng', // REVIEW
  'events.stopTitle': 'Dừng {name}?', // REVIEW
  'events.stopConfirm': 'Khoản chi mới sẽ không còn tự vào {name}. Bấm Tiếp tục bất cứ lúc nào.', // REVIEW
  'events.stopAction': 'Dừng sự kiện', // REVIEW
  'events.resume': 'Tiếp tục', // REVIEW
  'events.resumeConfirm': 'Tiếp tục {name}?', // REVIEW
  'events.resumeDropsLimit': 'Hạn mức sẽ bị bỏ vì sự kiện không còn ngày kết thúc.', // REVIEW
  'events.startNow': 'Bắt đầu ngay', // REVIEW
  'events.delete': 'Xóa sự kiện', // REVIEW
  'events.existingTitle': 'Gắn thẻ cho khoản đã có?', // REVIEW
  'events.existingOwn': '{n} khoản của bạn', // REVIEW
  'events.existingShares': '{n} phần trong nhóm', // REVIEW
  'events.existingNote': 'Bỏ thẻ từng khoản sau cũng được.', // REVIEW
  'events.existingYes': 'Gắn thẻ cho cả {n} khoản', // REVIEW
  'events.existingNo': 'Chỉ từ giờ trở đi', // REVIEW
  'events.entryOn': 'Tính vào {name}', // REVIEW
  'events.entrySuggest': 'Thêm vào {name}', // REVIEW
  'events.entryRemove': 'Bỏ khỏi {name}', // REVIEW
  'events.total': 'Tổng chi', // REVIEW
  'events.own': 'Bạn tự chi', // REVIEW
  'events.group': 'Phần của bạn trong nhóm', // REVIEW
  'events.over': 'Vượt {amount} so với hạn mức {limit}', // REVIEW
  'events.under': 'Còn {amount} trong hạn mức {limit}', // REVIEW
  'events.approx': '≈ {amount} tổng cộng, theo giá bạn đã đổi', // REVIEW
  'events.byCategory': 'Theo danh mục', // REVIEW
  'events.byDay': 'Theo ngày', // REVIEW
  'events.leadup': 'Trước sự kiện', // REVIEW
  'events.tagLine': 'Thẻ: #{name}', // REVIEW
  'events.seeTx': 'Xem {n} giao dịch', // REVIEW
  'events.statePill.on': 'Đang diễn ra', // REVIEW
  'events.statePill.upcoming': 'Sắp tới', // REVIEW
  'events.statePill.done': 'Đã xong', // REVIEW
  'events.empty': 'Chưa có khoản chi nào cho sự kiện này.', // REVIEW
  'events.noLimit': 'Không đặt hạn mức', // REVIEW
  'events.notFound': 'Không tìm thấy sự kiện', // REVIEW
  'events.notFoundBody': 'Sự kiện này có thể đã bị xóa.', // REVIEW
  'events.edit': 'Sửa sự kiện', // REVIEW
  'events.solo': 'một mình', // REVIEW
  'events.addExpense': 'Ghi khoản chi', // REVIEW

  'budgets.stillDueDetail': 'Còn {count} khoản định kỳ sắp tới · {amount}', // REVIEW
  'budgets.stillDuePace': 'Sau đó, mỗi ngày còn khoảng {amount} ({days} ngày)', // REVIEW
  'budgets.stillDueRow': 'Còn {count} khoản định kỳ · {amount}', // REVIEW

  'recurring.title': 'Định kỳ', // REVIEW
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
  'recurring.confirm': 'Xác nhận', // REVIEW
  'recurring.edit': 'Sửa', // REVIEW
  'recurring.skip': 'Bỏ qua', // REVIEW
  'recurring.enterAndConfirm': 'Nhập & xác nhận', // REVIEW
  'recurring.stillUsing': 'Vẫn dùng', // REVIEW
  'recurring.pause': 'Tạm dừng', // REVIEW
  'recurring.resume': 'Tiếp tục', // REVIEW
  'recurring.createRule': 'Tạo quy tắc', // REVIEW
  'recurring.no': 'Không', // REVIEW
  'recurring.waitingDueMeta': 'Đến hạn {date}', // REVIEW
  'recurring.waitingAskMeta': 'Đến hạn {date} · hỏi số tiền mỗi lần', // REVIEW
  'recurring.waitingBuyMeta': 'Đến hạn {date} · nhập số CCQ khi xác nhận', // REVIEW
  'recurring.checkinTitle': '{name} còn dùng không?', // REVIEW
  'recurring.checkinMetaDays': '{amount}/{unit} · tự tạm dừng sau {days} ngày nếu chưa trả lời', // REVIEW
  'recurring.checkinMetaOccurrences': '{amount}/{unit} · tự tạm dừng sau {count} lần nữa nếu chưa trả lời', // REVIEW
  'recurring.pausedTitle': 'Đã tạm dừng {name}', // REVIEW
  'recurring.rulePausedMeta': 'Đã tạm dừng · {reason}', // REVIEW
  'recurring.reasonCheckin': 'Chưa trả lời 3 lần', // REVIEW
  'recurring.reasonWaiting': '3 khoản chưa xác nhận', // REVIEW
  'recurring.reasonMissingWallet': 'Ví đã bị xóa', // REVIEW
  'recurring.reasonMissingCategory': 'Danh mục đã bị xóa', // REVIEW
  'recurring.reasonMissingAsset': 'Tài sản đã bị xóa', // REVIEW
  'recurring.reasonManual': 'Tạm dừng thủ công', // REVIEW
  'recurring.suggestionTitleMonth': 'Tự ghi {category} mỗi tháng?', // REVIEW
  'recurring.suggestionTitleWeek': 'Tự ghi {category} mỗi tuần?', // REVIEW
  'recurring.suggestionMetaMonth': '{amount} quanh ngày {day}, đã {count} tháng liền', // REVIEW
  'recurring.suggestionMetaWeek': '{amount} vào {weekday}, đã {count} tuần liền', // REVIEW
  'recurring.nextDue': 'lần tới {date}', // REVIEW
  'recurring.alwaysAsk': 'luôn hỏi', // REVIEW
  'recurring.ended': 'Đã kết thúc', // REVIEW
  'recurring.buyName': 'Mua {asset}', // REVIEW
  'recurring.typeExpense': 'Chi tiêu', // REVIEW
  'recurring.typeIncome': 'Thu nhập', // REVIEW
  'recurring.typeTransfer': 'Chuyển khoản', // REVIEW
  'recurring.typeBuy': 'Mua tài sản', // REVIEW
  'recurring.unitDay': 'ngày', // REVIEW
  'recurring.unitWeek': 'tuần', // REVIEW
  'recurring.unitMonth': 'tháng', // REVIEW
  'recurring.unitYear': 'năm', // REVIEW
  'recurring.toastRecorded': 'Đã ghi {name}', // REVIEW
  'recurring.toastSkipped': 'Đã bỏ qua', // REVIEW
  'recurring.toastRuleCreated': 'Đã tạo quy tắc', // REVIEW
  'recurring.toastKept': 'Đã xác nhận {name}', // REVIEW
  'recurring.toastPaused': 'Đã tạm dừng {name}', // REVIEW
  'recurring.toastResumed': 'Đã tiếp tục {name}', // REVIEW
  'recurring.schedule.daily': 'Hàng ngày', // REVIEW
  'recurring.schedule.everyDays': 'Mỗi {n} ngày', // REVIEW
  'recurring.schedule.weekly': '{days} hàng tuần', // REVIEW
  'recurring.schedule.everyWeeks': 'Mỗi {n} tuần vào {days}', // REVIEW
  'recurring.schedule.monthly': 'Ngày {day} mỗi tháng', // REVIEW
  'recurring.schedule.monthlyLast': 'Ngày cuối mỗi tháng', // REVIEW
  'recurring.schedule.everyMonths': 'Mỗi {n} tháng, ngày {day}', // REVIEW
  'recurring.schedule.everyMonthsLast': 'Mỗi {n} tháng, ngày cuối tháng', // REVIEW
  'recurring.schedule.yearly': 'Ngày {date} hàng năm', // REVIEW
  'recurring.schedule.everyYears': 'Mỗi {n} năm, ngày {date}', // REVIEW
  'recurring.weekday.full.1': 'Thứ Hai', // REVIEW
  'recurring.weekday.full.2': 'Thứ Ba', // REVIEW
  'recurring.weekday.full.3': 'Thứ Tư', // REVIEW
  'recurring.weekday.full.4': 'Thứ Năm', // REVIEW
  'recurring.weekday.full.5': 'Thứ Sáu', // REVIEW
  'recurring.weekday.full.6': 'Thứ Bảy', // REVIEW
  'recurring.weekday.full.7': 'Chủ Nhật', // REVIEW
  'recurring.weekday.short.1': 'T2', // REVIEW
  'recurring.weekday.short.2': 'T3', // REVIEW
  'recurring.weekday.short.3': 'T4', // REVIEW
  'recurring.weekday.short.4': 'T5', // REVIEW
  'recurring.weekday.short.5': 'T6', // REVIEW
  'recurring.weekday.short.6': 'T7', // REVIEW
  'recurring.weekday.short.7': 'CN', // REVIEW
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
  'recurring.markLabel': 'Lặp lại', // REVIEW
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
  'recurring.unitCapDay': 'Ngày', // REVIEW
  'recurring.unitCapWeek': 'Tuần', // REVIEW
  'recurring.unitCapMonth': 'Tháng', // REVIEW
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
  'recurring.done': 'Xong', // REVIEW
  'recurring.editRuleTitle': 'Sửa quy tắc', // REVIEW
  'recurring.editRuleHint': 'Thay đổi chỉ áp dụng cho các lần sau.', // REVIEW
  'recurring.toastRuleUpdated': 'Đã cập nhật quy tắc', // REVIEW
  'recurring.confirmTitle': 'Xác nhận khoản định kỳ', // REVIEW
  'recurring.alreadyResolvedError': 'Khoản này đã được xử lý.', // REVIEW
  'recurring.backToRecurring': 'Về trang Định kỳ', // REVIEW
  'recurring.plannedNotFoundTitle': 'Không tìm thấy khoản chờ xác nhận', // REVIEW
  'recurring.plannedNotFoundBody': 'Khoản này có thể đã được xác nhận hoặc bỏ qua.', // REVIEW

  'inbox.title': 'Chờ xác nhận', // REVIEW
  'inbox.recurringLink': 'Quy tắc định kỳ', // REVIEW
  'inbox.openInbox': 'Mở hộp chờ', // REVIEW
  'inbox.captureWaitingCount': '{count} khoản nhập tự động đang chờ', // REVIEW
  'inbox.captureWaitingCount_one': '{count} khoản nhập tự động đang chờ', // REVIEW
  'inbox.summaryCount': '{count} khoản', // REVIEW
  'inbox.summaryCount_one': '{count} khoản', // REVIEW
  'inbox.summaryCountOldest': '{count} khoản · cũ nhất {days} ngày', // REVIEW
  'inbox.summaryCountOldest_one': '{count} khoản · cũ nhất {days} ngày', // REVIEW
  'inbox.today': 'Hôm nay', // REVIEW
  'inbox.yesterday': 'Hôm qua', // REVIEW
  'inbox.dayHeader': '{label} · {count} khoản', // REVIEW
  'inbox.dayHeader_one': '{label} · {count} khoản', // REVIEW
  'inbox.confirmFineCount': 'Xác nhận {count} khoản ổn', // REVIEW
  'inbox.select': 'Chọn', // REVIEW
  'inbox.cancelSelect': 'Hủy', // REVIEW
  'inbox.selectAll': 'Chọn tất cả', // REVIEW
  'inbox.selectedCount': 'Đã chọn {count} khoản', // REVIEW
  'inbox.confirmSelected': 'Xác nhận {count} khoản', // REVIEW
  'inbox.confirmSelected_one': 'Xác nhận {count} khoản', // REVIEW
  'inbox.confirmOne': 'Xác nhận', // REVIEW
  'inbox.dismiss': 'Bỏ qua', // REVIEW
  'inbox.restore': 'Khôi phục', // REVIEW
  'inbox.confirmNotPayment': 'Đúng, không phải', // REVIEW
  'inbox.editMore': 'Sửa thêm', // REVIEW
  'inbox.sourceRecurring': 'Lặp lại', // REVIEW
  'inbox.recurringCheckin': 'Kiểm tra khoản lặp lại', // REVIEW
  'inbox.allocTransfer': 'Chuyển tiền phân bổ', // REVIEW
  'inbox.allocTransferTo': 'Chuyển tiền phân bổ vào {wallet}', // REVIEW
  'inbox.reviewAllocBatch': 'Xem các khoản chuyển', // REVIEW
  'inbox.needsOwnDecision': 'Cần quyết định riêng', // REVIEW
  'inbox.unknownMerchant': 'Giao dịch chưa rõ tên', // REVIEW
  'inbox.looksFine': 'Khoản ổn', // REVIEW
  'inbox.flagDup': 'Có thể trùng', // REVIEW
  'inbox.flagGroupDup': 'Có thể đã có trong nhóm', // REVIEW
  'inbox.flagForeign': 'Ngoại tệ · cần số VND', // REVIEW
  'inbox.flagNeedsAmount': 'Cần nhập số tiền', // REVIEW
  'inbox.flagUnfamiliar': 'Mẫu tin mới · kiểm tra giúp', // REVIEW
  'inbox.waitingDays': 'chờ {days} ngày', // REVIEW
  'inbox.notPaymentHeading': 'Có thể không phải giao dịch · {count}', // REVIEW
  'inbox.dismissedHeading': 'Đã bỏ qua · giữ 30 ngày · {count}', // REVIEW
  'inbox.dismissSheetTitle': 'Bỏ qua khoản này', // REVIEW
  'inbox.dismissNotPayment': 'Không phải giao dịch', // REVIEW
  'inbox.dismissDuplicate': 'Trùng giao dịch', // REVIEW
  'inbox.dismissPlain': 'Bỏ qua', // REVIEW
  'inbox.emptyTitle': 'Chưa có khoản nào chờ', // REVIEW
  'inbox.emptyBody': 'Khi bạn kết nối phím tắt hoặc bảng tính, giao dịch mới sẽ chờ ở đây để bạn xác nhận.', // REVIEW
  'inbox.emptyAction': 'Cài đặt khóa nhập tự động', // REVIEW
  'inbox.panelEmpty': 'Chọn một khoản bên trái để xem nhanh và xác nhận.', // REVIEW
  'inbox.sheetTitle': 'Xem nhanh khoản chờ', // REVIEW
  'inbox.dupSheetTitle': 'Kiểm tra trùng giao dịch', // REVIEW
  'inbox.dupNewItem': 'Khoản mới', // REVIEW
  'inbox.dupMatchTransaction': 'Đã ghi trong sổ', // REVIEW
  'inbox.dupMatchItem': 'Khoản chờ khác', // REVIEW
  'inbox.dupMatchGroupExpense': 'Đã có trong nhóm', // REVIEW
  'inbox.dupMatchGroupExpenseNamed': 'Đã có trong nhóm {group}', // REVIEW
  'inbox.dupMatchGroupPayment': 'Khoản nhận trong nhóm', // REVIEW
  'inbox.dupMatchGroupPaymentNamed': 'Khoản nhận trong nhóm {group}', // REVIEW
  'inbox.dupTxHint': 'Giữ giao dịch đã ghi và bổ sung giờ hoặc ví nếu còn thiếu.', // REVIEW
  'inbox.dupItemHint': 'Giữ khoản cũ hơn và bỏ qua khoản mới hơn.', // REVIEW
  'inbox.dupGroupHint': 'Giữ khoản trong nhóm và đánh dấu khoản này đã có trong nhóm.', // REVIEW
  'inbox.dupSame': 'Cùng một khoản', // REVIEW
  'inbox.dupSameDesc': 'Giữ khoản đã có, bỏ khoản mới', // REVIEW
  'inbox.dupDifferent': 'Khác, giữ cả hai', // REVIEW
  'inbox.dupDifferentDesc': 'Cả hai được ghi riêng', // REVIEW
  'inbox.toastBatchOk': 'Đã xác nhận {ok} khoản', // REVIEW
  'inbox.toastBatchOk_one': 'Đã xác nhận {ok} khoản', // REVIEW
  'inbox.toastBatchPartial': 'Đã xác nhận {ok} khoản, {fail} khoản lỗi', // REVIEW
  'inbox.toastBatchPartial_one': 'Đã xác nhận {ok} khoản, {fail} khoản lỗi', // REVIEW
  'inbox.toastBatchSkipped': 'Đã xác nhận {ok} khoản · {skipped} khoản cần xem riêng', // REVIEW
  'inbox.toastConfirmed': 'Đã xác nhận giao dịch', // REVIEW
  'inbox.toastDismissed': 'Đã bỏ qua khoản này', // REVIEW
  'inbox.toastRestored': 'Đã khôi phục về danh sách chờ', // REVIEW
  'inbox.toastDupSame': 'Đã gộp khoản trùng', // REVIEW
  'inbox.toastDupDifferent': 'Đã giữ cả hai khoản', // REVIEW
  'inbox.confirmTitle': 'Xác nhận giao dịch', // REVIEW
  'inbox.backToInbox': 'Về Chờ xác nhận', // REVIEW
  'inbox.viewRaw': 'Xem tin gốc', // REVIEW
  'inbox.rawSheetTitle': 'Tin nhắn gốc', // REVIEW
  'inbox.rawUnavailable': 'Không còn nội dung tin gốc.', // REVIEW
  'inbox.clueLine': '{total} lần gần nhất ở {merchant}: {category}', // REVIEW
  'inbox.clueLineBucket': '{total} lần gần nhất {bucket} ở {merchant}: {category}', // REVIEW
  'inbox.bucket.morning': 'buổi sáng', // REVIEW
  'inbox.bucket.midday': 'buổi trưa', // REVIEW
  'inbox.bucket.evening': 'buổi tối', // REVIEW
  'inbox.bucket.night': 'ban đêm', // REVIEW
  'inbox.pickWallet': 'Chọn ví', // REVIEW
  'inbox.pickCategory': 'Chọn danh mục', // REVIEW
  'inbox.fxEstimate': 'Ước tính từ tỷ giá gần nhất cho {original}', // REVIEW
  'inbox.fxNoRate': 'Khoản ngoại tệ {original} — nhập số tiền theo ví {currency}', // REVIEW
  'inbox.foreignAmountPlaceholder': 'Nhập số VND', // REVIEW
  'inbox.dismissedMatchHint': 'Bạn đã bỏ qua một khoản giống vậy ngày {date},', // REVIEW
  'inbox.dismissedMatchRestore': 'khôi phục?', // REVIEW
  'inbox.cardHeader': 'Chờ xác nhận · {current}/{total}', // REVIEW
  'inbox.viewList': 'Xem danh sách', // REVIEW
  'inbox.viewCards': 'Xem từng khoản', // REVIEW
  'inbox.later': 'Để sau', // REVIEW
  'inbox.fineBanner': '{count} khoản ổn · Xác nhận hết', // REVIEW
  'inbox.fineBanner_one': '{count} khoản ổn · Xác nhận hết', // REVIEW
  'inbox.reasonNeedCategory': 'Chọn danh mục để xác nhận', // REVIEW
  'inbox.reasonNeedWallet': 'Chọn ví để xác nhận', // REVIEW
  'inbox.reasonNeedToWallet': 'Chọn ví nhận để xác nhận', // REVIEW
  'inbox.reasonSameWallet': 'Ví nhận phải khác ví gửi', // REVIEW
  'inbox.reasonCrossCurrencyTransfer': 'Chuyển khác loại tiền — bấm “Sửa thêm” để nhập số tiền nhận', // REVIEW
  'inbox.reasonNeedAsset': 'Chọn tài sản để xác nhận', // REVIEW
  'inbox.reasonNeedQuantity': 'Nhập số lượng để xác nhận', // REVIEW
  'inbox.reasonNeedInvestmentWallet': 'Chọn ví đầu tư để xác nhận giao dịch mua/bán', // REVIEW
  'inbox.reasonNeedAmount': 'Nhập số tiền để xác nhận', // REVIEW
  'inbox.reasonNeedForeignAmount': 'Nhập số tiền {currency} để xác nhận', // REVIEW
  'inbox.reasonCheckDuplicate': 'Kiểm tra khoản trùng trước', // REVIEW
  'inbox.dayTrustHint': 'Xác nhận 3 lần để CoinCrew nhớ mẫu này', // REVIEW
  'inbox.sheetTitleProgress': 'Xem nhanh · {current}/{total}', // REVIEW
  'inbox.doneTitle': 'Xong hết!', // REVIEW
  'inbox.doneConfirmed': 'Đã xác nhận {count} khoản trong phiên này.', // REVIEW
  'inbox.doneConfirmed_one': 'Đã xác nhận {count} khoản trong phiên này.', // REVIEW
  'inbox.doneBody': 'Không còn khoản nào đang chờ xác nhận.', // REVIEW
  'inbox.reviewSkipped': '{count} khoản để sau · Xem lại', // REVIEW
  'inbox.reviewSkipped_one': '{count} khoản để sau · Xem lại', // REVIEW
  'inbox.backToBook': 'Về sổ chi tiêu', // REVIEW
  'personalSettings.captureKeys': 'Khóa nhập tự động', // REVIEW
  'captureKeys.title': 'Khóa nhập tự động', // REVIEW
  'captureKeys.explainer': 'Khóa cho phép app tự động như MacroDroid hay Phím tắt iPhone gửi giao dịch vào hộp chờ. Khóa chỉ thêm được khoản chờ, không đọc được gì.', // REVIEW
  'captureKeys.endpointLabel': 'Địa chỉ gửi giao dịch (POST)', // REVIEW
  'captureKeys.keysHeading': 'Khóa đang hoạt động', // REVIEW
  'captureKeys.createBtn': 'Tạo khóa mới', // REVIEW
  'captureKeys.empty': 'Chưa có khóa nào. Tạo khóa để gửi giao dịch từ Phím tắt hoặc bảng tính.', // REVIEW
  'captureKeys.nameLabel': 'Tên khóa', // REVIEW
  'captureKeys.namePlaceholder': 'Ví dụ: iPhone Shortcut', // REVIEW
  'captureKeys.createSubmit': 'Tạo khóa', // REVIEW
  'captureKeys.secretTitle': 'Lưu khóa này ngay', // REVIEW
  'captureKeys.secretHint': 'Khóa chỉ hiển thị một lần duy nhất. Sao chép và dán vào Phím tắt hoặc công cụ của bạn.', // REVIEW
  'captureKeys.copy': 'Sao chép', // REVIEW
  'captureKeys.copied': 'Đã sao chép', // REVIEW
  'captureKeys.done': 'Xong', // REVIEW
  'captureKeys.last4': '•••• {last4}', // REVIEW
  'captureKeys.createdAt': 'Tạo ngày {date}', // REVIEW
  'captureKeys.lastUsed': 'Dùng gần nhất {date}', // REVIEW
  'captureKeys.neverUsed': 'Chưa sử dụng', // REVIEW
  'captureKeys.revoke': 'Thu hồi', // REVIEW
  'captureKeys.revokeTitle': 'Thu hồi khóa này?', // REVIEW
  'captureKeys.revokeBody': 'Khóa "{name}" sẽ ngừng hoạt động ngay lập tức.', // REVIEW
  'captureKeys.revokeConfirm': 'Thu hồi khóa', // REVIEW
  'captureKeys.learnedHeading': 'Đã học', // REVIEW
  'captureKeys.learnedEmpty': 'Chưa có dữ liệu đã học.', // REVIEW
  'captureKeys.templatesHeading': 'Mẫu tin nhắn', // REVIEW
  'captureKeys.accountsHeading': 'Thẻ & tài khoản', // REVIEW
  'captureKeys.merchantsHeading': 'Tên nơi chi', // REVIEW
  'captureKeys.templateKindPayment': 'Chi tiêu', // REVIEW
  'captureKeys.templateKindIncoming': 'Tiền vào', // REVIEW
  'captureKeys.templateKindNotPayment': 'Không phải giao dịch', // REVIEW
  'captureKeys.templateMeta': '{kind} · {uses} lần', // REVIEW
  'captureKeys.trusted': 'Đã tin cậy', // REVIEW
  'captureKeys.accountMeta': '{source} · •••• {last4}', // REVIEW
  'captureKeys.merchantMeta': '{count} lần', // REVIEW
  'captureKeys.deleteLearned': 'Xóa', // REVIEW
  'captureKeys.androidRow': 'Cài trên Android', // REVIEW
  'captureKeys.androidRowHint': 'Tự nhận giao dịch từ thông báo ngân hàng', // REVIEW
  'captureKeys.consentRow': 'Chia sẻ dữ liệu', // REVIEW
  'captureKeys.setupNavLabel': 'Thiết lập nhập tự động', // REVIEW
  'captureKeys.consentUnset': 'Chưa chọn · đang là Không', // REVIEW
  'captureConsent.title': 'Cho CoinCrew dùng AI và chia sẻ mẫu?', // REVIEW
  'captureConsent.intro': 'Không bắt buộc, cả hai đều tắt sẵn. Áp dụng cho mọi tin nhập tự động của tài khoản.', // REVIEW
  'captureConsent.aiTitle': 'Đọc tin khó bằng AI', // REVIEW
  'captureConsent.aiBody': 'Chỉ những tin CoinCrew chưa đọc được hoặc đọc sai mới được gửi tới Gemini (Google) hoặc Groq.', // REVIEW
  'captureConsent.samplesTitle': 'Chia sẻ mẫu tin', // REVIEW
  'captureConsent.samplesBody': 'Mẫu tin lạ, đã che, được lưu vào Google Sheet của đội CoinCrew để ai dùng ngân hàng đó cũng được đọc đúng. Không kèm tài khoản hay thông tin nhận dạng bạn.', // REVIEW
  'captureConsent.maskTitle': 'Luôn được che trước khi gửi', // REVIEW
  'captureConsent.maskBody': 'Số tài khoản và số thẻ (chỉ giữ 4 số cuối), tên người và số dư. Với mẫu tin, cả nội dung chuyển khoản. Số tiền giao dịch được giữ để đọc đúng.', // REVIEW
  'captureConsent.maskExample': 'TK ****3456 -500,000VND … SD [SỐ DƯ] … ND [NỘI DUNG]', // REVIEW
  'captureConsent.noTitle': 'Khi tắt', // REVIEW
  'captureConsent.noBody': 'Tắt AI: tin chỉ được đọc bằng quy tắc riêng của CoinCrew. Tắt mẫu tin: không gửi mẫu nào đi.', // REVIEW
  'captureConsent.serverTitle': 'Tin được đọc trên máy chủ CoinCrew', // REVIEW
  'captureConsent.serverBody': 'Dù chọn gì, tin vẫn được gửi về máy chủ CoinCrew để đọc. Nếu bạn muốn mọi thứ ở lại trên điện thoại, hãy chờ app Android của CoinCrew.', // REVIEW
  'captureConsent.changeNote': 'Đổi lại bất cứ lúc nào trong "Khóa nhập tự động". Mẫu đã gửi sẽ không được thu hồi, vì chúng không chứa thông tin nhận dạng.', // REVIEW
  'androidSetup.title': 'Cài cho Android', // REVIEW
  'androidSetup.intro': 'Làm lần lượt. Bước 4 và 5 được đánh dấu khi tin thử đến.', // REVIEW
  'androidSetup.done': 'Đã xong', // REVIEW
  'androidSetup.appsTitle': 'Chọn app', // REVIEW
  'androidSetup.appsHint': 'Đánh dấu app ngân hàng, ví mà CoinCrew sẽ đọc thông báo.', // REVIEW
  'androidSetup.appsSummary': '{count} app: {names}', // REVIEW
  'androidSetup.appsEdit': 'Sửa', // REVIEW
  'androidSetup.appsDone': 'Xong', // REVIEW
  'androidSetup.appsMore': 'Xem thêm {count} app', // REVIEW
  'androidSetup.appsSaving': 'Đang lưu…', // REVIEW
  'androidSetup.appsSaved': 'Đã lưu', // REVIEW
  'androidSetup.appsSavedNoReimport': 'Đã lưu. Không cần tải lại file.', // REVIEW
  'androidSetup.consentTitle': 'Chia sẻ dữ liệu', // REVIEW
  'androidSetup.consentHint': 'Chọn xem CoinCrew có được dùng AI và gửi mẫu đã che để đọc tốt hơn không.', // REVIEW
  'androidSetup.consentPair': 'AI: {ai} · Mẫu tin: {samples}', // REVIEW
  'androidSetup.answerOn': 'Bật', // REVIEW
  'androidSetup.answerOff': 'Tắt', // REVIEW
  'captureConsent.save': 'Lưu', // REVIEW
  'androidSetup.consentDefaultNo': 'Không (mặc định)', // REVIEW
  'androidSetup.statusOn': 'Đang hoạt động · tin gần nhất {time} ngày {date}', // REVIEW
  'androidSetup.statusLeft': 'Còn {count} bước', // REVIEW
  'androidSetup.statusQuiet': 'Chưa nhận tin nào từ {time} ngày {date}. Điện thoại có thể đã tắt MacroDroid.', // REVIEW
  'androidSetup.statusCheck': 'Kiểm tra pin', // REVIEW
  'androidSetup.review': 'Xem lại {step}', // REVIEW
  'androidSetup.consentChoose': 'Chọn', // REVIEW
  'androidSetup.consentChange': 'Đổi', // REVIEW
  'androidSetup.downloadTitle': 'Tải file cho MacroDroid', // REVIEW
  'androidSetup.installMacroDroid': 'Cài MacroDroid từ Google Play', // REVIEW
  'androidSetup.downloadBtn': 'Tải file CoinCrew.mdr', // REVIEW
  'androidSetup.redownloadBtn': 'Tải lại file (tạo khóa mới)', // REVIEW
  'androidSetup.redownloadTitle': 'Tải lại file?', // REVIEW
  'androidSetup.redownloadBody': 'Chỉ cần khi bạn cài lại MacroDroid hoặc đổi điện thoại. File mới có khóa mới: bạn phải nhập lại vào MacroDroid và gửi thử lại. File cũ vẫn chạy cho đến khi bạn thu hồi khóa cũ.', // REVIEW
  'androidSetup.redownloadConfirm': 'Tải lại', // REVIEW
  'androidSetup.openOnPhone': 'Mở trang này trên điện thoại', // REVIEW
  'androidSetup.openQrHint': 'Quét bằng camera điện thoại để mở trang này', // REVIEW
  'androidSetup.openQrAlt': 'Mã QR mở trang cài đặt Android', // REVIEW
  'androidSetup.testPictureHold': 'nhấn giữ', // REVIEW
  'androidSetup.downloadAnyway': 'Vẫn tải trên máy này', // REVIEW
  'androidSetup.downloadNeedsApps': 'Chọn ít nhất một app trước.', // REVIEW
  'androidSetup.downloadFailed': 'Mở CoinCrew bằng Chrome trên điện thoại Android để tải file.', // REVIEW
  'androidSetup.keyReady': 'Khóa "{name}" đã sẵn sàng.', // REVIEW
  'androidSetup.revokeOld': 'Thu hồi khóa MacroDroid cũ', // REVIEW
  'androidSetup.revokeOldHint': 'Bạn có {count} khóa MacroDroid. Chỉ nên giữ khóa mới nhất.', // REVIEW
  'androidSetup.importTitle': 'Mở file trong MacroDroid', // REVIEW
  'androidSetup.import1': 'Mở file CoinCrew.mdr vừa tải (từ thông báo tải xuống, hoặc Tệp của tôi › Tải xuống).', // REVIEW
  'androidSetup.import2': 'MacroDroid hiện bảng "Import".', // REVIEW
  'androidSetup.import3': 'Chọn "Select items to import", đánh dấu macro, bấm Import rồi OK.', // REVIEW
  'androidSetup.importWarningTitle': 'Đừng bao giờ chọn "Clear Existing and Import All"', // REVIEW
  'androidSetup.importWarningBody': 'Lựa chọn này xóa hết các macro khác của bạn. Cũng để trống ô "Clear existing data on import".', // REVIEW
  'androidSetup.permissionsTitle': 'Cho phép đọc thông báo & tắt tiết kiệm pin', // REVIEW
  'androidSetup.permissionsBody': 'Khi MacroDroid hỏi, hãy cho phép Truy cập thông báo (để đọc tin ngân hàng) và "Báo thức và lời nhắc" (để gửi tin đúng lúc).', // REVIEW
  'androidSetup.batteryIntro': 'Để điện thoại không tắt MacroDroid khi chạy nền:', // REVIEW
  'androidSetup.batterySamsung': 'Samsung: Cài đặt › Pin › Giới hạn sử dụng nền › bỏ MacroDroid khỏi "Ứng dụng ngủ" và "Ứng dụng ngủ sâu", rồi thêm vào "Ứng dụng không bao giờ ngủ".', // REVIEW
  'androidSetup.batteryXiaomi': 'Xiaomi: Cài đặt › Ứng dụng › MacroDroid › Tiết kiệm pin › Không hạn chế, và bật Tự khởi động.', // REVIEW
  'androidSetup.batteryOppo': 'Oppo: Cài đặt › Pin › MacroDroid › cho phép hoạt động nền và tự khởi chạy.', // REVIEW
  'androidSetup.batteryPixel': 'Google Pixel: Cài đặt › Ứng dụng › MacroDroid › Mức sử dụng pin › Không hạn chế.', // REVIEW
  'androidSetup.batteryVivo': 'vivo: Cài đặt › Pin › Quản lý mức tiêu thụ điện nền › MacroDroid › Cho phép chạy nền. Cài đặt › Ứng dụng › Tự khởi động › bật MacroDroid.', // REVIEW
  'androidSetup.batteryRealme': 'realme: Cài đặt › Ứng dụng › MacroDroid › Mức sử dụng pin › bật Cho phép hoạt động nền và Cho phép tự khởi động.', // REVIEW
  'androidSetup.batteryOther': 'Hãng khác: Cài đặt › Ứng dụng › MacroDroid › Pin › Không hạn chế (hoặc Không tối ưu hóa).', // REVIEW
  'androidSetup.importSafeGloss': 'chọn từng mục', // REVIEW
  'androidSetup.importDangerGloss': 'xóa hết macro khác', // REVIEW
  'androidSetup.importPictureCaption': 'Trong MacroDroid, chọn Select items to import. Đừng chọn Clear Existing and Import All.', // REVIEW
  'androidSetup.downloadSavedPlain': 'Đã tải CoinCrew.mdr vào thư mục Tải xuống.', // REVIEW
  'androidSetup.downloadInAppHint': 'Không thấy file? Mở trang này bằng Chrome.', // REVIEW
  'androidSetup.macroExplain': 'Macro là một quy tắc tự động trong MacroDroid: khi app ngân hàng báo tin, nó gửi tin đó cho CoinCrew.', // REVIEW
  'androidSetup.macroDroidFree': 'MacroDroid là app tự động hóa miễn phí.', // REVIEW
  'androidSetup.keySafety': 'File chứa khóa riêng của bạn: chỉ thêm khoản chờ xác nhận, không đọc hay chuyển được tiền. Đừng gửi file cho người khác.', // REVIEW
  'androidSetup.otpNote': 'Từ Android 15, mã OTP có thể bị ẩn với MacroDroid. Không sao: CoinCrew không cần mã này.', // REVIEW
  'androidSetup.testTitle': 'Gửi thử', // REVIEW
  'androidSetup.testBody': 'Trong MacroDroid, nhấn giữ macro "CoinCrew" › Test actions.', // REVIEW
  'androidSetup.testPictureCaption': 'Trong MacroDroid, nhấn giữ macro CoinCrew rồi chọn Test actions.', // REVIEW
  'androidSetup.testStart': 'Tôi đã gửi thử', // REVIEW
  'androidSetup.testAgain': 'Gửi thử lại', // REVIEW
  'androidSetup.testWaiting': 'Đang chờ tin thử đến…', // REVIEW
  'androidSetup.testOk': 'Đã nhận lúc {time} từ MacroDroid', // REVIEW
  'androidSetup.testOkNote': 'Xong! Từ giờ, mỗi khi {names} báo tin, khoản đó sẽ nằm trong hộp chờ để bạn xác nhận. Khoản thử có nhãn "Thử", bỏ qua là được.', // REVIEW
  'androidSetup.testOpenInbox': 'Mở hộp chờ', // REVIEW
  'androidSetup.testHelpTitle': 'Chưa thấy gì sau 1 phút. Kiểm tra:', // REVIEW
  'androidSetup.testHelpTitleTimeout': 'Chưa nhận được tin thử. Kiểm tra:', // REVIEW
  'androidSetup.testHelpMacro': 'Macro CoinCrew đang bật trong MacroDroid', // REVIEW
  'androidSetup.testHelpAccess': 'Đã cho phép truy cập thông báo', // REVIEW
  'androidSetup.testHelpNetwork': 'Điện thoại có mạng', // REVIEW
  'androidSetup.testHelpBattery': 'Đã tắt tối ưu pin cho MacroDroid', // REVIEW
  'androidSetup.testLastAt': 'Lần thử gần nhất nhận lúc {time} ngày {date}.', // REVIEW
  'androidSetup.limitsTitle': 'Giới hạn', // REVIEW
  'androidSetup.limitsBody': 'Nếu điện thoại mất mạng lâu hoặc hệ thống tắt MacroDroid, một số thông báo có thể bị mất. Nhập file sao kê là lưới an toàn.', // REVIEW
  'androidSetup.limitsImport': 'Nhập bảng tính', // REVIEW
  'androidSetup.limitsServer': 'Tin từ các app ngân hàng, ví được gửi về máy chủ CoinCrew để đọc; tin từ app bạn không chọn bị bỏ qua ngay, không lưu.', // REVIEW
  'androidSetup.notAndroidHint': 'File này dùng trên điện thoại Android — mở trang này trên điện thoại để tải thẳng vào máy.', // REVIEW
  'androidSetup.copyLink': 'Chép đường dẫn trang', // REVIEW
  'androidSetup.linkCopied': 'Đã chép đường dẫn', // REVIEW
  'androidSetup.copyLinkFailed': 'Không chép được. Hãy chép địa chỉ trên thanh trình duyệt.', // REVIEW
  'androidSetup.playBlockedCopied': 'Zalo không mở được Google Play. Đã chép link, dán vào Chrome để cài MacroDroid.', // REVIEW
  'androidSetup.playBlocked': 'Zalo không mở được Google Play. Mở Google Play và tìm “MacroDroid”.', // REVIEW
  'androidSetup.downloadError': 'Không tạo được file. Thử lại nhé.', // REVIEW
  'androidSetup.testNeedsFile': 'Tải file và nhập vào MacroDroid trước, rồi mới gửi thử.', // REVIEW
  'androidSetup.revokeTitle': 'Thu hồi khóa MacroDroid cũ?', // REVIEW
  'androidSetup.revokeBody': 'Tin thử đã đến bằng khóa mới nhất. Các khóa cũ dưới đây sẽ ngừng hoạt động:', // REVIEW
  'androidSetup.revokeConfirm': 'Thu hồi', // REVIEW
  'androidSetup.revokeCancel': 'Hủy', // REVIEW
  'androidSetup.keyLastUsed': 'Dùng gần nhất {date}', // REVIEW
  'androidSetup.keyNeverUsed': 'Chưa dùng lần nào', // REVIEW
  'androidSetup.appsGroupBank': 'Ngân hàng', // REVIEW
  'androidSetup.appsGroupWallet': 'Ví điện tử', // REVIEW
  'androidSetup.appsGroupShop': 'Đi lại & mua sắm', // REVIEW
  'androidSetup.consentSkipNote': 'Có thể bỏ qua — mặc định là Không.', // REVIEW
  'androidSetup.testWaitingBtn': 'Đang chờ… {time}', // REVIEW
  'androidSetup.testNotReceived': 'Chưa nhận được', // REVIEW
  'androidSetup.testRetry': 'Tôi đã gửi lại', // REVIEW
  'androidSetup.testResendHint': 'Trong MacroDroid, nhấn giữ macro "CoinCrew" › Test actions, rồi bấm nút dưới.', // REVIEW
  'androidSetup.testCancel': 'Hủy', // REVIEW
  'captureIphone.rowTitle': 'Cài trên iPhone', // REVIEW
  'captureIphone.rowHint': 'Tự nhận giao dịch Apple Pay qua Phím tắt', // REVIEW
  'captureIphone.title': 'Cài cho iPhone', // REVIEW
  'captureIphone.intro': 'Tạo phím tắt để mỗi lần chạm Apple Pay, giao dịch tự vào mục Chờ xem lại.', // REVIEW
  'captureIphone.addShortcutBtn': 'Thêm phím tắt', // REVIEW
  'captureIphone.shortcutBlockedCopied': 'Zalo không mở được Phím tắt. Đã sao chép link, dán vào Safari để thêm phím tắt.', // REVIEW
  'captureIphone.shortcutBlocked': 'Zalo không mở được Phím tắt. Hãy mở trang này bằng Safari để thêm phím tắt.', // REVIEW
  'captureIphone.step1Title': 'Tạo khóa nhập tự động', // REVIEW
  'captureIphone.step1Body': 'Quay lại màn hình Khóa nhập tự động, tạo khóa mới (ví dụ "Phím tắt iPhone") và sao chép ngay.', // REVIEW
  'captureIphone.step1Link': 'Mở Khóa nhập tự động', // REVIEW
  'captureIphone.step2Title': 'Tạo phím tắt', // REVIEW
  'captureIphone.step2Body': 'Mở ứng dụng Phím tắt, tạo phím tắt mới và thêm tác vụ "Lấy nội dung của URL" với các mục sau:', // REVIEW
  'captureIphone.urlLabel': 'URL', // REVIEW
  'captureIphone.methodLabel': 'Phương thức', // REVIEW
  'captureIphone.headersLabel': 'Tiêu đề (Header)', // REVIEW
  'captureIphone.headerHint': 'Khóa: Authorization. Nút Sao chép dán "Bearer "; thêm khóa bạn tạo ở bước 1 ngay sau dấu cách.', // REVIEW
  'captureIphone.bodyLabel': 'Nội dung yêu cầu (JSON)', // REVIEW
  'captureIphone.fieldSourceHint': 'Chữ cố định: apple_pay', // REVIEW
  'captureIphone.fieldAmountHint': 'Đầu vào phím tắt › Số tiền', // REVIEW
  'captureIphone.fieldMerchantHint': 'Đầu vào phím tắt › Người bán', // REVIEW
  'captureIphone.fieldRawTextHint': 'Tùy chọn — ghi chú hoặc nội dung gốc', // REVIEW
  'captureIphone.step3Title': 'Gắn vào Tự động hóa Apple Pay', // REVIEW
  'captureIphone.step3Item1': 'Trong Phím tắt, mở tab Tự động hóa › nhấn Tự động hóa cá nhân.', // REVIEW
  'captureIphone.step3Item2': 'Chọn mục Giao dịch (Ví) và đánh dấu các thẻ bạn muốn theo dõi.', // REVIEW
  'captureIphone.step3Item3': 'Chọn chạy ngay (tắt "Hỏi trước khi chạy"), rồi chọn phím tắt bạn vừa tạo.', // REVIEW
  'captureIphone.step4Title': 'Thử bằng Apple Pay', // REVIEW
  'captureIphone.step4Body': 'Chạm thanh toán bằng Apple Pay. Giao dịch sẽ hiện trong Chờ xem lại để bạn xác nhận.', // REVIEW
  'captureIphone.openInbox': 'Mở Chờ xem lại', // REVIEW
  'captureIphone.limitsTitle': 'Giới hạn trên iPhone', // REVIEW
  'captureIphone.limitsBody': 'iOS chỉ cho phép Phím tắt chạy khi chạm Apple Pay, không đọc được thông báo từ ứng dụng ngân hàng. Với giao dịch chuyển khoản, bạn có thể nhập từ bảng tính sao kê.', // REVIEW
  'captureIphone.limitsImport': 'Nhập bảng tính', // REVIEW
  'captureIphone.copy': 'Sao chép', // REVIEW
  'captureIphone.copied': 'Đã sao chép', // REVIEW
  'captureIphone.copiedEndpoint': 'Đã sao chép địa chỉ gửi giao dịch', // REVIEW
  'captureIphone.copiedHeader': 'Đã sao chép tiêu đề Authorization', // REVIEW
  'captureIphone.copyFailed': 'Không sao chép được. Hãy chọn chữ để chép thủ công.', // REVIEW
  'captureConsent.aiTraining': 'Có thể được dùng để huấn luyện AI', // REVIEW
  'inbox.testNote': 'Tin thử từ MacroDroid: chỉ để kiểm tra, không thành giao dịch.', // REVIEW
  'inbox.sourceTest': 'MacroDroid · thử', // REVIEW
  'inbox.androidSetupLink': 'Cài nhập tự động trên Android', // REVIEW
  'inbox.testPill': 'Thử', // REVIEW
  'walletForm.creditLimit': 'Hạn mức tín dụng', // REVIEW
  'walletForm.creditLimitHint': 'Tùy chọn — dùng để kiểm tra hạn mức còn lại trên thẻ.', // REVIEW
  'walletForm.addCreditLimit': 'Thêm hạn mức tín dụng',
  'walletForm.bankLink': 'Liên kết ngân hàng', // REVIEW
  'walletForm.bankLinkNone': 'Chưa liên kết', // REVIEW
  'walletForm.bankLinkClear': 'Bỏ liên kết', // REVIEW
  'creditCheck.message': '{bank} báo {reported}, CoinCrew tính {computed}', // REVIEW
  'creditCheck.fix': 'Sửa số dư', // REVIEW
  'creditCheck.dismiss': 'Bỏ qua', // REVIEW
  'creditCheck.fixed': 'Đã điều chỉnh số dư', // REVIEW
  'multiCurrency.title': 'Nhiều loại tiền', // REVIEW
  'multiCurrency.explain': 'Cho phép nhập chi tiêu bằng ngoại tệ. Mọi khoản vẫn được tính và thanh toán bằng VND.', // REVIEW
  'multiCurrency.createExplain': 'Bật để nhập chi tiêu bằng ngoại tệ. Bạn có thể đổi lại trong phần cài đặt.', // REVIEW
  'multiCurrency.turnedOffHint': 'Đã tắt. Các khoản ngoại tệ đã nhập vẫn được giữ nguyên.', // REVIEW
  'fx.form.bankTotal': 'Tổng thẻ {amount}', // REVIEW
  'fx.form.lockReleased': 'Tổng thẻ không còn áp dụng, giờ tính theo tỷ giá.', // REVIEW
  'fx.form.currencyButton': 'Chọn tiền tệ ({currency})', // REVIEW
  'fx.form.loadingRate': 'Đang lấy tỷ giá trực tuyến…', // REVIEW
  'fx.form.overLimit': 'Số tiền quy đổi quá lớn, kiểm tra lại số tiền hoặc tỷ giá.', // REVIEW
  'fx.form.vndTotalPlaceholder': 'VD: 668k', // REVIEW
  'fx.pickCurrency': 'Chọn tiền tệ', // REVIEW
  'fx.usedInGroup': 'Đã dùng trong nhóm', // REVIEW
  'fx.lastRateMeta': 'Tỷ giá lần trước {rate}', // REVIEW
  'fx.onlineOnSelect': 'Tỷ giá online sẽ được lấy khi bạn chọn', // REVIEW
  'fx.rateTitle': 'Tỷ giá · {name}', // REVIEW
  'fx.enteringAmount': 'Số tiền: {amount}', // REVIEW
  'fx.noAmountYet': 'Hãy nhập số tiền trước', // REVIEW
  'fx.unitRateLabel': '1 {code} bằng bao nhiêu VND?', // REVIEW
  'fx.originGroup': 'Lần trước · {name}', // REVIEW
  'fx.originOnline': 'Tỷ giá online', // REVIEW
  'fx.originOnlineStale': 'Tỷ giá online (đã lưu trước đó)', // REVIEW
  'fx.originManual': 'Tự nhập', // REVIEW
  'fx.originBankTotal': 'Từ tổng ngân hàng', // REVIEW
  'fx.fetchOnline': 'Lấy tỷ giá online', // REVIEW
  'fx.onlineUnavailable': 'Chưa lấy được tỷ giá online. Bạn hãy tự nhập.', // REVIEW
  'fx.vndTotalLabel': 'Hoặc nhập tổng VND ngân hàng trừ', // REVIEW
  'fx.vndTotalPlaceholder': 'VD: 668k hoặc 15000000-14331550', // REVIEW
  'fx.vndTotalHint': 'Nhập tổng tiền, hoặc số dư cũ trừ số dư mới.', // REVIEW
  'fx.vndTotalNeedsAmount': 'Nhập số tiền trước để dùng mục này.', // REVIEW
  'fx.vndTotalInvalid': 'Tổng này chưa đúng. Hãy kiểm tra rồi thử lại.', // REVIEW
  'fx.insertMinus': 'Chèn dấu trừ', // REVIEW
  'fx.apply': 'Dùng tỷ giá này', // REVIEW
  'fx.editRate': 'Sửa tỷ giá', // REVIEW
  'fx.setRate': 'Nhập tỷ giá', // REVIEW
  'fx.switchToVnd': 'Chuyển về VND', // REVIEW
  'fx.unitRatePairLabel': 'Bao nhiêu {right} bằng 1 {left}?', // REVIEW
  'fx.totalPairLabel': 'Hoặc nhập tổng bị trừ theo {code}', // REVIEW
  'fx.totalPairPlaceholder': 'Ví dụ: 16,61', // REVIEW
  'fx.overLimitPair': 'Số tiền {code} quá lớn. Kiểm tra lại số tiền hoặc tỷ giá.', // REVIEW
  'fx.switchToWallet': 'Dùng {code}', // REVIEW
  'fx.usedBefore': 'Đã dùng trước đây', // REVIEW
  'fx.originLast': 'Tỷ giá lần trước của bạn', // REVIEW
  'fx.ageToday': 'hôm nay', // REVIEW
  'fx.ageDays': '{n} ngày trước', // REVIEW
  'fx.ageMonths': '{n} tháng trước', // REVIEW
  'fx.needRate': 'Nhập tỷ giá {code} để lưu.', // REVIEW
  'fx.rateFarOff': 'Tỷ giá này khác xa mức thường gặp {rate}. Kiểm tra lại chiều quy đổi.', // REVIEW
  'fx.ratePairSummary': '1 {left} = {rate} {right}', // REVIEW
  'fx.ratePairApproxSummary': '1 {left} ≈ {rate} {right}', // REVIEW
  'fx.rateFactLabel': 'Tỷ giá', // REVIEW
  'fx.rateSummary': '1 {code} = {rate}', // REVIEW
  'fx.rateApproxSummary': '1 {code} ≈ {rate}', // REVIEW
  'fx.billForeignMeta': 'Hóa đơn gốc: {amount} · tỷ giá {rate}', // REVIEW
  'fx.read.payShareApprox': 'Phần của {name}: {fx} ≈ {vnd}', // REVIEW
  'fx.read.payShareExact': 'Phần của {name}: {fx} = {vnd}', // REVIEW
  'fx.read.leftAfterPaid': 'Còn phải trả {amount} sau khi trừ {paid} đã trả', // REVIEW
  'fx.read.leftAfterNetting': 'Còn phải trả {amount} sau khi bù trừ các khoản khác với {payer} trong nhóm', // REVIEW
  'fx.read.leftAfterBoth': 'Còn phải trả {amount} sau khi trừ {paid} đã trả và bù trừ các khoản khác với {payer} trong nhóm', // REVIEW
  'fx.splitCurrencyHint': 'Số tiền tính bằng {code}, sẽ quy ra VND để thanh toán.', // REVIEW
  'fx.amountInvalid': 'Số tiền chưa đúng. Nhập kiểu 185 hoặc 61,67.', // REVIEW
  'activity.multiCurrencyEnabled': '{actor} đã bật nhiều loại tiền', // REVIEW
  'activity.multiCurrencyDisabled': '{actor} đã tắt nhiều loại tiền', // REVIEW
  'activity.action.multi_currency_changed': 'đã đổi cài đặt tiền tệ', // REVIEW
  'activity.groupRenamed': '{actor} đã đổi tên nhóm: {from} → {to}',
  'activity.action.group_renamed': 'đã đổi tên nhóm',
  'alloc.tabIncome': 'Thu chi', // REVIEW
  'alloc.tabAlloc': 'Phân bổ', // REVIEW
  'alloc.paydayTitle': '{name} đã về', // REVIEW
  'alloc.paydayReady': 'Gợi ý theo kế hoạch “{plan}” đã sẵn sàng', // REVIEW
  'alloc.paydayAction': 'Xem gợi ý {amount}', // REVIEW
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
  'alloc.plannedSuggestionTitle': 'Gợi ý phân bổ', // REVIEW
  'alloc.plannedTransferTitle': 'Chuyển {amount} → {wallet}', // REVIEW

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
  'alloc.inUse': 'Đang dùng',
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
  'alloc.triggerDesc': 'Có khoản thu “{category}” vào {wallet}', // REVIEW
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

  'import.entryAction': 'Nhập từ bảng tính', // REVIEW
  'import.title': 'Nhập từ bảng tính', // REVIEW
  'import.backToInbox': 'Về hộp chờ', // REVIEW
  'import.pickFile': 'Chọn tệp…', // REVIEW
  'import.localOnlyNote': 'Tệp chỉ được đọc trên máy này, không lưu lại.', // REVIEW
  'import.pastePlaceholder': 'Dán các dòng sao chép từ Google Sheets hoặc Excel…', // REVIEW
  'import.readPaste': 'Đọc các dòng đã dán', // REVIEW
  'import.geminiFold': 'Mẫu và câu lệnh cho Gemini', // REVIEW
  'import.templateColumnsLabel': 'Các cột mẫu', // REVIEW
  'import.copyInstruction': 'Sao chép câu lệnh', // REVIEW
  'import.copiedInstruction': 'Đã sao chép câu lệnh', // REVIEW
  'import.previousImports': 'Các lần nhập trước · {count}', // REVIEW
  'import.status.sending': 'chưa xong', // REVIEW
  'import.status.done': 'xong', // REVIEW
  'import.status.undoing': 'đang hoàn tác', // REVIEW
  'import.status.undone': 'Đã hoàn tác', // REVIEW
  'import.resume': 'Tiếp tục', // REVIEW

  'import.mappingTitle': 'Chọn cột', // REVIEW
  'import.mappingOptionalFold': 'Cột tùy chọn', // REVIEW
  'import.mappingPreview': 'Xem trước {count} dòng đầu', // REVIEW
  'import.mappingDetected': 'Nhận diện: số kiểu {numberStyle} · ngày {dateOrder}', // REVIEW
  'import.walletAllOption': 'Cả file vào: {wallet}', // REVIEW
  'import.walletByColumn': 'Theo cột…', // REVIEW
  'import.amountStyleSigned': 'Một cột số tiền', // REVIEW
  'import.amountStyleInOut': 'Hai cột tiền vào / tiền ra', // REVIEW
  'import.field.date': 'Ngày', // REVIEW
  'import.field.time': 'Giờ', // REVIEW
  'import.field.type': 'Loại', // REVIEW
  'import.field.amount': 'Số tiền', // REVIEW
  'import.field.in': 'Tiền vào', // REVIEW
  'import.field.out': 'Tiền ra', // REVIEW
  'import.field.currency': 'Tiền tệ', // REVIEW
  'import.field.wallet': 'Ví', // REVIEW
  'import.field.to_wallet': 'Ví nhận', // REVIEW
  'import.field.category': 'Danh mục', // REVIEW
  'import.field.description': 'Nội dung', // REVIEW
  'import.field.asset': 'Tài sản', // REVIEW
  'import.field.quantity': 'Số lượng', // REVIEW
  'import.field.reference': 'Mã tham chiếu', // REVIEW
  'import.noColumn': 'Không có', // REVIEW

  'import.checkTitle': 'Kiểm tra trước khi lưu', // REVIEW
  'import.countNew': 'Mới', // REVIEW
  'import.countDuplicate': 'Có thể trùng', // REVIEW
  'import.countUnreadable': 'Không đọc được', // REVIEW
  'import.countSeen': 'Đã nhập trước đó · {count}', // REVIEW
  'import.questionsTitle': 'Cần bạn chọn một lần · CoinCrew sẽ nhớ', // REVIEW
  'import.leaveForLater': 'Để sau', // REVIEW
  'import.questionWallet': 'Ví “{name}” ({count} dòng)', // REVIEW
  'import.questionNoWallet': '{count} dòng chưa có ví', // REVIEW
  'import.questionTransferDest': 'Rút từ {name} về ví… ({count} dòng)', // REVIEW
  'import.questionCategory': 'Danh mục “{name}” ({count} dòng)', // REVIEW
  'import.questionAsset': 'Tài sản “{name}” ({count} dòng)', // REVIEW
  'import.createNewAsset': 'Tạo tài sản mới', // REVIEW
  'import.unreadableTitle': 'Các dòng không đọc được', // REVIEW
  'import.copyUnreadable': 'Sao chép các dòng lỗi', // REVIEW
  'import.lineNumber': 'Dòng {line}', // REVIEW
  'import.allowanceLeft': 'Hôm nay còn nhập được {count} dòng', // REVIEW
  'import.allowanceExceeded': 'Vượt giới hạn hôm nay (còn {left} dòng)', // REVIEW
  'import.sendFirstN': 'Gửi {count} dòng đầu', // REVIEW
  'import.sendToInbox': 'Gửi {count} khoản vào hộp chờ', // REVIEW
  'import.noBalanceChangeNote': 'Chưa có gì thay đổi số dư cho đến khi bạn xác nhận.', // REVIEW

  'import.reason.bad_date': 'Ngày không đọc được: {value}', // REVIEW
  'import.reason.no_amount': 'Thiếu số tiền', // REVIEW
  'import.reason.bad_amount': 'Số tiền không đọc được: {value}', // REVIEW
  'import.reason.unknown_type': 'Loại không rõ: {value}', // REVIEW
  'import.reason.no_asset': 'Thiếu mã tài sản', // REVIEW
  'import.reason.no_quantity': 'Thiếu số lượng', // REVIEW
  'import.reason.bad_currency': 'Tiền tệ không rõ: {value}', // REVIEW
  'import.warning.reference_mangled': 'Mã tham chiếu bị Excel đổi', // REVIEW

  'import.sendingProgress': '{sent} / {total} khoản', // REVIEW
  'import.sendingNote': 'Có thể rời trang này; mở lại cùng tệp để gửi tiếp.', // REVIEW

  'import.source.sheet': 'Sheet', // REVIEW
  'import.source.gemini': 'Gemini', // REVIEW
  'import.groupCount': '{count} khoản', // REVIEW
  'import.groupSummary': '{count} khoản · {duplicates} có thể trùng', // REVIEW
  'import.groupTags': 'nhãn {tags}', // REVIEW
  'import.confirmFine': 'Xác nhận {count} khoản ổn', // REVIEW
  'import.confirmFineBanner': '{count} khoản ổn · Xác nhận hết', // REVIEW
  'import.skipDuplicates': 'Bỏ qua {count} khoản trùng', // REVIEW
  'import.toastSkippedDuplicates': 'Đã bỏ qua {count} khoản trùng', // REVIEW
  'import.toastSkippedDuplicatesFailed': 'Chưa bỏ qua được {failed} khoản trùng. Thử lại nhé.', // REVIEW
  'import.toastConflictReplaced': 'Đã dùng bản trong bảng tính', // REVIEW
  'import.transferLabel': 'Chuyển khoản', // REVIEW
  'import.transferBetweenWallets': 'chuyển giữa ví', // REVIEW
  'import.buyLabel': 'Mua', // REVIEW
  'import.sellLabel': 'Bán', // REVIEW
  'import.expenseLabel': 'Chi tiêu', // REVIEW
  'import.incomeLabel': 'Thu nhập', // REVIEW
  'import.viewList': 'Xem danh sách', // REVIEW
  'import.conflictPill': 'Khác loại · cần xem', // REVIEW
  'import.conflictInSheet': 'Trong bảng tính', // REVIEW
  'import.conflictInLedger': 'Đã có trong sổ', // REVIEW
  'import.conflictUseSheet': 'Dùng bản trong sheet', // REVIEW
  'import.conflictKeepOld': 'Giữ bản cũ', // REVIEW
  'import.conflictKeepBoth': 'Khác, giữ cả hai', // REVIEW
  'import.conflictLater': 'Để sau', // REVIEW

  'import.undoAction': 'Hoàn tác nhập', // REVIEW
  'import.undoTitle': 'Hoàn tác lần nhập này?', // REVIEW
  'import.undoConfirmedCount': 'Xóa {count} giao dịch đã xác nhận (kể cả đã sửa)', // REVIEW
  'import.undoWaitingCount': '{count} khoản đang chờ', // REVIEW
  'import.undoBalancesRestored': 'Số dư các ví trở lại như trước khi nhập', // REVIEW
  'import.undoReplacedNote': 'Khôi phục {count} giao dịch đã bị thay thế', // REVIEW
  'import.undoOversellWarning': 'Xóa lệnh mua sẽ khiến lần bán {asset} ngày {date} vượt số đang có', // REVIEW
  'import.undoConfirm': 'Hoàn tác {count} khoản', // REVIEW
  'import.undoCancel': 'Thôi', // REVIEW
  'import.undoDone': 'Đã hoàn tác {count} khoản', // REVIEW
  'import.undoStarting': 'Đang hoàn tác…', // REVIEW
  'import.undoProgress': 'Đang hoàn tác… (đã xóa {count})', // REVIEW
  'import.undoIncomplete': 'Đã xóa {count} khoản, vẫn còn khoản chưa xóa. Bấm “Tiếp tục hoàn tác” để xóa nốt.', // REVIEW
  'import.undoContinue': 'Tiếp tục hoàn tác', // REVIEW
  'import.error.unreadable': 'Không đọc được tệp này', // REVIEW
  'import.error.empty': 'Bảng tính không có dòng nào', // REVIEW
  'import.error.tooLarge': 'Tệp quá lớn (tối đa 5 MB)', // REVIEW
  'import.fileCardHeading': 'Tệp CSV hoặc Excel (.xlsx)', // REVIEW
  'import.orDivider': 'hoặc', // REVIEW
  'import.pasteLabel': 'Dán dữ liệu từ bảng tính', // REVIEW
  'import.geminiSteps': '1. Sao chép câu lệnh · 2. Dán vào Gemini (đã bật Gmail) · 3. Tải bảng về rồi chọn tệp ở trên', // REVIEW
  'import.resumeHint': 'Chọn lại cùng tệp ở trên để gửi tiếp', // REVIEW
  'import.copyFailed': 'Không sao chép được', // REVIEW
  'import.copiedUnreadable': 'Đã sao chép các dòng lỗi', // REVIEW
  'import.field.amountStyle': 'Kiểu số tiền', // REVIEW
  'import.field.amountColumn': 'Cột số tiền', // REVIEW
  'import.field.outColumn': 'Cột tiền ra', // REVIEW
  'import.field.inColumn': 'Cột tiền vào', // REVIEW
  'import.field.walletColumn': 'Cột ví', // REVIEW
  'import.numberStyleLabel': 'Kiểu số', // REVIEW
  'import.numberStyleVi': '1.245.000', // REVIEW
  'import.numberStyleEn': '1,245,000.50', // REVIEW
  'import.dateOrderLabel': 'Kiểu ngày', // REVIEW
  'import.dateOrderDmy': 'dd/mm/yyyy', // REVIEW
  'import.dateOrderYmd': 'yyyy-mm-dd', // REVIEW
  'import.dateOrderMdy': 'mm/dd/yyyy', // REVIEW
  'import.mappingNeedDateAndAmount': 'Chọn cột Ngày và Số tiền', // REVIEW
  'import.groupWallets': 'Ví · {count}', // REVIEW
  'import.groupNoWallet': 'Chưa có ví', // REVIEW
  'import.groupTransfers': 'Ví nhận chuyển khoản · {count}', // REVIEW
  'import.groupCategories': 'Danh mục · {count}', // REVIEW
  'import.groupAssets': 'Tài sản · {count}', // REVIEW
  'import.rowCount': '{count} dòng', // REVIEW
  'import.questionWalletLabel': '“{name}”', // REVIEW
  'import.questionTransferDestLabel': 'Rút từ {name} về ví…', // REVIEW
  'import.questionCategoryExpense': 'Chi · “{name}”', // REVIEW
  'import.questionCategoryIncome': 'Thu · “{name}”', // REVIEW
  'import.questionAssetLabel': '“{name}”', // REVIEW
  'import.showMoreQuestions': 'Xem thêm {count}', // REVIEW
  'import.createWalletOption': 'Tạo ví “{name}”', // REVIEW
  'import.createCategoryOption': 'Tạo danh mục “{name}”', // REVIEW
  'import.createAssetOption': 'Tạo tài sản “{name}”', // REVIEW
  'import.createAssetConfigured': 'Tạo tài sản “{name}” ({unit}, {decimals} số lẻ)', // REVIEW
  'import.createAssetTitle': 'Tạo tài sản “{name}”', // REVIEW
  'import.createAssetUnit': 'Đơn vị', // REVIEW
  'import.createAssetDecimals': 'Số chữ số thập phân', // REVIEW
  'import.createAssetConfirm': 'Dùng tài sản này', // REVIEW
  'import.defaultAssetUnit': 'đv', // REVIEW
  'import.defaultAssetFundUnit': 'ccq', // REVIEW
  'import.defaultAssetGroup': 'Khác', // REVIEW
  'import.needWalletLaterNote': '{count} khoản sẽ cần chọn ví trong hộp chờ', // REVIEW
  'import.checkingProgress': 'Đang kiểm tra {checked} / {total} dòng…', // REVIEW
  'import.checkingLabel': 'Đang kiểm tra bảng tính…', // REVIEW
  'import.unreadableMore': '+{count} dòng nữa', // REVIEW
  'import.sendingProgressLabel': 'Tiến độ gửi vào hộp chờ', // REVIEW
  'import.inSheetHint': 'Trong bảng tính: {name}', // REVIEW
  'import.assignPrompt': 'Dùng {target} cho {count} khoản “{name}” khác?', // REVIEW
  'import.assignApply': 'Dùng cho tất cả', // REVIEW
  'import.assignDone': 'Đã áp dụng cho {count} khoản', // REVIEW
  'import.previewTitle': 'Xem trước giao dịch', // REVIEW
  'import.previewNoCategory': 'Chưa chọn danh mục', // REVIEW
  'import.previewNoWallet': 'Chưa chọn ví', // REVIEW
  'import.previewShowMore': 'Xem thêm', // REVIEW
  'import.previewShowAll': 'Xem tất cả {count}', // REVIEW
  'import.previewLineInSheet': 'Dòng {line} trong bảng tính', // REVIEW
  'import.previewUnsavedNote': 'Chưa lưu — sẽ vào hộp chờ khi gửi', // REVIEW
  'import.previewSourceLabel': 'Nguồn', // REVIEW
  'inbox.cardProgressLabel': 'Tiến độ xem lại', // REVIEW
  'inbox.cardProgressValue': '{current} / {total}', // REVIEW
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
  'common.loading': 'Đang tải…',
  'loans.contractMaturity': 'Đáo hạn hợp đồng {end}',
  'loans.recordPayment': 'Ghi khoản trả', // REVIEW

  'loans.entrySection': 'Khoản vay ngân hàng', // REVIEW
  'loans.entryPartInterest': 'Trả lãi', // REVIEW
  'loans.entryPartFee': 'Phí trả trước', // REVIEW
  'loans.entryHintInterest':
    'Tham khảo: lãi kỳ này app ước tính khoảng {amount}. Nhập số trên thông báo ngân hàng.', // REVIEW
  'loans.entrySavedSnack': 'Đã ghi khoản trả', // REVIEW
  'loans.entryClearLoan': 'Bỏ chọn khoản vay', // REVIEW
  'loans.payTo': 'Trả vào: {loan}', // REVIEW
  'loans.receiveFrom': 'Nhận từ: {loan}', // REVIEW
  'loans.pickerSection': 'Khoản vay', // REVIEW
  'loans.pickerNew': 'Khoản vay mới…', // REVIEW
  'loans.leftToPayShort': 'còn nợ {amount}', // REVIEW
  'loans.pickWalletOrLoan': 'Chọn ví hoặc khoản vay', // REVIEW
  'loans.linkLoanHint': 'Tiền vay không dùng lặp lại, thẻ hay cài đặt báo cáo', // REVIEW
  'loans.linkLoan': 'Khoản vay', // REVIEW
  'loans.linkLoanNone': 'Không gắn khoản vay', // REVIEW
  'loans.disburseMore': 'Nhận thêm tiền vay', // REVIEW
  'loans.disburseMoreTitle': 'Nhận thêm tiền vay · {loan}', // REVIEW
  'loans.disburseSave': 'Ghi vào ví', // REVIEW
  'loans.disburseSaveTo': 'Ghi {amount} vào {wallet}', // REVIEW
  'loans.disbursePreview': 'Còn nợ gốc: {before} → {after} · {wallet} +{amount}', // REVIEW
  'loans.disburseAmountMin': 'Nhập tối thiểu {min}', // REVIEW
  'loans.disburseDateBeforeStart': 'Ngày không thể trước ngày bắt đầu vay ({date})', // REVIEW
  'loans.disburseDateAfterEnd': 'Ngày này sau ngày đáo hạn khoản vay ({date})', // REVIEW
  'loans.disbursementSaved': 'Đã ghi tiền vay vào ví', // REVIEW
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
  'alloc.fundTargetFromLoan': 'Tính từ khoản vay', // REVIEW
  'alloc.fundOpenLoanFund': 'Xem quỹ nhà', // REVIEW
  'alloc.triggerModeIncome': 'Khi có khoản thu', // REVIEW
  'alloc.triggerModeDay': 'Ngày cố định mỗi tháng', // REVIEW
  'alloc.triggerDayLabel': 'Ngày trong tháng', // REVIEW
  'alloc.triggerDayDesc': 'Ngày {day} hằng tháng', // REVIEW
  'alloc.plansSectionTitle': 'Kế hoạch phân bổ', // REVIEW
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

  'category.food': 'Ăn uống',
  'category.food-dining': 'Ăn ngoài',
  'category.food-groceries': 'Đi chợ / siêu thị',
  'category.food-liquor': 'Bia rượu',
  'category.transport': 'Di chuyển',
  'category.transport-bicycle': 'Xe đạp',
  'category.transport-bus-train': 'Xe buýt / tàu',
  'category.transport-car': 'Ô tô',
  'category.transport-fuel': 'Xăng xe',
  'category.transport-hotel': 'Khách sạn',
  'category.transport-parking': 'Gửi xe',
  'category.transport-plane': 'Máy bay',
  'category.transport-taxi': 'Taxi / Grab',
  'category.entertainment': 'Giải trí',
  'category.entertainment-games': 'Trò chơi',
  'category.entertainment-movies': 'Xem phim',
  'category.entertainment-music': 'Âm nhạc',
  'category.entertainment-sports': 'Thể thao',
  'category.home': 'Nhà cửa',
  'category.home-electronics': 'Đồ điện tử',
  'category.home-furniture': 'Nội thất',
  'category.home-supplies': 'Đồ gia dụng',
  'category.home-maintenance': 'Sửa chữa',
  'category.home-mortgage': 'Trả góp nhà',
  'category.home-pets': 'Thú cưng',
  'category.home-rent': 'Tiền nhà',
  'category.home-services': 'Dịch vụ',
  'category.life': 'Cuộc sống',
  'category.life-childcare': 'Con cái',
  'category.life-clothing': 'Quần áo',
  'category.life-education': 'Học tập',
  'category.life-gifts': 'Quà tặng',
  'category.life-insurance': 'Bảo hiểm',
  'category.life-medical': 'Khám chữa bệnh',
  'category.life-taxes': 'Thuế',
  'category.bills': 'Hóa đơn',
  'category.bills-cleaning': 'Dọn dẹp',
  'category.bills-electricity': 'Điện',
  'category.bills-gas': 'Gas',
  'category.bills-trash': 'Rác',
  'category.bills-internet': 'Mạng / ĐT / TV',
  'category.bills-water': 'Nước',
  'category.general': 'Chung',
  'category.lend': 'Cho vay',
  'category.borrow': 'Đi vay',
  'category.salary': 'Lương',
  'category.bonus': 'Thưởng',
  'category.interest': 'Lãi',
  'category.other-income': 'Thu nhập khác',
  'category.investment-fee': 'Phí đầu tư', // REVIEW
  'category.dividend': 'Cổ tức', // REVIEW
  'personalEntry.depositTab': 'Gửi tiết kiệm',
  'personalEntry.depositOnlyHint': 'Trong ví tiết kiệm, tiền ra chỉ ghi là khoản gửi có kỳ hạn.', // REVIEW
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
  'reservation.renewalFunding': 'Nguồn tiền gửi',
  'reservation.carryFunding': 'Nguồn tiền chuyển',
  'reservation.releaseFunding': 'Bỏ dành riêng để thanh toán',
  'reservation.editLots': 'Chọn phần tiền sử dụng',
  'reservation.freshCash': 'Tiền chưa dành riêng',
  'reservation.newContribution': 'Tiền mới dành riêng',
  'reservation.previouslyReleased': 'Tiền đã từng dành riêng',
  'reservation.reservedFunds': 'Tiền dành riêng được dùng',
  'reservation.earnings': 'Trong đó có lãi đã nhận',
  'reservation.principalLot': 'Tiền gốc ngày {date}',
  'reservation.interestLot': 'Tiền lãi ngày {date}',
  'reservation.lotAvailable': '{source} · còn {amount}',
  'reservation.fundingLimit': 'Chọn số tiền trong phạm vi số dư và tổng giao dịch.',
  'reservation.shortfall': 'Chọn ít nhất {amount} từ tiền dành riêng.',
  'reservation.remainingReserved': 'Còn dành riêng trong ví này',
  'reservation.fundingUnavailable': 'Ví không có đủ tiền có thể chi tiêu và tiền dành riêng phù hợp.',
  'reservation.transferUnsupported': 'Giao dịch này không thể chuyển kèm tiền dành riêng.',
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
  'deposit.save': 'Lưu khoản tiết kiệm',
  'deposit.saveAmount': 'Gửi tiết kiệm · {amount}', // REVIEW
  'deposit.entrySummary': '{payer} −{amount} → ví {wallet}', // REVIEW
  'deposit.entrySummaryTerm': '{term} · lãi ước tính +{interest}', // REVIEW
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
  'deposit.savedSnack': 'Đã gửi tiết kiệm {amount} · đáo hạn {date}', // REVIEW
  'deposit.deleteBodyActive': 'Khoản gửi và giao dịch gửi tiền sẽ bị xóa; {amount} tính lại vào số dư ví.', // REVIEW
  'deposit.deleteBodyActivePaidFrom': 'Khoản gửi và giao dịch gửi tiền sẽ bị xóa; {amount} trả lại {wallet}.', // REVIEW
  'deposit.deleteBodyDone': 'Khoản gửi và các giao dịch gửi, về ví, tiền lãi sẽ bị xóa.', // REVIEW
  'deposit.rateFormat': 'Nhập lãi suất dạng 5,2', // REVIEW
  'deposit.needRate': 'Nhập lãi suất', // REVIEW
  'deposit.needEndDate': 'Chọn ngày đáo hạn', // REVIEW
  'deposit.onlyHave': 'Ví chỉ còn {balance}.', // REVIEW
  'deposit.payerOnlyHave': '{wallet} chỉ còn {balance}.', // REVIEW
  'deposit.startWay': 'Gửi tiết kiệm có kỳ hạn', // REVIEW
  'deposit.loadError': 'Chưa tải được các khoản gửi.', // REVIEW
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
  'deposit.endAfterStart': 'Ngày đáo hạn phải sau ngày gửi', // REVIEW
  'deposit.alreadyEnded': 'Đã đáo hạn: lưu xong, gốc + lãi về ví ngay (ghi ngày {date}).', // REVIEW
  'deposit.savedEndedSnack': 'Đã ghi khoản gửi đã đáo hạn · +{interest} lãi', // REVIEW
  'deposit.closedSnack': 'Đã tất toán · {amount} về ví {date}', // REVIEW
  'deposit.deletedSnack': 'Đã xóa khoản gửi', // REVIEW
  'deposit.closeDate': 'Ngày tất toán', // REVIEW
  'deposit.undoFailed': 'Không hoàn tác được. Hãy xóa khoản gửi trong ví.', // REVIEW
  'deposit.linkedNote': 'Giao dịch này thuộc một khoản gửi. Sửa hoặc xóa trong khoản gửi.', // REVIEW
  'notifications.depositSection': 'Tiết kiệm', // REVIEW
  'notifications.depositLeadLess': 'Bớt một ngày', // REVIEW
  'notifications.depositLeadMore': 'Thêm một ngày', // REVIEW
  'loans.planner.monthShort': 'Th{m}', // REVIEW

  'overview.lockedLine': '+ {amount} đang gửi tiết kiệm',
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
  'notifications.depositReminders': 'Tiết kiệm đáo hạn',
  'notifications.depositRemindersDesc': 'Nhắc trước và đúng ngày đáo hạn',
  'notifications.depositLead': 'Nhắc trước',
  'notifications.depositLeadDays': '{n} ngày',
  'notifications.depositLeadHint': 'Mặc định 5 ngày. Đúng ngày đáo hạn luôn có một lời nhắc.',
  'notFound.title': 'Không tìm thấy trang này', // REVIEW
  'notFound.body': 'Có thể link đã cũ hoặc bị gõ nhầm.', // REVIEW
  'notFound.home': 'Về trang chính', // REVIEW
  'person.settledHere': 'Bạn và {name} đã hết nợ nhau', // REVIEW
  'person.settledHereBody': 'Giữa hai bạn không còn khoản nào.', // REVIEW
  'expense.saveAndAdd': 'Lưu & thêm', // REVIEW
  'expense.saveAndAddHint': 'Lưu rồi thêm khoản chi mới', // REVIEW
  'expense.draftRestored': 'Đã khôi phục khoản chi chưa lưu.', // REVIEW
  'expense.draftDiscard': 'Bỏ', // REVIEW
  'home.startGroupTitle': 'Chia tiền cùng bạn bè', // REVIEW
  'home.startGroupBody': 'Tạo nhóm, ghi ai đã trả gì và xem ai nợ ai.', // REVIEW
  'home.startGroupCta': 'Tạo nhóm', // REVIEW
  'book.monthNet': 'Chênh lệch', // REVIEW
  'choAi.title': 'Cho ai?', // REVIEW
  'choAi.me': 'Chỉ mình tôi', // REVIEW
  'choAi.meHint': 'Sổ chi tiêu', // REVIEW
  'choAi.groups': 'Nhóm', // REVIEW
  'choAi.people': '{n} người', // REVIEW
  'choAi.multiCurrency': 'nhiều tiền tệ', // REVIEW
  'choAi.onePerson': 'Một người', // REVIEW
  'choAi.quickLedger': 'Khoản chi nhanh', // REVIEW
  'choAi.otherPerson': 'Người khác…', // REVIEW
  'choAi.turnOnBook': 'Muốn ghi chi tiêu riêng? Bật Sổ chi tiêu trong tài khoản.', // REVIEW
  'choAi.empty': 'Chưa có nhóm hay người nào', // REVIEW
  'activity.book.added': 'Bạn đã thêm {name} · {amount}', // REVIEW
  'activity.book.edited': 'Bạn đã sửa {name} · {amount}', // REVIEW
  'activity.book.deleted': 'Bạn đã xóa {name} · {amount}', // REVIEW
  'activity.book.deletedMany': 'Bạn đã xóa {count} mục · {total}', // REVIEW
  'activity.book.restored': 'Bạn đã khôi phục {name}', // REVIEW
  'activity.book.imported': 'Bạn đã nhập {count} mục · {total}', // REVIEW
  'activity.book.batchAdded': 'Bạn đã thêm {count} mục · {total}', // REVIEW
  'activity.book.undone': 'Bạn đã hoàn tác nhập {count} mục', // REVIEW
  'activity.book.auto': '{name} · {amount}', // REVIEW
  'activity.book.autoTag': 'Tự động', // REVIEW
  'activity.book.deletedTag': 'Đã xóa', // REVIEW
  'activity.book.book': 'Sổ chi tiêu', // REVIEW
  'activity.book.seeAll': 'Xem cả {count} mục trong Sổ', // REVIEW
  'activity.book.showEntries': 'Xem các mục', // REVIEW
  'activity.book.emptyBook': 'Những gì bạn thêm, sửa hay xóa trong Sổ chi tiêu từ nay sẽ hiện ở đây.', // REVIEW
  'activity.book.entryFallback': 'Mục không có ghi chú', // REVIEW
  'activity.book.srBefore': 'trước:', // REVIEW
  'activity.book.srAfter': 'sau:', // REVIEW
  'activity.book.entryDate': 'ngày {date}', // REVIEW
  'activity.book.filter.label': 'Lọc hoạt động', // REVIEW
  'activity.book.filter.all': 'Tất cả', // REVIEW
  'activity.book.filter.book': 'Sổ chi tiêu', // REVIEW
  'activity.book.filter.group': 'Nhóm', // REVIEW
  'activity.book.filter.mine': 'Của tôi', // REVIEW
  'activity.book.field.amount': 'Số tiền', // REVIEW
  'activity.book.field.wallet': 'Ví', // REVIEW
  'activity.book.field.counterpartWallet': 'Ví nhận', // REVIEW
  'activity.book.field.cashWallet': 'Trả từ / Tiền về', // REVIEW
  'activity.book.field.category': 'Danh mục', // REVIEW
  'activity.book.field.date': 'Ngày', // REVIEW
  'activity.book.field.time': 'Giờ', // REVIEW
  'activity.book.field.note': 'Ghi chú', // REVIEW
  'activity.book.field.type': 'Loại', // REVIEW
  'activity.book.field.tags': 'Thẻ', // REVIEW
  'activity.book.field.quantity': 'Số lượng', // REVIEW
};
