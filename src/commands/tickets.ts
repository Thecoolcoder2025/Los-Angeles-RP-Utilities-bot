import {
  ActionRowBuilder,
  AttachmentBuilder,
  ChannelType,
  ContainerBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  MessageFlags,
  ModalBuilder,
  PermissionFlagsBits,
  SeparatorBuilder,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
  TextDisplayBuilder,
  TextInputBuilder,
  TextInputStyle,
  type Guild,
  type GuildMember,
  type Message,
  type TextChannel,
  type User
} from "discord.js";
import { ComponentType } from "discord-api-types/v10";
import { env } from "../config/env.js";
import {
  ticketGeneralCategoryId,
  ticketGeneralSupportRoleId,
  ticketHrCategoryId,
  ticketHrSupportRoleId,
  ticketLeadershipCategoryId,
  ticketLeadershipSupportRoleId,
  ticketPanelChannelId
} from "../config/staffManagement.js";
import {
  claimTicket,
  closeTicket,
  createTicket,
  findOpenTicketByOwner,
  findTicketByChannel,
  setTicketType,
  unclaimTicket,
  type TicketDocument,
  type TicketType
} from "../database/ticketRepository.js";
import { canBypassChainOfCommand, canManageTickets } from "../staff/permissions.js";
import { assistanceBannerUrl } from "../utils/banners.js";
import { asMessageCreateOptions, asMessageEditOptions, errorContainer, successContainer } from "../utils/containers.js";
import type { ComponentHandler } from "../components/types.js";
import type { ModalHandler } from "../modals/types.js";
import type { SlashCommand } from "./types.js";

const ticketSelectId = "ticket-create";
const ticketReasonModalPrefix = "ticket-reason";
const ticketMoveChoices = [
  { name: "General Support", value: "general" },
  { name: "HR Support", value: "hr" },
  { name: "Leadership Support", value: "leadership" }
] as const;
const ticketTypeLevels: Record<TicketType, number> = {
  general: 1,
  hr: 2,
  leadership: 3
};

type TicketTypeInfo = {
  label: string;
  channelPrefix: string;
  supportRoleId: string;
  categoryId: string;
  handledBy: string;
  topics: string[];
};

const ticketTypes: Record<TicketType, TicketTypeInfo> = {
  general: {
    label: "General Support",
    channelPrefix: "general",
    supportRoleId: ticketGeneralSupportRoleId,
    categoryId: ticketGeneralCategoryId,
    handledBy: "Middle Rank",
    topics: ["Questions/Concerns", "Department Information", "Verification Issues"]
  },
  hr: {
    label: "HR Support",
    channelPrefix: "hr",
    supportRoleId: ticketHrSupportRoleId,
    categoryId: ticketHrCategoryId,
    handledBy: "High Rank",
    topics: ["Submitting a Report on a Staff Member", "Server Misconduct", "HR Questions", "Staff Fass and Transfer"]
  },
  leadership: {
    label: "Leadership Support",
    channelPrefix: "leadership",
    supportRoleId: ticketLeadershipSupportRoleId,
    categoryId: ticketLeadershipCategoryId,
    handledBy: "Senior High Rank",
    topics: ["LS Questions", "High Rank Reports", "Special Requests", "Speak With a Member of Leadership"]
  }
};

function text(content: string): TextDisplayBuilder {
  return new TextDisplayBuilder().setContent(content.replaceAll("â†ª", "->"));
}

function separator(): SeparatorBuilder {
  return new SeparatorBuilder();
}

function uniqueIds(userIds: string[]): string[] {
  return [...new Set(userIds.filter(Boolean))];
}

function assistanceBanner(): MediaGalleryBuilder {
  return new MediaGalleryBuilder().addItems(
    new MediaGalleryItemBuilder().setURL(assistanceBannerUrl).setDescription("Assistance banner")
  );
}

function ticketReasonModal(type: TicketType): ModalBuilder {
  return new ModalBuilder()
    .setCustomId(`${ticketReasonModalPrefix}:${type}`)
    .setTitle(`${ticketTypes[type].label} Ticket`)
    .addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder()
          .setCustomId("reason")
          .setLabel("Reason")
          .setStyle(TextInputStyle.Paragraph)
          .setMinLength(5)
          .setMaxLength(1000)
          .setRequired(true)
          .setPlaceholder("Explain why you are opening this ticket.")
      )
    );
}

