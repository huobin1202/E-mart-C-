using backend.DTO;
using backend.Models;
using backend.Repository;
using backend.Security;
using System.Security.Claims;

namespace backend.Services
{
    public class UserService // Lớp "bếp trưởng" Tài khoản: kiểm tra rồi xử lý
    {
        public enum ChangePasswordResult // Các kết quả có thể có khi đổi mật khẩu:
        {
            Success, // thành công
            UserNotFound, // không tìm thấy tài khoản
            InvalidCurrentPassword // mật khẩu hiện tại sai
        }

        private readonly UserRepository _userRepository; // Thủ kho tài khoản
        private readonly BusMemoryCache<UserDTO> _cache; // Cache danh sách tài khoản (bản chụp trong RAM)
        private readonly IHttpContextAccessor _httpContextAccessor; // Dùng để biết ai đang gửi request
        private readonly ActorPermissionService _actor; // Dùng để biết người đang thao tác có quyền gì
        private static readonly TimeSpan CacheTtl = TimeSpan.FromMinutes(15); // Cache tự hết hạn sau 15 phút

        public UserService(UserRepository userRepository, BusMemoryCache<UserDTO> cache, IHttpContextAccessor httpContextAccessor,
            ActorPermissionService actor)
        {
            _userRepository = userRepository;
            _cache = cache;
            _httpContextAccessor = httpContextAccessor;
            _actor = actor;
        }

        /// <summary>
        /// Non-admins may only hand out roles whose rights they already hold, may not change their own role
        /// and may not reset another person's password (that would let staff sign in as a customer).
        /// </summary>
        private async Task EnsureNonAdminMayAssignAsync(Role role, User? target, bool settingPassword) // Hàm kiểm tra người không phải admin có được gán vai trò / đặt mật khẩu không
        {
            if (_actor.IsAdmin) return; // Admin thì được làm hết, không cần kiểm tra
            if (target != null && target.Id == _actor.UserId && target.RoleId != role.Id) // Đang tự đổi vai trò của chính mình...
                throw new UnauthorizedAccessException("Bạn không thể tự đổi vai trò của chính mình."); // ...→ không cho
            if (target != null && settingPassword && target.Id != _actor.UserId) // Đặt lại mật khẩu cho người khác...
                throw new UnauthorizedAccessException("Chỉ quản trị viên được đặt lại mật khẩu cho tài khoản khác."); // ...chỉ admin được làm
            if (target != null && target.RoleId == role.Id) return; // Không đổi vai trò thì không cần kiểm tra thêm
            var issue = await _actor.GrantIssueAsync(await _actor.GetRolePermissionCodesAsync(role.Id)); // Kiểm tra mình có đủ các quyền của vai trò định gán không
            if (issue != null) throw new UnauthorizedAccessException(issue); // Không đủ → không cho
        }

        public async Task<List<UserDTO>> GetAllUsersAsync() // Hàm lấy tất cả tài khoản (ưu tiên từ cache)
        {
            var (users, _) = await _cache.GetOrCreateAsync(async () => // Có trong cache thì lấy luôn, chưa có thì làm các bước dưới
            {
                var loaded = await _userRepository.GetAllAsync(); // Nhờ thủ kho đọc tất cả tài khoản
                return loaded.Select(MapToUserDto).ToList(); // Đổi từng tài khoản sang DTO (bỏ mật khẩu)
            }, CacheTtl);
            return users.ToList(); // Trả danh sách
        }

