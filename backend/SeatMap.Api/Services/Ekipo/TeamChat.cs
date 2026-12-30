namespace SeatMap.Api.Services.Ekipo;

public sealed class TeamRoom
{
    public string Id { get; set; } = Guid.NewGuid().ToString();
    public string Name { get; set; } = "";
    public string Icon { get; set; } = "💬";
    public string? Photo { get; set; }
    public int Revision { get; set; } = 1;
    public bool Direct { get; set; }
    public bool Everyone { get; set; }
    public bool Restricted { get; set; }
    public bool Archived { get; set; }
    public string? Pin { get; set; }
    public int[] Members { get; set; } = [];
    public int[] Admins { get; set; } = [];
    public string[] Roles { get; set; } = [];
    public HashSet<int> Muted { get; set; } = [];
    public Dictionary<int, DateTime> Seen { get; set; } = [];

    public bool Includes(int id, string role) => Direct ? Members.Contains(id) :
        Everyone || role is "Owner" or "Developer" || Members.Contains(id) || Roles.Contains(role);
    public bool Moderates(int id, string role) => !Direct && Includes(id, role) &&
        (role is "Owner" or "Developer" || Admins.Contains(id) || (Id == "news" && role == "Administrator"));
    public static List<TeamRoom> Defaults() => [
        new(){Id="general",Name="Общ чат",Everyone=true},
        new(){Id="news",Name="Обяви",Icon="📢",Everyone=true,Restricted=true},
        new(){Id="kitchen",Name="Кухня",Icon="🍳",Roles=["Kitchen"]},
        new(){Id="floor",Name="Зала",Icon="🍽️",Roles=["Waiter","Administrator"]},
        new(){Id="bar",Name="Бар",Icon="🍸",Roles=["Bar"]},
        new(){Id="lead",Name="Ръководство",Icon="🔐",Roles=["Administrator"]}
    ];
}