function parseTicketReasonModal(customId: string): TicketType | null {
  const [prefix, type] = customId.split(":");

  if (prefix !== ticketReasonModalPrefix || type !== "general" && type !== "hr" && type !== "leadership") {
    return null;
  }

  return type;
}

function sanitizeChannelPart(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32) || "user";
}

function ticketRulesText(): string {
  return [
    "## LA:RP Ticket Rules",
    "",
    "- Ensure you open the correct ticket for your inquiry.",
    "- Provide all the necessary information inside the ticket.",
    "- Do not share or leak any information from within a ticket.",
    "- Avoid unnecessary ticket creations.",
    "- Refrain from pinging members of support in your ticket."
  ].join("\n");
}

function ticketPanelPayload() {
  const select = new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(ticketSelectId)
      .setPlaceholder("Select ticket type")
      .addOptions(
        {
          label: "General Support",
          description: "Questions, department information, and verification issues.",
          value: "general"
        },
        {
          label: "HR Support",
          description: "Staff reports, server misconduct, HR questions, and transfers.",
          value: "hr"
        },
        {
          label: "Leadership Support",
          description: "Leadership questions, high-rank reports, and special requests.",
          value: "leadership"
        }
      )
  );

  const container = new ContainerBuilder()
    .addMediaGalleryComponents(assistanceBanner())
    .addTextDisplayComponents(text(ticketRulesText()))
    .addSeparatorComponents(separator())
    .addTextDisplayComponents(
      text(
        [
          "## Ticket Types",
          "**General Support**",
          ticketTypes.general.topics.map((topic) => `↪ ${topic}`).join("\n"),
          `↪ Handled by <@&${ticketTypes.general.supportRoleId}>`,
          "",
          "**HR Support**",
          ticketTypes.hr.topics.map((topic) => `↪ ${topic}`).join("\n"),
          `↪ Handled by <@&${ticketTypes.hr.supportRoleId}>`,
          "",
          "**Leadership Support**",
          ticketTypes.leadership.topics.map((topic) => `↪ ${topic}`).join("\n"),
          `↪ Handled by <@&${ticketTypes.leadership.supportRoleId}>`
        ].join("\n")
      )
    )
    .addSeparatorComponents(separator())
    .addTextDisplayComponents(text("Select the correct ticket type below."))
    .addActionRowComponents(select);

  return {
    components: [container],
    flags: MessageFlags.IsComponentsV2 as MessageFlags.IsComponentsV2,
    allowedMentions: { parse: [], repliedUser: false }
  };
}

function ticketOpenedPayload(ticket: TicketDocument) {
  const info = ticketTypes[ticket.type];
  const container = new ContainerBuilder()
    .addMediaGalleryComponents(assistanceBanner())
    .addTextDisplayComponents(
      text(
        [
          `## ${info.label}`,
          `**Opened By:** <@${ticket.ownerId}>`,
          `**Handled By:** <@&${info.supportRoleId}>`,
          `**Claimed By:** ${ticket.claimedBy ? `<@${ticket.claimedBy}>` : "Not claimed"}`,
          `**Reason:** ${ticket.reason}`,
          "",
          ticketRulesText()
        ].join("\n")
      )
    );

  return {
    components: [container],
    flags: MessageFlags.IsComponentsV2 as MessageFlags.IsComponentsV2,
    allowedMentions: { parse: [], users: uniqueIds([ticket.ownerId]), repliedUser: false }
  };
}

function closeRequestPayload(ticket: TicketDocument, requestedBy: string, reason: string) {
  const container = new ContainerBuilder()
    .addTextDisplayComponents(
      text(
        [
          "## Close Request",
          `<@${requestedBy}> requested this ticket to be closed.`,
          "",
          `**Ticket Owner:** <@${ticket.ownerId}>`,
          `**Claimed By:** ${ticket.claimedBy ? `<@${ticket.claimedBy}>` : "Not claimed"}`,
          `**Request Reason:** ${reason}`,
          "",
          "Support can close this ticket with `/forceclose`."
        ].join("\n")
      )
    );

  return {
    components: [container],
    flags: MessageFlags.IsComponentsV2 as MessageFlags.IsComponentsV2,
    allowedMentions: { parse: [], users: uniqueIds([requestedBy, ticket.ownerId]), repliedUser: false }
  };
}

