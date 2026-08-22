import { MessageFlags, SlashCommandBuilder } from "discord.js";
import { clearAfk, findAfk } from "../database/afkRepository.js";
import { restoreAfkNickname } from "../staff/afkNicknames.js";
import { canManageAfk } from "../staff/permissions.js";
import {
  afkClearedContainer,
  asMessageCreateOptions,
  asMessageEditOptions,
  errorContainer,
  successContainer
} from "../utils/containers.js";
import type { SlashCommand } from "./types.js";

export const endAfkCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("endafk")
    .setDescription("Remove another member's AFK status.")
    .addUserOption((option) =>
      option
        .setName("user")
        .setDescription("The member whose AFK status should be removed.")
        .setRequired(true)
    ),
  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    if (!interaction.inGuild() || !interaction.guild || !interaction.guildId) {
      await interaction.editReply(asMessageEditOptions(errorContainer("AFK", "This command can only be used in a server.")));
      return;
    }

    const issuerMember = await interaction.guild.members.fetch(interaction.user.id);

    if (!canManageAfk(issuerMember)) {
      await interaction.editReply(asMessageEditOptions(errorContainer("AFK", "Only Management and above can use this command.")));
      return;
    }

    const targetUser = interaction.options.getUser("user", true);

    if (targetUser.id === interaction.user.id) {
      await interaction.editReply(asMessageEditOptions(errorContainer("AFK", "You cannot remove your own AFK status with this command.")));
      return;
    }

    const afkStatus = await findAfk(interaction.guildId, targetUser.id);

    if (!afkStatus) {
      await interaction.editReply(asMessageEditOptions(errorContainer("AFK", "That member is not currently AFK.")));
      return;
    }

    const targetMember = await interaction.guild.members.fetch(targetUser.id).catch(() => null);

    if (!targetMember) {
      await clearAfk(interaction.guildId, targetUser.id);
      await interaction.editReply(
        asMessageEditOptions(successContainer("AFK", `<@${targetUser.id}>'s AFK status was removed, but they are no longer in the server.`))
      );
      return;
    }

    const nicknameRestored = await restoreAfkNickname(targetMember, afkStatus.previousNickname);

    if (!nicknameRestored) {
      await interaction.editReply(
        asMessageEditOptions(errorContainer("AFK", "I could not restore that member's nickname. Check my role position and Manage Nicknames permission."))
      );
      return;
    }

    await clearAfk(interaction.guildId, targetUser.id);

    await interaction.editReply(
      asMessageEditOptions(successContainer("AFK", `<@${targetUser.id}>'s AFK status has been removed.`))
    );

    await targetMember.send(asMessageCreateOptions(afkClearedContainer({
      reason: afkStatus.reason,
      createdAt: afkStatus.createdAt
    }))).catch(() => null);
  }
};
