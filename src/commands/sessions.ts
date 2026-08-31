import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  ContainerBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  MessageFlags,
  ModalBuilder,
  SeparatorBuilder,
  SeparatorSpacingSize,
  SlashCommandBuilder,
  TextDisplayBuilder,
  TextInputBuilder,
  TextInputStyle,
  type Client,
  type Guild,
  type GuildMember,
  type TextChannel
} from "discord.js";
import { env } from "../config/env.js";
import {
  cancelSessionVote,
  getSessionState,
  saveSessionInfoMessage,
  setSessionBoosted,
  setSessionVoteMessage,
  shutdownSession,
  startSessionFromVote,
  startSessionVote,
  startSessionWithoutVote,
  toggleSessionVote,
  type SessionDocument
} from "../database/sessionRepository.js";
import { logger } from "../logger.js";
import { fetchErlcServer } from "../services/erlcApi.js";
import { canManageSessions, canUseBoeSessions } from "../staff/permissions.js";
import type { ComponentHandler } from "../components/types.js";
import type { ModalHandler } from "../modals/types.js";
import { footerBannerUrl, sessionBannerUrl } from "../utils/banners.js";
import { asMessageCreateOptions, asMessageEditOptions, errorContainer, successContainer } from "../utils/containers.js";
import { toDiscordTimestamp } from "../utils/discordTime.js";
import type { SlashCommand } from "./types.js";

const sessionActionPrefix = "session";
const sessionVoteButtonId = "session-vote";
const sessionNotifyButtonId = "session-notifications";
const startOverrideModalId = "session-start-override-form";

type LiveServerInfo = {
  serverName: string;
  serverOwner: string;
  players: string;
  queue: string;
  moderating: string;
};

function text(content: string): TextDisplayBuilder {
  return new TextDisplayBuilder().setContent(content);
}

function separator(): SeparatorBuilder {
  return new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Large).setDivider(true);
}

function button(customId: string, label: string, style: ButtonStyle, disabled = false): ButtonBuilder {
  return new ButtonBuilder().setCustomId(customId).setLabel(label).setStyle(style).setDisabled(disabled);
}

function row(...buttons: ButtonBuilder[]): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(...buttons);
}

function sessionBanner(description = "Session banner"): MediaGalleryBuilder {
  return new MediaGalleryBuilder().addItems(
    new MediaGalleryItemBuilder().setURL(sessionBannerUrl).setDescription(description)
  );
}

function footerBanner(): MediaGalleryBuilder {
  return new MediaGalleryBuilder().addItems(
    new MediaGalleryItemBuilder().setURL(footerBannerUrl).setDescription("Footer banner")
  );
}

function sessionPayload(container: ContainerBuilder, roleIds: string[] = [], userIds: string[] = [], pingHere = false) {
  return {
    components: [container],
    flags: MessageFlags.IsComponentsV2 as MessageFlags.IsComponentsV2,
    allowedMentions: {
      parse: pingHere ? ["everyone" as const] : [],
      roles: [...new Set(roleIds.filter(Boolean))],
      users: [...new Set(userIds.filter(Boolean))],
      repliedUser: false
    }
  };
}

function sessionMentionRoleIds(): string[] {
  return [...new Set([env.sessionPingRoleId, ...env.sessionStaffBoardPingRoleIds].filter((roleId): roleId is string => Boolean(roleId)))];
}

function sessionMentionContent(pingHere = false): string | undefined {
  const roleIds = sessionMentionRoleIds();
  const mentions = [
    ...(pingHere ? ["@here"] : []),
    ...roleIds.map((roleId) => `<@&${roleId}>`)
  ];
  return mentions.length ? mentions.join(" ") : undefined;
}

function withSessionMentions(lines: string[], pingHere = false): string[] {
  const mentions = sessionMentionContent(pingHere);
  return mentions ? [mentions, ...lines] : lines;
}

function mentionUsers(userIds: string[]): string {
  return [...new Set(userIds.filter(Boolean))].map((userId) => `<@${userId}>`).join(" ");
}

function statusLine(state: SessionDocument): string {
  return state.status === "ONLINE" ? "🟢 Session Online" : "🔴 Session Offline";
}

function voteCount(state: SessionDocument): string {
  return `${state.vote.voters.length}/${state.vote.requiredVotes || env.sessionVotesRequired}`;
}