function ticketClosedPayload(input: {
  ticket: TicketDocument;
  closedBy: string;
  closeReason: string;
  channelName: string;
  participantIds: string[];
  serverName: string;
  transcriptFileName: string;
}) {
  const info = ticketTypes[input.ticket.type];
  const container = new ContainerBuilder()
    .addTextDisplayComponents(
      text(
        [
          "## Ticket Transcript",
          "Your ticket has been closed successfully.",
          "",
          `**Ticket:** ${input.channelName}`,
          `**Ticket Type:** ${info.label}`,
          `**Opened By:** ${input.ticket.ownerId}`,
          `**Closed By:** ${input.closedBy}`,
          `**Claimed By:** ${input.ticket.claimedBy ?? "Not claimed"}`,
          `**Reason:** ${input.closeReason}`,
          "",
          "Here is the transcript file."
        ].join("\n")
      )
    )
    .addSeparatorComponents(separator())
    .addFileComponents({
      type: ComponentType.File,
      file: {
        url: `attachment://${input.transcriptFileName}`
      }
    });

  return {
    components: [container],
    files: [],
    flags: MessageFlags.IsComponentsV2 as MessageFlags.IsComponentsV2,
    allowedMentions: { parse: [], repliedUser: false }
  };
}

function ticketClosedDmPayload(input: {
  ticket: TicketDocument;
  closedBy: string;
  closeReason: string;
  channelName: string;
  participantIds: string[];
  serverName: string;
  transcriptFileName: string;
}) {
  return ticketClosedPayload(input);
}

function canHandleTicket(member: GuildMember, ticket: TicketDocument): boolean {
  return canBypassChainOfCommand(member) || ticketStaffLevel(member) >= ticketTypeLevels[ticket.type];
}

function ticketStaffLevel(member: GuildMember): number {
  let level = 0;

  for (const [type, info] of Object.entries(ticketTypes) as [TicketType, TicketTypeInfo][]) {
    if (member.roles.cache.has(info.supportRoleId)) {
      level = Math.max(level, ticketTypeLevels[type]);
    }
  }

  return level;
}

function canMoveTicketTo(member: GuildMember, type: TicketType): boolean {
  return canBypassChainOfCommand(member) || ticketStaffLevel(member) >= ticketTypeLevels[type];
}

function supportRoleIdsForTicketType(type: TicketType): string[] {
  const requiredLevel = ticketTypeLevels[type];

  return (Object.entries(ticketTypes) as [TicketType, TicketTypeInfo][])
    .filter(([ticketType]) => ticketTypeLevels[ticketType] >= requiredLevel)
    .map(([, info]) => info.supportRoleId);
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function formatTranscriptDate(date: Date): string {
  return date.toLocaleString("en-GB", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  });
}

async function fetchTicketMessages(channel: TextChannel): Promise<Message<true>[]> {
  const messages: Message<true>[] = [];
  let before: string | undefined;

  while (messages.length < 1000) {
    const batch = await channel.messages.fetch({ limit: 100, before });

    if (batch.size === 0) {
      break;
    }

    messages.push(...batch.values());
    before = batch.last()?.id;

    if (batch.size < 100) {
      break;
    }
  }

  return messages.sort((a, b) => a.createdTimestamp - b.createdTimestamp);
}

