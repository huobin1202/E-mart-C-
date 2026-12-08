using backend.Data;
using backend.Models;
using Microsoft.EntityFrameworkCore;
using System.Globalization;
using System.Text;

namespace backend.Services;

public sealed record ReportExpense(DateTime Date, decimal Amount);
public sealed record ReportProduct(string? Sku, int? CategoryId, string? Category, decimal Price);
public sealed record ReportSnapshot(List<Invoice> Invoices, List<ReportExpense> Expenses)
{
    public Guid Id { get; init; } = Guid.NewGuid();
    public Dictionary<int, ReportProduct> ProductInfo { get; init; } = new();
}
public sealed record PivotRow(string Label, decimal[] Values, decimal Total, string? Category = null, decimal? Price = null);
public sealed record PivotReport(string Title, string[] Columns, List<PivotRow> Rows, decimal[] Totals, decimal GrandTotal)
{
    public string? FilterDescription { get; init; }
}
public sealed record InvoiceStatistics(Guid SnapshotId, DateTime From, DateTime To, decimal Revenue, int InvoiceCount,
    decimal Expense, decimal Profit, string Policy, List<PivotReport> Tables);

public sealed class InvoiceStatisticsService(AppDbContext db, BusMemoryCache<ReportSnapshot> cache) // Lớp "bếp trưởng" Báo cáo hóa đơn (thu – chi – lợi nhuận)
{
    public async Task<InvoiceStatistics> GetAsync(DateTime from, DateTime to, string period, Guid? snapshotId = null, string? productSearch = null, int? categoryId = null, string productSort = "name") // Hàm lấy báo cáo
    {
        if (from.Date > to.Date || to.Year - from.Year > 20 || to.Date == DateTime.MaxValue.Date) // Ngày bắt đầu sau ngày kết thúc, hoặc khoảng quá 21 năm...
            throw new ArgumentException("Khoảng ngày không hợp lệ hoặc vượt quá 21 năm."); // ...→ lỗi 400
        if (period is not ("month" or "quarter" or "year")) // Chế độ không phải tháng / quý / năm...
            throw new ArgumentException("Chế độ phải là month, quarter hoặc year."); // ...→ lỗi 400
        var snapshot = await GetSnapshotAsync(); // Lấy bản chụp dữ liệu
        if (snapshotId.HasValue && snapshot.Id != snapshotId.Value) // Xuất Excel mà dữ liệu đã đổi so với lúc đang xem...
            throw new InvalidOperationException("Dữ liệu đã thay đổi hoặc hết cache. Vui lòng xem lại báo cáo trước khi xuất Excel."); // ...→ lỗi 409, phải xem lại báo cáo
        return Build(snapshot, from.Date, to.Date, period, productSearch, categoryId, productSort); // Tính các bảng báo cáo
    }

    public async Task<ReportSnapshot> GetSnapshotAsync() // Hàm lấy bản chụp dữ liệu báo cáo (có cache 10 phút)
    {
        var (snapshots, _) = await cache.GetOrCreateAsync(async () => // Có trong cache thì dùng luôn, chưa có thì đọc database:
        {
            var invoices = await db.Invoices.AsNoTracking().Include(i => i.Items).Include(i => i.Employee) // Đọc hóa đơn kèm các dòng sản phẩm và nhân viên...
                .Where(i => (i.InvoiceStatus == "issued" || i.InvoiceStatus == "paid") && i.PaymentStatus == "paid").ToListAsync(); // ...CHỈ lấy hóa đơn đã xuất và ĐÃ THANH TOÁN (hủy / hoàn tiền không tính)
            var expenses = await db.PurchaseOrders.AsNoTracking().Include(p => p.Details).Where(p => p.Status == "completed") // Tiền CHI = phiếu nhập hàng đã hoàn tất...
                .Select(p => new ReportExpense(p.UpdatedAt, p.Details.Sum(d => d.Subtotal))).ToListAsync(); // ...mỗi phiếu: ngày hoàn tất + tổng tiền
            var productRows = await db.Products.AsNoTracking() // Đọc thông tin sản phẩm (SKU, danh mục, giá)
                .Select(p => new { p.Id, p.Sku, p.CategoryId, Category = p.Category == null ? null : p.Category.Name, p.Price }).ToListAsync();
            var productInfo = productRows.ToDictionary(p => p.Id, p => new ReportProduct(p.Sku, p.CategoryId, p.Category, p.Price)); // Sắp thành "danh bạ" tra theo mã sản phẩm
            return new List<ReportSnapshot> { new(invoices, expenses) { ProductInfo = productInfo } }; // Gói tất cả thành 1 bản chụp
        }, TimeSpan.FromMinutes(10)); // Bản chụp giữ trong 10 phút
        return snapshots[0]; // Trả bản chụp
    }

