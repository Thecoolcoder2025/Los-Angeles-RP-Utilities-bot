import {
  DiscordAPIError,
  MessageFlags,
  RESTJSONErrorCodes,
  SlashCommandBuilder,
  escapeMarkdown,
  type Guild,
  type GuildMember,
  type Message,
  type User
} from "discord.js";
import {
  caseExpiryMs,
  chainOfCommand,
  moderationLogChannelId,
  staffPermissions,
  timeoutAlertCount,
  timeoutBanCount,
  warningTimeouts
} from "../config/staffManagement.js";
import { isAppealBlacklisted } from "../database/banAppealRepository.js";
import { clearTimeouts, countActiveCases, createModerationCase, type ModerationCaseDocument } from "../database/moderationRepository.js";
import { deleteTemporaryBan, saveTemporaryBan } from "../database/temporaryBanRepository.js";
import { logger } from "../logger.js";
import { canBypassAutomod, canManageBanAppeals, canModerateTarget, canUseModeration } from "../staff/permissions.js";
import {
  asMessageCreateOptions,
  asMessageEditOptions,
  chainOfCommandDeniedContainer,
  errorContainer,
  moderationLogContainer,
  noPermissionContainer,
  confirmationContainer,
  type ModerationCaseView
} from "../utils/containers.js";
import { appealServerButton } from "../utils/banAppealButton.js";
import { emojis } from "../utils/emojis.js";
import { getAllMembers } from "../utils/members.js";
import type { SlashCommand } from "./types.js";

const minute = 60_000;
const day = 1_440 * minute;
// Discord does not allow timeouts longer than 28 days.
const timeoutDurations = [
  { name: "5 minutes", value: 5 * minute },
  { name: "10 minutes", value: 10 * minute },
  { name: "30 minutes", value: 30 * minute },
  { name: "1 hour", value: 60 * minute },
  { name: "6 hours", value: 360 * minute },
  { name: "12 hours", value: 720 * minute },
  { name: "1 day", value: day },
  { name: "3 days", value: 3 * day },
  { name: "7 days", value: 7 * day },
  { name: "14 days", value: 14 * day },
  { name: "28 days", value: 28 * day }
];
/** A permanent ban only ends with /unban. */
const permanent = 0;
const banDurations = [
  { name: "Permanent", value: permanent },
  { name: "1 hour", value: 60 * minute },
  { name: "6 hours", value: 360 * minute },
  { name: "12 hours", value: 720 * minute },
  { name: "1 day", value: day },
  { name: "3 days", value: 3 * day },
  { name: "7 days", value: 7 * day },
  { name: "14 days", value: 14 * day },
  { name: "30 days", value: 30 * day },
  { name: "60 days", value: 60 * day },
  { name: "90 days", value: 90 * day },
  { name: "180 days", value: 180 * day },
  { name: "1 year", value: 365 * day }
];

export function durationName(durationMs: number | null): string | undefined {
  return [...timeoutDurations, ...banDurations].find(({ value }) => value === durationMs)?.name;
}

/** "10 minutes" becomes "10 minute timeout". */
export function timeoutName(durationMs: number): string {
  return `${durationName(durationMs)?.replace(/s$/, "")} timeout`;
}

/** An error whose message is safe to show to the command user. */
class ModerationError extends Error {}

type ActionInput = {
  guild: Guild;
  user: User;
  member: GuildMember | null;
  auditReason: string;
  durationMs: number | null;
};

type ModerationAction = {
  name: string;
  title: string;
  /** Shown in the success message. */
  emoji: string;
  description: string;
  /** Follows the member in the success message, e.g. "has been banned". */
  result: string;
  /**
   * Start of the DM to the member. The server name and reason are added after it.
   * Unban has none, because Discord blocks DMs to people who share no server with the bot.
   */
  dm?: string;
  /** The bot cannot DM someone who has left, so these send the DM before the action. */
  removesMember?: boolean;
  durations?: { name: string; value: number }[];
  /** Bans also work on people who are not in the server. */
  allowNonMembers?: boolean;
  /** Who can use the command. Internal Affairs and over, and admins, when it is not set. */
  canUse?(issuer: GuildMember): boolean;
  /** Runs before the DM, so nobody is told about an action the bot cannot do. */
  check?(input: Pick<ActionInput, "guild" | "user" | "member">): void | Promise<void>;
  run(input: ActionInput): Promise<unknown>;
};

