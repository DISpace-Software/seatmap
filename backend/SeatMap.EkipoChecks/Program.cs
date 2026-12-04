using Microsoft.Extensions.Configuration;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using SeatMap.Api.Controllers;
using SeatMap.Api.Data;
using SeatMap.Api.Models;
using SeatMap.Api.Services;
using SeatMap.Api.Services.Ekipo;
using SeatMap.Api.Services.Tenancy;
using System.Text.Json;

using var connection = new SqliteConnection("Data Source=:memory:");
connection.Open();
var pg = Environment.GetEnvironmentVariable("EKIPO_CHECKS_POSTGRES");
var options = string.IsNullOrEmpty(pg) ? new DbContextOptionsBuilder<AppDbContext>().UseSqlite(connection).Options : new DbContextOptionsBuilder<AppDbContext>().UseNpgsql(pg).Options;
using var db = new AppDbContext(options);
db.Database.EnsureCreated();
using var storeConnection = new SqliteConnection("Data Source=:memory:"); storeConnection.Open();
var storePg = string.IsNullOrEmpty(pg) ? null : new Npgsql.NpgsqlConnectionStringBuilder(pg) { Database = new Npgsql.NpgsqlConnectionStringBuilder(pg).Database + "_workspace" }.ConnectionString;
var storeOptions = storePg == null ? new DbContextOptionsBuilder<EkipoDbContext>().UseSqlite(storeConnection).Options : new DbContextOptionsBuilder<EkipoDbContext>().UseNpgsql(storePg).Options;
using var store = new EkipoDbContext(storeOptions);
if (storePg == null) store.Database.EnsureCreated(); else store.Database.Migrate();
db.AdminUsers.AddRange(new AdminUser { Id = 1, Name = "Owner", Email = "o@test", Role = "Owner" }, new AdminUser { Id = 2, Name = "Worker", Email = "w@test", Role = "Waiter" });
db.SaveChanges();
var tenant = new CurrentTenant(); tenant.Resolve(new TenantDefinition());
var context = new DefaultHttpContext();
var api = new EkipoController(db, tenant, store) { ControllerContext = new ControllerContext { HttpContext = context } };
void Actor(int id, string role) => context.Items["AdminUser"] = new AdminPrincipal(id, "User" + id, "x@test", role);
var checks = 0;
void Check(bool ok, string name) { if (!ok) throw new Exception(name); Console.WriteLine("PASS " + name); checks++; }
JsonElement Body(IActionResult result) => JsonSerializer.SerializeToElement(((OkObjectResult)result).Value, new JsonSerializerOptions(JsonSerializerDefaults.Web));
Actor(0, "Owner"); Check(await api.Get() is UnauthorizedResult, "reject synthetic identity");
Actor(2, "Waiter");
Check(await api.SetRate(2, new(20, "EUR")) is StatusCodeResult { StatusCode: 403 }, "worker cannot set rate");
Check(await api.Payroll("2026-12") is StatusCodeResult { StatusCode: 403 }, "worker cannot read team payroll");
Check(await api.AddTask(new("", "bar", "high", DateTime.UtcNow)) is BadRequestObjectResult, "reject empty task");
var result = Body(await api.AddTask(new("Prepare", "bar", "high", DateTime.UtcNow)));
var id = result.GetProperty("tasks")[0].GetProperty("id").GetString()!;
var attachment = new EkipoController.TaskFileInput(null, "instructions.pdf", Convert.ToBase64String("%PDF-test"u8.ToArray()));
var rich = Body(await api.EditTask(id, new("Prepare", "bar", "urgent", DateTime.UtcNow, "Check temperature", 2, [attachment]))).GetProperty("tasks")[0];
Check(rich.GetProperty("description").GetString() == "Check temperature" && rich.GetProperty("assigneeId").GetInt32() == 2, "task detail and assignee persist");
var fileId = rich.GetProperty("attachments")[0].GetProperty("id").GetString()!;
Check(!rich.GetRawText().Contains("base64", StringComparison.OrdinalIgnoreCase), "workspace never includes attachment bytes");
Check(await api.TaskFile(id, fileId) is FileContentResult { ContentType: "application/pdf" }, "authenticated task attachment download");
Check(await api.TaskFile("different-task", fileId) is NotFoundResult, "attachment bound to parent task");
Check(await api.EditTask(id, new("Prepare", "bar", "high", DateTime.UtcNow, "", 999999)) is BadRequestObjectResult, "reject unknown assignee");
Check(await api.EditTask(id, new("Prepare", "bar", "high", DateTime.UtcNow, "", 2, [new("foreign-id", "x.pdf", null)])) is BadRequestResult, "cannot attach another task file id");
Check(await api.EditTask(id, new("Prepare", "bar", "high", DateTime.UtcNow, "", 2, [new(null, "x.html", Convert.ToBase64String("<html>"u8.ToArray()))])) is BadRequestObjectResult, "reject executable attachment type");
Check(await api.EditTask(id, new("Prepare", "bar", "high", DateTime.UtcNow, "Keep", 2, [])) is OkObjectResult, "remove task attachment");
Check(await api.TaskFile(id, fileId) is NotFoundResult, "removed attachment no longer accessible");
Check(await api.MoveTask(id, new("invalid")) is BadRequestObjectResult, "reject unknown state");
Check(await api.MoveTask(id, new("done")) is OkObjectResult, "task transition persists");
Check(await api.Message(new("Hi", "missing")) is BadRequestObjectResult, "reject dangling task link");
var message = Body(await api.Message(new("Hi", id))).GetProperty("messages")[0].GetProperty("id").GetString()!;
Actor(1, "Owner"); Check(await api.DeleteMessage(message) is StatusCodeResult { StatusCode: 403 }, "cannot delete another author's message");
Check(await api.SetRate(2, new(20, "USD")) is BadRequestResult, "reject unsupported currency");
Check(await api.SetRate(2, new(20, "EUR")) is OkObjectResult, "owner sets future rate");
Actor(2, "Waiter");
Check(await api.Start() is OkObjectResult, "clock in");
Check(await api.Start() is ConflictObjectResult, "prevent duplicate clock in");
Actor(1, "Owner"); Check(Body(await api.Get()).GetProperty("activeShiftStartedAt").ValueKind == JsonValueKind.Null, "active clock private");
Check(await api.Stop() is ConflictObjectResult, "cannot stop another employee clock");
Actor(2, "Waiter"); Check(await api.Stop() is OkObjectResult, "clock out");
Check(await api.Stop() is ConflictObjectResult, "prevent duplicate clock out");
Check(await api.DeleteMessage(message) is OkObjectResult, "delete own message");
Check(await api.ReadVoice("missing") is NotFoundResult, "voice access requires live message");
Actor(1, "Owner");
Check(await api.AddShift(new(2, DateTime.Today, "09:00", "17:00", "bar")) is OkObjectResult, "assign shift");
Check(await api.AddShift(new(2, DateTime.Today, "16:00", "18:00", "bar")) is ConflictObjectResult, "reject overlapping shift");
Check(Body(await api.Get()).GetProperty("shifts").GetArrayLength() == 0, "schedule privacy");
var start = new DateTime(2026, 12, 1, 0, 0, 0, DateTimeKind.Utc);
Check(EkipoRules.Pay([new("1", 2, start.AddHours(-1), start.AddHours(2), 20)], start, start.AddMonths(1)) == 40, "month boundary clips paid hours");
Check(EkipoRules.Pay([new("1", 2, start, null, 20)], start, start.AddMonths(1)) == 0, "active shift excluded from estimate");
using var fresh = new EkipoDbContext(storeOptions);
Check(fresh.Documents.Any(x => x.Key == "ekipo.workspace.v1" && x.Value.Contains("Prepare")), "persisted across context reload");
context.Request.Headers["X-Idempotency-Key"] = "test-command-1";
context.Items["EkipoFingerprint"] = "same-command";
await api.AddTask(new("Once", "bar", "normal", DateTime.UtcNow));
await api.AddTask(new("Once", "bar", "normal", DateTime.UtcNow));
Check(Body(await api.Get()).GetProperty("tasks").EnumerateArray().Count(x => x.GetProperty("title").GetString() == "Once") == 1, "idempotent retry does not duplicate");
context.Items["EkipoFingerprint"] = "different-command";
Check(await api.AddTask(new("Other", "bar", "normal", DateTime.UtcNow)) is ConflictObjectResult, "idempotency collision rejected");
context.Request.Headers.Remove("X-Idempotency-Key");
using var audio = new MemoryStream(new byte[] { 0x4f, 0x67, 0x67, 0x53, 1, 2, 3 });
var file = new FormFile(audio, 0, audio.Length, "file", "clip.ogg") { Headers = new HeaderDictionary(), ContentType = "audio/ogg" };
var voiceSnapshot = Body(await api.Voice(file, 3));
var voiceId = voiceSnapshot.GetProperty("messages").EnumerateArray().Last().GetProperty("id").GetString()!;
Check(await api.ReadVoice(voiceId) is FileContentResult { ContentType: "audio/ogg" }, "voice persisted and authorized retrieval");
await api.DeleteMessage(voiceId);
Check(await api.ReadVoice(voiceId) is NotFoundResult, "deleted voice inaccessible");
Check(!store.Documents.Any(x => x.Key == "ekipo.voice." + voiceId), "deleted audio removed from database");
var auth = new AdminAuthService(db, new Microsoft.Extensions.Configuration.ConfigurationBuilder().Build(), tenant, Microsoft.Extensions.Options.Options.Create(new TenantResolutionOptions()));
Check(await auth.GetPrincipalAsync(new DefaultHttpContext().Request) == null, "missing bearer rejected");
db.AdminSessions.Add(new AdminSession { AdminUserId = 1, TokenHash = AdminAuthService.HashToken("session-test"), ExpiresAtUtc = DateTime.UtcNow.AddHours(1) });
await db.SaveChangesAsync();
context.Request.Headers.Authorization = "Bearer session-test";
Check((await auth.GetPrincipalAsync(context.Request))?.Id == 1, "real bearer resolves principal");
await api.Logout();
Check(await auth.GetPrincipalAsync(context.Request) == null, "logout revokes bearer");
if (!string.IsNullOrEmpty(pg)) {
    async Task<IActionResult> ConcurrentStart() {
        using var concurrent = new AppDbContext(options);
        var ctx = new DefaultHttpContext(); ctx.Items["AdminUser"] = new AdminPrincipal(2, "Worker", "w@test", "Waiter");
        using var concurrentStore = new EkipoDbContext(storeOptions);
        var controller = new EkipoController(concurrent, tenant, concurrentStore) { ControllerContext = new ControllerContext { HttpContext = ctx } };
        return await controller.Start();
    }
    var outcomes = await Task.WhenAll(ConcurrentStart(), ConcurrentStart());
    Check(outcomes.Count(x => x is OkObjectResult) == 1 && outcomes.Count(x => x is ConflictObjectResult) == 1, "PostgreSQL concurrent clock-in serialized across contexts");
}
Check(store.AuditEntries.Any(x => x.Action == "ekipo.rate-change" && x.AdminUserId == 1 && x.BeforeJson != null && x.AfterJson != null), "wage mutation audit committed");
var adminApi = new AdminAuthController(db, null!, new AuditService(db), null!, null!, null!, tenant, null!) { ControllerContext = new ControllerContext { HttpContext = context } };
Actor(1, "Administrator");
var audits = (List<AuditLog>)((OkObjectResult)await adminApi.Audit()).Value!;
Check(audits.All(x => x.Entity != "Ekipo"), "administrator audit cannot disclose wages");
Actor(1, "Owner");
Check(await adminApi.DeleteUser(2) is OkObjectResult && db.AdminUsers.Any(x => x.Id == 2 && !x.IsActive), "employee deactivated without deleting payroll identity");
Check(!db.AppSettings.Any(x => x.Key.StartsWith("ekipo.")), "restaurant database contains no EKIPO documents");
Check(!db.AuditLogs.Any(x => x.Entity == "Ekipo"), "payroll audit stays in EKIPO database");
var tenantOptions = Microsoft.Extensions.Options.Options.Create(new TenantResolutionOptions { Tenants = [new TenantDefinition()] });
var settings = new Dictionary<string, string?> { ["ConnectionStrings:DefaultConnection"] = "Host=localhost;Database=restaurant;Username=test", ["EKIPO_DATABASE_CASA_DI_FRATELLI"] = "Host=localhost;Database=ekipo;Username=test" };
var cfg = new Microsoft.Extensions.Configuration.ConfigurationBuilder().AddInMemoryCollection(settings).Build();
var resolver = new TenantDatabaseConnectionResolver(cfg, tenant, tenantOptions);
var ekipoConfig = new EkipoDatabaseConfiguration(cfg, tenant, tenantOptions, resolver);
ekipoConfig.ValidateIsolation();
Check(ekipoConfig.Resolve().Contains("ekipo"), "per-tenant EKIPO connection resolves");
cfg["EKIPO_DATABASE_CASA_DI_FRATELLI"] = "Host=LOCALHOST.;Database=restaurant;Username=test";
var collision = false; try { ekipoConfig.ValidateIsolation(); } catch (InvalidOperationException) { collision = true; }
Check(collision, "reservation database reuse rejected");
cfg["EKIPO_DATABASE_CASA_DI_FRATELLI"] = null;
Check(!ekipoConfig.IsConfigured, "no implicit database fallback");
var missing = false; try { ekipoConfig.Resolve(); } catch (InvalidOperationException) { missing = true; }
Check(missing, "unconfigured EKIPO fails closed");
var worker = await db.AdminUsers.SingleAsync(x => x.Id == 2);
worker.IsActive = true;
var password = AdminAuthService.HashPassword("Worker-Test-2026!"); worker.PasswordHash = password.Hash; worker.PasswordSalt = password.Salt;
await db.SaveChangesAsync();
var loginConfig = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?> { ["EkipoOnly"] = "false" }).Build();
var loginController = new AdminAuthController(db, auth, new AuditService(db), null!, loginConfig, new ProductTierService(db), tenant, null!) { ControllerContext = new ControllerContext { HttpContext = context } };
Check(await loginController.Login(new("w@test", "Worker-Test-2026!")) is ForbidResult, "restaurant Basic staff login gate retained");
loginConfig["EkipoOnly"] = "true";
Check(await loginController.Login(new("w@test", "Worker-Test-2026!")) is OkObjectResult, "EKIPO staff login independent of reservation product tier");
// Absences: permissions and balances are server-owned, not trusted UI values.
Actor(2, "Waiter");
var from = new DateOnly(2027, 1, 4); var until = new DateOnly(2027, 1, 8);
Check(EkipoLeaveRules.CountDates(new(2027,1,1),new(2027,1,10),"paid",new(Holidays:[new(2027,1,4)])).Length == 5, "leave excludes weekends and policy holidays");
Check(EkipoLeaveRules.CountDates(new(2027,1,1),new(2027,1,10),"sick",new()).Length == 10, "sickness counts calendar days");
Check(await api.RequestLeave(new("paid",new(2027,12,31),new(2028,1,1))) is BadRequestObjectResult, "cross-year request requires split");
await api.RequestLeave(new("paid",from,until));
var leaveResult=Body(await api.Leaves(2027));
var leaveId=leaveResult.GetProperty("mine").GetProperty("requests")[0].GetProperty("id").GetString()!;
Check(leaveResult.GetProperty("mine").GetProperty("paidUsed").GetInt32()==0,"pending does not debit balance");
Check(await api.RequestLeave(new("unpaid",from,until)) is ConflictObjectResult,"overlap across leave types blocked");
Check(await api.DecideLeave(leaveId,new("approve",null)) is StatusCodeResult {StatusCode:403},"employee cannot approve own leave");
Check(await api.LeavePolicy(2,2027,new(30,60)) is StatusCodeResult {StatusCode:403},"employee cannot change allowance");
Check(Body(await api.Leaves(2027)).GetProperty("team").GetArrayLength()==0,"employee cannot read team absences");
Actor(1,"Owner");
Check(await api.DecideLeave(leaveId,new("withdraw",null)) is StatusCodeResult {StatusCode:403},"cannot withdraw another employee request");
await api.LeavePolicy(2,2027,new(4,60));
Check(await api.DecideLeave(leaveId,new("approve",null)) is ConflictObjectResult,"insufficient allowance blocks approval");
await api.LeavePolicy(2,2027,new(20,60));
await api.AddShift(new(2,from.ToDateTime(TimeOnly.MinValue),"10:00","18:00","bar"));
Check(await api.DecideLeave(leaveId,new("approve",null)) is ConflictObjectResult,"published shift prevents approval");
var conflict=Body(await api.Leaves(2027)).GetProperty("conflicts")[0].GetProperty("id").GetString()!;
Check(await api.RemoveLeaveConflictShift(conflict,new("Approved time off requested")) is OkObjectResult,"owner resolves shift conflict explicitly");
Check(await api.DecideLeave(leaveId,new("approve",null)) is OkObjectResult,"owner approves leave");
Check(await api.DecideLeave(leaveId,new("approve",null)) is ConflictResult,"double approval blocked");
Check(await api.AddShift(new(2,from.ToDateTime(TimeOnly.MinValue),"10:00","18:00","bar")) is ConflictObjectResult,"approved absence blocks shift assignment");
Check(await api.LeavePolicy(2,2027,new(4,60)) is ConflictResult,"cannot lower allowance below approved usage");
Actor(2,"Waiter");
Check(Body(await api.Leaves(2027)).GetProperty("mine").GetProperty("paidUsed").GetInt32()==5,"approved balance debited once");
Actor(1,"Owner");
Check(await api.DecideLeave(leaveId,new("cancel","")) is BadRequestObjectResult,"cancellation requires reason");
await api.DecideLeave(leaveId,new("cancel","Changed plans"));
Actor(2,"Waiter");
Check(Body(await api.Leaves(2027)).GetProperty("mine").GetProperty("paidUsed").GetInt32()==0,"cancel restores leave balance");
await api.RequestLeave(new("sick",from,until));
var sick=Body(await api.Leaves(2027)).GetProperty("mine").GetProperty("requests").EnumerateArray().Last().GetProperty("id").GetString()!;
Actor(1,"Owner");
Check(await api.DecideLeave(sick,new("approve",null)) is ConflictObjectResult,"sick approval requires certificate");
using var certificate = new MemoryStream(System.Text.Encoding.ASCII.GetBytes("%PDF-1.7 sample"));
var certificateFile = new FormFile(certificate,0,certificate.Length,"file","private-diagnosis.pdf");
Check(await api.LeaveDocument(sick,certificateFile) is StatusCodeResult {StatusCode:403},"owner cannot impersonate certificate author");
Actor(2,"Waiter");certificate.Position=0;
Check(await api.LeaveDocument(sick,certificateFile) is OkObjectResult,"employee attaches certificate");
Actor(3,"Waiter");Check(await api.GetLeaveDocument(sick) is NotFoundResult,"medical document hidden from colleague");
Actor(1,"Owner");
Check(await api.GetLeaveDocument(sick) is FileContentResult {ContentType:"application/pdf"},"owner authorized certificate access");
Check(await api.DecideLeave(sick,new("approve",null)) is OkObjectResult,"documented sickness can be approved");
Actor(2,"Waiter");
Check(Body(await api.Leaves(2027)).GetProperty("mine").GetProperty("paidUsed").GetInt32()==0,"sickness never consumes paid allowance");

