import { MessageFlags, SlashCommandBuilder } from "discord.js";
import { chainOfCommand } from "../config/staffManagement.js";
import { countPromotionsByStaffId, findPromotionsByStaffId } from "../database/promotionRepository.js";
import { canViewPromotions } from "../staff/permissions.js";
import { asMessageCreateOptions, asMessageEditOptions, errorContainer, promotionHistoryContainer } from "../utils/containers.js";
import type { ComponentHandler } from "../components/types.js";
import type { SlashCommand } from "./types.js";

const pageSize = 3;
const paginationPrefix = "promotions-page";

function rankName(roleId: string): string {
  return chainOfCommand.find((rank) => rank.roleId === roleId)?.name ?? `<@&${roleId}>`;
}

function paginationCustomId(requesterId: string, staffId: string, page: number): string {
  return `${paginationPrefix}:${requesterId}:${staffId}:${page}`;
}

async function historyPayload(input: {
  requesterId: string;
  staffId: string;
  page: number;
}) {
  const total = await countPromotionsByStaffId(input.staffId);
  const totalPages = Math.max(Math.ceil(total / pageSize), 1);
  const page = Math.min(Math.max(input.page, 1), totalPages);
  const promotions = await findPromotionsByStaffId(input.staffId, pageSize, (page - 1) * pageSize);

  return promotionHistoryContainer({
    staffId: input.staffId,
    total,
    promotions: promotions.map((promotion) => ({ promotion, newRankName: rankName(promotion.newRankId) })),
    page,
    pageSize,
    previousCustomId: paginationCustomId(input.requesterId, input.staffId, page - 1),
    nextCustomId: paginationCustomId(input.requesterId, input.staffId, page + 1)
  });
}

export const promotionsCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("promotions")
    .setDescription("View a staff member's promotion history.")
    .addUserOption((option) => option.setName("staff").setDescription("The staff member.").setRequired(true)),
  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    if (!interaction.inGuild() || !interaction.guild) {
      await interaction.editReply(asMessageEditOptions(errorContainer("STAFF PROMOTION HISTORY", "This command can only be used in a server.")));
      return;
    }

    const member = await interaction.guild.members.fetch(interaction.user.id);

    if (!canViewPromotions(member)) {
      await interaction.editReply(asMessageEditOptions(errorContainer("STAFF PROMOTION HISTORY", "You do not have permission to view promotion records.")));
      return;
    }

    const staff = interaction.options.getUser("staff", true);
    await interaction.editReply(
      asMessageEditOptions(await historyPayload({ requesterId: interaction.user.id, staffId: staff.id, page: 1 }))
    );
  }
};

export const promotionsPageHandler: ComponentHandler = {
  customId: paginationPrefix,
  match: (customId) => customId.startsWith(`${paginationPrefix}:`),
  async execute(interaction) {
    if (!interaction.isButton()) {
      return;
    }

    const [, requesterId, staffId, pageValue] = interaction.customId.split(":");

    if (!requesterId || !staffId || !pageValue) {
      await interaction.reply({
        ...asMessageCreateOptions(errorContainer("Staff Promotion History", "Invalid pagination state.")),
        flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2
      });
      return;
    }

    if (interaction.user.id !== requesterId) {
      await interaction.reply({
        ...asMessageCreateOptions(errorContainer("Staff Promotion History", "Only the user who opened this history can use these buttons.")),
        flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2
      });
      return;
    }

    const page = Number(pageValue);

    if (!Number.isInteger(page)) {
      await interaction.reply({
        ...asMessageCreateOptions(errorContainer("Staff Promotion History", "Invalid page.")),
        flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2
      });
      return;
    }

    await interaction.update(asMessageEditOptions(await historyPayload({ requesterId, staffId, page })));
  }
};