        public async Task<PaginationResult<UserDTO>> GetPaginatedAsync(int page, int pageSize, string? role = null, bool? isActive = null, string? search = null) // Hàm lấy danh sách tài khoản có tìm, lọc, chia trang
        {
            var all = await GetAllUsersAsync(); // Lấy tất cả tài khoản từ cache
            IEnumerable<UserDTO> filtered = all; // Bắt đầu lọc từ danh sách đầy đủ
            if (string.Equals(role?.Trim(), "internal", StringComparison.OrdinalIgnoreCase)) // Chọn "internal" (nội bộ)...
                filtered = filtered.Where(user => string.Equals(user.Role, "admin", StringComparison.OrdinalIgnoreCase) || // ...thì chỉ giữ tài khoản admin...
                    string.Equals(user.Role, "staff", StringComparison.OrdinalIgnoreCase)); // ...hoặc staff
            else if (!string.IsNullOrWhiteSpace(role)) // Chọn một vai trò cụ thể...
                filtered = filtered.Where(user => string.Equals(user.Role, role.Trim(), StringComparison.OrdinalIgnoreCase)); // ...thì chỉ giữ tài khoản có vai trò đó
            if (isActive.HasValue) // Có chọn lọc trạng thái...
                filtered = filtered.Where(user => (user.IsActive && !user.IsLocked) == isActive.Value); // ...giữ tài khoản đang hoạt động (hoặc đang bị khóa) theo lựa chọn
            if (!string.IsNullOrWhiteSpace(search)) // Có gõ từ khóa...
            {
                var keyword = search.Trim(); // Cắt khoảng trắng thừa
                filtered = filtered.Where(user => user.Username.Contains(keyword, StringComparison.OrdinalIgnoreCase) || // Giữ tài khoản có từ khóa trong tên đăng nhập...
                    (user.FullName?.Contains(keyword, StringComparison.OrdinalIgnoreCase) ?? false) || // ...HOẶC trong họ tên...
                    (user.Email?.Contains(keyword, StringComparison.OrdinalIgnoreCase) ?? false)); // ...HOẶC trong email
            }
            var totalItems = filtered.Count(); // Đếm số tài khoản sau khi lọc
            var totalPages = Math.Max(1, (int)Math.Ceiling(totalItems / (double)pageSize)); // Tính số trang (ít nhất 1 trang)
            page = Math.Min(Math.Max(page, 1), totalPages); // Kẹp số trang: không nhỏ hơn 1, không vượt quá trang cuối
            var items = filtered.Skip((page - 1) * pageSize).Take(pageSize).ToList(); // Bỏ qua các trang trước, lấy tài khoản của trang này

            return new PaginationResult<UserDTO> // Đóng gói kết quả trả về gồm:
            {
                Items = items, // danh sách của trang này
                TotalItems = totalItems, // tổng số tài khoản
                CurrentPage = page, // trang hiện tại
                PageSize = pageSize, // số dòng mỗi trang
                TotalPages = totalPages, // tổng số trang
                HasPrevious = page > 1, // còn trang trước không
                HasNext = page < totalPages // còn trang sau không
            };
        }


        public async Task<UserDTO?> GetUserByIdAsync(int id) // Hàm xem chi tiết 1 tài khoản
        {
            var user = await _userRepository.GetByIdAsync(id); // Nhờ thủ kho tìm theo id
            return user == null ? null : MapToUserDto(user); // Không có thì null; có thì đổi sang DTO (không có mật khẩu)
        }

        public Task<UserAccessDTO?> GetAccessAsync(int id) => _userRepository.GetAccessAsync(id); // Hàm lấy vai trò + danh sách mã quyền của 1 tài khoản