// Google Calendar: local fake transport, never sends employee data to Google.
var calendarConfig = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string,string?> {
    ["GoogleCalendar:ClientId"]="test-client", ["GoogleCalendar:ClientSecret"]="test-secret",
    ["GoogleCalendar:PublicApiUrl"]="https://api.example.test", ["GoogleCalendar:EncryptionKey"]=Convert.ToBase64String(new byte[32])
}).Build();
var transport = new CalendarFake();
var calendars = new SeatMap.Api.Services.Ekipo.Calendar.GoogleCalendarSync(store,db,tenant,calendarConfig,transport);
Check(calendars.Configured,"calendar requires complete configuration");
var startUrl = await calendars.Start(2);
var ticket = Uri.UnescapeDataString(new Uri(startUrl).Query.Split('=')[1]);
Check(await calendars.Authorize(ticket+"x") == null,"reject altered OAuth ticket");
var calendarAuth = await calendars.Authorize(ticket);
Check(calendarAuth != null && calendarAuth.Value.Url.Contains("code_challenge_method=S256"),"OAuth uses PKCE");
Check(await calendars.Authorize(ticket) == null,"browser handoff ticket single-use");
Check(!await calendars.Complete(ticket,"wrong-cookie","code"),"OAuth requires originating browser cookie");
Check(await calendars.Complete(ticket,calendarAuth!.Value.Cookie,"code"),"OAuth valid callback connects");
Check(!await calendars.Complete(ticket,calendarAuth.Value.Cookie,"code"),"OAuth callback cannot replay");
var stored = await calendars.Read(2);
Check(stored.RefreshToken != null && !stored.RefreshToken.Contains("fake-refresh"),"refresh token encrypted at rest");
var fixture = new EkipoWorkspace {
 Shifts = [new("night",2,new DateTime(2026,12,5),"22:00","06:00","Bar"),new("other",1,new DateTime(2026,12,5),"10:00","12:00","Kitchen")],
 LeaveRequests = [new("sickness",2,"Worker","sick",new DateOnly(2026,12,10),new DateOnly(2026,12,11),[],"approved",DateTime.UtcNow,"secret-medical-document"),
 new("pending",2,"Worker","paid",new DateOnly(2026,12,15),new DateOnly(2026,12,16),[],"pending",DateTime.UtcNow)]
};
var projection = SeatMap.Api.Services.Ekipo.Calendar.CalendarProjection.Build(fixture,2,"Casa");
Check(projection.Count==2,"calendar exports own shifts and only approved absence");
var projected = JsonSerializer.Serialize(projection);
Check(!projected.Contains("secret-medical") && !projected.Contains("sick") && !projected.Contains("Worker"),"calendar excludes clinical and identity details");
Check(projected.Contains("2026-12-06T06:00:00") && projected.Contains("2026-12-12"),"overnight shift and exclusive all-day end dates");
var workspaceRow = await store.Documents.SingleAsync(x=>x.Key=="ekipo.workspace.v1");
workspaceRow.Value = JsonSerializer.Serialize(fixture,new JsonSerializerOptions(JsonSerializerDefaults.Web)); await store.SaveChangesAsync();
await calendars.Sync(2);
Check(transport.Inserts == 2 && (await calendars.Read(2)).LastSyncedAt != null,"first sync creates calendar and two events");
await calendars.Sync(2);
Check(transport.Inserts == 2,"unchanged sync does not duplicate events");
fixture.Shifts.Clear(); workspaceRow.Value=JsonSerializer.Serialize(fixture,new JsonSerializerOptions(JsonSerializerDefaults.Web)); await store.SaveChangesAsync();
await calendars.Sync(2);
Check(transport.Deletes==1,"removed shift removes managed event");
fixture.LeaveRequests.Clear(); workspaceRow.Value=JsonSerializer.Serialize(fixture,new JsonSerializerOptions(JsonSerializerDefaults.Web)); await store.SaveChangesAsync();
transport.FailDelete=true; await calendars.Sync(2);
Check((await calendars.Read(2)).Status=="retry" && (await calendars.Read(2)).Events.Count==1,"failed deletion stays queued for retry");
transport.FailDelete=false; await calendars.Sync(2);
Check((await calendars.Read(2)).Events.Count==0,"retry reconciles cancelled absence");
transport.Revoked=true; await calendars.Sync(2);
Check((await calendars.Read(2)).Status=="reconnect","revoked Google grant asks for reconnection");
transport.Revoked=false;
await calendars.Disconnect(2);
Check((await calendars.Read(2)).RefreshToken==null,"disconnect removes stored credential");
var calls=transport.Calls; await calendars.Sync(2); Check(transport.Calls==calls,"disconnected calendar never calls Google");


