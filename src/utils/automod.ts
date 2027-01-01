import {
  AutoModerationActionType,
  Events,
  PermissionFlagsBits,
  type AutoModerationActionExecution,
  type Client,
  type GuildTextBasedChannel,
  type Message
} from "discord.js";
import { durationName, hasTimeoutOf, moderateAutomatically } from "../commands/moderation.js";
import {
  automodRules,
  foundershipAndAboveRoleIds,
  foundershipPingBypassRoleId,
  foundershipPingReason,
  residentRoleId,
  spamMessageCount,
  spamWindowMs
} from "../config/staffManagement.js";
import { findTicketByChannel } from "../database/ticketRepository.js";
import { logger } from "../logger.js";
import { canBypassAutomod, getHighestStaffRank, hasAnyRole } from "../staff/permissions.js";

// Someone who breaks the same rule many times in a row gets one warning, not one for each try.
const cooldownMs = 60_000;
const lastWarnings = new Map<string, number>();

const chatWarningMs = 10_000;
type RecentMessage = { id: string; channel: GuildTextBasedChannel; time: number };
const recentMessages = new Map<string, RecentMessage[]>();

/** Shows a short message in the chat and deletes it again. */
async function sendChatWarning(channel: GuildTextBasedChannel | null, userId: string, warning: string): Promise<void> {
  try {
    const message = await channel?.send({ content: `<@${userId}> ${warning}`, allowedMentions: { users: [userId] } });

    if (message) {
      // It may already be deleted by someone else.
      setTimeout(() => void message.delete().catch(() => undefined), chatWarningMs);
    }
  } catch (error) {
    logger.warn("Could not send a warning in the chat", { channelId: channel?.id, userId, error });
  }
}

/** The messages can be in different channels, and Discord deletes them one channel at a time. */
async function deleteMessages(messages: RecentMessage[]): Promise<void> {
  const channels = new Map(messages.map(({ channel }) => [channel.id, channel]));

  await Promise.all(
    [...channels.values()].map(async (channel) => {
      const ids = messages.filter((message) => message.channel.id === channel.id).map(({ id }) => id);

      await channel.bulkDelete(ids).catch((error: unknown) => {
        logger.warn("Could not delete spam messages", { channelId: channel.id, error });
      });
    })
  );
}

async function checkSpam(message: Message): Promise<void> {
  if (!message.inGuild() || message.author.bot || message.system) {
    return;
  }

  const { guild, channel, author } = message;
  const residentRole = guild.roles.cache.get(residentRoleId);

  if (!residentRole || !channel.permissionsFor(residentRole)?.has(PermissionFlagsBits.ViewChannel)) {
    return;
  }

  const now = Date.now();
  const key = `${guild.id}:${author.id}`;
  const messages = [
    ...(recentMessages.get(key) ?? []).filter(({ time }) => now - time < spamWindowMs),
    { id: message.id, channel, time: now }
  ];

  if (messages.length < spamMessageCount) {
    recentMessages.set(key, messages);
    return;
  }

  // Starts again from zero, so the next warning needs just as many new messages.
  recentMessages.delete(key);

  if (canBypassAutomod(message.member ?? (await guild.members.fetch(author.id)))) {
    return;
  }

  await Promise.all([deleteMessages(messages), sendChatWarning(channel, author.id, "please stop spamming.")]);
  logger.info("Spam deleted", { userId: author.id, channelId: channel.id });
}

/** Returns false when this member was just warned for the same rule. */
function startCooldown(key: string): boolean {
  const now = Date.now();

  for (const [oldKey, warnedAt] of lastWarnings) {
    if (now - warnedAt >= cooldownMs) {
      lastWarnings.delete(oldKey);
    }
  }

  if (lastWarnings.has(key)) {
    return false;
  }

  lastWarnings.set(key, now);
  return true;
}

/** Discord adds a ping to replies by itself, so a reply to Foundership does not count. */
function pingsFoundership(message: Message<true>): boolean {
  const { members, roles, repliedUser } = message.mentions;

  return (
    (members?.some(
      (member) => !member.user.bot && member.id !== repliedUser?.id && hasAnyRole(member, foundershipAndAboveRoleIds)
    ) ??
      false) ||
    // A role that cannot be mentioned does not ping anyone.
    roles.some((role) => role.mentionable && foundershipAndAboveRoleIds.includes(role.id))
  );
}

