using backend.DTO;
using backend.Repository;

namespace backend.Services
{
    public class StatisticsService // Lớp "bếp trưởng" Thống kê
    {
        private readonly StatisticsRepository _repository; // Thủ kho thống kê
        private readonly InvoiceStatisticsService _invoices; // Service đọc dữ liệu hóa đơn (dùng chung với báo cáo)

        public StatisticsService(StatisticsRepository repository, InvoiceStatisticsService invoices) // Hàm khởi tạo
        {
            _repository = repository;
            _invoices = invoices;
        }

        public Task<OverviewStatsDTO> GetOverviewStatsAsync() // Hàm lấy số tổng quan
        {
            return _repository.GetOverviewStatsAsync(); // Nhờ thủ kho tính
        }

        public async Task<List<RevenueDataPoint>> GetRevenueByPeriodAsync(int days = 7) // Hàm tính doanh thu từng ngày
        {
            var today = InvoiceStatisticsService.BusinessDate(DateTime.UtcNow); // Hôm nay theo giờ Việt Nam
            var snapshot = await _invoices.GetSnapshotAsync(); // Lấy bản chụp các hóa đơn đã thanh toán
            return Enumerable.Range(0, Math.Clamp(days, 1, 366)).Select(offset => // Lặp qua từng ngày (số ngày kẹp trong 1–366)
            {
                var date = today.AddDays(-Math.Clamp(days, 1, 366) + offset + 1); // Tính ra ngày đang xét
                var rows = snapshot.Invoices.Where(i => InvoiceStatisticsService.BusinessDate(i.IssuedAt) == date).ToList(); // Lấy các hóa đơn xuất trong ngày đó
                return new RevenueDataPoint { Label = date.ToString("dd/MM"), Revenue = rows.Sum(i => i.TotalAmount), OrderCount = rows.Count }; // Mỗi ngày 1 cột: nhãn ngày/tháng, CỘNG tiền (Sum), ĐẾM số hóa đơn (Count)
            }).ToList();
        }

        public async Task<List<ProductSalesDTO>> GetBestSellersAsync(int limit = 10, int days = 7) // Hàm tính top sản phẩm bán chạy
        {
            var today = InvoiceStatisticsService.BusinessDate(DateTime.UtcNow); // Hôm nay theo giờ Việt Nam
            var start = today.AddDays(-Math.Clamp(days, 1, 366) + 1); // Ngày bắt đầu (số ngày kẹp trong 1–366)
            var snapshot = await _invoices.GetSnapshotAsync(); // Lấy bản chụp hóa đơn đã thanh toán
            return snapshot.Invoices.Where(i => InvoiceStatisticsService.BusinessDate(i.IssuedAt) >= start && InvoiceStatisticsService.BusinessDate(i.IssuedAt) <= today) // Chỉ giữ hóa đơn nằm trong khoảng ngày
                .SelectMany(i => i.Items).GroupBy(i => i.ProductId) // Trải hết các dòng sản phẩm của mọi hóa đơn ra, rồi GOM theo từng sản phẩm
                .Select(g => new ProductSalesDTO { ProductId = g.Key, ProductName = g.First().ProductName, Sku = g.First().Sku, QuantitySold = g.Sum(i => i.Quantity), Revenue = g.Sum(i => i.TotalPrice) }) // Mỗi sản phẩm: CỘNG số lượng đã bán và CỘNG tiền thu được
                .OrderByDescending(p => p.QuantitySold).Take(Math.Clamp(limit, 1, 100)).ToList(); // Bán nhiều nhất lên đầu, lấy top N (N kẹp trong 1–100)
        }

        public Task<List<ProductInventoryDTO>> GetLowStockProductsAsync(int threshold = 10) // Hàm lấy sản phẩm sắp hết hàng
        {
            return _repository.GetLowStockProductsAsync(threshold); // Nhờ thủ kho lấy
        }

        public Task<OrderStatsDTO> GetOrderStatsAsync(int days = 7) // Hàm thống kê đơn hàng
        {
            return _repository.GetOrderStatsAsync(days); // Nhờ thủ kho đếm
        }
    }
}
