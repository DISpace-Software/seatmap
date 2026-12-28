using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using SeatMap.Api.Data;

namespace SeatMap.Api.Migrations;

[DbContext(typeof(AppDbContext)), Migration("20261228000100_CustomerArchive")]
public sealed class CustomerArchive : Migration
{
    protected override void Up(MigrationBuilder m)
    {
        m.AddColumn<DateTime>("ArchivedAtUtc", "CustomerProfiles", nullable: true);
        m.AddColumn<DateTime>("AddedAtUtc", "CustomerProfiles", nullable: true);
        m.AddColumn<bool>("AddedManually", "CustomerProfiles", nullable: true);
    }

    protected override void Down(MigrationBuilder m)
    {
        m.DropColumn("ArchivedAtUtc", "CustomerProfiles");
        m.DropColumn("AddedAtUtc", "CustomerProfiles");
        m.DropColumn("AddedManually", "CustomerProfiles");
    }
}