async function checkFoundershipPing(message: Message): Promise<void> {
  if (!message.inGuild() || message.author.bot || message.system || !pingsFoundership(message)) {
    return;
  }

  const { guild, channel, author } = message;
  const member = message.member ?? (await guild.members.fetch(author.id));

  if (
    getHighestStaffRank(member) ||
    canBypassAutomod(member) ||
    member.roles.cache.has(foundershipPingBypassRoleId) ||
    (await findTicketByChannel(guild.id, channel.id)) ||
    !startCooldown(`foundership-ping:${author.id}`)
  ) {
    return;
  }

  await sendChatWarning(channel, author.id, `you have been warned. Reason: ${foundershipPingReason}.`);
  await moderateAutomatically(member, "warn", `${foundershipPingReason}.`);
  logger.info("Foundership ping handled", { userId: author.id, channelId: channel.id });
}

async function handleBlockedMessage(execution: AutoModerationActionExecution): Promise<void> {
  const { guild, userId, matchedKeyword } = execution;
  const rule = automodRules.find(({ ruleId }) => ruleId === execution.ruleId);

  // Discord sends one event for each action of the rule (block, alert), so only the block is used.
  if (!rule || execution.action.type !== AutoModerationActionType.BlockMessage || !startCooldown(`${rule.ruleId}:${userId}`)) {
    return;
  }

  const member = await guild.members.fetch({ user: userId, force: true });

  if (member.user.bot || canBypassAutomod(member)) {
    return;
  }

  const reason = rule.showWord && matchedKeyword ? `${rule.reason}: ${matchedKeyword}` : `${rule.reason}.`;

  const channel = execution.channel?.isTextBased() ? execution.channel : null;
  let timedOut = false;
  let banned = false;

  // The timeout is first, so the person is stopped right away. They still get the warning if it fails.
  if (rule.timeoutMs && !hasTimeoutOf(member, rule.timeoutMs)) {
    try {
      banned = await moderateAutomatically(member, "timeout", reason, rule.timeoutMs);
      timedOut = true;
    } catch (error) {
      logger.error("Could not give an automatic timeout", { userId, ruleId: rule.ruleId, error });
    }
  }

  // That was one timeout too many, so a warning makes no sense anymore.
  if (banned) {
    await sendChatWarning(channel, userId, "has been banned for too many timeouts.");
    return;
  }

  // The blocked word itself is not shown in the chat.
  const punishment = timedOut ? `warned and timed out for ${durationName(rule.timeoutMs!)}` : "warned";
  await sendChatWarning(channel, userId, `you have been ${punishment}. Reason: ${rule.reason}.`);

  await moderateAutomatically(member, "warn", reason);
  logger.info("Message blocked by AutoMod handled", { userId, ruleId: rule.ruleId });
}

/** Discord AutoMod blocks the message. The bot then gives the warning and the timeout. Spam and Foundership pings are checked by the bot. */
export function startAutomod(client: Client<true>): void {
  // One at a time, so a message that breaks two rules always ends with the longest timeout.
  let queue = Promise.resolve();

  client.on(Events.MessageCreate, (message) => {
    void checkSpam(message).catch((error: unknown) => {
      logger.error("Could not check a message for spam", { userId: message.author.id, error });
    });
    void checkFoundershipPing(message).catch((error: unknown) => {
      logger.error("Could not check a message for Foundership pings", { userId: message.author.id, error });
    });
  });

  // Forgets people who have not written for a while.
  setInterval(() => {
    for (const [key, messages] of recentMessages) {
      if (Date.now() - messages.at(-1)!.time >= spamWindowMs) {
        recentMessages.delete(key);
      }
    }
  }, spamWindowMs);

  client.on(Events.AutoModerationActionExecution, (execution) => {
    queue = queue
      .then(() => handleBlockedMessage(execution))
      .catch((error: unknown) => {
        logger.error("Could not handle a message blocked by AutoMod", { userId: execution.userId, error });
      });
  });
}
