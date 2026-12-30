using System.Reflection;
using System.Text.Json;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Abstractions;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using SeatMap.Api.Application.Pickup;
using SeatMap.Api.Controllers;
using SeatMap.Api.Data;
using SeatMap.Api.Filters;
using SeatMap.Api.Models;
using SeatMap.Api.Services;
using SeatMap.Api.Services.Tenancy;

internal static partial class PickupChecks
{
    private const string Date = "2027-01-21";
    private const string Tomorrow = "2027-01-22";
    private const string Prefix = "data:image/jpeg;base64,";
    // One grey pixel, including a real frame, quantization and Huffman tables and scan.
    private const string Photo = Prefix +
        "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQH/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAAP/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AP//Z";
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    private static readonly CancellationToken Ct = CancellationToken.None;
    private static int count;

    private sealed class Clock : TimeProvider
    {
        public DateTimeOffset Utc { get; set; }
        public void At(int hour, int minute, int second = 0) =>
            Utc = new DateTimeOffset(2027, 1, 21, hour, minute, second, TimeSpan.FromHours(2)).ToUniversalTime();
        public override DateTimeOffset GetUtcNow() => Utc;
    }

    private sealed class Restaurant(string id) : IAsyncDisposable
    {
        public readonly AppDbContext Db = new(new DbContextOptionsBuilder<AppDbContext>().UseSqlite("Data Source=:memory:").Options);
        public readonly CurrentTenant Tenant = new();
        public readonly Clock Clock = new();
        public TenantBrandingService Brand = null!;
        public RestaurantClosureService Closure = null!;
        public PickupCatalogService Catalog = null!;
        public PickupCatalogController Admin = null!;
        public PickupOrdersController Orders = null!;

        public async Task InitializeAsync(IConfiguration? configuration = null, bool notificationsEnabled = true)
        {
            await Db.Database.OpenConnectionAsync();
            await Db.Database.EnsureCreatedAsync();
            Tenant.Resolve(new TenantDefinition { Id = id, Name = id, Slug = id, NotificationsEnabled = notificationsEnabled });
            Clock.At(11, 29, 30);
            Brand = new TenantBrandingService(Db, Tenant, configuration ?? new ConfigurationBuilder().Build(), NullLogger<TenantBrandingService>.Instance);
            Closure = new RestaurantClosureService(Db, Tenant);
            Catalog = new PickupCatalogService(Db, Brand, Closure, Clock);
            var audit = new AuditService(Db);
            var context = new ControllerContext { HttpContext = new DefaultHttpContext() };
            context.HttpContext.Items["AdminUser"] = new AdminPrincipal(1, "Owner", "owner@example.test", AdminRoleAccess.Owner);
            Admin = new PickupCatalogController(Catalog, audit) { ControllerContext = context };
            Orders = new PickupOrdersController(new PickupOrderService(Db, Catalog, Clock, audit)) { ControllerContext = context };
        }

        public Task<PickupCatalog> PublicAsync(bool menu = false, string language = "bg") => Catalog.GetAsync(language, menu, Ct);
        public async Task<PickupSettings> SaveAsync(PickupSettings config) => Value<PickupSettings>(await Admin.SaveSettings(config, Ct));
        public async Task<LunchMenu> SaveAsync(LunchMenu lunch) => Value<LunchMenu>(await Admin.SaveLunch(lunch.Date, lunch, Ct));
        public ValueTask DisposeAsync() => Db.DisposeAsync();
    }

    private static void Check(bool success, string message)
    {
        count++;
        if (!success) throw new Exception($"Pickup: {message}");
    }

    private static T Value<T>(IActionResult result) =>
        result is OkObjectResult { Value: T value } ? value : throw new Exception($"Pickup: expected {typeof(T).Name}, got {result.GetType().Name}");

    private static JsonElement Ok(IActionResult result) => JsonSerializer.SerializeToElement(Value<object>(result), Json);

    // The dishes array is recreated by each DB read. Compare the full wire value, not array identity.
    private static bool SameLunch(LunchMenu? actual, LunchMenu expected) =>
        JsonSerializer.Serialize(actual, Json) == JsonSerializer.Serialize(expected, Json);

    private static void Error(IActionResult result, int status, string code)
    {
        Check(result is ObjectResult response && response.StatusCode == status &&
            JsonSerializer.SerializeToElement(response.Value, Json).GetProperty("code").GetString() == code,
            $"expected {status} {code}, got {result.GetType().Name}");
    }

    public static async Task RunAsync()
    {
        await using var casa = new Restaurant("casa-di-fratelli");
        await using var other = new Restaurant("cofein");
        await casa.InitializeAsync();
        await other.InitializeAsync();
        await RolesAsync(casa);
        await CatalogAsync(casa);
        await OrdersAsync(casa, other);
        await GroupsAsync();
        await TimeZonesAsync(other);
        await StructuredLunchAsync(other);
        await OrderEmailAsync();
        await MailAsync();
        Console.WriteLine($"PASS: {count} pickup checks covering permissions, tenant clocks, menu photos, reviewed dishes, dictionary isolation, revisions, prices, orders, email and privacy.");
    }

