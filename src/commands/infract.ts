import { MessageFlags, SlashCommandBuilder } from "discord.js";
import { env } from "../config/env.js";
import { createInfraction, infractionTypes, type InfractionType } from "../database/infractionRepository.js";
import { sendInfractionLog } from "../infractions/infractionEmbeds.js";
import { logger } from "../logger.js";
import { canInfractTarget, canIssueInfraction } from "../staff/permissions.js";
import { applyInfractionRoles, StaffRoleUpdateError } from "../staff/retirementRoles.js";
import {
  asMessageEditOptions,
  chainOfCommandDeniedContainer,
  errorContainer,
  infractionCreatedContainer,
  noPermissionContainer
} from "../utils/containers.js";
import { sendInfractionDm } from "../utils/staffNotifications.js";
import type { SlashCommand } from "./types.js";

export const infractCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("infract")
    .setDescription("Issue a staff infraction.")
    .addUserOption((option) =>
      option.setName("staff").setDescription("The staff member receiving the infraction.").setRequired(true)
    )
    .addStringOption((option) =>
      option
        .setName("type")
        .setDescription("The infraction type.")
        .setRequired(true)
        .addChoices(...infractionTypes.map((type) => ({ name: type, value: type })))
    )
    .addStringOption((option) =>
      option
        .setName("reason")
        .setDescription("The reason for the infraction.")
        .setMinLength(3)
        .setMaxLength(1000)
        .setRequired(true)
    ),
  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    if (!interaction.inGuild() || !interaction.guild) {
      await interaction.editReply(asMessageEditOptions(errorContainer("STAFF MANAGEMENT", "This command can only be used in a server.")));
      return;
    }

    const issuerMember = await interaction.guild.members.fetch(interaction.user.id);

    if (!canIssueInfraction(issuerMember)) {
      await interaction.editReply(asMessageEditOptions(noPermissionContainer()));
      return;
    }

    const targetUser = interaction.options.getUser("staff", true);

    if (targetUser.id === interaction.user.id) {
      await interaction.editReply(asMessageEditOptions(errorContainer("STAFF MANAGEMENT", "You cannot infract yourself.")));
      return;
    }

    const targetMember = await interaction.guild.members.fetch(targetUser.id).catch(() => null);

    if (!targetMember) {
      await interaction.editReply({
        ...asMessageEditOptions(errorContainer("STAFF MANAGEMENT", "The selected staff member could not be found in this server."))
      });
      return;
    }

    const chainResult = canInfractTarget(issuerMember, targetMember);

    if (!chainResult.allowed) {
      await interaction.editReply({
        ...asMessageEditOptions(
          chainOfCommandDeniedContainer({
            reason: chainResult.reason ?? "Chain of Command denied this action.",
            issuerRankName: chainResult.issuerRank?.name ?? "Not configured",
            targetRankName: chainResult.targetRank?.name ?? "Not configured"
          })
        )
      });
      return;
    }

    const type = interaction.options.getString("type", true) as InfractionType;
    let rolesUpdated = false;

    try {
      const roleChanges = await applyInfractionRoles(targetMember, type);

      if (roleChanges) {
        rolesUpdated = true;
        logger.info("Infraction roles updated", { type, staffId: targetUser.id, issuerId: interaction.user.id, ...roleChanges });
      }

      const infraction = await createInfraction({
        staffId: targetUser.id,
        type,
        reason: interaction.options.getString("reason", true),
        issuerId: interaction.user.id
      });

      await interaction.editReply(asMessageEditOptions(infractionCreatedContainer(infraction)));
      await sendInfractionLog(interaction.guild, env.infractionLogChannelId, infraction);
      await sendInfractionDm(targetMember, infraction);

      logger.info("Infraction created", {
        caseNumber: infraction.caseNumber,
        staffId: infraction.staffId,
        issuerId: infraction.issuerId,
        type: infraction.type
      });
    } catch (error) {
      logger.error("Infraction command failed", error);

      let description = "The infraction could not be created. Check the server log for details.";

      if (error instanceof StaffRoleUpdateError) {
        description = `The infraction was not created. ${error.message}`;
      } else if (rolesUpdated) {
        description = "The roles were updated, but the infraction case could not be fully saved or posted. Check the server log for details.";
      }

      await interaction.editReply(asMessageEditOptions(errorContainer("STAFF INFRACTION", description)));
    }
  }
};