function transcriptAttachment(input: {
  ticket: TicketDocument;
  channelName: string;
  messages: Message<true>[];
  closeReason?: string;
  fileName: string;
}): AttachmentBuilder {
  const info = ticketTypes[input.ticket.type];
  const transcriptTitle = `LA:RP Ticket Transcript - ${info.label}`;
  const messageItems = input.messages.map((message) => {
    const avatarUrl = message.author.displayAvatarURL({ extension: "png", size: 64 });
    const attachments = message.attachments.size
      ? `<div class="attachments">${message.attachments
          .map(
            (attachment) =>
              `<a class="attachment" href="${escapeHtml(attachment.url)}" target="_blank" rel="noreferrer">${escapeHtml(attachment.name ?? "Attachment")}</a>`
          )
          .join("")}</div>`
      : "";
    const stickers = message.stickers.size
      ? `<div class="meta">Stickers: ${escapeHtml(message.stickers.map((sticker) => sticker.name).join(", "))}</div>`
      : "";
    const embeds = message.embeds.length ? `<div class="meta">Embeds: ${message.embeds.length}</div>` : "";
    const content = message.content
      ? escapeHtml(message.content).replace(/\n/g, "<br>")
      : `<span class="muted">No text content</span>`;

    return [
      `<article class="message">`,
      `<img class="avatar" src="${escapeHtml(avatarUrl)}" alt="">`,
      `<div class="message-body">`,
      `<div class="message-head"><span class="author">${escapeHtml(message.author.tag)}</span><span class="time">${formatTranscriptDate(message.createdAt)}</span></div>`,
      `<div class="content">${content}</div>`,
      attachments,
      stickers,
      embeds,
      `</div>`,
      `</article>`
    ].join("");
  });

  const html = [
    "<!doctype html>",
    '<html lang="en">',
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeHtml(transcriptTitle)}</title>`,
    "<style>",
    ":root{color-scheme:dark;--bg:#313338;--panel:#2b2d31;--text:#f2f3f5;--muted:#949ba4;--line:#3f4147;--blue:#2f9cf4;--green:#3ba55d;}",
    "*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:16px/1.45 Arial,Helvetica,sans-serif}.wrap{max-width:1200px;margin:0 auto;padding:22px 28px}.header{display:flex;gap:16px;align-items:center;border-bottom:1px solid var(--line);padding-bottom:18px;margin-bottom:18px}.guild-icon{width:58px;height:58px;border-radius:14px;background:#202225;object-fit:cover}.title h1{font-size:26px;margin:0 0 4px}.title p{margin:0;color:var(--muted)}.summary{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px;background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:14px;margin-bottom:20px}.summary div{color:var(--muted)}.summary b{display:block;color:var(--text);margin-bottom:2px}.message{display:flex;gap:14px;padding:10px 0}.avatar{width:42px;height:42px;border-radius:50%;background:#202225;flex:0 0 auto}.message-body{min-width:0}.message-head{display:flex;gap:10px;align-items:baseline;flex-wrap:wrap}.author{color:var(--blue);font-weight:700}.time{color:var(--muted);font-size:12px}.content{white-space:normal;word-break:break-word;margin-top:2px}.muted,.meta{color:var(--muted)}.attachments{display:flex;flex-direction:column;gap:6px;margin-top:8px}.attachment{display:inline-block;color:#dbeafe;text-decoration:none;background:#3b3d44;border:1px solid #4b4d55;border-radius:6px;padding:8px 10px;max-width:520px;overflow:hidden;text-overflow:ellipsis}.attachment:hover{text-decoration:underline}.footer{border-top:1px solid var(--line);color:var(--muted);font-size:12px;margin-top:24px;padding-top:12px}",
    "</style>",
    "</head>",
    "<body>",
    '<main class="wrap">',
    '<header class="header">',
    `<img class="guild-icon" src="${escapeHtml(input.messages[0]?.guild.iconURL({ extension: "png", size: 128 }) ?? "")}" alt="guild icon">`,
    `<div class="title"><h1>${escapeHtml(transcriptTitle)}</h1><p>#${escapeHtml(input.channelName)}</p></div>`,
    "</header>",
    '<section class="summary">',
    `<div><b>Ticket Type</b>${escapeHtml(info.label)}</div>`,
    `<div><b>Opened By</b>${escapeHtml(input.ticket.ownerId)}</div>`,
    `<div><b>Claimed By</b>${escapeHtml(input.ticket.claimedBy ?? "Not claimed")}</div>`,
    `<div><b>Ticket Reason</b>${escapeHtml(input.ticket.reason)}</div>`,
    `<div><b>Close Reason</b>${escapeHtml(input.closeReason ?? input.ticket.closeReason ?? "Not provided")}</div>`,
    `<div><b>Opened At</b>${formatTranscriptDate(input.ticket.createdAt)}</div>`,
    `<div><b>Generated At</b>${formatTranscriptDate(new Date())}</div>`,
    "</section>",
    '<section class="messages">',
    ...messageItems,
    "</section>",
    '<footer class="footer">Generated by Los Angeles RP Utilities.</footer>',
    "</main>",
    "</body>",
    "</html>"
  ].join("");

  return new AttachmentBuilder(Buffer.from(html, "utf8"), { name: input.fileName });
}

