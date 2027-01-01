import {
  DiscordAPIError,
  MessageFlags,
  RESTJSONErrorCodes,
  SlashCommandBuilder,
  escapeMarkdown,
  type GuildMember
} from "discord.js";
import { findModerationCase, markWarningRemoved } from "../database/moderationRepository.js";
import { logger } from "../logger.js";
import { canModerateTarget, canUseModeration } from "../staff/permissions.js";
import {
  asMessageEditOptions,
  chainOfCommandDeniedContainer,
  confirmationContainer,
  errorContainer,
  noPermissionContainer
} from "../utils/containers.js";
import { emojis } from "../utils/emojis.js";
import { recordModerationCase } from "./moderation.js";
import type { SlashCommand } from "./types.js";

const title = "Remove Warning";

export const unwarnCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("unwarn")
    .setDescription("Remove a warning. Find the case ID with /modlookup.")
    .addIntegerOption((option) =>
      option.setName("case").setDescription("The case ID of the warning.").setMinValue(1).setRequired(true)
    )
    .addStringOption((option) =>
      option.setName("reason").setDescription("The reason.").setMinLength(3).setMaxLength(400).setRequired(true)
    ),
  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const deny = (description: string) => interaction.editReply(asMessageEditOptions(errorContainer(title, description)));

    if (!interaction.inGuild() || !interaction.guild) {
      await deny("This command can only be used in a server.");
      return;
    }

    const { guild } = interaction;
    const issuer = await guild.members.fetch(interaction.user.id);

    if (!canUseModeration(issuer)) {
      await interaction.editReply(asMessageEditOptions(noPermissionContainer()));
      return;
    }

    const caseNumber = interaction.options.getInteger("case", true);
    const reason = interaction.options.getString("reason", true);

    try {
      const warning = await findModerationCase(guild.id, caseNumber);

      if (warning?.action !== "warn") {
        await deny(warning ? "That case is not a warning." : "That case does not exist.");
        return;
      }

      if (warning.removedBy) {
        await deny("That warning has already been removed.");
        return;
      }

      if (warning.userId === interaction.user.id) {
        await deny("You cannot remove your own warning.");
        return;
      }

      const member = await guild.members
        .fetch({ user: warning.userId, force: true })
        .catch((error: unknown): GuildMember | null => {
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

      if (!(await markWarningRemoved(guild.id, caseNumber, interaction.user.id))) {
        await deny("That warning has already been removed.");
        return;
      }

      await interaction.editReply(
        asMessageEditOptions(
          confirmationContainer(`${emojis.rulebook} <@${warning.userId}>'s warning has been removed.`)
        )
      );

      // Discord blocks DMs to people who have left the server.
      const dm = member
        ? await member
            .send({
              content: [
                `${emojis.rulebook} Your warning has been removed in **${escapeMarkdown(guild.name)}**.`,
                `**Warning:** ${warning.reason}`,
                `**Reason:** ${reason}`
              ].join("\n"),
              allowedMentions: { parse: [] }
            })
            .catch((error: unknown) => {
              logger.warn("Moderation DM could not be sent", { command: "unwarn", targetId: warning.userId, error });
              return null;
            })
        : null;

      await recordModerationCase(guild, {
        guildId: guild.id,
        action: "unwarn",
        userId: warning.userId,
        moderatorId: interaction.user.id,
        reason: `${reason} (warning case #${caseNumber})`,
        durationMs: null,
        dmSent: dm !== null,
        createdAt: new Date()
      });
    } catch (error) {
      logger.error("Unwarn command failed", { caseNumber, error });
      await deny("The action could not be completed. Check the server log for details.");
    }
  }
};
