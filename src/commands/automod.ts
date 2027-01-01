import {
  AutoModerationRuleTriggerType,
  ContainerBuilder,
  MessageFlags,
  SeparatorBuilder,
  SlashCommandBuilder,
  TextDisplayBuilder,
  type AutoModerationRule,
  type Guild
} from "discord.js";
import {
  automodRules,
  caseExpiryMs,
  foundershipPingBypassRoleId,
  nukeLimits,
  nukeWindowMs,
  raidJoinCount,
  raidJoinWindowMs,
  raidMinAccountAgeMs,
  spamCapsMinLetters,
  spamCapsShare,
  spamEmojiCount,
  spamLineCount,
  spamMessageCount,
  spamPunishCount,
  spamPunishWindowMs,
  spamRepeatCount,
  spamRepeatWindowMs,
  spamTimeoutMs,
  spamWindowMs,
  timeoutAlertCount,
  timeoutBanCount,
  warningTimeouts
} from "../config/staffManagement.js";
import { countCasesByModerator } from "../database/moderationRepository.js";
import { canUseModeration } from "../staff/permissions.js";
import { asMessageEditOptions, errorContainer, noPermissionContainer } from "../utils/containers.js";
import { timeoutName } from "./moderation.js";
import type { SlashCommand } from "./types.js";

const expiryDays = caseExpiryMs / (24 * 60 * 60_000);

function whatIsBlocked(rule: AutoModerationRule): string {
  const { keywordFilter, mentionTotalLimit } = rule.triggerMetadata;

  switch (rule.triggerType) {
    case AutoModerationRuleTriggerType.MentionSpam:
      return `${(mentionTotalLimit ?? 0) + 1} or more pings in one message`;
    case AutoModerationRuleTriggerType.KeywordPreset:
      return "Words on Discord's own list";
    default:
      return `${keywordFilter.length} words and phrases`;
  }
}

function ruleLines(rules: Map<string, AutoModerationRule>): string[] {
  return automodRules.map(({ ruleId, name, blocks, timeoutMs }) => {
    const rule = rules.get(ruleId);

    if (!rule) {
      return `**${name}:** Not found in Server Settings`;
    }

    const punishment = timeoutMs ? `${timeoutName(timeoutMs)} and a warning` : "Warning";
    return `**${name}:** ${rule.enabled ? "On" : "Off"}\n${blocks ?? whatIsBlocked(rule)}\nPunishment: ${punishment}`;
  });
}

async function automodContainer(guild: Guild): Promise<ContainerBuilder> {
  const since = new Date(Date.now() - caseExpiryMs);
  const count = (action: string) => countCasesByModerator(guild.id, guild.client.user.id, action, since);
  const [rules, warnings, timeouts, bans] = await Promise.all([
    guild.autoModerationRules.fetch(),
    count("warn"),
    count("timeout"),
    count("ban")
  ]);
  const sections = [
    "## AutoMod\nWhat the bot and Discord block automatically.",
    [
      "### Rules",
      [
        ...ruleLines(rules),
        `**Spam:** On, not in staff or partnership channels\n${[
          `${spamMessageCount} messages in ${spamWindowMs / 1_000} seconds`,
          `The same message ${spamRepeatCount} times in ${spamRepeatWindowMs / 1_000} seconds`,
          `${spamEmojiCount} or more emojis in one message`,
          `${spamLineCount} or more lines in one message`,
          `${spamCapsMinLetters} or more letters with at least ${spamCapsShare * 100}% in capitals`
        ]
          .map((line) => `- ${line}`)
          .join("\n")}\nPunishment: Messages deleted and a warning in the chat. ${spamPunishCount} times in ${spamPunishWindowMs / 60_000} minutes: ${timeoutName(spamTimeoutMs)} and a warning`,
        `**Foundership pings:** On\nPinging Foundership outside tickets. Staff and <@&${foundershipPingBypassRoleId}> are allowed to.\nPunishment: Warning`
      ].join("\n\n")
    ].join("\n"),
    [
      "### Punishments",
      ...warningTimeouts.map(({ warnings: amount, timeoutMs }) => `**${amount} warnings:** ${timeoutName(timeoutMs)}`),
      `**${timeoutAlertCount} timeouts:** HR is alerted`,
      `**${timeoutBanCount} timeouts:** Permanent ban`,
      `Warnings and timeouts stop counting after ${expiryDays} days. Warnings from \`/warn\` and timeouts from \`/timeout\` count too.`
    ].join("\n"),
    [
      "### Anti-Nuke and Anti-Raid",
      `**Anti-nuke:** Staff who do one of these within ${nukeWindowMs / 1_000} seconds lose their staff roles:`,
      ...Object.values(nukeLimits).map(({ limit, label }) => `- ${label}: ${limit}`),
      `**Anti-raid:** When ${raidJoinCount} people join within ${raidJoinWindowMs / 1_000} seconds, invites are paused and accounts less than ${raidMinAccountAgeMs / 86_400_000} days old are kicked.`
    ].join("\n"),
    [
      `### Given by the bot in the last ${expiryDays} days`,
      `**Warnings:** ${warnings}`,
      `**Timeouts:** ${timeouts}`,
      `**Bans:** ${bans}`
    ].join("\n"),
    [
      "### More info",
      "Board of Executives and over, and admins, are not punished.",
      "See a member's cases with `/modlookup`. Remove a warning with `/unwarn`.",
      "The blocked words are changed in **Server Settings > AutoMod**."
    ].join("\n")
  ];
  const container = new ContainerBuilder();

  sections.forEach((section, index) => {
    if (index > 0) {
      container.addSeparatorComponents(new SeparatorBuilder());
    }

    container.addTextDisplayComponents(new TextDisplayBuilder().setContent(section));
  });

  return container;
}

export const automodCommand: SlashCommand = {
  data: new SlashCommandBuilder().setName("automod").setDescription("See the AutoMod rules and punishments."),
  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    if (!interaction.inGuild() || !interaction.guild) {
      await interaction.editReply(
        asMessageEditOptions(errorContainer("AutoMod", "This command can only be used in a server."))
      );
      return;
    }

    const member = await interaction.guild.members.fetch(interaction.user.id);

    if (!canUseModeration(member)) {
      await interaction.editReply(asMessageEditOptions(noPermissionContainer()));
      return;
    }

    await interaction.editReply(
      asMessageEditOptions({ components: [await automodContainer(interaction.guild)], flags: MessageFlags.IsComponentsV2 })
    );
  }
};
