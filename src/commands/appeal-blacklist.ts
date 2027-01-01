import {
  ContainerBuilder,
  DiscordAPIError,
  MessageFlags,
  RESTJSONErrorCodes,
  SeparatorBuilder,
  SlashCommandBuilder,
  TextDisplayBuilder,
  type GuildMember
} from "discord.js";
import {
  addToAppealBlacklist,
  findAppealBlacklist,
  removeFromAppealBlacklist,
  type AppealBlacklistDocument
} from "../database/banAppealRepository.js";
import { canModerateTarget, canManageBanAppeals } from "../staff/permissions.js";
import {
  asMessageEditOptions,
  chainOfCommandDeniedContainer,
  confirmationContainer,
  errorContainer,
  noPermissionContainer
} from "../utils/containers.js";
import { toDiscordTimestamp } from "../utils/discordTime.js";
import { recordModerationCase } from "./moderation.js";
import type { SlashCommand } from "./types.js";

const title = "Appeal Blacklist";
// Discord allows 4000 characters of text in one message.
const maxListLength = 3_500;

function listContainer(entries: AppealBlacklistDocument[]): ContainerBuilder {
  const lines: string[] = [];

  for (const { userId, reason, addedBy, createdAt } of entries) {
    const line = `<@${userId}> (${userId})\n**Reason:** ${reason}\n**Added By:** <@${addedBy}> ${toDiscordTimestamp(createdAt, "R")}`;

    if (lines.join("\n\n").length + line.length > maxListLength) {
      lines.push(`And ${entries.length - lines.length} more.`);
      break;
    }

    lines.push(line);
  }

  return new ContainerBuilder()
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(`## ${title}\nThese people cannot appeal a ban.`))
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(lines.join("\n\n") || "Nobody is blacklisted."));
}

export const appealBlacklistCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("appeal-blacklist")
    .setDescription("Stop people from appealing a ban.")
    .addSubcommand((subcommand) =>
      subcommand
        .setName("add")
        .setDescription("Stop a user from appealing a ban.")
        .addUserOption((option) => option.setName("user").setDescription("The user, or their user ID.").setRequired(true))
        .addStringOption((option) =>
          option.setName("reason").setDescription("The reason.").setMinLength(3).setMaxLength(400).setRequired(true)
        )
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName("remove")
        .setDescription("Let a user appeal a ban again.")
        .addUserOption((option) => option.setName("user").setDescription("The user, or their user ID.").setRequired(true))
        .addStringOption((option) =>
          option.setName("reason").setDescription("The reason.").setMinLength(3).setMaxLength(400).setRequired(true)
        )
    )
    .addSubcommand((subcommand) => subcommand.setName("list").setDescription("See who cannot appeal a ban.")),
  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const deny = (description: string) => interaction.editReply(asMessageEditOptions(errorContainer(title, description)));

    if (!interaction.inGuild() || !interaction.guild) {
      await deny("This command can only be used in a server.");
      return;
    }

    const { guild } = interaction;
    const issuer = await guild.members.fetch(interaction.user.id);

    if (!canManageBanAppeals(issuer)) {
      await interaction.editReply(asMessageEditOptions(noPermissionContainer()));
      return;
    }

    const subcommand = interaction.options.getSubcommand();

    if (subcommand === "list") {
      await interaction.editReply(
        asMessageEditOptions({
          components: [listContainer(await findAppealBlacklist(guild.id))],
          flags: MessageFlags.IsComponentsV2
        })
      );
      return;
    }

    const user = interaction.options.getUser("user", true);
    const reason = interaction.options.getString("reason", true);

    if (user.id === interaction.user.id || user.bot) {
      await deny("You cannot use this command on yourself or on a bot.");
      return;
    }

    const member = await guild.members.fetch({ user: user.id, force: true }).catch((error: unknown): GuildMember | null => {
      // Any other failure must stop here, or the Chain of Command check could be skipped.
      if (error instanceof DiscordAPIError && error.code === RESTJSONErrorCodes.UnknownMember) {
        return null;
      }

      throw error;
    });
    const chainResult = member ? canModerateTarget(issuer, member) : null;

    if (chainResult && !chainResult.allowed) {
      await interaction.editReply(
        asMessageEditOptions(
          chainOfCommandDeniedContainer({
            reason: chainResult.reason ?? "Chain of Command denied this action.",
            issuerRankName: chainResult.issuerRank?.name ?? "Not configured",
            targetRankName: chainResult.targetRank?.name ?? "Not configured"
          })
        )
      );
      return;
    }

    const adding = subcommand === "add";
    const createdAt = new Date();
    const changed = adding
      ? await addToAppealBlacklist({ guildId: guild.id, userId: user.id, reason, addedBy: interaction.user.id, createdAt })
      : await removeFromAppealBlacklist(guild.id, user.id);

    if (!changed) {
      await deny(adding ? "That user is already blacklisted from appeals." : "That user is not blacklisted from appeals.");
      return;
    }

    await interaction.editReply(
      asMessageEditOptions(confirmationContainer(`<@${user.id}> ${adding ? "can no longer" : "can now"} appeal a ban.`))
    );
    await recordModerationCase(guild, {
      guildId: guild.id,
      action: adding ? "appealblacklist" : "appealunblacklist",
      userId: user.id,
      moderatorId: interaction.user.id,
      reason,
      durationMs: null,
      dmSent: null,
      createdAt
    });
  }
};