function liveServerLines(live: LiveServerInfo): string[] {
  return [
    "",
    `**Players:** ${live.players}`,
    `**Queue:** ${live.queue}`,
    `**Currently Moderating:** ${live.moderating}`
  ];
}

function startMethodLabel(value: string | undefined): string {
  return value === "BOE_OVERRIDE" ? "BoE Override" : "Vote";
}

function formatDuration(startedAt: Date, endedAt = new Date()): string {
  const totalMinutes = Math.max(Math.floor((endedAt.getTime() - startedAt.getTime()) / 60_000), 0);
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  const parts: string[] = [];

  if (days) {
    parts.push(`${days} day${days === 1 ? "" : "s"}`);
  }

  if (hours) {
    parts.push(`${hours} hour${hours === 1 ? "" : "s"}`);
  }

  parts.push(`${minutes} minute${minutes === 1 ? "" : "s"}`);
  return parts.slice(0, 3).join(" ");
}

function remainingCooldown(lastBoostAt: Date | null | undefined): string | null {
  if (!lastBoostAt) {
    return null;
  }

  const cooldownMs = env.sessionBoostCooldownMinutes * 60_000;
  const expiresAt = lastBoostAt.getTime() + cooldownMs;
  const remainingMs = expiresAt - Date.now();

  if (remainingMs <= 0) {
    return null;
  }

  const minutes = Math.ceil(remainingMs / 60_000);
  return `${minutes} minute${minutes === 1 ? "" : "s"}`;
}

async function getLiveServerInfo(): Promise<LiveServerInfo> {
  try {
    const server = await fetchErlcServer({ Staff: true, Queue: true });
    const staff = server.Staff;
    const moderating =
      Object.keys(staff?.Admins ?? {}).length + Object.keys(staff?.Mods ?? {}).length + Object.keys(staff?.Helpers ?? {}).length;

    return {
      serverName: server.Name ?? env.erlcServerName,
      serverOwner: env.erlcServerOwner,
      players:
        server.CurrentPlayers !== undefined && server.MaxPlayers !== undefined
          ? `${server.CurrentPlayers}/${server.MaxPlayers}`
          : "Unable to retrieve",
      queue: String(server.Queue?.length ?? 0),
      moderating: String(moderating)
    };
  } catch {
    return {
      serverName: env.erlcServerName,
      serverOwner: env.erlcServerOwner,
      players: "Unable to retrieve",
      queue: "Unable to retrieve",
      moderating: "Unable to retrieve"
    };
  }
}

async function sessionsChannel(client: Client): Promise<TextChannel | null> {
  if (!env.sessionsChannelId) {
    return null;
  }

  const channel = await client.channels.fetch(env.sessionsChannelId).catch(() => null);

  if (channel?.type !== ChannelType.GuildText) {
    return null;
  }

  return channel;
}

async function requireSessionChannel(client: Client): Promise<TextChannel> {
  const channel = await sessionsChannel(client);

  if (!channel) {
    throw new Error("Sessions channel is not configured or could not be found.");
  }

  return channel;
}

async function fetchMember(interaction: { guild: Guild | null; user: { id: string } }): Promise<GuildMember | null> {
  return interaction.guild?.members.fetch(interaction.user.id).catch(() => null) ?? null;
}

async function requireSessionManager(interaction: { guild: Guild | null; user: { id: string } }): Promise<GuildMember | null> {
  const member = await fetchMember(interaction);

  if (!member || !canManageSessions(member)) {
    return null;
  }

  return member;
}