function requireMember(member: GuildMember | null): GuildMember {
  if (!member) {
    throw new ModerationError("The selected member could not be found in this server.");
  }

  return member;
}

async function isBanned(guild: Guild, userId: string): Promise<boolean> {
  try {
    await guild.bans.fetch({ user: userId, force: true });
    return true;
  } catch (error) {
    if (error instanceof DiscordAPIError && error.code === RESTJSONErrorCodes.UnknownBan) {
      return false;
    }

    throw error;
  }
}

const actions: ModerationAction[] = [
  {
    name: "warn",
    title: "Warning",
    emoji: emojis.rulebook,
    description: "Warn a member.",
    result: "has been warned",
    dm: "You have been warned",
    // Discord has no warnings, so the DM and the saved case are the warning.
    run: async ({ member }) => requireMember(member)
  },
  {
    name: "mute",
    title: "Mute",
    emoji: emojis.mic,
    description: "Mute a member's microphone in voice channels.",
    result: "has been muted",
    dm: "You have been muted",
    run: ({ member, auditReason }) => requireMember(member).edit({ mute: true, reason: auditReason })
  },
  {
    name: "unmute",
    title: "Unmute",
    emoji: emojis.mic,
    description: "Unmute a member's microphone in voice channels.",
    result: "has been unmuted",
    dm: "You have been unmuted",
    run: ({ member, auditReason }) => requireMember(member).edit({ mute: false, reason: auditReason })
  },
  {
    name: "deafen",
    title: "Deafen",
    emoji: emojis.headphone,
    description: "Stop a member from hearing others in voice channels.",
    result: "has been deafened",
    dm: "You have been deafened",
    run: ({ member, auditReason }) => requireMember(member).edit({ deaf: true, reason: auditReason })
  },
  {
    name: "undeafen",
    title: "Undeafen",
    emoji: emojis.headphone,
    description: "Let a member hear others in voice channels again.",
    result: "has been undeafened",
    dm: "You have been undeafened",
    run: ({ member, auditReason }) => requireMember(member).edit({ deaf: false, reason: auditReason })
  },
  {
    name: "fullmute",
    title: "Full Mute",
    emoji: `${emojis.mic} ${emojis.headphone}`,
    description: "Mute and deafen a member in voice channels.",
    result: "has been muted and deafened",
    dm: "You have been muted and deafened",
    run: ({ member, auditReason }) => requireMember(member).edit({ mute: true, deaf: true, reason: auditReason })
  },
  {
    name: "unfullmute",
    title: "Remove Full Mute",
    emoji: `${emojis.mic} ${emojis.headphone}`,
    description: "Unmute and undeafen a member in voice channels.",
    result: "has been unmuted and undeafened",
    dm: "You have been unmuted and undeafened",
    run: ({ member, auditReason }) => requireMember(member).edit({ mute: false, deaf: false, reason: auditReason })
  },
  {
    name: "timeout",
    title: "Timeout",
    emoji: emojis.hashtag,
    description: "Time out a member so they cannot write messages or talk.",
    result: "has been timed out",
    dm: "You have been timed out",
    durations: timeoutDurations,
    run: async ({ member, auditReason, durationMs }) => {
      const target = requireMember(member);

      if (!target.moderatable) {
        throw new ModerationError("Discord does not allow this member to be timed out. They may have Administrator or a role above the bot.");
      }

      await target.timeout(durationMs, auditReason);
    }
  },
  {
    name: "untimeout",
    title: "Remove Timeout",
    emoji: emojis.hashtag,
    description: "Remove a member's timeout.",
    result: "is no longer timed out",
    dm: "You are no longer timed out",
    run: async ({ member, auditReason }) => {
      const target = requireMember(member);

      if (!target.isCommunicationDisabled()) {
        throw new ModerationError("This member is not timed out.");
      }

      await target.timeout(null, auditReason);
    }
  },
  {
    name: "kick",
    title: "Kick",
    emoji: emojis.removeUser,
    description: "Kick a member from the server.",
    result: "has been kicked",
    dm: "You have been kicked",
    removesMember: true,
    check: ({ member }) => {
      if (!requireMember(member).kickable) {
        throw new ModerationError("The bot cannot kick this member. They may own the server or have a role above the bot.");
      }
    },
    run: ({ member, auditReason }) => requireMember(member).kick(auditReason)
  },
  {
    name: "ban",
    title: "Ban",
    emoji: emojis.banned,
    description: "Ban a user from the server.",
    result: "has been banned",
    dm: "You have been banned",
    allowNonMembers: true,
    removesMember: true,
    durations: banDurations,
    check: async ({ guild, user, member }) => {
      if (member && !member.bannable) {
        throw new ModerationError("The bot cannot ban this member. They may own the server or have a role above the bot.");
      }

      // Discord keeps the old ban when someone is banned twice, so the new time would not work.
      if (!member && (await isBanned(guild, user.id))) {
        throw new ModerationError("This user is already banned. Use /unban first if you want to change the time.");
      }
    },
    run: async ({ guild, user, auditReason, durationMs }) => {
      if (!durationMs) {
        await guild.bans.create(user.id, { reason: auditReason });
        return;
      }

      const expiresAt = new Date(Date.now() + durationMs);
      const marker = `until ${expiresAt.toISOString()}`;
      const temporaryBan = { guildId: guild.id, userId: user.id, marker, expiresAt };

      // Saved first, because a ban that is not saved would never end.
      await saveTemporaryBan(temporaryBan);

      try {
        await guild.bans.create(user.id, { reason: `${auditReason} ${marker}` });
      } catch (error) {
        await deleteTemporaryBan(temporaryBan).catch(() => undefined);
        throw error;
      }
    }
  },
  {
    name: "unban",
    title: "Unban",
    emoji: emojis.banned,
    description: "Unban a user. Paste their user ID in the user field.",
    result: "has been unbanned",
    allowNonMembers: true,
    canUse: canManageBanAppeals,
    run: ({ guild, user, auditReason }) => guild.bans.remove(user.id, auditReason)
  }
];

