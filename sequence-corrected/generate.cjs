const fs = require('node:fs');
const path = require('node:path');
const out = __dirname;
const header = `@startuml
skinparam dpi 160
skinparam defaultFontName Arial
skinparam defaultFontSize 13
skinparam backgroundColor white
skinparam shadowing false
skinparam roundcorner 8
skinparam sequence {
  ArrowColor #243B53
  LifeLineBorderColor #94A3B8
  ParticipantBorderColor #334155
  ParticipantBackgroundColor #DDF4EC
  ActorBorderColor #334155
  GroupBorderColor #64748B
  GroupBackgroundColor #F8FAFC
  GroupHeaderBackgroundColor #E2E8F0
}
hide footbox
autonumber
`;
const people = (actor, ui, controller, service, repository) => `actor "${actor}" as U
boundary "${ui}" as UI
control "${controller}" as C
control "${service}" as S
entity "${repository}\\n(DAO)" as R
database "SQL Server" as DB
`;
const charts = [
['UC01', 'Đăng nhập trang quản trị', people('Nhân viên / Admin', 'Login Page', 'AuthController', 'AuthService', 'UserRepository'), `
U -> UI: Nhập tên đăng nhập, mật khẩu; bấm Đăng nhập
break [Thiếu tên đăng nhập / mật khẩu]
  UI --> U: Yêu cầu nhập đủ thông tin
end
UI -> C: POST /api/auth/login
C -> C: Kiểm tra giới hạn đăng nhập theo tài khoản / IP
break [Đang bị khóa tạm do nhập sai nhiều lần]
  C --> UI: 429 + thời gian được thử lại
  UI --> U: Hiển thị thông báo khóa tạm
end
C -> S: LoginAsync(request)
S -> R: GetForLoginAsync(username)
R -> DB: SELECT Users JOIN Roles
DB --> R: user hoặc null
R --> S: user hoặc null
alt [Không tìm thấy user]
  S --> C: Lỗi thông tin đăng nhập
else [Có user]
  S -> S: BCrypt.Verify(password, PasswordHash)\nKiểm tra IsActive, IsLocked, role
  alt [Sai mật khẩu / tài khoản khóa / role customer]
    S --> C: Lỗi xác thực hoặc loại tài khoản
  else [Hợp lệ]
    S -> R: UpdateLastLoginAsync(user)
    R -> DB: UPDATE Users.LastLogin
    DB --> R: Thành công
    R --> S: Thành công
    S -> S: Tạo JWT
    S --> C: AuthResponse(token, role)
  end
end
alt [Đăng nhập thất bại]
  C -> C: Ghi nhận lần sai nếu sai thông tin đăng nhập\nKhóa tạm 5 phút khi đủ 5 lần sai
  C --> UI: Mã lỗi + thông báo phù hợp
  UI --> U: Hiển thị lỗi; ở lại trang đăng nhập
else [Đăng nhập thành công]
  C -> C: Xóa bộ đếm đăng nhập sai
  C --> UI: 200 + AuthResponse
  UI -> UI: Lưu token; tải quyền được cấp
  UI --> U: Vào Dashboard; hiển thị menu theo quyền
end
`],
['UC02', 'Tìm kiếm và lọc sản phẩm', people('Khách hàng / Khách vãng lai', 'Customer App', 'StorefrontController', 'StorefrontService', 'StorefrontRepository'), `
U -> UI: Mở Trang chủ
UI -> C: GET /api/storefront/products
alt [Mất mạng / máy chủ không phản hồi]
  UI --> U: Báo lỗi kết nối; cho phép tải lại
else [Nhận được yêu cầu]
  C -> S: GetAvailableProductsAsync(memberPricing)
  S -> S: Kiểm tra product cache (TTL 15 phút)
  alt [Cache còn hạn]
    S -> S: Lấy danh sách đã lưu
  else [Cache trống / hết hạn]
    S -> R: GetCatalogAsync()
    R -> DB: SELECT Products, Categories, Promotions\nBao gồm sản phẩm hết hàng nhưng chưa ngừng bán
    DB --> R: Danh sách sản phẩm / ưu đãi
    R --> S: Catalog
    S -> S: Tạo DTO; lưu product cache 15 phút
  end
  S --> C: List<StorefrontProductDTO>
  C --> UI: 200 + danh sách sản phẩm
  UI -> UI: Giữ danh sách trên thiết bị
  UI --> U: Hiển thị sản phẩm
  loop [Khi thay đổi từ khóa / điều kiện lọc]
    U -> UI: Nhập từ khóa, chọn bộ lọc / Loại trừ
    UI -> UI: Lọc danh sách trên thiết bị\nGiữa nhóm: AND; trong nhóm: OR; loại trừ: NOT
    alt [Có kết quả]
      UI --> U: Danh sách phù hợp + số kết quả
    else [Không có kết quả]
      UI --> U: Không tìm thấy; cho phép Thiết lập lại
    end
  end
end
note over UI,S: Lọc trên thiết bị không gọi API mới.\nKhi dữ liệu thay đổi, cache server được làm mới;\napp cần tải lại danh sách để nhận dữ liệu mới.
`],
['UC03', 'Đặt hàng trên ứng dụng', people('Thành viên / Khách vãng lai', 'Customer App', 'StorefrontController', 'StorefrontCheckoutService', 'StorefrontRepository'), `
U -> UI: Nhập người nhận, giỏ hàng, phương thức thanh toán\nThành viên chọn voucher / điểm nếu có
UI -> UI: Tạo requestId cho lần đặt hàng\nGiữ nguyên requestId và payload khi gửi lại
UI -> C: POST tạo đơn (requestId, items, recipient, payment)
C -> S: CreateAsync(customerId hoặc guestSession, request)
S -> S: Kiểm tra người nhận, số lượng 1..1000, phương thức
break [Dữ liệu sai / khách vãng lai dùng voucher hoặc điểm]
  S --> C: Lỗi dữ liệu / yêu cầu đăng nhập
  C --> UI: 400 / 403 + thông báo
  UI --> U: Hiển thị lỗi; chưa tạo đơn
end
S -> R: BeginSerializableTransactionAsync()\nTìm đơn theo checkout key, kiểm tra chủ yêu cầu
R -> DB: BEGIN TRAN; SELECT Orders theo requestId
DB --> R: Đơn đã có hoặc null
R --> S: Kết quả tra cứu
alt [requestId đã tạo đơn với cùng payload và chủ yêu cầu]
  S -> R: Kết thúc transaction đọc, giải phóng khóa
  R -> DB: COMMIT
  S --> C: Trả lại đơn cũ, không trừ kho / điểm lần hai
else [requestId đã có nhưng khác payload / chủ yêu cầu]
  S -> R: RollbackAsync()
  R -> DB: ROLLBACK
  S --> C: 409 / 403; không cho dùng lại mã yêu cầu
else [requestId mới]
  S -> R: Đọc sản phẩm, giá, ưu đãi;\nđọc và khóa điểm / voucher của thành viên nếu có
  R -> DB: SELECT Products, Promotions, Customers, CustomerVouchers
  DB --> R: Dữ liệu hiện tại
  R --> S: Dữ liệu tính đơn
  S -> S: Tính lại tiền trên server; kiểm tra ưu đãi,\nsố dư điểm và tổng tiền khách đã xác nhận
  alt [Ngừng bán / ưu đãi sai / thiếu điểm / tổng tiền thay đổi]
    S -> R: RollbackAsync()
    R -> DB: ROLLBACK
    S --> C: Lỗi nghiệp vụ + thông tin cần cập nhật
  else [Dữ liệu hợp lệ]
    S -> R: Thêm đơn Chờ xác nhận và chi tiết\nGiữ voucher; trừ điểm đã dùng nếu là thành viên
    R -> DB: INSERT Orders, OrderDetails;\nUPDATE CustomerVouchers, Customers nếu có
    loop [Từng mặt hàng; dừng ngay khi trừ kho thất bại]
      S -> R: TryReduceStockAsync(id, qty); ghi lịch sử kho
      R -> DB: UPDATE Products SET stock = stock - qty\nWHERE id = @id AND stock >= @qty
      DB --> R: Số dòng bị cập nhật
      R --> S: Thành công / không đủ hàng
    end
    alt [Có mặt hàng không đủ tồn kho / lỗi ghi dữ liệu]
      S -> R: RollbackAsync()
      R -> DB: ROLLBACK toàn bộ đơn, điểm, voucher, kho
      S --> C: 409 + sản phẩm thiếu hàng / lỗi
    else [Tất cả thay đổi thành công]
      S -> R: SaveChangesAsync(); CommitAsync()
      R -> DB: Lưu lịch sử kho; COMMIT
      S -> S: Làm mới cache; thông báo NewOrderPlaced
      opt [Phương thức MoMo]
        ref over S,DB: UC04 — tạo giao dịch / liên kết MoMo sau COMMIT\nLỗi tạo liên kết: giữ đơn đã tạo, cho phép thử lại
      end
      S --> C: CheckoutDTO(orderId, status, paymentUrl nếu có)
    end
  end
end
C --> UI: Đơn cũ / đơn mới / lỗi tương ứng
UI --> U: Hiển thị mã đơn hoặc lỗi; mở MoMo nếu có liên kết
note over S,DB: Mọi thay đổi đơn, kho, điểm, voucher cùng một transaction.\nrequestId có ràng buộc duy nhất; không dùng lại cho payload khác.
`],
['UC04', 'Thanh toán qua MoMo', people('Khách hàng', 'Customer App / POS', 'PaymentController', 'PaymentService', 'PaymentRepository') + 'participant "MoMo Gateway\\n(hoặc bộ giả lập)" as M\n', `
ref over UI,S: UC03 / UC06 đã COMMIT đơn chờ thanh toán\nBên gọi yêu cầu tạo liên kết cho orderId
UI -> C: Yêu cầu tạo / thử lại liên kết MoMo
C -> S: CreatePaymentAsync(orderId, caller)
S -> R: Đọc đơn và kiểm tra quyền truy cập, phương thức, số tiền
R -> DB: SELECT Orders, Payments
DB --> R: Order + Payments
R --> S: Dữ liệu đơn
break [Đơn bị hủy / đã trả đủ / không được phép thanh toán]
  S --> C: Từ chối tạo liên kết
  C --> UI: Lỗi nghiệp vụ
end
S -> R: Tạo payment pending với mã giao dịch riêng
R -> DB: INSERT Payments; lưu giao dịch
S -> M: Tạo thanh toán (transactionRef, amount, signature)
alt [Không tạo được liên kết / lỗi kết nối]
  M --> S: Lỗi / timeout
  S -> S: Ghi nhận lỗi; giữ đơn và trạng thái thanh toán chưa xác nhận
  S --> C: Chưa tạo được liên kết; có thể kiểm tra / thử lại
  C --> UI: Hiển thị thông báo
else [Tạo liên kết thành công]
  M --> S: payUrl
  S --> C: PaymentDTO(payUrl)
  C --> UI: 200 + payUrl
  UI -> M: Mở liên kết thanh toán
  U -> M: Xác nhận / hủy thanh toán
end
== Nhận kết quả bất đồng bộ ==
M -> C: IPN(callback)
C -> S: HandleMomoCallbackAsync(callback)
S -> S: Xác minh chữ ký và mã đối tác
break [Chữ ký / đối tác không hợp lệ]
  S --> C: Từ chối callback
  C --> M: Phản hồi lỗi; không thay đổi đơn
end
S -> R: BEGIN TRAN; khóa payment và order\nĐọc theo transactionRef
R -> DB: BEGIN TRAN; SELECT Payments, Orders với khóa
DB --> R: payment, order hoặc không tìm thấy
R --> S: Dữ liệu thanh toán
alt [Không tìm thấy / sai tham chiếu / số tiền không khớp]
  S -> R: RollbackAsync()
  R -> DB: ROLLBACK
  S --> C: Từ chối callback
else [Callback lặp của giao dịch đã xử lý]
  S -> R: Kết thúc transaction; không chạy lại nghiệp vụ
  R -> DB: COMMIT
  S --> C: Đã ghi nhận trước đó
else [Giao dịch mới thành công cho đơn đã hủy / đã trả đủ]
  S -> R: Đánh dấu cần hoàn tiền; ghi nhật ký; COMMIT
  R -> DB: UPDATE Payments; INSERT log; COMMIT
  S -> S: Báo quản trị viên xử lý hoàn tiền
  S --> C: Đã ghi nhận để xử lý hoàn tiền
else [Kết quả thất bại / hủy hợp lệ]
  S -> R: payment = failed; COMMIT; giữ đơn chờ
  R -> DB: UPDATE Payments; COMMIT
  S --> C: Đã ghi nhận thất bại
else [Thanh toán thành công, đơn còn hợp lệ]
  S -> S: payment = completed; paymentStatus = paid
  alt [Đơn online]
    S -> S: Giữ trạng thái nghiệp vụ hiện tại\nĐơn Chờ xác nhận vẫn cần nhân viên nhận đơn (UC07)
  else [Đơn POS]
    S -> S: Hoàn tất đơn; cộng điểm; đánh dấu voucher đã dùng
  end
  S -> R: Lưu payment, order, điểm / voucher nếu có\nĐồng bộ hóa đơn; nhật ký; COMMIT
  R -> DB: UPDATE / INSERT dữ liệu liên quan; COMMIT
  S -> S: Làm mới cache; thông báo OrderStatusChanged
  S --> C: Đã xử lý
end
C --> M: Phản hồi tương ứng kết quả xử lý
== App kiểm tra kết quả ==
loop [Khi còn chờ thanh toán và màn hình đang mở]
  UI -> C: GET payment-status (kèm quyền truy cập đơn)
  C -> S: GetPaymentStatusAsync(orderId)
  S -> R: Đọc trạng thái đơn / thanh toán
  R -> DB: SELECT trạng thái hiện tại
  DB --> R: Trạng thái
  R --> S: Trạng thái
  S --> C: PaymentStatusDTO
  C --> UI: Trạng thái thanh toán
end
UI --> U: Đã thanh toán / Thất bại / Đang chờ theo kết quả
note over S,M: Không xác nhận đã trả tiền từ màn hình chuyển hướng.\nChỉ ghi nhận sau kết quả server đã kiểm tra hợp lệ.
`],
['UC05', 'Nhận voucher vào ví', people('Khách hàng thành viên', 'Customer App', 'StorefrontController', 'VoucherWalletService', 'VoucherRepository'), `
U -> UI: Bấm Lưu voucher / nhập mã
UI -> C: POST /api/storefront/vouchers/claim + token
C -> C: Xác thực tài khoản; kiểm tra giới hạn nhập mã
break [Chưa đăng nhập / đang bị giới hạn nhập mã]
  C --> UI: 401 / 429 + thông báo
  UI --> U: Yêu cầu đăng nhập / thử lại sau
end
C -> S: ClaimAsync(customerId, promotionId, code)
S -> R: BeginSerializableTransactionAsync(); khóa voucher
R -> DB: BEGIN TRAN; khóa dòng chương trình phát voucher
S -> R: Đọc khách hàng, voucher, lượt nhận trước đó
R -> DB: SELECT Customers, Promotions, CustomerVouchers
DB --> R: Dữ liệu kiểm tra
R --> S: customer, promotion, existingClaim
S -> S: Kiểm tra khách hoạt động, mã, thời gian nhận,\nlượt còn lại, khách chưa nhận voucher
alt [Không hợp lệ / đã nhận / hết lượt / hết hạn]
  S -> R: RollbackAsync(); giải phóng khóa
  R -> DB: ROLLBACK
  S --> C: 404 / 409 / lỗi tài khoản + lý do
  C --> UI: Thông báo lỗi
else [Hợp lệ]
  S -> R: Thêm CustomerVoucher; tăng ClaimedCount
  R -> DB: INSERT CustomerVouchers;\nUPDATE Promotions SET ClaimedCount = ClaimedCount + 1
  S -> R: SaveChangesAsync(); CommitAsync()
  R -> DB: COMMIT; giải phóng khóa
  S -> S: Xóa cache voucher / chương trình liên quan
  S --> C: VoucherDTO
  C --> UI: 200 + voucher
  UI --> U: Đã lưu vào ví
end
note over R,DB: Ràng buộc duy nhất (customerId, promotionId).\nKiểm tra hạn mức và tăng lượt trong cùng transaction.
`],
['UC06', 'Bán hàng tại quầy (POS)', people('Nhân viên có quyền bán hàng', 'POS Page', 'OrdersController', 'PosCheckoutService', 'PosCheckoutRepository'), `
U -> UI: Chọn sản phẩm, số lượng, khách hàng / ưu đãi\nChọn tiền mặt hoặc MoMo; bấm Thanh toán
UI -> UI: Tạo và lưu requestId + payload\nGửi lại giữ nguyên mã và nội dung
UI -> C: POST /api/orders/checkout
C -> C: Xác thực nhân viên; kiểm tra quyền bán hàng
C -> S: CheckoutAsync(request, staffId)
S -> R: BeginSerializableTransactionAsync();\nđọc đơn theo checkout key
R -> DB: BEGIN TRAN; SELECT Orders theo requestId
DB --> R: Đơn cũ hoặc null
R --> S: Kết quả tra cứu
alt [Yêu cầu đã xử lý, cùng chủ và payload]
  S -> R: Kết thúc transaction đọc
  R -> DB: COMMIT
  S --> C: Đơn cũ; không chạy lại nghiệp vụ
else [requestId đã có nhưng khác payload / chủ yêu cầu]
  S -> R: RollbackAsync()
  R -> DB: ROLLBACK
  S --> C: 409 / 403; không cho dùng lại mã yêu cầu
else [Yêu cầu mới]
  S -> R: Đọc sản phẩm, ưu đãi; khóa điểm / voucher nếu có
  R -> DB: SELECT Products, Promotions, Customers, CustomerVouchers
  DB --> R: Giá, tồn kho, ưu đãi, số dư điểm
  R --> S: Dữ liệu hiện tại
  S -> S: Kiểm tra dữ liệu; tính tổng tiền trên server\nKiểm tra điểm, ưu đãi, số tiền đã xác nhận
  opt [Phương thức tiền mặt]
    S -> S: Kiểm tra cashReceived >= total
  end
  alt [Dữ liệu sai / giá đổi / thiếu điểm / tiền mặt không đủ]
    S -> R: RollbackAsync()
    R -> DB: ROLLBACK
    S --> C: Lỗi + số tiền mới / lý do
  else [Hợp lệ]
    S -> R: Lưu đơn, chi tiết; giữ voucher; trừ điểm đã dùng
    R -> DB: INSERT Orders, OrderDetails; UPDATE điểm / voucher
    loop [Từng dòng giỏ hàng; dừng khi thiếu tồn]
      S -> R: Trừ kho có điều kiện; ghi lịch sử kho
      R -> DB: UPDATE stock WHERE stock >= qty;\nINSERT InventoryAdjustments
      DB --> R: Kết quả cập nhật
      R --> S: Thành công / thiếu tồn
    end
    alt [Thiếu tồn / lỗi lưu]
      S -> R: RollbackAsync()
      R -> DB: ROLLBACK toàn bộ
      S --> C: 409 + sản phẩm thiếu hàng / lỗi
    else [Đủ tồn]
      alt [Tiền mặt]
        S -> S: Đơn = completed; thanh toán = paid\nCộng điểm; voucher = used
        S -> R: Ghi payment tiền mặt; tạo hóa đơn; nhật ký
      else [MoMo]
        S -> S: Đơn chờ thanh toán; chưa cộng điểm\nChưa hiển thị đã thu tiền
        S -> R: Ghi nhật ký tạo đơn
      end
      S -> R: SaveChangesAsync(); CommitAsync()
      R -> DB: Lưu thay đổi; COMMIT
      S -> S: Làm mới cache liên quan
      opt [MoMo]
        ref over S,DB: UC04 — tạo liên kết MoMo sau COMMIT\nCallback hợp lệ hoàn tất đơn POS đúng một lần
      end
      S --> C: PosCheckoutResponse
    end
  end
end
C --> UI: Kết quả / lỗi
alt [Tiền mặt đã hoàn tất]
  UI --> U: Hóa đơn + tiền thừa; cho phép in
else [MoMo đang chờ]
  UI --> U: Liên kết / QR MoMo; chờ kết quả UC04
else [Lỗi]
  UI --> U: Hiển thị lý do; giữ giỏ để kiểm tra
end
`],
['UC07', 'Xử lý đơn hàng online', people('Nhân viên có quyền xử lý đơn', 'POS / Orders Page', 'OrdersController', 'OrderService', 'OrderRepository'), `
U -> UI: Mở đơn online; chọn Xác nhận hoặc Từ chối
UI -> C: POST thao tác xác nhận / từ chối (orderId, reason)
C -> S: Xử lý yêu cầu sau xác thực / phân quyền
S -> R: BEGIN TRAN; khóa đơn; đọc dữ liệu vòng đời
R -> DB: BEGIN TRAN; SELECT Orders với khóa
DB --> R: Order, payment, voucher, điểm đã dùng
R --> S: Dữ liệu đơn
alt [Không tìm thấy / không còn Chờ xác nhận]
  S -> R: RollbackAsync()
  R -> DB: ROLLBACK
  S --> C: 404 / 409; không thay đổi đơn
else [Nhân viên từ chối, có lý do]
  S -> R: Hủy đơn; trả kho, hoàn điểm đã dùng,\ngiải phóng voucher; ghi lịch sử và lý do
  opt [Đơn đã thu tiền]
    S -> R: Ghi nhận cần hoàn tiền; báo quản trị viên
  end
  S -> R: SaveChangesAsync(); CommitAsync()
  R -> DB: UPDATE / INSERT dữ liệu liên quan; COMMIT
  S -> S: Làm mới cache; phát thông báo trạng thái / tồn kho
  S --> C: Đơn đã hủy
else [Nhân viên xác nhận]
  S -> R: pending -> processing; gán nhân viên; ghi nhật ký
  R -> DB: UPDATE Orders; INSERT log; COMMIT
  S -> S: Thông báo OrderStatusChanged
  S --> C: Đơn đang xử lý
end
C --> UI: Kết quả / lỗi
UI --> U: Cập nhật màn hình
== Giao hàng và hoàn tất: yêu cầu riêng, transaction mới ==
opt [Đơn đang xử lý, đã giao hàng]
  U -> UI: Bấm Đã giao / Hoàn tất
  UI -> C: POST /api/orders/{id}/deliver
  C -> S: DeliverOnlineOrderAsync(orderId, staffId)
  S -> R: BEGIN TRAN; khóa và đọc lại đơn
  R -> DB: BEGIN TRAN; SELECT Orders, Payments với khóa
  DB --> R: Trạng thái mới nhất
  R --> S: Order + trạng thái thanh toán
  alt [Đơn không ở trạng thái processing]
    S -> R: RollbackAsync()
    R -> DB: ROLLBACK
    S --> C: 409; không hoàn tất / cộng điểm lần hai
  else [MoMo / chuyển khoản chưa thanh toán]
    S -> R: RollbackAsync()
    R -> DB: ROLLBACK
    S --> C: Chờ xác nhận thanh toán
  else [COD hoặc đơn trả trước đã thanh toán]
    opt [COD]
      S -> R: Ghi payment tiền mặt đã thu khi giao
    end
    S -> R: completed; cộng điểm; voucher = used;\nđồng bộ hóa đơn; nhật ký; COMMIT
    R -> DB: UPDATE Orders, Customers, CustomerVouchers;\nINSERT payment / invoice / log; COMMIT
    S -> S: Làm mới cache; thông báo trạng thái
    S --> C: Đơn hoàn tất
  end
  C --> UI: Kết quả / lỗi
  UI --> U: Hiển thị trạng thái tương ứng
end
note over UI,S: Với chuyển khoản: nhân viên có quyền xác nhận đã nhận tiền\nqua thao tác riêng sau khi kiểm tra tài khoản ngân hàng.\nMoMo thành công không thay bước nhân viên nhận đơn online.
`],
['UC08', 'Thêm sản phẩm mới', people('Admin / Nhân viên có quyền', 'Product Page', 'ProductsController', 'ProductService', 'ProductRepository') + 'participant "Lưu trữ hình ảnh" as F\n', `
U -> UI: Nhập thông tin, SKU, giá, tồn ban đầu; chọn ảnh; Lưu
UI -> C: POST /api/products (productDto, image)
C -> C: Xác thực và kiểm tra quyền thêm sản phẩm
C -> S: CreateProductAsync(product, image, userId)
S -> S: Kiểm tra tên, giá > 0, SKU, tồn >= 0, ảnh
S -> R: Kiểm tra SKU, danh mục, đơn vị tính, nhà cung cấp
R -> DB: SELECT dữ liệu tham chiếu / SKU
DB --> R: Kết quả kiểm tra
R --> S: Kết quả
alt [Không hợp lệ]
  S --> C: ValidationErrors theo từng trường
  C --> UI: 400 + errors
  UI --> U: Hiển thị lỗi dưới ô nhập
else [Hợp lệ]
  opt [Có ảnh]
    S -> F: Lưu ảnh đã kiểm tra
    F --> S: imagePath hoặc lỗi
  end
  alt [Lưu ảnh thất bại]
    S --> C: Không tạo sản phẩm; báo lỗi ảnh
    C --> UI: Thông báo lỗi
  else [Ảnh đã lưu / không có ảnh]
    S -> R: CreateAsync(product có imagePath, userId)
    R -> DB: INSERT Products\nSKU có ràng buộc duy nhất
    alt [Trùng SKU khi có yêu cầu đồng thời / lỗi lưu]
      DB --> R: Lỗi; không lưu sản phẩm
      R --> S: Lỗi dữ liệu
      opt [Ảnh mới đã được lưu]
        S -> F: Xóa ảnh mới không còn được sử dụng
      end
      S --> C: Lỗi SKU / lỗi lưu
      C --> UI: 409 / lỗi tương ứng
    else [Thành công]
      DB --> R: Sản phẩm đã lưu
      R --> S: Product
      S -> S: Làm mới cache danh sách sản phẩm
      S --> C: ProductDTO
      C --> UI: 201 Created + ProductDTO
      UI --> U: Thêm thành công; cập nhật danh sách
    end
  end
end
`],
['UC09', 'Nhập hàng từ nhà cung cấp', people('Nhân viên / Admin có quyền', 'Purchase Order Page', 'PurchaseOrdersController', 'PurchaseOrderService', 'PurchaseOrderRepository'), `
U -> UI: Chọn nhà cung cấp, sản phẩm, số lượng, giá nhập; Lưu
UI -> C: POST /api/purchase-orders
C -> S: CreateAsync(request)
S -> R: Kiểm tra nhà cung cấp / sản phẩm tồn tại và hoạt động
R -> DB: SELECT Suppliers, Products
DB --> R: Dữ liệu tham chiếu
R --> S: Kết quả
S -> S: Kiểm tra số lượng > 0, giá nhập hợp lệ
alt [Dữ liệu sai]
  S --> C: Lỗi dữ liệu
  C --> UI: 400 + lý do
else [Hợp lệ]
  S -> R: Lưu phiếu + chi tiết với status = pending
  R -> DB: INSERT PurchaseOrders, PurchaseOrderDetails
  R --> S: Phiếu đã lưu
  S --> C: PurchaseOrderDTO
  C --> UI: 201 + phiếu chờ xử lý; kho chưa thay đổi
end
== Khi nhận hàng hoặc hủy nhập ==
U -> UI: Mở phiếu; chọn Hoàn tất hoặc Hủy
UI -> C: POST /api/purchase-orders/{id}/complete hoặc cancel
C -> S: CompleteAsync(id) / CancelAsync(id)
S -> R: BeginSerializableTransactionAsync(); khóa phiếu
R -> DB: BEGIN TRAN; SELECT phiếu + chi tiết với khóa
DB --> R: Phiếu hoặc null
R --> S: Phiếu hiện tại
alt [Không tồn tại / trạng thái không phải pending]
  S -> R: RollbackAsync()
  R -> DB: ROLLBACK
  S --> C: 404 / 409; không cộng kho lần hai
else [Hủy phiếu pending]
  S -> R: status = cancelled; ghi nhật ký; COMMIT
  R -> DB: UPDATE PurchaseOrders; INSERT log; COMMIT
  S --> C: Phiếu đã hủy; kho giữ nguyên
else [Hoàn tất phiếu pending]
  S -> R: Đọc và khóa các sản phẩm trong phiếu
  R -> DB: SELECT Products với khóa cập nhật
  DB --> R: Danh sách sản phẩm
  R --> S: Sản phẩm hiện tại
  alt [Có sản phẩm không còn tồn tại]
    S -> R: RollbackAsync()
    R -> DB: ROLLBACK
    S --> C: Báo sản phẩm không tồn tại
  else [Đủ sản phẩm]
    loop [Từng chi tiết phiếu]
      S -> R: Cộng tồn kho; ghi InventoryAdjustment\nLý do: Nhập hàng + mã phiếu
      R -> DB: UPDATE stock = stock + qty;\nINSERT InventoryAdjustments
    end
    S -> S: purchaseOrder.Status = completed\nGhi nhận ngày hoàn tất và người thực hiện
    S -> R: Lưu phiếu và nhật ký; CommitAsync()
    R -> DB: UPDATE PurchaseOrders; INSERT log; COMMIT
    S -> S: Làm mới cache sản phẩm / báo cáo\nThông báo StockUpdated
    S --> C: Phiếu Hoàn tất
  end
end
C --> UI: Kết quả / lỗi
UI --> U: Hiển thị trạng thái tương ứng
`],
['UC10', 'Xem thống kê và xuất báo cáo', people('Admin có quyền xem báo cáo', 'Report Page', 'ReportsController', 'InvoiceStatisticsService', 'ReportRepository'), `
U -> UI: Chọn từ ngày, đến ngày, tháng / quý / năm; Xem
UI -> C: GET /api/reports/invoice-statistics (bộ lọc)
C -> S: GetAsync(from, to, period)
S -> S: Kiểm tra khoảng ngày, kiểu kỳ; tối đa 21 năm
break [Khoảng ngày / kiểu kỳ không hợp lệ]
  S --> C: Lỗi dữ liệu
  C --> UI: 400 + thông báo
  UI --> U: Yêu cầu chọn lại
end
S -> S: Kiểm tra ReportSnapshot cache (TTL 10 phút)
alt [Cache còn hạn]
  S -> S: Lấy snapshot hiện tại
else [Cache trống / hết hạn / đã bị vô hiệu hóa]
  S -> R: GetReportDataAsync()
  R -> DB: SELECT hóa đơn đã thanh toán, phiếu nhập completed,\nsản phẩm và nhân viên liên quan
  DB --> R: Dữ liệu báo cáo
  R --> S: ReportData
  S -> S: Tạo snapshotId mới; lưu snapshot 10 phút
end
S -> S: Lọc theo giờ Việt Nam; tính tổng thu / chi / chênh lệch\nDựng bảng Pivot và dòng / cột Tổng cộng
S --> C: ReportDTO + snapshotId
C --> UI: 200 + báo cáo
UI --> U: Bảng, biểu đồ, bộ lọc đã áp dụng
opt [Xuất Excel]
  U -> UI: Bấm Xuất Excel
  UI -> C: GET báo cáo dạng xlsx\nCùng bộ lọc + snapshotId đang hiển thị
  C -> S: ExportAsync(filters, snapshotId)
  S -> S: Kiểm tra snapshot còn hợp lệ và đúng phiên bản
  alt [Snapshot hết hạn / dữ liệu đã thay đổi]
    S --> C: SnapshotConflict
    C --> UI: 409: Dữ liệu đã thay đổi, vui lòng xem lại báo cáo
    UI --> U: Yêu cầu tải lại trước khi xuất
  else [Snapshot còn hợp lệ]
    S -> S: Dựng báo cáo từ đúng snapshot / bộ lọc\nTạo workbook Excel
    S --> C: File .xlsx
    C --> UI: File Excel
    UI --> U: Tải thong-ke-hoa-don.xlsx
  end
end
opt [In / Lưu PDF]
  U -> UI: Bấm In / Lưu PDF
  UI -> UI: Mở giao diện in từ báo cáo đang hiển thị
  UI --> U: In / lưu file PDF
end
note over S,DB: Bán hàng / nhập hàng làm mới cache báo cáo.\nTTL sản phẩm 15 phút và TTL báo cáo 10 phút là hai cấu hình riêng.
`],
['UC11', 'Phân quyền theo vai trò', people('Admin có quyền phân quyền', 'Role Page', 'RolesController', 'RoleService', 'RoleRepository'), `
U -> UI: Chọn vai trò
UI -> C: GET danh sách quyền và quyền của vai trò
C -> S: GetRolePermissionsAsync(roleId)
S -> R: Đọc role và permissions
R -> DB: SELECT Roles, Permissions, RolePermissions
DB --> R: Vai trò và quyền
R --> S: Dữ liệu
S --> C: RolePermissionsDTO
C --> UI: Quyền hiện tại
UI --> U: Danh sách quyền đã đánh dấu
U -> UI: Tích / bỏ quyền; bấm Lưu
UI -> C: PUT /api/roles/{id} (danh sách quyền)
C -> C: Xác thực; đọc quyền hiện tại của người thao tác
C -> S: UpdateAsync(id, request, caller)
S -> R: BeginTransactionAsync(); khóa role; đọc quyền hợp lệ
R -> DB: BEGIN TRAN; SELECT Roles, Permissions với khóa
DB --> R: Vai trò, quyền hợp lệ
R --> S: Dữ liệu kiểm tra
S -> S: Kiểm tra role tồn tại; không sửa customer / mã hệ thống\nKhông cấp quyền không hợp lệ; admin giữ quyền quản trị\nKiểm tra giới hạn của người cấp quyền
alt [Vai trò không tồn tại / vi phạm quy tắc]
  S -> R: RollbackAsync()
  R -> DB: ROLLBACK
  S --> C: 404 / 403 / 409 + lý do
  C --> UI: Lỗi; quyền cũ giữ nguyên
else [Hợp lệ]
  S -> R: ReplacePermissionsAsync(role, permissions)
  R -> DB: DELETE quyền cũ; INSERT quyền mới\nTrong cùng transaction
  S -> R: SaveChangesAsync(); CommitAsync()
  R -> DB: COMMIT
  S -> S: Cập nhật / vô hiệu hóa cache role liên quan
  S --> C: RoleDTO
  C --> UI: 200 + vai trò đã cập nhật
  UI --> U: Cập nhật thành công
end
== Yêu cầu tiếp theo của tài khoản thuộc vai trò ==
UI -> C: Gửi thao tác nghiệp vụ kèm JWT
C -> R: Bộ phận phân quyền đọc quyền hiện tại theo role\nQua tầng DAO; không chỉ dựa vào quyền cũ trong JWT
R -> DB: SELECT RolePermissions hiện tại
DB --> R: Quyền hiện tại
R --> C: Quyền được cấp
C -> C: Cho phép / từ chối thao tác theo quyền mới
note over S,DB: Thay toàn bộ quyền phải nguyên tử.\nKhông để DELETE thành công nhưng INSERT thất bại mất quyền.
`],
];
for (const [id, title, participants, body] of charts) {
  const lines = [];
  for (const rawLine of body.split('\n')) {
    const line = rawLine.replace(/^(\s*(?:alt|else|opt|loop|break)) \[(.*)\]$/, '$1 $2');
    if (!line.trim() || /^\s*(?:[A-Z][A-Z0-9]*\s+-|(?:alt|else|opt|loop|break|end|note|ref)\b|==)/.test(line)) lines.push(line);
    else lines[lines.length - 1] += '\\n' + line.trim();
  }
  fs.writeFileSync(path.join(out, `${id}.puml`), header + `title ${id} — ${title}\n` + participants + lines.join('\n') + '\n@enduml\n', 'utf8');
}
fs.writeFileSync(path.join(out, 'GHI-CHU.txt'), `11 SO DO SEQUENCE DA CHINH SUA\n\nCác sơ đồ là bản thiết kế đã chỉnh theo tài liệu Bao-Cao-SE(3).docx và các vấn đề đã rà soát; chưa xác nhận rằng mã nguồn hiện thực đầy đủ các luồng này.\n\nQuyết định thống nhất nghiệp vụ:\n1. Đơn online thanh toán MoMo thành công chỉ cập nhật đã thanh toán; vẫn cần nhân viên xác nhận nhận đơn theo UC07. Nếu đã được nhân viên nhận thì giữ Đang xử lý.\n2. Đơn POS thanh toán MoMo thành công được hoàn tất, cộng điểm, đánh dấu voucher đã dùng và đồng bộ hóa đơn đúng một lần.\n3. Cache danh sách sản phẩm: 15 phút. Cache báo cáo: 10 phút. Cần chỉnh các mô tả tổng quan tương ứng trong báo cáo.\n4. DAO/Repository là tầng truy cập CSDL; các service không gọi trực tiếp AppDbContext trong bản thiết kế này.\n5. Đơn online trừ kho để giữ hàng, trừ điểm sử dụng và giữ voucher ngay khi tạo; hủy đơn phải hoàn các tài nguyên tương ứng.\n6. Callback MoMo trùng được xử lý idempotent. Khoản thu mới cho đơn đã hủy/đã trả đủ được ghi nhận cần hoàn tiền.\n7. Các đường dẫn API có mô tả chung ở một số bước, cần khớp lại tên endpoint cụ thể khi đối chiếu mã nguồn.\n\nPNG: ảnh để chèn vào Word. SVG: ảnh vector để phóng to. PUML: mã nguồn PlantUML để sửa tiếp.\n`, 'utf8');
console.log(`Generated ${charts.length} sequence sources in ${out}`);
