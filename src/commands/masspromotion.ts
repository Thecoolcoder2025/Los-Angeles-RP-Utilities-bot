import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  MessageFlags,
  ModalBuilder,
  RoleSelectMenuBuilder,
  SeparatorBuilder,
  SlashCommandBuilder,
  TextDisplayBuilder,
  TextInputBuilder,
  TextInputStyle,
  UserSelectMenuBuilder,
  type Role
} from "discord.js";
import { env } from "../config/env.js";
import { createPromotion } from "../database/promotionRepository.js";
import { sendPromotionLog } from "../promotions/promotionDisplay.js";
import { logger } from "../logger.js";
import { canIssueMassPromotion, canPromoteTarget, canPromoteToRank } from "../staff/permissions.js";
import { getConfiguredPromotionRank } from "../staff/promotionRoles.js";
import { footerBannerUrl, promotionBannerUrl } from "../utils/banners.js";
import {
  asMessageCreateOptions,
  asMessageEditOptions,
  chainOfCommandDeniedContainer,
  errorContainer,
  massPromotionCompleteContainer,
  noPermissionContainer
} from "../utils/containers.js";
import { sendPromotionDm } from "../utils/staffNotifications.js";
import type { ComponentHandler } from "../components/types.js";
import type { ModalHandler } from "../modals/types.js";
import type { SlashCommand } from "./types.js";

const modalCustomId = "masspromotion-form";
const staffSelectId = "masspromotion-staff";
const rankSelectId = "masspromotion-rank";
const continueId = "masspromotion-continue";

type MassPromotionDraft = {
  userIds: string[];
  rankId?: string;
};

const drafts = new Map<string, MassPromotionDraft>();

function draftKey(userId: string, guildId: string | null): string {
  return `${guildId ?? "dm"}:${userId}`;
}

function draftSummary(draft: MassPromotionDraft): string {
  const users = draft.userIds.length ? draft.userIds.map((id) => `<@${id}>`).join(", ") : "Not selected";
  const rank = draft.rankId ? `<@&${draft.rankId}>` : "Not selected";
  return [`## Mass Promotion Form`, `**Staff Members:** ${users}`, `**New Rank:** ${rank}`].join("\n");
}

function footerBanner(): MediaGalleryBuilder {
  return new MediaGalleryBuilder().addItems(
    new MediaGalleryItemBuilder().setURL(footerBannerUrl).setDescription("Footer banner")
  );
}

function setupPayload(draft: MassPromotionDraft) {
  const staffSelect = new ActionRowBuilder<UserSelectMenuBuilder>().addComponents(
      new UserSelectMenuBuilder()
        .setCustomId(staffSelectId)
        .setPlaceholder("Select staff members")
        .setMinValues(1)
        .setMaxValues(10)
    );
  const rankSelect = new ActionRowBuilder<RoleSelectMenuBuilder>().addComponents(
      new RoleSelectMenuBuilder()
        .setCustomId(rankSelectId)
        .setPlaceholder("Select new rank")
        .setMinValues(1)
        .setMaxValues(1)
    );
  const continueButton = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId(continueId).setLabel("Continue").setStyle(ButtonStyle.Primary)
    );

  return {
    components: [
      new ContainerBuilder()
        .addMediaGalleryComponents(
          new MediaGalleryBuilder().addItems(
            new MediaGalleryItemBuilder().setURL(promotionBannerUrl).setDescription("Promotion banner")
          )
        )
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(draftSummary(draft)))
        .addSeparatorComponents(new SeparatorBuilder())
        .addActionRowComponents(staffSelect)
        .addActionRowComponents(rankSelect)
        .addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(
          new TextDisplayBuilder().setContent("Select staff members and the new rank, then press **Continue**.")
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
    .setTitle("Mass Promotion")
    .addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder()
          .setCustomId("reason")
          .setLabel("Reason")
          .setStyle(TextInputStyle.Paragraph)
          .setRequired(true)
          .setPlaceholder("Reason for the mass promotion")
      )
    );
}

