using System.Text.RegularExpressions;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;

namespace backend.Data;

public static class DemoDataInitializer
{
    private const string DemoFlagOn = "EXEC sys.sp_set_session_context @key=N'emart_seed_demo', @value=1;";
    private const string DemoFlagOff = "EXEC sys.sp_set_session_context @key=N'emart_seed_demo', @value=NULL;";

    public static bool IsEnabled(IHostEnvironment environment, IConfiguration configuration) =>
        environment.IsDevelopment() && configuration.GetValue("DemoData:AutoSeed", true);

    public static async Task SeedEmptyDatabaseAsync(IServiceProvider services, ILogger logger)
    {
        var connectionString = GetConnectionString(services);
        await DatabaseSchemaInitializer.EnsureDatabaseExistsAsync(connectionString);
        await using var connection = await OpenAsync(connectionString, logger);
        if (!await IsEmptyAsync(connection)) return;

        logger.LogInformation("Database trống: nạp dữ liệu mẫu ban đầu (tài khoản admin / admin123).");
        await ExecuteAsync(connection, DemoFlagOn);
        try
        {
            await RunBatchesAsync(connection, await DatabaseSchemaInitializer.ReadApplicationSectionAsync());
        }
        catch
        {
            await ExecuteAsync(connection, "IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;");
            throw;
        }
        finally
        {
            await ExecuteAsync(connection, DemoFlagOff);
        }
    }

    public static async Task RepairAndSeedStatisticsAsync(IServiceProvider services, ILogger logger)
    {
        await using var connection = await OpenAsync(GetConnectionString(services), logger);
        foreach (var resource in new[] { "backend.Data.demo-data-repair.sql", "backend.Data.seed-statistics.sql" })
        {
            try
            {
                await RunBatchesAsync(connection, await ReadResourceAsync(resource));
            }
            catch
            {
                await ExecuteAsync(connection, "IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;");
                throw;
            }
        }
    }

    private static string GetConnectionString(IServiceProvider services)
    {
        using var scope = services.CreateScope();
        return scope.ServiceProvider.GetRequiredService<AppDbContext>().Database.GetConnectionString()
            ?? throw new InvalidOperationException("DefaultConnection is missing.");
    }

    private static async Task<SqlConnection> OpenAsync(string connectionString, ILogger logger)
    {
        var builder = new SqlConnectionStringBuilder(connectionString) { MultipleActiveResultSets = false };
        var connection = new SqlConnection(builder.ConnectionString);
        connection.InfoMessage += (_, e) =>
        {
            if (!e.Message.StartsWith("Changed database context", StringComparison.Ordinal))
                logger.LogInformation("Dữ liệu mẫu: {Message}", e.Message);
        };
        await connection.OpenAsync();
        return connection;
    }

    private static async Task<bool> IsEmptyAsync(SqlConnection connection)
    {
        await using var command = connection.CreateCommand();
        command.CommandText = """
            SELECT CASE WHEN EXISTS (
                SELECT 1 FROM sys.tables t
                JOIN sys.partitions p ON p.object_id = t.object_id AND p.index_id IN (0, 1)
                WHERE SCHEMA_NAME(t.schema_id) = N'dbo'
                  AND t.name IN (N'users', N'products', N'orders', N'categories', N'suppliers', N'customers', N'units', N'promotions')
                  AND p.rows > 0) THEN 0 ELSE 1 END;
            """;
        return Convert.ToInt32(await command.ExecuteScalarAsync()) == 1;
    }

    private static async Task<string> ReadResourceAsync(string name)
    {
        await using var resource = typeof(DemoDataInitializer).Assembly.GetManifestResourceStream(name)
            ?? throw new InvalidOperationException($"Embedded script {name} is missing.");
        using var reader = new StreamReader(resource);
        return await reader.ReadToEndAsync();
    }

    private static async Task RunBatchesAsync(SqlConnection connection, string script)
    {
        foreach (var batch in Regex.Split(script, @"(?im)^\s*GO\s*;?\s*$"))
        {
            if (string.IsNullOrWhiteSpace(batch)) continue;
            await ExecuteAsync(connection, batch, 600);
        }
    }

    private static async Task ExecuteAsync(SqlConnection connection, string sql, int timeoutSeconds = 30)
    {
        await using var command = connection.CreateCommand();
        command.CommandText = sql;
        command.CommandTimeout = timeoutSeconds;
        await command.ExecuteNonQueryAsync();
    }
}
