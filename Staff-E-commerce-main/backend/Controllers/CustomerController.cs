using Microsoft.AspNetCore.Mvc; // Nạp thư viện web của ASP.NET để viết API
using backend.Services; // Dùng các lớp Service (bếp trưởng xử lý nghiệp vụ)
using backend.DTO; // Dùng các DTO (gói dữ liệu nhận vào / gửi ra)
using Microsoft.EntityFrameworkCore; // Dùng EF Core để bắt lỗi do database báo về

namespace backend.Controllers // Khai báo "ngăn chứa" các Controller (người phục vụ)
{
    [ApiController] // Đánh dấu lớp này là một API
    [Route("api/[controller]")] // Đường dẫn gốc của lớp này là /api/customers
    public class CustomersController : ControllerBase // Lớp "phục vụ" của chức năng Khách hàng
    {
        private readonly CustomerService _service; // Biến giữ "bếp trưởng" Khách hàng để gọi tới

        public CustomersController(CustomerService service) // Hàm khởi tạo: hệ thống tự đưa CustomerService vào
        {
            _service = service; // Cất Service vào biến để các hàm bên dưới dùng
        }

        // GET api/customers/paginated?page=1&pageSize=10
        [HttpGet("paginated")] // API cũ: GET /api/customers/paginated (chỉ chia trang, không lọc)
        public async Task<ActionResult> GetPaginated( // Hàm lấy danh sách khách theo trang
            [FromQuery] int page = 1, // Số trang lấy từ URL, không gửi thì là trang 1
            [FromQuery] int pageSize = 10) // Số khách mỗi trang, không gửi thì là 10
        {
            var (items, totalPages) = await _service.GetPaginatedAsync(page, pageSize); // Nhờ Service lấy khách của trang này và tổng số trang
            return Ok(new { items, totalPages }); // Trả mã 200 (thành công) kèm danh sách và tổng số trang
        }

        // GET api/customers/search?keyword=...
        [HttpGet("search")] // API cũ: GET /api/customers/search?keyword=... (tìm theo tên)
        public async Task<ActionResult> Search([FromQuery] string keyword) // Hàm tìm khách theo tên, từ khóa lấy trên URL
        {
            if (string.IsNullOrWhiteSpace(keyword)) // Nếu người dùng không gõ từ khóa...
                return BadRequest("Keyword is required"); // ...thì trả lỗi 400: thiếu từ khóa

            var items = await _service.SearchByNameAsync(keyword); // Nhờ Service tìm khách có tên chứa từ khóa
            return Ok(items); // Trả 200 kèm kết quả tìm được
        }

        //GET api/customers?page=1&pageSize=10&keyword=
        [HttpGet("")] // API chính: GET /api/customers (danh sách có tìm, lọc, chia trang)
        //Lấy danh sách khách hàng theo trang, số lượng, từ khóa và trạng thái
        public async Task<ActionResult> GetFilteredAndPaginatedCustomers( // Hàm lấy danh sách khách hàng
            [FromQuery] int page = 1, // Đang xem trang số mấy (mặc định trang 1)
            [FromQuery] int pageSize = 10, // Mỗi trang bao nhiêu khách (mặc định 10)
            [FromQuery] string? keyword = null, // Từ khóa tìm kiếm (được bỏ trống)
            [FromQuery] string? status = null) // Lọc trạng thái: "active" = đang hoạt động, "inactive" = đã tắt (được bỏ trống)
        {//Goi Service để lấy danh sách khách hàng theo trang, số lượng, từ khóa và trạng thái
            var result = await _service.GetFilteredAndPaginatedAsync(page, pageSize, keyword, status); // Nhờ Service tìm, lọc và chia trang
            return Ok(result); // Trả 200 kèm danh sách
        }

        [HttpGet("{id:int}")] //Lấy thông tin khách hàng theo Id
        public async Task<ActionResult> GetCustomerById(int id) // Hàm xem chi tiết 1 khách, id lấy trên URL
        {
            //Gọi Service để lấy thông tin khách hàng theo Id
            var result = await _service.GetCustomerByIdAsync(id); // Nhờ Service tìm khách có id này
            if (!result.Success && result.StatusCode == 404) // Nếu Service báo không tìm thấy...
            {
                return NotFound(result.Errors); // ...thì trả 404 (không tìm thấy)
            }
            return Ok(result.Data); // Tìm thấy: trả 200 kèm thông tin khách
        }