        public async Task<UserDTO?> CreateUserAsync(UserDTO request) // Hàm thêm tài khoản mới
        {
            if (string.IsNullOrWhiteSpace(request.Password)) // Thiếu mật khẩu...
                throw new ArgumentException("Password is required", nameof(request.Password)); // ...→ báo lỗi 400

            await ApplyCustomerUsernameAsync(request); // Tài khoản khách hàng: tên đăng nhập tự lấy = số điện thoại của khách
            await ValidateAccountAsync(request); // Kiểm tra các luật chung (gắn đúng hồ sơ, không trùng tên đăng nhập / email...)
            var roleName = NormalizeRole(request.Role); // Chuẩn hóa tên vai trò
            EnsureAdminActorForAdminAccount(roleName); // Muốn tạo tài khoản admin thì người tạo phải là admin
            var role = await _userRepository.GetRoleByNameAsync(roleName); // Tìm vai trò trong database
            if (role == null || !role.IsActive) // Vai trò không có hoặc đã tắt...
                throw new ArgumentException($"Role '{roleName}' does not exist or is inactive.", nameof(request.Role)); // ...→ báo lỗi 400
            await EnsureNonAdminMayAssignAsync(role, null, settingPassword: false); // Người không phải admin chỉ được gán vai trò có quyền mà mình cũng có
            if (request.EmployeeId.HasValue && roleName == "customer") // Tài khoản khách mà gắn hồ sơ nhân viên...
                throw new ArgumentException("Tài khoản khách hàng không được gắn hồ sơ nhân viên.", nameof(request.EmployeeId)); // ...→ lỗi
            if (request.CustomerId.HasValue && roleName != "customer") // Gắn hồ sơ khách mà vai trò không phải customer...
                throw new ArgumentException("Tài khoản khách hàng phải có role customer.", nameof(request.CustomerId)); // ...→ lỗi
            if (request.EmployeeId.HasValue && await _userRepository.EmployeeHasAccountAsync(request.EmployeeId.Value)) // Nhân viên này đã có tài khoản rồi...
                throw new ArgumentException("Hồ sơ nhân viên này đã được cấp tài khoản.", nameof(request.EmployeeId)); // ...→ không cấp thêm
            if (request.CustomerId.HasValue && await _userRepository.CustomerHasAccountAsync(request.CustomerId.Value)) // Khách này đã có tài khoản rồi...
                throw new ArgumentException("Hồ sơ khách hàng này đã được cấp tài khoản.", nameof(request.CustomerId)); // ...→ không cấp thêm

            var employee = request.EmployeeId.HasValue // Có gắn nhân viên thì...
                ? await _userRepository.GetEmployeeAsync(request.EmployeeId.Value) // ...lấy hồ sơ nhân viên đó
                : null;
            var customer = request.CustomerId.HasValue // Có gắn khách thì...
                ? await _userRepository.GetCustomerAsync(request.CustomerId.Value) // ...lấy hồ sơ khách đó
                : null;
            if (request.EmployeeId.HasValue && employee == null) // Gắn nhân viên mà không tìm thấy...
                throw new ArgumentException("Hồ sơ nhân viên không tồn tại.", nameof(request.EmployeeId)); // ...→ lỗi
            if (request.CustomerId.HasValue && customer == null) // Gắn khách mà không tìm thấy...
                throw new ArgumentException("Hồ sơ khách hàng không tồn tại.", nameof(request.CustomerId)); // ...→ lỗi

            var now = DateTime.UtcNow; // Thời điểm hiện tại

            var user = new User // Tạo tài khoản mới:
            {
                Username = request.Username.Trim(), // tên đăng nhập
                Email = employee != null ? employee.Email : customer != null ? customer.Email : request.Email?.Trim(), // email lấy theo hồ sơ nhân viên / khách (nếu có)
                FullName = employee?.FullName ?? customer?.FullName ?? // họ tên lấy theo hồ sơ nhân viên / khách...
                    (string.IsNullOrWhiteSpace(request.FullName) ? request.Username.Trim() : request.FullName.Trim()), // ...không có thì lấy họ tên gửi lên, trống nữa thì dùng tên đăng nhập
                RoleId = role.Id, // mã vai trò
                RoleEntity = role, // vai trò
                EmployeeId = request.EmployeeId, // gắn với nhân viên nào (nếu có)
                CustomerId = request.CustomerId, // gắn với khách nào (nếu có)
                IsActive = request.IsActive, // đang hoạt động?
                IsLocked = !request.IsActive, // bị khóa = ngược lại của hoạt động
                CreatedAt = now, // thời điểm tạo
                UpdatedAt = now, // thời điểm sửa
                PasswordHash = HashPassword(request.Password) // mật khẩu đã MÃ HÓA bằng BCrypt (không lưu mật khẩu thật)
            };

            var createdUser = await _userRepository.AddAsync(user); // Nhờ thủ kho lưu vào database
            _cache.Clear(); // Xóa cache để danh sách tải lại có tài khoản mới
            return MapToUserDto(createdUser); // Trả tài khoản vừa tạo (không có mật khẩu)
        }

        /// <summary>
        /// Customers always sign in with their phone number, so a customer account's username is the phone of its
        /// customer profile, whatever was typed in the admin form.
        /// </summary>
        private async Task ApplyCustomerUsernameAsync(UserDTO request) // Hàm: tài khoản khách thì tên đăng nhập = số điện thoại của khách
        {
            if (NormalizeRole(request.Role) != "customer" || !request.CustomerId.HasValue) return; // Không phải tài khoản khách thì bỏ qua
            var customer = await _userRepository.GetCustomerAsync(request.CustomerId.Value) // Lấy hồ sơ khách
                ?? throw new ArgumentException("Hồ sơ khách hàng không tồn tại.", nameof(request.CustomerId)); // Không có → lỗi
            if (string.IsNullOrWhiteSpace(customer.Phone)) // Khách chưa có số điện thoại...
                throw new ArgumentException("Hồ sơ khách hàng chưa có số điện thoại để làm tên đăng nhập.", nameof(request.CustomerId)); // ...→ lỗi
            request.Username = customer.Phone.Trim(); // Đặt tên đăng nhập = số điện thoại
        }

