using backend.DTO;
using backend.Helpers;
using backend.Models;
using backend.Repository;
using Microsoft.EntityFrameworkCore;

namespace backend.Services;

public sealed class InvoiceService
{
    private readonly InvoiceRepository _repository;
    private readonly BusMemoryCache<InvoiceDTO> _cache;
    private readonly InvoiceDetailCache _detailCache;
    private readonly VoucherWalletService _vouchers;
    private static readonly TimeSpan CacheTtl = TimeSpan.FromMinutes(15);

    public InvoiceService(InvoiceRepository repository, BusMemoryCache<InvoiceDTO> cache, InvoiceDetailCache detailCache, VoucherWalletService vouchers)
    {
        _repository = repository;
        _cache = cache;
        _detailCache = detailCache;
        _vouchers = vouchers;
    }

    public async Task<Invoice?> EnsureInvoiceForOrderAsync(int orderId)
    {
        var existing = await _repository.GetByOrderIdWithItemsAsync(orderId);
        if (existing is not null) return existing;

        var order = await _repository.GetOrderForInvoiceAsync(orderId);
        if (order is null || order.Status == "cancelled" ||
            !(order.Status is "processing" or "completed" || order.PaymentStatus == "paid"))
            return null;

        var now = DateTime.UtcNow;
        var orderContact = OrderDeliveryDetails.FromOrder(order);
        var invoice = new Invoice
        {
            OrderId = order.Id,
            EmployeeId = order.User?.EmployeeId,
            CustomerId = order.CustomerId,
            InvoiceNumber = DocumentNumber.Invoice(order.Id),
            InvoiceStatus = "issued",
            PaymentStatus = order.PaymentStatus,
            PaymentMethod = order.PaymentMethod,
            CustomerName = order.Customer?.FullName ?? "Khách lẻ",
            CustomerPhone = order.Customer?.Phone ?? orderContact.Phone,
            CustomerEmail = order.Customer?.Email,
            CustomerAddress = order.Customer?.Address ?? orderContact.Address,
            Subtotal = order.Subtotal,
            DiscountAmount = order.Discount,
            TotalAmount = order.TotalAmount,
            IssuedAt = now,
            UpdatedAt = now,
            Items = order.OrderItems.GroupBy(item => item.ProductId).Select(group =>
            {
                var first = group.First();
                var quantity = group.Sum(item => item.Quantity);
                var totalPrice = group.Sum(item => item.TotalPrice);
                return new InvoiceItem
                {
                    ProductId = group.Key,
                    ProductName = first.Product?.ProductName ?? "Sản phẩm",
                    Sku = first.Product?.Sku,
                    Quantity = quantity,
                    UnitPrice = quantity == 0 ? first.UnitPrice
                        : decimal.Round(totalPrice / quantity, 2, MidpointRounding.AwayFromZero),
                    TotalPrice = totalPrice
                };
            }).ToList()
        };

        try
        {
            var created = await _repository.AddAsync(invoice);
            _cache.AddOrUpdate(MapSummary(created, order), item => item.InvoiceId);
            _detailCache.Clear();
            return created;
        }
        catch (DbUpdateException)
        {
            var concurrentInvoice = await _repository.GetByOrderIdWithItemsAsync(orderId);
            if (concurrentInvoice is not null) return concurrentInvoice;
            throw;
        }
    }

