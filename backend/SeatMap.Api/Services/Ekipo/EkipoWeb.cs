using Microsoft.AspNetCore.StaticFiles;
using Microsoft.Extensions.FileProviders;

namespace SeatMap.Api.Services.Ekipo;

public static class EkipoWeb
{
    // Only the dedicated EKIPO deployment contains this compiled web root.
    public static void UseEkipoWeb(this WebApplication app)
    {
        var root = Path.Combine(app.Environment.ContentRootPath, "EkipoWeb");
        if (!Directory.Exists(root)) return;
        PublicLunch.Map(app);
        var files = new PhysicalFileProvider(root);
        app.Lifetime.ApplicationStopped.Register(files.Dispose);
        var types = new FileExtensionContentTypeProvider();
        types.Mappings[".wasm"] = "application/wasm";
        types.Mappings[".bin"] = "application/octet-stream";
        types.Mappings[".frag"] = "application/octet-stream";
        types.Mappings[".otf"] = "font/otf";
        types.Mappings[".ttf"] = "font/ttf";
        app.UseDefaultFiles(new DefaultFilesOptions { FileProvider = files });
        app.UseStaticFiles(new StaticFileOptions {
            FileProvider = files, ContentTypeProvider = types,
            OnPrepareResponse = ctx => {
                var headers = ctx.Context.Response.Headers;
                headers.CacheControl = "no-cache";
                headers["X-Content-Type-Options"] = "nosniff";
                headers["X-Frame-Options"] = "DENY";
                headers["Referrer-Policy"] = "no-referrer";
            }
        });
    }
}