        public async Task<UserDTO?> UpdateUserAsync(int id, UserDTO request) // Hàm sửa tài khoản
        {
            var existingUser = await _userRepository.GetByIdAsync(id); // Tìm tài khoản trong database
            if (existingUser == null) return null; // Không có → null (Controller trả 404)

            await ApplyCustomerUsernameAsync(request); // Tài khoản khách: tên đăng nhập = số điện thoại
            await ValidateAccountAsync(request, id); // Kiểm tra luật chung, trùng thì trừ chính tài khoản này

            existingUser.Username = request.Username.Trim(); // Gán tên đăng nhập mới
            var requestedRole = NormalizeRole(request.Role); // Vai trò muốn đổi sang
            EnsureAdminActorForAdminAccount(existingUser.RoleEntity.Name, requestedRole); // Liên quan tới admin thì người sửa phải là admin
            var role = await _userRepository.GetRoleByNameAsync(requestedRole); // Tìm vai trò mới
            if (role == null || !role.IsActive) // Không có hoặc đã tắt...
                throw new ArgumentException($"Role '{request.Role}' does not exist or is inactive.", nameof(request.Role)); // ...→ lỗi
            await EnsureNonAdminMayAssignAsync(role, existingUser, !string.IsNullOrWhiteSpace(request.Password)); // Không phải admin: không tự đổi vai trò mình, không đặt mật khẩu cho người khác

            var employee = request.EmployeeId.HasValue // Có gắn nhân viên thì...
                ? await _userRepository.GetEmployeeAsync(request.EmployeeId.Value) // ...lấy hồ sơ nhân viên
                : null;
            var customer = request.CustomerId.HasValue // Có gắn khách thì...
                ? await _userRepository.GetCustomerAsync(request.CustomerId.Value) // ...lấy hồ sơ khách
                : null;
            if (request.EmployeeId.HasValue && employee == null) // Không tìm thấy nhân viên...
                throw new ArgumentException("Hồ sơ nhân viên không tồn tại.", nameof(request.EmployeeId)); // ...→ lỗi
            if (request.CustomerId.HasValue && customer == null) // Không tìm thấy khách...
                throw new ArgumentException("Hồ sơ khách hàng không tồn tại.", nameof(request.CustomerId)); // ...→ lỗi

            existingUser.Email = employee != null ? employee.Email : customer != null ? customer.Email : request.Email?.Trim(); // Email lấy theo hồ sơ nhân viên / khách
            existingUser.FullName = employee?.FullName ?? customer?.FullName ?? // Họ tên lấy theo hồ sơ nhân viên / khách...
                (string.IsNullOrWhiteSpace(request.FullName) ? existingUser.FullName : request.FullName.Trim()); // ...không có thì lấy họ tên gửi lên, trống thì giữ như cũ
            existingUser.RoleId = role.Id; // Gán vai trò mới
            existingUser.RoleEntity = role; // Gán vai trò mới
            existingUser.EmployeeId = request.EmployeeId; // Gắn nhân viên
            existingUser.CustomerId = request.CustomerId; // Gắn khách
            if (request.EmployeeId.HasValue && await _userRepository.EmployeeHasAccountAsync(request.EmployeeId.Value, id)) // Nhân viên này đã có tài khoản KHÁC...
                throw new ArgumentException("Hồ sơ nhân viên này đã được cấp tài khoản.", nameof(request.EmployeeId)); // ...→ lỗi
            if (request.CustomerId.HasValue && await _userRepository.CustomerHasAccountAsync(request.CustomerId.Value, id)) // Khách này đã có tài khoản KHÁC...
                throw new ArgumentException("Hồ sơ khách hàng này đã được cấp tài khoản.", nameof(request.CustomerId)); // ...→ lỗi
            existingUser.IsActive = request.IsActive; // Gán trạng thái hoạt động
            existingUser.IsLocked = !request.IsActive; // Khóa = ngược lại của hoạt động
            existingUser.UpdatedAt = DateTime.UtcNow; // Ghi thời điểm sửa
            existingUser.SessionVersion++; // Tăng số phiên → người này phải đăng nhập lại

            if (!string.IsNullOrWhiteSpace(request.Password)) // Nếu có gửi mật khẩu mới...
            {
                existingUser.PasswordHash = HashPassword(request.Password); // ...thì mã hóa rồi lưu mật khẩu mới
            }

            var updatedUser = await _userRepository.UpdateAsync(existingUser); // Nhờ thủ kho lưu vào database
            _cache.Clear(); // Xóa cache để danh sách tải lại
            return MapToUserDto(updatedUser); // Trả tài khoản đã sửa
        }