    public async Task SyncOrderLifecycleAsync(int orderId)
    {
        await _vouchers.SyncOrderAsync(orderId);
        var order = await _repository.GetOrderStatusAsync(orderId);
        if (order is null) return;
        var invoice = await _repository.GetByOrderIdAsync(orderId);

        if (order.Status == "cancelled")
        {
            if (invoice is not null && invoice.InvoiceStatus != "refunded")
            {
                invoice.InvoiceStatus = "voided";
                invoice.UpdatedAt = DateTime.UtcNow;
                await _repository.SaveChangesAsync();
                _detailCache.Clear();
            }
            _cache.RemoveWhere(item => item.OrderId == orderId);
            return;
        }

        if (order.PaymentStatus == "refunded" || order.Status == "refunded")
        {
            if (invoice is not null)
            {
                invoice.InvoiceStatus = "refunded";
                invoice.PaymentStatus = "refunded";
                invoice.UpdatedAt = DateTime.UtcNow;
                await _repository.SaveChangesAsync();
                _detailCache.Clear();
            }
            _cache.RemoveWhere(item => item.OrderId == orderId);
            return;
        }

        if (order.Status is "processing" or "completed" || order.PaymentStatus == "paid")
            invoice = await EnsureInvoiceForOrderAsync(orderId);
        if (invoice is null) return;

        // The account that handles the order (confirm, deliver or complete) is credited with the sale in the
        // reports. A prepaid online order gets its invoice when the customer pays, before anyone at the store
        // has touched it, so the handler is filled in (or updated) here as the order moves on.
        if (order.Status is "processing" or "completed" && order.User?.EmployeeId is int handlerEmployeeId)
            invoice.EmployeeId = handlerEmployeeId;

        invoice.PaymentStatus = order.PaymentStatus;
        invoice.PaymentMethod = order.PaymentMethod;
        if (order.PaymentStatus == "paid") invoice.InvoiceStatus = "paid";
        else if (invoice.InvoiceStatus == "paid") invoice.InvoiceStatus = "issued";
        invoice.UpdatedAt = DateTime.UtcNow;
        await _repository.SaveChangesAsync();
        _cache.AddOrUpdate(MapSummary(invoice, order), item => item.InvoiceId);
        _detailCache.Clear();
    }

    public async Task<PagedResult<InvoiceDTO>> GetInvoicesAsync(
        int page, int pageSize, DateTime? from, DateTime? to,
        string? paymentStatus, string? customerSearch = null)
    {
        page = Math.Max(1, page);
        pageSize = Math.Clamp(pageSize, 1, 100);
        var (items, _) = await _cache.GetOrCreateAsync(
            () => _repository.GetCompletedInvoiceDtosAsync(), CacheTtl);

        IEnumerable<InvoiceDTO> filtered = items.Where(item => item.OrderStatus == "completed");
        if (from.HasValue) filtered = filtered.Where(i => i.IssuedAt >= from.Value);
        if (to.HasValue) filtered = filtered.Where(i => i.IssuedAt < to.Value.Date.AddDays(1));
        if (!string.IsNullOrWhiteSpace(paymentStatus))
            filtered = filtered.Where(i => string.Equals(i.PaymentStatus, paymentStatus, StringComparison.OrdinalIgnoreCase));
        if (!string.IsNullOrWhiteSpace(customerSearch))
        {
            var keyword = customerSearch.Trim();
            filtered = filtered.Where(i =>
                (i.CustomerName?.Contains(keyword, StringComparison.OrdinalIgnoreCase) ?? false) ||
                (i.CustomerPhone?.Contains(keyword, StringComparison.OrdinalIgnoreCase) ?? false) ||
                (i.CustomerEmail?.Contains(keyword, StringComparison.OrdinalIgnoreCase) ?? false) ||
                // Staff also look an invoice up by its number (HD-...) or by the order it belongs to (DH-...).
                (i.InvoiceNumber?.Contains(keyword, StringComparison.OrdinalIgnoreCase) ?? false) ||
                (i.OrderNumber?.Contains(keyword, StringComparison.OrdinalIgnoreCase) ?? false));
        }

        var ordered = filtered.OrderByDescending(i => i.IssuedAt).ToList();
        var total = ordered.Count;
        return new PagedResult<InvoiceDTO>
        {
            Items = ordered.Skip((page - 1) * pageSize).Take(pageSize).ToList(),
            TotalItems = total,
            PageNumber = page,
            PageSize = pageSize,
            TotalPages = (int)Math.Ceiling(total / (double)pageSize)
        };
    }

