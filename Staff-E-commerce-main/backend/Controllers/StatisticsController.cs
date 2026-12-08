using backend.Helpers;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Authorization;
using backend.Services;
using backend.DTO;

namespace backend.Controllers
{
    [ApiController] // Đánh dấu lớp này là một API
    [Route("api/[controller]")] // Đường dẫn gốc: /api/statistics
    [Authorize] // Bắt buộc phải đăng nhập (và có quyền reports.read)
    public class StatisticsController : ControllerBase // Lớp "phục vụ" của Dashboard thống kê
    {
        private readonly StatisticsService _statisticsService; // Biến giữ "bếp trưởng" Thống kê

        public StatisticsController(StatisticsService statisticsService) // Hàm khởi tạo: nhận StatisticsService
        {
            _statisticsService = statisticsService; // Cất Service vào biến
        }

        // GET api/statistics/overview
        [HttpGet("overview")] // GET /api/statistics/overview = các số tổng quan hôm nay
        public async Task<ActionResult<OverviewStatsDTO>> GetOverview() // Hàm lấy số liệu tổng quan
        {
            try // Thử chạy; lỗi bất ngờ thì nhảy xuống catch
            {
                var stats = await _statisticsService.GetOverviewStatsAsync(); // Nhờ Service tính số liệu
                return Ok(stats); // Trả 200
            }
            catch (Exception ex) // Có lỗi bất ngờ...
            {
                return this.ServerError(ex); // ...trả 500 (lỗi server)
            }
        }

        // GET api/statistics/revenue?days=7
        [HttpGet("revenue")] // GET /api/statistics/revenue?days=7 = doanh thu N ngày gần nhất
        public async Task<ActionResult<List<RevenueDataPoint>>> GetRevenue([FromQuery] int days = 7) // Hàm lấy doanh thu; số ngày lấy trên URL (mặc định 7)
        {
            try // Thử chạy
            {
                var data = await _statisticsService.GetRevenueByPeriodAsync(days); // Nhờ Service tính doanh thu từng ngày
                return Ok(data); // Trả 200
            }
            catch (Exception ex) // Lỗi bất ngờ...
            {
                return this.ServerError(ex); // ...→ 500
            }
        }

        // GET api/statistics/bestsellers?limit=10&days=7
        [HttpGet("bestsellers")] // GET /api/statistics/bestsellers = top sản phẩm bán chạy
        public async Task<ActionResult<List<ProductSalesDTO>>> GetBestSellers( // Hàm lấy top bán chạy
            [FromQuery] int limit = 10, // Lấy top mấy (mặc định 10)
            [FromQuery] int days = 7 // Trong mấy ngày gần nhất (mặc định 7)
        )
        {
            try // Thử chạy
            {
                var data = await _statisticsService.GetBestSellersAsync(limit, days); // Nhờ Service tính
                return Ok(data); // Trả 200
            }
            catch (Exception ex) // Lỗi bất ngờ...
            {
                return this.ServerError(ex); // ...→ 500
            }
        }

        // GET api/statistics/lowstock?threshold=10
        [HttpGet("lowstock")] // GET /api/statistics/lowstock = sản phẩm sắp hết hàng
        public async Task<ActionResult<List<ProductInventoryDTO>>> GetLowStock([FromQuery] int threshold = 10) // Hàm lấy sản phẩm có tồn kho dưới ngưỡng (mặc định 10)
        {
            try // Thử chạy
            {
                var data = await _statisticsService.GetLowStockProductsAsync(threshold); // Nhờ Service lấy danh sách
                return Ok(data); // Trả 200
            }
            catch (Exception ex) // Lỗi bất ngờ...
            {
                return this.ServerError(ex); // ...→ 500
            }
        }

        // GET api/statistics/orders?days=7
        [HttpGet("orders")] // GET /api/statistics/orders = thống kê đơn theo trạng thái
        public async Task<ActionResult<OrderStatsDTO>> GetOrders([FromQuery] int days = 7) // Hàm thống kê đơn trong N ngày (mặc định 7)
        {
            try // Thử chạy
            {
                var stats = await _statisticsService.GetOrderStatsAsync(days); // Nhờ Service đếm đơn
                return Ok(stats); // Trả 200
            }
            catch (Exception ex) // Lỗi bất ngờ...
            {
                return this.ServerError(ex); // ...→ 500
            }
        }
    }
}