        public async Task<UserDTO?> UpdateProfileAsync(int id, MeDTO request) // Hàm sửa hồ sơ của chính mình
        {
            var existingUser = await _userRepository.GetByIdAsync(id); // Tìm tài khoản
            if (existingUser == null) return null; // Không có → null (Controller trả 404)
            EnsureAdminActorForAdminAccount(existingUser.RoleEntity.Name); // Tài khoản admin thì phải là admin mới sửa được

            // A customer's username stays their phone number; only staff/admin may rename themselves.
            if (existingUser.CustomerId == null) existingUser.Username = request.Username.Trim(); // Chỉ nhân viên/admin được đổi tên đăng nhập (khách giữ số điện thoại)
            existingUser.Email = request.Email?.Trim(); // Gán email mới
            existingUser.FullName = request.FullName?.Trim() ?? existingUser.FullName; // Gán họ tên mới (không gửi thì giữ cũ)
            // Profile records are the source of truth; update both in the same transaction.
            if (existingUser.Employee != null) // Nếu tài khoản gắn với nhân viên...
            {
                existingUser.Employee.FullName = existingUser.FullName; // ...sửa luôn họ tên ở hồ sơ nhân viên
                existingUser.Employee.Email = existingUser.Email; // ...sửa luôn email ở hồ sơ nhân viên
                existingUser.Employee.UpdatedAt = DateTime.UtcNow; // ...ghi thời điểm sửa
            }
            if (existingUser.Customer != null) // Nếu tài khoản gắn với khách...
            {
                existingUser.Customer.FullName = existingUser.FullName; // ...sửa luôn họ tên ở hồ sơ khách
                existingUser.Customer.Email = existingUser.Email; // ...sửa luôn email ở hồ sơ khách
                existingUser.Customer.UpdatedAt = DateTime.UtcNow; // ...ghi thời điểm sửa
            }
            existingUser.UpdatedAt = DateTime.UtcNow; // Ghi thời điểm sửa tài khoản

            var updatedUser = await _userRepository.UpdateAsync(existingUser); // Lưu tất cả vào database cùng lúc
            _cache.Clear(); // Xóa cache
            return MapToUserDto(updatedUser); // Trả hồ sơ đã sửa
        }

        public async Task<UserDTO?> UpdateStatusAsync(int id, bool isActive) // Hàm khóa / mở khóa tài khoản
        {
            var existingUser = await _userRepository.GetByIdAsync(id); // Tìm tài khoản
            if (existingUser == null) return null; // Không có → null (Controller trả 404)
            if (isActive && (existingUser.Employee?.IsActive == false || existingUser.Customer?.IsActive == false || !existingUser.RoleEntity.IsActive)) // Muốn MỞ tài khoản mà nhân viên đã nghỉ, khách đã tắt hoặc vai trò đã tắt...
                throw new ArgumentException("Không thể mở tài khoản khi hồ sơ hoặc vai trò đã ngừng hoạt động."); // ...→ không cho mở

            existingUser.IsActive = isActive; // Đổi trạng thái hoạt động
            existingUser.IsLocked = !isActive; // Khóa = ngược lại của hoạt động
            existingUser.SessionVersion++; // Tăng số phiên → nếu đang đăng nhập sẽ bị đá ra ngay
            existingUser.UpdatedAt = DateTime.UtcNow; // Ghi thời điểm sửa

            var updatedUser = await _userRepository.UpdateAsync(existingUser); // Lưu vào database
            _cache.Clear(); // Xóa cache
            return MapToUserDto(updatedUser); // Trả tài khoản đã đổi trạng thái
        }

