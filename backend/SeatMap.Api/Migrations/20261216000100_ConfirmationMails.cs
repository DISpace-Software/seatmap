using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using SeatMap.Api.Data;

namespace SeatMap.Api.Migrations;

[DbContext(typeof(AppDbContext)), Migration("20261216000100_ConfirmationMails")]
public sealed class ConfirmationMails : Migration
{
    protected override void Up(MigrationBuilder m)
    {
        m.CreateTable("ConfirmationMails", table => new
        {
            ReservationId = table.Column<int>(nullable: false),
            ProtectedToken = table.Column<string>(nullable: false),
            DueUtc = table.Column<DateTime>(nullable: false),
            Attempts = table.Column<int>(nullable: false)
        }, constraints: table =>
        {
            table.PrimaryKey("PK_ConfirmationMails", x => x.ReservationId);
            table.ForeignKey("FK_ConfirmationMails_Reservations_ReservationId",
                x => x.ReservationId, "Reservations", "Id", onDelete: ReferentialAction.Cascade);
        });
        m.CreateIndex("IX_ConfirmationMails_DueUtc", "ConfirmationMails", "DueUtc");
    }

    protected override void Down(MigrationBuilder m) => m.DropTable("ConfirmationMails");
}
