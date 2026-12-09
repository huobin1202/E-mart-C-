using Microsoft.AspNetCore.Mvc;
using backend.Services;
using Microsoft.AspNetCore.Authorization;
using backend.DTO;

namespace backend.Controllers
{
    [ApiController] // Đánh dấu lớp này là một API
    [Route("api/[controller]")] // Đường dẫn gốc: /api/users
    [Authorize] // Bắt buộc phải đăng nhập
    public class UsersController : ControllerBase // Lớp "phục vụ" của Tài khoản người dùng
    {
        private readonly UserService _userService; // Biến giữ "bếp trưởng" Tài khoản

        public UsersController(UserService userService) // Hàm khởi tạo: nhận UserService
        {
            _userService = userService; // Cất Service vào biến
        }

        // GET api/users/paginated?page=1&pageSize=10
        [HttpGet("paginated")] // GET /api/users/paginated = danh sách tài khoản có tìm, lọc, chia trang
        public async Task<ActionResult> GetPaginated( // Hàm lấy danh sách tài khoản
            [FromQuery] int page = 1, // Trang số mấy (mặc định 1)
            [FromQuery] int pageSize = 10, // Mỗi trang bao nhiêu tài khoản (mặc định 10)
            [FromQuery] string? role = null, // Lọc theo vai trò (admin, staff, customer...)
            [FromQuery] bool? isActive = null, // Lọc theo trạng thái hoạt động / bị khóa
            [FromQuery] string? search = null) // Từ khóa tìm kiếm
        {
            if (page < 1) page = 1; // Trang nhỏ hơn 1 thì về trang 1
            pageSize = Math.Clamp(pageSize, 1, 100); // Kẹp số dòng mỗi trang trong khoảng 1–100

            var users = await _userService.GetPaginatedAsync(page, pageSize, role, isActive, search); // Nhờ Service lọc và chia trang
            return Ok(users); // Trả 200 kèm danh sách
        }

        [HttpGet("getalluser")] // GET /api/users/getalluser = lấy tất cả tài khoản (không chia trang)
        public async Task<ActionResult> GetAllUsers() // Hàm lấy tất cả tài khoản
        {
            var users = await _userService.GetAllUsersAsync(); // Nhờ Service lấy hết
            return Ok(users); // Trả 200
        }

        [HttpGet("{id:int}")] // GET /api/users/{id} = xem chi tiết 1 tài khoản
        public async Task<ActionResult> GetUserById(int id) // Hàm xem chi tiết tài khoản theo id
        {
            var user = await _userService.GetUserByIdAsync(id); // Nhờ Service tìm tài khoản
            if (user == null) // Không có...
                return NotFound($"User with ID {id} not found"); // ...→ 404

            return Ok(user); // Có → 200 (dữ liệu không chứa mật khẩu)
        }

        [HttpPost] // POST /api/users = thêm tài khoản mới
        public async Task<ActionResult> CreateUser([FromBody] UserDTO? request) // Hàm thêm tài khoản; thông tin trong thân request
        {
            if (request == null) // Không gửi dữ liệu gì...
                return BadRequest("Dữ liệu tạo tài khoản không được để trống."); // ...→ 400

            NormalizeUserDto(request); // Chuẩn hóa dữ liệu: cắt khoảng trắng, vai trò viết thường
            ModelState.Clear(); // Xóa kết quả kiểm tra cũ để kiểm tra lại từ đầu
            if (request.Role != "customer" && !request.EmployeeId.HasValue) // Tài khoản nội bộ (admin/staff) mà không gắn nhân viên...
                return BadRequest("Tài khoản nội bộ (admin/staff) phải gắn với một hồ sơ nhân viên."); // ...→ 400
            if (request.Role == "customer" && !request.CustomerId.HasValue) // Tài khoản khách hàng mà không gắn hồ sơ khách...
                return BadRequest("CustomerId is required for a customer account."); // ...→ 400
            if (request.Role == "admin" && request.CustomerId.HasValue) // Tài khoản admin mà lại gắn hồ sơ khách...
                return BadRequest("Admin accounts cannot be linked to a customer profile."); // ...→ 400

            if (string.IsNullOrWhiteSpace(request.Password)) // Thiếu mật khẩu...
            {
                ModelState.AddModelError(nameof(UserDTO.Password), "Password is required."); // ...ghi nhận lỗi
            }

            if (!TryValidateModel(request)) // Kiểm tra định dạng dữ liệu, có lỗi...
                return ValidationProblem(ModelState); // ...→ 400

            if (await _userService.UserExistsUsernameAsync(request.Username)) // Tên đăng nhập đã có người dùng...
                return Conflict("Tên đăng nhập đã tồn tại."); // ...→ 409

            if (!string.IsNullOrWhiteSpace(request.Email) && await _userService.UserExistsEmailAsync(request.Email)) // Có email mà email đã có người dùng...
                return Conflict("Email đã được sử dụng."); // ...→ 409

            UserDTO? createdUser; // Biến chứa tài khoản sẽ tạo
            try // Thử tạo; Service báo lỗi dữ liệu thì nhảy xuống catch
            {
                createdUser = await _userService.CreateUserAsync(request); // Nhờ Service tạo tài khoản
            }
            catch (ArgumentException ex) // Service báo dữ liệu không hợp lệ...
            {
                return BadRequest(ex.Message); // ...→ 400 kèm lý do
            }
            if (createdUser == null) // Phòng hờ: không tạo được...
                return StatusCode(500, "Unable to create user."); // ...→ 500 (lỗi server)

            return CreatedAtAction(nameof(GetUserById), new { id = createdUser.Id }, createdUser); // Thành công → 201 kèm tài khoản mới
        }

