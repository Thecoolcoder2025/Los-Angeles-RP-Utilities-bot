import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  DiscordAPIError,
  MessageFlags,
  RESTJSONErrorCodes,
  SeparatorBuilder,
  TextDisplayBuilder,
  escapeMarkdown,
  type Client,
  type Guild,
  type GuildMember
} from "discord.js";
import { activityCheckLoaRoleId, loaChannelId } from "../config/staffManagement.js";
import {
  changeLoaStatus,
  createLoa,
  deleteLoa,
  findActiveLoas,
  findLoasPastEnd,
  setLoaMessage,
  type LoaDocument
} from "../database/loaRepository.js";
import { logger } from "../logger.js";
import { asMessageCreateOptions, asMessageEditOptions } from "../utils/containers.js";
import { toDiscordTimestamp } from "../utils/discordTime.js";
import { applyLoaNickname, restoreLoaNickname } from "./loaNicknames.js";

export const loaDecisionPrefix = "loa-decision";
const checkIntervalMs = 30_000;

function text(content: string): TextDisplayBuilder {
  return new TextDisplayBuilder().setContent(content);
}

export function loaPayload(loa: LoaDocument) {
  const decisionLabel = loa.status === "Denied" ? "Denied By" : "Approved By";
  const details = [
    `**Staff Member:** <@${loa.userId}>`,
    `**Reason:** ${loa.reason}`,
    `**Ends:** ${toDiscordTimestamp(loa.endsAt)} (${toDiscordTimestamp(loa.endsAt, "R")})`,
    `**Status:** ${loa.status}`
  ];

  if (loa.decidedBy) {
    details.push(`**${decisionLabel}:** <@${loa.decidedBy}>`);
  }

  if (loa.endedAt) {
    details.push(`**Ended:** ${toDiscordTimestamp(loa.endedAt)}${loa.endedBy ? ` by <@${loa.endedBy}>` : ""}`);
  }

  const container = new ContainerBuilder()
    .addTextDisplayComponents(text("## Leave of Absence"))
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(text(details.join("\n")))
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(text(`-# LOA #${loa.caseNumber} \u2022 ${toDiscordTimestamp(loa.createdAt)}`));

  if (loa.status === "Pending") {
    container.addActionRowComponents(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId(`${loaDecisionPrefix}:accept:${loa.caseNumber}`)
          .setLabel("Accept")
          .setStyle(ButtonStyle.Success),
        new ButtonBuilder()
          .setCustomId(`${loaDecisionPrefix}:deny:${loa.caseNumber}`)
          .setLabel("Deny")
          .setStyle(ButtonStyle.Danger)
      )
    );
  }

  return { components: [container], flags: MessageFlags.IsComponentsV2 as const };
}

/** Saves the LOA and posts it in the LOA channel. Nothing stays saved when it cannot be posted. */
export async function postLoa(guild: Guild, input: Omit<LoaDocument, "caseNumber">): Promise<LoaDocument> {
  const channel = await guild.channels.fetch(loaChannelId);

  if (!channel?.isSendable()) {
    throw new Error("The LOA channel cannot be used.");
  }

  const loa = await createLoa(input);

  try {
    const message = await channel.send(asMessageCreateOptions(loaPayload(loa)));
    await setLoaMessage(loa.caseNumber, message.id);
    return { ...loa, messageId: message.id };
  } catch (error) {
    await deleteLoa(loa.caseNumber);
    throw error;
  }
}

/** The LOA itself is already changed here, so a missing message is only written to the console. */
export async function updateLoaMessage(guild: Guild, loa: LoaDocument): Promise<void> {
  if (!loa.messageId) {
    return;
  }

  try {
    const channel = await guild.channels.fetch(loaChannelId);

    if (channel?.isTextBased()) {
      await channel.messages.edit(loa.messageId, asMessageEditOptions(loaPayload(loa)));
    }
  } catch (error) {
    logger.warn("Could not update LOA message", { caseNumber: loa.caseNumber, error });
  }
}

