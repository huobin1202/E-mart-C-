using backend.DTO;
using backend.Helpers;
using backend.Models;
using backend.Repository;

namespace backend.Services;

public sealed class EmployeeService // Lớp "bếp trưởng" Nhân viên: kiểm tra rồi xử lý
{
    private readonly EmployeeRepository _repository; // Biến giữ "thủ kho" Nhân viên

    public EmployeeService(EmployeeRepository repository) // Hàm khởi tạo: hệ thống tự đưa thủ kho vào
    {
        _repository = repository; // Cất thủ kho vào biến
    }

    public async Task<IReadOnlyList<EmployeeDTO>> GetAllAsync() // Hàm lấy tất cả nhân viên
    {
        return (await _repository.GetAllAsync()).Select(Map).ToList(); // Nhờ thủ kho đọc hết, rồi đổi từng người sang DTO
    }

    public async Task<EmployeeDTO?> GetByIdAsync(int id) => // Hàm tìm 1 nhân viên theo id
        (await GetAllAsync()).FirstOrDefault(e => e.Id == id); // Lấy cả danh sách rồi tìm người có id khớp; không có thì null

    public async Task<EmployeeDTO> CreateAsync(EmployeeDTO request) // Hàm thêm nhân viên mới
    {
        if (request.BaseSalary < 0) throw new ArgumentException("Lương cơ bản không được âm."); // Lương âm → báo lỗi (trả 400)
        request.Phone = ContactRules.NormalizeOptionalPhone(request.Phone); // Số điện thoại phải đúng 10 số VN
        ContactRules.EnsureValidStaffBirthDate(request.DateOfBirth); // Ngày sinh không ở tương lai, đủ 15 tuổi
        var (familyMiddleName, givenName) = ResolveNameParts(request); // Tự tách họ tên đầy đủ thành "họ + tên đệm" và "tên"
        var now = DateTime.UtcNow; // Lấy thời điểm hiện tại
        var employee = new Employee // Tạo hồ sơ nhân viên mới từ dữ liệu gửi lên
        {
            FullName = request.FullName.Trim(), // Họ tên đầy đủ (cắt khoảng trắng thừa)
            FamilyMiddleName = familyMiddleName, // Họ và tên đệm
            GivenName = givenName, // Tên
            Phone = request.Phone?.Trim(), // Số điện thoại
            Email = request.Email?.Trim(), // Email
            DateOfBirth = request.DateOfBirth, // Ngày sinh
            Address = request.Address?.Trim(), // Địa chỉ
            Note = request.Note?.Trim(), // Ghi chú
            BaseSalary = request.BaseSalary, // Lương cơ bản
            IsActive = request.IsActive, // Đang làm việc hay đã nghỉ
            CreatedAt = now, // Thời điểm tạo
            UpdatedAt = now // Thời điểm sửa gần nhất
        };

        var created = await _repository.CreateAsync(employee); // Nhờ thủ kho lưu vào database
        var result = Map(created); // Đổi sang DTO để trả ra
        return result; // Trả nhân viên vừa tạo
    }