function managementPanelPayload(state: SessionDocument, member: GuildMember) {
  const isBoe = canUseBoeSessions(member);
  const voteStatus = state.vote.passed ? "Passed" : state.vote.active ? "Active" : "None";
  const lines = [
    "## Session Management",
    `**Status:** ${state.status === "ONLINE" ? "Online" : "Offline"}`,
    `**Vote:** ${voteStatus}`,
    `**Votes:** ${voteCount(state)}`,
    `**Last Updated:** ${toDiscordTimestamp(new Date(), "R")}`
  ];

  if (state.currentSession) {
    lines.push(
      `**Session Manager:** <@${state.currentSession.managerId}>`,
      `**Started:** ${toDiscordTimestamp(state.currentSession.startedAt)}`,
      `**Start Method:** ${startMethodLabel(state.currentSession.startMethod)}`
    );
  }

  const cooldown = remainingCooldown(state.lastBoostAt);

  if (cooldown) {
    lines.push(`**Boost Cooldown:** ${cooldown} remaining`);
  }

  const container = new ContainerBuilder()
    .addTextDisplayComponents(text(`${lines.join("\n")}\n\nUse the controls below to manage the session.`))
    .addSeparatorComponents(separator())
    .addMediaGalleryComponents(footerBanner())
    .addSeparatorComponents(separator());

  if (state.status === "ONLINE") {
    container.addActionRowComponents(
      row(
        button("session-shutdown", "Shutdown Session", ButtonStyle.Danger),
        button("session-boost", "Post Boost Message", ButtonStyle.Secondary),
        button("session-full", "Post Server Full Message", ButtonStyle.Secondary),
        button("session-refresh", "Refresh", ButtonStyle.Secondary)
      )
    );
  } else if (state.vote.passed) {
    const buttons = [
      button("session-startup", "Start With Vote", ButtonStyle.Success),
      ...(isBoe ? [button("session-start-override", "Start Without Vote", ButtonStyle.Primary)] : []),
      button("session-refresh", "Refresh", ButtonStyle.Secondary)
    ];
    container.addActionRowComponents(row(...buttons));
  } else if (state.vote.active) {
    const buttons = [
      button("session-startup", "Start With Vote", ButtonStyle.Success, state.vote.voters.length === 0),
      ...(isBoe ? [button("session-cancel-vote", "Cancel Vote", ButtonStyle.Danger), button("session-start-override", "Start Without Vote", ButtonStyle.Primary)] : []),
      button("session-refresh", "Refresh", ButtonStyle.Secondary)
    ];
    container.addActionRowComponents(row(...buttons));
  } else {
    const buttons = [
      button("session-start-vote", "Start Vote", ButtonStyle.Success),
      ...(isBoe ? [button("session-start-override", "Start Without Vote", ButtonStyle.Primary)] : []),
      button("session-refresh", "Refresh", ButtonStyle.Secondary)
    ];
    container.addActionRowComponents(row(...buttons));
  }

  return sessionPayload(container);
}

function confirmPayload(input: {
  title: string;
  description: string;
  confirmCustomId: string;
  cancelCustomId?: string;
}) {
  return sessionPayload(
    new ContainerBuilder()
      .addTextDisplayComponents(text(`## ${input.title}\n${input.description}`))
      .addActionRowComponents(
        row(
          button(input.confirmCustomId, "Confirm", ButtonStyle.Danger),
          button(input.cancelCustomId ?? "session-refresh", "Go Back", ButtonStyle.Secondary)
        )
      )
  );
}

async function sessionInfoPayload(state: SessionDocument) {
  const live = await getLiveServerInfo();
  const statusButtonLabel = state.status === "ONLINE" ? "Session Online" : "Session Offline";
  const introLines = [
    "## Session Info",
    "> Our sessions are hosted by our **SHRs**. We like to see you.",
    `> **Last Updated:** ${toDiscordTimestamp(new Date(), "R")}`
  ];
  const serverLines = [
    `**Server Name:** ${live.serverName}`,
    `**Server Owner:** ${live.serverOwner}`,
    `**Server Code:** ${env.erlcServerCode}`
  ];
  const statusLines: string[] = [];

  if (state.status === "ONLINE" && state.currentSession) {
    statusLines.push(
      `**In-game Players:** ${live.players}`,
      `**Currently Moderating:** ${live.moderating}`,
      `**In-Queue Players:** ${live.queue}`,
      "",
      `**Session Manager:** <@${state.currentSession.managerId}>`,
      `**Session Started:** ${toDiscordTimestamp(state.currentSession.startedAt)}`
    );
  } else {
    statusLines.push("**Current Status:** Offline", "There is currently no active session.");
  }

  return sessionPayload(
    new ContainerBuilder()
      .addMediaGalleryComponents(sessionBanner())
      .addSeparatorComponents(separator())
      .addTextDisplayComponents(text(introLines.join("\n")))
      .addSeparatorComponents(separator())
      .addTextDisplayComponents(text(`### Server Information\n${serverLines.join("\n")}`))
      .addSeparatorComponents(separator())
      .addTextDisplayComponents(text(`### Session Status\n${statusLines.join("\n")}`))
      .addSeparatorComponents(separator())
      .addMediaGalleryComponents(footerBanner())
      .addSeparatorComponents(separator())
      .addActionRowComponents(
        row(
          button(sessionNotifyButtonId, "Sessions Ping Role", ButtonStyle.Secondary),
          button("session-info-status", statusButtonLabel, state.status === "ONLINE" ? ButtonStyle.Success : ButtonStyle.Secondary, true)
        )
      )
  );
}