async function sendTicketCloseOutputs(input: {
  guild: Guild;
  channel: TextChannel;
  ticket: TicketDocument;
  closedBy: string;
  closeReason: string;
}) {
  const messages = await fetchTicketMessages(input.channel);
  const botUserId = input.guild.client.user?.id;
  const participantIds = [...new Set(messages.map((message) => message.author.id).filter((userId) => userId !== botUserId))];
  const transcriptFileName = `transcript-${input.channel.name}-${Date.now()}.html`;
  const logTranscript = transcriptAttachment({
    ticket: input.ticket,
    channelName: input.channel.name,
    messages,
    closeReason: input.closeReason,
    fileName: transcriptFileName
  });
  const owner = await input.guild.client.users.fetch(input.ticket.ownerId).catch(() => null);
  const claimedUser =
    input.ticket.claimedBy && input.ticket.claimedBy !== input.ticket.ownerId
      ? await input.guild.client.users.fetch(input.ticket.claimedBy).catch(() => null)
      : null;

  if (env.ticketLogChannelId) {
    const logChannel = await input.guild.client.channels.fetch(env.ticketLogChannelId).catch(() => null);

    if (logChannel?.isTextBased() && "send" in logChannel) {
      const logPayload = ticketClosedPayload({
        ticket: input.ticket,
        closedBy: input.closedBy,
        closeReason: input.closeReason,
        channelName: input.channel.name,
        participantIds,
        serverName: input.guild.name,
        transcriptFileName
      });

      await logChannel.send({
        ...logPayload,
        files: [...logPayload.files, logTranscript]
      });
    }
  }

  const dmRecipients: User[] = [];

  if (owner) {
    dmRecipients.push(owner);
  }

  if (claimedUser) {
    dmRecipients.push(claimedUser);
  }

  for (const recipient of dmRecipients) {
    const dmPayload = ticketClosedDmPayload({
      ticket: input.ticket,
      closedBy: input.closedBy,
      closeReason: input.closeReason,
      channelName: input.channel.name,
      participantIds,
      serverName: input.guild.name,
      transcriptFileName
    });

    await recipient
      .send({
        ...dmPayload,
        files: [
          ...dmPayload.files,
          transcriptAttachment({
            ticket: input.ticket,
            channelName: input.channel.name,
            messages,
            closeReason: input.closeReason,
            fileName: transcriptFileName
          })
        ]
      })
      .catch(() => null);
  }
}

async function ticketChannel(guild: Guild, channelId: string): Promise<TextChannel | null> {
  const channel = await guild.channels.fetch(channelId).catch(() => null);
  return channel?.type === ChannelType.GuildText ? channel : null;
}

async function currentTicket(interaction: {
  guild: Guild | null;
  guildId: string | null;
  channelId: string | null;
}) {
  if (!interaction.guild || !interaction.guildId || !interaction.channelId) {
    return null;
  }

  return findTicketByChannel(interaction.guildId, interaction.channelId);
}

async function requireTicketAndSupport(interaction: Parameters<SlashCommand["execute"]>[0]) {
  if (!interaction.inGuild() || !interaction.guild || !interaction.guildId) {
    await interaction.editReply(asMessageEditOptions(errorContainer("Tickets", "This command can only be used in a server.")));
    return null;
  }

  const ticket = await currentTicket(interaction);

  if (!ticket) {
    await interaction.editReply(asMessageEditOptions(errorContainer("Tickets", "This command can only be used inside an open ticket.")));
    return null;
  }

  const member = await interaction.guild.members.fetch(interaction.user.id);

  if (!canHandleTicket(member, ticket)) {
    await interaction.editReply(asMessageEditOptions(errorContainer("Tickets", "You do not have permission to manage this ticket.")));
    return null;
  }

  return { ticket, member };
}

export const ticketPanelCommand: SlashCommand = {
  data: new SlashCommandBuilder().setName("ticket-panel").setDescription("Post the ticket panel."),
  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    if (!interaction.inGuild() || !interaction.guild) {
      await interaction.editReply(asMessageEditOptions(errorContainer("Tickets", "This command can only be used in a server.")));
      return;
    }

    const member = await interaction.guild.members.fetch(interaction.user.id);

    if (!canManageTickets(member)) {
      await interaction.editReply(asMessageEditOptions(errorContainer("Tickets", "Only Management and above can post the ticket panel.")));
      return;
    }

    const panelChannel = await interaction.guild.channels.fetch(ticketPanelChannelId).catch(() => null);

    if (!panelChannel?.isTextBased() || !("send" in panelChannel)) {
      await interaction.editReply(asMessageEditOptions(errorContainer("Tickets", "The configured ticket panel channel could not be found.")));
      return;
    }

    await panelChannel.send(ticketPanelPayload());
    await interaction.editReply(asMessageEditOptions(successContainer("Tickets", `Ticket panel posted in <#${ticketPanelChannelId}>.`)));
  }
};

