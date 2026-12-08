using backend.Data;
using backend.DTO;
using backend.Models;
using Microsoft.EntityFrameworkCore;

namespace backend.Repository
{
    public class UserRepository // Lớp "thủ kho" Tài khoản
    {
        private readonly AppDbContext _context; // Kết nối database

        public UserRepository(AppDbContext context) // Hàm khởi tạo: nhận kết nối database
        {
            _context = context; // Cất kết nối vào biến
        }

        // Lấy tất cả user
        public async Task<List<User>> GetAllAsync() // Hàm lấy tất cả tài khoản
        {
            return await _context.Users // Vào bảng users
                .AsNoTracking() // Chỉ đọc → nhanh hơn
                .Include(u => u.RoleEntity) // Lấy kèm vai trò
                .Include(u => u.Employee) // Lấy kèm hồ sơ nhân viên (nếu có)
                .Include(u => u.Customer) // Lấy kèm hồ sơ khách (nếu có)
                .OrderBy(u => u.Username) // Sắp theo tên đăng nhập
                .ToListAsync(); // Chạy lệnh đọc database
        }

        // Lấy user theo Id
        public async Task<User?> GetByIdAsync(int id) // Hàm tìm 1 tài khoản theo id
        {
            return await _context.Users // Vào bảng users
                .Include(u => u.RoleEntity) // Lấy kèm vai trò
                .Include(u => u.Employee) // Lấy kèm hồ sơ nhân viên
                .Include(u => u.Customer) // Lấy kèm hồ sơ khách
                .FirstOrDefaultAsync(u => u.Id == id); // Lấy tài khoản có id khớp; không có thì null
        }

        // Lấy user theo username
        public async Task<User?> GetByUsernameAsync(string username) // Hàm tìm tài khoản theo tên đăng nhập
        {
            return await _context.Users
                .AsNoTracking()
                .FirstOrDefaultAsync(u => u.Username == username); // Lấy tài khoản có tên đăng nhập khớp
        }

        public Task<User?> GetForLoginAsync(string username) => _context.Users // Hàm tìm tài khoản để đăng nhập
            .Include(u => u.RoleEntity) // Lấy kèm vai trò (để kiểm tra vai trò còn hoạt động)
            .Include(u => u.Employee) // Lấy kèm nhân viên (để kiểm tra đã nghỉ việc chưa)
            .FirstOrDefaultAsync(u => u.Username == username); // Tìm theo tên đăng nhập

        public Task<UserAccessDTO?> GetAccessAsync(int id) => _context.Users // Hàm lấy vai trò + mã quyền của 1 tài khoản
            .AsNoTracking() // Chỉ đọc
            .Where(u => u.Id == id) // Chọn đúng tài khoản có id này
            .Select(u => new UserAccessDTO // Chỉ lấy 2 thứ:
            {
                Role = u.RoleEntity.Name, // tên vai trò
                Permissions = u.RoleEntity.RolePermissions // và danh sách mã quyền của vai trò đó
                    .Select(rp => rp.Permission.Code)
                    .ToList()
            })
            .FirstOrDefaultAsync(); // Chạy lệnh đọc; không có thì null

        // Lấy user theo email
        public async Task<User?> GetByEmailAsync(string email) // Hàm tìm tài khoản theo email
        {
            return await _context.Users
                .AsNoTracking()
                .FirstOrDefaultAsync(u => u.Email == email); // Lấy tài khoản có email khớp
        }

        public async Task<Role?> GetRoleByNameAsync(string name) // Hàm tìm vai trò theo tên
        {
            return await _context.Roles
                .FirstOrDefaultAsync(r => r.Name == name); // Lấy vai trò có tên khớp
        }

        public async Task<Employee?> GetEmployeeAsync(int id) // Hàm lấy hồ sơ nhân viên theo id
        {
            return await _context.Employees.AsNoTracking().FirstOrDefaultAsync(e => e.Id == id); // Chỉ đọc, không có thì null
        }

        public async Task<Customer?> GetCustomerAsync(int id) // Hàm lấy hồ sơ khách theo id
        {
            return await _context.Customers.AsNoTracking().FirstOrDefaultAsync(c => c.Id == id); // Chỉ đọc, không có thì null
        }

        public async Task<bool> EmployeeHasAccountAsync(int employeeId, int? excludeUserId = null) // Hàm kiểm tra nhân viên đã có tài khoản chưa
        {
            return await _context.Users.AnyAsync(u => u.EmployeeId == employeeId && // Có tài khoản nào gắn nhân viên này...
                (!excludeUserId.HasValue || u.Id != excludeUserId.Value)); // ...(bỏ qua tài khoản đang sửa) không?
        }

