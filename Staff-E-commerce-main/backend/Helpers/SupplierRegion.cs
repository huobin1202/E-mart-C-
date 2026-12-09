namespace backend.Helpers;

public static class SupplierRegion
{
    public const string North = "Bắc";
    public const string Central = "Trung";
    public const string South = "Nam";
    public static readonly string[] All = [North, Central, South];

    public const string Unclassified = "none";

    public static string? Normalize(string? value)
    {
        if (string.IsNullOrWhiteSpace(value)) return null;
        var trimmed = value.Trim();
        foreach (var region in All)
            if (string.Equals(region, trimmed, StringComparison.OrdinalIgnoreCase)) return region;
        throw new ArgumentException("Miền chỉ chấp nhận Bắc, Trung hoặc Nam.");
    }

    public static string Require(string? value) =>
        Normalize(value) ?? throw new ArgumentException("Vui lòng chọn miền cho nhà cung cấp (Bắc, Trung hoặc Nam).");
}
