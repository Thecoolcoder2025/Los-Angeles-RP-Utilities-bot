import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  MessageFlags,
  SeparatorBuilder,
  TextDisplayBuilder,
  type MessageCreateOptions,
  type MessageEditOptions
} from "discord.js";
import { formatInfractionType, type InfractionDocument } from "../database/infractionRepository.js";
import type { PromotionDocument } from "../database/promotionRepository.js";
import { footerBannerUrl, infractionBannerUrl, promotionBannerUrl } from "./banners.js";
import { toDiscordTimestamp } from "./discordTime.js";
import { emojis } from "./emojis.js";

type ContainerPayload = {
  components: (ContainerBuilder | TextDisplayBuilder)[];
  flags: MessageFlags.IsComponentsV2;
};

function text(content: string): TextDisplayBuilder {
  return new TextDisplayBuilder().setContent(content);
}

function banner(url: string, description: string): MediaGalleryBuilder {
  return new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(url).setDescription(description));
}

function footer(): MediaGalleryBuilder {
  return banner(footerBannerUrl, "Footer banner");
}

function separator(): SeparatorBuilder {
  return new SeparatorBuilder();
}

function displayTitle(value: string): string {
  const normalized = value.trim().replace(/\s+/g, " ");

  if (!normalized || normalized !== normalized.toUpperCase()) {
    return value;
  }

  const smallWords = new Set(["a", "an", "and", "as", "at", "by", "for", "from", "in", "of", "on", "or", "the", "to"]);

  return normalized
    .toLowerCase()
    .split(" ")
    .map((word, index) => {
      if (word === "afk" || word === "loa") {
        return word.toUpperCase();
      }

      if (index > 0 && smallWords.has(word)) {
        return word;
      }

      return `${word.charAt(0).toUpperCase()}${word.slice(1)}`;
    })
    .join(" ");
}

function paginationRow(input: {
  previousCustomId: string;
  nextCustomId: string;
  page: number;
  totalPages: number;
}): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(input.previousCustomId)
      .setLabel("Previous")
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(input.page <= 1),
    new ButtonBuilder()
      .setCustomId(`page-disabled-${input.page}-${input.totalPages}`)
      .setLabel(`Page ${input.page} / ${input.totalPages}`)
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(true),
    new ButtonBuilder()
      .setCustomId(input.nextCustomId)
      .setLabel("Next")
      .setStyle(ButtonStyle.Primary)
      .setDisabled(input.page >= input.totalPages)
  );
}

function truncate(value: string, maxLength = 180): string {
  if (value.length <= maxLength) {
    return value;
  }

  return `${value.slice(0, maxLength - 3)}...`;
}