    public async Task<InvoiceDTO?> GetInvoiceAsync(int orderId)
    {
        if (orderId <= 0) return null;
        var invoice = await _repository.GetDetailByOrderIdAsync(orderId);
        return invoice is null ? null : MapDetail(invoice);
    }

    public Task<InvoiceDTO?> GetInvoiceByIdAsync(int invoiceId)
    {
        if (invoiceId <= 0) return Task.FromResult<InvoiceDTO?>(null);
        return _detailCache.GetOrCreateAsync(invoiceId, async () =>
        {
            var invoice = await _repository.GetDetailByIdAsync(invoiceId);
            return invoice is null ? null : MapDetail(invoice);
        });
    }

    private static InvoiceDTO MapDetail(Invoice invoice)
    {
        var delivery = invoice.Order is null ? null : OrderDeliveryDetails.FromOrder(invoice.Order);
        return new InvoiceDTO
        {
            InvoiceId = invoice.Id,
            EmployeeId = invoice.EmployeeId,
            CustomerId = invoice.CustomerId,
            OrderId = invoice.OrderId,
            InvoiceNumber = invoice.InvoiceNumber,
            OrderNumber = invoice.Order?.OrderNumber ?? "",
            OrderStatus = invoice.Order?.Status ?? "",
            InvoiceStatus = invoice.InvoiceStatus,
            IssuedAt = invoice.IssuedAt,
            PaymentStatus = invoice.PaymentStatus,
            PaymentMethod = invoice.PaymentMethod,
            CreatedByName = invoice.Order?.User?.FullName ?? invoice.Employee?.FullName ?? "Hệ thống",
            Subtotal = invoice.Subtotal,
            Discount = invoice.DiscountAmount,
            TaxAmount = invoice.TaxAmount,
            FeeAmount = invoice.ShippingFee,
            TotalAmount = invoice.TotalAmount,
            CustomerName = invoice.CustomerName,
            CustomerPhone = invoice.CustomerPhone ?? delivery?.Phone,
            CustomerEmail = invoice.CustomerEmail,
            CustomerAddress = invoice.CustomerAddress ?? delivery?.Address,
            RecipientName = delivery?.Name,
            RecipientPhone = delivery?.Phone,
            ShippingAddress = delivery?.Address,
            Items = invoice.Items.OrderBy(x => x.Id).Select(x => new InvoiceItemDTO
            {
                ProductName = x.ProductName,
                Sku = x.Sku,
                Quantity = x.Quantity,
                UnitPrice = x.UnitPrice,
                TotalPrice = x.TotalPrice
            }).ToList()
        };
    }

    private static InvoiceDTO MapSummary(Invoice invoice, Order order) => new()
    {
        InvoiceId = invoice.Id,
        EmployeeId = invoice.EmployeeId,
        CustomerId = invoice.CustomerId,
        OrderId = invoice.OrderId,
        InvoiceNumber = invoice.InvoiceNumber,
        OrderNumber = order.OrderNumber,
        OrderStatus = order.Status,
        InvoiceStatus = invoice.InvoiceStatus,
        IssuedAt = invoice.IssuedAt,
        PaymentStatus = invoice.PaymentStatus,
        PaymentMethod = invoice.PaymentMethod,
        CreatedByName = order.User?.FullName ?? invoice.Employee?.FullName ?? "Hệ thống",
        Subtotal = invoice.Subtotal,
        Discount = invoice.DiscountAmount,
        TaxAmount = invoice.TaxAmount,
        FeeAmount = invoice.ShippingFee,
        TotalAmount = invoice.TotalAmount,
        CustomerName = invoice.CustomerName,
        CustomerPhone = invoice.CustomerPhone,
        CustomerEmail = invoice.CustomerEmail
    };
}
