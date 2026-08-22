import { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { canManageNicknames } from "../staff/permissions.js";
import { asMessageEditOptions, errorContainer, successContainer } from "../utils/containers.js";
import type { SlashCommand } from "./types.js";

export const nickCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("nick")
    .setDescription("Change a member's server nickname.")
    .addUserOption((option) => option.setName("member").setDescription("The member to rename.").setRequired(true))
    .addStringOption((option) =>
      option
        .setName("nickname")
        .setDescription("The new nickname.")
        .setMinLength(1)
        .setMaxLength(32)
        .setRequired(true)
    ),
  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    if (!interaction.inGuild() || !interaction.guild) {
      await interaction.editReply(asMessageEditOptions(errorContainer("NICKNAME", "This command can only be used in a server.")));
      return;
    }

    const issuerMember = await interaction.guild.members.fetch(interaction.user.id);

    if (!canManageNicknames(issuerMember)) {
      await interaction.editReply(asMessageEditOptions(errorContainer("NICKNAME", "You do not have permission to use this command.")));
      return;
    }

    const botMember = interaction.guild.members.me ?? (await interaction.guild.members.fetchMe());

    if (!botMember.permissions.has(PermissionFlagsBits.ManageNicknames)) {
      await interaction.editReply(asMessageEditOptions(errorContainer("NICKNAME", "The bot needs the Manage Nicknames permission.")));
      return;
    }

    const targetUser = interaction.options.getUser("member", true);
    const nickname = interaction.options.getString("nickname", true).trim();
    const targetMember = await interaction.guild.members.fetch(targetUser.id).catch(() => null);

    if (!targetMember) {
      await interaction.editReply(asMessageEditOptions(errorContainer("NICKNAME", "That member could not be found in this server.")));
      return;
    }

    if (!targetMember.manageable) {
      await interaction.editReply(
        asMessageEditOptions(errorContainer("NICKNAME", "I cannot change that member's nickname because of Discord role hierarchy."))
      );
      return;
    }

    await targetMember.setNickname(nickname, `Nickname changed by ${interaction.user.tag} (${interaction.user.id})`);
    await interaction.editReply(asMessageEditOptions(successContainer("NICKNAME", `<@${targetMember.id}> is now named **${nickname}**.`)));
  }
};
