import { MessageFlags, SlashCommandBuilder } from "discord.js";
import type { ComponentHandler } from "../components/types.js";
import {
  countModerationCasesByUserId,
  findModerationCase,
  findModerationCasesByUserId
} from "../database/moderationRepository.js";
import { canUseModeration } from "../staff/permissions.js";
import {
  asMessageCreateOptions,
  asMessageEditOptions,
  errorContainer,
  moderationHistoryContainer,
  moderationLogContainer,
  noPermissionContainer
} from "../utils/containers.js";
import { moderationCaseView } from "./moderation.js";
import type { SlashCommand } from "./types.js";

const title = "Mod Lookup";
const pageSize = 5;
const paginationPrefix = "modlookup-page";

async function historyPayload(input: { guildId: string; requesterId: string; userId: string; page: number }) {
  const total = await countModerationCasesByUserId(input.guildId, input.userId);
  const totalPages = Math.max(Math.ceil(total / pageSize), 1);
  const page = Math.min(Math.max(input.page, 1), totalPages);
  const cases = await findModerationCasesByUserId(input.guildId, input.userId, pageSize, (page - 1) * pageSize);
  const customId = (target: number) => `${paginationPrefix}:${input.requesterId}:${input.userId}:${target}`;

  return moderationHistoryContainer({
    userId: input.userId,
    total,
    cases: cases.map(moderationCaseView),
    page,
    totalPages,
    previousCustomId: customId(page - 1),
    nextCustomId: customId(page + 1)
  });
}

export const modLookupCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("modlookup")
    .setDescription("Look up moderation cases by user or by case ID.")
    .addUserOption((option) => option.setName("user").setDescription("See all cases for this user."))
    .addIntegerOption((option) => option.setName("case").setDescription("See the case with this ID.").setMinValue(1)),
  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const deny = (description: string) => interaction.editReply(asMessageEditOptions(errorContainer(title, description)));

    if (!interaction.inGuild() || !interaction.guild) {
      await deny("This command can only be used in a server.");
      return;
    }

    if (!canUseModeration(await interaction.guild.members.fetch(interaction.user.id))) {
      await interaction.editReply(asMessageEditOptions(noPermissionContainer()));
      return;
    }

    const user = interaction.options.getUser("user");
    const caseNumber = interaction.options.getInteger("case");

    if ((user === null) === (caseNumber === null)) {
      await deny("Choose a user or a case ID, not both.");
      return;
    }

    if (user) {
      await interaction.editReply(
        asMessageEditOptions(
          await historyPayload({ guildId: interaction.guild.id, requesterId: interaction.user.id, userId: user.id, page: 1 })
        )
      );
      return;
    }

    const moderationCase = await findModerationCase(interaction.guild.id, caseNumber!);

    if (!moderationCase) {
      await deny("That case does not exist.");
      return;
    }

    await interaction.editReply(asMessageEditOptions(moderationLogContainer(moderationCaseView(moderationCase))));
  }
};

export const modLookupPageHandler: ComponentHandler = {
  customId: paginationPrefix,
  match: (customId) => customId.startsWith(`${paginationPrefix}:`),
  async execute(interaction) {
    if (!interaction.isButton() || !interaction.guild) {
      return;
    }

    const [, requesterId, userId, pageValue] = interaction.customId.split(":");
    const page = Number(pageValue);
    const member = await interaction.guild.members.fetch(interaction.user.id);

    if (!userId || !Number.isInteger(page) || interaction.user.id !== requesterId || !canUseModeration(member)) {
      await interaction.reply({
        ...asMessageCreateOptions(noPermissionContainer()),
        flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2
      });
      return;
    }

    await interaction.update(
      asMessageEditOptions(await historyPayload({ guildId: interaction.guild.id, requesterId, userId, page }))
    );
  }
};
