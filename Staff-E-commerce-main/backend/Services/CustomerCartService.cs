using System.Text.Json;
using backend.Data;
using Microsoft.EntityFrameworkCore;

namespace backend.Services;

public sealed record CustomerCartLine(int ProductId, int Quantity);

/// <summary>Saved storefront cart of a signed-in customer. Prices are never stored: the app reprices from the catalogue.</summary>
public sealed class CustomerCartService(AppDbContext db)
{
    private const int MaxLines = 200;
    private const int MaxQuantity = 1000;

    public async Task<List<CustomerCartLine>> GetAsync(int customerId)
    {
        var json = await db.Database
            .SqlQuery<string>($"SELECT items AS Value FROM customer_carts WHERE customer_id = {customerId}")
            .FirstOrDefaultAsync();
        if (string.IsNullOrEmpty(json)) return [];
        try { return Normalize(JsonSerializer.Deserialize<List<CustomerCartLine>>(json, JsonSerializerOptions.Web) ?? []); }
        catch (JsonException) { return []; }
    }

    public async Task<List<CustomerCartLine>> SaveAsync(int customerId, IEnumerable<CustomerCartLine>? lines)
    {
        var items = Normalize(lines ?? []);
        var json = JsonSerializer.Serialize(items, JsonSerializerOptions.Web);
        var now = DateTime.UtcNow;
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            MERGE customer_carts WITH (HOLDLOCK) AS target
            USING (SELECT {customerId} AS customer_id) AS source ON target.customer_id = source.customer_id
            WHEN MATCHED THEN UPDATE SET items = {json}, updated_at = {now}
            WHEN NOT MATCHED THEN INSERT (customer_id, items, updated_at) VALUES ({customerId}, {json}, {now});
            """);
        return items;
    }

    private static List<CustomerCartLine> Normalize(IEnumerable<CustomerCartLine> lines) => lines
        .Where(line => line.ProductId > 0 && line.Quantity > 0)
        .GroupBy(line => line.ProductId)
        .Select(group => new CustomerCartLine(group.Key, Math.Min(MaxQuantity, group.Sum(line => line.Quantity))))
        .Take(MaxLines)
        .ToList();
}
