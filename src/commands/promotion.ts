import { MessageFlags, SlashCommandBuilder, type Role } from "discord.js";
import { env } from "../config/env.js";
import { createPromotion } from "../database/promotionRepository.js";
import { sendPromotionLog } from "../promotions/promotionDisplay.js";
import { promotionPermissionDeniedContainer } from "../promotions/promotionEmbeds.js";
import { logger } from "../logger.js";
import { canIssuePromotion, canPromoteTarget, canPromoteToRank } from "../staff/permissions.js";
import { getConfiguredPromotionRank } from "../staff/promotionRoles.js";
import { asMessageEditOptions, chainOfCommandDeniedContainer, errorContainer, promotionContainer } from "../utils/containers.js";
import { sendPromotionDm } from "../utils/staffNotifications.js";
import type { SlashCommand } from "./types.js";

export const promotionCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("promotion")
    .setDescription("Issue a staff promotion.")
    .addUserOption((option) =>
      option.setName("staff").setDescription("The staff member receiving the promotion.").setRequired(true)
    )
    .addRoleOption((option) =>
      option.setName("new-rank").setDescription("The new configured staff rank.").setRequired(true)
    )
    .addStringOption((option) =>
      option
        .setName("reason")
        .setDescription("The reason for the promotion.")
        .setMinLength(3)
        .setMaxLength(1000)
        .setRequired(true)
    ),
  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    if (!interaction.inGuild() || !interaction.guild) {
      await interaction.editReply(asMessageEditOptions(errorContainer("STAFF PROMOTION", "This command can only be used in a server.")));
      return;
    }

    const issuerMember = await interaction.guild.members.fetch(interaction.user.id);

    if (!canIssuePromotion(issuerMember)) {
      await interaction.editReply(asMessageEditOptions(promotionPermissionDeniedContainer()));
      return;
    }

    const targetUser = interaction.options.getUser("staff", true);

    if (targetUser.id === interaction.user.id) {
      await interaction.editReply(asMessageEditOptions(errorContainer("STAFF PROMOTION", "You cannot promote yourself.")));
      return;
    }

    const targetMember = await interaction.guild.members.fetch(targetUser.id).catch(() => null);

    if (!targetMember) {
      await interaction.editReply(asMessageEditOptions(errorContainer("STAFF PROMOTION", "The selected staff member could not be found in this server.")));
      return;
    }

    const selectedRole = interaction.options.getRole("new-rank", true);
    const newRankRole = await interaction.guild.roles.fetch(selectedRole.id).catch(() => null);

    if (!newRankRole) {
      await interaction.editReply(asMessageEditOptions(errorContainer("STAFF PROMOTION", "The selected rank role could not be found.")));
      return;
    }

    const configuredRank = getConfiguredPromotionRank(newRankRole as Role);

    if (!configuredRank) {
      await interaction.editReply(asMessageEditOptions(errorContainer("STAFF PROMOTION", "The selected role is not configured as a staff rank.")));
      return;
    }

    const targetChainResult = canPromoteTarget(issuerMember, targetMember);

    if (!targetChainResult.allowed) {
      await interaction.editReply(
        asMessageEditOptions(
          chainOfCommandDeniedContainer({
            reason: targetChainResult.reason ?? "Chain of Command denied this promotion.",
            issuerRankName: targetChainResult.issuerRank?.name ?? "Not configured",
            targetRankName: targetChainResult.targetRank?.name ?? "Not configured"
          })
        )
      );
      return;
    }

    const newRankChainResult = canPromoteToRank(issuerMember, configuredRank.roleId);

    if (!newRankChainResult.allowed) {
      await interaction.editReply(
        asMessageEditOptions(
          chainOfCommandDeniedContainer({
            reason: newRankChainResult.reason ?? "Chain of Command denied this promotion.",
            issuerRankName: newRankChainResult.issuerRank?.name ?? "Not configured",
            targetRankName: newRankChainResult.newRank?.name ?? configuredRank.name
          })
        )
      );
      return;
    }

    try {
      const promotion = await createPromotion({
        staffId: targetUser.id,
        newRankId: configuredRank.roleId,
        reason: interaction.options.getString("reason", true),
        issuerId: interaction.user.id
      });

      await interaction.editReply(asMessageEditOptions(promotionContainer(promotion, configuredRank.name)));
      await sendPromotionLog(interaction.guild, env.promotionLogChannelId, promotion, configuredRank.name);
      await sendPromotionDm(targetMember, promotion, configuredRank.name);
    } catch (error) {
      logger.error("Promotion command failed", error);
      await interaction.editReply(asMessageEditOptions(errorContainer("STAFF PROMOTION", "The promotion could not be completed. Check the server log for details.")));
    }
  }
};
