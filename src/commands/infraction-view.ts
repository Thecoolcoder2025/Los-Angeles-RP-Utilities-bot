import { MessageFlags, SlashCommandBuilder } from "discord.js";
import { findInfractionByCaseNumber } from "../database/infractionRepository.js";
import { canViewInfractions } from "../staff/permissions.js";
import { asMessageEditOptions, errorContainer, infractionViewContainer } from "../utils/containers.js";
import type { SlashCommand } from "./types.js";

export const infractionViewCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("infraction-view")
    .setDescription("View a specific infraction case.")
    .addIntegerOption((option) =>
      option.setName("case").setDescription("The infraction case number.").setMinValue(1).setRequired(true)
    ),
  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    if (!interaction.inGuild() || !interaction.guild) {
      await interaction.editReply(asMessageEditOptions(errorContainer("STAFF INFRACTION", "This command can only be used in a server.")));
      return;
    }

    const member = await interaction.guild.members.fetch(interaction.user.id);

    if (!canViewInfractions(member)) {
      await interaction.editReply(asMessageEditOptions(errorContainer("STAFF INFRACTION", "You do not have permission to view infraction records.")));
      return;
    }

    const infraction = await findInfractionByCaseNumber(interaction.options.getInteger("case", true));

    if (!infraction) {
      await interaction.editReply(asMessageEditOptions(errorContainer("STAFF INFRACTION", "That case does not exist.")));
      return;
    }

    await interaction.editReply(asMessageEditOptions(infractionViewContainer(infraction)));
  }
};