async function voteMessagePayload(state: SessionDocument, mode: "active" | "passed" | "cancelled") {
  const title =
    mode === "passed" ? "Session Vote Passed" : mode === "cancelled" ? "Session Vote Cancelled" : "Session Vote";
  const description =
    mode === "passed"
      ? "We have received enough votes to start a session!"
      : mode === "cancelled"
        ? "The current Session Vote has been cancelled."
        : "Would you participate if we started an ER:LC session?";
  const startedBy = state.vote.startedBy ? `<@${state.vote.startedBy}>` : "Unknown";
  const introLines = withSessionMentions([`## ${title}`, description], mode !== "cancelled");
  const serverLines = [
    `**Server Name:** ${env.erlcServerName}`,
    `**Server Owner:** ${env.erlcServerOwner}`,
    `**Server Code:** ${env.erlcServerCode}`
  ];
  const voteLines = [
    `**Votes:** ${voteCount(state)}`,
    `**Required:** ${state.vote.requiredVotes || env.sessionVotesRequired}`,
    `**Started By:** ${startedBy}`,
    ...(mode === "cancelled" ? ["**Session Status:** Offline"] : [])
  ];
  const container = new ContainerBuilder()
    .addMediaGalleryComponents(sessionBanner())
    .addSeparatorComponents(separator())
    .addTextDisplayComponents(text(introLines.join("\n")))
    .addSeparatorComponents(separator())
    .addTextDisplayComponents(text(`### Server Information\n${serverLines.join("\n")}`))
    .addSeparatorComponents(separator())
    .addTextDisplayComponents(text(`### Vote Information\n${voteLines.join("\n")}`))
    .addSeparatorComponents(separator())
    .addMediaGalleryComponents(footerBanner())
    .addSeparatorComponents(separator())
    .addActionRowComponents(row(button(sessionVoteButtonId, "Vote", ButtonStyle.Success, mode !== "active")));

  return sessionPayload(container, sessionMentionRoleIds(), [], mode !== "cancelled");
}

async function announcementPayload(input: {
  title: string;
  description: string;
  state: SessionDocument;
  includeLive?: boolean;
  includeDuration?: string;
  pingRoles?: boolean;
  pingHere?: boolean;
  mentionUserIds?: string[];
}) {
  const live = await getLiveServerInfo();
  const userMentions = mentionUsers(input.mentionUserIds ?? []);
  const introLines = [
    `## ${input.title}`,
    input.description
  ];
  const serverLines = [
    `**Server Name:** ${env.erlcServerName}`,
    `**Server Owner:** ${env.erlcServerOwner}`,
    `**Server Code:** ${env.erlcServerCode}`
  ];
  const sessionLines: string[] = [];

  if (userMentions) {
    sessionLines.push(`**Voters:** ${userMentions}`);
  }

  if (input.includeLive) {
    sessionLines.push(`**Players:** ${live.players}`, `**Queue:** ${live.queue}`, `**Currently Moderating:** ${live.moderating}`);
  }

  if (input.state.currentSession) {
    sessionLines.push(`**Session Manager:** <@${input.state.currentSession.managerId}>`);
  }

  if (input.includeDuration) {
    sessionLines.push(`**Session Duration:** ${input.includeDuration}`);
  }

  const container = new ContainerBuilder()
      .addMediaGalleryComponents(sessionBanner())
      .addSeparatorComponents(separator())
      .addTextDisplayComponents(text((input.pingRoles === false ? introLines : withSessionMentions(introLines, input.pingHere)).join("\n")))
      .addSeparatorComponents(separator())
      .addTextDisplayComponents(text(`### Server Information\n${serverLines.join("\n")}`));

  if (sessionLines.length) {
    container.addSeparatorComponents(separator()).addTextDisplayComponents(text(`### Session Information\n${sessionLines.join("\n")}`));
  }

  container.addSeparatorComponents(separator()).addMediaGalleryComponents(footerBanner());

  return sessionPayload(
    container,
    input.pingRoles === false ? [] : sessionMentionRoleIds(),
    input.mentionUserIds ?? [],
    input.pingHere === true
  );
}

