using System;
using System.Linq;
using backend.Models;
using backend.DTO;
using backend.Repository;
using backend.Helpers;

namespace backend.Services
{
    public class InventoryService
    {
        private readonly InventoryRepository _inventoryRepo;
        private readonly IHttpContextAccessor _httpContextAccessor;
        private readonly BusMemoryCache<Product> _inventoryCache;
        private readonly BusMemoryCache<InventoryAdjustmentDTO> _adjustmentCache;
        private readonly RealtimeNotificationService _realtime;

        public InventoryService(
            InventoryRepository inventoryRepo,
            IHttpContextAccessor httpContextAccessor,
            BusMemoryCache<Product> inventoryCache,
            BusMemoryCache<InventoryAdjustmentDTO> adjustmentCache,
            RealtimeNotificationService realtime)
        {
            _inventoryRepo = inventoryRepo;
            _httpContextAccessor = httpContextAccessor;
            _inventoryCache = inventoryCache;
            _adjustmentCache = adjustmentCache;
            _realtime = realtime;
        }

        #region Helpers

        private int? TryGetCurrentUserId()
        {
            try
            {
                var context = _httpContextAccessor.HttpContext;
                if (context?.User?.Identity?.IsAuthenticated == true)
                {
                    var claim = context.User.FindFirst("uid")
                                ?? context.User.FindFirst("userId")
                                ?? context.User.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier);
                    if (claim != null && int.TryParse(claim.Value, out int id))
                        return id;
                }
            }
            catch { }
            return null;
        }

        #endregion

        #region Tra cứu tồn kho

        public async Task<bool> ReduceInventoryAsync(List<ReduceInventoryDto> items)
        {
            if (items == null || items.Count == 0)
                throw new ArgumentException("Danh sách sản phẩm không được để trống.");

            var requestedQuantities = items
                .GroupBy(item => item.ProductId)
                .Select(group => new { ProductId = group.Key, Quantity = group.Sum(item => item.Quantity) })
                .ToList();

            if (requestedQuantities.Any(item => item.ProductId <= 0 || item.Quantity <= 0))
                throw new ArgumentException("Sản phẩm và số lượng phải hợp lệ.");

            await _inventoryRepo.ReduceInventoryAsync(
                requestedQuantities.Select(item => (item.ProductId, item.Quantity)).ToList());
            foreach (var requested in requestedQuantities)
            {
                _inventoryCache.UpdateWhere(
                    product => product.Id == requested.ProductId,
                    product =>
                    {
                        product.StockQuantity -= requested.Quantity;
                        product.UpdatedAt = DateTime.UtcNow;
                        return product;
                    });
            }
            await _realtime.BroadcastStock("StockUpdated", new
            {
                productIds = requestedQuantities.Select(item => item.ProductId).ToArray(),
                source = "inventory-reduction",
                changedAt = DateTime.UtcNow
            });
            return true;
        }

        public async Task<PaginationResult<InventoryListDTO>> GetPaginatedInventoryAsync(
            int page = 1,
            int pageSize = 10,
            string? search = null,
            string? sortBy = "",
            string? stockStatus = null)
        {
            var liveInventory = await _inventoryRepo.GetAllForCacheAsync();
            IEnumerable<Product> filtered = liveInventory;

            if (!string.IsNullOrWhiteSpace(search))
            {
                var keyword = search.Trim();
                filtered = filtered.Where(i =>
                    i.ProductName.Contains(keyword, StringComparison.OrdinalIgnoreCase) ||
                    (i.Sku?.Contains(keyword, StringComparison.OrdinalIgnoreCase) ?? false));
            }

            filtered = (sortBy ?? "id").ToLowerInvariant() switch
            {
                "quantity_asc" => filtered.OrderBy(i => i.StockQuantity),
                "quantity_desc" => filtered.OrderByDescending(i => i.StockQuantity),
                "product_name_asc" => filtered.OrderBy(i => i.ProductName),
                "product_name_desc" => filtered.OrderByDescending(i => i.ProductName),
                "price_asc" => filtered.OrderBy(i => i.Price),
                "price_desc" => filtered.OrderByDescending(i => i.Price),
                "updated_at_asc" => filtered.OrderBy(i => i.UpdatedAt),
                "updated_at_desc" => filtered.OrderByDescending(i => i.UpdatedAt),
                "id_desc" => filtered.OrderByDescending(i => i.Id),
                _ => filtered.OrderBy(i => i.Id)
            };

            if (!string.IsNullOrWhiteSpace(stockStatus))
            {
                filtered = (stockStatus ?? "").ToLowerInvariant() switch
                {
                    "out_of_stock" => filtered.Where(i => i.StockQuantity == 0),
                    "low_stock" => filtered.Where(i => i.StockQuantity > 0 && i.StockQuantity < 10),
                    "in_stock" => filtered.Where(i => i.StockQuantity >= 10),
                    _ => filtered
                };
            }

            var allItems = filtered.ToList();
            var totalItems = allItems.Count;
            var totalPages = (int)Math.Ceiling((double)totalItems / pageSize);
            var items = allItems.Skip((page - 1) * pageSize).Take(pageSize).ToList();
            var result = new PaginationResult<Product>
            {
                Items = items,
                TotalItems = totalItems,
                CurrentPage = page,
                PageSize = pageSize,
                TotalPages = totalPages,
                HasPrevious = page > 1,
                HasNext = page < totalPages
            };

            var dtoItems = result.Items.Select(i => new InventoryListDTO
            {
                Id = i.Id,
                ProductId = i.Id,
                ProductName = i.ProductName,
                Sku = i.Sku,
                ImageUrl = i.ImageUrl,
                Quantity = i.StockQuantity,
                LastCheckedAt = null,
                UpdatedAt = i.UpdatedAt,
                CategoryName = i.Category?.Name,
                Price = i.Price,
                Unit = i.Unit?.Name ?? i.Unit?.Code ?? "—"
            }).ToList();

            return new PaginationResult<InventoryListDTO>
            {
                Items = dtoItems,
                TotalItems = result.TotalItems,
                CurrentPage = result.CurrentPage,
                PageSize = result.PageSize,
                TotalPages = result.TotalPages,
                HasPrevious = result.HasPrevious,
                HasNext = result.HasNext
            };
        }