export const ticketSelectHandler: ComponentHandler = {
  customId: ticketSelectId,
  async execute(interaction) {
    if (!interaction.isStringSelectMenu()) {
      return;
    }

    if (!interaction.inGuild() || !interaction.guild || !interaction.guildId) {
      await interaction.reply({
        ...asMessageCreateOptions(errorContainer("Tickets", "Tickets can only be opened in a server.")),
        flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2
      });
      return;
    }

    const type = interaction.values[0] as TicketType | undefined;

    if (!type || !ticketTypes[type]) {
      await interaction.reply({
        ...asMessageCreateOptions(errorContainer("Tickets", "That ticket type is not configured.")),
        flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2
      });
      return;
    }

    const existingTicket = await findOpenTicketByOwner(interaction.guildId, interaction.user.id);

    if (existingTicket) {
      await interaction.reply({
        ...asMessageCreateOptions(errorContainer("Tickets", `You already have an open ticket: <#${existingTicket.channelId}>.`)),
        flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2
      });
      return;
    }

    await interaction.showModal(ticketReasonModal(type));
  }
};

export const ticketReasonModalHandler: ModalHandler = {
  customId: ticketReasonModalPrefix,
  match: (customId) => customId.startsWith(`${ticketReasonModalPrefix}:`),
  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    if (!interaction.inGuild() || !interaction.guild || !interaction.guildId) {
      await interaction.editReply(asMessageEditOptions(errorContainer("Tickets", "Tickets can only be opened in a server.")));
      return;
    }

    const type = parseTicketReasonModal(interaction.customId);

    if (!type) {
      await interaction.editReply(asMessageEditOptions(errorContainer("Tickets", "That ticket type is not configured.")));
      return;
    }

    const existingTicket = await findOpenTicketByOwner(interaction.guildId, interaction.user.id);

    if (existingTicket) {
      await interaction.editReply(asMessageEditOptions(errorContainer("Tickets", `You already have an open ticket: <#${existingTicket.channelId}>.`)));
      return;
    }

    const reason = interaction.fields.getTextInputValue("reason").trim();
    const info = ticketTypes[type];
    const supportOverwrites = supportRoleIdsForTicketType(type).map((roleId) => ({
      id: roleId,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.AttachFiles,
        PermissionFlagsBits.EmbedLinks,
        PermissionFlagsBits.ManageMessages
      ]
    }));
    const channel = await interaction.guild.channels.create({
      name: `ticket-${info.channelPrefix}-${sanitizeChannelPart(interaction.user.username)}`,
      type: ChannelType.GuildText,
      parent: info.categoryId,
      permissionOverwrites: [
        {
          id: interaction.guild.roles.everyone.id,
          deny: [PermissionFlagsBits.ViewChannel]
        },
        {
          id: interaction.user.id,
          allow: [
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.SendMessages,
            PermissionFlagsBits.ReadMessageHistory,
            PermissionFlagsBits.AttachFiles,
            PermissionFlagsBits.EmbedLinks
          ]
        },
        ...supportOverwrites
      ]
    });

    const ticket = await createTicket({
      guildId: interaction.guildId,
      channelId: channel.id,
      ownerId: interaction.user.id,
      type,
      reason
    }).catch(async () => {
      await channel.delete("Duplicate open ticket prevented").catch(() => null);
      return null;
    });

    if (!ticket) {
      const existingTicket = await findOpenTicketByOwner(interaction.guildId, interaction.user.id);

      await interaction.editReply(
        asMessageEditOptions(
          errorContainer("Tickets", existingTicket ? `You already have an open ticket: <#${existingTicket.channelId}>.` : "You already have an open ticket.")
        )
      );
      return;
    }

    await channel.send(ticketOpenedPayload(ticket));
    await interaction.editReply(asMessageEditOptions(successContainer("Tickets", `Your ticket has been opened: <#${channel.id}>.`)));
  }
};

