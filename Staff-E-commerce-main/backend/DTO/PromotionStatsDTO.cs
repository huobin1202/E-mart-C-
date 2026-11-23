namespace backend.DTO
{
    public class PromotionStatsDTO
    {
        public int Id { get; set; }
        public string Code { get; set; } = string.Empty;
        public int TotalRedemptions { get; set; }
        public decimal TotalDiscountAmount { get; set; }
        public bool HasEstimatedDiscounts { get; set; }
        public int MissingDiscountCount { get; set; }
        public int UniqueCustomers { get; set; }
        public decimal AverageOrderValue { get; set; }
    }
}
