using backend.Data;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Controllers;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.EntityFrameworkCore;
using System.Security.Claims;

namespace backend.Security;

public sealed class PermissionFilter(AppDbContext db) : IAsyncAuthorizationFilter // Lớp bảo mật LỚP 3: kiểm tra có QUYỀN gọi API này không (chạy trước mọi Controller)
{
    public async Task OnAuthorizationAsync(AuthorizationFilterContext context) // Hàm kiểm tra quyền
    {
        if (context.ActionDescriptor.EndpointMetadata.OfType<IAllowAnonymous>().Any()) return; // API cho phép không cần đăng nhập (VD đăng nhập) → bỏ qua
        if (context.ActionDescriptor is not ControllerActionDescriptor action) return; // Không phải API của Controller → bỏ qua
        var method = context.ActionDescriptor.EndpointMetadata.OfType<ReadOnlyRequestAttribute>().Any() // API được đánh dấu "chỉ đọc" thì coi như GET...
            ? "GET"
            : context.HttpContext.Request.Method; // ...còn lại lấy đúng kiểu request (GET, POST, PUT, DELETE...)
        var permission = PermissionCatalog.ForRequest(action.ControllerName, action.ActionName, method); // Tra ra mã quyền cần có. VD Customers + GET → customers.read, + POST → customers.write
        if (permission == null) // API chưa được gắn mã quyền...
        {
            // These controllers intentionally rely on ownership/role checks instead of staff permissions.
            if (action.ControllerName is "Storefront" or "Me" or "Secret") return; // ...trừ vài API tự kiểm tra riêng (VD /api/me)...
            context.Result = new ObjectResult(new { message = "Endpoint chưa được ánh xạ quyền truy cập." }) { StatusCode = 403 }; // ...còn lại chặn luôn (403) cho an toàn
            return;
        }
        var user = context.HttpContext.User; // Người đang gọi API
        if (user.Identity?.IsAuthenticated != true) // Chưa đăng nhập...
        {
            context.Result = new UnauthorizedResult(); // ...→ 401
            return;
        }
        // Customer accounts never receive access to staff APIs, even if misconfigured.
        if (!int.TryParse(user.FindFirst("uid")?.Value, out var id) || user.IsInRole("customer") || // Không đọc được id, hoặc là tài khoản khách hàng, HOẶC...
            !await db.Users.AnyAsync(u => u.Id == id && u.IsActive && !u.IsLocked && u.RoleEntity.IsActive && // ...trong database tài khoản không còn hoạt động...
                u.RoleEntity.RolePermissions.Any(rp => rp.Permission.Code == permission))) // ...hoặc vai trò KHÔNG có mã quyền cần thiết...
            context.Result = new ObjectResult(new { message = $"Bạn không có quyền {permission}." }) { StatusCode = 403 }; // ...→ 403 (không có quyền)
    }
}
