import {
  ActionRowBuilder,
  MessageFlags,
  ModalBuilder,
  SlashCommandBuilder,
  TextInputBuilder,
  TextInputStyle,
  type Guild
} from "discord.js";
import type { ComponentHandler } from "../components/types.js";
import { env } from "../config/env.js";
import {
  createSuggestion,
  findSuggestionByCaseNumber,
  setSuggestionMessageId,
  setSuggestionStatus,
  toggleSuggestionVote,
  type SuggestionVote
} from "../database/suggestionRepository.js";
import { canDecideSuggestions } from "../staff/permissions.js";
import { asMessageCreateOptions, asMessageEditOptions, errorContainer, successContainer } from "../utils/containers.js";
import {
  suggestionAcceptPrefix,
  suggestionDenyPrefix,
  suggestionDownvotePrefix,
  suggestionLogMessageOptions,
  suggestionMessageEditOptions,
  suggestionMessageOptions,
  suggestionUpvotePrefix
} from "../suggestions/suggestionMessages.js";
import type { ModalHandler } from "../modals/types.js";
import type { SlashCommand } from "./types.js";

const decisionModalPrefix = "suggestion-decision-form";

function parseCaseNumber(customId: string): number | null {
  const [, caseValue] = customId.split(":");
  const caseNumber = Number(caseValue);
  return Number.isInteger(caseNumber) && caseNumber > 0 ? caseNumber : null;
}

function parseDecisionModalCustomId(customId: string): {
  caseNumber: number;
  status: "Accepted" | "Denied";
} | null {
  const [, caseValue, statusValue] = customId.split(":");
  const caseNumber = Number(caseValue);

  if (!Number.isInteger(caseNumber) || caseNumber < 1 || (statusValue !== "Accepted" && statusValue !== "Denied")) {
    return null;
  }

  return { caseNumber, status: statusValue };
}

function decisionModal(caseNumber: number, status: "Accepted" | "Denied"): ModalBuilder {
  return new ModalBuilder()
    .setCustomId(`${decisionModalPrefix}:${caseNumber}:${status}`)
    .setTitle(`${status} Suggestion #${caseNumber}`)
    .addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder()
          .setCustomId("reason")
          .setLabel("Decision reason")
          .setStyle(TextInputStyle.Paragraph)
          .setMinLength(3)
          .setMaxLength(1000)
          .setRequired(true)
          .setPlaceholder("Explain why this suggestion is being accepted or denied.")
      )
    );
}

function ephemeralCreateContainer(title: string, description: string, kind: "error" | "success" = "error") {
  const container = kind === "success" ? successContainer(title, description) : errorContainer(title, description);

  return {
    ...asMessageCreateOptions(container),
    flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2
  };
}

async function sendSuggestionLog(input: {
  guild: Guild;
  action: "Submitted" | "Accepted" | "Denied";
  suggestion: Parameters<typeof suggestionLogMessageOptions>[0]["suggestion"];
  actorId: string;
  reason?: string;
}): Promise<void> {
  if (!env.suggestionLogChannelId) {
    return;
  }

  const channel = await input.guild.channels.fetch(env.suggestionLogChannelId).catch(() => null);

  if (!channel?.isTextBased()) {
    return;
  }

  await channel.send(
    suggestionLogMessageOptions({
      action: input.action,
      suggestion: input.suggestion,
      actorId: input.actorId,
      reason: input.reason
    })
  );
}

async function editSuggestionMessage(guild: Guild, suggestion: Parameters<typeof suggestionMessageEditOptions>[0]): Promise<void> {
  if (!env.suggestionChannelId || !suggestion.messageId) {
    return;
  }

  const channel = await guild.channels.fetch(env.suggestionChannelId).catch(() => null);

  if (!channel?.isTextBased() || !("messages" in channel)) {
    return;
  }

  const message = await channel.messages.fetch(suggestion.messageId).catch(() => null);
  await message?.edit(suggestionMessageEditOptions(suggestion));
}

export const suggestionsCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("suggestions")
    .setDescription("Submit a server suggestion.")
    .addStringOption((option) =>
      option
        .setName("suggestion")
        .setDescription("Your suggestion.")
        .setMinLength(5)
        .setMaxLength(1000)
        .setRequired(true)
    ),
  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    if (!interaction.inGuild() || !interaction.guild) {
      await interaction.editReply(asMessageEditOptions(errorContainer("SUGGESTIONS", "This command can only be used in a server.")));
      return;
    }

    if (!env.suggestionChannelId) {
      await interaction.editReply(asMessageEditOptions(errorContainer("SUGGESTIONS", "Suggestion channel is not configured.")));
      return;
    }

    const channel = await interaction.guild.channels.fetch(env.suggestionChannelId).catch(() => null);

    if (!channel?.isTextBased()) {
      await interaction.editReply(asMessageEditOptions(errorContainer("SUGGESTIONS", "The configured suggestion channel could not be found.")));
      return;
    }

    const suggestion = await createSuggestion({
      authorId: interaction.user.id,
      suggestion: interaction.options.getString("suggestion", true).trim()
    });
    const message = await channel.send(suggestionMessageOptions(suggestion));
    await setSuggestionMessageId(suggestion.caseNumber, message.id);
    await sendSuggestionLog({
      guild: interaction.guild,
      action: "Submitted",
      suggestion: {
        ...suggestion,
        messageId: message.id
      },
      actorId: interaction.user.id
    });

    await interaction.editReply(
      asMessageEditOptions(successContainer("SUGGESTIONS", `Suggestion #${suggestion.caseNumber} was sent to <#${env.suggestionChannelId}>.`))
    );
  }
};