    public async Task<EmployeeDTO?> UpdateAsync(int id, EmployeeDTO request) // Hàm sửa nhân viên
    {
        var employee = await _repository.GetByIdAsync(id); // Tìm nhân viên trong database
        if (employee is null) return null; // Không có thì trả null
        if (request.BaseSalary < 0) throw new ArgumentException("Lương cơ bản không được âm."); // Lương âm → báo lỗi 400
        request.Phone = ContactRules.NormalizeOptionalPhone(request.Phone); // Số điện thoại phải đúng 10 số VN
        ContactRules.EnsureValidStaffBirthDate(request.DateOfBirth); // Ngày sinh không ở tương lai, đủ 15 tuổi
        var (familyMiddleName, givenName) = ResolveNameParts(request); // Tách lại họ và tên

        employee.FullName = request.FullName.Trim(); // Gán họ tên mới
        employee.FamilyMiddleName = familyMiddleName; // Gán họ và tên đệm
        employee.GivenName = givenName; // Gán tên
        employee.Phone = request.Phone?.Trim(); // Gán số điện thoại
        employee.Email = request.Email?.Trim(); // Gán email
        employee.DateOfBirth = request.DateOfBirth; // Gán ngày sinh
        employee.Address = request.Address?.Trim(); // Gán địa chỉ
        employee.Note = request.Note?.Trim(); // Gán ghi chú
        employee.BaseSalary = request.BaseSalary; // Gán lương
        employee.IsActive = request.IsActive; // Gán trạng thái làm việc / nghỉ việc
        employee.UpdatedAt = DateTime.UtcNow; // Ghi thời điểm sửa

        if (employee.Account is not null) // Nếu nhân viên này có tài khoản đăng nhập...
        {
            if (!string.IsNullOrWhiteSpace(employee.Email) && // ...và có email...
                await _repository.IsEmailUsedByOtherUserAsync(employee.Email, employee.Account.Id)) // ...mà email đó đã có tài khoản KHÁC dùng...
                throw new InvalidOperationException("Email đã được tài khoản khác sử dụng."); // ...thì báo lỗi (Controller trả 409)

            employee.Account.FullName = employee.FullName; // Chép họ tên sang tài khoản cho khớp
            employee.Account.Email = employee.Email; // Chép email sang tài khoản
            employee.Account.UpdatedAt = employee.UpdatedAt; // Ghi thời điểm sửa tài khoản
            if (!employee.IsActive) // Nếu nhân viên nghỉ việc...
            {
                employee.Account.IsActive = false; // ...tắt tài khoản
                employee.Account.IsLocked = true; // ...khóa tài khoản
                employee.Account.SessionVersion++; // ...tăng số phiên → người đó đang đăng nhập cũng bị đá ra ngay
            }
        }

        var updated = await _repository.UpdateAsync(employee); // Nhờ thủ kho lưu (lưu cả nhân viên lẫn tài khoản)
        var result = Map(updated); // Đổi sang DTO
        return result; // Trả nhân viên đã sửa
    }

    public async Task<bool> DeleteAsync(int id) // Hàm xóa nhân viên
    {
        var deleted = await _repository.DeleteAsync(id); // Nhờ thủ kho xóa (thủ kho tự kiểm tra có tài khoản không)
        return deleted; // true = đã xóa, false = không tìm thấy
    }

    private static EmployeeDTO Map(Employee employee) => new() // Hàm đổi hồ sơ nhân viên sang DTO để trả ra
    {
        Id = employee.Id,
        FullName = employee.FullName,
        FamilyMiddleName = employee.FamilyMiddleName,
        GivenName = employee.GivenName,
        Phone = employee.Phone,
        Email = employee.Email,
        Address = employee.Address,
        Note = employee.Note,
        BaseSalary = employee.BaseSalary,
        IsActive = employee.IsActive,
        DateOfBirth = employee.DateOfBirth,
        HasAccount = employee.Account is not null, // Nhân viên đã được cấp tài khoản chưa
        AccountUsername = employee.Account?.Username // Tên đăng nhập (nếu có tài khoản)
    };

    private static (string FamilyMiddleName, string GivenName) ResolveNameParts(EmployeeDTO request) // Hàm tách họ tên: "Nguyễn Văn An" → "Nguyễn Văn" + "An"
    {
        if (!string.IsNullOrWhiteSpace(request.FamilyMiddleName) || !string.IsNullOrWhiteSpace(request.GivenName)) // Nếu người dùng đã tự nhập họ / tên riêng...
            return (request.FamilyMiddleName?.Trim() ?? string.Empty, request.GivenName?.Trim() ?? string.Empty); // ...thì dùng luôn cái họ nhập

        var normalized = string.Join(' ', request.FullName.Split( // Gộp các khoảng trắng thừa trong họ tên thành 1 dấu cách
            ' ', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries));
        var separator = normalized.LastIndexOf(' '); // Tìm dấu cách cuối cùng (ngăn giữa họ đệm và tên)
        return separator < 0 // Không có dấu cách (chỉ 1 chữ)...
            ? (string.Empty, normalized) // ...thì cả chuỗi là tên, họ để trống
            : (normalized[..separator], normalized[(separator + 1)..]); // Có thì: phần trước dấu cách là họ đệm, phần sau là tên
    }
}