    // Invoice timestamps are stored in UTC; business reports use Vietnam calendar dates.
    public static DateTime BusinessDate(DateTime utc) => utc.AddHours(7).Date; // Hàm đổi giờ chuẩn quốc tế sang NGÀY theo giờ Việt Nam (cộng 7 tiếng)

    public static InvoiceStatistics Build(ReportSnapshot snapshot, DateTime from, DateTime to, string period, string? productSearch = null, int? categoryId = null, string productSort = "name") // Hàm tính các bảng báo cáo
    {
        if (productSort is not ("name" or "price_asc" or "price_desc" or "total_asc" or "total_desc")) // Kiểu sắp xếp không hợp lệ...
            throw new ArgumentException("Thứ tự sản phẩm không hợp lệ."); // ...→ lỗi
        if (categoryId <= 0) throw new ArgumentException("Danh mục không hợp lệ."); // Mã danh mục không hợp lệ → lỗi
        var invoices = snapshot.Invoices.Where(i => BusinessDate(i.IssuedAt) >= from && BusinessDate(i.IssuedAt) <= to).ToList(); // Chỉ giữ hóa đơn trong khoảng ngày
        var expenses = snapshot.Expenses.Where(e => BusinessDate(e.Date) >= from && BusinessDate(e.Date) <= to).ToList(); // Chỉ giữ khoản chi trong khoảng ngày
        string Key(DateTime d) => period == "year" ? $"{d.Year}" : period == "quarter" ? $"{d.Year}/Q{(d.Month - 1) / 3 + 1}" : $"{d.Year}/{d.Month:00}"; // Hàm đặt tên kỳ: "2026" (năm), "2026/Q4" (quý) hoặc "2026/12" (tháng)
        var periods = new List<string>(); // Danh sách các kỳ
        for (var d = new DateTime(from.Year, from.Month, 1); d <= to; d = d.AddMonths(1)) // Đi qua từng tháng trong khoảng ngày...
            if (!periods.Contains(Key(d))) periods.Add(Key(d)); // ...thêm tên kỳ (không trùng)
        var income = periods.Select(p => invoices.Where(i => Key(BusinessDate(i.IssuedAt)) == p).Sum(i => i.TotalAmount)).ToArray(); // TỔNG THU mỗi kỳ = cộng tiền các hóa đơn trong kỳ
        var cost = periods.Select(p => expenses.Where(e => Key(BusinessDate(e.Date)) == p).Sum(e => e.Amount)).ToArray(); // TỔNG CHI mỗi kỳ = cộng tiền các phiếu nhập trong kỳ
        var profit = income.Zip(cost, (a, b) => a - b).ToArray(); // LỢI NHUẬN mỗi kỳ = Thu − Chi
        var financial = new PivotReport("Tổng thu, tổng chi và lợi nhuận", periods.ToArray(), // Bảng 1: Thu / Chi / Lợi nhuận theo kỳ
            new() { new("Tổng thu", income, income.Sum()), new("Tổng chi", cost, cost.Sum()), new("Lợi nhuận", profit, profit.Sum()) },
            Array.Empty<decimal>(), 0);
        var years = Enumerable.Range(from.Year, to.Year - from.Year + 1).Select(y => y.ToString()).ToArray(); // Danh sách các năm trong khoảng
        PivotReport ByParty(string title, Func<Invoice, string> id, Func<Invoice, string> name) => Pivot(title, years, // Hàm phụ: lập bảng "đối tượng × năm" (dùng cho nhân viên và khách hàng)
            invoices.GroupBy(id).Select(g => (name(g.First()), years.Select(y => g.Where(i => BusinessDate(i.IssuedAt).Year.ToString() == y).Sum(i => i.TotalAmount)).ToArray()))); // Gom hóa đơn theo đối tượng, cộng tiền theo từng năm
        var quarters = Enumerable.Range(from.Year, to.Year - from.Year + 1).SelectMany(y => Enumerable.Range(1, 4).Select(q => $"{y}/Q{q}")).ToArray(); // Danh sách các quý: 2026/Q1, 2026/Q2...
        var allocated = new List<(string Id, string Name, string? Sku, int? CategoryId, string? Category, decimal? Price, string Quarter, decimal Amount, int Quantity)>(); // Danh sách tiền đã chia về từng sản phẩm
        foreach (var invoice in invoices) // Với từng hóa đơn...
        {
            var items = invoice.Items.OrderBy(i => i.Id).ToList(); // ...lấy các dòng sản phẩm
            var basis = items.Sum(i => i.TotalPrice); // ...tổng thành tiền các dòng
            decimal remainder = invoice.TotalAmount; // ...số tiền còn phải chia (tiền thực thu của hóa đơn)
            var date = BusinessDate(invoice.IssuedAt); // ...ngày xuất hóa đơn
            if (items.Count == 0) allocated.Add(("none", "Không có chi tiết", null, null, null, null, $"{date.Year}/Q{(date.Month - 1) / 3 + 1}", remainder, 0)); // Hóa đơn không có dòng sản phẩm → ghi vào "Không có chi tiết"
            for (var n = 0; n < items.Count; n++) // Chia tiền thực thu cho từng sản phẩm:
            {
                var item = items[n]; // dòng sản phẩm đang xét
                var amount = n == items.Count - 1 ? remainder : Math.Round(invoice.TotalAmount * (basis == 0 ? 1m / items.Count : item.TotalPrice / basis), 2); // theo tỷ lệ thành tiền; dòng cuối nhận phần còn dư (do làm tròn)
                remainder -= amount; // trừ phần đã chia
                snapshot.ProductInfo.TryGetValue(item.ProductId, out var info); // tra thông tin sản phẩm
                allocated.Add((item.ProductId.ToString(), item.ProductName, item.Sku ?? info?.Sku, info?.CategoryId, info?.Category, info?.Price ?? item.UnitPrice, $"{date.Year}/Q{(date.Month - 1) / 3 + 1}", amount, item.Quantity)); // lưu lại: sản phẩm, quý, số tiền, số lượng
            }
        }
        var search = NormalizeSearch(productSearch); // Chuẩn hóa từ khóa tìm sản phẩm (bỏ dấu, viết thường)
        var filteredAllocated = allocated.Where(x => // Lọc sản phẩm theo từ khóa...
            (search.Length == 0 || NormalizeSearch(x.Name).Contains(search) || NormalizeSearch(x.Sku).Contains(search)) && // ...tên hoặc SKU chứa từ khóa...
            (!categoryId.HasValue || x.CategoryId == categoryId)); // ...và đúng danh mục (nếu có chọn)
        var productRows = filteredAllocated.GroupBy(x => x.Id).Select(g => // Gom theo từng sản phẩm:
        {
            var quantity = g.Sum(x => x.Quantity); // tổng số lượng bán
            var realizedUnitPrice = quantity > 0 ? g.Sum(x => x.Amount) / quantity : g.First().Price; // giá thực thu bình quân = tổng tiền / số lượng
            return new PivotRow( // tạo 1 dòng: tên, tiền từng quý, tổng, danh mục, giá
                g.First().Name, quarters.Select(q => g.Where(x => x.Quarter == q).Sum(x => x.Amount)).ToArray(),
                g.Sum(x => x.Amount), g.First().Category, realizedUnitPrice);
        });
        var sortedRows = (productSort switch // Sắp xếp các dòng sản phẩm theo lựa chọn:
        {
            "price_asc" => productRows.OrderBy(r => r.Price == null).ThenBy(r => r.Price).ThenBy(r => r.Label), // giá tăng dần
            "price_desc" => productRows.OrderBy(r => r.Price == null).ThenByDescending(r => r.Price).ThenBy(r => r.Label), // giá giảm dần
            "total_asc" => productRows.OrderBy(r => r.Total).ThenBy(r => r.Label), // tổng tiền tăng dần
            "total_desc" => productRows.OrderByDescending(r => r.Total).ThenBy(r => r.Label), // tổng tiền giảm dần
            _ => productRows.OrderBy(r => r.Label) // mặc định: tên A–Z
        }).ToList();
        var productTotals = quarters.Select((_, i) => sortedRows.Sum(r => r.Values[i])).ToArray(); // Cộng tổng từng quý
        var products = new PivotReport("Sản phẩm × quý và năm", quarters, sortedRows, productTotals, productTotals.Sum()); // Bảng 3: Sản phẩm × quý
        var categoryName = categoryId.HasValue ? snapshot.ProductInfo.Values.FirstOrDefault(p => p.CategoryId == categoryId)?.Category : null; // Tên danh mục đang lọc (để ghi chú)
        var sortLabel = productSort switch // Chữ mô tả kiểu sắp xếp (để ghi chú)
        {
            "price_asc" => "Giá thực thu bình quân tăng dần",
            "price_desc" => "Giá thực thu bình quân giảm dần",
            "total_asc" => "Tổng toàn kỳ tăng dần",
            "total_desc" => "Tổng toàn kỳ giảm dần",
            _ => "Tên sản phẩm A–Z"
        };
        products = products with { FilterDescription = $"Tìm kiếm: {(string.IsNullOrWhiteSpace(productSearch) ? "Tất cả" : productSearch.Trim())}; Danh mục: {(categoryId.HasValue ? categoryName ?? $"#{categoryId}" : "Tất cả")}; Sắp xếp: {sortLabel}. Tổng cộng chỉ gồm sản phẩm phù hợp bộ lọc." }; // Gắn dòng ghi chú bộ lọc vào bảng sản phẩm
        return new(snapshot.Id, from, to, income.Sum(), invoices.Count, cost.Sum(), profit.Sum(), // Trả kết quả: tổng thu, số hóa đơn, tổng chi, lợi nhuận...
            "Ngày Việt Nam (UTC+7). Chỉ hóa đơn issued và paid; loại hóa đơn hủy/hoàn tiền. Tổng thu = TotalAmount đã gồm giảm giá, thuế, phí. Sản phẩm được phân bổ theo tỷ trọng thành tiền, phần dư làm tròn vào dòng cuối. Tổng chi = phiếu nhập completed theo ngày cập nhật hoàn tất; lợi nhuận = thu - chi nhập hàng, chưa gồm chi phí vận hành.", // ...kèm câu giải thích cách tính...
            new() { financial, ByParty("Nhân viên × năm", i => i.EmployeeId?.ToString() ?? "none", i => i.Employee == null ? "Chưa gán nhân viên" : $"{i.Employee.FullName} (#{i.EmployeeId})"), products, // ...và 4 bảng: Thu-Chi-Lợi nhuận, Nhân viên × năm, Sản phẩm × quý,...
                ByParty("Khách hàng × năm", i => i.CustomerId?.ToString() ?? "none", i => i.CustomerId == null ? "Khách lẻ" : $"{i.CustomerName} (#{i.CustomerId})") }); // ...Khách hàng × năm
    }

    private static string NormalizeSearch(string? value) // Hàm phụ: bỏ dấu tiếng Việt, viết thường để tìm kiếm dễ hơn
    {
        var normalized = (value ?? "").Trim().ToLowerInvariant().Replace('đ', 'd').Normalize(NormalizationForm.FormD);
        return new string(normalized.Where(c => CharUnicodeInfo.GetUnicodeCategory(c) != UnicodeCategory.NonSpacingMark).ToArray()).Normalize(NormalizationForm.FormC);
    }

    private static PivotReport Pivot(string title, string[] columns, IEnumerable<(string Name, decimal[] Values, string? Category)> source) // Hàm phụ: dựng 1 bảng có dòng tổng cộng
    {
        var rows = source.OrderBy(x => x.Name).Select(x => new PivotRow(x.Name, x.Values, x.Values.Sum(), x.Category)).ToList(); // Sắp các dòng theo tên
        var totals = columns.Select((_, index) => rows.Sum(r => r.Values[index])).ToArray(); // Cộng tổng từng cột
        return new(title, columns, rows, totals, totals.Sum()); // Trả bảng hoàn chỉnh
    }

    private static PivotReport Pivot(string title, string[] columns, IEnumerable<(string Name, decimal[] Values)> source) =>
        Pivot(title, columns, source.Select(x => (x.Name, x.Values, (string?)null)));
}
