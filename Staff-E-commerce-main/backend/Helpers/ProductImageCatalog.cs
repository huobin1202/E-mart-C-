namespace backend.Helpers;

/// <summary>Resolves a catalog illustration when a product has no uploaded image.</summary>
public static class ProductImageCatalog
{
    public static string? Resolve(int productId, string? imageUrl)
    {
        if (!string.IsNullOrWhiteSpace(imageUrl) && !IsPlaceholder(imageUrl)) return imageUrl;
        if (productId == 1) return "/assets/images/products/drink-lineup.jpg";
        return productId is >= 1 and <= 80
            ? $"/assets/images/products/product-{productId}.svg"
            : null;
    }

    private static bool IsPlaceholder(string imageUrl)
    {
        var path = imageUrl.Split('?')[0].ToLowerInvariant();
        return path.Contains("default.jpg") || path.Contains("temp-") ||
               path.Contains("product-81") || path.Contains("product-82") || path.Contains("product-83");
    }
}
