using backend.DTO; // Dùng các DTO (gói dữ liệu gửi ra ngoài)
using backend.Models; // Dùng các Model (giống các bảng trong database)
using backend.Repository; // Dùng các Repository (thủ kho làm việc với database)

namespace backend.Services // Ngăn chứa các Service (bếp trưởng)
{
    public class CustomerService // Lớp "bếp trưởng" của Khách hàng: kiểm tra rồi xử lý
    {
        private readonly CustomerRepository _repo; // Biến giữ "thủ kho" Khách hàng
        private readonly BusMemoryCache<CustomerResponseDTO> _cache; // Cache = bản chụp danh sách khách cất trong bộ nhớ RAM để đọc cho nhanh
        private static readonly TimeSpan CacheTtl = TimeSpan.FromMinutes(15); // Bản chụp cache tự hết hạn sau 15 phút

        public CustomerService(CustomerRepository repo, BusMemoryCache<CustomerResponseDTO> cache) // Hàm khởi tạo: hệ thống tự đưa thủ kho và cache vào
        {
            _repo = repo; // Cất thủ kho vào biến
            _cache = cache; // Cất cache vào biến
        }

        public async Task<IReadOnlyList<CustomerResponseDTO>> GetCachedAsync() // Hàm lấy toàn bộ khách (ưu tiên lấy từ cache)
        {
            var (items, _) = await _cache.GetOrCreateAsync( // Có sẵn trong cache thì lấy luôn, chưa có thì mới hỏi database
                async () => (await _repo.GetAllAsync()).Select(MapToCustomerResponseDto).ToList(), // Cách lấy khi cache trống: nhờ thủ kho đọc hết khách rồi đổi sang DTO
                CacheTtl); // Giữ bản chụp trong 15 phút
            return items; // Trả danh sách khách
        }

        public void SyncRegisteredCustomer(Customer customer) // Hàm cập nhật cache khi khách tự đăng ký trên app
        {
            _cache.AddOrUpdate(MapToCustomerResponseDto(customer), item => item.Id); // Thêm (hoặc sửa) khách này trong cache
        }

        // Phân trang
        public async Task<(List<CustomerDTO> Items, int TotalPages)> GetPaginatedAsync(int page, int pageSize) // Hàm chia trang (API cũ)
        {
            if (page < 1) page = 1; // Trang nhỏ hơn 1 thì sửa thành trang 1
            if (pageSize < 1 || pageSize > 100) pageSize = 10; // Mỗi trang chỉ cho từ 1 đến 100 khách, sai thì về 10

            var customers = await GetCachedAsync(); // Lấy toàn bộ khách từ cache
            var totalItems = customers.Count; // Đếm tổng số khách
            var totalPages = (int)Math.Ceiling(totalItems / (double)pageSize); // Tính tổng số trang, làm tròn lên (VD 25 khách, 10/trang → 3 trang)
            var dtos = customers.Skip((page - 1) * pageSize).Take(pageSize).Select(c => new CustomerDTO // Skip = bỏ qua các khách của trang trước, Take = lấy đúng số khách của trang này
            {
                Id = c.Id,
                FullName = c.FullName,
                Phone = c.Phone,
                Email = c.Email,
                Address = c.Address,
                RewardPoints = c.RewardPoints
            }).ToList();

            return (dtos, totalPages); // Trả danh sách trang này và tổng số trang
        }

        // Tìm kiếm theo tên
        public async Task<List<CustomerDTO>> SearchByNameAsync(string keyword) // Hàm tìm khách theo tên (API cũ)
        {
            var value = keyword?.Trim() ?? string.Empty; // Cắt khoảng trắng thừa; không có từ khóa thì dùng chuỗi rỗng
            return (await GetCachedAsync()) // Lấy danh sách khách từ cache
                .Where(c => c.FullName.Contains(value, StringComparison.OrdinalIgnoreCase)) // Chỉ giữ khách có tên chứa từ khóa (không phân biệt chữ hoa, chữ thường)
                .Select(c => new CustomerDTO // Đổi mỗi khách sang gói dữ liệu gọn để trả ra
                {
                    Id = c.Id, FullName = c.FullName, Phone = c.Phone, Email = c.Email,
                    Address = c.Address, RewardPoints = c.RewardPoints
                }).ToList();
        }

