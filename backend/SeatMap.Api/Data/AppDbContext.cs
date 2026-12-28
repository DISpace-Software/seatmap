using SeatMap.Api.Models;
using Microsoft.EntityFrameworkCore;

namespace SeatMap.Api.Data;

public class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options) : base(options)
    {
    }

    public DbSet<SeatMap.Api.Services.Sommelier.SommelierProfile> SommelierProfiles => Set<SeatMap.Api.Services.Sommelier.SommelierProfile>();

    public DbSet<SeatMap.Api.Services.Waitlist.WaitlistEntry> WaitlistEntries => Set<SeatMap.Api.Services.Waitlist.WaitlistEntry>();
    public DbSet<Services.Reservations.ConfirmationMail> ConfirmationMails => Set<Services.Reservations.ConfirmationMail>();
    public DbSet<Reservation> Reservations => Set<Reservation>();
    public DbSet<ReservationTable> ReservationTables => Set<ReservationTable>();
    public DbSet<MenuItem> MenuItems => Set<MenuItem>();
    public DbSet<BlacklistEntry> BlacklistEntries => Set<BlacklistEntry>();
    public DbSet<CustomerProfile> CustomerProfiles => Set<CustomerProfile>();
    public DbSet<AdminUser> AdminUsers => Set<AdminUser>();
    public DbSet<AdminSession> AdminSessions => Set<AdminSession>();
    public DbSet<AdminDeviceCredential> AdminDeviceCredentials => Set<AdminDeviceCredential>();
    public DbSet<AdminPushSubscription> AdminPushSubscriptions => Set<AdminPushSubscription>();
    public DbSet<AuditLog> AuditLogs => Set<AuditLog>();
    public DbSet<DiningOrder> DiningOrders => Set<DiningOrder>();
    public DbSet<DiningOrderItem> DiningOrderItems => Set<DiningOrderItem>();
    public DbSet<AppSetting> AppSettings => Set<AppSetting>();
    public DbSet<PublicTableHold> PublicTableHolds => Set<PublicTableHold>();
    public DbSet<RestaurantEvent> RestaurantEvents => Set<RestaurantEvent>();
    public DbSet<InventoryItem> InventoryItems => Set<InventoryItem>();
    public DbSet<MenuItemRecipeIngredient> MenuItemRecipeIngredients => Set<MenuItemRecipeIngredient>();
    public DbSet<DiningOrderItemInventoryExtra> DiningOrderItemInventoryExtras => Set<DiningOrderItemInventoryExtra>();
    public DbSet<InventoryMovement> InventoryMovements => Set<InventoryMovement>();
    public DbSet<InventoryAudit> InventoryAudits => Set<InventoryAudit>();
    public DbSet<InventoryAuditLine> InventoryAuditLines => Set<InventoryAuditLine>();
    public DbSet<MarketingMessageLog> MarketingMessageLogs => Set<MarketingMessageLog>();
    public DbSet<VisitFeedbackEmail> VisitFeedbackEmails => Set<VisitFeedbackEmail>();

    public DbSet<CustomerFeedback> CustomerFeedbacks => Set<CustomerFeedback>();

    public DbSet<ReservationPreorder> ReservationPreorders => Set<ReservationPreorder>();
    public DbSet<PreorderPayment> PreorderPayments => Set<PreorderPayment>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Services.Reservations.ConfirmationMail>(e =>
        {
            e.HasKey(x => x.ReservationId);
            e.Property(x => x.ReservationId).ValueGeneratedNever();
            e.HasIndex(x => x.DueUtc);
            e.HasOne<Reservation>().WithMany().HasForeignKey(x => x.ReservationId).OnDelete(DeleteBehavior.Cascade);
        });
        modelBuilder.Entity<SeatMap.Api.Services.Waitlist.WaitlistEntry>(e => {
            e.HasIndex(x => new { x.Status, x.Date, x.QueueAtUtc });
            e.HasIndex(x => new { x.GuestId, x.Date });
        });
        modelBuilder.Entity<SeatMap.Api.Services.Sommelier.SommelierProfile>(e => {
            e.Property(x => x.MenuItemId).ValueGeneratedNever();
            e.HasOne<MenuItem>().WithMany().HasForeignKey(x => x.MenuItemId).OnDelete(DeleteBehavior.Cascade);
        });
        modelBuilder.Entity<ReservationPreorder>(entity => {
            entity.HasKey(x => x.Id);
            entity.Property(x => x.OperationsJson).IsRequired();
            entity.Property(x => x.RequestHash).HasMaxLength(64).IsRequired();
            entity.Property(x => x.Status).HasMaxLength(30).IsRequired();
            entity.Property(x => x.Currency).HasMaxLength(3).IsRequired();
            entity.Property(x => x.ItemsJson).IsRequired(); entity.Property(x => x.Notes).HasMaxLength(500);
            entity.HasIndex(x => new { x.ReservationId, x.IdempotencyKey }).IsUnique();
            entity.HasOne(x => x.Reservation).WithMany().HasForeignKey(x => x.ReservationId).OnDelete(DeleteBehavior.Restrict);
        });
        modelBuilder.Entity<PreorderPayment>(entity => {
            entity.HasKey(x => x.Id);
            entity.Property(x => x.Provider).HasMaxLength(50).IsRequired();
            entity.Property(x => x.ProviderPaymentId).HasMaxLength(200).IsRequired();
            entity.Property(x => x.Currency).HasMaxLength(3).IsRequired();
            entity.HasIndex(x => new { x.Provider, x.ProviderPaymentId }).IsUnique();
            entity.HasIndex(x => x.ReservationPreorderId).IsUnique(); entity.HasIndex(x => x.PaidAtUtc);
            entity.HasOne(x => x.Preorder).WithMany().HasForeignKey(x => x.ReservationPreorderId).OnDelete(DeleteBehavior.Restrict);
        });
        modelBuilder.Entity<CustomerProfile>(entity =>
        {
            entity.HasQueryFilter(x => x.ArchivedAtUtc == null);
            entity.Property(x => x.IsVip).HasDefaultValue(false);
            entity.Property(x => x.StaffNote).HasMaxLength(1000).HasDefaultValue(string.Empty);
            entity.Property(x => x.CrmRevision).HasDefaultValue(0);
        });

        modelBuilder.Entity<Reservation>(entity =>
        {
            entity.Property(x => x.GuestName).IsRequired().HasMaxLength(120);
            entity.Property(x => x.Phone).IsRequired().HasMaxLength(50);
            entity.Property(x => x.Email).HasMaxLength(120);
            entity.Property(x => x.Area).IsRequired().HasMaxLength(50);
            entity.Property(x => x.ReservedTime).IsRequired().HasMaxLength(20);
            entity.Property(x => x.Status).IsRequired().HasMaxLength(30);
            entity.Property(x => x.OrderAccessToken).HasMaxLength(80);
            entity.Property(x => x.EmailConfirmationTokenHash).HasMaxLength(128);
            entity.Property(x => x.GuestManagementTokenHash).HasMaxLength(64);
            entity.Property(x => x.CreatedByAdminName).HasMaxLength(120);
            entity.Property(x => x.DeletedByAdminName).HasMaxLength(120);
            entity.HasIndex(x => x.CustomerProfileId);
            entity.HasIndex(x => x.OrderAccessToken);
            entity.HasIndex(x => x.EmailConfirmationTokenHash);
            entity.HasIndex(x => x.IsDeleted);
            entity.HasIndex(x => new { x.IsDeleted, x.Status, x.ReservedDate });
            entity.HasQueryFilter(x => !x.IsDeleted);
        });

        modelBuilder.Entity<ReservationTable>(entity =>
        {
            entity.Property(x => x.TableCode).IsRequired().HasMaxLength(20);
            entity.HasIndex(x => x.TableCode);
        });

        modelBuilder.Entity<AdminUser>(entity =>
        {
            entity.Property(x => x.Name).IsRequired().HasMaxLength(120);
            entity.Property(x => x.Email).IsRequired().HasMaxLength(180);
            entity.Property(x => x.PasswordResetTokenHash).HasMaxLength(128);
            entity.HasIndex(x => x.Email).IsUnique();
            entity.HasIndex(x => x.PasswordResetTokenHash);
        });

        modelBuilder.Entity<AdminSession>(entity =>
        {
            entity.Property(x => x.TokenHash).IsRequired().HasMaxLength(128);
            entity.HasIndex(x => x.TokenHash).IsUnique();
        });

        modelBuilder.Entity<AdminDeviceCredential>(entity =>
        {
            entity.Property(x => x.CredentialHash).IsRequired().HasMaxLength(128);
            entity.HasIndex(x => x.CredentialHash).IsUnique();
        });

        modelBuilder.Entity<AdminPushSubscription>(entity =>
        {
            entity.Property(x => x.Endpoint).IsRequired();
            entity.Property(x => x.P256Dh).IsRequired();
            entity.Property(x => x.Auth).IsRequired();
            entity.HasIndex(x => x.Endpoint).IsUnique();
        });

        modelBuilder.Entity<AppSetting>(entity =>
        {
            entity.Property(x => x.Key).IsRequired().HasMaxLength(80);
            entity.Property(x => x.Value).IsRequired();
            entity.HasIndex(x => x.Key).IsUnique();
        });

        modelBuilder.Entity<PublicTableHold>(entity =>
        {
            entity.Property(x => x.TableIdsJson).IsRequired();
            entity.Property(x => x.Note).HasMaxLength(500);
            entity.Property(x => x.CreatedByAdminName).HasMaxLength(120);
            entity.HasIndex(x => x.ReservedDate);
        });

        modelBuilder.Entity<MarketingMessageLog>(entity =>
        {
            entity.Property(x => x.CampaignKey).IsRequired().HasMaxLength(80);
            entity.Property(x => x.CustomerKey).IsRequired().HasMaxLength(180);
            entity.Property(x => x.Email).IsRequired().HasMaxLength(180);
            entity.Property(x => x.Subject).IsRequired().HasMaxLength(220);
            entity.HasIndex(x => new { x.CampaignKey, x.CustomerKey, x.SentForDate }).IsUnique();
        });

        modelBuilder.Entity<VisitFeedbackEmail>(entity =>
        {
            entity.Property(x => x.DeduplicationKey).HasMaxLength(180).IsRequired();
            entity.Property(x => x.Email).HasMaxLength(180).IsRequired();
            entity.Property(x => x.GuestName).HasMaxLength(120).IsRequired();
            entity.Property(x => x.Subject).HasMaxLength(220).IsRequired();
            entity.HasIndex(x => x.ReservationId).IsUnique();
            entity.HasIndex(x => x.DeduplicationKey).IsUnique();
            entity.HasIndex(x => new { x.SentAtUtc, x.NextAttemptAtUtc });
        });

        modelBuilder.Entity<CustomerFeedback>(entity =>
        {
            entity.Property(x => x.GuestName).HasMaxLength(120);
            entity.Property(x => x.Email).HasMaxLength(180);
            entity.Property(x => x.DiscountCode).HasMaxLength(40);
            entity.Property(x => x.OnlineReservationEase).HasMaxLength(80);
            entity.Property(x => x.TableMapReuseIntent).HasMaxLength(80);
            entity.Property(x => x.TableChoiceImportance).HasMaxLength(80);
            entity.Property(x => x.MostUsefulDigitalFeature).HasMaxLength(120);
            entity.HasIndex(x => x.ReservationId);
            entity.HasIndex(x => x.DiscountCode);
            entity.HasIndex(x => x.CreatedAtUtc);
        });

        modelBuilder.Entity<RestaurantEvent>(entity =>
        {
            entity.Property(x => x.TitleBg).IsRequired().HasMaxLength(180);
            entity.Property(x => x.TitleEn).IsRequired().HasMaxLength(180);
            entity.Property(x => x.Badge).HasMaxLength(80);
        });

        modelBuilder.Entity<DiningOrder>(entity =>
        {
            entity.Property(x => x.GuestName).IsRequired().HasMaxLength(120);
            entity.Property(x => x.TableLabel).IsRequired().HasMaxLength(120);
            entity.Property(x => x.Status).IsRequired().HasMaxLength(30);
            entity.Property(x => x.Source).IsRequired().HasMaxLength(40);
            entity.Property(x => x.AssignedWaiterName).HasMaxLength(120);
            entity.Property(x => x.DeletedByAdminName).HasMaxLength(120);
            entity.HasOne(x => x.Reservation).WithMany().HasForeignKey(x => x.ReservationId).OnDelete(DeleteBehavior.SetNull);
            entity.HasIndex(x => x.IsDeleted);
            entity.HasQueryFilter(x => !x.IsDeleted);
            entity.HasMany(x => x.Items).WithOne(x => x.DiningOrder).HasForeignKey(x => x.DiningOrderId);
        });

        modelBuilder.Entity<DiningOrderItem>(entity =>
        {
            entity.Property(x => x.Name).IsRequired().HasMaxLength(180);
            entity.Property(x => x.Status).IsRequired().HasMaxLength(30);
            entity.Property(x => x.Source).IsRequired().HasMaxLength(40);
            entity.Property(x => x.Kind).IsRequired().HasMaxLength(30);
            entity.Property(x => x.DeletedByAdminName).HasMaxLength(120);
            entity.HasIndex(x => x.IsDeleted);
            entity.HasQueryFilter(x => !x.IsDeleted);
            entity.HasMany(x => x.InventoryExtras).WithOne(x => x.DiningOrderItem).HasForeignKey(x => x.DiningOrderItemId);
        });

        modelBuilder.Entity<MenuItem>(entity =>
        {
            entity.Property(x => x.Department).IsRequired().HasMaxLength(30);
        });

        modelBuilder.Entity<InventoryItem>(entity =>
        {
            entity.Property(x => x.Name).IsRequired().HasMaxLength(160);
            entity.Property(x => x.Category).IsRequired().HasMaxLength(80);
            entity.Property(x => x.Unit).IsRequired().HasMaxLength(20);
            entity.HasIndex(x => x.Name);
        });

        modelBuilder.Entity<MenuItemRecipeIngredient>(entity =>
        {
            entity.Property(x => x.Notes).HasMaxLength(300);
            entity.HasIndex(x => new { x.MenuItemId, x.InventoryItemId }).IsUnique();
            entity.HasOne(x => x.MenuItem).WithMany().HasForeignKey(x => x.MenuItemId);
            entity.HasOne(x => x.InventoryItem).WithMany().HasForeignKey(x => x.InventoryItemId);
        });

        modelBuilder.Entity<DiningOrderItemInventoryExtra>(entity =>
        {
            entity.Property(x => x.Notes).HasMaxLength(300);
            entity.HasOne(x => x.InventoryItem).WithMany().HasForeignKey(x => x.InventoryItemId);
        });

        modelBuilder.Entity<InventoryMovement>(entity =>
        {
            entity.Property(x => x.Type).IsRequired().HasMaxLength(40);
            entity.Property(x => x.AdminName).HasMaxLength(120);
            entity.HasIndex(x => x.InventoryItemId);
            entity.HasIndex(x => x.DiningOrderId);
            entity.HasOne(x => x.InventoryItem).WithMany().HasForeignKey(x => x.InventoryItemId);
        });

        modelBuilder.Entity<InventoryAudit>(entity =>
        {
            entity.Property(x => x.Title).IsRequired().HasMaxLength(180);
            entity.Property(x => x.Status).IsRequired().HasMaxLength(30);
            entity.Property(x => x.CreatedByAdminName).HasMaxLength(120);
            entity.Property(x => x.ConfirmedByAdminName).HasMaxLength(120);
            entity.HasMany(x => x.Lines).WithOne(x => x.InventoryAudit).HasForeignKey(x => x.InventoryAuditId);
        });

        modelBuilder.Entity<InventoryAuditLine>(entity =>
        {
            entity.Property(x => x.Comment).HasMaxLength(300);
            entity.HasIndex(x => new { x.InventoryAuditId, x.InventoryItemId }).IsUnique();
            entity.HasOne(x => x.InventoryItem).WithMany().HasForeignKey(x => x.InventoryItemId);
        });
    }
}