    private static async Task RolesAsync(Restaurant r)
    {
        foreach (var role in AdminRoleAccess.AllRoles)
        {
            var user = new AdminUser { Name = role, Email = $"{role}@example.test", Role = role };
            r.Db.AdminSessions.Add(new AdminSession
            {
                AdminUser = user, TokenHash = AdminAuthService.HashToken($"check-{role}"),
                ExpiresAtUtc = DateTime.UtcNow.AddMinutes(10)
            });
        }
        await r.Db.SaveChangesAsync();
        var auth = new AdminAuthService(r.Db, new ConfigurationBuilder().Build(), r.Tenant, Options.Create(new TenantResolutionOptions()));
        using var services = new ServiceCollection().AddSingleton(auth).BuildServiceProvider();
        foreach (var (type, name) in new (Type Type, string Name)[]
        {
            (typeof(PickupCatalogController), nameof(PickupCatalogController.Settings)),
            (typeof(PickupCatalogController), nameof(PickupCatalogController.SaveSettings)),
            (typeof(PickupCatalogController), nameof(PickupCatalogController.Lunch)),
            (typeof(PickupCatalogController), nameof(PickupCatalogController.LunchDictionary)),
            (typeof(PickupCatalogController), nameof(PickupCatalogController.SaveLunch)),
            (typeof(PickupOrdersController), nameof(PickupOrdersController.Queue)),
            (typeof(PickupOrdersController), nameof(PickupOrdersController.History)),
            (typeof(PickupOrdersController), nameof(PickupOrdersController.StaffOrder)),
            (typeof(PickupOrdersController), nameof(PickupOrdersController.Update))
        })
        {
            var gate = type.GetMethod(name)!.GetCustomAttribute<AdminAuthorizeAttribute>()
                ?? throw new Exception($"Missing pickup permission on {name}");
            foreach (var role in AdminRoleAccess.AllRoles.Append(""))
            {
                var http = new DefaultHttpContext { RequestServices = services };
                if (role != "") http.Request.Headers["X-Admin-Token"] = $"check-{role}";
                var action = new ActionContext(http, new RouteData(), new ActionDescriptor());
                var executing = new ActionExecutingContext(action, [], new Dictionary<string, object?>(), new object());
                var allowed = false;
                await gate.OnActionExecutionAsync(executing, () =>
                {
                    allowed = true;
                    return Task.FromResult(new ActionExecutedContext(action, [], new object()));
                });
                var expected = role is "Owner" or "Administrator" or "Developer" ||
                    role == "Waiter" && type == typeof(PickupOrdersController) && name != nameof(PickupOrdersController.History);
                Check(expected ? allowed : !allowed && (role == "" ? executing.Result is UnauthorizedObjectResult :
                    executing.Result is StatusCodeResult { StatusCode: 403 }), $"permission for {role} on {name}");
            }
        }
    }