/** Tells members how close they are to the next punishment. Empty for other actions and for people who are not punished. */
async function progressLines(action: ModerationAction, member: GuildMember | null): Promise<string[]> {
  if ((action.name !== "warn" && action.name !== "timeout") || !member || canBypassAutomod(member)) {
    return [];
  }

  try {
    const earlier = await countActiveCases(
      { guildId: member.guild.id, userId: member.id, action: action.name, caseNumber: Number.MAX_SAFE_INTEGER },
      new Date(Date.now() - caseExpiryMs)
    );
    // The DM is sent before this case is saved.
    const count = earlier + 1;

    if (action.name === "timeout") {
      return count < timeoutBanCount
        ? [`You have ${count} of ${timeoutBanCount} timeouts. At ${timeoutBanCount}: permanent ban.`]
        : [`You have ${count} timeouts.`];
    }

    const next = warningTimeouts.find(({ warnings }) => warnings > count);
    return next
      ? [`You have ${count} of ${next.warnings} warnings. Next: ${timeoutName(next.timeoutMs)}.`]
      : [`You have ${count} warnings.`];
  } catch (error) {
    logger.warn("Could not count cases for the DM", { command: action.name, targetId: member.id, error });
    return [];
  }
}

/** Returns null when the DM could not be delivered, e.g. closed DMs. That never stops the action. */
async function sendActionDm(
  action: ModerationAction,
  input: { guild: Guild; user: User; member: GuildMember | null; reason: string; durationMs: number | null }
): Promise<Message | null> {
  if (!action.dm) {
    return null;
  }

  const duration = input.durationMs === permanent ? " permanently" : input.durationMs ? ` for ${durationName(input.durationMs)}` : "";
  const lines = [
    `${action.emoji} ${action.dm} ${action.removesMember ? "from" : "in"} **${escapeMarkdown(input.guild.name)}**${duration}.`,
    `**Reason:** ${input.reason}`,
    ...(await progressLines(action, input.member))
  ];

  try {
    const canAppeal =
      action.name === "ban" && !(await isAppealBlacklisted(input.guild.id, input.user.id).catch(() => false));

    return await input.user.send({
      content: lines.join("\n"),
      components: canAppeal ? [appealServerButton()] : [],
      allowedMentions: { parse: [] }
    });
  } catch (error) {
    logger.warn("Moderation DM could not be sent", { command: action.name, targetId: input.user.id, error });
    return null;
  }
}

