using System.Text.Json;
using System.Text.Json.Serialization;

namespace PhoneBox.Agent;

/// <summary>
/// Receives deliberately shared, already visible quota numbers. No provider requests or credentials.
/// One bounded reading per provider/window; an absent or expired reading stays unknown, not zero used.
/// </summary>
internal sealed class WebQuotaInbox
{
    internal const string PushPath = "/api/web-quota/submit";
    internal const long FreshMs = 15 * 60_000;
    private const int MaxBody = 4096;
    private const long MaxResetMs = 31L * 24 * 60 * 60 * 1000;
    private static readonly string[] Providers = ["chatgptweb", "geminiweb"];
    private static readonly Dictionary<string, string> Windows = new(StringComparer.Ordinal)
    {
        ["five-hour"] = "5-hour", ["weekly"] = "Weekly", ["daily"] = "Daily",
        ["general"] = "Usage", ["pro"] = "Pro", ["thinking"] = "Thinking",
        ["fast"] = "Fast", ["deep-research"] = "Deep Research",
    };
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow,
        MaxDepth = 8,
    };
    private readonly object _lock = new();
    private readonly Dictionary<(string Provider, string Window), (QuotaLimit Limit, long Received)> _readings = new();
    private string _authority = "";

    internal sealed record WebReading(string? Provider, string? Window, double? Remaining, long? ResetsAt);

    internal static bool ExtensionAllowed(CodexBarConfig cfg, string origin, string method, PathString path) =>
        method == "POST" && path.Equals(PushPath, StringComparison.Ordinal)
        && CameraFeeds.ExtensionOrigin(cfg.WebQuotaExtensionOrigin) is { } allowed
        && string.Equals(origin, allowed, StringComparison.Ordinal);

    private static bool Enabled(AgentConfig cfg, string id) =>
        cfg.CodexBar.Providers.Contains(id, StringComparer.Ordinal) || cfg.ShowsQuota(id);

    private void Reconcile(AgentConfig cfg)
    {
        var authority = CameraFeeds.ExtensionOrigin(cfg.CodexBar.WebQuotaExtensionOrigin) ?? "";
        if (_authority != authority)
        {
            _readings.Clear();
            _authority = authority;
        }
        foreach (var key in _readings.Keys.Where(k => !Enabled(cfg, k.Provider)).ToArray())
            _readings.Remove(key);
    }

    internal bool Push(AgentConfig cfg, string origin, WebReading reading, long now)
    {
        if (!ExtensionAllowed(cfg.CodexBar, origin, "POST", new PathString(PushPath))
            || reading.Provider is not { } provider || !Providers.Contains(provider, StringComparer.Ordinal)
            || reading.Window is not { } window || !Windows.TryGetValue(window, out var label)
            || reading.Remaining is not { } left || !double.IsFinite(left) || left < 0 || left > 100
            || (reading.ResetsAt is { } reset && (reset <= now || reset > now + MaxResetMs))
            || !Enabled(cfg, provider))
            return false;
        var used = 100 - left;
        var severity = used >= 95 ? "critical" : used >= 80 ? "warning" : "normal";
        var limit = new QuotaLimit(label, used, reading.ResetsAt, null, severity);
        lock (_lock)
        {
            Reconcile(cfg);
            _readings[(provider, window)] = (limit, now);
        }
        return true;
    }

    internal IReadOnlyList<QuotaProvider> Snapshot(AgentConfig cfg, long now)
    {
        lock (_lock)
        {
            Reconcile(cfg);
            var result = new List<QuotaProvider>();
            foreach (var id in Providers.Where(p => Enabled(cfg, p)))
            {
                var name = id == "chatgptweb" ? "ChatGPT Web" : "Gemini Web";
                var rows = Windows.Keys.Where(w => _readings.ContainsKey((id, w)))
                    .Select(w => _readings[(id, w)]).ToArray();
                var fresh = rows.Where(r => now >= r.Received && now - r.Received < FreshMs
                    && (r.Limit.ResetsAt is not { } reset || now < reset)).ToArray();
                var updated = rows.Length == 0 ? (long?)null : rows.Max(r => r.Received);
                var error = _authority.Length == 0 ? "Link web quota extension in Settings"
                    : rows.Length == 0 ? "Sync the Usage page"
                    : fresh.Length != rows.Length ? "Some readings expired; sync again" : null;
                result.Add(new QuotaProvider(id, name, "Web snapshot", fresh.Select(r => r.Limit).ToArray(),
                    null, updated, error, Source: "web-usage"));
            }
            return result;
        }
    }

    internal async Task<IResult> ReceiveAsync(HttpRequest req, ConfigStore cfg, CancellationToken ct, Action? onAccepted = null)
    {
        if (!req.HasJsonContentType()) return Results.StatusCode(415);
        if (req.ContentLength > MaxBody) return Results.StatusCode(413);
        // Content-Length is optional. Bound the stream too, before parsing.
        using var buffer = new MemoryStream();
        var block = new byte[1024];
        int n;
        while ((n = await req.Body.ReadAsync(block.AsMemory(), ct)) > 0)
        {
            if (buffer.Length + n > MaxBody) return Results.StatusCode(413);
            buffer.Write(block, 0, n);
        }
        WebReading? reading;
        try { reading = JsonSerializer.Deserialize<WebReading>(buffer.ToArray(), Json); }
        catch (JsonException) { return Results.BadRequest(new { error = "Invalid web quota reading" }); }
        if (reading is null || !Push(cfg.Get(), req.Headers.Origin.ToString(), reading, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()))
            return Results.BadRequest(new { error = "Check the extension ID, enabled provider, percentage and reset time" });
        onAccepted?.Invoke(); // Wake the phone's live stream only after a valid local reading.
        return Results.Json(new { ok = true });
    }
}
