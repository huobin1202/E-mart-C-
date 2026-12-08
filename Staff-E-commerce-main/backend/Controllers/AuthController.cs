using backend.DTO;
using backend.Security;
using backend.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace backend.Controllers
{
    [ApiController] // Đánh dấu lớp này là một API
    [Route("api/[controller]")] // Đường dẫn gốc: /api/auth
    public class AuthController : ControllerBase // Lớp "phục vụ" của Đăng nhập
    {
        private readonly UserService _users; // Service tài khoản
        private readonly AuthService _auth; // Service đăng nhập
        private readonly LoginThrottle _throttle; // Bộ đếm số lần đăng nhập sai (chống dò mật khẩu)

        public AuthController(UserService users, AuthService auth, LoginThrottle throttle) // Hàm khởi tạo: nhận các Service
        {
            _users = users;
            _auth = auth;
            _throttle = throttle;
        }

        [HttpPost("register")] // POST /api/auth/register = tạo tài khoản (API phụ)
        [Authorize] // Phải đăng nhập mới gọi được
        public async Task<IActionResult> Register([FromBody] UserDTO req)
        {
            var created = await _users.CreateUserAsync(req); // Nhờ UserService tạo tài khoản
            return Created($"/api/users/{created!.Id}", created); // Trả 201 kèm tài khoản mới
        }

        [HttpPost("login")] // POST /api/auth/login = đăng nhập
        [AllowAnonymous] // Ai cũng gọi được, không cần đăng nhập trước
        public async Task<IActionResult> Login([FromBody] LoginRequest req) // Hàm đăng nhập; tên đăng nhập + mật khẩu gửi trong thân request
        {
            var ip = HttpContext.Connection.RemoteIpAddress?.ToString(); // Lấy địa chỉ IP của máy đang đăng nhập
            var username = req.Username ?? ""; // Lấy tên đăng nhập (trống thì dùng chuỗi rỗng)
            if (_throttle.RetryAfter("staff", username, ip) is { } wait) // Nếu đã sai quá nhiều lần gần đây...
                return StatusCode(429, new { message = LoginThrottle.Message(wait) }); // ...trả 429: phải chờ một lúc mới được thử lại

            var result = await _auth.LoginAsync(req); // Nhờ AuthService kiểm tra tên đăng nhập và mật khẩu
            if (result.Response is not null) // Nếu đăng nhập đúng...
            {
                _throttle.RegisterSuccess("staff", username); // ...xóa bộ đếm số lần sai
                return Ok(result.Response); // ...trả 200 kèm token (vé vào cửa)
            }
            if (result.StatusCode == 401) _throttle.RegisterFailure("staff", username, ip); // Sai mật khẩu → tăng bộ đếm số lần sai
            return StatusCode(result.StatusCode, new { message = result.Error }); // Trả mã lỗi (400, 401 hoặc 403) kèm thông báo
        }
    }
}