type ModerationCaseInput = Omit<ModerationCaseDocument, "caseNumber">;

// Cases that do not come from one of the commands above.
const otherCases = [
  { name: "unwarn", title: "Warning Removed", emoji: emojis.rulebook },
  { name: "banappealdenied", title: "Ban Appeal Denied", emoji: emojis.banned },
  { name: "appealblacklist", title: "Appeal Blacklist", emoji: emojis.banned },
  { name: "appealunblacklist", title: "Appeal Blacklist Removed", emoji: emojis.banned }
];

export function moderationCaseView(input: ModerationCaseInput & { caseNumber?: number }): ModerationCaseView {
  const action = [...actions, ...otherCases].find(({ name }) => name === input.action);

  return {
    caseNumber: input.caseNumber,
    emoji: action?.emoji ?? "",
    title: action?.title ?? input.action,
    userId: input.userId,
    moderatorId: input.moderatorId,
    reason: input.reason,
    durationName: durationName(input.durationMs),
    dmSent: input.dmSent,
    createdAt: input.createdAt,
    removedBy: input.removedBy,
    expired: input.action === "warn" && input.createdAt.getTime() <= Date.now() - caseExpiryMs
  };
}

/**
 * Saves the case and posts it in the mod log. The action is already done, so problems are only written to the console.
 * Too many warnings or timeouts are punished here. Returns true when that was a ban.
 */
export async function recordModerationCase(guild: Guild, input: ModerationCaseInput): Promise<boolean> {
  const saved = await createModerationCase(input).catch((error: unknown) => {
    logger.error("Could not save moderation case", { command: input.action, targetId: input.userId, error });
    return null;
  });

  await sendModerationLog(guild, saved ?? input);

  if (input.action === "unban") {
    await clearTimeouts(guild.id, input.userId).catch((error: unknown) => {
      logger.error("Could not clear old timeouts", { targetId: input.userId, error });
    });
  }

  if (saved?.action !== "warn" && saved?.action !== "timeout") {
    return false;
  }

  try {
    return await punishRepeatedCases(guild, saved);
  } catch (error) {
    logger.error("Could not punish repeated cases", { command: saved.action, targetId: saved.userId, error });
    return false;
  }
}

async function sendModerationLog(guild: Guild, input: ModerationCaseInput & { caseNumber?: number }): Promise<void> {
  try {
    const channel = await guild.channels.fetch(moderationLogChannelId);

    if (!channel?.isTextBased()) {
      logger.warn("Moderation log channel was not found or is not a text channel", { channelId: moderationLogChannelId });
      return;
    }

    await channel.send(asMessageCreateOptions(moderationLogContainer(moderationCaseView(input))));
  } catch (error) {
    logger.error("Could not send moderation log", { channelId: moderationLogChannelId, command: input.action, error });
  }
}

/**
 * True when the member is already timed out for about this long or longer, so automatic timeouts never make one shorter.
 * The minute is for a timeout of the same length that was given just before.
 */
export function hasTimeoutOf(member: GuildMember, timeoutMs: number): boolean {
  return (member.communicationDisabledUntilTimestamp ?? 0) >= Date.now() + timeoutMs - minute;
}

