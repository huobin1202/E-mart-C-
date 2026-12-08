using System.Text.RegularExpressions;

namespace backend.Helpers;

/// <summary>
/// Chooses the image shown for a product:
/// 1. an image the shop uploaded (not a placeholder),
/// 2. otherwise the real product photo in wwwroot/assets/images/products/catalog/{sku}.{jpg|png|webp|gif}
///    (see scripts/data/product-content.json for the source of each photo),
/// 3. otherwise the old illustration fallback.
/// Read-only: it never changes the stored image_url.
/// </summary>
public static class ProductImageCatalog
{
    private const string CatalogPublicFolder = "/assets/images/products/catalog/";
    private static readonly string[] CatalogExtensions = [".jpg", ".png", ".webp", ".gif"];
    private static readonly Regex CatalogSku = new(@"^\d{13}$", RegexOptions.Compiled);
    private static readonly Lazy<IReadOnlyDictionary<string, string>> CatalogPhotos = new(LoadCatalog);

    public static string? Resolve(int productId, string? sku, string? imageUrl)
    {
        if (!string.IsNullOrWhiteSpace(imageUrl) && !IsPlaceholder(imageUrl)) return imageUrl;
        var key = sku?.Trim();
        if (key != null && CatalogSku.IsMatch(key) && CatalogPhotos.Value.TryGetValue(key, out var photo)) return photo;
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

    /// <summary>SKU → public URL of the photos present on disk (read once; restart the backend after adding files).</summary>
    private static IReadOnlyDictionary<string, string> LoadCatalog()
    {
        var folder = Path.Combine(Directory.GetCurrentDirectory(), "wwwroot", "assets", "images", "products", "catalog");
        var photos = new Dictionary<string, string>(StringComparer.Ordinal);
        if (!Directory.Exists(folder)) return photos;
        foreach (var file in Directory.EnumerateFiles(folder))
        {
            var extension = Path.GetExtension(file).ToLowerInvariant();
            var name = Path.GetFileNameWithoutExtension(file);
            if (!CatalogExtensions.Contains(extension) || !CatalogSku.IsMatch(name)) continue;
            photos.TryAdd(name, CatalogPublicFolder + Path.GetFileName(file));
        }
        return photos;
    }
}
