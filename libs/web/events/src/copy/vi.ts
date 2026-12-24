import type { en } from './en';

// Vietnamese copy only this library uses. House style: the top of libs/web/i18n/src/vi.ts.
export const vi: Record<keyof typeof en, string> = {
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
};
