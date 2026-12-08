using backend.DTO;
using backend.Services;
using Microsoft.AspNetCore.Mvc;

namespace backend.Controllers
{
    [ApiController] // Đánh dấu lớp này là một API
    [Route("api/[controller]")] // Đường dẫn gốc: /api/activitylog
    public class ActivityLogController : ControllerBase // Lớp "phục vụ" của Nhật ký hoạt động
    {
        private readonly ActivityLogService _activityLogService; // Biến giữ "bếp trưởng" Nhật ký

        public ActivityLogController(ActivityLogService activityLogService) // Hàm khởi tạo
        {
            _activityLogService = activityLogService; // Cất Service vào biến
        }


        /// <summary>
        /// Lấy danh sách log mới nhất có phân trang.
        /// </summary>
        [HttpGet("paged")] // GET /api/activitylog/paged = xem nhật ký mới nhất, chia trang
        public async Task<IActionResult> GetPagedLogs([FromQuery] int page = 1, [FromQuery] int size = 10) // Hàm xem nhật ký; trang mấy, mỗi trang bao nhiêu dòng
        {
            var (logs, total) = await _activityLogService.GetPagedLogsAsync(page, size); // Nhờ Service lấy nhật ký của trang này và tổng số dòng
            return Ok(new // Trả 200 gồm:
            {
                total, // tổng số dòng nhật ký
                page, // trang hiện tại
                size, // số dòng mỗi trang
                data = logs // danh sách nhật ký
            });
        }

        /// <summary>
        /// Lọc log theo user và thời gian có phân trang.
        /// </summary>
        [HttpGet("filter")] // GET /api/activitylog/filter = lọc nhật ký theo người và khoảng ngày
        public async Task<IActionResult> GetFilteredLogs( // Hàm lọc nhật ký
            [FromQuery] int page = 1, // Trang số mấy
            [FromQuery] int size = 10, // Số dòng mỗi trang
            [FromQuery] int? userId = null, // Lọc theo người (được bỏ trống)
            [FromQuery] DateTime? startDate = null, // Từ ngày (được bỏ trống)
            [FromQuery] DateTime? endDate = null) // Đến ngày (được bỏ trống)
        {
            try // Thử chạy; Service báo lỗi ngày thì nhảy xuống catch
            {
                var (logs, total) = await _activityLogService.GetFilteredLogsAsync(page, size, userId, startDate, endDate); // Nhờ Service lọc

                return Ok(new // Trả 200 gồm:
                {
                    total, // tổng số dòng tìm được
                    page, // trang hiện tại
                    size, // số dòng mỗi trang
                    filters = new { userId, startDate, endDate }, // bộ lọc đã dùng
                    data = logs // danh sách nhật ký
                });
            }
            catch (ArgumentException ex) // Ngày bắt đầu sau ngày kết thúc...
            {
                return BadRequest(new { message = ex.Message }); // ...→ 400
            }
        }


    }
}