context.Request.Headers.Remove("X-Idempotency-Key");
var trainingInput = new EkipoController.TrainingInput(null, null, "Bar onboarding", "bar", "Practice", [new("Open", "Prepare station", "https://example.com/manual.pdf"), new("Close", "Hand over", "")]);
Actor(2, "Waiter"); Check(await api.SaveTraining(trainingInput) is StatusCodeResult { StatusCode: 403 }, "staff cannot author training");
Actor(1, "Owner");
Check(await api.SaveTraining(trainingInput with { Steps = [new("X", "Y", "javascript:alert(1)")] }) is BadRequestObjectResult, "training rejects unsafe links");
var course = Body(await api.SaveTraining(trainingInput)).GetProperty("trainingCourses")[0];
var courseId = course.GetProperty("id").GetString()!;
var steps = course.GetProperty("steps").EnumerateArray().Select(x=>x.GetProperty("id").GetString()!).ToArray();
Actor(2, "Waiter");
Check(await api.CompleteTraining(courseId, new(1, steps[1])) is BadRequestResult, "training cannot skip stages");
Check(await api.CompleteTraining(courseId, new(1, steps[0])) is OkObjectResult, "training saves first stage");
Check(await api.CompleteTraining(courseId, new(1, steps[0])) is BadRequestResult, "training does not double count stage");
var trained = Body(await api.CompleteTraining(courseId, new(1, steps[1])));
Check(trained.GetProperty("trainingProgress")[0].GetProperty("status").GetString()=="review", "completed training awaits manager");
Check(await api.ReviewTraining(courseId,new(1,2,"approved",null)) is StatusCodeResult { StatusCode:403 },"staff cannot approve training");
Actor(1,"Owner");
Check(await api.ReviewTraining(courseId,new(1,2,"returned",null)) is BadRequestResult,"training return requires feedback");
Check(await api.ReviewTraining(courseId,new(1,2,"returned","Repeat handover")) is OkObjectResult,"manager returns training");
Actor(2,"Waiter");Check(await api.ResubmitTraining(courseId,new(1)) is OkObjectResult,"employee resubmits training");
Actor(1,"Owner");Check(await api.ReviewTraining(courseId,new(1,2,"approved",null)) is OkObjectResult,"manager signs off training");
await api.CompleteTraining(courseId,new(1,steps[0]));await api.CompleteTraining(courseId,new(1,steps[1]));
Check(await api.ReviewTraining(courseId,new(1,1,"approved",null)) is StatusCodeResult { StatusCode:403 },"manager cannot self-approve training");
Actor(2,"Waiter");Check(Body(await api.Get()).GetProperty("trainingProgress").EnumerateArray().All(x=>x.GetProperty("userId").GetInt32()==2),"staff training progress remains private");
Actor(1,"Owner");Check(await api.SaveTraining(trainingInput with { Id=courseId,Revision=1 }) is OkObjectResult,"editing creates training revision");
Check(await api.SaveTraining(trainingInput with { Id=courseId,Revision=1 }) is ConflictObjectResult,"stale training edit rejected");
Actor(2,"Waiter");Check(await api.CompleteTraining(courseId,new(1,steps[0])) is ConflictResult,"old training revision cannot be completed");