        public async Task<ResultPaginatedDTO<CustomerResponseDTO>> GetFilteredAndPaginatedAsync( // Hàm lấy danh sách khách có tìm kiếm, lọc trạng thái, chia trang
            int page,
            int pageSize,
            string? keyword = null,
            string? status = null)
        {
            // Đảm bảo số trang hợp lệ; giới hạn kích thước trang từ 1 đến 100.
            if (page < 1) page = 1; // Trang nhỏ hơn 1 thì sửa thành trang 1
            if (pageSize < 1 || pageSize > 100) pageSize = 10; // Mỗi trang chỉ cho 1–100 khách, sai thì về 10
            // Tính số bản ghi cần bỏ qua trước khi lấy dữ liệu của trang hiện tại.
            var skip = (page - 1) * pageSize; // Số khách phải bỏ qua (VD trang 3, 10/trang → bỏ 20 khách đầu)
            // Lấy danh sách khách hàng từ cache để lọc và phân trang trên cùng một snapshot.
            var filtered = (await GetCachedAsync()).AsEnumerable(); // Lấy toàn bộ khách từ cache để bắt đầu lọc
            if (!string.IsNullOrWhiteSpace(keyword)) // Chỉ tìm khi người dùng có gõ từ khóa
            {
                // Tìm từ khóa trong tên, số điện thoại, email hoặc địa chỉ (không phân biệt hoa thường).
                var value = keyword.Trim(); // Cắt khoảng trắng thừa ở 2 đầu từ khóa
                filtered = filtered.Where(c => c.FullName.Contains(value, StringComparison.OrdinalIgnoreCase) // Giữ khách có từ khóa nằm trong tên...
                    || (c.Phone?.Contains(value, StringComparison.OrdinalIgnoreCase) ?? false) // ...HOẶC trong số điện thoại...
                    || (c.Email?.Contains(value, StringComparison.OrdinalIgnoreCase) ?? false) // ...HOẶC trong email...
                    || (c.Address?.Contains(value, StringComparison.OrdinalIgnoreCase) ?? false)); // ...HOẶC trong địa chỉ (ô nào trống thì coi như không khớp)
            }
            // Chỉ lọc trạng thái khi người gọi truyền "active" hoặc "inactive".
            if (string.Equals(status, "active", StringComparison.OrdinalIgnoreCase)) filtered = filtered.Where(c => c.IsActive); // Chọn "active" thì chỉ giữ khách đang hoạt động
            if (string.Equals(status, "inactive", StringComparison.OrdinalIgnoreCase)) filtered = filtered.Where(c => !c.IsActive); // Chọn "inactive" thì chỉ giữ khách đã tắt
            // Sắp xếp khách hàng mới nhất trước; nếu cùng ngày tạo thì ưu tiên ID lớn hơn.
            var filteredList = filtered.OrderByDescending(c => c.CreatedAt).ThenByDescending(c => c.Id).ToList(); // Sắp xếp: khách tạo mới nhất lên đầu
            // Tính tổng số khách hàng phù hợp và tổng số trang sau khi lọc.
            var totalItems = filteredList.Count; // Đếm số khách sau khi lọc
            var totalPages = (int)Math.Ceiling(totalItems / (double)pageSize); // Tính tổng số trang, làm tròn lên
            // Lấy đúng các khách hàng thuộc trang được yêu cầu.
            var dtos = filteredList.Skip(skip).Take(pageSize).ToList(); // Bỏ qua các trang trước, lấy đúng khách của trang này
            // Trả về danh sách hiện tại kèm thông tin phân trang.
            return new ResultPaginatedDTO<CustomerResponseDTO> // Đóng gói kết quả trả về gồm:
            {
                Items = dtos, // danh sách khách của trang này
                CurrentPage = page, // đang ở trang số mấy
                TotalPages = totalPages, // tổng số trang
                TotalItems = totalItems // tổng số khách tìm được
            };
        }

        public async Task<ServiceResultDTO<CustomerResponseDTO>> GetCustomerByIdAsync(int id) // Hàm xem chi tiết 1 khách
        {
            var entity = await _repo.GetByIdAsync(id); // Nhờ thủ kho tìm khách có id này trong database
            var customer = entity == null ? null : MapToCustomerResponseDto(entity); // Có thì đổi sang DTO, không có thì để null
            if (customer == null) // Nếu không tìm thấy...
            {
                return ServiceResultDTO<CustomerResponseDTO>.CreateFailureResult(404, "Không tìm thấy khách hàng."); // ...báo lỗi 404
            }

            return ServiceResultDTO<CustomerResponseDTO>.CreateSuccessResult(customer, 200); // Tìm thấy: báo thành công 200 kèm dữ liệu
        }

