using backend.DTO;
using backend.Repository;

namespace backend.Services;

public sealed class AuthService // Lớp "bếp trưởng" Đăng nhập
{
    private readonly UserRepository _users; // Thủ kho tài khoản
    private readonly JwtService _jwt; // Dịch vụ tạo token JWT (vé vào cửa)

    public AuthService(UserRepository users, JwtService jwt) // Hàm khởi tạo
    {
        _users = users;
        _jwt = jwt;
    }

    public async Task<(AuthResponse? Response, string? Error, int StatusCode)> LoginAsync(LoginRequest request) // Hàm kiểm tra đăng nhập
    {
        if (string.IsNullOrWhiteSpace(request.Username) || string.IsNullOrWhiteSpace(request.Password)) // Thiếu tên đăng nhập hoặc mật khẩu...
            return (null, "Vui lòng nhập tên đăng nhập và mật khẩu", 400); // ...→ 400

        var user = await _users.GetForLoginAsync(request.Username); // Tìm tài khoản theo tên đăng nhập
        if (user is null || !BCrypt.Net.BCrypt.Verify(request.Password, user.PasswordHash)) // Không có tài khoản, hoặc mật khẩu gõ vào không khớp bản mã hóa BCrypt trong database...
            return (null, "Tên đăng nhập hoặc mật khẩu không đúng", 401); // ...→ 401 (không nói rõ sai cái nào để kẻ xấu khó dò)

        if (!user.IsActive || user.IsLocked || !user.RoleEntity.IsActive || user.Employee?.IsActive == false) // Tài khoản bị khóa, vai trò bị tắt hoặc nhân viên đã nghỉ...
            return (null, "Tài khoản đã bị khóa. Vui lòng liên hệ quản trị viên", 401); // ...→ 401

        if (string.Equals(user.RoleEntity.Name, "customer", StringComparison.OrdinalIgnoreCase)) // Tài khoản khách hàng...
            return (null, "Tài khoản khách hàng chỉ đăng nhập trên ứng dụng khách hàng.", 403); // ...không được vào trang quản trị → 403

        user.LastLogin = DateTime.UtcNow; // Ghi lại thời điểm đăng nhập
        await _users.UpdateAsync(user); // Lưu vào database
        var (token, expiresIn) = _jwt.GenerateToken(user); // Tạo token JWT (chứa id, vai trò, số phiên, hạn dùng, có chữ ký của server)
        return (new AuthResponse // Trả kết quả đăng nhập gồm:
        {
            Token = token, // token (vé vào cửa)
            TokenType = "Bearer", // loại token
            ExpiresIn = expiresIn, // thời gian token còn hiệu lực
            UserId = user.Id, // id tài khoản
            UserName = user.Username, // tên đăng nhập
            Role = user.RoleEntity.Name // vai trò (admin, staff...)
        }, null, 200); // Mã 200: đăng nhập thành công
    }
}