        [HttpPut("{id:int}")] // PUT /api/users/{id} = sửa tài khoản
        public async Task<ActionResult> UpdateUser(int id, [FromBody] UserDTO? request) // Hàm sửa tài khoản
        {
            if (id <= 0) // Id không hợp lệ...
                return BadRequest("User ID must be greater than 0."); // ...→ 400
            if (request == null) // Không gửi dữ liệu...
                return BadRequest("Dữ liệu cập nhật tài khoản không được để trống."); // ...→ 400

            NormalizeUserDto(request); // Chuẩn hóa dữ liệu
            ModelState.Clear(); // Xóa kết quả kiểm tra cũ
            if (request.Role != "customer" && !request.EmployeeId.HasValue) // Tài khoản nội bộ phải gắn nhân viên...
                return BadRequest("Tài khoản nội bộ (admin/staff) phải gắn với một hồ sơ nhân viên."); // ...thiếu → 400
            if (request.Role == "customer" && !request.CustomerId.HasValue) // Tài khoản khách phải gắn hồ sơ khách...
                return BadRequest("CustomerId is required for a customer account."); // ...thiếu → 400
            if (request.Role == "admin" && request.CustomerId.HasValue) // Admin không được gắn hồ sơ khách...
                return BadRequest("Admin accounts cannot be linked to a customer profile."); // ...→ 400

            if (!TryValidateModel(request)) // Kiểm tra định dạng dữ liệu, có lỗi...
                return ValidationProblem(ModelState); // ...→ 400

            if (await _userService.UserExistsUsernameAsync(request.Username, id)) // Tên đăng nhập trùng với tài khoản KHÁC (truyền id để bỏ qua chính nó)...
                return Conflict("Tên đăng nhập đã tồn tại."); // ...→ 409

            if (!string.IsNullOrWhiteSpace(request.Email) && await _userService.UserExistsEmailAsync(request.Email, id)) // Email trùng với tài khoản KHÁC...
                return Conflict("Email đã được sử dụng."); // ...→ 409

            UserDTO? updatedUser; // Biến chứa tài khoản sau khi sửa
            try // Thử sửa; Service báo lỗi thì nhảy xuống catch
            {
                updatedUser = await _userService.UpdateUserAsync(id, request); // Nhờ Service sửa tài khoản
            }
            catch (ArgumentException ex) // Service báo dữ liệu không hợp lệ...
            {
                return BadRequest(ex.Message); // ...→ 400 kèm lý do
            }
            if (updatedUser == null) // Không có tài khoản này...
                return NotFound($"User with ID {id} not found"); // ...→ 404

            return Ok(updatedUser); // Thành công → 200
        }

        [HttpPatch("{id:int}/status")] // PATCH /api/users/{id}/status = khóa / mở khóa tài khoản
        public async Task<ActionResult> UpdateStatus(int id, [FromQuery] bool isActive) // Hàm khóa/mở: isActive=true là mở, false là khóa
        {
            if (id <= 0) // Id không hợp lệ...
                return BadRequest("User ID must be greater than 0."); // ...→ 400

            var updatedUser = await _userService.UpdateStatusAsync(id, isActive); // Nhờ Service đổi trạng thái
            if (updatedUser == null) // Không có tài khoản...
                return NotFound($"User with ID {id} not found"); // ...→ 404

            return Ok(updatedUser); // Thành công → 200
        }

        [HttpDelete("{id:int}")] // DELETE /api/users/{id} = xóa tài khoản
        public async Task<ActionResult> DeleteUser(int id) // Hàm xóa tài khoản
        {
            if (id <= 0) // Id không hợp lệ...
                return BadRequest("User ID must be greater than 0."); // ...→ 400

            var deleted = await _userService.DeleteUserAsync(id); // Nhờ Service xóa (tài khoản đã có hoạt động thì Service báo lỗi → 409)
            if (!deleted) // Không tìm thấy...
                return NotFound($"User with ID {id} not found"); // ...→ 404

            return NoContent(); // Xóa xong → 204
        }

        private static void NormalizeUserDto(UserDTO request) // Hàm phụ: chuẩn hóa dữ liệu tài khoản gửi lên
        {
            request.Role = request.Role?.Trim().ToLowerInvariant() ?? "staff"; // Vai trò viết thường; không gửi thì mặc định là staff
            request.Username = request.Username?.Trim() ?? string.Empty; // Cắt khoảng trắng thừa ở tên đăng nhập
            request.Email = string.IsNullOrWhiteSpace(request.Email) ? null : request.Email.Trim(); // Email trống thì coi như không có
            request.FullName = string.IsNullOrWhiteSpace(request.FullName) // Họ tên trống thì coi như không có, có thì cắt khoảng trắng
                ? null
                : request.FullName.Trim();
        }
    }
}
