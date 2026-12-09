using Microsoft.EntityFrameworkCore;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.IdentityModel.Tokens;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Authorization;
using backend.Data;
using backend.Repository;
using backend.Services;
using backend.Security;

using backend.Middlewares;
using backend.Hubs;
using Microsoft.Extensions.FileProviders;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.DataProtection;

var builder = WebApplication.CreateBuilder(args);

builder.Logging.ClearProviders();
builder.Logging.AddConsole();
builder.Logging.AddDebug();

var dataProtectionKeysPath = Path.Combine(builder.Environment.ContentRootPath, ".aspnet-keys");
Directory.CreateDirectory(dataProtectionKeysPath);
builder.Services.AddDataProtection()
    .PersistKeysToFileSystem(new DirectoryInfo(dataProtectionKeysPath));

builder.Services.AddScoped<PermissionFilter>();
builder.Services.AddScoped<ActorPermissionService>();
builder.Services.AddScoped<PaymentSimulator>();
builder.Services.AddSingleton<LoginThrottle>();
builder.Services.AddScoped<AccountMutationFilter>();
builder.Services.AddScoped<ReadCacheInvalidationFilter>();
builder.Services.AddScoped<ReadCacheInvalidationService>();
builder.Services.AddControllers(options =>
    {
        options.Filters.AddService<PermissionFilter>();
        options.Filters.AddService<AccountMutationFilter>();
        options.Filters.AddService<ReadCacheInvalidationFilter>();
        options.Filters.Add<AuditIdentityFilter>();
    })
    .AddJsonOptions(options =>
    {
        options.JsonSerializerOptions.ReferenceHandler = ReferenceHandler.IgnoreCycles;
        options.JsonSerializerOptions.PropertyNamingPolicy = JsonNamingPolicy.CamelCase;
        options.JsonSerializerOptions.DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull;
        options.JsonSerializerOptions.Converters.Add(new backend.Helpers.UtcDateTimeJsonConverter());

    });

builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen();
builder.Services.AddSignalR().AddJsonProtocol(options =>
    options.PayloadSerializerOptions.Converters.Add(new backend.Helpers.UtcDateTimeJsonConverter()));
builder.Services.AddAuthorization(options =>
{
    options.FallbackPolicy = new AuthorizationPolicyBuilder()
        .RequireAuthenticatedUser()
        .Build();
});

var connectionString = builder.Configuration.GetConnectionString("DefaultConnection");
builder.Services.AddDbContext<AppDbContext>(options =>
    options.UseSqlServer(connectionString)
);
builder.Services.AddScoped<ProductRepository>();
builder.Services.AddScoped<OrderRepository>();
builder.Services.AddScoped<UserRepository>();
builder.Services.AddScoped<CustomerRepository>();
builder.Services.AddScoped<ActivityLogRepository>();
builder.Services.AddScoped<PromotionRepository>();
builder.Services.AddScoped<StatisticsRepository>();
builder.Services.AddScoped<OrderItemRepository>();
builder.Services.AddScoped<InventoryRepository>();
builder.Services.AddScoped<PaymentRepository>();
builder.Services.AddScoped<CategoryRepository>();
builder.Services.AddScoped<SupplierRepository>();
builder.Services.AddScoped<ReportsRepository>();
builder.Services.AddScoped<RevenueAnalyticsRepository>();
builder.Services.AddScoped<UnitRepository>();
builder.Services.AddScoped<PurchaseOrderRepository>();
builder.Services.AddScoped<EmployeeRepository>();
builder.Services.AddScoped<RoleRepository>();
builder.Services.AddScoped<InvoiceRepository>();
builder.Services.AddScoped<PosCheckoutRepository>();
builder.Services.AddScoped<StorefrontRepository>();
builder.Services.AddScoped<ImportRepository>();

builder.Services.AddHttpContextAccessor();

builder.Services.AddScoped<ProductService>();
builder.Services.AddScoped<OrderService>();
builder.Services.AddScoped<InvoiceService>();
builder.Services.AddSingleton<InvoiceDetailCache>();
builder.Services.AddScoped<PosCheckoutService>();
builder.Services.AddScoped<StorefrontService>();
builder.Services.AddScoped<StorefrontAccountService>();
builder.Services.AddScoped<CustomerCartService>();
builder.Services.AddScoped<StorefrontCheckoutService>();
builder.Services.AddSingleton<GuestCheckoutAccess>();
builder.Services.AddScoped<BankTransferService>();
builder.Services.AddScoped<RealtimeNotificationService>();
builder.Services.AddScoped<ActivityLogService>();
builder.Services.AddScoped<IActivityLogWriter>(services => services.GetRequiredService<ActivityLogService>());
builder.Services.AddScoped<CustomerService>();
builder.Services.AddScoped<CategoryService>();
builder.Services.AddSingleton(typeof(BusMemoryCache<>));
builder.Services.AddScoped<UserService>();
builder.Services.AddScoped<AuthService>();
builder.Services.AddScoped<PromotionService>();
builder.Services.AddScoped<VoucherWalletService>();
builder.Services.AddScoped<StatisticsService>();
builder.Services.AddScoped<OrderItemService>();
builder.Services.AddScoped<InventoryService>();
builder.Services.AddScoped<PaymentService>();
builder.Services.AddScoped<ImportService>();
builder.Services.AddScoped<SupplierService>();
builder.Services.AddScoped<ReportsService>();
builder.Services.AddScoped<RevenueAnalyticsService>();
builder.Services.AddScoped<InvoiceStatisticsService>();
builder.Services.AddScoped<JwtService>();
builder.Services.AddScoped<UnitService>();
builder.Services.AddScoped<PurchaseOrderService>();
builder.Services.AddScoped<EmployeeService>();
builder.Services.AddScoped<RoleService>();