export const moveCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("move")
    .setDescription("Move the current ticket to another support type.")
    .addStringOption((option) =>
      option
        .setName("type")
        .setDescription("The new ticket type.")
        .setRequired(true)
        .addChoices(...ticketMoveChoices)
    ),
  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const result = await requireTicketAndSupport(interaction);

    if (!result || !interaction.guild || !interaction.guildId) {
      return;
    }

    const newType = interaction.options.getString("type", true) as TicketType;
    const newInfo = ticketTypes[newType];
    const channel = await ticketChannel(interaction.guild, interaction.channelId);

    if (!canMoveTicketTo(result.member, newType)) {
      await interaction.editReply(
        asMessageEditOptions(errorContainer("Tickets", `You do not have permission to move this ticket to **${newInfo.label}**.`))
      );
      return;
    }

    if (!channel) {
      await interaction.editReply(asMessageEditOptions(errorContainer("Tickets", "This ticket channel could not be found.")));
      return;
    }

    await channel.setParent(newInfo.categoryId, { lockPermissions: false });
    for (const roleId of supportRoleIdsForTicketType(result.ticket.type)) {
      await channel.permissionOverwrites.delete(roleId).catch(() => null);
    }

    for (const roleId of supportRoleIdsForTicketType(newType)) {
      await channel.permissionOverwrites.edit(roleId, {
        ViewChannel: true,
        SendMessages: true,
        ReadMessageHistory: true,
        AttachFiles: true,
        EmbedLinks: true,
        ManageMessages: true
      });
    }
    await setTicketType(interaction.guildId, channel.id, newType);

    await interaction.editReply(asMessageEditOptions(successContainer("Tickets", `Ticket moved to **${newInfo.label}**.`)));
  }
};

export const claimCommand: SlashCommand = {
  data: new SlashCommandBuilder().setName("claim").setDescription("Claim the current ticket."),
  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const result = await requireTicketAndSupport(interaction);

    if (!result || !interaction.guild || !interaction.guildId || !interaction.channelId) {
      return;
    }

    if (result.ticket.ownerId === interaction.user.id && !canBypassChainOfCommand(result.member)) {
      await interaction.editReply(asMessageEditOptions(errorContainer("Tickets", "You cannot claim your own ticket.")));
      return;
    }

    if (result.ticket.claimedBy && result.ticket.claimedBy !== interaction.user.id) {
      await interaction.editReply(asMessageEditOptions(errorContainer("Tickets", `This ticket is already claimed by <@${result.ticket.claimedBy}>.`)));
      return;
    }

    const ticket = await claimTicket(interaction.guildId, interaction.channelId, interaction.user.id);
    const channel = await ticketChannel(interaction.guild, interaction.channelId);

    await interaction.editReply(asMessageEditOptions(successContainer("Tickets", `You claimed this ticket.`)));
    await channel?.send(asMessageCreateOptions(successContainer("Tickets", `Ticket claimed by <@${ticket?.claimedBy ?? interaction.user.id}>.`)));
  }
};

export const unclaimCommand: SlashCommand = {
  data: new SlashCommandBuilder().setName("unclaim").setDescription("Unclaim your current ticket."),
  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const result = await requireTicketAndSupport(interaction);

    if (!result || !interaction.guild || !interaction.guildId || !interaction.channelId) {
      return;
    }

    if (result.ticket.claimedBy !== interaction.user.id) {
      await interaction.editReply(asMessageEditOptions(errorContainer("Tickets", "You can only unclaim tickets claimed by you.")));
      return;
    }

    await unclaimTicket(interaction.guildId, interaction.channelId);
    const channel = await ticketChannel(interaction.guild, interaction.channelId);

    await interaction.editReply(asMessageEditOptions(successContainer("Tickets", "You unclaimed this ticket.")));
    await channel?.send(asMessageCreateOptions(successContainer("Tickets", "This ticket is now unclaimed.")));
  }
};

export const userAddCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("useradd")
    .setDescription("Add a member to the current ticket.")
    .addUserOption((option) => option.setName("user").setDescription("The member to add.").setRequired(true)),
  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const result = await requireTicketAndSupport(interaction);

    if (!result || !interaction.guild || !interaction.channelId) {
      return;
    }

    const channel = await ticketChannel(interaction.guild, interaction.channelId);
    const user = interaction.options.getUser("user", true);

    if (!channel) {
      await interaction.editReply(asMessageEditOptions(errorContainer("Tickets", "This ticket channel could not be found.")));
      return;
    }

    await channel.permissionOverwrites.edit(user.id, {
      ViewChannel: true,
      SendMessages: true,
      ReadMessageHistory: true,
      AttachFiles: true,
      EmbedLinks: true
    });
    await interaction.editReply(asMessageEditOptions(successContainer("Tickets", `<@${user.id}> has been added to this ticket.`)));
  }
};

