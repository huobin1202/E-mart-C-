using backend.Data; // Dùng AppDbContext (cửa kết nối tới database)
using backend.Models; // Dùng các Model (giống các bảng trong database)
using Microsoft.EntityFrameworkCore; // Dùng EF Core: viết C# thay cho câu lệnh SQL

namespace backend.Repository // Ngăn chứa các Repository (thủ kho)
{
    public class CustomerRepository // Lớp "thủ kho" Khách hàng: chỉ đọc/ghi database, không kiểm tra nghiệp vụ
    {
        private readonly AppDbContext _context; // Biến giữ kết nối tới database

        /*************  ✨ Windsurf Command ⭐  *************/
        /// <summary>
        /// Constructor for CustomerRepository.
        /// </summary>
        /// <param name="context">The AppDbContext instance.</param>
        /*******  de317274-e941-4a67-8e12-78d4c12762df  *******/
        public CustomerRepository(AppDbContext context) // Hàm khởi tạo: hệ thống tự đưa kết nối database vào
        {
            _context = context; // Cất kết nối vào biến để dùng
        }

        // Lấy tất cả khách hàng
        public async Task<List<Customer>> GetAllAsync() // Hàm lấy tất cả khách hàng
        {
            return await _context.Customers //Lấy tất cả khách hàng từ bảng Customers trong cơ sở dữ liệu
                .AsNoTracking()//Không theo dõi các thay đổi của các thực thể được truy vấn, giúp cải thiện hiệu suất khi chỉ đọc dữ liệu
                .OrderBy(c => c.FullName)//Sắp xếp danh sách khách hàng theo tên đầy đủ (FullName) theo thứ tự tăng dần
                .ToListAsync();//Chuyển đổi kết quả truy vấn thành danh sách bất đồng bộ (asynchronous list)
        }

        // Lấy khách hàng theo Id
        public async Task<Customer?> GetByIdAsync(int id) // Hàm tìm 1 khách theo id
        {
            return await _context.Customers // Vào bảng customers
                .FirstOrDefaultAsync(c => c.Id == id); // Lấy khách đầu tiên có id khớp; không có thì trả về null (rỗng)
        }

        // Lấy khách hàng theo phone hoặc email
        public async Task<Customer?> GetByPhoneAsync(string phone) // Hàm tìm khách theo số điện thoại (dùng khi nhập Excel)
        {
            return await _context.Customers // Vào bảng customers
                .FirstOrDefaultAsync(c => c.Phone == phone); // Lấy khách có số điện thoại khớp; không có thì null
        }

        public async Task<Customer?> GetByEmailAsync(string email) // Hàm tìm khách theo email (dùng khi nhập Excel)
        {
            return await _context.Customers // Vào bảng customers
                .FirstOrDefaultAsync(c => c.Email == email); // Lấy khách có email khớp; không có thì null
        }

        // Thêm khách hàng mới
        public async Task<Customer> AddAsync(Customer customer) // Hàm thêm khách mới vào database
        {
            _context.Customers.Add(customer); //đưa khách hàng vào context, chưa lưu vào database
            await _context.SaveChangesAsync();// EF Core mới sinh câu lệnh INSERT để   lưu vào database
            return customer; // Trả lại khách, lúc này đã có Id do database cấp
        }

        // Cập nhật khách hàng
        public async Task<Customer> UpdateAsync(Customer customer) // Hàm lưu thay đổi của khách
        {
            _context.Customers.Update(customer); // Báo cho EF biết khách này đã bị sửa (chưa lưu)
            await _context.SaveChangesAsync(); // Lúc này mới chạy lệnh UPDATE để lưu vào database
            return customer; // Trả lại khách đã sửa
        }

        // Xóa khách hàng
        public async Task<bool> DeleteAsync(int id) // Hàm xóa khách theo id
        {
            var customer = await _context.Customers.FindAsync(id); // Tìm khách theo id (khóa chính)
            if (customer == null) // Không tìm thấy...
                return false; // ...trả về false để Controller báo 404

            _context.Customers.Remove(customer); // Đánh dấu "sẽ xóa" khách này (chưa xóa thật)
            await _context.SaveChangesAsync(); // Lúc này mới chạy lệnh DELETE để xóa trong database
            return true; // Báo đã xóa xong
        }

        // Kiểm tra tồn tại khách hàng theo Id
        public async Task<bool> ExistsAsync(int id) // Hàm kiểm tra có khách với id này không
        {
            return await _context.Customers.AnyAsync(c => c.Id == id); // AnyAsync = "có ai thỏa điều kiện không?" → trả true/false
        }