export const massPromotionCommand: SlashCommand = {
  data: new SlashCommandBuilder().setName("masspromotion").setDescription("Start a mass staff promotion setup."),
  async execute(interaction) {
    const issuerMember = await interaction.guild?.members.fetch(interaction.user.id);

    if (!issuerMember || !canIssueMassPromotion(issuerMember)) {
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

export const massPromotionStaffHandler: ComponentHandler = {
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

export const massPromotionRankHandler: ComponentHandler = {
  customId: rankSelectId,
  async execute(interaction) {
    if (!interaction.isRoleSelectMenu()) {
      return;
    }

    const key = draftKey(interaction.user.id, interaction.guildId);
    const draft = drafts.get(key) ?? { userIds: [] };
    draft.rankId = interaction.values[0];
    drafts.set(key, draft);

    await interaction.update(setupPayload(draft));
  }
};

export const massPromotionContinueHandler: ComponentHandler = {
  customId: continueId,
  async execute(interaction) {
    if (!interaction.isButton()) {
      return;
    }

    const draft = drafts.get(draftKey(interaction.user.id, interaction.guildId));

    if (!draft?.userIds.length || !draft.rankId) {
      await interaction.reply({
        ...asMessageCreateOptions(errorContainer("Mass Promotion", "Select at least one staff member and a new rank first.")),
        flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2
      });
      return;
    }

    await interaction.showModal(reasonModal());
  }
};

export const massPromotionModalHandler: ModalHandler = {
  customId: modalCustomId,
  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    if (!interaction.inGuild() || !interaction.guild) {
      await interaction.editReply(asMessageEditOptions(errorContainer("MASS PROMOTION", "This command can only be used in a server.")));
      return;
    }

    const key = draftKey(interaction.user.id, interaction.guildId);
    const draft = drafts.get(key);

    if (!draft?.userIds.length || !draft.rankId) {
      await interaction.editReply(asMessageEditOptions(errorContainer("MASS PROMOTION", "Your mass promotion setup expired or is incomplete. Run `/masspromotion` again.")));
      return;
    }

    const issuerMember = await interaction.guild.members.fetch(interaction.user.id);

    if (!canIssueMassPromotion(issuerMember)) {
      await interaction.editReply(asMessageEditOptions(noPermissionContainer()));
      return;
    }

    const newRankRole = await interaction.guild.roles.fetch(draft.rankId).catch(() => null);

    if (!newRankRole) {
      await interaction.editReply(asMessageEditOptions(errorContainer("MASS PROMOTION", "The selected rank role could not be found.")));
      return;
    }

    const configuredRank = getConfiguredPromotionRank(newRankRole as Role);

    if (!configuredRank) {
      await interaction.editReply(asMessageEditOptions(errorContainer("MASS PROMOTION", "The selected role is not configured as a staff rank.")));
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

    const reason = interaction.fields.getTextInputValue("reason").trim();
    const successes: { staffId: string; caseNumber: number; newRankName: string }[] = [];
    const failures: { staffId: string; reason: string }[] = [];

    for (const userId of draft.userIds) {
      if (userId === interaction.user.id) {
        failures.push({ staffId: userId, reason: "You cannot promote yourself" });
        continue;
      }

      const targetMember = await interaction.guild.members.fetch(userId).catch(() => null);

      if (!targetMember) {
        failures.push({ staffId: userId, reason: "User not found in server" });
        continue;
      }

      const targetChainResult = canPromoteTarget(issuerMember, targetMember);

      if (!targetChainResult.allowed) {
        failures.push({ staffId: userId, reason: "Chain of Command" });
        continue;
      }

      try {
        const promotion = await createPromotion({
          staffId: userId,
          newRankId: configuredRank.roleId,
          reason,
          issuerId: interaction.user.id
        });

        successes.push({
          staffId: userId,
          caseNumber: promotion.caseNumber,
          newRankName: configuredRank.name
        });

        await sendPromotionLog(interaction.guild, env.promotionLogChannelId, promotion, configuredRank.name);
        await sendPromotionDm(targetMember, promotion, configuredRank.name);
      } catch (error) {
        logger.error("Mass promotion target failed", { userId, error });
        failures.push({
          staffId: userId,
          reason: "Promotion failed"
        });
      }
    }

    drafts.delete(key);
    await interaction.editReply(asMessageEditOptions(massPromotionCompleteContainer({ successes, failures })));
  }
};
