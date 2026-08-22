import { MessageFlags, SlashCommandBuilder } from "discord.js";
import { chainOfCommand } from "../config/staffManagement.js";
import { findPromotionByCaseNumber } from "../database/promotionRepository.js";
import { canViewPromotions } from "../staff/permissions.js";
import { asMessageEditOptions, errorContainer, promotionContainer } from "../utils/containers.js";
import type { SlashCommand } from "./types.js";

function rankName(roleId: string): string {
  return chainOfCommand.find((rank) => rank.roleId === roleId)?.name ?? `<@&${roleId}>`;
}

export const promotionViewCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("promotion-view")
    .setDescription("View a specific promotion case.")
    .addIntegerOption((option) => option.setName("case").setDescription("The promotion case number.").setMinValue(1).setRequired(true)),
  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    if (!interaction.inGuild() || !interaction.guild) {
      await interaction.editReply(asMessageEditOptions(errorContainer("STAFF PROMOTION", "This command can only be used in a server.")));
      return;
    }

    const member = await interaction.guild.members.fetch(interaction.user.id);

    if (!canViewPromotions(member)) {
      await interaction.editReply(asMessageEditOptions(errorContainer("STAFF PROMOTION", "You do not have permission to view promotion records.")));
      return;
    }

    const promotion = await findPromotionByCaseNumber(interaction.options.getInteger("case", true));

    if (!promotion) {
      await interaction.editReply(asMessageEditOptions(errorContainer("STAFF PROMOTION", "That case does not exist.")));
      return;
    }

    await interaction.editReply(asMessageEditOptions(promotionContainer(promotion, rankName(promotion.newRankId))));
  }
};
