using Microsoft.EntityFrameworkCore;

namespace backend.Data;

public static class CustomerCartSchemaMigration
{
    public static Task MigrateAsync(AppDbContext db) => db.Database.ExecuteSqlRawAsync("""
        IF OBJECT_ID('customer_carts', 'U') IS NULL
            CREATE TABLE customer_carts (
                customer_id int NOT NULL PRIMARY KEY REFERENCES customers(id),
                items nvarchar(max) NOT NULL,
                updated_at datetime2 NOT NULL
            );
        """);
}
