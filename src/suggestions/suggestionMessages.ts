import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  MessageFlags,
  SeparatorBuilder,
  TextDisplayBuilder,
  type MessageCreateOptions,
  type MessageEditOptions
} from "discord.js";
import type { SuggestionDocument } from "../database/suggestionRepository.js";
import { toDiscordTimestamp } from "../utils/discordTime.js";

export const suggestionUpvotePrefix = "suggestion-upvote";
export const suggestionDownvotePrefix = "suggestion-downvote";
export const suggestionAcceptPrefix = "suggestion-accept";
export const suggestionDenyPrefix = "suggestion-deny";

function text(content: string): TextDisplayBuilder {
  return new TextDisplayBuilder().setContent(content);
}

function separator(): SeparatorBuilder {
  return new SeparatorBuilder();
}

function statusLabel(status: SuggestionDocument["status"]): string {
  if (status === "Accepted") {
    return "Accepted";
  }

  if (status === "Denied") {
    return "Denied";
  }

  return "Pending Review";
}

function voteBar(upvotes: number, totalVotes: number): string {
  const segments = 10;

  if (totalVotes === 0) {
    return "[----------]";
  }

  const filledSegments = Math.round((upvotes / totalVotes) * segments);
  return `[${"#".repeat(filledSegments)}${"-".repeat(segments - filledSegments)}]`;
}

function suggestionContainer(suggestion: SuggestionDocument): ContainerBuilder {
  const isPending = suggestion.status === "Pending";
  const upvotes = suggestion.upvoteUserIds.length;
  const downvotes = suggestion.downvoteUserIds.length;
  const totalVotes = upvotes + downvotes;
  const wantPercent = totalVotes === 0 ? 0 : Math.round((upvotes / totalVotes) * 100);
  const lines = [
    "# Server Suggestion",
    `### Suggestion #${suggestion.caseNumber} - ${statusLabel(suggestion.status)}`,
    "",
    `**Submitted By:** <@${suggestion.authorId}>`,
    `**Submitted At:** ${toDiscordTimestamp(suggestion.createdAt)}`
  ];

  if (suggestion.decidedBy && suggestion.decidedAt) {
    lines.push(`**Decided By:** <@${suggestion.decidedBy}>`, `**Decided At:** ${toDiscordTimestamp(suggestion.decidedAt)}`);
  }

  if (suggestion.decisionReason) {
    lines.push(`**Decision Reason:** ${suggestion.decisionReason}`);
  }

  const voteRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`${suggestionUpvotePrefix}:${suggestion.caseNumber}`)
      .setLabel(`Upvote (${upvotes})`)
      .setStyle(ButtonStyle.Success)
      .setDisabled(!isPending),
    new ButtonBuilder()
      .setCustomId(`${suggestionDownvotePrefix}:${suggestion.caseNumber}`)
      .setLabel(`Downvote (${downvotes})`)
      .setStyle(ButtonStyle.Danger)
      .setDisabled(!isPending)
  );

  const decisionRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`${suggestionAcceptPrefix}:${suggestion.caseNumber}`)
      .setLabel("Accept")
      .setStyle(ButtonStyle.Success)
      .setDisabled(!isPending),
    new ButtonBuilder()
      .setCustomId(`${suggestionDenyPrefix}:${suggestion.caseNumber}`)
      .setLabel("Deny")
      .setStyle(ButtonStyle.Danger)
      .setDisabled(!isPending)
  );

  return new ContainerBuilder()
    .addTextDisplayComponents(text(lines.join("\n")))
    .addSeparatorComponents(separator())
    .addTextDisplayComponents(text(`## Suggestion\n${suggestion.suggestion}`))
    .addSeparatorComponents(separator())
    .addTextDisplayComponents(
      text(
        [
          "## Community Vote",
          `**${upvotes}/${totalVotes} want this**`,
          `**Approval:** ${wantPercent}%`,
          `\`${voteBar(upvotes, totalVotes)}\``,
          `**Downvotes:** ${downvotes}/${totalVotes}`
        ].join("\n")
      )
    )
    .addActionRowComponents(voteRow)
    .addSeparatorComponents(separator())
    .addTextDisplayComponents(text("## Foundership Decision\n**Only Foundership can use Accept / Deny.**"))
    .addActionRowComponents(decisionRow);
}

export function suggestionMessageOptions(suggestion: SuggestionDocument): MessageCreateOptions {
  return {
    components: [suggestionContainer(suggestion)],
    flags: MessageFlags.IsComponentsV2,
    allowedMentions: {
      parse: [],
      repliedUser: false
    }
  };
}

export function suggestionMessageEditOptions(suggestion: SuggestionDocument): MessageEditOptions {
  return suggestionMessageOptions(suggestion) as MessageEditOptions;
}

export function suggestionLogMessageOptions(input: {
  action: "Submitted" | "Accepted" | "Denied";
  suggestion: SuggestionDocument;
  actorId: string;
  reason?: string;
}): MessageCreateOptions {
  const totalVotes = input.suggestion.upvoteUserIds.length + input.suggestion.downvoteUserIds.length;
  const wantPercent = totalVotes === 0 ? 0 : Math.round((input.suggestion.upvoteUserIds.length / totalVotes) * 100);
  const lines = [
    "# Suggestion Log",
    `### ${input.action} - Suggestion #${input.suggestion.caseNumber}`,
    "",
    `**Submitted By:** <@${input.suggestion.authorId}>`,
    `**Action By:** <@${input.actorId}>`,
    `**Status:** ${input.suggestion.status}`,
    `**Votes:** ${input.suggestion.upvoteUserIds.length}/${totalVotes} want (${wantPercent}%)`
  ];

  if (input.reason) {
    lines.push(`**Decision Reason:** ${input.reason}`);
  }

  return {
    components: [
      new ContainerBuilder()
        .addTextDisplayComponents(text(lines.join("\n")))
        .addSeparatorComponents(separator())
        .addTextDisplayComponents(text(`## Suggestion\n${input.suggestion.suggestion}`))
    ],
    flags: MessageFlags.IsComponentsV2,
    allowedMentions: {
      parse: [],
      repliedUser: false
    }
  };
}