builder.Services.AddHttpClient();

builder.Services.Configure<FormOptions>(options =>
{
    options.MultipartBodyLengthLimit = 10485760;
});

var key = JwtKeyStore.Resolve(builder.Configuration, builder.Environment.ContentRootPath);
builder.Configuration["Jwt:Key"] = key;
builder.Services.AddAuthentication(options =>
{
    options.DefaultAuthenticateScheme = JwtBearerDefaults.AuthenticationScheme;
    options.DefaultChallengeScheme = JwtBearerDefaults.AuthenticationScheme;
})
.AddJwtBearer(options =>
{
    options.RequireHttpsMetadata = false;
    options.SaveToken = true;
    options.Events = new JwtBearerEvents
    {
        OnTokenValidated = SessionValidator.ValidateAsync,
        OnChallenge = SessionValidator.ChallengeAsync,
        OnMessageReceived = context =>
        {
            var accessToken = context.Request.Query["access_token"];
            if (!string.IsNullOrEmpty(accessToken) && context.HttpContext.Request.Path.StartsWithSegments("/hub/notifications"))
                context.Token = accessToken;
            return Task.CompletedTask;
        }
    };
    options.TokenValidationParameters = new TokenValidationParameters
    {
        RequireExpirationTime = false,
        ValidateLifetime = true,
        ValidateIssuer = true,
        ValidateAudience = true,
        ValidIssuer = builder.Configuration["Jwt:Issuer"],
        ValidAudience = builder.Configuration["Jwt:Audience"],
        IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(key))
    };
});

var allowedOrigins = builder.Configuration.GetSection("Cors:AllowedOrigins").Get<string[]>()?
    .Where(origin => !string.IsNullOrWhiteSpace(origin))
    .Select(origin => origin.Trim().TrimEnd('/'))
    .ToHashSet(StringComparer.OrdinalIgnoreCase) ?? new HashSet<string>(StringComparer.OrdinalIgnoreCase);

static bool IsLocalOrLanOrigin(string origin)
{
    if (!Uri.TryCreate(origin, UriKind.Absolute, out var uri) || (uri.Scheme != "http" && uri.Scheme != "https"))
        return false;
    if (uri.IsLoopback) return true;
    if (!System.Net.IPAddress.TryParse(uri.Host, out var ip) ||
        ip.AddressFamily != System.Net.Sockets.AddressFamily.InterNetwork) return false;
    var b = ip.GetAddressBytes();
    return b[0] == 10 || (b[0] == 172 && b[1] >= 16 && b[1] <= 31) || (b[0] == 192 && b[1] == 168);
}

builder.Services.AddCors(options =>
{
    options.AddPolicy("AllowReact", policy =>
    {
        policy.SetIsOriginAllowed(origin => allowedOrigins.Count > 0
                ? allowedOrigins.Contains(origin.TrimEnd('/'))
                : IsLocalOrLanOrigin(origin))
            .AllowAnyHeader()
            .AllowAnyMethod()
            .AllowCredentials();
    });
});

var app = builder.Build();

var autoSeedDemoData = DemoDataInitializer.IsEnabled(app.Environment, app.Configuration);
if (autoSeedDemoData)
{
    try { await DemoDataInitializer.SeedEmptyDatabaseAsync(app.Services, app.Logger); }
    catch (Exception ex) { app.Logger.LogError(ex, "Không nạp được dữ liệu mẫu ban đầu."); }
}

try
{
    await AuthorizationSchemaInitializer.InitializeAsync(app.Services);
}
catch (Exception ex)
{
    app.Logger.LogCritical(ex, "Database schema initialization failed.");
    throw;
}

if (autoSeedDemoData)
{
    try { await DemoDataInitializer.RepairAndSeedStatisticsAsync(app.Services, app.Logger); }
    catch (Exception ex) { app.Logger.LogError(ex, "Không chuẩn bị được dữ liệu thống kê mẫu."); }
}

if (app.Environment.IsDevelopment())
{
    app.UseSwagger();
    app.UseSwaggerUI();
}

app.UseRouting();

app.UseCors("AllowReact");

app.UseStaticFiles(new StaticFileOptions
{
    FileProvider = new PhysicalFileProvider(
        Path.Combine(Directory.GetCurrentDirectory(), "wwwroot")),
    RequestPath = "",
    ServeUnknownFileTypes = false,
    OnPrepareResponse = context =>
        context.Context.Response.Headers.CacheControl = "public,max-age=604800"
});

var frontendDist = Path.Combine(Directory.GetCurrentDirectory(), "../frontend/dist");
if (Directory.Exists(frontendDist))
{
    var spaFiles = new PhysicalFileProvider(Path.GetFullPath(frontendDist));
    app.Use(async (context, next) =>
    {
        var path = context.Request.Path;
        if (HttpMethods.IsGet(context.Request.Method) && context.GetEndpoint() == null &&
            !Path.HasExtension(path.Value) &&
            !path.StartsWithSegments("/api") && !path.StartsWithSegments("/hub") && !path.StartsWithSegments("/swagger"))
            context.Request.Path = "/index.html";
        await next();
    });
    app.UseStaticFiles(new StaticFileOptions { FileProvider = spaFiles, RequestPath = "" });
}

app.Use(async (context, next) =>
{
    if (context.Request.Path.StartsWithSegments("/assets") && context.GetEndpoint() == null)
    {
        context.Response.StatusCode = StatusCodes.Status404NotFound;
        return;
    }
    await next();
});

app.UseAuthentication();
app.UseAuthorization();

app.UseMiddleware<RequestLoggingMiddleware>();
app.UseHttpsRedirection();

app.MapControllers();
app.MapHub<NotificationHub>("/hub/notifications");

app.Run();
