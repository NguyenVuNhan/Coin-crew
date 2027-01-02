import type { MessageKey } from './en';

// Vietnamese copy, reviewed 2026-11 (issue #67). House style:
// - "nhóm" for the group (trips and sport groups alike); "chuyến đi" only where the copy is about travelling.
// - "link" for a URL; "liên kết" only for linking a sign-in account.
// - "Nhấn" for tap, "Tắt" / "Bật lại" for disable / enable, "Gộp" for merge, "quản trị viên" for admin.
// - "thông tin ngân hàng" for bank details; "tôi" when the user speaks, "bạn" when we speak to them.
// - Spelling: hủy, xóa, hóa (accent on the main vowel), lowercase "nam" / "nữ" inside sentences.
export const vi: Record<MessageKey, string> = {
  'loanManual.principal': 'Gốc',
  'loanManual.interest': 'Lãi',
  'loanManual.fee': 'Phí ngân hàng',
  'loanManual.extraPrincipal': 'Trả thêm gốc',
  'loanManual.draw': 'Giải ngân bổ sung',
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
  'validation.avatarFormat': 'Hãy chọn ảnh JPEG, PNG hoặc WebP.',
  'validation.imageTooLarge': 'Ảnh này quá lớn. Hãy thử ảnh nhỏ hơn.', // REVIEW
  'validation.depositExceedsBalance': 'Số tiền gửi lớn hơn số dư ví.', // REVIEW
  'validation.depositNeedsVnd': 'Khoản gửi có kỳ hạn hiện chỉ dùng cho ví tiết kiệm VND.', // REVIEW
  'validation.depositSharesDontAddUp': 'Số tiền chia cho các khoản vay chưa bằng khoản gửi.',
  'lang.vi': 'Tiếng Việt',
  'lang.en': 'English',
  'lang.switchTo': 'Chuyển sang {lang}',
  'time.justNow': 'vừa xong',
  'time.minutesAgo': '{n} phút trước',
  'time.hoursAgo': '{n} giờ trước',
  'time.daysAgo': '{n} ngày trước',
  'pay.pickBank': 'Chọn ngân hàng của bạn',
  'pay.searchBank': 'Tìm: vcb, techcom, Á Châu…',
  'pay.recentBank': 'Dùng gần đây',
  'pay.popularBanks': 'Phổ biến',
  'pay.noBankMatch': 'Không tìm thấy ngân hàng "{q}"',
  'landing.signIn': 'Đăng nhập bằng Google',
  'trips.archived': 'đã lưu trữ',
  'account.label': 'Tài khoản',
  'account.language': 'Ngôn ngữ',
  'account.changePhoto': 'Đổi ảnh đại diện',
  'account.cropTitle': 'Cắt & chỉnh ảnh đại diện',
  'account.zoom': 'Thu phóng',
  'account.savePhoto': 'Lưu ảnh',
  'account.removePhoto': 'Xóa ảnh',
  'account.editProfile': 'Sửa hồ sơ',
  'account.app': 'Ứng dụng',
  'account.displayName': 'Tên hiển thị',
  'account.gender': 'Giới tính',
  'account.book': 'Sổ chi tiêu', // REVIEW
  'account.useBook': 'Dùng Sổ chi tiêu',
  'account.bookHint': 'Tiền của riêng bạn, cùng chỗ với các nhóm',
  'account.bookBeta': 'Thử nghiệm', // REVIEW
  'account.reloadData': 'Tải lại dữ liệu', // REVIEW
  'account.reloadDataStarted': 'Đang tải lại dữ liệu…', // REVIEW
  'trips.accountAria': 'Tài khoản',
  'trips.signOut': 'Đăng xuất',
  'home.totalOwe': 'Bạn nợ {amount}',
  'people.quickLedger': 'Khoản chi nhanh', // REVIEW
  'history.notApproved': 'Chờ duyệt',
  'people.genderMale': 'Nam',
  'people.genderFemale': 'Nữ',
  'create.presetTrip': 'Chuyến đi / Chi tiêu chung',
  'create.presetSport': 'Nhóm thể thao',
  'dataSharing.title': "Chia sẻ dữ liệu", // REVIEW
  'dataSharing.allOff': "Đang tắt", // REVIEW
  'dataSharing.someOn': "Đang bật {n}", // REVIEW
  'dataSharing.intro': "Tất cả đều tắt sẵn. CoinCrew vẫn dùng được khi bạn tắt hết.", // REVIEW
  'dataSharing.messagesTitle': "Đọc tin ngân hàng bằng AI", // REVIEW
  'dataSharing.messagesBody': "Tin nào CoinCrew chưa đọc được sẽ gửi tới Google hoặc Groq để đọc. Chúng tôi cố che tên, số tài khoản và số dư, nhưng có thể còn sót.", // REVIEW
  'dataSharing.picturesTitle': "Đọc ảnh đặt sân bằng AI", // REVIEW
  'dataSharing.picturesBody': "Khi bạn chọn ảnh đặt sân để tự điền, cả tấm ảnh được gửi tới Google, không che gì. Ảnh có thể có thông tin của người khác, chỉ gửi khi họ đồng ý.", // REVIEW
  'dataSharing.samplesTitle': "Gửi mẫu tin cho đội CoinCrew", // REVIEW
  'dataSharing.samplesBody': "Tin lạ hoặc đọc sai được che bớt rồi lưu vào Google Sheet của đội để đọc đúng hơn. Có thể còn sót thông tin. Mẫu đã gửi không lấy lại được.", // REVIEW
  'dataSharing.notInUse': "Hiện chưa dùng, nên chưa gửi gì đi.", // REVIEW
  'dataSharing.noTraining': "Google và Groq không dùng dữ liệu này để huấn luyện AI, nhưng có thể giữ một thời gian để chống lạm dụng.", // REVIEW
  'dataSharing.never': "Ảnh tin ngân hàng, hóa đơn và sao kê không bao giờ được gửi cho AI. Đừng chọn chúng làm ảnh đặt sân.", // REVIEW
  'dataSharing.notCovered': "Không gồm: máy chủ CoinCrew, đăng nhập, thông báo và email, góp ý, những gì bạn tự chia sẻ, và những gì người khác trong nhóm gửi.", // REVIEW
  'dataSharing.againTitle': "Chọn lại việc chia sẻ dữ liệu", // REVIEW
  'dataSharing.againBody': "Lời giải thích cũ chưa đúng: có thông tin chưa che được hết. Chúng tôi đã tắt chia sẻ cho đến khi bạn chọn lại.", // REVIEW
  'dataSharing.againOpen': "Xem lựa chọn", // REVIEW
  'dataSharing.againKeepOff': "Để tắt", // REVIEW
  'dataSharing.askTitle': "Gửi ảnh này tới Google để tự điền?", // REVIEW
  'dataSharing.askAllow': "Cho phép đọc ảnh", // REVIEW
  'dataSharing.askAttach': "Chỉ đính kèm ảnh", // REVIEW

  'privacy.title': 'Thông báo quyền riêng tư',
  'privacy.summary.badge': '🌱 Tóm tắt nhanh',
  'privacy.summary.readTime': 'Đọc trong 30 giây',
  'privacy.summary.lead': "CoinCrew lưu tên, khoản chi và thông tin ngân hàng để giúp các nhóm chia tiền và tạo mã VietQR. Nếu bạn dùng Sổ chi tiêu, chúng tôi cũng lưu khoản thu chi và tin ngân hàng bạn cho nhập. Chúng tôi không bán dữ liệu, không chạy quảng cáo, và bạn có thể xóa dữ liệu của mình bất cứ lúc nào.", // REVIEW
  'privacy.sectionLabel': 'Chi tiết theo quy định (Nghị định 13/2023 & Luật Bảo vệ dữ liệu cá nhân 2026)',
  'privacy.sections.operator.title': '1. Đơn vị vận hành',
  'privacy.sections.operator.body': 'CoinCrew (Tiền Đâu) được vận hành độc lập, là công cụ giúp nhóm chia chi phí và tạo mã VietQR để các thành viên chuyển khoản trực tiếp cho nhau.',
  'privacy.sections.data.title': '2. Dữ liệu thu thập & phân loại',
  'privacy.sections.data.basicLabel': 'Dữ liệu cá nhân cơ bản',
  'privacy.sections.data.basicBody': 'Tên và địa chỉ email khi đăng nhập bằng Google, hoặc Zalo user ID, tên hiển thị và ảnh đại diện khi đăng nhập bằng Zalo (Zalo không chia sẻ số điện thoại của bạn); tên nhóm, tên người tham gia, lịch sử chi tiêu và thanh toán.',
  'privacy.sections.data.sensitiveLabel': 'Dữ liệu cá nhân nhạy cảm (Điều 2.4 NĐ 13/2023/NĐ-CP)',
  'privacy.sections.data.sensitiveBody': 'Tên ngân hàng (hoặc mã BIN), số tài khoản và tên chủ tài khoản dùng để tạo mã chuyển khoản VietQR. Người nhập thông tin ngân hàng thay cho người khác phải được người đó đồng ý.',
  'privacy.sections.pictures.body': 'Đối chiếu với ngân hàng. Ảnh bạn chọn được đọc ngay trên máy của bạn và không được tải lên. Số dư và số tài khoản đầy đủ cũng không rời khỏi máy. CoinCrew lưu trên máy chủ của mình các thông báo đọc được (ngày giờ, số tiền, tiền vào hay ra, 4 số cuối tài khoản, mã giao dịch và nội dung ngân hàng ghi) và kết quả đối chiếu. Các thông báo này được xóa trong vòng 90 ngày. Các khoản cần chọn lại danh mục vẫn còn trong danh sách, nhưng không còn nội dung ngân hàng ghi. Tên cửa hàng của khoản quẹt thẻ vẫn là tên của khoản đó trong sổ của bạn. Số lượng, phần chênh lệch và mốc đã đối chiếu được giữ đến khi bạn xóa. Bạn có thể xóa ngay từng lần hoặc tất cả ở trang Nhập giao dịch. Chúng tôi không gửi những dữ liệu này cho Google, Groq hay công ty nào khác để đọc.', // REVIEW
  'privacy.sections.sharing.title': '3. Ai thấy thông tin của bạn?',
  'privacy.sections.sharing.body': "Thành viên cùng nhóm có thể xem tên và các khoản chi. Thông tin tài khoản ngân hàng của bạn hiện cho người cần chuyển tiền cho bạn. Khi hóa đơn thể thao do bạn trả được gửi vào nhóm chat, ảnh xem trước có mã VietQR với số tài khoản của bạn, ai có link đều thấy.", // REVIEW
  'privacy.sections.processors.title': '4. Hạ tầng lưu trữ & bên thứ ba',
  'privacy.sections.processors.body': "Dữ liệu được lưu trên hạ tầng của Cloudflare. Đăng nhập do Google và Zalo cung cấp. Thông báo đẩy đi qua dịch vụ của hãng điện thoại hoặc trình duyệt; email, khi có dùng, đi qua Resend. Góp ý bạn gửi được lưu trong Google Sheet của đội CoinCrew. Chỉ khi bạn bật trong Chia sẻ dữ liệu: tin ngân hàng chưa đọc được gửi tới Google hoặc Groq, ảnh đặt sân gửi tới Google, và mẫu tin lưu vào Google Sheet của đội. Máy chủ có thể đặt ngoài Việt Nam.", // REVIEW
  'privacy.sections.risks.title': '5. Rủi ro ngoài ý muốn',
  'privacy.sections.risks.body': 'Bất kỳ ai có link tham gia nhóm (/j/...) đều có thể xem lịch sử chi tiêu của nhóm. Việc chuyển khoản đúng người phụ thuộc vào thông tin tài khoản do người dùng nhập.',
  'privacy.sections.retention.title': '6. Thời gian lưu trữ dữ liệu',
  'privacy.sections.retention.body': 'Dữ liệu được lưu cho đến khi bạn xóa nhóm, xóa thông tin ngân hàng hoặc yêu cầu xóa tài khoản.',
  'accountDelete.row': 'Xóa tài khoản', // REVIEW
  'accountDelete.hold': 'Giữ 2 giây (phím cách hoặc Enter)', // REVIEW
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
  'trip.you': 'Bạn',
  'split.equal': 'chia đều {n} người',
  'split.amounts': 'theo số tiền',
  'split.percent': 'theo phần trăm',
  'split.shares': 'theo số phần',
  'split.adjust': 'có điều chỉnh',
  'split.sport': 'chia theo buổi chơi',
  'expenseForm.amountInvalid': 'Nhập số tiền, ví dụ 180.000, 50k hoặc 1,5tr.',
  'expenseForm.add': 'Thêm khoản chi',
  'sport.planSession': 'Lên lịch buổi chơi',
  'transfers.showAll': 'Xem tất cả',
  'transfers.showMine': 'Chỉ của tôi',
  'share.copied': 'Đã sao chép',
  'share.imageTitle': 'Lưu ảnh',
  'share.longPress': 'Nhấn giữ ảnh (2 giây) để lưu về máy hoặc chia sẻ thẳng vào nhóm Zalo',
  'share.messageCopied': 'Đã sao chép tin nhắn — dán vào nhóm Zalo',
  'share.copyMessage': 'Sao chép tin nhắn',
  'share.openInBrowser': 'Không lưu được? Nhấn ⋯ → Mở bằng trình duyệt',
  'share.imageFailed': 'Không tạo được ảnh.',
  'people.remove': 'Xóa',
  'activity.empty': 'Chưa có hoạt động nào.',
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
  'bankForm.title': 'Thông tin ngân hàng của bạn',
  'bankForm.privacyLink': 'thông báo quyền riêng tư',
  'rows.swipeHint': 'Vuốt sang trái hoặc nhấn vào dòng để xem thêm tùy chọn',
  'signIn.zalo': 'Đăng nhập bằng Zalo',
  'signIn.googleInZalo': 'Đã dùng Google trước đây? Nhấn ⋯ → Mở bằng trình duyệt để đăng nhập Google, rồi liên kết Zalo trong menu tài khoản.',
  'signIn.zaloContinue': 'Tiếp tục với tài khoản Zalo',
  'signIn.zaloDeclined': 'Cần tên và ảnh Zalo của bạn để tạo tài khoản.',
  'signIn.zaloGoogleWarning': 'Bạn đã dùng CoinCrew bằng Google? Hãy liên kết Zalo trên bản web trước.',
  'who.signInTitle': 'Đăng nhập',
  'activity.bankSet': '{actor} đã lưu thông tin ngân hàng của {name}',
  'activity.bankRemoved': '{actor} đã xóa thông tin ngân hàng của {name}',
  'activity.action.bank_set': 'đã lưu thông tin ngân hàng',
  'activity.action.bank_removed': 'đã xóa thông tin ngân hàng',
  'activity.paymentArrived': '{actor} báo đã nhận được một khoản thanh toán · {amount}',
  'activity.action.payment_arrived': 'báo đã nhận được một khoản thanh toán',
  'activity.adminPromoted': '{actor} đã đặt {name} làm quản trị viên nhóm',
  'activity.adminDemoted': '{actor} đã gỡ quyền quản trị viên của {name}',
  'activity.action.admin_promoted': 'đã đặt một quản trị viên nhóm',
  'activity.action.admin_demoted': 'đã gỡ một quản trị viên nhóm',
  'activity.expenseRolledBack': '{actor} đã khôi phục "{description}"',
  'activity.action.expense_rolled_back': 'đã khôi phục một khoản chi',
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
  'merge.confirmTitle': 'Gộp tài khoản?',
  'merge.confirm': 'Gộp tài khoản',
  'entry.tabs': 'Bạn đang thêm gì?',
  'entry.expense': 'Khoản chi',
  'entry.income': 'Thu quỹ',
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
  'nav.home': 'Trang chủ', // REVIEW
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
  'feedback.contactMe': "Có thể liên hệ với tôi về việc này (sẽ chia sẻ tên và email của bạn)", // REVIEW
  'feedback.contactField': 'Tên hoặc Zalo của bạn',
  'feedback.send': 'Gửi',
  'feedback.thanks': 'Cảm ơn bạn — chúng mình đọc mọi góp ý.',
  'feedback.error': 'Chưa gửi được. Vui lòng thử lại.',
  'feedback.rateLimited': 'Bạn vừa gửi nhiều quá — thử lại sau nhé.',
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
  'request.copied': 'Đã sao chép tin nhắn. Dán vào tin nhắn hoặc nhóm chat nhé.',
  'share.pcHint': 'Nhấp chuột phải vào ảnh để sao chép hoặc lưu, rồi dán vào tin nhắn hoặc nhóm chat.',
  'wallet.beforeStart': 'Trước ngày bắt đầu ví', // REVIEW
  'walletForm.pickCurrency': 'Chọn tiền tệ', // REVIEW
  'walletForm.searchCurrency': 'Tìm mã hoặc tên tiền tệ...', // REVIEW
  'walletForm.popularCurrencies': 'Phổ biến', // REVIEW
  'walletForm.allCurrencies': 'Tất cả tiền tệ', // REVIEW
  'walletForm.noCurrencyMatch': 'Không tìm thấy tiền tệ phù hợp', // REVIEW
  'walletForm.noIconMatch': 'Không tìm thấy biểu tượng phù hợp', // REVIEW
  'addMenu.expense': 'Khoản chi', // REVIEW
  'addMenu.income': 'Khoản thu', // REVIEW
  'addMenu.transfer': 'Chuyển tiền', // REVIEW
  'personalEntry.tabs': 'Loại giao dịch', // REVIEW
  'personalEntry.expense': 'Chi', // REVIEW
  'personalEntry.income': 'Thu', // REVIEW
  'personalEntry.transfer': 'Chuyển tiền', // REVIEW
  'personalEntry.recentCategoriesTap': 'Danh mục gần đây · chạm để chọn', // REVIEW
  'personalEntry.allCategories': 'Tất cả', // REVIEW
  'personalEntry.wallet': 'Ví', // REVIEW
  'personalEntry.toWallet': 'Đến ví', // REVIEW
  'personalEntry.pickWallet': 'Chọn ví', // REVIEW
  'personalEntry.date': 'Ngày', // REVIEW
  'personalEntry.note': 'Ghi chú', // REVIEW
  'personalEntry.notePlaceholder': 'Thêm ghi chú', // REVIEW
  'personalEntry.tags': 'Thẻ', // REVIEW
  'personalEntry.tagsPlaceholder': 'Thêm thẻ...', // REVIEW
  'personalEntry.removeTag': 'Xóa thẻ {name}', // REVIEW
  'personalEntry.excludeFromReports': 'Không tính vào báo cáo', // REVIEW
  'personalEntry.moreCategories': 'Tất cả',
  'personalEntry.pickCategory': 'Tất cả danh mục', // REVIEW
  'personalEntry.categoryLine': 'Danh mục', // REVIEW
  'personalEntry.save': 'Lưu', // REVIEW
  'personalEntry.deleteDigit': 'Xóa', // REVIEW
  'personalEntry.hideKeypad': 'Ẩn bàn phím', // REVIEW
  'personalEntry.amountLabel': 'Số tiền: {amount}', // REVIEW
  'personalEntry.amountBoxLabel': 'Số tiền', // REVIEW
  'personalEntry.saved': 'Đã lưu', // REVIEW
  'personalEntry.smallAmountTitle': 'Số tiền này đúng chưa?', // REVIEW
  'personalEntry.smallAmountBody': 'Bạn đang lưu {amount}.', // REVIEW
  'personalEntry.smallAmountMultiply': 'Lưu {amount}', // REVIEW
  'personalEntry.smallAmountKeep': 'Lưu {amount}', // REVIEW
  'personalEntry.buyAsset': 'Mua tài sản', // REVIEW
  'personalEntry.sellAsset': 'Bán tài sản', // REVIEW
  'personalEntry.asset': 'Tài sản', // REVIEW
  'personalEntry.pickAsset': 'Chọn tài sản', // REVIEW
  'personalEntry.quantity': 'Số lượng', // REVIEW
  'personalEntry.addAsset': 'Thêm tài sản', // REVIEW
  'personalEntry.searchAssets': 'Tìm tài sản...', // REVIEW
  'personalEntry.noAssets': 'Chưa có tài sản nào', // REVIEW
  'personalEntry.paidFrom': 'Trả từ', // REVIEW
  'personalEntry.moneyGoesTo': 'Tiền về', // REVIEW
  'personalEntry.cashInWallet': 'Tiền trong ví {wallet}', // REVIEW
  'personalEntry.cashLeft': 'còn {amount}', // REVIEW
  'personalEntry.amountInvalid': 'Kiểm tra lại số tiền',
  'transactions.allLink': 'Tất cả', // REVIEW
  'transactions.spendingNetLabel': 'Chi tiêu', // REVIEW
  'transactions.netLabel': 'Thu chi', // REVIEW
  'transactions.withPeople': 'Với {names}', // REVIEW
  'transactions.yourShare': 'phần của bạn', // REVIEW
  'transactions.filterTitle': 'Lọc giao dịch', // REVIEW
  'transactions.searchLabel': 'Tìm kiếm', // REVIEW
  'transactions.categoryLabel': 'Danh mục', // REVIEW
  'transactions.clearAll': 'Xóa tất cả', // REVIEW
  'transactions.rangeFromAfterTo': 'Ngày bắt đầu phải trước ngày kết thúc', // REVIEW
  'transactions.rangeTooLong': 'Chọn tối đa 1 năm', // REVIEW
  'transactions.backToFilters': 'Quay lại bộ lọc', // REVIEW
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
  'transactions.otherCategory': 'Khác', // REVIEW
  'transactions.detailTitle': 'Chi tiết giao dịch', // REVIEW
  'transactions.edit': 'Sửa', // REVIEW
  'transactions.delete': 'Xóa', // REVIEW
  'transactions.deleteConfirmTitle': 'Xóa giao dịch?', // REVIEW
  'transactions.deleted': 'Đã xóa', // REVIEW
  'transactions.removeFilter': 'Xóa bộ lọc {label}', // REVIEW
  'transactions.directionTo': '→ {wallet}', // REVIEW
  'transactions.directionFrom': '← {wallet}', // REVIEW
  'transactions.buyAssetTitle': 'Mua {asset}', // REVIEW
  'transactions.sellAssetTitle': 'Bán {asset}', // REVIEW
  'transactions.transfersAndSettleUp': 'Chuyển khoản & Trả nợ', // REVIEW
  'groupRow.yourShare': 'phần của bạn', // REVIEW
  'groupRow.youPaid': 'Bạn trả {total} · {rest} mọi người nợ bạn', // REVIEW
  'groupRow.youPaidShort': 'Trả trước {total}', // REVIEW
  'groupRow.paidBy': '{name} trả', // REVIEW
  'groupRow.fund': 'Vào quỹ nhóm', // REVIEW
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
  'groupRow.pendingShort': 'Chưa tính', // REVIEW
  'groupRow.openInGroup': 'Xem trong nhóm', // REVIEW
  'groupRow.sheetTitle': 'Khoản từ nhóm', // REVIEW
  'groupRow.editInGroup': 'Số tiền và người chia chỉ sửa được trong nhóm.', // REVIEW
  'groupRow.deleteConfirmBody': 'Khoản chi này sẽ bị xóa ngay và không thể hoàn tác.', // REVIEW
  'filters.group': 'Nhóm', // REVIEW
  'filters.showGroupRows': 'Hiện khoản từ nhóm', // REVIEW
  'filters.hidingGroupRows': 'Đã ẩn khoản từ nhóm', // REVIEW
  'categories.hiddenBadge': 'Đã ẩn', // REVIEW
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
  'loanDebt.splitMismatch': 'Cách chia chưa khớp với số tiền', // REVIEW
  'entryDate.today': 'Hôm nay', // REVIEW
  'entryDate.title': 'Ngày và giờ', // REVIEW
  'entryDate.twoDaysAgo': 'Hôm kia', // REVIEW
  'entryDate.previousMonth': 'Tháng trước', // REVIEW
  'entryDate.nextMonth': 'Tháng sau', // REVIEW
  'entryDate.previousYear': 'Năm trước', // REVIEW
  'entryDate.nextYear': 'Năm sau', // REVIEW
  'entryDate.time': 'Giờ', // REVIEW
  'entryDate.timeHint': 'Giờ theo dạng 24 giờ, ví dụ 1430', // REVIEW
  'entryDate.now': 'Bây giờ', // REVIEW
  'entryDate.oneHourAgo': '1 giờ trước', // REVIEW
  'entryDate.twoHoursAgo': '2 giờ trước', // REVIEW
  'entryDate.noTime': 'Không ghi giờ', // REVIEW
  'entryDate.morning': 'Sáng', // REVIEW
  'entryDate.noon': 'Trưa', // REVIEW
  'entryDate.afternoon': 'Chiều', // REVIEW
  'entryDate.evening': 'Tối', // REVIEW
  'entryDate.future': 'Ngày này chưa tới. Số dư ví sẽ đổi ngay khi bạn lưu.', // REVIEW
  'entryDate.done': 'Xong', // REVIEW
  'entryDate.yesterday': 'Hôm qua', // REVIEW
  'entryDate.rowLabel': 'Ngày: {value}', // REVIEW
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
  'assets.name': 'Tên', // REVIEW
  'assets.unit': 'Đơn vị', // REVIEW
  'assets.group': 'Nhóm', // REVIEW
  'assets.otherGroup': 'Nhóm khác', // REVIEW
  'assets.otherGroupPlaceholder': 'Nhập tên nhóm', // REVIEW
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
  'assets.stepLot': 'lẻ đến {step}', // REVIEW
  'wallet.cashRow': 'Tiền mặt', // REVIEW
  'entry.choAi': 'Cho ai', // REVIEW
  'entry.required': 'bắt buộc', // REVIEW
  'entry.whatFor': 'Cho việc gì',
  'entry.noteRequiredPlaceholder': 'Ví dụ: Cà phê',
  'entry.groupSummaryEveryone': '{group} · cả nhóm ({n})',
  'entry.groupSummaryCount': '{group} · {n}/{total}',
  'entry.groupSavedPending': 'Đã gửi vào {group} chờ duyệt',
  'entry.groupLoadingReason': 'Đang tải thành viên nhóm…',
  'entry.me': 'Bạn', // REVIEW
  'entry.notFromWallet': 'Không trừ ví',
  'entry.noteSuggestUsual': 'Hay dùng', // REVIEW
  'entry.noteSuggestUsualCategory': 'Hay dùng với {name}', // REVIEW
  'entry.noteSuggestUsualGroup': 'Hay dùng trong {name}', // REVIEW
  'entry.noteSuggestMatch': 'Khớp với “{q}”', // REVIEW
  'entry.noteUses': '{n} lần · {category}', // REVIEW
  'entry.noteUsesOnly': '{n} lần', // REVIEW
  'entry.categoryFromNote': 'theo ghi chú', // REVIEW
  'entry.groupRow': 'Nhóm', // REVIEW
  'visibility.walletSheetTitle': 'Danh mục của ví', // REVIEW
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
  'reports.spent': 'Đã chi', // REVIEW
  'reports.income': 'Đã thu', // REVIEW
  'reports.net': 'Chênh lệch', // REVIEW
  'reports.legendIncome': 'Thu', // REVIEW
  'reports.legendExpense': 'Chi', // REVIEW
  'reports.noExpenseCategory': 'Chưa có chi tiêu trong kỳ', // REVIEW
  'reports.noIncomeCategory': 'Chưa có thu nhập trong kỳ', // REVIEW
  'reports.uncategorized': 'Chưa phân loại', // REVIEW
  'categories.mergeInto': 'Gộp vào…', // REVIEW
  'budgets.left': 'còn lại', // REVIEW
  'budgets.overLabel': 'vượt mức', // REVIEW
  'budgets.formCurrency': 'Tiền tệ', // REVIEW
  'events.openRange': 'Từ {date} · chưa có ngày kết thúc', // REVIEW
  'recurring.title': 'Định kỳ', // REVIEW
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
  'recurring.markLabel': 'Lặp lại', // REVIEW
  'recurring.unitCapDay': 'Ngày', // REVIEW
  'recurring.unitCapMonth': 'Tháng', // REVIEW
  'recurring.done': 'Xong', // REVIEW
  'inbox.confirmOne': 'Xác nhận', // REVIEW
  'inbox.recurringCheckin': 'Kiểm tra khoản lặp lại', // REVIEW
  'inbox.reviewAllocBatch': 'Xem các khoản chuyển', // REVIEW
  'inbox.toastConfirmed': 'Đã xác nhận giao dịch', // REVIEW
  'inbox.toastRestored': 'Đã khôi phục về danh sách chờ', // REVIEW
  'inbox.viewRaw': 'Xem tin gốc', // REVIEW
  'inbox.pickCategory': 'Chọn danh mục', // REVIEW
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
  'fx.rateFarOff': 'Tỷ giá này khác xa mức thường gặp {rate}. Kiểm tra lại chiều quy đổi.', // REVIEW
  'fx.ratePairSummary': '1 {left} = {rate} {right}', // REVIEW
  'fx.ratePairApproxSummary': '1 {left} ≈ {rate} {right}', // REVIEW
  'fx.rateFactLabel': 'Tỷ giá', // REVIEW
  'fx.rateSummary': '1 {code} = {rate}', // REVIEW
  'fx.rateApproxSummary': '1 {code} ≈ {rate}', // REVIEW
  'activity.multiCurrencyEnabled': '{actor} đã bật nhiều loại tiền', // REVIEW
  'activity.multiCurrencyDisabled': '{actor} đã tắt nhiều loại tiền', // REVIEW
  'activity.action.multi_currency_changed': 'đã đổi cài đặt tiền tệ', // REVIEW
  'activity.groupRenamed': '{actor} đã đổi tên nhóm: {from} → {to}',
  'activity.action.group_renamed': 'đã đổi tên nhóm',
  'alloc.paydayAction': 'Xem gợi ý {amount}', // REVIEW
  'alloc.plannedSuggestionTitle': 'Gợi ý phân bổ', // REVIEW
  'alloc.plannedTransferTitle': 'Chuyển {amount} → {wallet}', // REVIEW
  'alloc.inUse': 'Đang dùng',
  'alloc.triggerDesc': 'Có khoản thu “{category}” vào {wallet}', // REVIEW
  'import.entryAction': 'Nhập giao dịch', // REVIEW
  'import.buyLabel': 'Mua', // REVIEW
  'import.sellLabel': 'Bán', // REVIEW
  'common.loading': 'Đang tải…',
  'loans.pickerSection': 'Khoản vay', // REVIEW
  'loans.pickerNew': 'Khoản vay mới…', // REVIEW
  'loans.leftToPayShort': 'còn nợ {amount}', // REVIEW
  'loans.pickWalletOrLoan': 'Chọn ví hoặc khoản vay', // REVIEW
  'alloc.triggerDayDesc': 'Ngày {day} hằng tháng', // REVIEW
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
  'savings.returned': 'Tiết kiệm về ví', // REVIEW
  'savings.principalAndInterest': 'Gốc + lãi', // REVIEW
  'savings.plusInterest': '+{amount} lãi', // REVIEW
  'deposit.save': 'Lưu khoản tiết kiệm',
  'deposit.onlyHave': 'Ví chỉ còn {balance}.', // REVIEW
  'deposit.payerOnlyHave': '{wallet} chỉ còn {balance}.', // REVIEW
  'deposit.loadError': 'Chưa tải được các khoản gửi.', // REVIEW
  'deposit.endAfterStart': 'Ngày đáo hạn phải sau ngày gửi', // REVIEW
  'notifications.depositSection': 'Tiết kiệm', // REVIEW
  'notifications.depositLeadLess': 'Bớt một ngày', // REVIEW
  'notifications.depositLeadMore': 'Thêm một ngày', // REVIEW
  'notifications.depositReminders': 'Tiết kiệm đáo hạn',
  'notifications.depositRemindersDesc': 'Nhắc trước và đúng ngày đáo hạn',
  'notifications.depositLead': 'Nhắc trước',
  'notifications.depositLeadDays': '{n} ngày',
  'notifications.depositLeadHint': 'Mặc định 5 ngày. Đúng ngày đáo hạn luôn có một lời nhắc.',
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
  'activity.book.book': 'Sổ chi tiêu', // REVIEW
  'activity.book.entryDate': 'ngày {date}', // REVIEW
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
  'guest.becomeMember': 'Đăng nhập bằng Google để trở thành thành viên',
  'guest.becomeMemberZalo': 'Đăng nhập bằng Zalo để trở thành thành viên',
};
