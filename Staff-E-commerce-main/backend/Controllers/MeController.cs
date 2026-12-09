using System.ComponentModel.DataAnnotations;
using System.Security.Claims;
using backend.DTO;
using backend.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace backend.Controllers
{
    [ApiController] // Đánh dấu lớp này là một API
    [Route("api/me")] // Đường dẫn gốc: /api/me ("tôi" = người đang đăng nhập)
    [Authorize] // Bắt buộc phải đăng nhập
    public class MeController : ControllerBase // Lớp "phục vụ" Hồ sơ của tôi
    {
        private readonly UserService _userService; // Service tài khoản

        public MeController(UserService userService) // Hàm khởi tạo
        {
            _userService = userService;
        }

        [HttpGet("access")] // GET /api/me/access = lấy quyền của tôi
        public async Task<IActionResult> GetAccess() // Hàm lấy vai trò và mã quyền của người đang đăng nhập
        {
            var id = ResolveUserId(); // Lấy id của tôi từ token (không lấy từ URL)
            if (id is null) return Unauthorized(); // Token không có id → 401
            var access = await _userService.GetAccessAsync(id.Value); // Nhờ Service lấy vai trò + danh sách mã quyền
            return access == null ? Unauthorized() : Ok(access); // Không thấy → 401; thấy → 200 (frontend dùng để ẩn/hiện menu)
        }

        [HttpGet] // GET /api/me = xem hồ sơ của tôi
        public async Task<ActionResult> GetProfile() // Hàm xem hồ sơ của người đang đăng nhập
        {
            var userId = ResolveUserId(); // Lấy id từ token → không xem trộm được hồ sơ người khác
            if (userId == null) // Token không có id...
                return Unauthorized("Missing user id in token."); // ...→ 401

            var user = await _userService.GetUserByIdAsync(userId.Value); // Nhờ Service tìm tài khoản
            if (user == null) // Không có...
                return NotFound("User not found."); // ...→ 404

            return Ok(MapToMeDto(user)); // Trả 200 kèm tên đăng nhập, email, họ tên
        }

        [HttpPut] // PUT /api/me = sửa hồ sơ của tôi
        public async Task<ActionResult> UpdateProfile([FromBody] MeDTO request) // Hàm sửa hồ sơ; thông tin mới trong thân request
        {
            var userId = ResolveUserId(); // Lấy id từ token
            if (userId == null) // Không có id...
                return Unauthorized("Missing user id in token."); // ...→ 401

            ModelState.Remove(nameof(MeDTO.Username)); // Bỏ kiểm tra tự động của Username (tự kiểm tra ở bên dưới)
            ModelState.Remove(nameof(MeDTO.Email)); // Bỏ kiểm tra tự động của Email
            ModelState.Remove(nameof(MeDTO.FullName)); // Bỏ kiểm tra tự động của FullName

            ValidateProfilePayload(request); // Tự kiểm tra: tên đăng nhập 3–150 ký tự, email đúng dạng
            if (!ModelState.IsValid) // Có lỗi...
                return ValidationProblem(ModelState); // ...→ 400

            if (await _userService.UserExistsUsernameAsync(request.Username, userId.Value)) // Tên đăng nhập đã có người KHÁC dùng...
                return Conflict("Tên đăng nhập đã tồn tại."); // ...→ 409

            if (await _userService.UserExistsEmailAsync(request.Email, userId.Value)) // Email đã có người KHÁC dùng...
                return Conflict("Email đã được sử dụng."); // ...→ 409

            var updated = await _userService.UpdateProfileAsync(userId.Value, request); // Nhờ Service sửa hồ sơ
            if (updated == null) // Không có tài khoản...
                return NotFound("User not found."); // ...→ 404

            return Ok(MapToMeDto(updated)); // Thành công → 200
        }

        [HttpPut("change-password")] // PUT /api/me/change-password = đổi mật khẩu
        public async Task<ActionResult> ChangePassword([FromBody] MeDTO request) // Hàm đổi mật khẩu của chính mình
        {
            var userId = ResolveUserId(); // Lấy id từ token → chỉ đổi được mật khẩu của chính mình
            if (userId == null) // Không có id...
                return Unauthorized("Missing user id in token."); // ...→ 401

            // Ignore profile fields when validating password-only payloads
            ModelState.Remove(nameof(MeDTO.Username)); // Đổi mật khẩu thì không cần kiểm tra tên đăng nhập
            ModelState.Remove(nameof(MeDTO.Email)); // ...không cần kiểm tra email
            ModelState.Remove(nameof(MeDTO.FullName)); // ...không cần kiểm tra họ tên

            if (string.IsNullOrWhiteSpace(request.CurrentPassword)) // Thiếu mật khẩu hiện tại...
                ModelState.AddModelError(nameof(MeDTO.CurrentPassword), "Current password is required."); // ...ghi nhận lỗi

            if (string.IsNullOrWhiteSpace(request.NewPassword)) // Thiếu mật khẩu mới...
                ModelState.AddModelError(nameof(MeDTO.NewPassword), "New password is required."); // ...ghi nhận lỗi

            if (string.IsNullOrWhiteSpace(request.ConfirmNewPassword)) // Thiếu ô nhập lại mật khẩu...
                ModelState.AddModelError(nameof(MeDTO.ConfirmNewPassword), "Password confirmation is required."); // ...ghi nhận lỗi

            if (!ModelState.IsValid) // Có lỗi nào ở trên...
                return ValidationProblem(ModelState); // ...→ 400

            var result = await _userService.ChangePasswordAsync( // Nhờ Service đổi mật khẩu
                userId.Value,
                request.CurrentPassword!,
                request.NewPassword!
            );

            if (result == UserService.ChangePasswordResult.UserNotFound) // Không có tài khoản...
                return NotFound("User not found."); // ...→ 404

            if (result == UserService.ChangePasswordResult.InvalidCurrentPassword) // Mật khẩu hiện tại gõ sai...
                return BadRequest("Mật khẩu hiện tại sai."); // ...→ 400

            return NoContent(); // Đổi xong → 204 (thành công, không gửi kèm dữ liệu)
        }

        private int? ResolveUserId() // Hàm phụ: đọc id người dùng từ token
        {
            var userIdClaim = User.FindFirst("uid") // Tìm thông tin "uid" trong token...
                            ?? User.FindFirst("userId") // ...không có thì tìm "userId"...
                            ?? User.FindFirst(ClaimTypes.NameIdentifier); // ...không có nữa thì tìm NameIdentifier

            return int.TryParse(userIdClaim?.Value, out var uid) ? uid : (int?)null; // Đổi sang số; không đổi được thì trả null
        }

        private static MeDTO MapToMeDto(UserDTO user) // Hàm phụ: chỉ lấy tên đăng nhập, email, họ tên để trả ra
        {
            return new MeDTO
            {
                Username = user.Username ?? string.Empty,
                Email = user.Email ?? string.Empty,
                FullName = user.FullName
            };
        }

        private void ValidateProfilePayload(MeDTO request) // Hàm phụ: tự kiểm tra dữ liệu hồ sơ
        {
            if (string.IsNullOrWhiteSpace(request.Username)) // Thiếu tên đăng nhập → lỗi
            {
                ModelState.AddModelError(nameof(MeDTO.Username), "Username is required.");
            }
            else if (request.Username.Length < 3) // Ngắn hơn 3 ký tự → lỗi
            {
                ModelState.AddModelError(nameof(MeDTO.Username), "Username must be at least 3 characters.");
            }
            else if (request.Username.Length > 150) // Dài hơn 150 ký tự → lỗi
            {
                ModelState.AddModelError(nameof(MeDTO.Username), "Username must be at most 150 characters.");
            }

            if (string.IsNullOrWhiteSpace(request.Email)) // Thiếu email → lỗi
            {
                ModelState.AddModelError(nameof(MeDTO.Email), "Email is required.");
            }
            else if (!new EmailAddressAttribute().IsValid(request.Email)) // Email sai định dạng → lỗi
            {
                ModelState.AddModelError(nameof(MeDTO.Email), "Email is invalid.");
            }
            else if (request.Email.Length > 255) // Email dài hơn 255 ký tự → lỗi
            {
                ModelState.AddModelError(nameof(MeDTO.Email), "Email must be at most 255 characters.");
            }
        }
    }
}