function startOverrideModal(): ModalBuilder {
  return new ModalBuilder()
    .setCustomId(startOverrideModalId)
    .setTitle("Start Session Without Vote")
    .addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder()
          .setCustomId("reason")
          .setLabel("Reason")
          .setStyle(TextInputStyle.Paragraph)
          .setMinLength(3)
          .setMaxLength(1000)
          .setRequired(true)
          .setPlaceholder("Explain why this session is starting without a vote.")
      )
    );
}

async function updateSessionInfoPanel(guild: Guild, state?: SessionDocument, createIfMissing = false): Promise<void> {
  const sessionState = state ?? await getSessionState(guild.id);
  const channel = await sessionsChannel(guild.client);

  if (!channel || channel.id !== env.sessionsChannelId) {
    return;
  }

  if (sessionState.sessionInfoMessageId) {
    const message = await channel.messages.fetch(sessionState.sessionInfoMessageId).catch(() => null);

    if (message) {
      await message.edit(await sessionInfoPayload(sessionState));
      return;
    }
  }

  if (!createIfMissing) {
    return;
  }

  const message = await channel.send(await sessionInfoPayload(sessionState));
  await saveSessionInfoMessage(guild.id, channel.id, message.id);
}

async function updateVoteMessage(client: Client, state: SessionDocument, mode: "active" | "passed" | "cancelled"): Promise<void> {
  if (!state.vote.messageId) {
    return;
  }

  const channel = await sessionsChannel(client);
  const message = await channel?.messages.fetch(state.vote.messageId).catch(() => null);

  await message?.edit(await voteMessagePayload(state, mode)).catch(() => null);
}

function sessionLogPayload(input: {
  action: string;
  executedBy: string;
  guildId: string;
  sessionId?: string | null;
  startMethod?: string | null;
  details?: { label: string; value: string }[];
}) {
  const details = input.details?.length
    ? input.details.map((detail) => `**${detail.label}:** ${detail.value}`).join("\n")
    : "No extra details.";

  return sessionPayload(
    new ContainerBuilder()
      .addMediaGalleryComponents(sessionBanner("Session log banner"))
      .addSeparatorComponents(separator())
      .addTextDisplayComponents(
        text(
          [
            "## Session Log",
            `**Action:** ${input.action}`,
            `**Executed By:** <@${input.executedBy}>`,
            `**Used At:** ${toDiscordTimestamp(new Date())}`
          ].join("\n")
        )
      )
      .addSeparatorComponents(separator())
      .addTextDisplayComponents(
        text(
          [
            "### Session Information",
            `**Session ID:** ${input.sessionId ?? "None"}`,
            `**Start Method:** ${input.startMethod ?? "None"}`,
            `**Session Channel:** ${env.sessionsChannelId ? `<#${env.sessionsChannelId}>` : "Not configured"}`,
            `**Guild ID:** ${input.guildId}`
          ].join("\n")
        )
      )
      .addSeparatorComponents(separator())
      .addTextDisplayComponents(text(`### Details\n${details}`))
      .addSeparatorComponents(separator())
      .addMediaGalleryComponents(footerBanner())
  );
}

async function logSessionAction(input: {
  client: Client;
  guildId: string;
  action: string;
  executedBy: string;
  sessionId?: string | null;
  startMethod?: string | null;
  details?: { label: string; value: string }[];
}): Promise<void> {
  logger.info("Session action", {
    action: input.action,
    executedBy: input.executedBy,
    guildId: input.guildId,
    sessionId: input.sessionId,
    startMethod: input.startMethod
  });

  const logChannelId = env.sessionLogChannelId ?? env.commandLogChannelId;

  if (!logChannelId) {
    return;
  }

  const channel = await input.client.channels.fetch(logChannelId).catch(() => null);

  if (!channel?.isTextBased() || channel.type === ChannelType.DM || !("send" in channel)) {
    return;
  }

  await channel
    .send(sessionLogPayload(input))
    .catch(() => null);
}

async function sendStartupAnnouncement(guild: Guild, state: SessionDocument, voterIds: string[] = []): Promise<void> {
  const channel = await requireSessionChannel(guild.client);
  await channel.send(
    await announcementPayload({
      title: "Session Startup",
      description: "A new Los Angeles Roleplay session is now starting! Join the ER:LC private server and begin getting ready.",
      state,
      includeLive: true,
      pingHere: true,
      mentionUserIds: voterIds
    })
  );
}

