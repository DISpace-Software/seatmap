using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using SeatMap.Api.Data;

namespace SeatMap.Api.Migrations;

[DbContext(typeof(AppDbContext)), Migration("20261218000100_CustomerHistory")]
public sealed class CustomerHistory : Migration
{
    protected override void Up(MigrationBuilder m)
    {
        m.AddColumn<bool>("IsVip", "CustomerProfiles", nullable: false, defaultValue: false);
        m.AddColumn<string>("StaffNote", "CustomerProfiles", nullable: false, maxLength: 1000, defaultValue: "");
        m.AddColumn<int>("CrmRevision", "CustomerProfiles", nullable: false, defaultValue: 0);
        m.AddColumn<int>("CustomerProfileId", "Reservations", nullable: true);
        m.CreateIndex("IX_Reservations_CustomerProfileId", "Reservations", "CustomerProfileId");
    }

    protected override void Down(MigrationBuilder m)
    {
        m.DropIndex("IX_Reservations_CustomerProfileId", "Reservations");
        m.DropColumn("CustomerProfileId", "Reservations");
        m.DropColumn("CrmRevision", "CustomerProfiles");
        m.DropColumn("StaffNote", "CustomerProfiles");
        m.DropColumn("IsVip", "CustomerProfiles");
    }
}
