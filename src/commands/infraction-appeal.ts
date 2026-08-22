import { MessageFlags, SlashCommandBuilder } from "discord.js";
import { env } from "../config/env.js";
import { appealInfraction, findInfractionByCaseNumber } from "../database/infractionRepository.js";
import { sendInfractionLog } from "../infractions/infractionEmbeds.js";
import { canAppealInfraction } from "../staff/permissions.js";
import { asMessageEditOptions, errorContainer, successContainer } from "../utils/containers.js";
import { sendInfractionDm } from "../utils/staffNotifications.js";
import type { SlashCommand } from "./types.js";

export const infractionAppealCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("infraction-appeal")
    .setDescription("Appeal an infraction case.")
    .addIntegerOption((option) => option.setName("case").setDescription("The infraction case number.").setMinValue(1).setRequired(true))
    .addStringOption((option) =>
      option.setName("reason").setDescription("The appeal reason.").setMinLength(3).setMaxLength(1000).setRequired(true)
    ),
  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    if (!interaction.inGuild() || !interaction.guild) {
      await interaction.editReply(asMessageEditOptions(errorContainer("STAFF INFRACTION", "This command can only be used in a server.")));
      return;
    }

    const member = await interaction.guild.members.fetch(interaction.user.id);

    if (!canAppealInfraction(member)) {
      await interaction.editReply(asMessageEditOptions(errorContainer("STAFF INFRACTION", "You do not have permission to appeal infraction records.")));
      return;
    }

    const caseNumber = interaction.options.getInteger("case", true);
    const existing = await findInfractionByCaseNumber(caseNumber);

    if (!existing) {
      await interaction.editReply(asMessageEditOptions(errorContainer("STAFF INFRACTION", "That case does not exist.")));
      return;
    }

    if (existing.status === "Revoked") {
      await interaction.editReply(asMessageEditOptions(errorContainer("STAFF INFRACTION", "This case is already revoked and cannot be appealed.")));
      return;
    }

    if (existing.status === "Appealed") {
      await interaction.editReply(asMessageEditOptions(errorContainer("STAFF INFRACTION", "This case has already been appealed.")));
      return;
    }

    const updated = await appealInfraction({
      caseNumber,
      appealReason: interaction.options.getString("reason", true),
      appealedBy: interaction.user.id
    });

    if (!updated) {
      await interaction.editReply(asMessageEditOptions(errorContainer("STAFF INFRACTION", "The case could not be updated.")));
      return;
    }

    await interaction.editReply(
      asMessageEditOptions(
        successContainer(
          "Staff Infraction",
          `Case #${updated.caseNumber} is now **Appealed**.\n\n**Appeal Reason:** ${updated.appealReason ?? "Not provided"}`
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
