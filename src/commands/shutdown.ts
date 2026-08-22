import { MessageFlags, SlashCommandBuilder } from "discord.js";
import { logger } from "../logger.js";
import { canUseSayCommand } from "../staff/permissions.js";
import { asMessageEditOptions, errorContainer } from "../utils/containers.js";
import type { SlashCommand } from "./types.js";

export const shutdownCommand: SlashCommand = {
  data: new SlashCommandBuilder().setName("shutdown").setDescription("Shut down the bot. Foundership only."),
  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    if (!interaction.inGuild() || !interaction.guild) {
      await interaction.editReply(asMessageEditOptions(errorContainer("SHUTDOWN", "This command can only be used in a server.")));
      return;
    }

    const member = await interaction.guild.members.fetch(interaction.user.id);

    if (!canUseSayCommand(member)) {
      await interaction.editReply(asMessageEditOptions(errorContainer("SHUTDOWN", "Only Foundership can use this command.")));
      return;
    }

    logger.warn("Shutdown command accepted", {
      userId: interaction.user.id,
      guildId: interaction.guildId
    });

    await interaction.editReply("Bot is shutting down.");

    setTimeout(() => {
      process.kill(process.pid, "SIGTERM");
    }, 750);
  }
};
