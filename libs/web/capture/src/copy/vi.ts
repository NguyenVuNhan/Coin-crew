import type { en } from './en';

// Vietnamese copy only this library uses. House style: the top of libs/web/i18n/src/vi.ts.
export const vi: Record<keyof typeof en, string> = {
  'inbox.title': 'Chờ xác nhận', // REVIEW
  'inbox.recurringLink': 'Quy tắc định kỳ', // REVIEW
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
  'inbox.confirmSelected': 'Xác nhận {count} khoản', // REVIEW
  'inbox.confirmSelected_one': 'Xác nhận {count} khoản', // REVIEW
  'inbox.dismiss': 'Bỏ qua', // REVIEW
  'inbox.restore': 'Khôi phục', // REVIEW
  'inbox.confirmNotPayment': 'Đúng, không phải', // REVIEW
  'inbox.editMore': 'Sửa thêm', // REVIEW
  'inbox.sourceRecurring': 'Lặp lại', // REVIEW
  'inbox.allocTransfer': 'Chuyển tiền phân bổ', // REVIEW
  'inbox.allocTransferTo': 'Chuyển tiền phân bổ vào {wallet}', // REVIEW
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
  'inbox.emptyAction': 'Cài đặt Tự động nhập', // REVIEW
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
  'inbox.toastDismissed': 'Đã bỏ qua khoản này', // REVIEW
  'inbox.toastDupSame': 'Đã gộp khoản trùng', // REVIEW
  'inbox.toastDupDifferent': 'Đã giữ cả hai khoản', // REVIEW
  'inbox.rawSheetTitle': 'Tin nhắn gốc', // REVIEW
  'inbox.rawUnavailable': 'Không còn nội dung tin gốc.', // REVIEW
  'inbox.clueLine': '{total} lần gần nhất ở {merchant}: {category}', // REVIEW
  'inbox.clueLineBucket': '{total} lần gần nhất {bucket} ở {merchant}: {category}', // REVIEW
  'inbox.bucket.morning': 'buổi sáng', // REVIEW
  'inbox.bucket.midday': 'buổi trưa', // REVIEW
  'inbox.bucket.evening': 'buổi tối', // REVIEW
  'inbox.bucket.night': 'ban đêm', // REVIEW
  'inbox.pickWallet': 'Chọn ví', // REVIEW
  'inbox.fxEstimate': 'Ước tính từ tỷ giá gần nhất cho {original}', // REVIEW
  'inbox.fxNoRate': 'Khoản ngoại tệ {original} — nhập số tiền theo ví {currency}', // REVIEW
  'inbox.foreignAmountPlaceholder': 'Nhập số VND', // REVIEW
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
  'inbox.doneTitle': 'Xong hết!', // REVIEW
  'inbox.doneConfirmed': 'Đã xác nhận {count} khoản trong phiên này.', // REVIEW
  'inbox.doneConfirmed_one': 'Đã xác nhận {count} khoản trong phiên này.', // REVIEW
  'inbox.doneBody': 'Không còn khoản nào đang chờ xác nhận.', // REVIEW
  'inbox.reviewSkipped': '{count} khoản để sau · Xem lại', // REVIEW
  'inbox.reviewSkipped_one': '{count} khoản để sau · Xem lại', // REVIEW
  'inbox.backToBook': 'Về sổ chi tiêu', // REVIEW
  'captureKeys.title': 'Tự động nhập', // REVIEW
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
  'androidSetup.title': 'Cài cho Android', // REVIEW
  'androidSetup.intro': 'Làm lần lượt. Bước 4 và 5 được đánh dấu khi tin thử đến.', // REVIEW
  'androidSetup.done': 'Đã xong', // REVIEW
  'androidSetup.appsTitle': 'Chọn app', // REVIEW
  'androidSetup.appsHint': 'Đánh dấu app ngân hàng, ví mà CoinCrew sẽ đọc thông báo.', // REVIEW
  'androidSetup.appsSummary': '{count} app: {names}', // REVIEW
  'androidSetup.appsDone': 'Xong', // REVIEW
  'androidSetup.appsMore': 'Xem thêm {count} app', // REVIEW
  'androidSetup.appsSaving': 'Đang lưu…', // REVIEW
  'androidSetup.appsSaved': 'Đã lưu', // REVIEW
  'androidSetup.appsSavedNoReimport': 'Đã lưu. Không cần tải lại file.', // REVIEW
  'androidSetup.consentTitle': 'Chia sẻ dữ liệu', // REVIEW
  'androidSetup.consentHint': 'Chọn xem CoinCrew có được dùng AI và gửi mẫu tin được che bớt để đọc tốt hơn không.', // REVIEW
  'androidSetup.consentPair': 'AI: {ai} · Mẫu tin: {samples}', // REVIEW
  'androidSetup.answerOn': 'Bật', // REVIEW
  'androidSetup.answerOff': 'Tắt', // REVIEW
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
  'captureIphone.intro': 'Tạo phím tắt để mỗi lần chạm Apple Pay, giao dịch tự vào mục Chờ xác nhận.', // REVIEW
  'captureIphone.addShortcutBtn': 'Thêm phím tắt', // REVIEW
  'captureIphone.shortcutBlockedCopied': 'Zalo không mở được Phím tắt. Đã sao chép link, dán vào Safari để thêm phím tắt.', // REVIEW
  'captureIphone.shortcutBlocked': 'Zalo không mở được Phím tắt. Hãy mở trang này bằng Safari để thêm phím tắt.', // REVIEW
  'captureIphone.step1Title': 'Tạo khóa nhập tự động', // REVIEW
  'captureIphone.step1Body': 'Quay lại màn hình Tự động nhập, tạo khóa mới (ví dụ "Phím tắt iPhone") và sao chép ngay.', // REVIEW
  'captureIphone.step1Link': 'Mở Tự động nhập', // REVIEW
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
  'captureIphone.step4Body': 'Chạm thanh toán bằng Apple Pay. Giao dịch sẽ hiện trong mục Chờ xác nhận để bạn kiểm tra.', // REVIEW
  'captureIphone.openInbox': 'Mở Chờ xác nhận', // REVIEW
  'captureIphone.limitsTitle': 'Giới hạn trên iPhone', // REVIEW
  'captureIphone.limitsBody': 'iOS chỉ cho phép Phím tắt chạy khi chạm Apple Pay, không đọc được thông báo từ ứng dụng ngân hàng. Với giao dịch chuyển khoản, bạn có thể nhập từ bảng tính sao kê.', // REVIEW
  'captureIphone.limitsImport': 'Nhập bảng tính', // REVIEW
  'captureIphone.copy': 'Sao chép', // REVIEW
  'captureIphone.copied': 'Đã sao chép', // REVIEW
  'captureIphone.copiedEndpoint': 'Đã sao chép địa chỉ gửi giao dịch', // REVIEW
  'captureIphone.copiedHeader': 'Đã sao chép tiêu đề Authorization', // REVIEW
  'captureIphone.copyFailed': 'Không sao chép được. Hãy chọn chữ để chép thủ công.', // REVIEW
  'inbox.testNote': 'Tin thử từ MacroDroid: chỉ để kiểm tra, không thành giao dịch.', // REVIEW
  'inbox.sourceTest': 'MacroDroid · thử', // REVIEW
  'inbox.androidSetupLink': 'Cài nhập tự động trên Android', // REVIEW
  'inbox.testPill': 'Thử', // REVIEW
  'creditCheck.message': '{bank} báo {reported}, CoinCrew tính {computed}', // REVIEW
  'creditCheck.fix': 'Sửa số dư', // REVIEW
  'creditCheck.dismiss': 'Bỏ qua', // REVIEW
  'creditCheck.fixed': 'Đã điều chỉnh số dư', // REVIEW
  'importHub.title': 'Nhập giao dịch', // REVIEW
  'importHub.catchUp': 'Nhập bù ngay', // REVIEW
  'importHub.fromNow': 'Từ giờ trở đi', // REVIEW
  'importHub.sheet': 'Bảng tính', // REVIEW
  'importHub.sheetBody': 'Tệp hoặc dòng dán vào, có Gemini hỗ trợ', // REVIEW
  'importHub.auto': 'Tự động nhập', // REVIEW
  'importHub.autoOff': 'Đang tắt', // REVIEW
  'importHub.autoOn': 'Đang bật', // REVIEW
  'importHub.autoLast': 'Đang bật. Lần cuối {when}', // REVIEW

  'import.title': 'Nhập từ bảng tính', // REVIEW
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
  'import.questionNoWallet': '{count} dòng chưa có ví', // REVIEW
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
  'import.referenceChanged': 'Mã tham chiếu bị Excel đổi · {count}', // REVIEW
  'import.referenceChangedNote': 'Vẫn nhập được các dòng này. Nếu có hai khoản giống hệt nhau thì chỉ giữ một. Để tránh, hãy tải lại tệp từ ngân hàng rồi chọn luôn, đừng mở bằng Excel trước.', // REVIEW
  'import.sendingProgress': '{sent} / {total} khoản', // REVIEW
  'import.sendingNote': 'Có thể rời trang này; mở lại cùng tệp để gửi tiếp.', // REVIEW
  'import.source.sheet': 'Sheet', // REVIEW
  'import.source.gemini': 'Gemini', // REVIEW
  'import.groupCount': '{count} khoản', // REVIEW
  'import.groupSummary': '{count} khoản · {duplicates} có thể trùng', // REVIEW
  'import.groupTags': 'nhãn {tags}', // REVIEW
  'import.confirmFine': 'Xác nhận {count} khoản ổn', // REVIEW
  'import.skipDuplicates': 'Bỏ qua {count} khoản trùng', // REVIEW
  'import.toastSkippedDuplicates': 'Đã bỏ qua {count} khoản trùng', // REVIEW
  'import.toastSkippedDuplicatesFailed': 'Chưa bỏ qua được {failed} khoản trùng. Thử lại nhé.', // REVIEW
  'import.toastConflictReplaced': 'Đã dùng bản trong bảng tính', // REVIEW
  'import.transferLabel': 'Chuyển khoản', // REVIEW
  'import.transferBetweenWallets': 'chuyển giữa ví', // REVIEW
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
  'import.undoCheck': 'Lần đối chiếu này cũng sẽ bị xóa.', // REVIEW
  'import.undoReviewPayments': 'Vừa có thêm khoản trả nợ. Hãy xem lại danh sách rồi xác nhận lần nữa.', // REVIEW
  'import.undoKept': 'Các khoản sau đã được sửa trong lần đối chiếu sau nên vẫn được giữ nguyên: {names}.', // REVIEW
  'import.undoPayments': 'Các khoản nợ này sẽ trở lại thành chưa trả:', // REVIEW
  'import.undoPaymentsRefused': 'Đã hoàn tác lần nhập, nhưng không gỡ được các khoản trả nợ sau nên chúng vẫn còn trong nhóm:', // REVIEW
  'import.undoClose': 'Đóng', // REVIEW
  'import.error.unreadable': 'Không đọc được tệp này', // REVIEW
  'import.error.empty': 'Bảng tính không có dòng nào', // REVIEW
  'import.error.tooLarge': 'Tệp quá lớn (tối đa 5 MB)', // REVIEW
  'import.fileCardHeading': 'Tệp CSV hoặc Excel (.xlsx)', // REVIEW
  'import.orDivider': 'hoặc', // REVIEW
  'import.pasteLabel': 'Dán dữ liệu từ bảng tính', // REVIEW
  'import.startDate': 'Ngày bắt đầu', // REVIEW
  'import.endDate': 'Ngày kết thúc', // REVIEW
  'import.datesRequired': 'Chọn đủ hai ngày để sao chép câu lệnh.', // REVIEW
  'import.datesReversed': 'Ngày kết thúc phải trùng hoặc sau ngày bắt đầu.', // REVIEW
  'import.geminiSteps': '1. Chọn ngày và sao chép câu lệnh · 2. Dán vào Gemini (đã bật Gmail) · 3. Tải bảng về rồi chọn tệp ở trên', // REVIEW
  'import.resumeHint': 'Chọn lại đúng tệp đó để gửi tiếp', // REVIEW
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
  'pictures.row': 'Ảnh chụp màn hình', // REVIEW
  'pictures.rowBody': 'Danh sách biến động số dư Vietcombank', // REVIEW
  'pictures.howTo': 'Chụp màn hình danh sách biến động số dư trong ứng dụng Vietcombank, rồi chọn các ảnh đó ở đây. Ảnh sau nên có lại thông báo cuối của ảnh trước.', // REVIEW
  'pictures.download': 'Lần đầu, máy cần tải bộ đọc ảnh, khoảng {size} MB. Chỉ tải một lần.', // REVIEW
  'pictures.downloading': 'Đang tải bộ đọc ảnh, khoảng {size} MB. Chỉ tải một lần.', // REVIEW
  'pictures.onDevice': 'Ảnh được đọc ngay trên máy này và không được tải lên.', // REVIEW
  'pictures.start': 'Tải bộ đọc và chọn ảnh', // REVIEW
  'pictures.private': 'Ảnh được đọc ngay trên máy này và không được tải lên. Số dư cũng không rời khỏi máy. CoinCrew lưu các thông báo đọc được trên máy chủ của mình tối đa 90 ngày: ngày giờ, số tiền, 4 số cuối tài khoản, mã giao dịch và nội dung ngân hàng ghi. Bạn có thể xóa bất cứ lúc nào.', // REVIEW
  'pictures.keptUntil': 'Lần đối chiếu này được lưu đến {date}. Sau đó, các khoản cần chọn lại danh mục vẫn còn trong danh sách, nhưng không còn nội dung ngân hàng ghi.', // REVIEW
  'pictures.delete': 'Xóa lần đối chiếu này', // REVIEW
  'pictures.checkActions': 'Tùy chọn cho lần đối chiếu này', // REVIEW
  'pictures.deleteBody': 'Các thông báo đã đọc, mã giao dịch, nội dung ngân hàng ghi và kết quả đối chiếu sẽ bị xóa ngay. Giao dịch bạn đã lưu vẫn còn.', // REVIEW
  'pictures.deleteAll': 'Xóa mọi lần đối chiếu', // REVIEW
  'pictures.toUpdate': 'Cần chọn lại danh mục · {count}', // REVIEW
  'pictures.toUpdateTitle': 'Cần chọn lại danh mục', // REVIEW
  'pictures.toUpdateEmpty': 'Không còn khoản nào cần chọn lại danh mục', // REVIEW
  'pictures.leaveAsOther': 'Để nguyên', // REVIEW
  'pictures.removed': 'Dữ liệu ngân hàng của lần đối chiếu này đã được xóa.', // REVIEW
  'pictures.historyMissing': 'Còn thiếu {count} khoản', // REVIEW
  'pictures.reading': 'Đang đọc ảnh {n} trên {total}', // REVIEW
  'pictures.noneFound': 'Không tìm thấy giao dịch nào. Chọn ảnh rõ hơn hoặc nhập bằng tay.', // REVIEW
  'pictures.unreadPosition': 'Ảnh {picture}, thông báo thứ {position}', // REVIEW
  'pictures.manual': 'Nhập bằng tay', // REVIEW
  'pictures.chooseAgain': 'Chọn lại ảnh để xem vị trí các thông báo này.', // REVIEW
  'pictures.found': 'Đã thấy {count} giao dịch', // REVIEW
  'pictures.comparing': 'Đang đối chiếu với CoinCrew…', // REVIEW
  'pictures.unsupported': 'Máy này chưa đọc ảnh đủ chính xác. Hãy thử trên máy khác, hoặc nhập từ bảng tính.', // REVIEW
  'pictures.crashed': 'Lần trước trang bị đóng khi đang đọc ảnh. Chưa có gì được lưu. Hãy thử ít ảnh hơn.', // REVIEW
  'pictures.mini': 'Hãy mở CoinCrew trong trình duyệt để đọc ảnh.', // REVIEW
  'pictures.unknown': 'Không đọc được ảnh {n}.', // REVIEW
  'pictures.noCrop': 'Ảnh chỉ có trên máy đã đọc. Hãy so với ứng dụng ngân hàng.', // REVIEW
  'pictures.downloadFailed': 'Chưa tải được bộ đọc ảnh. Hãy kiểm tra mạng rồi thử lại.', // REVIEW
  'pictures.sendFailed': 'Chưa đối chiếu được. Các thông báo đã đọc vẫn còn ở đây.', // REVIEW
  'pictures.licences': 'Giấy phép của bộ đọc ảnh', // REVIEW
  'pictures.choose': 'Chọn ảnh', // REVIEW
  'pictures.add': 'Thêm ảnh', // REVIEW
  'pictures.tooMany': 'Chỉ đọc {count} ảnh đầu tiên.', // REVIEW
  'pictures.memory': 'Máy không đủ bộ nhớ để đọc ngần này ảnh. Hãy thử ít ảnh hơn.', // REVIEW
  'pictures.waiting': '{count} khoản đang chờ xác nhận', // REVIEW
  'pictures.unreadCards': 'Không đọc được {count} thông báo.', // REVIEW
  'pictures.missingCount': 'Thiếu {count} khoản', // REVIEW
  'pictures.allAgree': 'Tất cả đều khớp', // REVIEW
  'pictures.allSorted': 'Đã xong {count} khoản', // REVIEW
  'pictures.nothingMissing': 'Không thiếu khoản nào', // REVIEW
  'pictures.summary': 'Đã đọc {count} thông báo, {there} đã có trong CoinCrew', // REVIEW
  'pictures.readOnly': 'Đã đọc {count} thông báo', // REVIEW
  'pictures.walletNeeded': 'Chọn ví để đối chiếu với CoinCrew.', // REVIEW
  'pictures.walletFor': '{account}: chọn ví', // REVIEW
  'pictures.needWallet': '{count} khoản chưa chọn ví', // REVIEW
  'pictures.differs': '{count} khoản chưa khớp', // REVIEW
  'pictures.missingList': 'Chưa có trong CoinCrew', // REVIEW
  'pictures.unclearList': 'Đọc chưa chắc chắn', // REVIEW
  'pictures.waitingList': 'Đang ở mục Chờ xác nhận', // REVIEW
  'pictures.gapTitle': 'Ảnh còn thiếu một đoạn', // REVIEW
  'pictures.gapBody': '{when}. Số dư lệch {amount} so với các thông báo đọc được.', // REVIEW
  'pictures.gapHint': '{when}. Hạn mức thẻ lệch {amount}. Có thể còn thiếu thông báo.', // REVIEW
  'pictures.gapAdd': 'Thêm ảnh lúc đó', // REVIEW
  'pictures.fine': 'Ổn', // REVIEW
  'pictures.fineAll': 'Lưu {count} khoản ổn', // REVIEW
  'pictures.doubtAmount': 'Xem lại số tiền', // REVIEW
  'pictures.doubtDirection': 'Tiền vào hay ra?', // REVIEW
  'pictures.doubtMoment': 'Xem lại ngày giờ', // REVIEW
  'pictures.doubtAccount': 'Tài khoản nào?', // REVIEW
  'pictures.doubtOverlap': 'Có thể bị trùng', // REVIEW
  'pictures.doubtPartial': 'Đọc chưa đủ', // REVIEW
  'pictures.partialLabel': 'Ảnh chỉ có một phần của thông báo này. Các thông tin này đúng chưa?', // REVIEW
  'pictures.partialKeep': 'Đúng, giữ lại', // REVIEW
  'pictures.partialDrop': 'Bỏ khoản này', // REVIEW
  'pictures.partialDropped': 'Đã bỏ khoản này', // REVIEW
  'pictures.checkAll': 'Xem tất cả {count} khoản', // REVIEW
  'pictures.checkAllBody': 'So từng thông báo với sổ của bạn', // REVIEW
  'pictures.there': '{count} khoản đã có trong CoinCrew', // REVIEW
  'pictures.auditTitle': 'Đối chiếu từng khoản', // REVIEW
  'pictures.bankShows': 'Vietcombank ghi', // REVIEW
  'pictures.appShows': 'CoinCrew ghi', // REVIEW
  'pictures.difference': 'Chênh lệch', // REVIEW
  'pictures.reasons': 'Trong đó', // REVIEW
  'pictures.agrees': 'Số dư khớp', // REVIEW
  'pictures.reasonGap': 'Thiếu trong ảnh', // REVIEW
  'pictures.reasonMissing': 'Chưa thêm vào CoinCrew', // REVIEW
  'pictures.reasonWallet': 'Ghi ở ví khác', // REVIEW
  'pictures.reasonUnexplained': 'Chưa rõ lý do', // REVIEW
  'pictures.untimed': 'Có {count} khoản cùng ngày không ghi giờ, nên số này có thể chưa đúng hẳn.', // REVIEW
  'pictures.noBalance': '{name}: không có số dư nên không so tổng được.', // REVIEW
  'pictures.filters': 'Lọc', // REVIEW
  'pictures.filterAll': 'Tất cả {count}', // REVIEW
  'pictures.filterDiff': 'Khác nhau {count}', // REVIEW
  'pictures.filterGroup': 'Trong nhóm {count}', // REVIEW
  'pictures.filterAdded': 'Vừa thêm {count}', // REVIEW
  'pictures.filterUnsure': 'Chưa chắc {count}', // REVIEW
  'pictures.filterEmpty': 'Không có khoản nào', // REVIEW
  'pictures.shown': 'Đang hiện {count} khoản', // REVIEW
  'pictures.stateMissing': 'Còn thiếu', // REVIEW
  'pictures.stateWaiting': 'Chờ xác nhận', // REVIEW
  'pictures.stateDate': 'Khác ngày', // REVIEW
  'pictures.stateWallet': 'Khác ví', // REVIEW
  'pictures.stateUnsure': 'Chưa chắc', // REVIEW
  'pictures.stateAdded': 'Vừa thêm', // REVIEW
  'pictures.stateCorrected': 'Đã sửa', // REVIEW
  'pictures.yourShare': '{group} · phần của bạn {amount}', // REVIEW
  'pictures.groupPayment': '{group} · trả nợ', // REVIEW
  'pictures.pairTitle': 'So hai bên', // REVIEW
  'pictures.fieldName': 'Mục', // REVIEW
  'pictures.bankSide': 'Ngân hàng', // REVIEW
  'pictures.appSide': 'CoinCrew', // REVIEW
  'pictures.fieldWhat': 'Nội dung', // REVIEW
  'pictures.fieldWhen': 'Ngày giờ', // REVIEW
  'pictures.fieldWallet': 'Ví', // REVIEW
  'pictures.fieldGroup': 'Nhóm', // REVIEW
  'pictures.fieldCategory': 'Danh mục', // REVIEW
  'pictures.noWallet': 'Chưa có ví', // REVIEW
  'pictures.useDate': 'Dùng ngày theo ngân hàng', // REVIEW
  'pictures.useWallet': 'Dùng ví theo ngân hàng', // REVIEW
  'pictures.keepMine': 'Giữ như tôi đã ghi', // REVIEW
  'pictures.edit': 'Sửa', // REVIEW
  'pictures.openGroup': 'Mở trong {group}', // REVIEW
  'pictures.notSame': 'Đây là hai khoản khác nhau', // REVIEW
  'pictures.pickOne': 'Trùng với khoản nào?', // REVIEW
  'pictures.thisOne': 'Khoản này', // REVIEW
  'pictures.noneOfThese': 'Không phải khoản nào ở trên', // REVIEW
  'pictures.pickPair': 'Chọn một khoản để so hai bên.', // REVIEW
  'pictures.gapAccept': 'Bỏ qua đoạn thiếu này', // REVIEW
  'pictures.gapAcceptAsk': 'Đoạn này sẽ không bị tính là còn thiếu nữa.', // REVIEW
  'pictures.gapAccepted': 'Đã bỏ qua', // REVIEW
  'pictures.wrongAmount': 'Số tiền sai', // REVIEW
  'pictures.wrongSave': 'Lưu số tiền đúng', // REVIEW
  'pictures.compared': 'Đã so {count}/{goal} số tiền', // REVIEW
  'pictures.compareThese': 'Tôi đã so {count} số tiền này', // REVIEW
  'pictures.fromCheck': 'Đã lưu từ lần đối chiếu này', // REVIEW
  'pictures.onlyBack': 'Lần này chỉ cần chụp từ {when} trở đi.', // REVIEW
  'pictures.onlyBackWallet': '{wallet}: chỉ cần chụp từ {when} trở đi.', // REVIEW
  'pictures.whichWallet': 'Chưa biết ví', // REVIEW
  'pictures.noWords': 'Ngân hàng không ghi nội dung', // REVIEW
  'pictures.leaveNote': 'Khi bạn rời trang, các khoản còn lại sẽ vào mục Chờ xác nhận.', // REVIEW
  'pictures.movedToInbox': 'Đã chuyển {count} khoản vào mục Chờ xác nhận', // REVIEW
  'pictures.unknownCount': 'Không đọc được {count} ảnh.', // REVIEW
  'pictures.lineTitle': 'Thông báo từ ngân hàng', // REVIEW
  'pictures.cardNumber': 'Thẻ ··{last4}', // REVIEW
  'pictures.accountNumber': 'Tài khoản ··{last4}', // REVIEW
  'pictures.amountLabel': 'Số tiền', // REVIEW
  'pictures.amountOk': 'Số tiền này đúng', // REVIEW
  'pictures.directionLabel': 'Tiền vào hay tiền ra?', // REVIEW
  'pictures.moneyIn': 'Tiền vào', // REVIEW
  'pictures.moneyOut': 'Tiền ra', // REVIEW
  'pictures.directionOk': 'Đúng rồi', // REVIEW
  'pictures.momentLabel': 'Ngày giờ', // REVIEW
  'pictures.momentOk': 'Ngày giờ này đúng', // REVIEW
  'pictures.accountLabel': '4 số cuối của tài khoản', // REVIEW
  'pictures.accountOk': '4 số này đúng', // REVIEW
  'pictures.overlapLabel': 'Hai ảnh có thể chụp cùng một thông báo. Đây là khoản riêng hay bản trùng?', // REVIEW
  'pictures.separate': 'Là khoản riêng', // REVIEW
  'pictures.copyDrop': 'Là bản trùng, bỏ đi', // REVIEW
  'pictures.copyDropped': 'Đã bỏ bản trùng', // REVIEW
  'pictures.chooseWallet': 'Chọn ví', // REVIEW
  'pictures.walletAsk': 'Khoản này thuộc ví nào? Chỉ hỏi một lần.', // REVIEW
  'pictures.matched': 'Khoản này đã có trong CoinCrew: {title}. Không cần lưu.', // REVIEW
  'pictures.maybeMatched': 'Có vẻ khoản này đã có trong CoinCrew, nên không lưu thêm ở đây.', // REVIEW
  'pictures.maybeThere': 'Có vẻ khoản này đã có trong CoinCrew: {title}. Hãy trả lời phần ở trên để biết chắc.', // REVIEW
  'pictures.maybeThereUnnamed': 'Có vẻ khoản này đã có trong CoinCrew. Hãy trả lời phần ở trên để biết chắc.', // REVIEW
  'pictures.answerFirst': 'Hãy trả lời phần chưa chắc ở trên trước.', // REVIEW
  'pictures.owes': '{person} đang nợ bạn đúng {amount} trong nhóm {group}.', // REVIEW
  'pictures.owesAll': 'Cộng tất cả các nhóm, {person} đang nợ bạn đúng {amount}.', // REVIEW
  'pictures.paidMe': 'Đúng, {person} trả nợ cho tôi', // REVIEW
  'pictures.paidWhy': 'Khoản nợ trong nhóm cũng được tính là đã trả.', // REVIEW
  'pictures.maybePaid': 'Có thể là một trong các khoản nợ này:', // REVIEW
  'pictures.close': '{person} nợ bạn một khoản gần bằng số này trong nhóm {group}.', // REVIEW
  'pictures.usual': '{count} lần gần nhất ở cửa hàng này, bạn chọn {category}.', // REVIEW
  'pictures.before': 'Lần trước nhận tiền từ người này, bạn ghi: {title}.', // REVIEW
  'pictures.nearby': 'Quanh giờ đó bạn cũng đã ghi: {entries}.', // REVIEW
  'pictures.nobody': 'Không ai trong nhóm đang nợ bạn số tiền này.', // REVIEW
  'pictures.orElse': 'Hoặc là khoản khác', // REVIEW
  'pictures.chooseCategory': 'Chọn danh mục', // REVIEW
  'pictures.asOther': 'Không nhớ, lưu vào mục Chung', // REVIEW
  'pictures.asOtherIn': 'Không nhớ, lưu vào mục Thu nhập khác', // REVIEW
  'pictures.sendInbox': 'Chuyển vào mục Chờ xác nhận', // REVIEW
  'pictures.saved': 'Đã lưu', // REVIEW
  'pictures.savedSome': 'Có khoản chưa lưu được, đang ở mục Chờ xác nhận.', // REVIEW
  'pictures.changed': 'Khoản này vừa thay đổi. Đã tải lại kết quả đối chiếu.', // REVIEW
  'pictures.handled': 'Khoản nợ này đã được xử lý. Đã tải lại kết quả đối chiếu.', // REVIEW
  'pictures.linkFailed': 'Đã ghi nhận trả nợ, nhưng chưa đưa vào ví được.', // REVIEW
};