/** The lowest board in HR or over that someone has, because a ping to an empty role reaches nobody. */
async function hrRoleToPing(guild: Guild): Promise<string | undefined> {
  const members = await getAllMembers(guild);

  return chainOfCommand
    .filter(({ name, roleId }) => name.startsWith("Board of ") && staffPermissions.moderationAllowedRoles.includes(roleId))
    .find(({ roleId }) => members.some((member) => !member.user.bot && member.roles.cache.has(roleId)))?.roleId;
}

async function sendAlmostBannedAlert(guild: Guild, userId: string, count: number): Promise<void> {
  const channel = await guild.channels.fetch(moderationLogChannelId);

  if (!channel?.isSendable()) {
    throw new Error("The moderation log channel cannot be used.");
  }

  const roleId = await hrRoleToPing(guild).catch((error: unknown) => {
    logger.warn("Could not find an HR role to ping", error);
    return undefined;
  });

  await channel.send({
    content: [
      `${roleId ? `<@&${roleId}> ` : ""}<@${userId}> is almost banned.`,
      `They have **${count} of ${timeoutBanCount} timeouts**. At ${timeoutBanCount} the bot bans them permanently.`,
      "Talk to them now, or see their cases with `/modlookup`."
    ].join("\n"),
    allowedMentions: { roles: roleId ? [roleId] : [] }
  });
}

/** Warnings lead to timeouts, and timeouts lead to a ban. Returns true when the member was banned. */
async function punishRepeatedCases(guild: Guild, saved: ModerationCaseDocument): Promise<boolean> {
  const count = await countActiveCases(saved, new Date(Date.now() - caseExpiryMs));
  const shouldBan = saved.action === "timeout" && count >= timeoutBanCount;
  const shouldAlert = saved.action === "timeout" && count === timeoutAlertCount;
  const timeoutMs =
    saved.action === "warn" ? warningTimeouts.find(({ warnings }) => warnings === count)?.timeoutMs : undefined;

  if (!shouldBan && !shouldAlert && !timeoutMs) {
    return false;
  }

  const member = await guild.members.fetch({ user: saved.userId, force: true });

  if (canBypassAutomod(member)) {
    return false;
  }

  if (shouldBan) {
    await moderateAutomatically(member, "ban", `Reached ${count} timeouts.`, permanent);
    return true;
  }

  if (shouldAlert) {
    await sendAlmostBannedAlert(guild, member.id, count);
    return false;
  }

  if (!timeoutMs || hasTimeoutOf(member, timeoutMs)) {
    return false;
  }

  return moderateAutomatically(member, "timeout", `Reached ${count} active warnings.`, timeoutMs);
}

/** Same as /warn, /timeout and /ban, but done by the bot itself. Returns true when the member ended up banned. */
export async function moderateAutomatically(
  member: GuildMember,
  actionName: "warn" | "timeout" | "ban",
  reason: string,
  durationMs: number | null = null
): Promise<boolean> {
  const action = actions.find(({ name }) => name === actionName)!;
  const { guild, user } = member;
  const dmInput = { guild, user, member, reason, durationMs };

  await action.check?.({ guild, user, member });
  const earlyDm = action.removesMember ? await sendActionDm(action, dmInput) : null;

  try {
    await action.run({ guild, user, member, durationMs, auditReason: `${reason} (automatic)` });
  } catch (error) {
    // The member is still here, so the DM they already got is wrong.
    await earlyDm?.delete().catch(() => undefined);
    throw error;
  }

  const dm = action.removesMember ? earlyDm : await sendActionDm(action, dmInput);
  const banned = await recordModerationCase(guild, {
    guildId: guild.id,
    action: action.name,
    userId: user.id,
    moderatorId: guild.client.user.id,
    reason,
    durationMs,
    dmSent: dm !== null,
    createdAt: new Date()
  });

  return banned || action.name === "ban";
}