async function replySessionError(interaction: { reply: (options: object) => Promise<unknown> }, message: string): Promise<void> {
  await interaction.reply({
    ...asMessageCreateOptions(errorContainer("Session Management", message)),
    flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2
  });
}

export const sessionCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("session")
    .setDescription("Manage ER:LC sessions.")
    .addSubcommand((subcommand) => subcommand.setName("manage").setDescription("Open the session management panel."))
    .addSubcommand((subcommand) => subcommand.setName("master-info").setDescription("Send the session master info message.")),
  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    if (!interaction.inGuild() || !interaction.guild) {
      await interaction.editReply(asMessageEditOptions(errorContainer("Session Management", "This command can only be used in a server.")));
      return;
    }

    const subcommand = interaction.options.getSubcommand();

    if (subcommand !== "manage" && subcommand !== "master-info") {
      await interaction.editReply(asMessageEditOptions(errorContainer("Session Management", "Unknown session subcommand.")));
      return;
    }

    const member = await requireSessionManager(interaction);

    if (!member) {
      await interaction.editReply(asMessageEditOptions(errorContainer("Session Management", "You do not have permission to manage sessions.")));
      return;
    }

    if (subcommand === "master-info") {
      const state = await getSessionState(interaction.guild.id);
      await updateSessionInfoPanel(interaction.guild, state, true);
      await logSessionAction({
        client: interaction.client,
        guildId: interaction.guild.id,
        action: "Session Master Info",
        executedBy: interaction.user.id
      });
      await interaction.editReply(asMessageEditOptions(successContainer("Session Management", "Session master info message updated.")));
      return;
    }

    const state = await getSessionState(interaction.guild.id);
    await interaction.editReply(managementPanelPayload(state, member));
  }
};