function formatDurationSince(startedAt: Date, endedAt = new Date()): string {
  const totalSeconds = Math.max(Math.floor((endedAt.getTime() - startedAt.getTime()) / 1000), 0);
  const days = Math.floor(totalSeconds / 86_400);
  const hours = Math.floor((totalSeconds % 86_400) / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  const seconds = totalSeconds % 60;
  const parts: string[] = [];

  if (days) {
    parts.push(`${days}d`);
  }

  if (hours) {
    parts.push(`${hours}h`);
  }

  if (minutes) {
    parts.push(`${minutes}m`);
  }

  if (parts.length === 0 || (!days && !hours && !minutes)) {
    parts.push(`${seconds}s`);
  }

  return parts.slice(0, 3).join(" ");
}

function payload(container: ContainerBuilder): ContainerPayload {
  return {
    components: [container],
    flags: MessageFlags.IsComponentsV2
  };
}

/**
 * Short "did it work?" replies are plain text without a box. They stay Components V2 messages,
 * because Discord cannot edit a V2 message back to normal content.
 */
function statusMessage(emoji: string, title: string, description: string): ContainerPayload {
  return {
    components: [text(`${emoji} **${displayTitle(title)}**\n${description}`)],
    flags: MessageFlags.IsComponentsV2
  };
}

export function errorContainer(title: string, description: string): ContainerPayload {
  return statusMessage(emojis.error, title, description);
}

/** The reply to anyone who may not use a command. */
export function noPermissionContainer(): ContainerPayload {
  return {
    components: [text(`${emojis.error} You cannot use this command.`)],
    flags: MessageFlags.IsComponentsV2
  };
}

/** A one-line confirmation without a title. */
export function confirmationContainer(message: string): ContainerPayload {
  return {
    components: [text(`${emojis.success} ${message}`)],
    flags: MessageFlags.IsComponentsV2
  };
}

export function successContainer(title: string, description: string): ContainerPayload {
  return statusMessage(emojis.success, title, description);
}

export function commandUsageLogContainer(input: {
  commandName: string;
  userId: string;
  userTag?: string;
  guildId: string | null;
  channelId: string | null;
  interactionId?: string;
  status: "Completed" | "Failed";
  usedAt: Date;
  details?: { label: string; value: string }[];
}): ContainerPayload {
  const channel = input.channelId ? `<#${input.channelId}>` : "Unknown";
  const guild = input.guildId ?? "Unknown";
  const commandName =
    input.commandName.startsWith("/") || input.commandName.includes(":") ? input.commandName : `/${input.commandName}`;
  const status = input.status;
  const details = input.details?.length
    ? input.details.map((detail) => `**${detail.label}:** ${truncate(detail.value, 900)}`).join("\n")
    : "No extra details.";
  const container = new ContainerBuilder()
    .addTextDisplayComponents(text(`# Command Log\n### ${commandName}\n**Status:** ${status}`))
    .addSeparatorComponents(separator())
    .addTextDisplayComponents(
      text(
        [
          "## User",
          `**User:** <@${input.userId}>${input.userTag ? ` (${input.userTag})` : ""}`,
          `**User ID:** ${input.userId}`,
          "",
          "## Context",
          `**Channel:** ${channel}${input.channelId ? ` (${input.channelId})` : ""}`,
          `**Guild ID:** ${guild}`,
          ...(input.interactionId ? [`**Interaction ID:** ${input.interactionId}`] : []),
          `**Used At:** ${toDiscordTimestamp(input.usedAt)}`
        ].join("\n")
      )
    )
    .addSeparatorComponents(separator())
    .addTextDisplayComponents(text(`## Details\n${details}`));

  return payload(container);
}

export type ModerationCaseView = {
  /** Missing when the case could not be saved. */
  caseNumber?: number;
  emoji: string;
  title: string;
  userId: string;
  moderatorId: string;
  reason: string;
  durationName?: string;
  /** null when the action does not send a DM. */
  dmSent: boolean | null;
  createdAt: Date;
  /** Who removed it, only for removed warnings. */
  removedBy?: string;
  /** Only for warnings that are too old to count. */
  expired?: boolean;
};

function caseStatus(input: ModerationCaseView): string[] {
  if (input.removedBy) {
    return [`**Status:** Removed by <@${input.removedBy}>`];
  }

  return input.expired ? ["**Status:** Expired"] : [];
}

export function moderationLogContainer(input: ModerationCaseView): ContainerPayload {
  const details = [
    `**Case ID:** ${input.caseNumber === undefined ? "Not saved" : `#${input.caseNumber}`}`,
    `**User:** <@${input.userId}> (${input.userId})`,
    `**Moderator:** <@${input.moderatorId}> (${input.moderatorId})`,
    ...(input.durationName ? [`**Duration:** ${input.durationName}`] : []),
    `**Reason:** ${input.reason}`,
    ...(input.dmSent === null ? [] : [`**DM:** ${input.dmSent ? "Sent" : "Not sent"}`]),
    ...caseStatus(input)
  ];

  return payload(
    new ContainerBuilder()
      .addTextDisplayComponents(text(`## ${input.emoji} ${input.title}`))
      .addSeparatorComponents(separator())
      .addTextDisplayComponents(text(details.join("\n")))
      .addSeparatorComponents(separator())
      .addTextDisplayComponents(text(`-# ${toDiscordTimestamp(input.createdAt)}`))
  );
}

export function moderationHistoryContainer(input: {
  userId: string;
  total: number;
  cases: ModerationCaseView[];
  page: number;
  totalPages: number;
  previousCustomId: string;
  nextCustomId: string;
}): ContainerPayload {
  const container = new ContainerBuilder().addTextDisplayComponents(
    text(`## Moderation History\n**User:** <@${input.userId}> (${input.userId})\n**Total Cases:** ${input.total}`)
  );

  if (input.cases.length === 0) {
    container.addSeparatorComponents(separator()).addTextDisplayComponents(text("No cases found."));
  }

  for (const entry of input.cases) {
    const lines = [
      `### ${entry.emoji} ${entry.title} \u2022 Case #${entry.caseNumber}`,
      ...(entry.durationName ? [`**Duration:** ${entry.durationName}`] : []),
      `**Reason:** ${truncate(entry.reason)}`,
      `**Moderator:** <@${entry.moderatorId}>`,
      ...caseStatus(entry),
      `-# ${toDiscordTimestamp(entry.createdAt)}`
    ];

    container.addSeparatorComponents(separator()).addTextDisplayComponents(text(lines.join("\n")));
  }

  if (input.totalPages > 1) {
    container.addSeparatorComponents(separator()).addActionRowComponents(paginationRow(input));
  }

  return payload(container);
}

function retirementBody(infraction: InfractionDocument): ContainerBuilder {
  const details = [`### Retirement reason\n> ${infraction.reason}`];

  if (infraction.retirementMessage) {
    details.push(`### Retirement message\n> ${infraction.retirementMessage}`);
  }

  const caseLine = [`Case #${infraction.caseNumber}`, toDiscordTimestamp(infraction.createdAt)];

  if (infraction.status !== "Active") {
    caseLine.push(`**${infraction.status}**`);
  }

  return new ContainerBuilder()
    .setAccentColor(0xf1c40f)
    .addTextDisplayComponents(
      text(
        `# \u{1FAE1} Staff Retirement\n<@${infraction.staffId}> has retired from the staff team.\nThank you for your time and service!`
      )
    )
    .addSeparatorComponents(separator())
    .addTextDisplayComponents(text(details.join("\n")))
    .addSeparatorComponents(separator())
    .addTextDisplayComponents(text(`-# ${caseLine.join(" \u2022 ")}`));
}

export function infractionContainer(
  infraction: InfractionDocument,
  title = "STAFF INFRACTION",
  options: { showCaseUpdates?: boolean; compactClosedCase?: boolean; compactDetails?: boolean; showStatus?: boolean } = {
    showCaseUpdates: true
  }
): ContainerPayload {
  const status = infraction.status === "Revoked" || infraction.status === "Appealed" ? `**${infraction.status}**` : infraction.status;
  const isClosedCase = infraction.status === "Revoked" || infraction.status === "Appealed";
  const compactDetails = options.compactDetails === true || (isClosedCase && options.compactClosedCase !== false);
  const lines = [
    `## ${displayTitle(title)}`,
    "",
    `**Case #${infraction.caseNumber}**`,
    `**Staff Member:** <@${infraction.staffId}>`,
    `**Infraction Type:** ${formatInfractionType(infraction.type)}`
  ];

  if (options.showStatus) {
    lines.push(`**Status:** ${status}`);
  }

  if (!compactDetails) {
    lines.push(`**Reason:** ${infraction.reason}`);
  }

  if (!compactDetails && infraction.ranksDown !== undefined) {
    lines.push(`**Ranks Down:** ${infraction.ranksDown}`);
  }

  const isRetirement = infraction.type === "Retirement";
  const container = isRetirement
    ? retirementBody(infraction)
    : new ContainerBuilder()
        .addMediaGalleryComponents(banner(infractionBannerUrl, "Infraction banner"))
        .addTextDisplayComponents(text(lines.join("\n")));

  if (!compactDetails && !isRetirement) {
    container
      .addSeparatorComponents(separator())
      .addTextDisplayComponents(
        text(`**Issued By:** <@${infraction.issuerId}>\n**Issued At:** ${toDiscordTimestamp(infraction.createdAt)}`)
      );
  }

  if (!compactDetails && options.showCaseUpdates && infraction.appealReason && infraction.appealedBy && infraction.appealedAt) {
    container
      .addSeparatorComponents(separator())
      .addTextDisplayComponents(
        text(
          `## Appeal Information\n**Appeal Reason:** ${infraction.appealReason}\n**Appealed By:** <@${infraction.appealedBy}>\n**Appealed At:** ${toDiscordTimestamp(infraction.appealedAt)}`
        )
      );
  }

  if (!compactDetails && options.showCaseUpdates && infraction.revocationReason && infraction.revokedBy && infraction.revokedAt) {
    container
      .addSeparatorComponents(separator())
      .addTextDisplayComponents(
        text(
          `## Revocation Information\n**Revocation Reason:** ${infraction.revocationReason}\n**Revoked By:** <@${infraction.revokedBy}>\n**Revoked At:** ${toDiscordTimestamp(infraction.revokedAt)}`
        )
      );
  }

  container.addMediaGalleryComponents(footer());

  return payload(container);
}

export function infractionCreatedContainer(infraction: InfractionDocument): ContainerPayload {
  return infractionContainer(infraction, "STAFF INFRACTION CREATED");
}

export function infractionViewContainer(infraction: InfractionDocument): ContainerPayload {
  return infractionContainer(infraction, "STAFF INFRACTION", {
    showCaseUpdates: true,
    compactClosedCase: false,
    compactDetails: false,
    showStatus: true
  });
}

export function infractionStatusDmContainer(infraction: InfractionDocument): ContainerPayload {
  const isRevoked = infraction.status === "Revoked";
  const statusReason = isRevoked ? infraction.revocationReason : infraction.appealReason;
  const updatedBy = isRevoked ? infraction.revokedBy : infraction.appealedBy;
  const updatedAt = isRevoked ? infraction.revokedAt : infraction.appealedAt;
  const label = isRevoked ? "Revoked" : "Appealed";

  return payload(
    new ContainerBuilder()
      .addTextDisplayComponents(
        text(
          [
            `## Infraction ${label}`,
            `**Case #${infraction.caseNumber}**`,
            `**Status:** **${label}**`,
            `**Infraction Type:** ${formatInfractionType(infraction.type)}`,
            `**Reason:** ${statusReason ?? "Not provided"}`,
            ...(updatedBy ? [`**Updated By:** <@${updatedBy}>`] : []),
            ...(updatedAt ? [`**Updated At:** ${toDiscordTimestamp(updatedAt)}`] : [])
          ].join("\n")
        )
      )
  );
}

export function chainOfCommandDeniedContainer(input: {
  reason: string;
  issuerRankName: string;
  targetRankName: string;
}): ContainerPayload {
  return errorContainer(
    "Chain of Command",
    `${input.reason}\n**Your Rank:** ${input.issuerRankName}\n**Target Rank:** ${input.targetRankName}`
  );
}

export function afkSetContainer(reason: string): ContainerPayload {
  return successContainer("AFK", `Your AFK status has been set.\n**Reason:** ${truncate(reason, 300)}`);
}

export function afkClearedContainer(input: { reason: string; createdAt: Date }): ContainerPayload {
  return successContainer(
    "Welcome Back",
    `Your AFK status has been removed.\n**Reason:** ${truncate(input.reason, 220)}\n**AFK For:** ${formatDurationSince(input.createdAt)}`
  );
}

export function afkNoticeContainer(input: {
  statuses: { userId: string; reason: string; createdAt: Date }[];
  notifiedUserId: string;
}): ContainerPayload {
  const description = input.statuses
    .slice(0, 5)
    .map((status) =>
      [
        `**<@${status.userId}> is AFK**`,
        `**Reason:** ${truncate(status.reason)}`,
        `**AFK For:** ${formatDurationSince(status.createdAt)}`,
        `**Since:** ${toDiscordTimestamp(status.createdAt)}`
      ].join("\n")
    )
    .join("\n\n");

  return payload(
    new ContainerBuilder()
      .addTextDisplayComponents(
        text(
          [
            `## AFK Notice`,
            `<@${input.notifiedUserId}>`,
            "",
            description || "No AFK users found."
          ].join("\n")
        )
      )
  );
}

export function massInfractionCompleteContainer(input: {
  successes: { staffId: string; caseNumber: number }[];
  denied: { staffId: string; reason: string }[];
}): ContainerPayload {
  const successful = input.successes.length
    ? input.successes.map((item) => `<@${item.staffId}> - Case #${item.caseNumber}`).join("\n")
    : "None";
  const denied = input.denied.length
    ? input.denied.map((item) => `<@${item.staffId}> - ${item.reason}`).join("\n")
    : "None";

  return payload(
    new ContainerBuilder()
      .addMediaGalleryComponents(banner(infractionBannerUrl, "Infraction banner"))
      .addTextDisplayComponents(text(`## Mass Infraction Complete\n\n${emojis.success} **Successful**\n${successful}`))
      .addSeparatorComponents(separator())
      .addTextDisplayComponents(text(`${emojis.error} **Denied / Failed**\n${denied}`))
      .addMediaGalleryComponents(footer())
  );
}

export function infractionHistoryContainer(input: {
  staffId: string;
  total: number;
  infractions: InfractionDocument[];
  page?: number;
  pageSize?: number;
  previousCustomId?: string;
  nextCustomId?: string;
}): ContainerPayload {
  const page = input.page ?? 1;
  const pageSize = input.pageSize ?? Math.max(input.infractions.length, 1);
  const totalPages = Math.max(Math.ceil(input.total / pageSize), 1);
  const container = new ContainerBuilder()
    .addMediaGalleryComponents(banner(infractionBannerUrl, "Infraction banner"))
    .addTextDisplayComponents(
      text(`## Staff Infraction History\n**Staff Member:** <@${input.staffId}>\n**Total Infractions:** ${input.total}`)
    );

  if (input.infractions.length === 0) {
    return payload(container.addSeparatorComponents(separator()).addTextDisplayComponents(text("No infractions found.")));
  }

  for (const infraction of input.infractions) {
    const status =
      infraction.status === "Revoked" || infraction.status === "Appealed" ? `**${infraction.status}**` : infraction.status;
    const lines = [
      `### Case #${infraction.caseNumber}`,
      `**Staff Member:** <@${infraction.staffId}>`,
      `**Type:** ${formatInfractionType(infraction.type)}`,
      `**Status:** ${status}`,
      `**Reason:** ${truncate(infraction.reason)}`,
      `**Issued By:** <@${infraction.issuerId}>`,
      `**Issued At:** ${toDiscordTimestamp(infraction.createdAt)}`
    ];

    if (infraction.status === "Revoked" && infraction.revocationReason) {
      lines.push(`**Revocation Reason:** ${truncate(infraction.revocationReason)}`);
    }

    if (infraction.status === "Appealed" && infraction.appealReason) {
      lines.push(`**Appeal Reason:** ${truncate(infraction.appealReason)}`);
    }

    container.addSeparatorComponents(separator()).addTextDisplayComponents(text(lines.join("\n")));
  }

  container.addMediaGalleryComponents(footer());

  if (input.previousCustomId && input.nextCustomId) {
    container
      .addSeparatorComponents(separator())
      .addActionRowComponents(
        paginationRow({
          previousCustomId: input.previousCustomId,
          nextCustomId: input.nextCustomId,
          page,
          totalPages
        })
      );
  }

  return payload(container);
}

export function promotionContainer(promotion: PromotionDocument, newRankName: string): ContainerPayload {
  return payload(
    new ContainerBuilder()
      .addMediaGalleryComponents(banner(promotionBannerUrl, "Promotion banner"))
      .addTextDisplayComponents(
        text(
          [
            "## Staff Promotion",
            "",
            `**Promotion Case #${promotion.caseNumber}**`,
            `**Staff Member:** <@${promotion.staffId}>`,
            `**New Rank:** ${newRankName}`,
            `**Reason:** ${promotion.reason}`
          ].join("\n")
        )
      )
      .addSeparatorComponents(separator())
      .addTextDisplayComponents(
        text(`**Issued By:** <@${promotion.issuerId}>\n**Issued At:** ${toDiscordTimestamp(promotion.createdAt)}`)
      )
      .addMediaGalleryComponents(footer())
  );
}

export function massPromotionCompleteContainer(input: {
  successes: { staffId: string; caseNumber: number; newRankName: string }[];
  failures: { staffId: string; reason: string }[];
}): ContainerPayload {
  const successful = input.successes.length
    ? input.successes.map((item) => `<@${item.staffId}> - Promotion Case #${item.caseNumber}`).join("\n")
    : "None";
  const failures = input.failures.length
    ? input.failures.map((item) => `<@${item.staffId}> - ${item.reason}`).join("\n")
    : "None";

  return payload(
    new ContainerBuilder()
      .addMediaGalleryComponents(banner(promotionBannerUrl, "Promotion banner"))
      .addTextDisplayComponents(text(`## Mass Promotion Complete\n\n${emojis.success} **Successful**\n${successful}`))
      .addSeparatorComponents(separator())
      .addTextDisplayComponents(text(`${emojis.error} **Denied / Failed**\n${failures}`))
      .addMediaGalleryComponents(footer())
  );
}

export function promotionHistoryContainer(input: {
  staffId: string;
  total: number;
  promotions: { promotion: PromotionDocument; newRankName: string }[];
  page?: number;
  pageSize?: number;
  previousCustomId?: string;
  nextCustomId?: string;
}): ContainerPayload {
  const page = input.page ?? 1;
  const pageSize = input.pageSize ?? Math.max(input.promotions.length, 1);
  const totalPages = Math.max(Math.ceil(input.total / pageSize), 1);
  const container = new ContainerBuilder()
    .addMediaGalleryComponents(banner(promotionBannerUrl, "Promotion banner"))
    .addTextDisplayComponents(
      text(`## Staff Promotion History\n**Staff Member:** <@${input.staffId}>\n**Total Promotions:** ${input.total}`)
    );

  if (input.promotions.length === 0) {
    return payload(container.addSeparatorComponents(separator()).addTextDisplayComponents(text("No promotions found.")));
  }

  for (const { promotion, newRankName } of input.promotions) {
    container.addSeparatorComponents(separator()).addTextDisplayComponents(
      text(
        [
          `### Case #${promotion.caseNumber}`,
          `**New Rank:** ${newRankName}`,
          `**Reason:** ${truncate(promotion.reason)}`,
          `**Issued By:** <@${promotion.issuerId}>`,
          `**Issued At:** ${toDiscordTimestamp(promotion.createdAt)}`
        ].join("\n")
      )
    );
  }

  container.addMediaGalleryComponents(footer());

  if (input.previousCustomId && input.nextCustomId) {
    container
      .addSeparatorComponents(separator())
      .addActionRowComponents(
        paginationRow({
          previousCustomId: input.previousCustomId,
          nextCustomId: input.nextCustomId,
          page,
          totalPages
        })
      );
  }

  return payload(container);
}

export function asMessageCreateOptions(containerPayload: ContainerPayload): MessageCreateOptions {
  return {
    ...containerPayload,
    allowedMentions: {
      parse: [],
      repliedUser: false
    }
  };
}

export function asMessageCreateOptionsWithUserMentions(
  containerPayload: ContainerPayload,
  userIds: string[]
): MessageCreateOptions {
  return {
    ...containerPayload,
    allowedMentions: {
      parse: [],
      users: [...new Set(userIds.filter(Boolean))],
      repliedUser: false
    }
  };
}

export function asMessageEditOptions(containerPayload: ContainerPayload): MessageEditOptions {
  return {
    ...containerPayload,
    allowedMentions: {
      parse: [],
      repliedUser: false
    }
  };
}