function describeError(error: unknown): string {
  if (error instanceof ModerationError) {
    return error.message;
  }

  if (error instanceof DiscordAPIError) {
    switch (error.code) {
      case RESTJSONErrorCodes.TargetUserIsNotConnectedToVoice:
        return "This member must be in a voice channel when you use this command.";
      case RESTJSONErrorCodes.UnknownBan:
        return "This user is not banned.";
      case RESTJSONErrorCodes.MissingPermissions:
        return "The bot does not have permission to do this to that member.";
    }
  }

  return "The action could not be completed. Check the server log for details.";
}

function createModerationCommand(action: ModerationAction): SlashCommand {
  const data = new SlashCommandBuilder().setName(action.name).setDescription(action.description);
  data.addUserOption((option) => option.setName("user").setDescription("The user.").setRequired(true));

  const { durations } = action;

  if (durations) {
    data.addIntegerOption((option) =>
      option.setName("duration").setDescription("How long it lasts.").setRequired(true).addChoices(...durations)
    );
  }

  data.addStringOption((option) =>
    option.setName("reason").setDescription("The reason.").setMinLength(3).setMaxLength(400).setRequired(true)
  );

  return {
    data,
    async execute(interaction) {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });

      const deny = (description: string) =>
        interaction.editReply(asMessageEditOptions(errorContainer(action.title, description)));

      if (!interaction.inGuild() || !interaction.guild) {
        await deny("This command can only be used in a server.");
        return;
      }

      const { guild } = interaction;
      const issuer = await guild.members.fetch(interaction.user.id);

      if (!(action.canUse ?? canUseModeration)(issuer)) {
        await interaction.editReply(asMessageEditOptions(noPermissionContainer()));
        return;
      }

      const user = interaction.options.getUser("user", true);

      if (user.id === interaction.user.id || user.id === interaction.client.user.id) {
        await deny("You cannot use this command on yourself or on the bot.");
        return;
      }

      const reason = interaction.options.getString("reason", true);
      const durationMs = action.durations ? interaction.options.getInteger("duration", true) : null;

      try {
        const member = await guild.members.fetch({ user: user.id, force: true }).catch((error: unknown) => {
          // Any other failure must stop here, or a ban could skip the Chain of Command check.
          if (error instanceof DiscordAPIError && error.code === RESTJSONErrorCodes.UnknownMember) {
            return null;
          }

          throw error;
        });

        if (!member && !action.allowNonMembers) {
          await deny("The selected member could not be found in this server.");
          return;
        }

        const chainResult = member ? canModerateTarget(issuer, member) : null;

        if (chainResult && !chainResult.allowed) {
          await interaction.editReply(
            asMessageEditOptions(
              chainOfCommandDeniedContainer({
                reason: chainResult.reason ?? "Chain of Command denied this action.",
                issuerRankName: chainResult.issuerRank?.name ?? "Not configured",
                targetRankName: chainResult.targetRank?.name ?? "Not configured"
              })
            )
          );
          return;
        }

        await action.check?.({ guild, user, member });

        const dmInput = { guild, user, member, reason, durationMs };
        const earlyDm = action.removesMember ? await sendActionDm(action, dmInput) : null;

        try {
          await action.run({ guild, user, member, durationMs, auditReason: `${reason} (by ${interaction.user.tag})` });
        } catch (error) {
          // The member is still here, so the DM they already got is wrong.
          await earlyDm?.delete().catch(() => undefined);
          throw error;
        }

        const dm = action.removesMember ? earlyDm : await sendActionDm(action, dmInput);

        await interaction.editReply(asMessageEditOptions(confirmationContainer(`${action.emoji} <@${user.id}> ${action.result}.`)));
        await recordModerationCase(guild, {
          guildId: guild.id,
          action: action.name,
          userId: user.id,
          moderatorId: interaction.user.id,
          reason,
          durationMs,
          dmSent: action.dm ? dm !== null : null,
          createdAt: new Date()
        });
        logger.info("Moderation command completed", { command: action.name, targetId: user.id, issuerId: interaction.user.id });
      } catch (error) {
        logger.error("Moderation command failed", { command: action.name, targetId: user.id, error });
        await deny(describeError(error));
      }
    }
  };
}

export const moderationCommands: SlashCommand[] = actions.map(createModerationCommand);
