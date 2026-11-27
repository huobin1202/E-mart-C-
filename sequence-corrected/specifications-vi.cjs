const fs = require('node:fs');
const path = require('node:path');
const cases = [
{
  id: 'UC01', name: 'Đăng nhập trang quản trị', actors: 'Nhân viên, Quản trị viên.',
  description: 'Người dùng đăng nhập trang quản trị bằng tên đăng nhập và mật khẩu. Hệ thống xác thực tài khoản, giới hạn số lần đăng nhập sai và hiển thị chức năng theo quyền được cấp.',
  preconditions: 'Người dùng có tài khoản do quản trị viên cấp. Trang đăng nhập có thể kết nối máy chủ. Việc tài khoản còn hoạt động, không bị khóa và thuộc vai trò phù hợp được kiểm tra trong luồng xử lý.',
  postconditions: 'Thành công: trả JWT, cập nhật thời điểm đăng nhập cuối, xóa bộ đếm đăng nhập sai; giao diện mở Tổng quan và hiển thị menu theo quyền. Thất bại: không cấp token, không chuyển trang; cập nhật bộ đếm khi sai thông tin đăng nhập.',
  main: [
    'Người dùng nhập tên đăng nhập, mật khẩu và bấm Đăng nhập; giao diện kiểm tra các trường bắt buộc.',
    'Giao diện gửi yêu cầu đăng nhập. Controller kiểm tra giới hạn đăng nhập theo tài khoản/IP và thời gian khóa tạm.',
    'BUS yêu cầu DAO đọc tài khoản và vai trò từ CSDL; xử lý riêng trường hợp không tìm thấy tài khoản trước khi kiểm tra mật khẩu.',
    'Với tài khoản tồn tại, BUS kiểm tra mật khẩu bằng BCrypt, trạng thái hoạt động/khóa và vai trò. Tài khoản khách hàng không được đăng nhập trang quản trị.',
    'Nếu hợp lệ, BUS cập nhật thời điểm đăng nhập cuối và tạo JWT; Controller xóa bộ đếm sai rồi trả kết quả thành công.',
    'Giao diện lưu token, tải quyền được cấp, mở trang Tổng quan và hiển thị menu tương ứng. Máy chủ tiếp tục kiểm tra quyền ở từng yêu cầu nghiệp vụ.'
  ],
  alternatives: [
    '1a. Thiếu tên đăng nhập hoặc mật khẩu: yêu cầu nhập đủ thông tin; không gửi yêu cầu đăng nhập.',
    '2a. Đang bị khóa tạm: trả 429 kèm thời gian thử lại. Sau 5 lần sai liên tiếp, khóa tạm 5 phút.',
    '3a/4a. Không có tài khoản hoặc sai mật khẩu: trả thông báo chung “Tên đăng nhập hoặc mật khẩu không đúng”, tăng bộ đếm đăng nhập sai; không tiết lộ tài khoản có tồn tại hay không.',
    '4b. Tài khoản ngừng hoạt động hoặc bị khóa quản trị: từ chối đăng nhập và hiển thị lý do phù hợp; không cấp token.',
    '4c. Vai trò customer: báo tài khoản khách hàng chỉ được đăng nhập trên ứng dụng khách hàng; không cấp token cho trang quản trị.'
  ]
},
{
  id: 'UC02', name: 'Tìm kiếm và lọc sản phẩm', actors: 'Khách vãng lai, Khách hàng thành viên.',
  description: 'Khách tải danh sách sản phẩm rồi tìm kiếm, lọc danh mục, khoảng giá, khuyến mãi, tình trạng tồn và miền xuất xứ ngay trên thiết bị.',
  preconditions: 'Khách mở ứng dụng. Lần tải danh sách đầu tiên cần kết nối được máy chủ.',
  postconditions: 'Ứng dụng hiển thị sản phẩm phù hợp và số kết quả, hoặc trạng thái không có kết quả. Danh sách đã tải được giữ trong bộ nhớ thiết bị.',
  main: [
    'Khách mở thẻ Trang chủ; ứng dụng gửi yêu cầu lấy danh sách sản phẩm.',
    'BUS kiểm tra cache danh sách sản phẩm có thời hạn 15 phút. Nếu còn hạn thì dùng dữ liệu trong cache.',
    'Nếu cache trống, hết hạn hoặc đã bị vô hiệu hóa, BUS gọi DAO đọc sản phẩm, danh mục và khuyến mãi từ CSDL. Danh sách bao gồm sản phẩm hết hàng nhưng chưa ngừng bán để bộ lọc tình trạng hoạt động đúng.',
    'BUS ánh xạ dữ liệu trả về và lưu cache 15 phút; máy chủ trả danh sách cho ứng dụng.',
    'Ứng dụng giữ danh sách trong bộ nhớ và hiển thị sản phẩm.',
    'Khách nhập từ khóa hoặc chọn bộ lọc/Loại trừ. Ứng dụng lọc trên danh sách đã tải, không gọi API cho từng lần lọc: giữa các nhóm là VÀ; trong một nhóm là HOẶC; loại trừ là KHÔNG.',
    'Ứng dụng hiển thị danh sách phù hợp và số kết quả. Khi cần dữ liệu mới, ứng dụng tải lại danh sách; thay đổi dữ liệu ở server phải vô hiệu hóa cache liên quan.'
  ],
  alternatives: [
    '1a. Mất mạng hoặc không nhận được phản hồi: báo lỗi kết nối và cho tải lại.',
    '6a. Không có kết quả: hiển thị thông báo không tìm thấy và cho phép Thiết lập lại bộ lọc.',
    '7a. Giá hoặc tồn kho thay đổi sau khi tải: kết quả trên thiết bị có thể cũ cho đến khi tải lại. Khi đặt hàng, server luôn đọc và kiểm tra giá/tồn kho hiện tại theo UC03.'
  ]
},
{
  id: 'UC03', name: 'Đặt hàng trên ứng dụng', actors: 'Khách hàng thành viên, Khách vãng lai.',
  description: 'Khách gửi giỏ hàng để tạo đơn online. Máy chủ kiểm tra người nhận, tính lại tiền, xử lý voucher/điểm và giữ hàng bằng cách trừ kho trong cùng một giao dịch.',
  preconditions: 'Giỏ hàng có ít nhất một sản phẩm. Khách đã đăng nhập hoặc chọn tiếp tục không đăng nhập và có phiên khách vãng lai hợp lệ. Có thông tin người nhận và phương thức thanh toán được hỗ trợ.',
  postconditions: 'Thành công: đơn ở trạng thái “Chờ xác nhận”; kho đã trừ để giữ hàng; voucher được giữ chỗ và điểm đã dùng bị trừ nếu là thành viên; trang quản trị được báo có đơn mới. COD/chuyển khoản chưa tự được đánh dấu đã thanh toán. Với MoMo, hệ thống tạo liên kết theo UC04. Thất bại trước COMMIT: không lưu bất kỳ thay đổi nào của đơn, kho, điểm hoặc voucher. Gửi lại cùng yêu cầu không tạo đơn thứ hai.',
  main: [
    'Khách nhập người nhận, kiểm tra giỏ hàng, chọn thanh toán; thành viên có thể chọn voucher và số điểm muốn dùng.',
    'Giao diện tạo và lưu requestId cùng nội dung yêu cầu. Khi gửi lại cùng lần đặt hàng, phải giữ nguyên cả mã và nội dung.',
    'BUS kiểm tra tên, số điện thoại Việt Nam, địa chỉ, số lượng từng dòng từ 1 đến 1.000 và phương thức thanh toán. Khách vãng lai không được dùng voucher hoặc điểm.',
    'BUS mở transaction mức Serializable; DAO tìm đơn theo mã yêu cầu, kiểm tra chủ yêu cầu và nội dung đã lưu. Mã yêu cầu có ràng buộc duy nhất.',
    'Với yêu cầu mới, DAO đọc sản phẩm/ưu đãi hiện tại và khóa dữ liệu điểm/voucher của thành viên khi cần. BUS tính lại tiền trên server: không tin giá từ thiết bị, áp dụng ưu đãi hợp lệ và điểm sử dụng theo quy ước 1 điểm = 1.000đ; kiểm tra tổng tiền khách đã xác nhận.',
    'BUS tạo đơn “Chờ xác nhận” và chi tiết, giữ chỗ voucher, trừ điểm đã dùng của thành viên trong transaction hiện tại.',
    'DAO trừ tồn kho từng mặt hàng bằng cập nhật có điều kiện chỉ khi còn đủ số lượng; ghi lịch sử kho. Dừng xử lý khi có mặt hàng trừ kho thất bại.',
    'Khi mọi thay đổi thành công, lưu và COMMIT đồng thời đơn, chi tiết, kho, lịch sử kho, điểm và voucher.',
    'Sau COMMIT, làm mới cache liên quan và thông báo có đơn mới tới trang quản trị. Nếu chọn MoMo, tạo giao dịch/liên kết theo UC04.',
    'Giao diện hiển thị mã đơn. Nếu có liên kết MoMo thì mở thanh toán; việc tạo đơn thành công không đồng nghĩa đã thanh toán.'
  ],
  alternatives: [
    '3a. Dữ liệu không hợp lệ: trả lỗi để khách sửa, chưa mở transaction. Khách vãng lai cố dùng voucher/điểm bị từ chối và được yêu cầu đăng nhập.',
    '4a. Cùng requestId, chủ và nội dung đã xử lý: kết thúc transaction đọc, giải phóng khóa rồi trả đơn cũ; không trừ kho, điểm hay giữ voucher lần hai.',
    '4b. Mã yêu cầu đã tồn tại nhưng khác nội dung hoặc chủ yêu cầu: ROLLBACK và từ chối; không trả dữ liệu đơn cho người không có quyền.',
    '5a. Sản phẩm ngừng bán, ưu đãi sai/hết hạn, thiếu điểm hoặc tổng tiền thay đổi: ROLLBACK và yêu cầu cập nhật giỏ hàng.',
    '7a. Có sản phẩm không đủ tồn kho hoặc lỗi lưu: ROLLBACK toàn bộ; nêu sản phẩm thiếu hàng khi phù hợp.',
    '9a. Đơn đã COMMIT nhưng chưa tạo được liên kết MoMo: giữ đơn đã tạo, báo trạng thái chờ thanh toán và cho kiểm tra/thử lại; không tạo một đơn mới.',
    '10a. Mạng chập chờn: gửi lại đúng requestId và payload đã lưu; máy chủ xử lý như 4a nếu đơn đã được tạo.'
  ]
},
{
  id: 'UC04', name: 'Thanh toán qua MoMo', actors: 'Khách hàng; Cổng MoMo hoặc bộ giả lập thanh toán. UC06 được kích hoạt từ giao diện POS do nhân viên vận hành.',
  description: 'Tạo liên kết MoMo cho đơn chờ thanh toán và ghi nhận kết quả từ thông báo server đã kiểm tra hợp lệ. Phân biệt trạng thái thanh toán với trạng thái xử lý/giao hàng của đơn.',
  preconditions: 'Đơn online hoặc POS đã được COMMIT, chọn MoMo và còn số tiền cần thanh toán. Bên yêu cầu có quyền truy cập đơn. Khi nhận IPN, giao dịch phải được đối chiếu theo tham chiếu thanh toán.',
  postconditions: 'Thành công: giao dịch “Hoàn tất”, đơn “Đã thanh toán”. Đơn online giữ trạng thái nghiệp vụ hiện tại: nếu đang “Chờ xác nhận” thì vẫn cần nhân viên nhận đơn ở UC07. Đơn POS được hoàn tất, cộng điểm và đánh dấu voucher đã dùng đúng một lần. Hóa đơn được đồng bộ theo vòng đời, nhật ký được ghi, cache/thông báo được cập nhật. Kết quả thất bại hợp lệ: giao dịch thất bại, đơn tiếp tục chờ thanh toán. Khoản thu mới cho đơn đã hủy/đã trả đủ được ghi nhận cần hoàn tiền.',
  main: [
    'Sau khi tạo đơn hoặc khi thử lại thanh toán, giao diện yêu cầu tạo liên kết MoMo; Controller chuyển tới BUS.',
    'DAO đọc đơn và các giao dịch. BUS kiểm tra quyền truy cập, phương thức MoMo, trạng thái đơn và số tiền phải trả.',
    'BUS tạo giao dịch chờ thanh toán với tham chiếu riêng, lưu qua DAO rồi gửi yêu cầu tạo thanh toán tới cổng.',
    'Cổng trả payUrl. BUS trả kết quả qua Controller tới giao diện; khách mở liên kết và xác nhận hoặc hủy thanh toán.',
    'Cổng gửi IPN bất đồng bộ. BUS kiểm tra chữ ký và mã đối tác; không dùng màn hình chuyển hướng của khách làm bằng chứng thanh toán.',
    'Nếu thông báo hợp lệ, BUS mở transaction, khóa giao dịch và đơn, đọc dữ liệu theo tham chiếu và đối chiếu số tiền/tham chiếu với dữ liệu đã lưu.',
    'Với khoản thanh toán thành công cho đơn còn hợp lệ, cập nhật giao dịch hoàn tất và trạng thái đã thanh toán. Đơn online giữ trạng thái xử lý hiện tại; đơn POS chuyển hoàn tất, cộng điểm và chuyển voucher sang Đã dùng.',
    'Lưu đồng bộ giao dịch, đơn, điểm/voucher nếu có, hóa đơn và nhật ký trong cùng transaction; COMMIT, sau đó làm mới cache và báo trang quản trị.',
    'Controller phản hồi kết quả xử lý cho cổng. Giao diện gọi API kiểm tra trạng thái khi còn chờ và màn hình còn mở, rồi hiển thị Đã thanh toán/Thất bại/Đang chờ đúng kết quả server.'
  ],
  alternatives: [
    '2a. Đơn bị hủy, đã trả đủ, không thuộc quyền truy cập hoặc không cho thanh toán MoMo: từ chối tạo liên kết.',
    '3a/4a. Lỗi tạo liên kết hoặc timeout: không đánh dấu đã trả tiền; giữ đơn đã tạo. Nếu chưa chắc cổng đã tạo giao dịch hay chưa, phải kiểm tra/đối soát lần thử trước khi tạo khoản thanh toán khác.',
    '5a. Chữ ký hoặc mã đối tác sai: từ chối IPN, không thay đổi đơn/giao dịch.',
    '6a. Không tìm thấy giao dịch, sai tham chiếu hoặc số tiền không khớp: ROLLBACK và từ chối.',
    '6b. Thông báo lặp của kết quả đã áp dụng: kết thúc transaction mà không lặp cập nhật, cộng điểm, dùng voucher hoặc tạo hóa đơn.',
    '6c. Một khoản thu mới thành công cho đơn đã hủy hoặc đã được trả đủ: ghi nhận cần hoàn tiền, lưu nhật ký, COMMIT và báo quản trị viên; không hồi sinh hoặc hoàn tất lại đơn.',
    '6d. Kết quả thất bại/hủy hợp lệ: cập nhật giao dịch thất bại, giữ đơn chờ thanh toán và COMMIT; cho phép thử lại có kiểm soát.',
    'Ghi chú: hiện hệ thống dùng chế độ giả lập. Các bước kiểm tra và quy tắc vòng đời là thiết kế thống nhất, cần đối chiếu riêng khi triển khai cổng thực tế.'
  ]
},
{
  id: 'UC05', name: 'Nhận voucher vào ví', actors: 'Khách hàng thành viên.',
  description: 'Thành viên lưu voucher công khai hoặc nhập mã để nhận voucher vào ví; hệ thống chống nhận trùng và phát vượt số lượng.',
  preconditions: 'Khách đã đăng nhập. Không đang bị giới hạn nhập mã do thử quá nhiều lần.',
  postconditions: 'Thành công: thêm một voucher vào ví, tăng số lượt đã phát đúng một lần và làm mới cache liên quan. Thất bại: không thêm voucher và không tăng số lượt; transaction/khóa được giải phóng.',
  main: [
    'Khách bấm Lưu voucher hoặc nhập mã trên ứng dụng; giao diện gửi yêu cầu kèm token.',
    'Controller xác thực thành viên và kiểm tra giới hạn nhập mã.',
    'BUS yêu cầu DAO mở transaction mức Serializable và khóa dữ liệu phát hành voucher cần xử lý.',
    'DAO đọc tài khoản khách, chương trình voucher và lần nhận trước đó. BUS kiểm tra khách còn hoạt động, voucher/mã hợp lệ, trong thời gian nhận, còn lượt và khách chưa nhận.',
    'Nếu hợp lệ, thêm CustomerVoucher và tăng Promotions.ClaimedCount trong cùng transaction. CSDL có ràng buộc duy nhất theo khách và voucher.',
    'Lưu và COMMIT, giải phóng khóa; làm mới cache voucher/chương trình liên quan.',
    'Máy chủ trả voucher, ứng dụng hiển thị Đã lưu vào ví.'
  ],
  alternatives: [
    '2a. Chưa đăng nhập: trả 401. Nhập mã sai quá nhiều lần: trả 429 và thời gian thử lại.',
    '4a. Mã không tồn tại: ROLLBACK, báo không tìm thấy voucher.',
    '4b. Đã nhận: ROLLBACK, báo Bạn đã nhận mã này.',
    '4c. Hết lượt, hết thời gian nhận hoặc khách ngừng hoạt động: ROLLBACK và báo lý do.',
    '5a. Nhận đồng thời hoặc lỗi lưu: ràng buộc/transaction ngăn nhận trùng và phát quá số lượng; ROLLBACK toàn bộ, giải phóng khóa và trả lỗi phù hợp.'
  ]
},
{
  id: 'UC06', name: 'Bán hàng tại quầy (POS)', actors: 'Nhân viên được cấp quyền bán hàng.',
  description: 'Nhân viên lập đơn tại quầy, áp dụng ưu đãi hợp lệ và thu tiền mặt hoặc MoMo. Các nhánh thanh toán có trạng thái và kết quả hiển thị riêng.',
  preconditions: 'Nhân viên đã đăng nhập và có quyền bán hàng; giỏ có mặt hàng. Khi thử lại yêu cầu chưa rõ kết quả, giữ nguyên requestId và nội dung đã lưu.',
  postconditions: 'Tiền mặt: đơn Hoàn tất, đã thu tiền, trừ kho/điểm đã dùng, cộng điểm thưởng, voucher Đã dùng và có hóa đơn. MoMo trước callback: đơn chờ thanh toán, kho đã trừ giữ hàng, voucher được giữ, điểm đã dùng bị trừ; chưa cộng điểm thưởng. MoMo thành công: UC04 hoàn tất đơn POS đúng một lần. Lỗi trước COMMIT: không có thay đổi nào của checkout được lưu.',
  main: [
    'Nhân viên chọn sản phẩm, số lượng và khách hàng nếu có; chọn voucher/sự kiện và điểm muốn dùng.',
    'Chọn Tiền mặt hoặc MoMo. Chỉ nhánh tiền mặt cần nhập tiền khách đưa. Giao diện tạo/lưu requestId và payload rồi gửi yêu cầu checkout.',
    'Controller xác thực/phân quyền. BUS mở transaction mức Serializable và tra đơn theo mã yêu cầu, chủ yêu cầu, nội dung.',
    'Với yêu cầu mới, DAO đọc giá/ưu đãi và khóa dữ liệu điểm/voucher liên quan. BUS tính tổng tiền trên server, kiểm tra dữ liệu, điểm và tổng tiền đã xác nhận.',
    'Nếu trả tiền mặt, kiểm tra tiền khách đưa không nhỏ hơn tổng phải trả. Kiểm tra này không áp dụng cho MoMo.',
    'Lưu đơn và chi tiết, giữ voucher, trừ điểm đã dùng; trừ kho có điều kiện theo từng mặt hàng và ghi lịch sử kho trong cùng transaction.',
    'Tiền mặt: hoàn tất đơn, ghi nhận khoản thu, cộng điểm theo quy ước mỗi 10.000đ được 1 điểm, chuyển voucher sang Đã dùng và tạo hóa đơn. MoMo: giữ trạng thái chờ thanh toán, chưa cộng điểm, chưa hiển thị Đã thu tiền.',
    'Ghi nhật ký, lưu và COMMIT toàn bộ; làm mới cache liên quan.',
    'Tiền mặt: trả hóa đơn và tiền thừa để in. MoMo: sau COMMIT tạo liên kết/QR theo UC04, hiển thị chờ thanh toán; callback hợp lệ hoàn tất đơn POS, cộng điểm và đồng bộ hóa đơn.'
  ],
  alternatives: [
    '3a. Yêu cầu đã xử lý với cùng mã/chủ/nội dung: kết thúc transaction đọc rồi trả đơn cũ; không tạo đơn, trừ kho hay áp dụng quyền lợi lần hai.',
    '3b. Mã đã tồn tại nhưng khác chủ/nội dung: ROLLBACK và từ chối.',
    '4a. Giá/ưu đãi thay đổi, dữ liệu sai hoặc thiếu điểm: ROLLBACK, báo lý do hoặc tổng tiền mới để nhân viên xác nhận lại.',
    '5a. Tiền mặt khách đưa không đủ: ROLLBACK và báo lỗi; chưa tạo đơn hoàn tất.',
    '6a. Không đủ tồn kho/lỗi lưu: dừng và ROLLBACK toàn bộ checkout.',
    '9a. Chưa tạo được liên kết MoMo sau COMMIT: giữ đơn cũ chờ thanh toán; kiểm tra/thử lại liên kết theo UC04, không tạo đơn mới.',
    'Mất phản hồi: giao diện gửi lại đúng requestId và payload đã lưu; không đổi giỏ của yêu cầu đang chờ xác định kết quả.'
  ]
},
{
  id: 'UC07', name: 'Xử lý đơn hàng online', actors: 'Nhân viên được cấp quyền xử lý đơn; xác nhận chuyển khoản cần quyền thu/xác nhận thanh toán tương ứng.',
  description: 'Nhân viên nhận hoặc từ chối đơn online, sau đó ghi nhận giao hàng và hoàn tất. Trạng thái thanh toán độc lập với bước nhân viên tiếp nhận đơn.',
  preconditions: 'Nhân viên đã đăng nhập, có quyền và truy cập được đơn. Nhận/từ chối áp dụng cho đơn Chờ xác nhận. Giao/hoàn tất áp dụng cho đơn Đang xử lý. Các điều kiện được kiểm tra lại sau khi khóa đơn.',
  postconditions: 'Nhận đơn: chuyển Đang xử lý, ghi người nhận đơn và nhật ký. Từ chối: đơn bị hủy, hoàn kho và điểm đã dùng, giải phóng voucher; đơn đã thu tiền được ghi nhận cần hoàn tiền. Hoàn tất: đã thu đủ tiền, đơn Hoàn tất, cộng điểm, voucher Đã dùng và đồng bộ hóa đơn đúng một lần.',
  main: [
    'Nhân viên mở đơn online và chọn Xác nhận hoặc Từ chối kèm lý do. Đơn online trả MoMo trước vẫn cần bước nhận đơn nếu đang Chờ xác nhận.',
    'Controller kiểm tra quyền. BUS mở transaction, khóa đơn và đọc trạng thái mới nhất cùng thông tin thanh toán/quyền lợi đã giữ.',
    'Với thao tác xác nhận và đơn còn Chờ xác nhận, chuyển Đang xử lý, gán nhân viên xử lý, ghi nhật ký và COMMIT. Làm mới thông báo trạng thái và cập nhật màn hình.',
    'Nhân viên chuẩn bị, giao hàng, sau đó bấm Đã giao/Hoàn tất. Đây là một yêu cầu riêng: BUS mở transaction mới, khóa và đọc lại đơn/thanh toán.',
    'BUS kiểm tra đơn còn Đang xử lý. MoMo/chuyển khoản phải đã nhận đủ tiền. COD ghi nhận tiền mặt đã thu khi giao.',
    'Chuyển Hoàn tất, cộng điểm thưởng, đánh dấu voucher Đã dùng, đồng bộ hóa đơn và ghi nhật ký trong cùng transaction.',
    'Lưu và COMMIT; làm mới cache và thông báo trạng thái. Giao diện hiển thị kết quả.'
  ],
  alternatives: [
    '2a. Đơn không tồn tại hoặc không còn Chờ xác nhận: ROLLBACK, báo 404/409; không ghi đè trạng thái mới.',
    '2b. Nhân viên từ chối đơn chờ và có lý do: hủy đơn, hoàn kho/điểm đã dùng, giải phóng voucher, ghi lịch sử và lý do trong cùng transaction rồi COMMIT. Nếu đã thu tiền, ghi nhận cần hoàn tiền và báo quản trị viên. Làm mới cache và thông báo tồn/trạng thái.',
    '4a/5a. Đơn không còn Đang xử lý, đã hủy hoặc đã hoàn tất: ROLLBACK và từ chối; không cộng điểm, thu COD hoặc tạo hóa đơn lần hai.',
    '5b. Đơn MoMo/chuyển khoản chưa nhận tiền: ROLLBACK, báo cần xác nhận thanh toán trước khi hoàn tất.',
    '5c. Với chuyển khoản, nhân viên có quyền có thể dùng thao tác riêng Đã nhận chuyển khoản sau khi kiểm tra ngân hàng, rồi thực hiện lại hoàn tất.',
    'Có lỗi lưu trong bất kỳ transaction nào: ROLLBACK toàn bộ thay đổi của transaction đó và trả lỗi phù hợp.'
  ]
},
{
  id: 'UC08', name: 'Thêm sản phẩm mới', actors: 'Quản trị viên, Nhân viên được cấp quyền quản lý sản phẩm.',
  description: 'Thêm sản phẩm kèm hình ảnh tùy chọn, kiểm tra dữ liệu và tham chiếu, chống trùng SKU và làm mới danh sách sản phẩm.',
  preconditions: 'Người dùng đã đăng nhập và có quyền thêm sản phẩm; danh mục, đơn vị tính và nhà cung cấp được chọn đã tồn tại khi áp dụng.',
  postconditions: 'Thành công: sản phẩm và đường dẫn ảnh hợp lệ được lưu; cache danh sách được vô hiệu hóa để lần tải tiếp theo lấy dữ liệu mới. Giao diện quản trị tải lại danh sách; ứng dụng khách hàng nhận sản phẩm mới khi tải lại catalog. Thất bại: không tạo sản phẩm; ảnh mới không được tham chiếu được dọn khi phù hợp.',
  main: [
    'Người dùng nhập tên, SKU, danh mục, đơn vị tính, nhà cung cấp, giá bán, tồn ban đầu và chọn hình ảnh nếu có; bấm Lưu.',
    'Giao diện gửi dữ liệu và file ảnh; Controller xác thực/phân quyền rồi gọi BUS.',
    'BUS kiểm tra tên không trống, giá lớn hơn 0, SKU đúng định dạng, tồn không âm và ảnh hợp lệ; DAO kiểm tra SKU chưa tồn tại và các tham chiếu hợp lệ.',
    'Nếu có ảnh, lưu ảnh đã kiểm tra tại kho hình ảnh và nhận đường dẫn. Không tiếp tục tạo sản phẩm nếu lưu ảnh thất bại.',
    'BUS chuyển sản phẩm kèm đường dẫn ảnh tới DAO; DAO lưu CSDL. CSDL có ràng buộc SKU duy nhất để chống trùng khi tạo đồng thời.',
    'Sau khi lưu thành công, BUS làm mới cache danh sách sản phẩm, trả ProductDTO. Giao diện báo Thêm thành công và tải lại danh sách.'
  ],
  alternatives: [
    '3a. Dữ liệu không hợp lệ: trả danh sách lỗi theo trường; không lưu sản phẩm hoặc ảnh mới.',
    '4a. Lưu ảnh thất bại: báo lỗi hình ảnh, không tạo sản phẩm.',
    '5a. SKU bị tạo trùng đồng thời hoặc lỗi ghi CSDL: không tạo sản phẩm; xóa ảnh mới không còn được tham chiếu nếu đã lưu, trả lỗi phù hợp.',
    'Sửa/xóa không nằm trong sơ đồ tạo mới này. Khi sửa/xóa vẫn phải kiểm tra quyền và dữ liệu, xử lý ảnh/tham chiếu phù hợp và làm mới cache; tồn kho không sửa trực tiếp trong màn hình sửa sản phẩm.'
  ]
},
{
  id: 'UC09', name: 'Nhập hàng từ nhà cung cấp', actors: 'Nhân viên, Quản trị viên có quyền nhập hàng.',
  description: 'Tạo phiếu nhập chờ xử lý; chỉ cộng kho khi hoàn tất nhận hàng. Có thể hủy phiếu đang chờ mà không thay đổi kho.',
  preconditions: 'Người dùng đã đăng nhập và có quyền. Nhà cung cấp/sản phẩm được chọn hợp lệ. Hoàn tất/hủy chỉ áp dụng khi phiếu còn Chờ xử lý; kiểm tra lại trong transaction sau khi khóa phiếu.',
  postconditions: 'Tạo phiếu: trạng thái Chờ xử lý, kho giữ nguyên. Hoàn tất: phiếu Hoàn tất, cộng kho, ghi lịch sử/nhật ký; tiền nhập được đưa vào Tổng chi báo cáo theo ngày hoàn tất. Hủy phiếu chờ: trạng thái Đã hủy, kho giữ nguyên. Lỗi: không cập nhật dở dang hoặc cộng kho lần hai.',
  main: [
    'Người dùng chọn nhà cung cấp, mặt hàng, số lượng và giá nhập rồi lưu phiếu.',
    'BUS kiểm tra số lượng dương, giá nhập hợp lệ và yêu cầu DAO kiểm tra nhà cung cấp/sản phẩm đang hoạt động; lưu phiếu và chi tiết ở trạng thái Chờ xử lý. Chưa cộng kho.',
    'Khi nhận hàng, người dùng mở phiếu và bấm Hoàn tất; Controller gọi BUS.',
    'BUS yêu cầu DAO mở transaction mức Serializable, khóa phiếu, đọc chi tiết và kiểm tra phiếu tồn tại, vẫn Chờ xử lý.',
    'DAO đọc và khóa các sản phẩm trong phiếu; nếu thiếu sản phẩm thì dừng và ROLLBACK.',
    'Với từng dòng, cộng số lượng vào tồn kho và ghi lịch sử kho với lý do Nhập hàng + mã phiếu.',
    'Đặt trạng thái phiếu thành Hoàn tất, ghi thời gian hoàn tất/người thực hiện và nhật ký; lưu và COMMIT đồng thời phiếu, tồn kho, lịch sử.',
    'Sau COMMIT, làm mới cache sản phẩm/báo cáo và phát thông báo tồn kho thay đổi; giao diện hiển thị phiếu Hoàn tất.'
  ],
  alternatives: [
    '2a. Dữ liệu hoặc tham chiếu không hợp lệ: báo lỗi, không tạo phiếu.',
    '3a. Hủy phiếu: mở transaction và khóa phiếu như bước 4; nếu còn Chờ xử lý thì đặt Đã hủy, ghi nhật ký và COMMIT; không thay đổi kho.',
    '4a. Phiếu không tồn tại, đã hoàn tất hoặc đã hủy: ROLLBACK và báo lỗi; không cộng kho lần hai.',
    '5a. Có sản phẩm không còn tồn tại: ROLLBACK toàn bộ và báo sản phẩm gây lỗi.',
    '6a/7a. Lỗi lưu: ROLLBACK toàn bộ cập nhật phiếu và kho; không phát thông báo hoàn tất.'
  ]
},
{
  id: 'UC10', name: 'Xem thống kê, báo cáo', actors: 'Quản trị viên có quyền xem báo cáo.',
  description: 'Xem số liệu hóa đơn và nhập hàng theo ngày/tháng/quý/năm, bảng Pivot và biểu đồ; xuất Excel từ đúng phiên bản dữ liệu đã xem hoặc in/lưu PDF.',
  preconditions: 'Quản trị viên đã đăng nhập và có quyền xem báo cáo. Muốn xuất Excel, phải có báo cáo đã tải cùng bộ lọc và snapshotId tương ứng.',
  postconditions: 'Giao diện hiển thị số liệu, bộ lọc đã áp dụng và snapshotId. Xuất Excel thành công dùng đúng snapshot/bộ lọc đang hiển thị; nếu dữ liệu đã thay đổi hoặc snapshot không còn hợp lệ thì yêu cầu tải lại. In/PDF dùng báo cáo đang hiển thị.',
  main: [
    'Quản trị viên chọn khoảng ngày và kiểu gom tháng/quý/năm rồi bấm Xem báo cáo.',
    'Giao diện gửi bộ lọc. BUS kiểm tra ngày bắt đầu không sau ngày kết thúc, kiểu kỳ hợp lệ và khoảng thời gian không quá 21 năm.',
    'BUS kiểm tra cache bộ dữ liệu báo cáo có TTL 10 phút. Nếu còn hạn thì dùng snapshot hiện tại.',
    'Nếu cache trống, hết hạn hoặc bị vô hiệu hóa, DAO đọc hóa đơn đã thanh toán, phiếu nhập đã hoàn tất, sản phẩm và nhân viên liên quan. BUS tạo snapshotId mới và cache bộ dữ liệu 10 phút.',
    'BUS lọc theo thời gian Việt Nam, tính Tổng thu, Tổng chi và Lợi nhuận theo quy ước của báo cáo là Tổng thu trừ Tổng chi nhập hàng; dựng các bảng Pivot có dòng/cột Tổng cộng.',
    'Máy chủ trả dữ liệu và snapshotId; giao diện hiển thị bảng/biểu đồ cùng bộ lọc đã áp dụng.',
    'Khi xuất Excel, giao diện gửi lại đúng bộ lọc và snapshotId đang hiển thị. BUS kiểm tra phiên bản còn hợp lệ rồi dựng file từ đúng snapshot và bộ lọc, trả file tải về.',
    'Khi In/Lưu PDF, giao diện mở chế độ in từ báo cáo đang hiển thị.'
  ],
  alternatives: [
    '2a. Ngày hoặc kiểu kỳ không hợp lệ: trả lỗi và yêu cầu chọn lại, không tạo báo cáo.',
    '6a. Không có dữ liệu: vẫn hiển thị trạng thái không có số liệu trong khoảng/bộ lọc đã chọn.',
    '7a. Snapshot hết hạn hoặc dữ liệu đã thay đổi: trả 409 với thông báo “Dữ liệu đã thay đổi, vui lòng xem lại báo cáo trước khi xuất Excel”; không tự xuất phiên bản mới khác với màn hình.',
    'Ghi chú: bán hàng/nhập hàng làm mới cache báo cáo liên quan. TTL báo cáo 10 phút khác TTL danh sách sản phẩm 15 phút; không dùng một thời hạn chung cho cả hai.'
  ]
},
{
  id: 'UC11', name: 'Phân quyền theo vai trò', actors: 'Quản trị viên được cấp quyền quản lý phân quyền.',
  description: 'Người quản trị chọn vai trò và thay danh sách quyền. Việc thay quyền phải nguyên tử và quyền mới được áp dụng ở yêu cầu nghiệp vụ tiếp theo.',
  preconditions: 'Người dùng đã đăng nhập và được phép quản lý phân quyền. Danh sách vai trò và các quyền hệ thống đã được định nghĩa.',
  postconditions: 'Thành công: toàn bộ danh sách quyền của vai trò được thay trong một transaction và cache liên quan được cập nhật/vô hiệu hóa. Tài khoản thuộc vai trò dùng quyền hiện tại ở yêu cầu tiếp theo vì tầng phân quyền đọc qua DAO từ CSDL, không chỉ dựa vào quyền cũ trong JWT. Thất bại: giữ nguyên danh sách quyền trước đó.',
  main: [
    'Quản trị viên chọn vai trò. Giao diện yêu cầu toàn bộ quyền và quyền hiện tại của vai trò; máy chủ đọc qua BUS/DAO và trả danh sách đã đánh dấu.',
    'Quản trị viên tích/bỏ quyền và bấm Lưu; giao diện gửi danh sách mã quyền mới.',
    'Controller xác thực/phân quyền. BUS yêu cầu DAO mở transaction, khóa vai trò và đọc danh sách quyền hợp lệ.',
    'BUS kiểm tra vai trò tồn tại, không sửa vai trò customer hoặc mã vai trò hệ thống, mọi quyền gửi lên đều tồn tại; vai trò admin phải giữ quyền quản lý tài khoản và phân quyền. Áp dụng giới hạn cấp quyền/tự sửa vai trò đối với người thao tác khi có.',
    'DAO xóa liên kết quyền cũ và thêm liên kết quyền mới trong cùng transaction; lưu và COMMIT. Không để việc xóa thành công nhưng thêm thất bại làm mất quyền.',
    'BUS cập nhật/vô hiệu hóa cache role liên quan, trả vai trò đã cập nhật. Giao diện báo thành công.',
    'Ở yêu cầu nghiệp vụ tiếp theo của tài khoản thuộc vai trò, tầng phân quyền đọc quyền hiện tại qua DAO và cho phép/từ chối theo quyền mới.'
  ],
  alternatives: [
    '3a. Không có quyền quản lý phân quyền: từ chối 403 trước khi cập nhật.',
    '4a. Vai trò không tồn tại: ROLLBACK, trả 404.',
    '4b. Sửa vai trò customer/mã hệ thống, mã quyền không hợp lệ hoặc bỏ quyền quản trị bắt buộc của admin: ROLLBACK và từ chối với lý do.',
    '4c. Người không phải admin cố cấp quyền họ không có hoặc tự sửa vai trò khi bị cấm: ROLLBACK và trả 403.',
    '5a. Lỗi trong lúc thay quyền: ROLLBACK toàn bộ, giữ nguyên quyền cũ và báo lỗi.'
  ]
}
];
const out = path.join(__dirname, 'english');
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'Dac-Ta-Use-Case-Tieng-Viet.json'), JSON.stringify(cases, null, 2), 'utf8');
let html = '<!doctype html><html lang="vi"><meta charset="utf-8"><title>Đặc tả use case đã chỉnh</title><style>body{font:15px/1.5 Arial;max-width:1100px;margin:32px auto;color:#172b4d}table{border-collapse:collapse;width:100%;margin-bottom:35px}th,td{border:1px solid #aab4c2;padding:10px;vertical-align:top;text-align:left}th{width:180px;background:#eaf1fa}p{margin:0 0 8px}section{break-before:page}h1{font-size:24px}h2{font-size:20px}</style><h1>Đặc tả use case đã chỉnh — tiếng Việt</h1><p>Sơ đồ tương ứng dùng tiếng Anh. Đây là bản thiết kế đã chỉnh theo tài liệu, chưa xác nhận toàn bộ luồng đã có trong mã nguồn.</p>';
const esc = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
for (const uc of cases) {
  const rows = [ ['Mã chức năng',uc.id], ['Tên chức năng',uc.name], ['Tác nhân',uc.actors], ['Mô tả',uc.description], ['Điều kiện trước',uc.preconditions], ['Điều kiện sau',uc.postconditions], ['Luồng xử lý chính',uc.main.map((s,i)=>`${i+1}. ${s}`)], ['Luồng thay thế / ngoại lệ',uc.alternatives] ];
  html += `<section><h2>${uc.id} – ${esc(uc.name)}</h2><table>` + rows.map(([label, value]) => `<tr><th>${esc(label)}</th><td>${(Array.isArray(value) ? value : [value]).map(s=>`<p>${esc(s)}</p>`).join('')}</td></tr>`).join('') + '</table></section>';
}
fs.writeFileSync(path.join(out, 'Dac-Ta-Tieng-Viet.html'), html + '</html>', 'utf8');
console.log(`Wrote ${cases.length} revised Vietnamese use-case specifications.`);
