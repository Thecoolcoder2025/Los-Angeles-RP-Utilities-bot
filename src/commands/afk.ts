import { MessageFlags, SlashCommandBuilder } from "discord.js";
import { setAfk } from "../database/afkRepository.js";
import { applyAfkNickname } from "../staff/afkNicknames.js";
import { afkSetContainer, asMessageEditOptions, errorContainer } from "../utils/containers.js";
import type { SlashCommand } from "./types.js";

const defaultReason = "AFK";

export const afkCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("afk")
    .setDescription("Set your AFK status.")
    .addStringOption((option) =>
      option
        .setName("reason")
        .setDescription("Optional AFK reason.")
        .setMinLength(1)
        .setMaxLength(300)
        .setRequired(false)
    ),
  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    if (!interaction.inGuild() || !interaction.guild || !interaction.guildId) {
      await interaction.editReply(asMessageEditOptions(errorContainer("AFK", "This command can only be used in a server.")));
      return;
    }

    const reason = interaction.options.getString("reason")?.trim() || defaultReason;
    const member = await interaction.guild.members.fetch(interaction.user.id);

    await setAfk({
      guildId: interaction.guildId,
      userId: interaction.user.id,
      reason,
      previousNickname: member.nickname
    });

    await applyAfkNickname(member);

    await interaction.editReply(asMessageEditOptions(afkSetContainer(reason)));
  }
};
