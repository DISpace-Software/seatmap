namespace SeatMap.Api.Services.Ekipo;

/// Apply before routing, tenant resolution and CORS so rejected requests,
/// mutations, redirects and file downloads get the same response policy.
public static class EkipoHttpPrivacy
{
    public static void UseEkipoPrivacy(this IApplicationBuilder app, bool ekipoOnly)
    {
        app.Use((HttpContext context, RequestDelegate next) =>
        {
            var path = context.Request.Path;
            if (path.StartsWithSegments("/api/ekipo") ||
                (ekipoOnly && path.StartsWithSegments("/api/admin")))
            {
                context.Response.OnStarting(static state =>
                {
                    var headers = ((HttpResponse)state).Headers;
                    headers.CacheControl = "private, no-store";
                    headers["X-Content-Type-Options"] = "nosniff";
                    return Task.CompletedTask;
                }, context.Response);
            }
            return next(context);
        });
    }
}