        public async Task<bool> CustomerHasAccountAsync(int customerId, int? excludeUserId = null) // Hàm kiểm tra khách đã có tài khoản chưa
        {
            return await _context.Users.AnyAsync(u => u.CustomerId == customerId && // Có tài khoản nào gắn khách này...
                (!excludeUserId.HasValue || u.Id != excludeUserId.Value)); // ...(bỏ qua tài khoản đang sửa) không?
        }

        // Thêm user mới
        public async Task<User> AddAsync(User user) // Hàm thêm tài khoản vào database
        {
            _context.Users.Add(user); // Đưa vào danh sách chờ lưu (chưa lưu thật)
            await _context.SaveChangesAsync(); // Chạy lệnh INSERT để lưu
            return user; // Trả tài khoản, đã có Id
        }

        // Cập nhật user
        public async Task<User> UpdateAsync(User user) // Hàm lưu thay đổi của tài khoản
        {
            _context.Users.Update(user); // Báo EF: tài khoản này đã bị sửa
            await _context.SaveChangesAsync(); // Chạy lệnh UPDATE để lưu
            return user; // Trả tài khoản đã sửa
        }

        // Xóa user
        public async Task<bool> DeleteAsync(int id) // Hàm xóa tài khoản
        {
            // Keep the checks and deletion atomic, including callers outside the HTTP filter.
            await using var transaction = _context.Database.CurrentTransaction == null // Mở "giao dịch": các bước kiểm tra và xóa làm trọn gói, lỗi giữa chừng thì hủy hết
                ? await _context.Database.BeginTransactionAsync(System.Data.IsolationLevel.Serializable)
                : null;
            var user = await _context.Users.FindAsync(id); // Tìm tài khoản theo id
            if (user == null) // Không có...
                return false; // ...→ false (Controller trả 404)
            var hasActivity = user.LastLogin.HasValue || // Tài khoản đã từng đăng nhập? HOẶC...
                await _context.Orders.AnyAsync(o => o.UserId == id || // ...có đơn hàng? HOẶC...
                    (user.CustomerId.HasValue && o.CustomerId == user.CustomerId)) ||
                await _context.InventoryAdjustments.AnyAsync(a => a.UserId == id) || // ...có điều chỉnh kho? HOẶC...
                await _context.ActivityLogs.AnyAsync(a => a.UserId == id) || // ...có nhật ký hoạt động? HOẶC...
                await _context.PurchaseOrders.AnyAsync(p => p.UserId == id) || // ...có phiếu nhập hàng? HOẶC...
                (user.CustomerId.HasValue && (
                    await _context.PromotionRedemptions.AnyAsync(p => p.CustomerId == user.CustomerId) || // ...khách đã dùng khuyến mãi? HOẶC...
                    await _context.Customers.AnyAsync(c => c.Id == user.CustomerId && c.RewardPoints != 0))); // ...khách còn điểm thưởng?
            if (hasActivity) // Có bất kỳ hoạt động nào ở trên...
                throw new InvalidOperationException("Tài khoản đã có hoạt động hoặc dữ liệu nghiệp vụ. Không thể xóa; hãy khóa tài khoản để giữ lịch sử."); // ...→ không cho xóa, chỉ được khóa (409)

            _context.Users.Remove(user); // Đánh dấu "sẽ xóa"
            await _context.SaveChangesAsync(); // Chạy lệnh DELETE
            if (transaction != null) await transaction.CommitAsync(); // Chốt giao dịch (lưu hẳn)
            return true; // Báo đã xóa xong
        }

        // Kiểm tra tồn tại user theo Id
        public async Task<bool> ExistsAsync(int id) // Hàm kiểm tra có tài khoản với id này không
        {
            return await _context.Users.AnyAsync(u => u.Id == id); // true nếu có
        }

        public async Task<User> ChangePasswordAsync(int id, string newPasswordHash) // Hàm đổi mật khẩu trực tiếp (hàm phụ)
        {
            var user = await _context.Users.FindAsync(id); // Tìm tài khoản
            if (user == null) // Không có...
                throw new Exception("User not found"); // ...→ báo lỗi

            user.PasswordHash = newPasswordHash; // Gán mật khẩu mới (đã mã hóa)
            user.SessionVersion++; // Tăng số phiên → đăng xuất các nơi đang dùng
            _context.Users.Update(user); // Báo EF đã sửa
            await _context.SaveChangesAsync(); // Lưu vào database
            return user; // Trả tài khoản
        }
    }

}
