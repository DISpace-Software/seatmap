using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using SeatMap.Api.Data;

namespace SeatMap.Api.Migrations;
[DbContext(typeof(AppDbContext)), Migration("20261228212535_SeatMapClub")]
public sealed class SeatMapClub : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.CreateTable("ClubGifts", table => new
        {
            Id = table.Column<Guid>(nullable: false),
            Sender = table.Column<Guid>(nullable: false),
            Recipient = table.Column<Guid>(nullable: true),
            Amount = table.Column<int>(nullable: false),
            Created = table.Column<DateTime>(nullable: false),
            Closed = table.Column<DateTime>(nullable: true),
            Message = table.Column<string>(nullable: false)
        }, constraints: table => table.PrimaryKey("PK_ClubGifts", x => x.Id));
        migrationBuilder.CreateIndex("IX_ClubGifts_Sender_Created", "ClubGifts", new[] { "Sender", "Created" });
        migrationBuilder.CreateIndex("IX_ClubGifts_Recipient_Created", "ClubGifts", new[] { "Recipient", "Created" });
        migrationBuilder.CreateTable(
            name: "ClubCalls",
            columns: table => new
            {
                Id = table.Column<Guid>(nullable: false),
                Visit = table.Column<Guid>(nullable: false),
                TableLabel = table.Column<string>(nullable: false),
                Kind = table.Column<string>(nullable: false),
                At = table.Column<DateTime>(nullable: false),
                Accepted = table.Column<DateTime>(nullable: true),
                Done = table.Column<DateTime>(nullable: true),
                StaffId = table.Column<int>(nullable: true)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_ClubCalls", x => x.Id);
            });

        migrationBuilder.CreateTable(
            name: "ClubEntries",
            columns: table => new
            {
                Id = table.Column<Guid>(nullable: false),
                MemberId = table.Column<Guid>(nullable: false),
                StaffId = table.Column<int>(nullable: false),
                Receipt = table.Column<string>(nullable: false),
                Bill = table.Column<int>(nullable: false),
                Redeemed = table.Column<int>(nullable: false),
                Earned = table.Column<int>(nullable: false),
                Reward = table.Column<int>(nullable: false),
                Rate = table.Column<int>(nullable: false),
                Lunch = table.Column<bool>(nullable: false),
                At = table.Column<DateTime>(nullable: false)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_ClubEntries", x => x.Id);
            });

        migrationBuilder.CreateTable(
            name: "ClubMembers",
            columns: table => new
            {
                Id = table.Column<Guid>(nullable: false),
                Revision = table.Column<int>(nullable: false),
                Balance = table.Column<int>(nullable: false),
                Visits = table.Column<int>(nullable: false),
                Lunches = table.Column<int>(nullable: false),
                Paid = table.Column<long>(nullable: false),
                LunchNews = table.Column<bool>(nullable: false),
                Preferences = table.Column<string>(nullable: false),
                FavoriteTable = table.Column<string>(nullable: false),
                Pass = table.Column<string>(nullable: true),
                Expires = table.Column<DateTime>(nullable: false),
                Allowance = table.Column<int>(nullable: false),
                Visit = table.Column<Guid>(nullable: true),
                TableLabel = table.Column<string>(nullable: false),
                Until = table.Column<DateTime>(nullable: false)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_ClubMembers", x => x.Id);
            });

        migrationBuilder.CreateTable(
            name: "ClubRules",
            columns: table => new
            {
                Id = table.Column<int>(nullable: false),
                Enabled = table.Column<bool>(nullable: false),
                Member = table.Column<int>(nullable: false),
                Silver = table.Column<int>(nullable: false),
                Gold = table.Column<int>(nullable: false),
                Platinum = table.Column<int>(nullable: false),
                LunchReward = table.Column<int>(nullable: false),
                Revision = table.Column<int>(nullable: false),
                Offer = table.Column<string>(nullable: false)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_ClubRules", x => x.Id);
            });
        migrationBuilder.CreateIndex(
            name: "IX_ClubCalls_Visit_At",
            table: "ClubCalls",
            columns: new[] { "Visit", "At" });

        migrationBuilder.CreateIndex(
            name: "IX_ClubEntries_MemberId_At",
            table: "ClubEntries",
            columns: new[] { "MemberId", "At" });

        migrationBuilder.CreateIndex(
            name: "IX_ClubEntries_Receipt",
            table: "ClubEntries",
            column: "Receipt",
            unique: true);

        migrationBuilder.CreateIndex(
            name: "IX_ClubMembers_Pass",
            table: "ClubMembers",
            column: "Pass",
            unique: true);

        migrationBuilder.CreateIndex(
            name: "IX_ClubMembers_Visit",
            table: "ClubMembers",
            column: "Visit",
            unique: true);
    }
    protected override void Down(MigrationBuilder m)
    {
        foreach (var table in new[] { "ClubGifts", "ClubCalls", "ClubEntries", "ClubMembers", "ClubRules" }) m.DropTable(table);
    }
}