        public async Task<ServiceResultDTO<CustomerResponseDTO>> CreateCustomerAsync(CustomerCreateDTO createDto) // Hàm thêm khách mới
        {
            //Tạo đối tượng
            var customer = new Customer // Tạo một hồ sơ khách mới từ dữ liệu người dùng gửi lên
            {
                FullName = createDto.FullName, // Họ tên
                Phone = createDto.Phone, // Số điện thoại
                Email = createDto.Email, // Email
                Address = createDto.Address, // Địa chỉ
                IsActive = true, // Khách mới mặc định đang hoạt động
                CreatedAt = DateTime.UtcNow, // Ghi lại thời điểm tạo
                UpdatedAt = DateTime.UtcNow // Cột updated_at kiểu datetime không nhận giá trị mặc định năm 0001
            };
            //Cắt khoảng trắng thừa (Trim); email rỗng thì để null
            customer.FullName = customer.FullName.Trim(); // Cắt khoảng trắng thừa ở họ tên
            customer.Phone = customer.Phone?.Trim(); // Cắt khoảng trắng thừa ở số điện thoại (nếu có)
            customer.Email = string.IsNullOrWhiteSpace(customer.Email) ? null : customer.Email.Trim(); // Email để trống thì lưu là "không có" (null)
            //kiểm tra trùng số điện thoại và email
            if (await _repo.PhoneTakenAsync(customer.Phone ?? "", 0)) // Hỏi thủ kho: số điện thoại này đã có ai dùng chưa?
                return ServiceResultDTO<CustomerResponseDTO>.CreateFailureResult(409, "Số điện thoại đã được dùng cho khách hàng khác."); // Có rồi → báo lỗi 409 (trùng)
            if (customer.Email != null && await _repo.EmailTakenAsync(customer.Email, 0)) // Có nhập email thì hỏi tiếp: email này đã có ai dùng chưa?
                return ServiceResultDTO<CustomerResponseDTO>.CreateFailureResult(409, "Email đã được dùng cho khách hàng hoặc tài khoản khác."); // Có rồi → báo lỗi 409 (trùng)
            //Gọi Repository để thêm vào database
            var newCustomer = await _repo.AddAsync(customer); // Không trùng: nhờ thủ kho lưu khách vào database
            var result = MapToCustomerResponseDto(newCustomer); // Đổi khách vừa lưu sang DTO để trả ra
            _cache.AddOrUpdate(result, item => item.Id); // Thêm khách mới vào cache để danh sách hiện ngay
            return ServiceResultDTO<CustomerResponseDTO>.CreateSuccessResult(result, 201); // Báo thành công 201 (đã tạo mới)
        }

        public async Task<ServiceResultDTO<CustomerResponseDTO>> UpdateCustomerAsync(int id, CustomerUpdateDTO updateDto) // Hàm sửa thông tin khách
        {
            var cached = (await GetCachedAsync()).FirstOrDefault(c => c.Id == id); // Xem trong cache có khách này không
            var customer = cached == null ? null : await _repo.GetByIdAsync(id); // Có thì lấy bản thật từ database ra để sửa
            if (customer == null) // Không có khách này...
            {
                return ServiceResultDTO<CustomerResponseDTO>.CreateFailureResult(404, "Không tìm thấy khách hàng."); // ...báo lỗi 404
            }

            var hasChanges = false; // Cờ đánh dấu "có sửa gì không", ban đầu là chưa

            if (!string.IsNullOrWhiteSpace(updateDto.FullName) && updateDto.FullName.Trim() != customer.FullName) // Nếu có gửi tên mới và tên mới khác tên cũ...
            {
                customer.FullName = updateDto.FullName.Trim(); // ...thì đổi sang tên mới
                hasChanges = true; // Đánh dấu là có thay đổi
            }

            if (updateDto.Phone != null && updateDto.Phone.Trim() != customer.Phone) // Nếu có gửi số điện thoại mới khác số cũ...
            {
                var phone = updateDto.Phone.Trim(); // Cắt khoảng trắng thừa
                if (await _repo.PhoneTakenAsync(phone, id)) // Kiểm tra trùng với khách KHÁC (truyền id để bỏ qua chính khách này)
                    return ServiceResultDTO<CustomerResponseDTO>.CreateFailureResult(409, "Số điện thoại đã được dùng cho khách hàng khác."); // Trùng → báo lỗi 409
                customer.Phone = phone; // Không trùng → đổi sang số mới
                hasChanges = true; // Đánh dấu là có thay đổi
            }

            if (updateDto.Email != null && updateDto.Email.Trim() != (customer.Email ?? "")) // Nếu có gửi email mới khác email cũ...
            {
                var email = string.IsNullOrWhiteSpace(updateDto.Email) ? null : updateDto.Email.Trim(); // Email để trống thì hiểu là xóa email
                if (email != null && await _repo.EmailTakenAsync(email, id)) // Kiểm tra email trùng với người KHÁC
                    return ServiceResultDTO<CustomerResponseDTO>.CreateFailureResult(409, "Email đã được dùng cho khách hàng hoặc tài khoản khác."); // Trùng → báo lỗi 409
                customer.Email = email; // Không trùng → đổi sang email mới
                hasChanges = true; // Đánh dấu là có thay đổi
            }

            if (updateDto.Address != null && updateDto.Address != customer.Address) // Nếu có gửi địa chỉ mới khác địa chỉ cũ...
            {
                customer.Address = updateDto.Address; // ...thì đổi địa chỉ (không cần kiểm tra trùng)
                hasChanges = true; // Đánh dấu là có thay đổi
            }

            if (!hasChanges) // Nếu không sửa gì cả...
            {
                // Saving an unchanged form is not an error; return the current data.
                return ServiceResultDTO<CustomerResponseDTO>.CreateSuccessResult(MapToCustomerResponseDto(customer), 200); // ...thì không cần lưu, trả luôn dữ liệu cũ (không coi là lỗi)
            }

            customer.UpdatedAt = DateTime.UtcNow; // Ghi lại thời điểm sửa
            await _repo.SyncLinkedAccountAsync(customer); // Sửa theo tài khoản đăng nhập của khách (tên, email, tên đăng nhập = SĐT) cho khớp

            var updatedCustomer = await _repo.UpdateAsync(customer); // Nhờ thủ kho lưu thay đổi vào database
            _cache.AddOrUpdate(MapToCustomerResponseDto(updatedCustomer), item => item.Id); // Cập nhật lại khách này trong cache
            return ServiceResultDTO<CustomerResponseDTO>.CreateSuccessResult( // Báo thành công 200 kèm dữ liệu mới
                MapToCustomerResponseDto(updatedCustomer),
                200
            );
        }


