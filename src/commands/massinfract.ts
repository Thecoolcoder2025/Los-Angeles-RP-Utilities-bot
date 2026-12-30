import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  MessageFlags,
  ModalBuilder,
  SeparatorBuilder,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
  TextDisplayBuilder,
  TextInputBuilder,
  TextInputStyle,
  UserSelectMenuBuilder
} from "discord.js";
import { env } from "../config/env.js";
import { createInfraction, infractionTypes, type InfractionType } from "../database/infractionRepository.js";
import { sendInfractionLog } from "../infractions/infractionEmbeds.js";
import { logger } from "../logger.js";
import { canInfract, canIssueMassInfraction } from "../staff/permissions.js";
import { applyInfractionRoles } from "../staff/retirementRoles.js";
import { footerBannerUrl, infractionBannerUrl } from "../utils/banners.js";
import {
  asMessageCreateOptions,
  asMessageEditOptions,
  errorContainer,
  massInfractionCompleteContainer,
  noPermissionContainer
} from "../utils/containers.js";
import { sendInfractionDm } from "../utils/staffNotifications.js";
import type { ComponentHandler } from "../components/types.js";
import type { ModalHandler } from "../modals/types.js";
import type { SlashCommand } from "./types.js";

const modalCustomId = "massinfract-form";
const staffSelectId = "massinfract-staff";
const typeSelectId = "massinfract-type";
const continueId = "massinfract-continue";

type MassInfractDraft = {
  userIds: string[];
  type?: InfractionType;
};

const drafts = new Map<string, MassInfractDraft>();

function draftKey(userId: string, guildId: string | null): string {
  return `${guildId ?? "dm"}:${userId}`;
}

function draftSummary(draft: MassInfractDraft): string {
  const users = draft.userIds.length ? draft.userIds.map((id) => `<@${id}>`).join(", ") : "Not selected";
  return [`## Mass Infraction Form`, `**Staff Members:** ${users}`, `**Infraction Type:** ${draft.type ?? "Not selected"}`].join("\n");
}

function footerBanner(): MediaGalleryBuilder {
  return new MediaGalleryBuilder().addItems(
    new MediaGalleryItemBuilder().setURL(footerBannerUrl).setDescription("Footer banner")
  );
}

function setupPayload(draft: MassInfractDraft) {
  const staffSelect = new ActionRowBuilder<UserSelectMenuBuilder>().addComponents(
      new UserSelectMenuBuilder()
        .setCustomId(staffSelectId)
        .setPlaceholder("Select staff members")
        .setMinValues(1)
        .setMaxValues(10)
    );
  const typeSelect = new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
      new StringSelectMenuBuilder()
        .setCustomId(typeSelectId)
        .setPlaceholder("Select infraction type")
        .addOptions(infractionTypes.map((type) => ({ label: type, value: type })))
    );
  const continueButton = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId(continueId).setLabel("Continue").setStyle(ButtonStyle.Primary)
    );

  return {
    components: [
      new ContainerBuilder()
        .addMediaGalleryComponents(
          new MediaGalleryBuilder().addItems(
            new MediaGalleryItemBuilder().setURL(infractionBannerUrl).setDescription("Infraction banner")
          )
        )
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(draftSummary(draft)))
        .addSeparatorComponents(new SeparatorBuilder())
        .addActionRowComponents(staffSelect)
        .addActionRowComponents(typeSelect)
        .addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(
          new TextDisplayBuilder().setContent("Select staff members and the infraction type, then press **Continue**.")
        )
        .addMediaGalleryComponents(footerBanner())
        .addSeparatorComponents(new SeparatorBuilder())
        .addActionRowComponents(continueButton)
    ],
    flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2,
    allowedMentions: { parse: [], repliedUser: false }
  };
}

function reasonModal() {
  return new ModalBuilder()
    .setCustomId(modalCustomId)
    .setTitle("Mass Infraction")
    .addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder()
          .setCustomId("reason")
          .setLabel("Reason")
          .setStyle(TextInputStyle.Paragraph)
          .setRequired(true)
          .setPlaceholder("Reason for the mass infraction")
      ),
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder()
          .setCustomId("ranks_down")
          .setLabel("Ranks down - only for Demotion")
          .setStyle(TextInputStyle.Short)
          .setRequired(false)
          .setPlaceholder("Example: 2")
      )
    );
}

export const massInfractCommand: SlashCommand = {
  data: new SlashCommandBuilder().setName("massinfract").setDescription("Start a mass staff infraction setup."),
  async execute(interaction) {
    const issuerMember = await interaction.guild?.members.fetch(interaction.user.id);

    if (!issuerMember || !canIssueMassInfraction(issuerMember)) {
      await interaction.reply({
        ...asMessageCreateOptions(noPermissionContainer()),
        flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2
      });
      return;
    }

    const key = draftKey(interaction.user.id, interaction.guildId);
    drafts.set(key, { userIds: [] });

    await interaction.reply(setupPayload(drafts.get(key)!));
  }
};

