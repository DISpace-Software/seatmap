using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;
using Microsoft.EntityFrameworkCore.Storage;
using SeatMap.Api.Models;

namespace SeatMap.Api.Services.Ekipo;

// EKIPO has an independent database lifecycle. There are deliberately no foreign
// keys to restaurant AdminUsers: employee IDs are resolved in the same tenant's
// identity database and retained by deactivation, never hard deletion.
public sealed class EkipoDbContext(DbContextOptions<EkipoDbContext> options) : DbContext(options)
{
    public DbSet<AppSetting> Documents => Set<AppSetting>();
    public DbSet<AuditLog> AuditEntries => Set<AuditLog>();
    protected override void OnModelCreating(ModelBuilder builder)
    {
        builder.Entity<AppSetting>(e => { e.ToTable("EkipoDocuments"); e.HasKey(x => x.Id); e.Property(x => x.Key).HasMaxLength(80); e.HasIndex(x => x.Key).IsUnique(); });
        builder.Entity<AuditLog>(e => { e.ToTable("EkipoAuditEntries"); e.HasKey(x => x.Id); e.HasIndex(x => new { x.AdminUserId, x.CreatedAtUtc }); });
    }
    public async Task<IDbContextTransaction> BeginCommandAsync()
    {
        var transaction = await Database.BeginTransactionAsync();
        try {
            if (Database.IsNpgsql()) await Database.ExecuteSqlRawAsync("SELECT pg_advisory_xact_lock(7346281902)");
            return transaction;
        } catch { await transaction.DisposeAsync(); throw; }
    }
}

public sealed class EkipoDbContextFactory : IDesignTimeDbContextFactory<EkipoDbContext>
{
    public EkipoDbContext CreateDbContext(string[] args)
    {
        // Metadata-only factory. Applying migrations requires an explicit --connection.
        return new(new DbContextOptionsBuilder<EkipoDbContext>().UseNpgsql("Host=127.0.0.1;Database=ekipo_design_only;Username=design").Options);
    }
}
