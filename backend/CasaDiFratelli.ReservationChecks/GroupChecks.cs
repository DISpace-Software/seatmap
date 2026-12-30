using SeatMap.Api.Application.Pickup;
using Microsoft.AspNetCore.Mvc;

internal static partial class PickupChecks
{
    private static async Task GroupsAsync()
    {
        await using var r = new Restaurant("casa-di-fratelli");
        await r.InitializeAsync();
        await CatalogAsync(r);
        Task<IActionResult> Send(GroupAction a) => a.Action is "create" or "checkout"
            ? r.Orders.GroupOrder("casa-di-fratelli", a, Ct) : r.Orders.Group("casa-di-fratelli", a, Ct);
        var host = new GroupAction("create", Guid.Empty, Guid.NewGuid(), "Host", "Office", "14:45", 5, 1200);
        var created = Ok(await Send(host));
        host = host with { Id = created.GetProperty("id").GetGuid() };
        var friend = new GroupAction("join", host.Id, Guid.NewGuid(), "Alex");
        var joined = Ok(await Send(friend));
        Check(joined.GetProperty("people").GetArrayLength() == 1, "guest view private");
        Error(await Send(friend with { Action = "checkout" }), 404, "ORDER_NOT_FOUND");
        var dish = new PickupItem("menu:1", 1, 1005);
        var save = friend with { Action = "save", Items = [dish] };
        Error(await Send(save with { Items = [dish with { Quantity = 2 }] }), 409, "BUDGET");
        Error(await Send(save with { Items = [dish with { PriceMinor = 1 }] }), 409, "PRICE_CHANGED");
        Ok(await Send(save));
        var review = Ok(await Send(save with { Secret = host.Secret }));
        var submit = host with { Action = "checkout", Phone = "1234567", Total = 1809 };
        Error(await Send(submit), 409, "GROUP_CHANGED");
        submit = submit with { Version = review.GetProperty("version").GetInt32() };
        r.Clock.Utc = r.Clock.Utc.AddMinutes(6);
        Error(await Send(save), 409, "GROUP_CLOSED");
        var result = Ok(await Send(submit));
        var token = result.GetProperty("token").GetString();
        Check(Ok(await Send(submit)).GetProperty("token").GetString() == token, "checkout exactly once");
        Check(Ok(await Send(friend with { Action = "read" })).GetProperty("token").ValueKind == System.Text.Json.JsonValueKind.Null,
            "guest cannot track host order");
        var receipt = Value<PickupReceipt>(await r.Orders.Current(token, Ct));
        var staff = Ok(await r.Orders.StaffOrder(receipt.Id, Ct));
        Check(receipt.Items.Single().Quantity == 2 && staff.GetProperty("group").GetProperty("people").GetArrayLength() == 2,
            "kitchen total and separate packing");
        var lunch = (await r.PublicAsync()).Lunch!;
        var draft = await r.SaveAsync(lunch with {
            Published = false, Dishes = [new LunchDish(1, "Супа", "", "Супи", 250, 300)]
        });
        var reviewed = await r.SaveAsync(draft with { Reviewed = true });
        var published = await r.SaveAsync(reviewed with { Published = true });
        var restricted = host with { Action = "create", Id = Guid.Empty, LunchOnly = true, Secret = Guid.NewGuid() };
        var basket = Ok(await Send(restricted));
        var portion = restricted with { Id = basket.GetProperty("id").GetGuid(), Action = "save",
            Items = [new PickupItem("lunch:1", 1, 300)], Revision = published.Revision };
        Error(await Send(portion with { Items = [dish] }), 400, "INVALID_ORDER");
        Error(await Send(portion with { Revision = "stale" }), 409, "ITEM_UNAVAILABLE");
        var saved = Ok(await Send(portion));
        var frozen = Ok(await Send(portion with { Action = "lock", Version = saved.GetProperty("version").GetInt32() }));
        Error(await Send(portion), 409, "GROUP_CLOSED");
        await r.SaveAsync(published with { Published = false });
        Error(await Send(portion with { Action = "checkout", Version = frozen.GetProperty("version").GetInt32(),
            Phone = "1234567", Total = 270 }), 409, "ITEM_UNAVAILABLE");
    }
}