export const userDeleteCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("userdelete")
    .setDescription("Remove a member from the current ticket.")
    .addUserOption((option) => option.setName("user").setDescription("The member to remove.").setRequired(true)),
  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const result = await requireTicketAndSupport(interaction);

    if (!result || !interaction.guild || !interaction.channelId) {
      return;
    }

    const user = interaction.options.getUser("user", true);

    if (user.id === result.ticket.ownerId) {
      await interaction.editReply(asMessageEditOptions(errorContainer("Tickets", "You cannot remove the ticket owner.")));
      return;
    }

    const channel = await ticketChannel(interaction.guild, interaction.channelId);

    if (!channel) {
      await interaction.editReply(asMessageEditOptions(errorContainer("Tickets", "This ticket channel could not be found.")));
      return;
    }

    await channel.permissionOverwrites.delete(user.id).catch(() => null);
    await interaction.editReply(asMessageEditOptions(successContainer("Tickets", `<@${user.id}> has been removed from this ticket.`)));
  }
};

export const closeRequestCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("close-request")
    .setDescription("Request this ticket to be closed.")
    .addStringOption((option) =>
      option
        .setName("reason")
        .setDescription("The reason this ticket should be closed.")
        .setMinLength(3)
        .setMaxLength(1000)
        .setRequired(true)
    ),
  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    if (!interaction.inGuild() || !interaction.guild || !interaction.guildId || !interaction.channelId) {
      await interaction.editReply(asMessageEditOptions(errorContainer("Tickets", "This command can only be used in a server.")));
      return;
    }

    const ticket = await currentTicket(interaction);

    if (!ticket) {
      await interaction.editReply(asMessageEditOptions(errorContainer("Tickets", "This command can only be used inside an open ticket.")));
      return;
    }

    const member = await interaction.guild.members.fetch(interaction.user.id);

    if (ticket.ownerId === interaction.user.id) {
      await interaction.editReply(asMessageEditOptions(errorContainer("Tickets", "You cannot request closure for your own ticket.")));
      return;
    }

    if (!canHandleTicket(member, ticket)) {
      await interaction.editReply(asMessageEditOptions(errorContainer("Tickets", "You do not have permission to manage this ticket.")));
      return;
    }

    const channel = await ticketChannel(interaction.guild, interaction.channelId);

    if (!channel) {
      await interaction.editReply(asMessageEditOptions(errorContainer("Tickets", "This ticket channel could not be found.")));
      return;
    }

    const reason = interaction.options.getString("reason", true);

    await channel.send(closeRequestPayload(ticket, interaction.user.id, reason));
    await interaction.editReply(asMessageEditOptions(successContainer("Tickets", "Close request sent.")));
  }
};

async function executeTicketClose(interaction: Parameters<SlashCommand["execute"]>[0]) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const result = await requireTicketAndSupport(interaction);

  if (!result || !interaction.guild || !interaction.guildId || !interaction.channelId) {
    return;
  }

  if (result.ticket.ownerId === interaction.user.id && !canBypassChainOfCommand(result.member)) {
    await interaction.editReply(asMessageEditOptions(errorContainer("Tickets", "You cannot close your own ticket.")));
    return;
  }

  const channel = await ticketChannel(interaction.guild, interaction.channelId);

  if (!channel) {
    await interaction.editReply(asMessageEditOptions(errorContainer("Tickets", "This ticket channel could not be found.")));
    return;
  }

  const closeReason = interaction.options.getString("reason", true);

  await sendTicketCloseOutputs({
    guild: interaction.guild,
    channel,
    ticket: result.ticket,
    closedBy: interaction.user.id,
    closeReason
  });
  await closeTicket(interaction.guildId, channel.id, interaction.user.id, closeReason);
  await interaction.editReply(asMessageEditOptions(successContainer("Tickets", "Ticket closed.")));
  await channel.delete(`Ticket closed by ${interaction.user.tag} (${interaction.user.id})`);
}

function closeCommandBuilder(name: "close" | "forceclose", description: string) {
  return new SlashCommandBuilder()
    .setName(name)
    .setDescription(description)
    .addStringOption((option) =>
      option
        .setName("reason")
        .setDescription("The reason this ticket is being closed.")
        .setMinLength(3)
        .setMaxLength(1000)
        .setRequired(true)
    );
}

export const forceCloseCommand: SlashCommand = {
  data: closeCommandBuilder("forceclose", "Force close the current ticket."),
  execute: executeTicketClose
};
