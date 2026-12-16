using System.Text.Json;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using SeatMap.Api.Controllers;
using SeatMap.Api.Data;
using SeatMap.Api.Models;
using SeatMap.Api.Services;
using SeatMap.Domain.Sommelier;

internal static class MenuSnapshotChecks
{
    // Optional replay of the December 2026 public menu exports. No live reads,
    // tenant configuration, customer data or shared wine mappings are needed.
    public static async Task Verify(string path, IServiceProvider services, Action<bool, string> check, bool print)
    {
        foreach (var tenant in new[] { "casa-di-fratelli", "cofein" })
        {
            var rows = JsonSerializer.Deserialize<MenuItem[]>(await File.ReadAllTextAsync(Path.Combine(path, tenant + ".json")),
                new JsonSerializerOptions(JsonSerializerDefaults.Web))!;
            var expected = tenant == "cofein" ? new[] { 174, 175 } : Array.Empty<int>();
            var readPhoto = false;
            await using var connection = new SqliteConnection("Data Source=:memory:");
            await connection.OpenAsync();
            await using var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseSqlite(connection)
                .LogTo(text => { if (text.Contains("SELECT") && text.Contains("ImageUrl")) readPhoto = true; }).Options);
            await db.Database.EnsureCreatedAsync();
            db.MenuItems.AddRange(rows);
            await db.SaveChangesAsync();
            db.ChangeTracker.Clear();
            readPhoto = false;
            var controller = new SommelierController(db, services, new AuditService(db))
            {
                ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext() }
            };
            var menu = JsonSerializer.SerializeToElement(((OkObjectResult)await controller.Menu()).Value);
            check(menu.GetProperty("wines").GetArrayLength() == 0 && menu.GetProperty("dishes").GetArrayLength() == 0,
                $"No unverified wine menu for {tenant}");

            var dishes = rows.Where(x => x.IsActive && x.Department == "Kitchen").ToArray();
            var cues = new List<DishCue>();
            foreach (var dish in dishes)
            {
                var response = await controller.Recommend(new() { DishId = dish.Id, Language = "ru" });
                check(response is OkObjectResult, $"Recognize {tenant} dish {dish.Id}");
                var json = JsonSerializer.SerializeToElement(((OkObjectResult)response).Value);
                check(json.GetProperty("recommendations").GetArrayLength() == 0 &&
                    json.GetProperty("suggestedPairings").GetArrayLength() == 0 &&
                    json.GetProperty("status").GetString() == (expected.Length == 0 ? "no_wines" : "consultation") &&
                    json.GetProperty("menuOptions").EnumerateArray().Select(i => i.GetProperty("menuItemId").GetInt32()).SequenceEqual(expected),
                    $"No fabricated recommendations or mixed drinks for {tenant} dish {dish.Id}");
                if (print && dish == dishes[0]) Console.WriteLine($"sample-{tenant}-{dish.Id}-ru {json}");
                cues.Add(MenuPairing.Recognize(dish.Category, $"{dish.NameBg} {dish.NameEn} {dish.NameRu}",
                    $"{dish.DescriptionBg} {dish.DescriptionEn} {dish.DescriptionRu}"));
            }
            check(!readPhoto, "No photo column read during consultation or menu discovery");
            Console.WriteLine($"{tenant} {dishes.Length} dishes, {expected.Length} generic options, " +
                $"{cues.Count(c => c != DishCue.Unknown)} recognized menu cues, {cues.Distinct().Count(c => c != DishCue.Unknown)} distinct");
        }
    }
}