Console.WriteLine($"{checks} checks passed");

sealed class CalendarFake : HttpMessageHandler, IHttpClientFactory
{
 public int Inserts, Deletes, Calls;
 public bool FailDelete, Revoked;
 private readonly HashSet<string> ids = [];
 public HttpClient CreateClient(string name) => new(this, false);
 protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage req, CancellationToken ct)
 {
  Calls++; var path=req.RequestUri!.AbsolutePath; var code=System.Net.HttpStatusCode.OK; object body=new {};
  if(path=="/token" && Revoked) code=System.Net.HttpStatusCode.BadRequest;
  else if(path=="/token") body=new {access_token="fake-access",refresh_token="fake-refresh",scope=SeatMap.Api.Services.Ekipo.Calendar.GoogleCalendarSync.Scope};
  else if(path=="/calendar/v3/calendars") body=new {id="test-calendar"};
  else if(req.Method==HttpMethod.Post && path.EndsWith("/events")) {
    var data=JsonSerializer.Deserialize<JsonElement>(await req.Content!.ReadAsStringAsync(ct)); ids.Add(data.GetProperty("id").GetString()!); Inserts++;
  } else if(req.Method==HttpMethod.Put && !ids.Contains(path.Split('/').Last())) code=System.Net.HttpStatusCode.NotFound;
  else if(req.Method==HttpMethod.Delete && FailDelete) code=System.Net.HttpStatusCode.TooManyRequests;
  else if(req.Method==HttpMethod.Delete) {ids.Remove(path.Split('/').Last()); Deletes++;}
  return new HttpResponseMessage(code){Content=System.Net.Http.Json.JsonContent.Create(body)};
 }
}
