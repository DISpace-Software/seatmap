using SeatMap.Api.Data;
using SeatMap.Api.Models;
using Microsoft.EntityFrameworkCore;

namespace SeatMap.Api.Services;

public class InventoryConsumptionService
{
    private readonly AppDbContext _db;

    public InventoryConsumptionService(AppDbContext db)
    {
        _db = db;
    }

    public static bool IsFinalOrderStatus(string? status)
    {
        return status is not null &&
            (status.Equals("Paid", StringComparison.OrdinalIgnoreCase) ||
             status.Equals("Completed", StringComparison.OrdinalIgnoreCase));
    }

    // The caller holds the order lock and commits the status, stock and audit together.
    internal async Task<InventoryConsumptionResult> StageConsumptionAsync(DiningOrder order, AdminPrincipal? admin)
    {
        if (_db.Database.CurrentTransaction == null || !IsFinalOrderStatus(order.Status))
            throw new InvalidOperationException("Stock consumption requires a final order in a write transaction.");

        if (order.InventoryConsumedAtUtc.HasValue)
            return new InventoryConsumptionResult(true, "Inventory was already consumed for this order.", 0);

        var items = await _db.DiningOrderItems.AsNoTracking()
            .Where(x => x.DiningOrderId == order.Id && x.Quantity > 0)
            .Include(x => x.InventoryExtras)
            .ToListAsync();

        var menuItemIds = items
            .Where(x => x.MenuItemId.HasValue)
            .Select(x => x.MenuItemId!.Value)
            .Distinct()
            .ToList();

        var recipeLines = await _db.MenuItemRecipeIngredients.AsNoTracking()
            .Where(x => menuItemIds.Contains(x.MenuItemId))
            .ToListAsync();

        var required = new Dictionary<int, decimal>();

        foreach (var orderItem in items)
        {
            if (orderItem.MenuItemId.HasValue)
            {
                foreach (var line in recipeLines.Where(x => x.MenuItemId == orderItem.MenuItemId.Value))
                {
                    AddRequired(required, line.InventoryItemId, line.Quantity * orderItem.Quantity);
                }
            }

            foreach (var extra in orderItem.InventoryExtras.Where(x => x.Quantity > 0))
            {
                AddRequired(required, extra.InventoryItemId, extra.Quantity * orderItem.Quantity);
            }
        }

        if (required.Count == 0)
        {
            order.InventoryConsumedAtUtc = DateTime.UtcNow;
            return new InventoryConsumptionResult(true, "No recipes were configured for this order.", 0);
        }

        var inventoryItems = await InventoryWriteTransaction.LoadIngredientsAsync(_db, required.Keys.ToArray());
        if (inventoryItems.Count != required.Count)
            return new InventoryConsumptionResult(false, "An inventory ingredient is missing. Check the recipe and extras.", 0);

        var now = DateTime.UtcNow;
        foreach (var ingredient in inventoryItems)
        {
            var quantity = required[ingredient.Id];
            ingredient.CurrentQuantity -= quantity;
            ingredient.UpdatedAtUtc = now;

            _db.InventoryMovements.Add(new InventoryMovement
            {
                InventoryItemId = ingredient.Id,
                Quantity = -quantity,
                Type = "SaleConsumption",
                CreatedAtUtc = now,
                AdminUserId = admin?.Id,
                AdminName = admin?.Name,
                Comment = $"Order marked as {order.Status}",
                DiningOrderId = order.Id
            });
        }

        order.InventoryConsumedAtUtc = now;

        return new InventoryConsumptionResult(true, "Inventory consumed.", required.Count);
    }

    private static void AddRequired(Dictionary<int, decimal> required, int itemId, decimal quantity)
    {
        if (quantity <= 0) return;
        required[itemId] = required.TryGetValue(itemId, out var existing) ? existing + quantity : quantity;
    }
}

public record InventoryConsumptionResult(bool Success, string Message, int IngredientCount);
