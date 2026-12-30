import { MessageFlags, SlashCommandBuilder } from "discord.js";
import { env } from "../config/env.js";
import { createInfraction } from "../database/infractionRepository.js";
import { sendInfractionLog } from "../infractions/infractionEmbeds.js";
import { logger } from "../logger.js";
import { getHighestStaffRank } from "../staff/permissions.js";
import { applyRetirementRoles, RetirementRoleError } from "../staff/retirementRoles.js";
import {
  asMessageEditOptions,
  errorContainer,
  infractionCreatedContainer
} from "../utils/containers.js";
import { sendInfractionDm } from "../utils/staffNotifications.js";
import type { SlashCommand } from "./types.js";

const title = "STAFF RETIREMENT";

export const retirementCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("retirement")
    .setDescription("Retire from the staff team. This removes your own staff roles.")
    .addStringOption((option) =>
      option
        .setName("reason")
        .setDescription("Why you are retiring.")
        .setMinLength(3)
        .setMaxLength(1000)
        .setRequired(true)
    )
    .addStringOption((option) =>
      option.setName("message").setDescription("An optional retirement message.").setMaxLength(1000).setRequired(false)
    ),
  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    if (!interaction.inGuild() || !interaction.guild) {
      await interaction.editReply(asMessageEditOptions(errorContainer(title, "This command can only be used in a server.")));
      return;
    }

    const member = await interaction.guild.members.fetch(interaction.user.id);

    if (!getHighestStaffRank(member)) {
      await interaction.editReply(asMessageEditOptions(errorContainer(title, "Only staff members can retire.")));
      return;
    }

    let rolesUpdated = false;

    try {
      const roleChanges = await applyRetirementRoles(member);
      rolesUpdated = true;

      // Logged before the case is saved, so the removed roles can be restored by hand if needed.
      logger.info("Retirement roles updated", { staffId: member.id, ...roleChanges });

      const infraction = await createInfraction({
        staffId: member.id,
        type: "Retirement",
        reason: interaction.options.getString("reason", true),
        retirementMessage: interaction.options.getString("message")?.trim() || undefined,
        issuerId: member.id
      });

      await interaction.editReply(asMessageEditOptions(infractionCreatedContainer(infraction)));
      await sendInfractionLog(interaction.guild, env.infractionLogChannelId, infraction);
      await sendInfractionDm(member, infraction);
    } catch (error) {
      logger.error("Retirement command failed", error);

      let description = "The retirement could not be completed and no roles were changed. Check the server log for details.";

      if (error instanceof RetirementRoleError) {
        description = error.message;
      } else if (rolesUpdated) {
        description = "The roles were updated, but the retirement case could not be fully saved or posted. Check the server log for details.";
      }

      await interaction.editReply(asMessageEditOptions(errorContainer(title, description)));
    }
  }
};