export const sessionComponentHandler: ComponentHandler = {
  customId: sessionActionPrefix,
  match: (customId) => customId.startsWith(`${sessionActionPrefix}-`),
  async execute(interaction) {
    if (!interaction.inGuild() || !interaction.guild || !interaction.guildId) {
      await replySessionError(interaction, "Sessions can only be used in a server.");
      return;
    }

    if (interaction.customId === sessionNotifyButtonId) {
      const notificationRoleId = env.sessionNotificationRoleId ?? env.sessionPingRoleId;

      if (!notificationRoleId) {
        await replySessionError(interaction, "Session notification role is not configured.");
        return;
      }

      const member = await interaction.guild.members.fetch(interaction.user.id);
      const hasRole = member.roles.cache.has(notificationRoleId);

      if (hasRole) {
        await member.roles.remove(notificationRoleId);
        await interaction.reply({
          ...asMessageCreateOptions(successContainer("Session Notifications", "Session ping role removed.")),
          flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2
        });
        return;
      }

      await member.roles.add(notificationRoleId);
      await interaction.reply({
        ...asMessageCreateOptions(successContainer("Session Notifications", "Session ping role added.")),
        flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2
      });
      return;
    }

    if (interaction.customId === sessionVoteButtonId) {
      await interaction.deferUpdate();
      const result = await toggleSessionVote({ guildId: interaction.guildId, userId: interaction.user.id });

      if (!result) {
        await interaction.followUp({
          ...asMessageCreateOptions(errorContainer("Session Vote", "This vote is no longer active.")),
          flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2
        });
        return;
      }

      await updateVoteMessage(interaction.client, result.state, result.state.vote.passed ? "passed" : "active");

      if (result.passedNow) {
        await logSessionAction({
          client: interaction.client,
          guildId: interaction.guildId,
          action: "Vote Passed",
          executedBy: result.state.vote.startedBy ?? interaction.user.id,
          details: [{ label: "Votes", value: voteCount(result.state) }]
        });
      }

      await interaction.followUp({
        ...asMessageCreateOptions(
          successContainer("Session Vote", result.added ? "Your vote has been added." : "Your vote has been removed.")
        ),
        flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2
      });
      return;
    }

    const member = await requireSessionManager(interaction);

    if (!member) {
      await replySessionError(interaction, "You do not have permission to manage sessions.");
      return;
    }

    if (interaction.customId === "session-start-override") {
      if (!canUseBoeSessions(member)) {
        await replySessionError(interaction, "Only BoE+ can start a session without a vote.");
        return;
      }

      await interaction.showModal(startOverrideModal());
      return;
    }

    if (interaction.customId === "session-refresh") {
      const state = await getSessionState(interaction.guildId);
      await interaction.update(managementPanelPayload(state, member));
      return;
    }

    if (interaction.customId === "session-start-vote") {
      const channel = await sessionsChannel(interaction.client);

      if (!channel) {
        await replySessionError(interaction, "Set SESSIONS_CHANNEL_ID before starting a session vote.");
        return;
      }

      const state = await startSessionVote({
        guildId: interaction.guildId,
        startedBy: interaction.user.id,
        requiredVotes: env.sessionVotesRequired
      });

      if (!state) {
        await replySessionError(interaction, "A session is already online or a vote is already active/passed.");
        return;
      }

      const voteMessage = await channel.send(await voteMessagePayload(state, "active"));
      const updated = await setSessionVoteMessage(interaction.guildId, voteMessage.id);

      await logSessionAction({
        client: interaction.client,
        guildId: interaction.guildId,
        action: "Session Vote Started",
        executedBy: interaction.user.id,
        details: [{ label: "Required Votes", value: String(env.sessionVotesRequired) }]
      });
      await interaction.update(managementPanelPayload(updated, member));
      return;
    }

    if (interaction.customId === "session-startup") {
      const before = await getSessionState(interaction.guildId);
      const voterIds = [...before.vote.voters];
      const state = await startSessionFromVote({ guildId: interaction.guildId, managerId: interaction.user.id, allowPartial: true });

      if (!state) {
        await replySessionError(interaction, "A passed vote or at least one active vote is required before Session Startup.");
        return;
      }

      await updateVoteMessage(interaction.client, { ...before, vote: { ...before.vote, active: false, passed: true } }, "passed");
      await sendStartupAnnouncement(interaction.guild, state, voterIds);
      await updateSessionInfoPanel(interaction.guild, state);
      await logSessionAction({
        client: interaction.client,
        guildId: interaction.guildId,
        action: "Session Started",
        executedBy: interaction.user.id,
        sessionId: state.currentSession?.sessionId,
        startMethod: state.currentSession?.startMethod,
        details: [{ label: "Vote Count", value: voterIds.length ? `${voterIds.length}/${before.vote.requiredVotes || env.sessionVotesRequired}` : "Passed vote" }]
      });
      await interaction.update(managementPanelPayload(state, member));
      return;
    }

    if (interaction.customId === "session-cancel-vote") {
      if (!canUseBoeSessions(member)) {
        await replySessionError(interaction, "Only BoE+ can cancel session votes.");
        return;
      }

      await interaction.update(
        confirmPayload({
          title: "Cancel Session Vote?",
          description: "Are you sure you want to cancel the current Session Vote?",
          confirmCustomId: "session-confirm-cancel-vote"
        })
      );
      return;
    }

    if (interaction.customId === "session-confirm-cancel-vote") {
      if (!canUseBoeSessions(member)) {
        await replySessionError(interaction, "Only BoE+ can cancel session votes.");
        return;
      }

      const state = await cancelSessionVote({ guildId: interaction.guildId, cancelledBy: interaction.user.id });

      if (!state) {
        await replySessionError(interaction, "There is no active vote to cancel.");
        return;
      }

      await updateVoteMessage(interaction.client, state, "cancelled");
      await logSessionAction({
        client: interaction.client,
        guildId: interaction.guildId,
        action: "Vote Cancelled",
        executedBy: interaction.user.id,
        details: [{ label: "Final Votes", value: voteCount(state) }]
      });
      await interaction.update(managementPanelPayload(state, member));
      return;
    }

    if (interaction.customId === "session-boost") {
      const state = await getSessionState(interaction.guildId);

      if (state.status !== "ONLINE") {
        await replySessionError(interaction, "Session Boost can only be used while the session is online.");
        return;
      }

      const cooldown = remainingCooldown(state.lastBoostAt);

      if (cooldown) {
        await replySessionError(interaction, `Session Boost is on cooldown. Try again in about ${cooldown}.`);
        return;
      }

      const updated = await setSessionBoosted(interaction.guildId);

      if (!updated) {
        await replySessionError(interaction, "Session Boost can only be used while the session is online.");
        return;
      }

      const channel = await requireSessionChannel(interaction.client);
      await channel.send(
        await announcementPayload({
          title: "Session Boost",
          description: "Our ER:LC session is now active! Come join us and help keep the session active.",
          state: updated,
          pingHere: true
        })
      );
      await logSessionAction({
        client: interaction.client,
        guildId: interaction.guildId,
        action: "Session Boost",
        executedBy: interaction.user.id,
        sessionId: updated.currentSession?.sessionId,
        startMethod: updated.currentSession?.startMethod
      });
      await interaction.update(managementPanelPayload(updated, member));
      return;
    }

    if (interaction.customId === "session-full") {
      const state = await getSessionState(interaction.guildId);

      if (state.status !== "ONLINE") {
        await replySessionError(interaction, "Session Full can only be used while the session is online.");
        return;
      }

      const channel = await requireSessionChannel(interaction.client);
      await channel.send(
        await announcementPayload({
          title: "Session Full",
          description: "Our ER:LC session is now full! Thank you to everyone participating.",
          state,
          includeLive: true,
          pingRoles: false
        })
      );
      await logSessionAction({
        client: interaction.client,
        guildId: interaction.guildId,
        action: "Session Full",
        executedBy: interaction.user.id,
        sessionId: state.currentSession?.sessionId,
        startMethod: state.currentSession?.startMethod
      });
      await interaction.update(managementPanelPayload(state, member));
      return;
    }

    if (interaction.customId === "session-shutdown") {
      await interaction.update(
        confirmPayload({
          title: "End Session?",
          description: "Are you sure you want to shutdown the current session?",
          confirmCustomId: "session-confirm-shutdown"
        })
      );
      return;
    }

    if (interaction.customId === "session-confirm-shutdown") {
      const result = await shutdownSession({ guildId: interaction.guildId, endedBy: interaction.user.id });

      if (!result) {
        await replySessionError(interaction, "There is no online session to shutdown.");
        return;
      }

      const channel = await requireSessionChannel(interaction.client);
      await channel.send(
        await announcementPayload({
          title: "Session Shutdown",
          description: "The Los Angeles Roleplay session has now ended. Thank you to everyone who participated!",
          state: result.before,
          includeDuration: result.before.currentSession ? formatDuration(result.before.currentSession.startedAt) : undefined,
          pingRoles: false
        })
      );
      await updateSessionInfoPanel(interaction.guild, result.after);
      await logSessionAction({
        client: interaction.client,
        guildId: interaction.guildId,
        action: "Session Shutdown",
        executedBy: interaction.user.id,
        sessionId: result.before.currentSession?.sessionId,
        startMethod: result.before.currentSession?.startMethod
      });
      await interaction.update(managementPanelPayload(result.after, member));
      return;
    }

    await replySessionError(interaction, "Unknown session action.");
  }
};