        public async Task<ChangePasswordResult> ChangePasswordAsync(int id, string currentPassword, string newPassword) // Hàm đổi mật khẩu
        {
            var existingUser = await _userRepository.GetByIdAsync(id); // Tìm tài khoản
            if (existingUser == null) return ChangePasswordResult.UserNotFound; // Không có → báo "không tìm thấy" (404)

            if (!VerifyPassword(existingUser.PasswordHash, currentPassword)) // So mật khẩu hiện tại gõ vào với bản mã hóa trong database, không khớp...
                return ChangePasswordResult.InvalidCurrentPassword; // ...→ báo "mật khẩu hiện tại sai" (400)

            existingUser.PasswordHash = HashPassword(newPassword); // Mã hóa mật khẩu mới bằng BCrypt rồi gán vào
            existingUser.SessionVersion++; // Tăng số phiên → các nơi đang đăng nhập bằng mật khẩu cũ bị đăng xuất
            existingUser.UpdatedAt = DateTime.UtcNow; // Ghi thời điểm sửa

            await _userRepository.UpdateAsync(existingUser); // Lưu vào database
            _cache.Clear(); // Xóa cache
            return ChangePasswordResult.Success; // Báo thành công (Controller trả 204)
        }

        public async Task<bool> DeleteUserAsync(int id) // Hàm xóa tài khoản
        {
            var existing = await _userRepository.GetByIdAsync(id); // Tìm tài khoản
            if (existing == null) return false; // Không có → false (Controller trả 404)
            EnsureAdminActorForAdminAccount(existing.RoleEntity.Name); // Xóa tài khoản admin thì phải là admin
            // The repository rejects deletion once the account has activity.
            var deleted = await _userRepository.DeleteAsync(id); // Nhờ thủ kho xóa (thủ kho kiểm tra tài khoản đã có hoạt động chưa)
            if (deleted) _cache.Clear(); // Xóa được thì xóa cache
            return deleted; // Báo kết quả
        }

        private void EnsureAdminActorForAdminAccount(params string?[] roles) // Hàm: thao tác liên quan tới admin thì người làm phải là admin
        {
            if (roles.All(role => !string.Equals(role, "admin", StringComparison.OrdinalIgnoreCase))) return; // Không dính tới admin thì bỏ qua
            var actorRole = _httpContextAccessor.HttpContext?.User.FindFirst(ClaimTypes.Role)?.Value; // Lấy vai trò của người đang thao tác từ token
            if (!string.Equals(actorRole, "admin", StringComparison.OrdinalIgnoreCase)) // Người đó không phải admin...
                throw new UnauthorizedAccessException("Chỉ quản trị viên được tạo hoặc thay đổi tài khoản admin."); // ...→ không cho làm
        }

        private async Task ValidateAccountAsync(UserDTO request, int? excludeId = null) // Hàm kiểm tra các luật chung của tài khoản
        {
            var roleName = NormalizeRole(request.Role); // Chuẩn hóa vai trò
            if (request.EmployeeId.HasValue && request.CustomerId.HasValue) // Gắn cùng lúc cả nhân viên lẫn khách...
                throw new ArgumentException("Tài khoản chỉ được gắn một loại hồ sơ."); // ...→ lỗi
            if (roleName == "customer" && (!request.CustomerId.HasValue || request.EmployeeId.HasValue)) // Tài khoản khách phải gắn hồ sơ khách...
                throw new ArgumentException("Tài khoản khách hàng phải gắn hồ sơ khách hàng."); // ...sai → lỗi
            if (roleName != "customer" && request.CustomerId.HasValue) // Chỉ tài khoản khách mới được gắn hồ sơ khách...
                throw new ArgumentException("Chỉ tài khoản khách hàng được gắn hồ sơ khách hàng."); // ...sai → lỗi
            if (roleName != "admin" && roleName != "customer" && !request.EmployeeId.HasValue) // Tài khoản nội bộ (trừ admin) phải gắn nhân viên...
                throw new ArgumentException("Tài khoản nội bộ phải gắn hồ sơ nhân viên."); // ...thiếu → lỗi
            var employee = request.EmployeeId.HasValue ? await _userRepository.GetEmployeeAsync(request.EmployeeId.Value) : null; // Lấy hồ sơ nhân viên (nếu có)
            var customer = request.CustomerId.HasValue ? await _userRepository.GetCustomerAsync(request.CustomerId.Value) : null; // Lấy hồ sơ khách (nếu có)
            if (request.IsActive && (employee?.IsActive == false || customer?.IsActive == false)) // Mở tài khoản cho hồ sơ đã ngừng hoạt động...
                throw new ArgumentException("Không thể cấp hoặc mở tài khoản cho hồ sơ đã ngừng hoạt động."); // ...→ lỗi
            if (await UserExistsUsernameAsync(request.Username, excludeId)) // Tên đăng nhập đã có người khác dùng...
                throw new ArgumentException("Tên đăng nhập đã được sử dụng."); // ...→ lỗi
            var email = employee != null ? employee.Email : customer != null ? customer.Email : request.Email; // Email sẽ dùng (theo hồ sơ nhân viên / khách nếu có)
            if (!string.IsNullOrWhiteSpace(email) && await UserExistsEmailAsync(email, excludeId)) // Email đó đã có người khác dùng...
                throw new ArgumentException("Email đã được sử dụng."); // ...→ lỗi
        }