        // POST api/customers
        [HttpPost("")] // POST /api/customers = thêm khách mới
        public async Task<ActionResult> CreateCustomer([FromBody] CustomerCreateDTO createDto) // Hàm thêm khách; thông tin khách nằm trong thân request (FromBody)
        {
            try // Thử chạy đoạn bên dưới; nếu database báo lỗi thì nhảy xuống catch
            {
                var result = await _service.CreateCustomerAsync(createDto); //Gọi Service xử lý, chờ kết quả
                return result.Success ? StatusCode(201, result.Data) : Failure(result); //Thành công → 201 + dữ liệu. Thất bại → trả mã lỗi Service báo lỗi
            }
            catch (DbUpdateException exception) when (IsUniqueViolation(exception)) // Chỉ khi database thật sự báo trùng mới trả 409
            {
                return Conflict(new { message = "Số điện thoại hoặc email đã được dùng cho khách hàng khác." }); // Trả 409: số điện thoại hoặc email bị trùng
            }
        }

        // PATCH api/customers/{id}
        [HttpPatch("{id:int}")] // PATCH /api/customers/{id} = sửa thông tin khách
        public async Task<ActionResult> UpdateCustomer(int id, [FromBody] CustomerUpdateDTO updateDto) // Hàm sửa khách: id trên URL, thông tin mới trong thân request
        {
            try // Thử chạy; database báo lỗi thì nhảy xuống catch
            {
                var result = await _service.UpdateCustomerAsync(id, updateDto); // Nhờ Service sửa khách
                return result.Success ? Ok(result.Data) : Failure(result); // Thành công trả 200; thất bại trả mã lỗi Service báo (404 hoặc 409)
            }
            catch (DbUpdateException exception) when (IsUniqueViolation(exception)) // Phòng hờ: database báo trùng dữ liệu
            {
                return Conflict(new { message = "Số điện thoại hoặc email đã được dùng cho khách hàng khác." }); // Trả 409: số điện thoại hoặc email bị trùng
            }
        }

        // PUT api/customers/{id}
        [HttpPut("{id:int}")] // PUT /api/customers/{id} = bật / tắt hoạt động của khách
        public async Task<ActionResult> UpdateActiveCustomer(int id, [FromBody] CustomerUpdateActiveDTO activeDto) // Hàm bật/tắt: nhận IsActive (true = bật, false = tắt)
        {
            var result = await _service.UpdateActiveCustomerAsync(id, activeDto.IsActive); // Nhờ Service đổi trạng thái
            return result.Success ? Ok(result.Data) : Failure(result); // Thành công trả 200, không thấy khách trả 404
        }

        /// <summary>
        /// Only a profile that was never used can be removed. Customers with orders, invoices, vouchers, points
        /// or a login account are kept so their history stays intact; they can be set to inactive instead.
        /// </summary>
        [HttpDelete("{id:int}")] // DELETE /api/customers/{id} = xóa khách
        public async Task<IActionResult> DeleteCustomer(int id) // Hàm xóa khách theo id
        {
            if (await _service.HasLoginAccountAsync(id)) // Khách này có tài khoản đăng nhập không?
                return Conflict(new { message = "Không thể xóa khách hàng đang có tài khoản đăng nhập. Hãy chuyển trạng thái khách hàng sang Không hoạt động để khóa đăng nhập và giữ nguyên lịch sử." }); // Có thì không cho xóa, trả 409
            if (await _service.HasBusinessHistoryAsync(id)) // Khách đã từng có đơn hàng, hóa đơn, voucher hoặc điểm chưa?
                return Conflict(new { message = "Khách hàng đã có đơn hàng, hóa đơn, voucher hoặc điểm thưởng nên không thể xóa. Hãy chuyển sang Không hoạt động để giữ nguyên lịch sử." }); // Có thì không cho xóa (để giữ lịch sử), trả 409

            try // Thử xóa; database báo lỗi thì nhảy xuống catch
            {
                if (!await _service.DeleteCustomerAsync(id)) // Nhờ Service xóa; nếu nhận về false (không tìm thấy khách)...
                    return NotFound(new { message = "Không tìm thấy khách hàng." }); // ...thì trả 404
                return NoContent(); // Xóa xong: trả 204 (thành công, không gửi kèm dữ liệu)
            }
            catch (DbUpdateException) // Phòng hờ: database báo còn dữ liệu khác đang dùng khách này
            {
                return Conflict(new { message = "Không thể xóa khách hàng vì hồ sơ đang được dữ liệu nghiệp vụ khác tham chiếu." }); // Trả 409
            }
        }

        private ObjectResult Failure<T>(ServiceResultDTO<T> result) => // Hàm phụ: đổi lỗi do Service báo thành câu trả lời có mã lỗi
            StatusCode(result.StatusCode, new { message = result.Errors.FirstOrDefault() ?? "Yêu cầu không hợp lệ.", errors = result.Errors }); // Trả đúng mã lỗi (VD 404, 409) kèm câu thông báo lỗi đầu tiên

        // SQL Server error 2601/2627 = unique index/constraint violation. Other save errors must not be reported as "trùng".
        private static bool IsUniqueViolation(DbUpdateException exception) =>
            exception.InnerException is Microsoft.Data.SqlClient.SqlException sql && (sql.Number == 2601 || sql.Number == 2627);
    }
}
