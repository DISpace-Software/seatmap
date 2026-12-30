using System.Text.Json;

namespace SeatMap.Api.Services.Ekipo;

// Same-origin projection for the Casa web build. Never relay client headers,
// employee sessions, arbitrary URLs or requests that can place orders.
public sealed class PublicLunch : IDisposable
{
    private const string Path = "/api/v1/restaurants/casa-di-fratelli/pickup";
    private const string Source = "https://casa-di-fratelli-api.onrender.com" + Path;
    private readonly HttpClient client = new(new HttpClientHandler { AllowAutoRedirect = false, UseCookies = false })
    {
        Timeout = TimeSpan.FromSeconds(8), MaxResponseContentBufferSize = 8 * 1024 * 1024
    };
    private readonly SemaphoreSlim gate = new(1,1);
    private DateTime expires;
    private byte[]? cached;

    public static void Map(WebApplication app)
    {
        var menu = new PublicLunch();
        app.Lifetime.ApplicationStopped.Register(menu.Dispose);
        app.Use(async (context, next) => {
            if (context.Request.Path != Path || !HttpMethods.IsGet(context.Request.Method)) {
                await next();
                return;
            }
            context.Response.Headers.CacheControl = "no-store";
            context.Response.Headers["X-Content-Type-Options"] = "nosniff";
            var bytes = await menu.Read(context.RequestAborted);
            if (bytes == null) { context.Response.StatusCode = 502; return; }
            context.Response.ContentType = "application/json; charset=utf-8";
            await context.Response.Body.WriteAsync(bytes,context.RequestAborted);
        });
    }

    private async Task<byte[]?> Read(CancellationToken cancellation)
    {
        await gate.WaitAsync(cancellation);
        try {
            if (DateTime.UtcNow < expires) return cached;
            using var response = await client.GetAsync(Source,cancellation);
            response.EnsureSuccessStatusCode();
            using var json = JsonDocument.Parse(await response.Content.ReadAsByteArrayAsync(cancellation));
            var root = json.RootElement;
            cached = JsonSerializer.SerializeToUtf8Bytes(new {
                date = root.GetProperty("date"), now = root.GetProperty("now"),
                lunchStart = root.GetProperty("lunchStart"), lunchEnd = root.GetProperty("lunchEnd"),
                lunch = root.GetProperty("lunch")
            });
            expires = DateTime.UtcNow.AddSeconds(12);
            return cached;
        }
        catch (Exception ex) when (ex is HttpRequestException or JsonException or KeyNotFoundException or InvalidOperationException ||
            ex is OperationCanceledException && !cancellation.IsCancellationRequested) {
            cached = null;
            expires = DateTime.UtcNow.AddSeconds(3);
            return null;
        }
        finally { gate.Release(); }
    }

    public void Dispose() { client.Dispose(); gate.Dispose(); }
}
