using System.Net;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using SeatMap.Api.Application.Pickup;
using SeatMap.Api.Models;
using SeatMap.Api.Services;

internal static partial class PickupChecks
{
    // Do not invoke a real transport, even when configured on the host.
    private sealed class MailCapture : HttpMessageHandler
    {
        internal readonly List<(string Key, JsonElement Body)> Calls = [];
        internal bool Available;
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage req, CancellationToken ct)
        {
            var body = await req.Content!.ReadAsStringAsync(ct);
            Calls.Add((req.Headers.GetValues("Idempotency-Key").Single(), JsonSerializer.Deserialize<JsonElement>(body)));
            return new HttpResponseMessage(Available ? HttpStatusCode.OK : HttpStatusCode.ServiceUnavailable);
        }
    }

    private static async Task MailAsync()
    {
        var config = new ConfigurationBuilder().AddInMemoryCollection().Build();
        config["RESEND_API_KEY"] = "mock";
        await using var restaurant = new Restaurant("casa-di-fratelli");
        await restaurant.InitializeAsync(config);
        var db = restaurant.Db;
        var orders = restaurant.Orders;
        await restaurant.SaveAsync((await restaurant.Catalog.GetSettingsAsync(Ct)) with { PickupEnabled = true });
        db.MenuItems.Add(new MenuItem { Id = 1, NameBg = "Ориз", Price = 10.05m });
        await db.SaveChangesAsync();
        using var capture = new MailCapture();
        using var client = new HttpClient(capture);
        PickupConfirmationOutbox Worker() => new(db, restaurant.Clock, restaurant.Brand,
            new EmailService(client, config, NullLogger<EmailService>.Instance, restaurant.Brand),
            NullLogger<PickupConfirmationOutbox>.Instance);
        const string address = "pickup@example.test";
        async Task<Guid> Place(string? email = address, string lang = "bg") =>
            Value<PickupReceipt>(await orders.Place(new PickupRequest(Guid.NewGuid(), "Example Guest", "1234567",
                "sensitive note", Date, "17:45", [new("menu:1", 1, 1005)], [], null, 10, 904)
                { Email = email, Language = lang }, Ct)).Id;
        async Task<string?> Status(Guid id) =>
            Ok(await orders.StaffOrder(id, Ct)).GetProperty("emailStatus").GetString();
        var jobs = db.AppSettings.AsNoTracking().Where(x => x.Key.StartsWith("pickup:acceptance-mail:"));
        var plain = await Place(null);
        var declined = await Place();
        var id = await Place(lang: "ru");
        Ok(await orders.Update(plain, new("accepted", "pending"), Ct));
        Ok(await orders.Update(declined, new("declined", "pending"), Ct));
        await Worker().DeliverDueAsync(Ct);
        Check(!await jobs.AnyAsync() && capture.Calls.Count == 0, "no mail for pending, declined or phone-only orders");

        Ok(await orders.Update(id, new("accepted", "pending"), Ct));
        Error(await orders.Update(id, new("accepted", "pending"), Ct), 409, "ORDER_CHANGED");
        Check(await Status(id) == "queued" && (await jobs.SingleAsync()).Value == "0",
            "one durable mail task with no guest contact details");
        await Worker().DeliverDueAsync(Ct);
        await Worker().DeliverDueAsync(Ct);
        Check(capture.Calls.Count == 1 && await Status(id) == "queued", "provider failure waits for retry");
        capture.Available = true;
        Ok(await orders.Update(id, new("ready", "accepted"), Ct));
        db.ChangeTracker.Clear();
        restaurant.Clock.Utc = restaurant.Clock.Utc.AddSeconds(16);
        await Worker().DeliverDueAsync(Ct);
        await Worker().DeliverDueAsync(Ct);
        var (key, message) = capture.Calls.Last();
        var body = message.GetProperty("html").GetString()!;
        Check(capture.Calls.Count == 2 && capture.Calls[0].Key == key &&
            message.GetProperty("to").GetArrayLength() == 1 && message.GetProperty("to")[0].GetString() == address &&
            body.Contains("Ваш заказ принят") && body.Contains("17:45") && body.Contains("9,04 €") &&
            !body.Contains("1234567") && !body.Contains("sensitive note") && !body.Contains("Example Guest"),
            "retry uses same key, localized receipt, correct rounded amount and no private notes");
        Check(!await jobs.AnyAsync() && await Status(id) == "sent" &&
            Ok(await orders.StaffOrder(id, Ct)).GetProperty("status").GetString() == "ready",
            "mail success preserves the latest staff status");

        var cancelled = await Place();
        Ok(await orders.Update(cancelled, new("accepted", "pending"), Ct));
        Ok(await orders.Update(cancelled, new("declined", "accepted"), Ct));
        await Worker().DeliverDueAsync(Ct);
        Check(capture.Calls.Count == 2 && !await jobs.AnyAsync() && await Status(cancelled) == "cancelled",
            "withdraw unsent confirmation when cancelled");

        var failed = await Place(lang: "en");
        Ok(await orders.Update(failed, new("accepted", "pending"), Ct));
        capture.Available = false;
        for (var i = 0; i < 7; i++)
        {
            await Worker().DeliverDueAsync(Ct);
            restaurant.Clock.Utc = restaurant.Clock.Utc.AddMinutes(5);
        }
        Check(capture.Calls.Count == 8 && !await jobs.AnyAsync() && await Status(failed) == "failed" &&
            capture.Calls.Last().Body.GetProperty("subject").GetString()!.Contains("pickup order is confirmed"),
            "bounded retries, staff can see when to call the guest");
    }
}