        #endregion

        #region Điều chỉnh tồn kho & Lịch sử

        public async Task<InventoryListDTO> AdjustInventoryAsync(AdjustInventoryDTO dto)
        {
            if (dto.NewQuantity < 0)
                throw new InvalidOperationException("Số lượng không được âm.");
            var reason = dto.Reason?.Trim();
            if (string.IsNullOrWhiteSpace(reason))
                throw new InvalidOperationException("Vui lòng nhập lý do điều chỉnh tồn kho (ví dụ: kiểm kê, hàng hỏng).");
            if (reason.Length > 200)
                throw new InvalidOperationException("Lý do tối đa 200 ký tự.");

            var adjusted = await _inventoryRepo.AdjustStockAsync(dto.InventoryId, dto.NewQuantity, reason, TryGetCurrentUserId())
                ?? throw new ArgumentException($"Không tìm thấy sản phẩm với ID {dto.InventoryId}");
            var product = adjusted.Product;
            _inventoryCache.Clear();
            _adjustmentCache.Clear();
            await _realtime.BroadcastStock("StockUpdated", new
            {
                productIds = new[] { product.Id },
                source = "inventory-adjustment",
                changedAt = DateTime.UtcNow
            });

            return new InventoryListDTO
            {
                Id = product.Id,
                ProductId = product.Id,
                ProductName = product.ProductName,
                Sku = product.Sku,
                ImageUrl = product.ImageUrl,
                Quantity = product.StockQuantity,
                LastCheckedAt = null,
                UpdatedAt = product.UpdatedAt,
                CategoryName = product.Category?.Name,
                Price = product.Price,
                Unit = product.Unit?.Name ?? product.Unit?.Code ?? "—"
            };
        }

        public async Task<PaginationResult<InventoryAdjustmentDTO>> GetAdjustmentHistoryAsync(
            int page = 1,
            int pageSize = 20,
            int? productId = null,
            string? search = null,
            DateTime? fromDate = null,
            DateTime? toDate = null)
        {
            if (page < 1) page = 1;
            if (pageSize < 1 || pageSize > 100) pageSize = 20;

            var cached = await _adjustmentCache.GetOrCreateAsync(
                () => _inventoryRepo.GetAdjustmentHistoryAsync(),
                TimeSpan.FromMinutes(15));
            IEnumerable<InventoryAdjustmentDTO> query = cached.Items;

            // Filter whole calendar days in Vietnam before counting and paginating.
            if (fromDate.HasValue)
                query = query.Where(a => DateTimeHelper.ToVietnamTime(a.CreatedAt).Date >= fromDate.Value.Date);
            if (toDate.HasValue)
                query = query.Where(a => DateTimeHelper.ToVietnamTime(a.CreatedAt).Date <= toDate.Value.Date);

            if (productId.HasValue)
                query = query.Where(a => a.ProductId == productId.Value);

            if (!string.IsNullOrWhiteSpace(search))
            {
                var s = search.Trim();
                query = query.Where(a =>
                    a.ProductName.Contains(s, StringComparison.OrdinalIgnoreCase) ||
                    (a.Sku != null && a.Sku.Contains(s, StringComparison.OrdinalIgnoreCase)) ||
                    (a.Reason != null && a.Reason.Contains(s, StringComparison.OrdinalIgnoreCase)) ||
                    (a.UserName != null && a.UserName.Contains(s, StringComparison.OrdinalIgnoreCase)));
            }

            var ordered = query.OrderByDescending(a => a.CreatedAt).ThenByDescending(a => a.Id).ToList();
            var totalItems = ordered.Count;
            var totalPages = (int)Math.Ceiling((double)totalItems / pageSize);

            var items = ordered
                .Skip((page - 1) * pageSize)
                .Take(pageSize)
                .ToList();

            return new PaginationResult<InventoryAdjustmentDTO>
            {
                Items = items,
                TotalItems = totalItems,
                CurrentPage = page,
                PageSize = pageSize,
                TotalPages = totalPages,
                HasPrevious = page > 1,
                HasNext = page < totalPages
            };
        }

        #endregion

        #region Thống kê tồn kho

        public async Task<InventoryStatsDTO> GetInventoryStatsAsync()
        {
            var items = await _inventoryRepo.GetAllForCacheAsync();

            return new InventoryStatsDTO
            {
                Total = items.Count,
                OutOfStock = items.Count(item => item.StockQuantity == 0),
                LowStock = items.Count(item => item.StockQuantity > 0 && item.StockQuantity < 10),
                InStock = items.Count(item => item.StockQuantity >= 10)
            };
        }
        #endregion
    }
}