    private static async Task OrdersAsync(Restaurant r, Restaurant other)
    {
        var orders = r.Orders;
        var photo = (await r.PublicAsync()).Lunch!;
        r.Admin.Request.Headers["X-Lunch-Revision"] = photo.Revision;
        Check(SameLunch(Value<PickupCatalog>(await r.Admin.Get()).Lunch, photo with { Photo = "" }),
            "an exact revision avoids retransmitting the menu photo");
        r.Admin.Request.Headers["X-Lunch-Revision"] = "stale";
        Check(SameLunch(Value<PickupCatalog>(await r.Admin.Get()).Lunch, photo), "stale client gets a fresh photo");
        var dish = new PickupItem("menu:1", 1, 1005);
        var guest = new PickupRequest(Guid.NewGuid(), "Example Guest", "+359 888 123 456", "Pickup test note",
            Date, "12:45", [dish], null, null, 10, 904);
        var mixed = guest with { LunchItems = [new(" Soup ", 2)], LunchRevision = photo.Revision };
        foreach (var invalid in new[]
        {
            guest with { RequestId = Guid.Empty }, guest with { GuestName = " A " }, guest with { GuestName = new string('x', 81) },
            guest with { Phone = "123456" }, guest with { Phone = "1234567890123456" }, guest with { Phone = "bad1234567" },
            guest with { Note = new string('x', 401) }, guest with { Items = [] }, guest with { Items = [dish, dish] },
            guest with { Items = [dish with { Quantity = 0 }] }, guest with { Items = [dish with { Quantity = 21 }] },
            guest with { Items = [null!] }, guest with { DiscountPercent = null }, guest with { TotalMinor = null },
            mixed with { LunchItems = [new(" Soup ", 1), new("sOUP", 2)] }, mixed with { LunchItems = [new(" a ", 1)] },
            mixed with { LunchItems = [new(new string('x', 101), 1)] }, mixed with { LunchItems = [new("Soup", 21)] },
            mixed with { LunchItems = Enumerable.Range(1, 13).Select(i => new LunchItem($"Dish {i}", 1)).ToArray() },
            mixed with { Items = Enumerable.Range(1, 40).Select(i => new PickupItem($"menu:{i}", 1, 1)).ToArray() }
        }) Error(await orders.Place(invalid, Ct), 400, "INVALID_ORDER");
        Error(await orders.Place(guest with { DiscountPercent = 0 }, Ct), 409, "PRICE_CHANGED");
        Error(await orders.Place(guest with { TotalMinor = 905 }, Ct), 409, "PRICE_CHANGED");
        Error(await orders.Place(guest with { Items = [dish with { PriceMinor = 1 }] }, Ct), 409, "PRICE_CHANGED");
        foreach (var key in new[] { "menu:2", "menu:3", "menu:999", "lunch:0" })
            Error(await orders.Place(guest with { Items = [dish with { Key = key }] }, Ct), 409, "ITEM_UNAVAILABLE");
        Error(await orders.Place(guest with { Date = Tomorrow }, Ct), 409, "SLOT_UNAVAILABLE");
        Error(await orders.Place(guest with { Time = "12:15" }, Ct), 409, "SLOT_UNAVAILABLE");
        Error(await orders.Place(guest with { Time = "12:31" }, Ct), 409, "SLOT_UNAVAILABLE");
        Error(await orders.Place(mixed with { Time = "15:00" }, Ct), 409, "SLOT_UNAVAILABLE");
        Error(await orders.Place(mixed with { LunchRevision = null }, Ct), 409, "ITEM_UNAVAILABLE");
        photo = await r.SaveAsync(photo);
        Error(await orders.Place(mixed, Ct), 409, "ITEM_UNAVAILABLE");
        mixed = mixed with { LunchRevision = photo.Revision };
        r.Clock.At(11, 0);
        Error(await orders.Place(mixed, Ct), 409, "ITEM_UNAVAILABLE");
        r.Clock.At(12, 0);
        Error(await other.Orders.Place(guest, Ct), 409, "PICKUP_DISABLED");
        Check(Ok(await orders.Queue(false, Ct)).GetArrayLength() == 0, "invalid orders never enter the queue");

        var placed = Ok(await orders.Place(mixed, Ct));
        var id = placed.GetProperty("id").GetGuid();
        var token = mixed.RequestId.ToString();
        Check(placed.GetProperty("status").GetString() == "pending" && placed.GetProperty("number").GetString()!.Length > 0 &&
            placed.GetProperty("needsPricing").GetBoolean() && placed.GetProperty("hasLunch").GetBoolean() &&
            placed.GetProperty("items")[0].GetProperty("name").GetString() == "Салата" &&
            placed.GetProperty("items")[1].GetProperty("key").GetString() == "lunch:0" &&
            placed.GetProperty("items")[1].GetProperty("name").GetString() == "Soup" &&
            placed.GetProperty("items")[1].GetProperty("priceMinor").ValueKind == JsonValueKind.Null &&
            placed.GetProperty("subtotalMinor").GetInt32() == 1005 && placed.GetProperty("discountMinor").GetInt32() == 101 &&
            placed.GetProperty("totalMinor").GetInt32() == 904, "pending mixed order exposes only the known discounted part");
        Check(Ok(await orders.Place(mixed, Ct)).GetProperty("id").GetGuid() == id, "checkout retries return the same order");
        Error(await orders.Place(mixed with { Phone = "1234567" }, Ct), 409, "REQUEST_CONFLICT");
        foreach (var wrong in new[] { null, "wrong", Guid.NewGuid().ToString() })
            Error(await orders.Status(id, wrong, Ct), 404, "ORDER_NOT_FOUND");
        Error(await other.Orders.Status(id, token, Ct), 404, "ORDER_NOT_FOUND");
        Error(await other.Orders.Update(id, new("declined", "pending"), Ct), 404, "ORDER_NOT_FOUND");
        Check(Ok(await orders.Current(token, Ct)).GetProperty("id").GetGuid() == id, "recover status after a connection loss");
        var status = Ok(await orders.Status(id, token, Ct));
        foreach (var field in new[] { "guestName", "phone", "note", "requestId", "tokenHash", "requestHash" })
            Check(!placed.TryGetProperty(field, out _) && !status.TryGetProperty(field, out _), $"guest receipt must exclude {field}");
        Check(id != guest.RequestId && !(await r.Db.AppSettings.AsNoTracking().Select(x => x.Value).ToListAsync()).Any(s =>
            s.Contains(token) || s.Contains(guest.RequestId.ToString("N"))), "never store a plaintext guest token");
        var summary = Ok(await orders.Queue(true, Ct));
        Check(summary.EnumerateObject().Count() == 2 && summary.GetProperty("pending").GetInt32() == 1 &&
            summary.GetProperty("pendingIds").EnumerateArray().Single().GetGuid() == id, "summary exposes only a pending count and ids");
        var staff = Ok(await orders.Queue(false, Ct)).EnumerateArray().Single();
        Check(staff.GetProperty("phone").GetString() == guest.Phone && staff.GetProperty("note").GetString() == guest.Note &&
            staff.GetProperty("guestName").GetString() == guest.GuestName && !staff.TryGetProperty("tokenHash", out _) &&
            !staff.TryGetProperty("requestHash", out _), "staff can contact the guest without access to credentials");

        var config = await r.SaveAsync((await r.Catalog.GetSettingsAsync(Ct)) with { PickupEnabled = false, DiscountPercent = 50 });
        Error(await orders.Place(guest with { RequestId = Guid.NewGuid() }, Ct), 409, "PICKUP_DISABLED");
        Check(Ok(await orders.Place(mixed, Ct)).GetProperty("id").GetGuid() == id, "retry survives a disabled or changed menu");
        Error(await orders.Update(id, new("completed", "pending"), Ct), 409, "ORDER_CHANGED");
        var accept = new PickupUpdate("accepted", "pending", true, [new("lunch:0", 650)]);
        foreach (var invalid in new[]
        {
            accept with { ConfirmedByPhone = false }, accept with { LunchPrices = null }, accept with { LunchPrices = [] },
            accept with { LunchPrices = [new("lunch:1", 650)] }, accept with { LunchPrices = [new("lunch:0", 0)] },
            accept with { LunchPrices = [new("lunch:0", 100001)] }, accept with { LunchPrices = [new("menu:1", 650)] }
        }) Error(await orders.Update(id, invalid, Ct), 400, "INVALID_PRICES");
        var accepted = Ok(await orders.Update(id, accept, Ct));
        Check(!accepted.GetProperty("needsPricing").GetBoolean() && accepted.GetProperty("hasLunch").GetBoolean() &&
            accepted.GetProperty("discountPercent").GetInt32() == 10 && accepted.GetProperty("subtotalMinor").GetInt32() == 2305 &&
            accepted.GetProperty("discountMinor").GetInt32() == 231 && accepted.GetProperty("totalMinor").GetInt32() == 2074,
            "confirmed lunch price uses quantities, original discount and half-up rounding on the entire bill");
        Check(Ok(await orders.Status(id, token, Ct)).GetProperty("totalMinor").GetInt32() == 2074 &&
            Ok(await orders.Queue(true, Ct)).GetProperty("pending").GetInt32() == 0, "guest and pending count reflect acceptance");
        Error(await orders.Update(id, accept, Ct), 409, "ORDER_CHANGED");
        Error(await orders.Update(id, new("ready", "pending"), Ct), 409, "ORDER_CHANGED");
        Ok(await orders.Update(id, new("ready", "accepted"), Ct));
        Ok(await orders.Update(id, new("completed", "ready"), Ct));
        Error(await orders.Update(id, new("declined", "completed"), Ct), 409, "ORDER_CHANGED");
        Check(Ok(await orders.Place(mixed, Ct)).GetProperty("status").GetString() == "completed", "completed order cannot be duplicated");

        await r.SaveAsync(config with { PickupEnabled = true, DiscountPercent = 10 });
        var lunch = mixed with { RequestId = Guid.NewGuid(), Items = [], TotalMinor = 0, LunchItems = [new("Soup", 2), new("Cake", 1)] };
        var lunchReceipt = Ok(await orders.Place(lunch, Ct));
        var lunchId = lunchReceipt.GetProperty("id").GetGuid();
        Check(lunchReceipt.GetProperty("needsPricing").GetBoolean() && lunchReceipt.GetProperty("totalMinor").GetInt32() == 0,
            "photo-only orders have no known total");
        Error(await orders.Update(lunchId, accept, Ct), 400, "INVALID_PRICES");
        Error(await orders.Update(lunchId, accept with { LunchPrices = [new("lunch:0", 1), new("lunch:0", 2)] }, Ct), 400, "INVALID_PRICES");
        Check(Ok(await orders.Update(lunchId, new("declined", "pending"), Ct)).GetProperty("needsPricing").GetBoolean(),
            "declined unpriced lunch must not be presented as a free meal");
        var regular = Ok(await orders.Place(guest with { RequestId = Guid.NewGuid(), Time = "15:00" }, Ct));
        var regularId = regular.GetProperty("id").GetGuid();
        Check(!regular.GetProperty("needsPricing").GetBoolean() && !regular.GetProperty("hasLunch").GetBoolean() &&
            regular.GetProperty("totalMinor").GetInt32() == 904, "ordinary order is fully priced without lunch restrictions");
        Ok(await orders.Update(regularId, new("accepted", "pending"), Ct));
        Check(Ok(await orders.Queue(false, Ct)).GetArrayLength() == 3, "today's open and closed orders remain visible");
        r.Clock.Utc = r.Clock.Utc.AddDays(1);
        Check(Ok(await orders.Queue(false, Ct)).EnumerateArray().Single().GetProperty("id").GetGuid() == regularId,
            "only unresolved orders carry over to another local day");
        Ok(await orders.Update(regularId, new("declined", "accepted"), Ct));
        Check(!await r.Db.ReservationPreorders.AnyAsync() && !await r.Db.DiningOrders.AnyAsync() &&
            !await r.Db.Reservations.AnyAsync(), "pickup never mutates reservation or dine-in workflows");
        r.Clock.Utc = r.Clock.Utc.AddDays(31);
        var today = (await r.PublicAsync()).Date;
        Ok(await orders.Place(guest with { RequestId = Guid.NewGuid(), Date = today }, Ct));
        var archived = await r.Db.AppSettings.AsNoTracking().Where(x => x.Key.StartsWith("pickup:archive:"))
            .Select(x => x.Value).ToListAsync();
        Check(archived.Count == 3 && archived.All(x => x.Contains("totalMinor") && !x.Contains("guestName") &&
            !x.Contains("Soup") && !x.Contains("phone") && !x.Contains("note") && !x.Contains("tokenHash")),
            "closed pickup archives keep amounts without personal details or credentials");
        var priorDay = DateOnly.Parse(guest.Date);
        var history = Ok(await orders.History(priorDay, priorDay, Ct));
        Check(history.GetArrayLength() == 3 && !history.ToString().Contains("guestName") &&
            !history.ToString().Contains("Soup"), "history includes anonymous prior receipts");
        Error(await orders.Current(token, Ct), 404, "ORDER_NOT_FOUND");
        var audit = JsonSerializer.Serialize(await r.Db.AuditLogs.AsNoTracking().ToListAsync(), Json);
        Check(!audit.Contains(guest.GuestName) && !audit.Contains(guest.Note!) && !audit.Contains("888 123 456") &&
            !audit.Contains("Soup") && !audit.Contains("image/jpeg"), "audit contains no contact, photo or cart contents");
    }

