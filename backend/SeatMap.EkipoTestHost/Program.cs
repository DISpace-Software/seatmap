using Microsoft.AspNetCore.Mvc.Controllers;
using Microsoft.EntityFrameworkCore;
using SeatMap.Api.Controllers;
using SeatMap.Api.Data;
using SeatMap.Api.Models;
using SeatMap.Api.Services;
using SeatMap.Api.Services.Ekipo;
using SeatMap.Api.Services.Tenancy;
using System.Reflection;

// Local acceptance host: no production startup, seeders, scheduled mail or push.
var builder = WebApplication.CreateBuilder(args);
var connection = Environment.GetEnvironmentVariable("EKIPO_TESTHOST_POSTGRES") ?? throw new InvalidOperationException("Disposable PostgreSQL connection required.");
if (!connection.Contains("Database=ekipo_", StringComparison.Ordinal)) throw new InvalidOperationException("Only ekipo_ disposable databases allowed.");
builder.WebHost.UseUrls("http://127.0.0.1:5188");
builder.Services.AddDbContext<AppDbContext>(o => o.UseNpgsql(connection));
var storageConnection = new Npgsql.NpgsqlConnectionStringBuilder(connection) { Database = new Npgsql.NpgsqlConnectionStringBuilder(connection).Database + "_workspace" }.ConnectionString;
builder.Services.AddDbContext<EkipoDbContext>(o => o.UseNpgsql(storageConnection));
builder.Services.AddScoped<ICurrentTenant>(_ => { var tenant = new CurrentTenant(); tenant.Resolve(new TenantDefinition { Id = "casa-di-fratelli", Name = "EKIPO acceptance restaurant" }); return tenant; });
builder.Services.Configure<TenantResolutionOptions>(_ => {});
builder.Services.AddScoped<AdminAuthService>();
builder.Services.AddControllers().AddApplicationPart(typeof(EkipoController).Assembly).ConfigureApplicationPartManager(p => { p.FeatureProviders.Clear(); p.FeatureProviders.Add(new OnlyEkipo()); });
builder.Services.AddCors(o => o.AddDefaultPolicy(p => p.WithOrigins("http://127.0.0.1:5190", "http://localhost:5190").AllowAnyHeader().AllowAnyMethod()));
var app = builder.Build();
using (var scope = app.Services.CreateScope()) {
    var db = scope.ServiceProvider.GetRequiredService<AppDbContext>(); await db.Database.EnsureCreatedAsync();
    await scope.ServiceProvider.GetRequiredService<EkipoDbContext>().Database.MigrateAsync();
    if (!await db.AdminUsers.AnyAsync()) {
        var (hash, salt) = AdminAuthService.HashPassword("Ekipo-Test-2026!");
        db.AdminUsers.AddRange(new AdminUser { Name = "Test Owner", Email = "owner@ekipo.test", Role = "Owner", PasswordHash = hash, PasswordSalt = salt }, new AdminUser { Name = "Test Worker", Email = "worker@ekipo.test", Role = "Waiter", PasswordHash = hash, PasswordSalt = salt });
        await db.SaveChangesAsync();
    }
}
app.UseCors();
app.Use(async (context, next) => {
    if (context.Request.Headers["X-Tenant-Id"] != "casa-di-fratelli") { context.Response.StatusCode = 404; return; }
    await next();
});
app.MapPost("/api/admin/login", async (Login request, AdminAuthService auth, HttpRequest http) => {
    var result = await auth.LoginAsync(request.Email, request.Password, http);
    return result == null ? Results.Unauthorized() : Results.Ok(result);
});
app.MapControllers();
await app.RunAsync();
record Login(string Email, string Password);
sealed class OnlyEkipo : ControllerFeatureProvider { protected override bool IsController(TypeInfo info) => info.AsType() == typeof(EkipoController); }
