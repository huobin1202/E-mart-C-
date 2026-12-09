using backend.Data;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.EntityFrameworkCore;
using System.Security.Claims;

namespace backend.Security;

public static class SessionValidator // Lớp bảo mật LỚP 2: kiểm tra vé (token) còn hiệu lực không
{
    public static async Task ValidateAsync(TokenValidatedContext context) // Chạy ngay sau khi token được xác nhận là thật
    {
        var principal = context.Principal; // Thông tin người dùng đọc từ token
        if (!int.TryParse(principal?.FindFirst("uid")?.Value, out var id) || // Lấy id người dùng trong token...
            !int.TryParse(principal.FindFirst("session_version")?.Value, out var version)) // ...và số phiên lúc đăng nhập; thiếu một trong hai...
        {
            context.Fail("Phiên đăng nhập không hợp lệ. Vui lòng đăng nhập lại."); // ...→ từ chối (401)
            return;
        }
        var db = context.HttpContext.RequestServices.GetRequiredService<AppDbContext>(); // Mở kết nối database
        var roleName = principal.FindFirst(ClaimTypes.Role)?.Value; // Vai trò ghi trong token
        var valid = await db.Users.AsNoTracking().AnyAsync(u => u.Id == id && u.SessionVersion == version && // Kiểm tra trong database: tài khoản còn đó và SỐ PHIÊN còn khớp...
            u.IsActive && !u.IsLocked && u.RoleEntity.IsActive && // ...còn hoạt động, không bị khóa, vai trò còn bật...
            u.RoleEntity.Name == roleName && // ...vai trò không bị đổi...
            (u.EmployeeId == null || u.Employee!.IsActive) && // ...nhân viên (nếu có) chưa nghỉ...
            (u.CustomerId == null || u.Customer!.IsActive)); // ...khách (nếu có) chưa bị tắt
        if (valid) return;
        // Tell a locked account apart from an ordinary revoked session, so the app/admin site can say why the user was signed out.
        var locked = await db.Users.AsNoTracking().AnyAsync(u => u.Id == id && (!u.IsActive || u.IsLocked || !u.RoleEntity.IsActive ||
            (u.EmployeeId != null && !u.Employee!.IsActive) || (u.CustomerId != null && !u.Customer!.IsActive)));
        context.Fail(locked ? LockedMessage : RevokedMessage); // Sai bất kỳ điều nào → từ chối (401), phải đăng nhập lại
    }

    public const string LockedMessage = "Tài khoản của bạn đã bị khóa hoặc ngừng hoạt động. Vui lòng liên hệ cửa hàng hoặc quản trị viên.";
    public const string RevokedMessage = "Phiên đăng nhập đã bị thu hồi. Vui lòng đăng nhập lại.";

    // The default 401 has an empty body; send the reason from ValidateAsync so the client can show it.
    public static async Task ChallengeAsync(JwtBearerChallengeContext context)
    {
        var reason = context.AuthenticateFailure?.Message;
        if (reason != LockedMessage && reason != RevokedMessage) return; // other failures keep the default response
        context.HandleResponse();
        context.Response.StatusCode = StatusCodes.Status401Unauthorized;
        await context.Response.WriteAsJsonAsync(new { message = reason, code = reason == LockedMessage ? "account_locked" : "session_revoked" });
    }
}