    private static async Task OrderEmailAsync()
    {
        var config = new ConfigurationBuilder().AddInMemoryCollection().Build();
        config["RESEND_API_KEY"] = "unused-fixture";
        await using var r = new Restaurant("casa-di-fratelli");
        await using var other = new Restaurant("cofein");
        await using var disabled = new Restaurant("casa-di-fratelli");
        await r.InitializeAsync(config);
        await other.InitializeAsync(config);
        await disabled.InitializeAsync(config, notificationsEnabled: false);
        Check((await r.PublicAsync()).EmailConfirmationEnabled &&
            !(await other.PublicAsync()).EmailConfirmationEnabled && !(await disabled.PublicAsync()).EmailConfirmationEnabled,
            "mail availability respects tenant and notification settings");
        config["Tenancy:Email:cofein:RESEND_API_KEY"] = "unused-other-fixture";
        Check(!(await other.PublicAsync()).EmailConfirmationEnabled, "other restaurants require their own sender");
        config["Tenancy:Email:cofein:FROM_EMAIL"] = "team@example.test";
        Check((await other.PublicAsync()).EmailConfirmationEnabled, "scoped sender enables confirmation");

        await r.SaveAsync((await r.Catalog.GetSettingsAsync(Ct)) with { PickupEnabled = true });
        r.Db.MenuItems.Add(new MenuItem { Id = 1, NameBg = "Салата", Price = 10.05m });
        await r.Db.SaveChangesAsync();
        var original = new PickupRequest(Guid.NewGuid(), "Example Guest", "1234567", "", Date, "12:45",
            [new("menu:1", 1, 1005)], [], null, 10, 904);
        const string address = "Guest+pickup@example.test";
        // These two request ids yield receipt keys in reverse lexical order.
        var request = original with
        {
            RequestId = Guid.Parse("00000000-0000-0000-0000-000000000001"), Email = $" {address} ", Language = "ru"
        };
        var orders = r.Orders;
        foreach (var invalid in new[]
        {
            "invalid", "user@host", "a@bad..test", "a@-invalid.test", "some one@example.test", "a..b@example.test",
            "Guest <a@example.test>", "a@example.test,b@example.test", "a@example.test;b@example.test",
            "a@example.test\r\nBcc: other@example.test", address + "\n", new string('a', 65) + "@example.test",
            "a@" + string.Join('.', Enumerable.Repeat(new string('t', 63), 4))
        }) Error(await orders.Place(request with { Email = invalid }, Ct), 400, "INVALID_EMAIL");
        Error(await orders.Place(request with { Language = "de" }, Ct), 400, "INVALID_LANGUAGE");
        var placed = Ok(await orders.Place(request, Ct));
        var id = placed.GetProperty("id").GetGuid();
        var token = request.RequestId.ToString();
        foreach (var receipt in new[] { placed, Ok(await orders.Current(token, Ct)), Ok(await orders.Status(id, token, Ct)) })
            Check(receipt.GetProperty("emailRequested").GetBoolean() && !receipt.TryGetProperty("email", out _) &&
                !receipt.TryGetProperty("emailStatus", out _) && !receipt.TryGetProperty("language", out _) &&
                !receipt.GetRawText().Contains("example.test"), "guest receipts show mail preference without address");
        var staff = Ok(await orders.StaffOrder(id, Ct));
        Check(staff.GetProperty("email").GetString() == address && staff.TryGetProperty("emailStatus", out _) &&
            staff.GetRawText() == Ok(await orders.Queue(false, Ct))[0].GetRawText(), "staff point read matches queue");
        Error(await other.Orders.StaffOrder(id, Ct), 404, "ORDER_NOT_FOUND");
        Check(Ok(await other.Orders.Queue(true, Ct)).GetProperty("pendingIds").GetArrayLength() == 0,
            "pending ids are tenant-local");
        Error(await orders.Place(request with { Email = "other@example.test" }, Ct), 409, "REQUEST_CONFLICT");
        Error(await orders.Place(request with { Language = "en" }, Ct), 409, "REQUEST_CONFLICT");
        var bg = request with { RequestId = Guid.Parse("00000000-0000-0000-0000-000000000002"), Language = null };
        var second = Value<PickupReceipt>(await orders.Place(bg, Ct));
        Check(Value<PickupReceipt>(await orders.Place(bg with { Language = "bg" }, Ct)).Id == second.Id,
            "omitted language defaults to Bulgarian");
        config["RESEND_API_KEY"] = "";
        Check(!(await r.PublicAsync()).EmailConfirmationEnabled &&
            Value<PickupReceipt>(await orders.Place(request with { Email = address }, Ct)).Id == id,
            "an exact retry survives disabled transport");
        Error(await orders.Place(request with { RequestId = Guid.NewGuid() }, Ct), 409, "ORDER_EMAIL_UNAVAILABLE");
        var before = Ok(await orders.Queue(true, Ct));
        Ok(await orders.Update(id, new("declined", "pending"), Ct));
        var plain = Value<PickupReceipt>(await orders.Place(original, Ct));
        var after = Ok(await orders.Queue(true, Ct));
        Check(before.GetProperty("pending").GetInt32() == 2 && after.GetProperty("pending").GetInt32() == 2 &&
            before.GetProperty("pendingIds").EnumerateArray().Select(x => x.GetGuid()).SequenceEqual([id, second.Id]) &&
            after.GetProperty("pendingIds").EnumerateArray().Select(x => x.GetGuid()).SequenceEqual([second.Id, plain.Id]),
            "staff can detect a replacement request even when the pending count stays constant");

        // Recreate both the pre-email request fingerprint and the document shape stored by that release.
        var previous = JsonSerializer.SerializeToUtf8Bytes(new
        {
            original.RequestId, original.GuestName, original.Phone, original.Note, original.Date, original.Time,
            original.Items, original.LunchItems, original.LunchRevision, original.DiscountPercent, original.TotalMinor
        }, Json);
        var row = await r.Db.AppSettings.SingleAsync(x => x.Key == $"pickup:order:v1:pending:{plain.Id:N}");
        var doc = System.Text.Json.Nodes.JsonNode.Parse(row.Value)!.AsObject();
        Check(doc["requestHash"]!.GetValue<string>() == Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(previous)),
            "unsubscribed requests retain their original fingerprint");
        doc.Remove("email");
        doc.Remove("emailStatus");
        doc.Remove("language");
        doc["receipt"]!.AsObject().Remove("emailRequested");
        row.Value = doc.ToJsonString();
        await r.Db.SaveChangesAsync();
        var retry = Value<PickupReceipt>(await orders.Place(original with { Email = "  ", Language = "en" }, Ct));
        Check(retry.Id == plain.Id && !retry.EmailRequested &&
            Ok(await orders.StaffOrder(plain.Id, Ct)).GetProperty("email").GetString() == "",
            "legacy requests retry safely and need no email address");