        public async Task<ServiceResultDTO<CustomerResponseDTO>> UpdateActiveCustomerAsync(int id, bool isActive) // Hàm bật / tắt hoạt động của khách
        {
            var exists = (await GetCachedAsync()).FirstOrDefault(c => c.Id == id); // Tìm khách trong cache
            if (exists == null) // Không có khách này...
            {
                return ServiceResultDTO<CustomerResponseDTO>.CreateFailureResult(404, "Không tìm thấy khách hàng."); // ...báo lỗi 404
            }

            if (exists.IsActive == isActive) // Nếu trạng thái đã đúng như yêu cầu rồi...
            {
                return ServiceResultDTO<CustomerResponseDTO>.CreateSuccessResult(exists, 200); // ...thì không cần làm gì, trả luôn
            }

            var entity = await _repo.GetByIdAsync(id); // Lấy bản thật của khách từ database
            if (entity == null) // Phòng hờ: trong database không còn khách này
                return ServiceResultDTO<CustomerResponseDTO>.CreateFailureResult(404, "Không tìm thấy khách hàng."); // Báo lỗi 404
            var updatedCustomer = await _repo.UpdateActiveAsync(entity, isActive); // Nhờ thủ kho đổi trạng thái (tắt khách thì tắt luôn tài khoản của khách)
            _cache.AddOrUpdate(MapToCustomerResponseDto(updatedCustomer), item => item.Id); // Cập nhật cache
            return ServiceResultDTO<CustomerResponseDTO>.CreateSuccessResult(MapToCustomerResponseDto(updatedCustomer), 200); // Báo thành công 200
        }

        public async Task<bool> DeleteCustomerAsync(int id) // Hàm xóa khách
        {
            var deleted = await _repo.DeleteAsync(id); // Nhờ thủ kho xóa; nhận về true (đã xóa) hoặc false (không tìm thấy)
            if (deleted) _cache.RemoveWhere(item => item.Id == id); // Xóa được thì bỏ khách này khỏi cache
            return deleted; // Báo kết quả cho Controller
        }

        public Task<bool> HasLoginAccountAsync(int customerId) => _repo.HasLoginAccountAsync(customerId); // Hỏi thủ kho: khách này có tài khoản đăng nhập không?

        public Task<bool> HasBusinessHistoryAsync(int customerId) => _repo.HasBusinessHistoryAsync(customerId); // Hỏi thủ kho: khách này đã có lịch sử mua bán chưa?

        public CustomerResponseDTO MapToCustomerResponseDto(Customer customer) // Hàm đổi hồ sơ khách (Model) sang gói dữ liệu trả ra ngoài (DTO)
        {
            return new CustomerResponseDTO // Tạo gói dữ liệu mới, chép từng ô từ hồ sơ khách sang
            {
                Id = customer.Id,
                FullName = customer.FullName,
                Phone = customer.Phone!,
                Email = customer.Email,
                Address = customer.Address,
                IsActive = customer.IsActive,
                RewardPoints = customer.RewardPoints,
                CreatedAt = customer.CreatedAt,
                Note = customer.Note,
                UpdatedAt = customer.UpdatedAt,
            };
        }

    }
}
