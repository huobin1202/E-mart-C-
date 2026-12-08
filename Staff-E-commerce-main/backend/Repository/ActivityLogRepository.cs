using backend.Data;
using backend.DTO;
using backend.Models;
using Microsoft.EntityFrameworkCore;

namespace backend.Repository
{
    public class ActivityLogRepository
    {
        private readonly AppDbContext _context;

        public ActivityLogRepository(AppDbContext context)
        {
            _context = context;
        }

        // 1️⃣ Ghi một dòng log mới
        public async Task AddLogAsync(ActivityLog log)
        {
            _context.ActivityLogs.Add(log);
            await _context.SaveChangesAsync();
        }

        // 2️⃣ Lấy danh sách log (phân trang)
        public async Task<(List<ActivityLogCreateDTO> Logs, int TotalCount)> GetPagedLogsAsync(int pageNumber, int pageSize) // Hàm lấy nhật ký chia trang (làm ngay trong database)
        {
            var query = _context.ActivityLogs // Vào bảng activity_logs
                .OrderByDescending(l => l.CreatedAt) // Sắp xếp: mới nhất lên đầu
                .AsQueryable(); // Chuẩn bị câu truy vấn (chưa chạy)

            int totalCount = await query.CountAsync(); // Đếm tổng số dòng nhật ký

            var logs = await query // Lấy dữ liệu của trang này:
                .Skip((pageNumber - 1) * pageSize) // bỏ qua các dòng của trang trước
                .Take(pageSize) // lấy đúng số dòng của 1 trang
                .Select(l => new ActivityLogCreateDTO // chỉ lấy các cột cần hiển thị:
                {
                    UserId = l.UserId ?? 0, // id người làm (không có thì 0)
                    Username = l.User != null ? l.User.FullName : "Unknown", // tên người làm (không rõ thì "Unknown")
                    Action = l.Action, // hành động (thêm / sửa / xóa...)
                    EntityType = l.EntityType, // làm trên loại dữ liệu nào
                    EntityId = l.EntityId, // id của dữ liệu đó
                    Payload = l.Payload, // chi tiết (đã che mật khẩu, SĐT, email)
                    IpAddress = l.IpAddress, // địa chỉ IP
                    CreatedAt = l.CreatedAt // thời điểm
                })
                .ToListAsync(); // Chạy lệnh đọc database

            return (logs, totalCount); // Trả danh sách và tổng số dòng
        }

        // 3️⃣ Hàm lọc có phân trang + join user
        public async Task<(List<ActivityLogCreateDTO> Logs, int TotalCount)> GetFilteredLogsAsync( // Hàm lọc nhật ký có chia trang
            int pageNumber,
            int pageSize,
            int? userId = null,
            DateTime? startDate = null,
            DateTime? endDate = null)
        {
            var query = _context.ActivityLogs.AsQueryable(); // Bắt đầu từ toàn bộ bảng nhật ký

            if (userId.HasValue) // Có chọn người...
                query = query.Where(l => l.UserId == userId); // ...chỉ giữ nhật ký của người đó

            if (startDate.HasValue) // Có chọn từ ngày...
                query = query.Where(l => l.CreatedAt >= startDate.Value); // ...chỉ giữ nhật ký từ ngày đó trở đi

            if (endDate.HasValue) // Có chọn đến ngày...
                query = query.Where(l => l.CreatedAt <= endDate.Value); // ...chỉ giữ nhật ký tới ngày đó

            int totalCount = await query.CountAsync(); // Đếm số dòng sau khi lọc

            var logs = await query // Lấy dữ liệu của trang này:
                .OrderByDescending(l => l.CreatedAt) // mới nhất lên đầu
                .Skip((pageNumber - 1) * pageSize) // bỏ qua các trang trước
                .Take(pageSize) // lấy đúng 1 trang
                .Select(l => new ActivityLogCreateDTO // chỉ lấy các cột cần hiển thị
                {
                    UserId = l.UserId ?? 0,
                    Username = l.User != null ? l.User.FullName : "Unknown",
                    Action = l.Action,
                    EntityType = l.EntityType,
                    EntityId = l.EntityId,
                    Payload = l.Payload,
                    IpAddress = l.IpAddress,
                    CreatedAt = l.CreatedAt
                })
                .ToListAsync(); // Chạy lệnh đọc database

            return (logs, totalCount); // Trả danh sách và tổng số dòng
        }
    }
}