        r.Clock.Utc = r.Clock.Utc.AddDays(31);
        Ok(await orders.Place(original with { RequestId = Guid.NewGuid(), Date = (await r.PublicAsync()).Date }, Ct));
        var archive = await r.Db.AppSettings.AsNoTracking().Where(x => x.Key.StartsWith("pickup:archive:"))
            .Select(x => x.Value).SingleAsync();
        Check(!archive.Contains("email") && !archive.Contains("example.test") &&
            !JsonSerializer.Serialize(await r.Db.AuditLogs.AsNoTracking().ToListAsync(), Json).Contains("pickup@example.test"),
            "archive and audit exclude the guest email");
        Error(await orders.StaffOrder(id, Ct), 404, "ORDER_NOT_FOUND");
        var unreadable = Guid.NewGuid();
        r.Db.AppSettings.Add(new AppSetting { Key = $"pickup:order:v1:pending:{unreadable:N}", Value = "invalid JSON" });
        await r.Db.SaveChangesAsync();
        Check(Ok(await orders.Queue(true, Ct)).GetProperty("pendingIds").EnumerateArray().Last().GetGuid() == unreadable,
            "pending summary does not parse order documents");
    }

    private static async Task TimeZonesAsync(Restaurant other)
    {
        var config = await other.Catalog.GetSettingsAsync(Ct);
        Check(config is { DiscountPercent: 0, PickupEnabled: false, LunchEnabled: false, Revision: "" } &&
            (await other.Catalog.GetLunchAsync(Date, Ct)).Photo == "", "other restaurant cannot inherit Casa discounts or photos");
        await other.Brand.SaveAsync(new TenantBrandingSettings { Name = "Other", TimeZoneId = "America/New_York" });
        other.Clock.Utc = new DateTimeOffset(2027, 1, 21, 1, 5, 0, TimeSpan.Zero);
        Check(await other.PublicAsync() is { Date: "2027-01-20", Now: "20:05", TimeZoneId: "America/New_York" },
            "branding controls local date, time and time zone");
        config = await other.SaveAsync(config with
        {
            PickupEnabled = true, PickupStart = "01:00", PickupEnd = "04:00", LeadMinutes = 10, DiscountPercent = 50
        });
        other.Clock.Utc = new DateTimeOffset(2027, 3, 14, 6, 55, 0, TimeSpan.Zero);
        var spring = await other.PublicAsync();
        Check(spring.Now == "01:55" && spring.Slots[0] == "03:15", "DST gap preserves real preparation time");
        other.Clock.Utc = new DateTimeOffset(2027, 11, 7, 4, 30, 0, TimeSpan.Zero);
        Check((await other.PublicAsync()).Slots[0] == "02:00", "ambiguous times cannot be booked with HH:mm");
        Check((await other.SaveAsync(config with { LeadMinutes = 180, DiscountPercent = 0 })).LeadMinutes == 180,
            "maximum preparation time allowed");
    }

    private static async Task CatalogAsync(Restaurant r)
    {
        var defaults = Value<PickupSettings>(await r.Admin.Settings(Ct));
        Check(defaults is { LunchEnabled: false, PickupEnabled: false, DiscountPercent: 10, Revision: "",
            LunchStart: "11:30", LunchEnd: "15:00", PickupStart: "11:00", PickupEnd: "21:30", LeadMinutes: 30,
            Today: Date, Now: "11:29", TimeZoneId: "Europe/Sofia" }, "Casa defaults and tenant clock");
        Check(await r.PublicAsync(true) is { PickupEnabled: false, Slots.Count: 0, Menu.Count: 0, Lunch: null }, "default public masking");
        Error(await r.Admin.Get("fr"), 400, "INVALID_LANGUAGE");
        Error(await r.Admin.Lunch("2027-02-29", Ct), 400, "INVALID_DATE");
        Error(await r.Admin.Lunch("2027-1-2", Ct), 400, "INVALID_DATE");
        foreach (var invalid in new[]
        {
            defaults with { LeadMinutes = 9 }, defaults with { LeadMinutes = 181 },
            defaults with { DiscountPercent = -1 }, defaults with { DiscountPercent = 51 },
            defaults with { PickupStart = "9:00" }, defaults with { PickupEnd = "24:00" },
            defaults with { PickupEnd = "10:00" }, defaults with { LunchStart = defaults.LunchEnd },
            defaults with { LunchStart = "11:30:01" }, defaults with { LunchEnd = "15:60" }
        }) Error(await r.Admin.SaveSettings(invalid, Ct), 400, "INVALID_SETTINGS");

        var empty = Value<LunchMenu>(await r.Admin.Lunch(Date, Ct));
        Check(empty == new LunchMenu(Date, false, "", ""), "new date has no implicit draft or revision");
        var publish = empty with { Published = true, Photo = Photo };
        Error(await r.Admin.SaveLunch(Tomorrow, publish, Ct), 400, "INVALID_LUNCH");
        var oversized = new byte[1024 * 1024 + 1];
        var pixel = Convert.FromBase64String(Photo[Prefix.Length..]);
        pixel.CopyTo(oversized, 0);
        oversized[^2] = 0xff; oversized[^1] = 0xd9;
        foreach (var invalid in new[] { "", "https://example.test/a.jpg", "data:image/svg+xml;base64,AAAA",
            Prefix + "not-base64", Prefix + "/9j/2Q==", Photo[..^4], Photo + "\n", Prefix + Convert.ToBase64String(oversized) })
            Error(await r.Admin.SaveLunch(Date, publish with { Photo = invalid }, Ct), 400, "INVALID_LUNCH");
        Check(!await r.Db.AppSettings.AnyAsync() && !await r.Db.AuditLogs.AnyAsync(), "reads and rejected writes must not persist data");

        var draft = await r.SaveAsync(publish with { Published = false });
        var config = await r.SaveAsync(defaults with { LunchEnabled = true, Today = Tomorrow, Now = "01:00", TimeZoneId = "UTC" });
        Check(config.Revision.Length > 0 && config.Today == Date && config.Now == "11:29" && config.TimeZoneId == "Europe/Sofia",
            "server assigns revision, clock and time zone");
        Error(await r.Admin.SaveSettings(defaults, Ct), 409, "VERSION_CONFLICT");
        Error(await r.Admin.SaveLunch(Date, publish, Ct), 409, "VERSION_CONFLICT");
        r.Clock.At(11, 30);
        Check((await r.PublicAsync()).Lunch == null, "draft photo is private");
        var published = await r.SaveAsync(draft with { Published = true });
        Check(published.Revision != draft.Revision && (await r.PublicAsync(true)) is
            { Lunch.Photo: Photo, PickupEnabled: false, Slots.Count: 0 }, "lunch opens on its own at inclusive start");
        Error(await r.Admin.SaveLunch(Date, draft, Ct), 409, "VERSION_CONFLICT");
        Check((await r.Catalog.GetLunchAsync(Tomorrow, Ct)) == new LunchMenu(Tomorrow, false, "", ""), "no carry-over between dates");
        await r.SaveAsync(publish with { Date = Tomorrow, Published = false });
        Check(SameLunch(await r.Catalog.GetLunchAsync(Date, Ct), published), "editing tomorrow must preserve today's snapshot");
        Check(await r.Db.AppSettings.CountAsync() == 3 && await r.Db.AuditLogs.CountAsync() == 4 &&
            await r.Db.AuditLogs.AllAsync(a => a.AdminUserId == 1 && a.BeforeJson == null && a.AfterJson == null),
            "one setting per date, single config and content-free audit for successful writes only");

        r.Clock.At(11, 29, 30);
        Check(await r.PublicAsync() is { Lunch: null, RefreshInSeconds: 30 }, "refresh at lunch start");
        r.Clock.At(14, 59, 55);
        Check(await r.PublicAsync() is { Lunch.Revision.Length: > 0, RefreshInSeconds: 5 }, "refresh at lunch end");
        r.Clock.At(15, 0);
        Check((await r.PublicAsync()).Lunch == null, "lunch end is exclusive");

        r.Db.MenuItems.AddRange(
            new MenuItem { Id = 1, NameBg = "Салата", NameEn = "Salad", DescriptionBg = "Зелена", DescriptionRu = "Зелёная",
                Price = 10.05m, Weight = "250 г", Category = "Salads", ImageUrl = "NOT-A-CATALOGUE-FIELD" },
            new MenuItem { Id = 2, NameBg = "Кафе", Price = 2.50m, Department = "Bar" },
            new MenuItem { Id = 3, NameBg = "Inactive", Price = 2, IsActive = false },
            new MenuItem { Id = 4, NameBg = "No price", Price = 0 },
            new MenuItem { Id = 5, NameBg = "Subcent", Price = 2.431m },
            new MenuItem { Id = 6, NameBg = "Excessive price", Price = 10000.01m },
            new MenuItem { Id = 7, NameBg = " ", Price = 20 });
        await r.Db.SaveChangesAsync();
        r.Clock.At(11, 30);
        config = await r.SaveAsync(config with { PickupEnabled = true, PickupStart = "11:01" });
        Check(Value<PickupCatalog>(await r.Admin.Get()).Menu.Count == 0, "menu requires explicit catalog=true");
        var catalog = await r.PublicAsync(true, "en");
        Check(catalog.Menu.Single() == new PickupDish(1, "Salad", "Зелена", 1005, "Salads", "250 г") &&
            (await r.PublicAsync(true, "ru")).Menu.Single() is { Name: "Салата", Description: "Зелёная" },
            "only active valid kitchen items, cents, localized name/description and Bulgarian fallback");
        Check(!JsonSerializer.Serialize(catalog, Json).Contains("NOT-A-CATALOGUE-FIELD") &&
            DateTimeOffset.Parse(catalog.ServerNowUtc) == r.Clock.Utc, "no menu images and server UTC instant");
        Check(catalog.Slots[0] == "12:00" && catalog.Slots[^1] == "21:15" && catalog.RefreshInSeconds == 1,
            "exact lead boundary is inclusive and pickup end is exclusive");
        r.Clock.At(11, 30, 1);
        Check((await r.PublicAsync()).Slots[0] == "12:15", "never round away a second of preparation time");
        r.Clock.At(8, 0);
        Check(await r.PublicAsync() is { Slots: ["11:15", ..], RefreshInSeconds: 300 }, "round opening up to a quarter hour");
        r.Clock.At(23, 59, 51);
        Check(await r.PublicAsync() is { Slots.Count: 0, Lunch: null, RefreshInSeconds: 9 }, "no next-day slots, refresh at midnight");
        r.Clock.Utc = r.Clock.Utc.AddSeconds(9);
        Check(await r.PublicAsync() is { Date: Tomorrow, Now: "00:00", Lunch: null }, "local midnight changes date");
        r.Clock.At(12, 0);
        var closed = new RestaurantClosureSettings(true, new(2027, 1, 21), new(2027, 1, 21), "Closed");
        await r.Closure.SaveAsync(closed);
        Check(await r.PublicAsync(true) is { PickupEnabled: true, Slots.Count: 0, Lunch: null }, "restaurant closure masks both flows");
        await r.Closure.SaveAsync(closed with { Enabled = false });
        await r.SaveAsync(config with { LunchEnabled = false });
        Check(await r.PublicAsync() is { Slots.Count: > 0, Lunch: null }, "disabling lunch leaves standard pickup active");
        await r.SaveAsync((await r.Catalog.GetSettingsAsync(Ct)) with { LunchEnabled = true });
    }
}
