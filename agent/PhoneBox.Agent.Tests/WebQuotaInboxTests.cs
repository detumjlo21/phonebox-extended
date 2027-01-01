using Microsoft.AspNetCore.Http;
using PhoneBox.Agent;
using Xunit;

public sealed class WebQuotaInboxTests
{
    private const string Allowed = "chrome-extension://abcdefghijklmnopabcdefghijklmnop";
    private const string Other = "chrome-extension://ponmlkjihgfedcbaponmlkjihgfedcba";
    private const long Now = 1_800_000_000_000;
    private static AgentConfig Config() => new()
    {
        CodexBar = new() { Providers = ["chatgptweb", "geminiweb"], WebQuotaExtensionOrigin = Allowed },
    };

    [Fact]
    public void OnlyExplicitLocalSubmissionPathAndMatchingExtension()
    {
        var c = Config().CodexBar;
        Assert.True(WebQuotaInbox.ExtensionAllowed(c, Allowed, "POST", new PathString(WebQuotaInbox.PushPath)));
        Assert.False(WebQuotaInbox.ExtensionAllowed(c, Other, "POST", new PathString(WebQuotaInbox.PushPath)));
        Assert.False(WebQuotaInbox.ExtensionAllowed(c, Allowed, "GET", new PathString(WebQuotaInbox.PushPath)));
        Assert.False(WebQuotaInbox.ExtensionAllowed(c, Allowed, "POST", new PathString("/api/settings")));
        c.WebQuotaExtensionOrigin = "";
        Assert.False(WebQuotaInbox.ExtensionAllowed(c, Allowed, "POST", new PathString(WebQuotaInbox.PushPath)));
    }

    [Fact]
    public void KeepsSeparateProviderWindowsAndNeverInventsQuotaAfterExpiryOrReset()
    {
        var c = Config();
        var inbox = new WebQuotaInbox();
        Assert.All(inbox.Snapshot(c, Now), p => Assert.Empty(p.Limits));
        Assert.True(inbox.Push(c, Allowed, new("chatgptweb", "five-hour", 72, Now + 60_000), Now));
        Assert.True(inbox.Push(c, Allowed, new("chatgptweb", "weekly", 61, null), Now));
        Assert.True(inbox.Push(c, Allowed, new("geminiweb", "five-hour", 25, null), Now));
        var cards = inbox.Snapshot(c, Now);
        Assert.Equal(new[] { 28d, 39d }, cards.First(p => p.Id == "chatgptweb").Limits.Select(l => l.Percent));
        Assert.Equal(75d, Assert.Single(cards.First(p => p.Id == "geminiweb").Limits).Percent);
        Assert.Equal(new[] { 39d }, inbox.Snapshot(c, Now + 60_000).First(p => p.Id == "chatgptweb").Limits.Select(l => l.Percent));
        Assert.All(inbox.Snapshot(c, Now + WebQuotaInbox.FreshMs), p => { Assert.Empty(p.Limits); Assert.NotNull(p.Error); });
    }

    [Fact]
    public void RejectsWrongProviderWindowPercentOriginAndInvalidReset()
    {
        var c = Config();
        var inbox = new WebQuotaInbox();
        Assert.False(inbox.Push(c, Other, new("chatgptweb", "general", 72, null), Now));
        Assert.False(inbox.Push(c, Allowed, new("codex", "general", 72, null), Now));
        Assert.False(inbox.Push(c, Allowed, new("geminiweb", "custom", 72, null), Now));
        Assert.False(inbox.Push(c, Allowed, new("geminiweb", "general", null, null), Now));
        Assert.False(inbox.Push(c, Allowed, new("geminiweb", "general", double.NaN, null), Now));
        Assert.False(inbox.Push(c, Allowed, new("geminiweb", "general", 101, null), Now));
        Assert.False(inbox.Push(c, Allowed, new("geminiweb", "general", -1, null), Now));
        Assert.False(inbox.Push(c, Allowed, new("geminiweb", "general", 50, Now), Now));
        Assert.False(inbox.Push(c, Allowed, new("geminiweb", "general", 50, long.MaxValue), Now));
        Assert.All(inbox.Snapshot(c, Now), p => Assert.Empty(p.Limits));
    }

    [Fact]
    public void RevocationClearsReadingsAndProviderOptOutStopsSubmissions()
    {
        var c = Config();
        var inbox = new WebQuotaInbox();
        Assert.True(inbox.Push(c, Allowed, new("geminiweb", "general", 80, null), Now));
        c.CodexBar.WebQuotaExtensionOrigin = "";
        Assert.All(inbox.Snapshot(c, Now), p => Assert.Empty(p.Limits));
        c.CodexBar.WebQuotaExtensionOrigin = Allowed;
        Assert.All(inbox.Snapshot(c, Now), p => Assert.Empty(p.Limits));
        c.CodexBar.Providers = ["chatgptweb"];
        Assert.False(inbox.Push(c, Allowed, new("geminiweb", "general", 80, null), Now));
        Assert.Equal("chatgptweb", Assert.Single(inbox.Snapshot(c, Now)).Id);
    }
}
