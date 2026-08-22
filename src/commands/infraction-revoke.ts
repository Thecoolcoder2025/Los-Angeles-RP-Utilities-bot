import { MessageFlags, SlashCommandBuilder } from "discord.js";
import { env } from "../config/env.js";
import { findInfractionByCaseNumber, revokeInfraction } from "../database/infractionRepository.js";
import { sendInfractionLog } from "../infractions/infractionEmbeds.js";
import { canRevokeInfraction } from "../staff/permissions.js";
import { asMessageEditOptions, errorContainer, successContainer } from "../utils/containers.js";
import { sendInfractionDm } from "../utils/staffNotifications.js";
import type { SlashCommand } from "./types.js";

export const infractionRevokeCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("infraction-revoke")
    .setDescription("Revoke an infraction case.")
    .addIntegerOption((option) => option.setName("case").setDescription("The infraction case number.").setMinValue(1).setRequired(true))
    .addStringOption((option) =>
      option.setName("reason").setDescription("The revocation reason.").setMinLength(3).setMaxLength(1000).setRequired(true)
    ),
  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    if (!interaction.inGuild() || !interaction.guild) {
      await interaction.editReply(asMessageEditOptions(errorContainer("STAFF INFRACTION", "This command can only be used in a server.")));
      return;
    }

    const member = await interaction.guild.members.fetch(interaction.user.id);

    if (!canRevokeInfraction(member)) {
      await interaction.editReply(asMessageEditOptions(errorContainer("STAFF INFRACTION", "You do not have permission to revoke infraction records.")));
      return;
    }

    const caseNumber = interaction.options.getInteger("case", true);
    const existing = await findInfractionByCaseNumber(caseNumber);

    if (!existing) {
      await interaction.editReply(asMessageEditOptions(errorContainer("STAFF INFRACTION", "That case does not exist.")));
      return;
    }

    if (existing.status === "Revoked") {
      await interaction.editReply(asMessageEditOptions(errorContainer("STAFF INFRACTION", "This case is already revoked.")));
      return;
    }

    const updated = await revokeInfraction({
      caseNumber,
      revocationReason: interaction.options.getString("reason", true),
      revokedBy: interaction.user.id
    });

    if (!updated) {
      await interaction.editReply(asMessageEditOptions(errorContainer("STAFF INFRACTION", "The case could not be updated.")));
      return;
    }

    await interaction.editReply(
      asMessageEditOptions(
        successContainer(
          "Staff Infraction",
          `Case #${updated.caseNumber} is now **Revoked**.\n\n**Revocation Reason:** ${updated.revocationReason ?? "Not provided"}`
        )
      )
    );
    await sendInfractionLog(interaction.guild, env.infractionLogChannelId, updated);
    const targetMember = await interaction.guild.members.fetch(updated.staffId).catch(() => null);

    if (targetMember) {
      await sendInfractionDm(targetMember, updated);
    }
  }
};
