# Inventory Module

## Current Capabilities

The project already supports:

- inventory items;
- recipe lines per menu item;
- dining order inventory extras;
- stock movements;
- audits and audit lines;
- low stock visibility;
- automatic consumption after paid/completed orders;
- duplicate consumption protection via `DiningOrder.InventoryConsumedAtUtc`.

## Closing a bill

The API saves the order status, `InventoryConsumedAtUtc`, stock levels, sale
movements and audit entry in one transaction. A failure rolls back the entire
change. Retrying `Paid` or `Completed` preserves an existing consumption marker.
The audit entry records the consumption result, including orders with no
configured recipe. Such orders close with zero movements. Missing referenced
ingredients cause a conflict so staff can correct the data before retrying.

PostgreSQL locks the order before reading its lines and locks shared ingredients
in ID order. Edits to quantities and extras, reservation additions and late
kitchen actions use the same parent lock. The reservation row is locked before
looking up bills so that simultaneous first additions and waiter claims create
one bill even when no order exists yet. Closed bills remain in history.
Late service updates may mark items ready or served. New items for the same
reservation go on an open or new bill. Reopening or cancelling a closed order
requires a separate refund policy. No reverse movement is generated here.

Manual adjustments and audit confirmations also lock stock rows. A count that
would overwrite a changed stock level returns HTTP 409. Recount the affected
item before submitting a fresh audit. The admin edit form includes the original
`expectedQuantity` so old data cannot overwrite a more recent movement.
Legacy clients omitting that field still perform an absolute update.

Deploy the API and drain older writers before testing concurrent payments.
The change needs no new schema. Existing historical discrepancies require
separate reconciliation with the restaurant, especially old paid bills without
a consumption marker and missing or subsequently changed recipes.

## Regression checks

Run `dotnet run --project backend/SeatMap.InventoryChecks -c Release` for the
in-memory SQLite suite. To test concurrent payments, receipts and audit
confirmation, set `INVENTORY_TEST_POSTGRES` to an empty local PostgreSQL test
database named `seatmap_inventory_checks_*` before running the same command.
The suite creates its own schema and fixtures and never drops a database.

## Movement Types

Supported/target movement types:

- `Receipt`
- `SaleConsumption`
- `ManualAdjustment`
- `InventoryCorrection`
- `Waste`

## Recipe Extras

SeatMap needs to support restaurant reality:

- double alcohol in cocktails;
- extra cheese;
- removed ingredients;
- kitchen notes;
- guest-specific additions.

The current `DiningOrderItemInventoryExtra` direction is correct and should be expanded into a clear modifier model later.

## Recommended Next Improvements

- Add recipe versioning so historic order costing remains stable.
- Add supplier receipts and purchase prices.
- Add waste reasons.
- Add audit export.
- Add variance reports by ingredient/category.
- Add stock forecast based on menu sales.