        public Task<bool> HasLoginAccountAsync(int customerId) => // Hàm kiểm tra khách có tài khoản đăng nhập không
            _context.Users.AnyAsync(user => user.CustomerId == customerId); // Tìm trong bảng users có tài khoản nào gắn với khách này không

        /// <summary>True when deleting the profile would orphan orders, invoices, vouchers or reward points.</summary>
        public async Task<bool> HasBusinessHistoryAsync(int customerId) => // Hàm kiểm tra khách đã có lịch sử mua bán chưa
            await _context.Orders.AnyAsync(order => order.CustomerId == customerId) || // Có đơn hàng nào của khách không? HOẶC...
            await _context.Invoices.AnyAsync(invoice => invoice.CustomerId == customerId) || // ...có hóa đơn nào không? HOẶC...
            await _context.CustomerVouchers.AnyAsync(voucher => voucher.CustomerId == customerId) || // ...có voucher nào không? HOẶC...
            await _context.Customers.AnyAsync(customer => customer.Id == customerId && customer.RewardPoints > 0); // ...khách có điểm thưởng lớn hơn 0 không? Chỉ cần 1 cái có là true

        public Task<bool> PhoneTakenAsync(string phone, int excludeId) => // Hàm kiểm tra số điện thoại đã có người dùng chưa
            _context.Customers.AnyAsync(customer => customer.Id != excludeId && customer.Phone == phone); // Có khách KHÁC (id khác excludeId) dùng số này không? Thêm mới thì excludeId = 0

        public async Task<bool> EmailTakenAsync(string email, int excludeId) => // Hàm kiểm tra email đã có người dùng chưa
            await _context.Customers.AnyAsync(customer => customer.Id != excludeId && customer.Email == email) || // Có khách KHÁC dùng email này không? HOẶC...
            await _context.Users.AnyAsync(user => user.Email == email && user.CustomerId != excludeId); // ...có tài khoản đăng nhập nào khác dùng email này không?

        /// <summary>Keeps the linked login account showing the same name and e-mail as the customer profile.</summary>
        public async Task SyncLinkedAccountAsync(Customer customer) // Hàm sửa theo tài khoản đăng nhập cho khớp với hồ sơ khách
        {
            var account = await _context.Users.FirstOrDefaultAsync(user => user.CustomerId == customer.Id); // Tìm tài khoản đăng nhập gắn với khách này
            if (account == null) return; // Khách không có tài khoản thì thôi, không làm gì
            account.FullName = customer.FullName; // Chép họ tên sang tài khoản
            account.Email = customer.Email; // Chép email sang tài khoản
            // Customers sign in with their phone, so the username follows a phone change.
            var phone = customer.Phone?.Trim(); // Lấy số điện thoại của khách
            if (!string.IsNullOrEmpty(phone) && account.Username != phone && // Nếu số điện thoại đổi khác tên đăng nhập hiện tại...
                !await _context.Users.AnyAsync(user => user.Username == phone && user.Id != account.Id)) // ...và chưa có tài khoản nào khác dùng số này làm tên đăng nhập
            {
                account.Username = phone; // thì đổi tên đăng nhập thành số điện thoại mới
                account.SessionVersion++; // old tokens carry the old username
            }
            account.UpdatedAt = DateTime.UtcNow; // Ghi thời điểm sửa tài khoản (sẽ được lưu chung với khách)
        }

        public async Task<Customer> UpdateActiveAsync(Customer customer, bool isActive) // Hàm bật / tắt hoạt động của khách
        {
            customer.IsActive = isActive; // Đổi trạng thái của khách
            customer.UpdatedAt = DateTime.UtcNow; // Ghi thời điểm sửa
            var account = await _context.Users.FirstOrDefaultAsync(user => user.CustomerId == customer.Id); // Tìm tài khoản đăng nhập của khách
            if (account != null) // Nếu khách có tài khoản...
            {
                account.IsActive = isActive; // ...thì bật/tắt luôn tài khoản theo khách
                account.UpdatedAt = DateTime.UtcNow; // Ghi thời điểm sửa tài khoản
            }
            await _context.SaveChangesAsync(); // Lưu cả khách và tài khoản vào database cùng lúc
            return customer; // Trả lại khách đã đổi trạng thái
        }


        public async Task<int> CountAsync() => // Hàm đếm tổng số khách
            await _context.Customers.CountAsync(); // Chạy lệnh đếm trong bảng customers
    }
}