export async function fetchLoaMember(guild: Guild, userId: string): Promise<GuildMember | null> {
  try {
    return await guild.members.fetch({ user: userId, force: true });
  } catch (error) {
    if (error instanceof DiscordAPIError && error.code === RESTJSONErrorCodes.UnknownMember) {
      return null;
    }

    throw error;
  }
}

export async function sendLoaDm(member: GuildMember, message: string): Promise<void> {
  await member
    .send({ content: `${message}\n**Server:** ${escapeMarkdown(member.guild.name)}`, allowedMentions: { parse: [] } })
    .catch((error: unknown) => {
      logger.warn("LOA DM could not be sent", { userId: member.id, error });
    });
}

export async function addLoaRole(member: GuildMember, reason: string): Promise<void> {
  await member.roles.add(activityCheckLoaRoleId, reason);
}

export async function removeLoaRole(member: GuildMember, reason: string): Promise<void> {
  if (member.roles.cache.has(activityCheckLoaRoleId)) {
    await member.roles.remove(activityCheckLoaRoleId, reason);
  }
}

/** The role is removed first, so a failed attempt can simply be tried again. */
export async function endActiveLoa(guild: Guild, loa: LoaDocument, endedBy?: string): Promise<void> {
  const member = await fetchLoaMember(guild, loa.userId);

  if (member) {
    await removeLoaRole(member, `LOA #${loa.caseNumber} ended`);
    await restoreLoaNickname(member, loa.nickname);
  }

  const ended = await changeLoaStatus(loa.caseNumber, "Active", {
    status: "Ended",
    endedAt: new Date(),
    ...(endedBy ? { endedBy } : {})
  });

  if (!ended) {
    return;
  }

  await updateLoaMessage(guild, ended);

  if (member && endedBy !== member.id) {
    await sendLoaDm(member, endedBy ? "Your LOA has been ended by staff." : "Your LOA is over. Welcome back!");
  }
}

async function handlePastEnd(client: Client<true>, loa: LoaDocument): Promise<void> {
  const guild = client.guilds.cache.get(loa.guildId);

  if (!guild) {
    return;
  }

  if (loa.status === "Active") {
    await endActiveLoa(guild, loa);
    return;
  }

  // Nobody answered the request before its end date.
  const expired = await changeLoaStatus(loa.caseNumber, "Pending", { status: "Expired" });

  if (expired) {
    await updateLoaMessage(guild, expired);
  }
}

/** Gives the nickname to people whose LOA started before the bot changed nicknames. */
async function addMissingNicknames(client: Client<true>): Promise<void> {
  for (const guild of client.guilds.cache.values()) {
    for (const loa of await findActiveLoas(guild.id)) {
      const member = loa.nickname || loa.endsAt <= new Date() ? null : await fetchLoaMember(guild, loa.userId);

      if (member) {
        await applyLoaNickname(member, loa.caseNumber);
      }
    }
  }
}

/** Ends LOAs when their time is over. LOAs that ended while the bot was off are handled at the next start. */
export function startLoaTimer(client: Client<true>): void {
  let running = false;

  const check = async (): Promise<void> => {
    if (running) {
      return;
    }

    running = true;

    try {
      for (const loa of await findLoasPastEnd(new Date())) {
        // One failed LOA must not stop the others. It is tried again at the next check.
        await handlePastEnd(client, loa).catch((error: unknown) => {
          logger.error("Could not end LOA", { caseNumber: loa.caseNumber, error });
        });
      }
    } catch (error) {
      logger.error("Could not check LOAs", error);
    } finally {
      running = false;
    }
  };

  void addMissingNicknames(client).catch((error: unknown) => {
    logger.error("Could not add missing LOA nicknames", error);
  });
  setInterval(() => void check(), checkIntervalMs);
  void check();
}
