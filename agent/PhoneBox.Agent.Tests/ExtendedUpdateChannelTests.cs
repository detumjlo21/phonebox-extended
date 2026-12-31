using PhoneBox.Agent;
using Xunit;

public class ExtendedUpdateChannelTests
{
    [Theory]
    [InlineData("ersinkoc/phonebox")]
    [InlineData("other/repository")]
    [InlineData("")]
    public void MigratingOldChannelCannotInstallAnUnrelatedRelease(string oldRepo)
    {
        var c = new AgentConfig { Updates = new UpdateConfig { Repo = oldRepo, Auto = true } };
        ConfigStore.Normalize(c);
        Assert.Equal(UpdateConfig.ExtendedReleaseRepo, c.Updates.Repo);
        Assert.False(c.Updates.Auto);
    }

    [Fact]
    public void ExtendedChannelPreservesExplicitAutomaticUpdateChoice()
    {
        Assert.False(new UpdateConfig().Auto);
        var c = new AgentConfig { Updates = new UpdateConfig { Auto = true } };
        ConfigStore.Normalize(c);
        Assert.Equal("detumjlo21/phonebox-extended", c.Updates.Repo);
        Assert.True(c.Updates.Auto);
    }
}
