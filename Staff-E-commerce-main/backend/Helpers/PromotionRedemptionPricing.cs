using backend.Models;

namespace backend.Helpers;

public static class PromotionRedemptionPricing
{
    public static (decimal? Amount, bool Estimated) Resolve(PromotionRedemption redemption)
    {
        if (redemption.DiscountAmount.HasValue) return (redemption.DiscountAmount, false);
        var order = redemption.Order;
        var promotion = redemption.Promotion;
        if (order == null || promotion == null) return (null, false);
        if (promotion.Type is "voucher" or "event" && order.PromotionId == redemption.PromotionId)
            return (Math.Max(0, order.Discount - order.PointsUsed * 1000m), false);

        // Legacy product redemptions have only the discounted unit price. Invert an uncapped
        // percentage where possible, and label the result as estimated: campaign links/rates
        // may have changed since checkout. Never substitute today's product selling price.
        if (promotion.Type != "product" || promotion.DiscountType != "percent" ||
            promotion.Value <= 0 || promotion.Value >= 100 || promotion.MaxDiscount.HasValue)
            return (null, false);
        var ids = promotion.ProductDetails?.Select(link => link.ProductId).ToHashSet();
        var lines = order.OrderItems.Where(line => ids?.Contains(line.ProductId) == true).ToList();
        if (lines.Count == 0) return (null, false);
        decimal total = 0;
        foreach (var line in lines)
        {
            var original = SalePricing.Price(line.UnitPrice / (1 - promotion.Value / 100m));
            if (original - SalePricing.Discount(promotion, original) != line.UnitPrice)
                return (null, false);
            total += (original - line.UnitPrice) * line.Quantity;
        }
        return (total, true);
    }
}