        public async Task<bool> UserExistsEmailAsync(string email, int? excludeUserId = null) // Hàm kiểm tra email đã có tài khoản dùng chưa
        {
            if (string.IsNullOrWhiteSpace(email)) return false; // Email trống thì coi như chưa ai dùng

            var user = await _userRepository.GetByEmailAsync(email.Trim()); // Tìm tài khoản có email này
            if (user == null) return false; // Không có → chưa ai dùng

            return excludeUserId == null || user.Id != excludeUserId.Value; // Có, và không phải chính tài khoản đang sửa → trùng
        }

        public async Task<bool> UserExistsUsernameAsync(string username, int? excludeUserId = null) // Hàm kiểm tra tên đăng nhập đã có ai dùng chưa
        {
            if (string.IsNullOrWhiteSpace(username)) return false; // Trống thì coi như chưa ai dùng

            var user = await _userRepository.GetByUsernameAsync(username.Trim()); // Tìm tài khoản có tên đăng nhập này
            if (user == null) return false; // Không có → chưa ai dùng

            return excludeUserId == null || user.Id != excludeUserId.Value; // Có, và không phải chính tài khoản đang sửa → trùng
        }

        private UserDTO MapToUserDto(User user) // Hàm đổi tài khoản sang DTO để trả ra (KHÔNG có mật khẩu)
        {
            return new UserDTO
            {
                Id = user.Id,
                EmployeeId = user.EmployeeId,
                CustomerId = user.CustomerId,
                EmployeeName = user.Employee?.FullName,
                CustomerName = user.Customer?.FullName,
                Username = user.Username,
                Email = user.Employee != null ? user.Employee.Email : user.Customer != null ? user.Customer.Email : user.Email,
                FullName = user.Employee?.FullName ?? user.Customer?.FullName ?? user.FullName,
                Role = user.RoleEntity?.Name ?? string.Empty,
                IsActive = user.IsActive,
                IsLocked = user.IsLocked,
                UpdatedAt = user.UpdatedAt,
                LastLogin = user.LastLogin
            };
        }

        private static string NormalizeRole(string role) // Hàm chuẩn hóa tên vai trò
        {
            var normalized = string.IsNullOrWhiteSpace(role) // Vai trò trống...
                ? "staff" // ...thì mặc định là staff
                : role.Trim().ToLowerInvariant(); // ...có thì cắt khoảng trắng, đổi sang chữ thường

            return normalized;
        }

        private const int BcryptWorkFactor = 11; // Độ khó khi mã hóa mật khẩu (càng cao càng khó bẻ)

        private static string HashPassword(string password) => BCrypt.Net.BCrypt.HashPassword(password, workFactor: BcryptWorkFactor); // Hàm mã hóa mật khẩu bằng BCrypt (không giải ngược được)

        private static bool VerifyPassword(string hashedPassword, string password) => // Hàm so mật khẩu gõ vào với bản đã mã hóa
            BCrypt.Net.BCrypt.Verify(password, hashedPassword); // Khớp → true, sai → false
    }
}
