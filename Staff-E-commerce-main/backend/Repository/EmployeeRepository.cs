using backend.Data;
using backend.Models;
using Microsoft.EntityFrameworkCore;

namespace backend.Repository;

public sealed class EmployeeRepository // Lớp "thủ kho" Nhân viên: chỉ đọc/ghi database
{
    private readonly AppDbContext _context; // Biến giữ kết nối database

    public EmployeeRepository(AppDbContext context) => _context = context; // Hàm khởi tạo: nhận kết nối database

    public Task<List<Employee>> GetAllAsync() => _context.Employees // Hàm lấy tất cả nhân viên từ bảng employees
        .AsNoTracking() // Chỉ đọc, không theo dõi thay đổi → nhanh hơn
        .Include(e => e.Account) // Lấy kèm tài khoản đăng nhập của từng nhân viên (nếu có)
        .OrderBy(e => e.FullName) // Sắp xếp theo họ tên
        .ToListAsync(); // Lúc này mới chạy câu lệnh đọc database

    public Task<Employee?> GetByIdAsync(int id) => _context.Employees // Hàm tìm 1 nhân viên theo id
        .Include(e => e.Account) // Lấy kèm tài khoản (để sửa tài khoản theo khi sửa nhân viên)
        .FirstOrDefaultAsync(e => e.Id == id); // Lấy người có id khớp; không có thì null

    public Task<bool> IsEmailUsedByOtherUserAsync(string email, int? accountId) => // Hàm kiểm tra email đã có tài khoản khác dùng chưa
        _context.Users.AnyAsync(u => u.Id != accountId && u.Email == email); // Có tài khoản nào (khác tài khoản này) dùng email đó không?

    public async Task<Employee> CreateAsync(Employee employee) // Hàm thêm nhân viên vào database
    {
        _context.Employees.Add(employee); // Đưa nhân viên vào danh sách chờ lưu (chưa lưu thật)
        await _context.SaveChangesAsync(); // Lúc này mới chạy lệnh INSERT để lưu vào database
        return employee; // Trả nhân viên, đã có Id do database cấp
    }

    public async Task<Employee> UpdateAsync(Employee employee) // Hàm lưu thay đổi của nhân viên
    {
        _context.Employees.Update(employee); // Báo EF: nhân viên này đã bị sửa
        await _context.SaveChangesAsync(); // Chạy lệnh UPDATE để lưu vào database
        return employee; // Trả nhân viên đã sửa
    }

    public async Task<bool> DeleteAsync(int id) // Hàm xóa nhân viên
    {
        var employee = await _context.Employees.FindAsync(id); // Tìm nhân viên theo id
        if (employee is null) return false; // Không có → false (Controller trả 404)
        if (await _context.Users.AnyAsync(u => u.EmployeeId == id)) // Nhân viên này đang có tài khoản đăng nhập không?
            throw new InvalidOperationException("Không thể xóa hồ sơ đang được cấp tài khoản."); // Có → báo lỗi (Controller trả 409)

        _context.Employees.Remove(employee); // Đánh dấu "sẽ xóa"
        await _context.SaveChangesAsync(); // Chạy lệnh DELETE trong database
        return true; // Báo đã xóa xong
    }
}
