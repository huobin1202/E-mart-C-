using backend.Data;
using backend.Models;
using Microsoft.EntityFrameworkCore;

namespace backend.Repository;

public sealed class RoleRepository // Lớp "thủ kho" Vai trò
{
    private readonly AppDbContext _context; // Kết nối database
    public RoleRepository(AppDbContext context) => _context = context; // Hàm khởi tạo: nhận kết nối database

    public Task<List<Role>> GetAllAsync() => _context.Roles.AsNoTracking() // Hàm lấy tất cả vai trò (chỉ đọc)
        .Include(r => r.RolePermissions).ThenInclude(rp => rp.Permission) // Lấy kèm các mã quyền của từng vai trò
        .OrderBy(r => r.Name).ToListAsync(); // Sắp theo tên rồi đọc database

    public Task<List<Permission>> GetPermissionsAsync() => _context.Permissions // Hàm lấy tất cả mã quyền
        .AsNoTracking().OrderBy(p => p.Code).ToListAsync(); // Chỉ đọc, sắp theo mã quyền

    public Task<Role?> GetByIdAsync(int id) => _context.Roles // Hàm tìm 1 vai trò theo id
        .Include(r => r.RolePermissions).ThenInclude(rp => rp.Permission) // Lấy kèm các mã quyền
        .FirstOrDefaultAsync(r => r.Id == id); // Không có thì trả null

    public Task<bool> ExistsByNameAsync(string name, int? excludeId = null) => // Hàm kiểm tra tên vai trò đã có chưa
        _context.Roles.AnyAsync(r => r.Name == name && (!excludeId.HasValue || r.Id != excludeId.Value)); // Có vai trò nào trùng tên (bỏ qua chính nó khi sửa) không?

    public async Task<List<Permission>> GetPermissionsByIdsAsync(IEnumerable<int> ids) // Hàm lấy các mã quyền theo danh sách id
    {
        var distinctIds = ids.Distinct().ToList(); // Bỏ id bị lặp
        return await _context.Permissions.Where(p => distinctIds.Contains(p.Id)).ToListAsync(); // Lấy các mã quyền có id nằm trong danh sách
    }

    public Task<int> IncrementUserSessionsAsync(int roleId) => _context.Users.Where(u => u.RoleId == roleId) // Hàm đăng xuất mọi người thuộc vai trò này
        .ExecuteUpdateAsync(update => update.SetProperty(u => u.SessionVersion, u => u.SessionVersion + 1)); // Tăng số phiên của họ ngay trong database (không cần SaveChanges)

    public async Task<Role> SaveAsync(Role role) { await _context.SaveChangesAsync(); return role; } // Hàm lưu mọi thay đổi đang chờ vào database
    public void Add(Role role) => _context.Roles.Add(role); // Hàm đưa vai trò mới vào danh sách chờ lưu (chưa lưu)

    public void ReplacePermissions(Role role, IEnumerable<Permission> permissions) // Hàm thay danh sách quyền của vai trò
    {
        _context.RolePermissions.RemoveRange(role.RolePermissions); // Đánh dấu xóa hết quyền cũ
        role.RolePermissions = permissions.Select(p => new RolePermission { RoleId = role.Id, PermissionId = p.Id }).ToList(); // Gắn danh sách quyền mới (lưu khi gọi SaveAsync)
    }
}