export const massInfractStaffHandler: ComponentHandler = {
  customId: staffSelectId,
  async execute(interaction) {
    if (!interaction.isUserSelectMenu()) {
      return;
    }

    const key = draftKey(interaction.user.id, interaction.guildId);
    const draft = drafts.get(key) ?? { userIds: [] };
    draft.userIds = interaction.values;
    drafts.set(key, draft);

    await interaction.update(setupPayload(draft));
  }
};

export const massInfractTypeHandler: ComponentHandler = {
  customId: typeSelectId,
  async execute(interaction) {
    if (!interaction.isStringSelectMenu()) {
      return;
    }

    const key = draftKey(interaction.user.id, interaction.guildId);
    const draft = drafts.get(key) ?? { userIds: [] };
    draft.type = interaction.values[0] as InfractionType;
    drafts.set(key, draft);

    await interaction.update(setupPayload(draft));
  }
};

export const massInfractContinueHandler: ComponentHandler = {
  customId: continueId,
  async execute(interaction) {
    if (!interaction.isButton()) {
      return;
    }

    const draft = drafts.get(draftKey(interaction.user.id, interaction.guildId));

    if (!draft?.userIds.length || !draft.type) {
      await interaction.reply({
        ...asMessageCreateOptions(errorContainer("Mass Infraction", "Select at least one staff member and an infraction type first.")),
        flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2
      });
      return;
    }

    await interaction.showModal(reasonModal());
  }
};

export const massInfractModalHandler: ModalHandler = {
  customId: modalCustomId,
  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    if (!interaction.inGuild() || !interaction.guild) {
      await interaction.editReply(asMessageEditOptions(errorContainer("MASS INFRACTION", "This command can only be used in a server.")));
      return;
    }

    const key = draftKey(interaction.user.id, interaction.guildId);
    const draft = drafts.get(key);

    if (!draft?.userIds.length || !draft.type) {
      await interaction.editReply(asMessageEditOptions(errorContainer("MASS INFRACTION", "Your mass infraction setup expired or is incomplete. Run `/massinfract` again.")));
      return;
    }

    const issuerMember = await interaction.guild.members.fetch(interaction.user.id);

    if (!canIssueMassInfraction(issuerMember)) {
      await interaction.editReply(asMessageEditOptions(noPermissionContainer()));
      return;
    }

    const ranksDownInput = interaction.fields.getTextInputValue("ranks_down").trim();
    const ranksDown = ranksDownInput ? Number(ranksDownInput) : undefined;

    if (ranksDown !== undefined && (!Number.isInteger(ranksDown) || ranksDown < 1)) {
      await interaction.editReply(asMessageEditOptions(errorContainer("MASS INFRACTION", "`Ranks down` must be a whole number above 0.")));
      return;
    }

    if (draft.type !== "Demotion" && ranksDown !== undefined) {
      await interaction.editReply(asMessageEditOptions(errorContainer("MASS INFRACTION", "`Ranks down` can only be used when the type is Demotion.")));
      return;
    }

    const reason = interaction.fields.getTextInputValue("reason").trim();
    const successes: { staffId: string; caseNumber: number }[] = [];
    const denied: { staffId: string; reason: string }[] = [];

    for (const userId of draft.userIds) {
      if (userId === interaction.user.id) {
        denied.push({ staffId: userId, reason: "You cannot infract yourself" });
        continue;
      }

      const targetMember = await interaction.guild.members.fetch(userId).catch(() => null);

      if (!targetMember) {
        denied.push({ staffId: userId, reason: "User not found in server" });
        continue;
      }

      const chainResult = canInfract(issuerMember, targetMember);

      if (!chainResult.allowed) {
        denied.push({ staffId: userId, reason: "Chain of Command" });
        continue;
      }

      try {
        const roleChanges = await applyInfractionRoles(targetMember, draft.type);

        if (roleChanges) {
          logger.info("Infraction roles updated", { type: draft.type, staffId: userId, issuerId: interaction.user.id, ...roleChanges });
        }
      } catch (error) {
        logger.error("Mass infraction role update failed", { userId, error });
        denied.push({ staffId: userId, reason: "Could not update roles, no case created. Check the bot's role position" });
        continue;
      }

      try {
        const infraction = await createInfraction({
          staffId: userId,
          type: draft.type,
          reason,
          issuerId: interaction.user.id,
          ranksDown
        });

        successes.push({ staffId: userId, caseNumber: infraction.caseNumber });
        await sendInfractionLog(interaction.guild, env.infractionLogChannelId, infraction);
        await sendInfractionDm(targetMember, infraction);
      } catch (error) {
        logger.error("Mass infraction target failed", { userId, error });
        denied.push({ staffId: userId, reason: "Database error" });
      }
    }

    drafts.delete(key);
    await interaction.editReply(asMessageEditOptions(massInfractionCompleteContainer({ successes, denied })));
  }
};