export const sessionStartOverrideModalHandler: ModalHandler = {
  customId: startOverrideModalId,
  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    if (!interaction.inGuild() || !interaction.guild || !interaction.guildId) {
      await interaction.editReply(asMessageEditOptions(errorContainer("Session Management", "Sessions can only be used in a server.")));
      return;
    }

    const member = await fetchMember(interaction);

    if (!member || !canUseBoeSessions(member)) {
      await interaction.editReply(asMessageEditOptions(errorContainer("Session Management", "Only BoE+ can start a session without a vote.")));
      return;
    }

    const reason = interaction.fields.getTextInputValue("reason").trim();
    const state = await startSessionWithoutVote({
      guildId: interaction.guildId,
      managerId: interaction.user.id,
      reason
    });

    if (!state) {
      await interaction.editReply(asMessageEditOptions(errorContainer("Session Management", "A session is already online.")));
      return;
    }

    await sendStartupAnnouncement(interaction.guild, state);
    await updateSessionInfoPanel(interaction.guild, state);
    await logSessionAction({
      client: interaction.client,
      guildId: interaction.guildId,
      action: "Session Started Without Vote",
      executedBy: interaction.user.id,
      sessionId: state.currentSession?.sessionId,
      startMethod: state.currentSession?.startMethod,
      details: [{ label: "Override Reason", value: reason }]
    });
    await interaction.editReply(asMessageEditOptions(successContainer("Session Management", "Session started without a vote.")));
  }
};
