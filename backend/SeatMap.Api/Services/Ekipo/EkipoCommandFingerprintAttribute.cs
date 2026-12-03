using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc.Filters;
namespace SeatMap.Api.Services.Ekipo;

// Model-bound command data is fingerprinted before mutation. Files are hashed from
// their bytes by the upload handler, avoiding serialization of framework objects.
public sealed class EkipoCommandFingerprintAttribute : ActionFilterAttribute
{
    public override void OnActionExecuting(ActionExecutingContext context)
    {
        var values = context.ActionArguments.Where(x => x.Value is not IFormFile).ToDictionary(x => x.Key, x => x.Value);
        context.HttpContext.Items["EkipoFingerprint"] = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(JsonSerializer.Serialize(values))));
    }
}
