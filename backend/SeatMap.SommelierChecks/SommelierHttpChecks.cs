using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using SeatMap.Api.Controllers;
using SeatMap.Api.Data;
using SeatMap.Api.Platform.Data;
using SeatMap.Api.Services;
using SeatMap.Api.Services.Tenancy;

internal static class SommelierHttpChecks
{
    public static async Task Run(AppDbContext local, PlatformDbContext platform, Action<bool, string> check)
    {
        await using var empty = new SqliteConnection("Data Source=:memory:");
        await empty.OpenAsync();
        await using var second = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseSqlite(empty).Options);
        await second.Database.EnsureCreatedAsync();
        var builder = WebApplication.CreateBuilder();
        builder.WebHost.UseUrls("http://127.0.0.1:0");
        builder.Logging.ClearProviders();
        builder.Services.AddControllers().AddApplicationPart(typeof(SommelierController).Assembly);
        var alpha = new TenantDefinition { Id = "alpha", Slug = "alpha", Domain = "alpha.example.test" };
        var beta = new TenantDefinition { Id = "beta", Slug = "beta", Domain = "beta.example.test" };
        builder.Services.Configure<TenantResolutionOptions>(o =>
        {
            o.RequireKnownTenant = true;
            o.Tenants = [alpha, beta];
            o.DefaultTenant = alpha;
        });
        builder.Services.AddScoped<CurrentTenant>();
        builder.Services.AddScoped<AuditService>();
        builder.Services.AddDbContext<AppDbContext>((scope, o) => o.UseSqlite(
            scope.GetRequiredService<CurrentTenant>().TenantId == alpha.Id ? local.Database.GetDbConnection() : empty));
        builder.Services.AddDbContext<PlatformDbContext>(o => o.UseSqlite(platform.Database.GetDbConnection()));
        await using var app = builder.Build();
        app.UseRouting();
        app.UseMiddleware<TenantResolutionMiddleware>();
        app.MapControllers();
        await app.StartAsync();
        try
        {
            using var client = new HttpClient
            {
                BaseAddress = new Uri(app.Services.GetRequiredService<IServer>().Features.Get<IServerAddressesFeature>()!.Addresses.Single())
            };
            const string path = "/api/v1/restaurants/alpha/sommelier";
            using var response = await client.GetAsync($"{path}/menu?language=ru");
            var menu = await response.Content.ReadFromJsonAsync<JsonElement>();
            check(response.IsSuccessStatusCode && response.Headers.CacheControl?.NoStore == true &&
                response.Headers.GetValues("X-Tenant-Id").Single() == "alpha" &&
                menu.GetProperty("wines").GetArrayLength() == 2 &&
                menu.GetProperty("dishes")[0].GetProperty("name").GetString() == "Филе сибаса",
                "Anonymous HTTP menu route resolves the restaurant and language without exposing cached data");
            var other = await client.GetFromJsonAsync<JsonElement>("/api/v1/restaurants/beta/sommelier/menu");
            check(other.GetProperty("wines").GetArrayLength() == 0, "HTTP menu cannot leak another restaurant’s wines");
            var pair = await client.GetFromJsonAsync<JsonElement>($"{path}?dishId=1&preference=soft");
            check(pair.GetProperty("recommendations")[0].GetProperty("menuItemId").GetInt32() == 4,
                "HTTP preference binds without changing the route");
            check((await client.GetAsync($"{path}?dishId=1&preference=invalid")).StatusCode == HttpStatusCode.BadRequest &&
                (await client.GetAsync($"{path}/menu?language=invalid")).StatusCode == HttpStatusCode.BadRequest,
                "The HTTP binder rejects unknown preferences and languages");
            client.DefaultRequestHeaders.Add("X-Tenant-Id", "beta");
            check((await client.GetAsync($"{path}/menu")).StatusCode == HttpStatusCode.NotFound &&
                (await client.GetAsync($"{path}?dishId=1")).StatusCode == HttpStatusCode.NotFound,
                "Conflicting restaurant selectors are rejected on both public routes");
        }
        finally
        {
            await app.StopAsync();
        }
    }
}