async function handleVote(interaction: Parameters<ComponentHandler["execute"]>[0], vote: SuggestionVote): Promise<void> {
  if (!interaction.isButton()) {
    return;
  }

  const caseNumber = parseCaseNumber(interaction.customId);

  if (!caseNumber) {
    await interaction.reply(ephemeralCreateContainer("SUGGESTIONS", "Invalid suggestion."));
    return;
  }

  const suggestion = await toggleSuggestionVote({ caseNumber, userId: interaction.user.id, vote });

  if (!suggestion) {
    await interaction.reply(ephemeralCreateContainer("SUGGESTIONS", "That suggestion could not be found."));
    return;
  }

  if (suggestion.status !== "Pending") {
    await interaction.reply(ephemeralCreateContainer("SUGGESTIONS", "That suggestion is already closed."));
    return;
  }

  await interaction.update(suggestionMessageEditOptions(suggestion));
}

async function handleDecision(
  interaction: Parameters<ComponentHandler["execute"]>[0],
  status: "Accepted" | "Denied"
): Promise<void> {
  if (!interaction.isButton() || !interaction.inGuild() || !interaction.guild) {
    return;
  }

  const member = await interaction.guild.members.fetch(interaction.user.id);

  if (!canDecideSuggestions(member)) {
    await interaction.reply(ephemeralCreateContainer("SUGGESTIONS", "Only Foundership can accept or deny suggestions."));
    return;
  }

  const caseNumber = parseCaseNumber(interaction.customId);

  if (!caseNumber) {
    await interaction.reply(ephemeralCreateContainer("SUGGESTIONS", "Invalid suggestion."));
    return;
  }

  const existingSuggestion = await findSuggestionByCaseNumber(caseNumber);

  if (!existingSuggestion) {
    await interaction.reply(ephemeralCreateContainer("SUGGESTIONS", "That suggestion could not be found."));
    return;
  }

  if (existingSuggestion.authorId === interaction.user.id) {
    await interaction.reply(ephemeralCreateContainer("SUGGESTIONS", "You cannot accept or deny your own suggestion."));
    return;
  }

  if (existingSuggestion.status !== "Pending") {
    await interaction.reply(ephemeralCreateContainer("SUGGESTIONS", "That suggestion is already closed."));
    return;
  }

  await interaction.showModal(decisionModal(caseNumber, status));
}

export const suggestionUpvoteHandler: ComponentHandler = {
  customId: suggestionUpvotePrefix,
  match: (customId) => customId.startsWith(`${suggestionUpvotePrefix}:`),
  execute: (interaction) => handleVote(interaction, "up")
};

export const suggestionDownvoteHandler: ComponentHandler = {
  customId: suggestionDownvotePrefix,
  match: (customId) => customId.startsWith(`${suggestionDownvotePrefix}:`),
  execute: (interaction) => handleVote(interaction, "down")
};

export const suggestionAcceptHandler: ComponentHandler = {
  customId: suggestionAcceptPrefix,
  match: (customId) => customId.startsWith(`${suggestionAcceptPrefix}:`),
  execute: (interaction) => handleDecision(interaction, "Accepted")
};

export const suggestionDenyHandler: ComponentHandler = {
  customId: suggestionDenyPrefix,
  match: (customId) => customId.startsWith(`${suggestionDenyPrefix}:`),
  execute: (interaction) => handleDecision(interaction, "Denied")
};

export const suggestionDecisionModalHandler: ModalHandler = {
  customId: decisionModalPrefix,
  match: (customId) => customId.startsWith(`${decisionModalPrefix}:`),
  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    if (!interaction.inGuild() || !interaction.guild) {
      await interaction.editReply(asMessageEditOptions(errorContainer("SUGGESTIONS", "This form can only be used in a server.")));
      return;
    }

    const parsed = parseDecisionModalCustomId(interaction.customId);

    if (!parsed) {
      await interaction.editReply(asMessageEditOptions(errorContainer("SUGGESTIONS", "Invalid suggestion decision.")));
      return;
    }

    const member = await interaction.guild.members.fetch(interaction.user.id);

    if (!canDecideSuggestions(member)) {
      await interaction.editReply(asMessageEditOptions(errorContainer("SUGGESTIONS", "Only Foundership can accept or deny suggestions.")));
      return;
    }

    const existingSuggestion = await findSuggestionByCaseNumber(parsed.caseNumber);

    if (!existingSuggestion) {
      await interaction.editReply(asMessageEditOptions(errorContainer("SUGGESTIONS", "That suggestion could not be found.")));
      return;
    }

    if (existingSuggestion.authorId === interaction.user.id) {
      await interaction.editReply(asMessageEditOptions(errorContainer("SUGGESTIONS", "You cannot accept or deny your own suggestion.")));
      return;
    }

    if (existingSuggestion.status !== "Pending") {
      await interaction.editReply(asMessageEditOptions(errorContainer("SUGGESTIONS", "That suggestion is already closed.")));
      return;
    }

    const reason = interaction.fields.getTextInputValue("reason").trim();
    const suggestion = await setSuggestionStatus({
      caseNumber: parsed.caseNumber,
      status: parsed.status,
      decidedBy: interaction.user.id,
      decisionReason: reason
    });

    if (!suggestion) {
      await interaction.editReply(asMessageEditOptions(errorContainer("SUGGESTIONS", "That suggestion could not be found.")));
      return;
    }

    await editSuggestionMessage(interaction.guild, suggestion);
    await sendSuggestionLog({
      guild: interaction.guild,
      action: parsed.status,
      suggestion,
      actorId: interaction.user.id,
      reason
    });
    await interaction.editReply(
      asMessageEditOptions(successContainer("SUGGESTIONS", `Suggestion #${suggestion.caseNumber} has been ${parsed.status.toLowerCase()}.`))
    );
  }
};
