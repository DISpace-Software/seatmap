using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using SeatMap.Api.Data;

namespace SeatMap.Api.Migrations;

[DbContext(typeof(AppDbContext)), Migration("20261228000200_DiningQueueTime")]
public sealed class DiningQueueTime : Migration
{
    protected override void Up(MigrationBuilder m)
    {
        m.AddColumn<DateTime>("QueuedAtUtc", "DiningOrderItems", nullable: true);
    }

    protected override void Down(MigrationBuilder m)
    {
        m.DropColumn("QueuedAtUtc", "DiningOrderItems");
    }
}
