using backend.DTO;
using backend.Models;
using backend.Repository;
using backend.Security;
using System.Security.Claims;

namespace backend.Services;

public sealed class RoleService // Lớp "bếp trưởng" Vai trò: kiểm tra luật phân quyền rồi xử lý
{
    private readonly RoleRepository _repository; // Thủ kho Vai trò
    private readonly BusMemoryCache<RoleDTO> _cache; // Cache danh sách vai trò (bản chụp trong RAM)
    private readonly BusMemoryCache<Permission> _permissionCache; // Cache danh sách mã quyền
    private readonly IHttpContextAccessor _httpContextAccessor; // Dùng để biết ai đang gửi request
    private readonly ActorPermissionService _actor; // Dùng để biết người đang thao tác có những quyền gì
    private static readonly TimeSpan CacheTtl = TimeSpan.FromMinutes(15); // Cache tự hết hạn sau 15 phút

    public RoleService(RoleRepository repository, BusMemoryCache<RoleDTO> cache, BusMemoryCache<Permission> permissionCache,
        IHttpContextAccessor httpContextAccessor, ActorPermissionService actor)
    { _repository = repository; _cache = cache; _permissionCache = permissionCache; _httpContextAccessor = httpContextAccessor; _actor = actor; }

    public async Task<IReadOnlyList<RoleDTO>> GetRolesAsync() // Hàm lấy danh sách vai trò
    {
        var (items, _) = await _cache.GetOrCreateAsync(async () => (await _repository.GetAllAsync()).Select(Map).ToList(), CacheTtl); // Có trong cache thì lấy luôn, chưa có thì nhờ thủ kho đọc database
        return items; // Trả danh sách vai trò
    }

    public async Task<IReadOnlyList<Permission>> GetPermissionsAsync() // Hàm lấy danh sách mã quyền
    {
        var (items, _) = await _permissionCache.GetOrCreateAsync(() => _repository.GetPermissionsAsync(), CacheTtl); // Có trong cache thì lấy luôn, chưa có thì đọc database
        return items; // Trả danh sách mã quyền
    }

    public async Task<(RoleDTO? Result, string? Error, int StatusCode)> CreateAsync(RoleDTO request) // Hàm tạo vai trò mới
    {
        request.Name = request.Name.Trim().ToLowerInvariant(); // Chuẩn hóa tên: cắt khoảng trắng, đổi hết sang chữ thường
        if (await _repository.ExistsByNameAsync(request.Name)) return (null, "Tên vai trò đã tồn tại.", 409); // Tên vai trò đã có → 409
        var permissions = await _repository.GetPermissionsByIdsAsync(request.PermissionIds); // Lấy các mã quyền được chọn từ database
        if (permissions.Count != request.PermissionIds.Distinct().Count()) return (null, "One or more permissions do not exist.", 400); // Có mã quyền không tồn tại → 400
        var grantIssue = await _actor.GrantIssueAsync(permissions.Select(permission => permission.Code)); // Kiểm tra người tạo có đủ các quyền mình định cấp không
        if (grantIssue != null) return (null, grantIssue, 403); // Cấp quyền mà chính mình không có → 403
        var role = new Role { Name = request.Name, Description = request.Description?.Trim(), IsActive = request.IsActive }; // Tạo vai trò mới
        role.RolePermissions = permissions.Select(p => new RolePermission { Permission = p }).ToList(); // Gắn các mã quyền vào vai trò
        _repository.Add(role); // Đưa vai trò vào danh sách chờ lưu
        var saved = await _repository.SaveAsync(role); // Lưu vào database
        var result = Map(saved); _cache.AddOrUpdate(result, item => item.Id); // Đổi sang DTO và thêm vào cache
        return (result, null, 201); // Báo thành công 201
    }

