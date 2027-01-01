import {
  AutoModerationActionType,
  Events,
  PermissionFlagsBits,
  type AutoModerationActionExecution,
  type Client,
  type GuildMember,
  type GuildTextBasedChannel,
  type Message
} from "discord.js";
import { durationName, hasTimeoutOf, moderateAutomatically } from "../commands/moderation.js";
import {
  automodRules,
  foundershipAndAboveRoleIds,
  foundershipPingBypassRoleId,
  foundershipPingReason,
  partnershipsCategoryId,
  residentRoleId,
  spamMessageCount,
  spamPunishCount,
  spamPunishWindowMs,
  spamReason,
  spamRepeatCount,
  spamRepeatMinLength,
  spamRepeatWindowMs,
  spamTimeoutMs,
  spamWindowMs
} from "../config/staffManagement.js";
import { findTicketByChannel } from "../database/ticketRepository.js";
import { logger } from "../logger.js";
import { findContentSpam, normalizeMessage } from "./spamContent.js";
import { canBypassAutomod, getHighestStaffRank, hasAnyRole } from "../staff/permissions.js";

// Someone who breaks the same rule many times in a row gets one warning, not one for each try.
const cooldownMs = 60_000;
const lastWarnings = new Map<string, number>();

const chatWarningMs = 10_000;
type RecentMessage = { id: string; channel: GuildTextBasedChannel; time: number; text: string };
/** Messages from the last minute, by member. */
const recentMessages = new Map<string, RecentMessage[]>();
const lastSpamWarnings = new Map<string, number>();
/** When each member was caught spamming, until they are punished. */
const spamTimes = new Map<string, number[]>();

/** One at a time, so someone who breaks two rules at once always ends with the longest timeout. */
let queue = Promise.resolve();

function enqueue(userId: string, task: () => Promise<void>): void {
  queue = queue.then(task).catch((error: unknown) => {
    logger.error("Could not give an automatic punishment", { userId, error });
  });
}

/** Shows a short message in the chat and deletes it again. */
async function sendChatWarning(channel: GuildTextBasedChannel | null, userId: string, warning: string): Promise<void> {
  try {
    const message = await channel?.send({ content: `<@${userId}>, ${warning}`, allowedMentions: { users: [userId] } });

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
  const category = channel.isThread() ? channel.parent?.parentId : channel.parentId;

  if (category === partnershipsCategoryId || !residentRole || !channel.permissionsFor(residentRole)?.has(PermissionFlagsBits.ViewChannel)) {
    return;
  }

  const now = Date.now();
  const key = `${guild.id}:${author.id}`;
  const current = { id: message.id, channel, time: now, text: normalizeMessage(message.content) };
  const earlier = (recentMessages.get(key) ?? []).filter(({ time }) => now - time < spamRepeatWindowMs);
  const messages = [...earlier, current];
  const fast = messages.filter(({ time }) => now - time < spamWindowMs);
  const same = current.text.length >= spamRepeatMinLength ? messages.filter(({ text }) => text === current.text) : [];
  const contentWarning = findContentSpam(message.content);
  let spam: RecentMessage[] = [];
  let warning = "please stop spamming.";

  if (fast.length >= spamMessageCount) {
    spam = fast;
  } else if (same.length >= spamRepeatCount) {
    spam = same;
    warning = "please do not send the same message again and again.";
  } else if (contentWarning) {
    spam = [current];
    warning = contentWarning;
  }

  // Spam is forgotten, so the next warning needs just as many new messages.
  recentMessages.set(
    key,
    messages.filter((entry) => !spam.includes(entry))
  );

  if (spam.length === 0 || canBypassAutomod(message.member ?? (await guild.members.fetch(author.id)))) {
    return;
  }

  const times = [...(spamTimes.get(key) ?? []).filter((time) => now - time < spamPunishWindowMs), now];

  if (times.length >= spamPunishCount) {
    spamTimes.delete(key);
    enqueue(author.id, async () => {
      const member = await guild.members.fetch({ user: author.id, force: true });
      await punishMember(member, channel, { reason: spamReason, timeoutMs: spamTimeoutMs });
    });
    await deleteMessages(spam);
    logger.info("Spam deleted and punished", { userId: author.id, channelId: channel.id });
    return;
  }

  spamTimes.set(key, times);

  // The bot must not fill the chat with warnings when someone keeps going.
  const warn = now - (lastSpamWarnings.get(key) ?? 0) >= chatWarningMs;

  if (warn) {
    lastSpamWarnings.set(key, now);
  }

  await Promise.all([deleteMessages(spam), warn ? sendChatWarning(channel, author.id, warning) : undefined]);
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

/** Gives the timeout, if there is one, and the warning. */
async function punishMember(
  member: GuildMember,
  channel: GuildTextBasedChannel | null,
  rule: { reason: string; timeoutMs?: number },
  word?: string | null
): Promise<void> {
  const reason = word ? `${rule.reason}: ${word}` : `${rule.reason}.`;
  let timedOut = false;
  let banned = false;

  // The timeout is first, so the person is stopped right away. They still get the warning if it fails.
  if (rule.timeoutMs && !hasTimeoutOf(member, rule.timeoutMs)) {
    try {
      banned = await moderateAutomatically(member, "timeout", reason, rule.timeoutMs);
      timedOut = true;
    } catch (error) {
      logger.error("Could not give an automatic timeout", { userId: member.id, reason: rule.reason, error });
    }
  }

  // That was one timeout too many, so a warning makes no sense anymore.
  if (banned) {
    await sendChatWarning(channel, member.id, "you have been banned for too many timeouts.");
    return;
  }

  // The blocked word itself is not shown in the chat.
  const punishment = timedOut ? `warned and timed out for ${durationName(rule.timeoutMs!)}` : "warned";
  await sendChatWarning(channel, member.id, `you have been ${punishment}. Reason: ${rule.reason}.`);
  await moderateAutomatically(member, "warn", reason);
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

  const channel = execution.channel?.isTextBased() ? execution.channel : null;
  await punishMember(member, channel, rule, rule.showWord ? matchedKeyword : null);
  logger.info("Message blocked by AutoMod handled", { userId, ruleId: rule.ruleId });
}

/** Discord AutoMod blocks the message. The bot then gives the warning and the timeout. Spam and Foundership pings are checked by the bot. */
export function startAutomod(client: Client<true>): void {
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
      if (Date.now() - (messages.at(-1)?.time ?? 0) >= spamRepeatWindowMs) {
        recentMessages.delete(key);
      }
    }

    for (const [key, times] of spamTimes) {
      if (Date.now() - times.at(-1)! >= spamPunishWindowMs) {
        spamTimes.delete(key);
      }
    }

    for (const [key, warnedAt] of lastSpamWarnings) {
      if (Date.now() - warnedAt >= chatWarningMs) {
        lastSpamWarnings.delete(key);
      }
    }
  }, spamRepeatWindowMs);

  client.on(Events.AutoModerationActionExecution, (execution) => {
    enqueue(execution.userId, () => handleBlockedMessage(execution));
  });
}