    public async Task<(RoleDTO? Result, string? Error, int StatusCode)> UpdateAsync(int id, RoleDTO request) // Hàm sửa vai trò / đổi quyền
    {
        var role = await _repository.GetByIdAsync(id); // Tìm vai trò trong database
        if (role is null) return (null, null, 404); // Không có → 404
        if (role.Name == "admin" && !IsAdminActor()) // Vai trò admin mà người sửa không phải admin...
            return (null, "Chỉ quản trị viên được thay đổi vai trò admin.", 403); // ...→ 403
        if (role.Name == "customer") return (null, "Quyền khách hàng được áp dụng cố định, không cấu hình trong phân quyền nội bộ.", 409); // Vai trò khách hàng là cố định, không cho sửa → 409
        request.Name = request.Name.Trim().ToLowerInvariant(); // Chuẩn hóa tên mới
        if (await _repository.ExistsByNameAsync(request.Name, id)) return (null, "Tên vai trò đã tồn tại.", 409); // Tên mới trùng vai trò KHÁC → 409
        if (role.Name is "admin" or "staff" or "customer" && role.Name != request.Name) return (null, "Không thể đổi mã vai trò hệ thống.", 409); // Không cho đổi tên 3 vai trò hệ thống → 409
        if (role.Name == "admin" && !request.IsActive) return (null, "Không thể ngừng hoạt động vai trò quản trị hệ thống.", 409); // Không cho tắt vai trò admin → 409
        var permissions = await _repository.GetPermissionsByIdsAsync(request.PermissionIds); // Lấy các mã quyền được chọn
        if (permissions.Count != request.PermissionIds.Distinct().Count()) return (null, "One or more permissions do not exist.", 400); // Có mã quyền không tồn tại → 400
        if (role.Name == "admin" && PermissionCatalog.AdministrationPermissions.Any(code => permissions.All(p => p.Code != code))) // Admin phải giữ các quyền quản trị...
            return (null, "Vai trò admin phải giữ quyền quản lý tài khoản và phân quyền để tránh mất quyền quản trị.", 409); // ...thiếu thì → 409 (tránh mất quyền quản trị)
        if (!_actor.IsAdmin) // Nếu người sửa không phải admin thì kiểm tra thêm:
        {
            // Non-admins may not widen their own role, nor grant rights they do not hold themselves.
            if (await _actor.GetRoleIdAsync() == role.Id) // Đang sửa chính vai trò của mình...
                return (null, "Bạn không thể tự thay đổi quyền của vai trò mình đang sử dụng.", 403); // ...→ 403
            var existingIds = role.RolePermissions.Select(link => link.PermissionId).ToHashSet(); // Các quyền vai trò đang có
            var grantIssue = await _actor.GrantIssueAsync(permissions.Where(p => !existingIds.Contains(p.Id)).Select(p => p.Code)); // Kiểm tra các quyền mới thêm, người sửa có đủ không
            if (grantIssue != null) return (null, grantIssue, 403); // Cấp quyền mình không có → 403
        }
        if (role.IsActive != request.IsActive || role.Name != request.Name) await _repository.IncrementUserSessionsAsync(id); // Đổi tên hoặc bật/tắt vai trò → mọi người thuộc vai trò này phải đăng nhập lại
        role.Name = request.Name; role.Description = request.Description?.Trim(); role.IsActive = request.IsActive; // Gán tên, mô tả, trạng thái mới
        _repository.ReplacePermissions(role, permissions); // Bỏ hết quyền cũ, gắn danh sách quyền mới
        var saved = await _repository.SaveAsync(role); // Lưu vào database
        var result = Map(saved); _cache.AddOrUpdate(result, item => item.Id); // Đổi sang DTO, cập nhật cache
        return (result, null, 200); // Báo thành công 200
    }

    private bool IsAdminActor() => string.Equals( // Hàm phụ: người đang thao tác có phải admin không?
        _httpContextAccessor.HttpContext?.User.FindFirst(ClaimTypes.Role)?.Value,
        "admin",
        StringComparison.OrdinalIgnoreCase);

    private static RoleDTO Map(Role role) => new() // Hàm đổi vai trò sang DTO (kèm danh sách mã quyền)
    {
        Id = role.Id, Name = role.Name, Description = role.Description, IsActive = role.IsActive,
        PermissionIds = role.RolePermissions.Select(rp => rp.PermissionId).ToList(),
        Permissions = role.RolePermissions.Where(rp => rp.Permission is not null).Select(rp => rp.Permission.Code).ToList()
    };
}
