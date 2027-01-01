import {
  ActionRowBuilder,
  AuditLogEvent,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  Events,
  MessageFlags,
  PermissionFlagsBits,
  TextDisplayBuilder,
  type Client,
  type Guild,
  type GuildMember,
  type Role
} from "discord.js";
import type { ComponentHandler } from "../components/types.js";
import { env } from "../config/env.js";
import {
  chainOfCommand,
  foundershipAndAboveRoleIds,
  hrBoardRoleIds,
  nukeLimits,
  nukeWindowMs,
  securityLogChannelId,
  trustedBotIds,
  type NukeAction
} from "../config/staffManagement.js";
import { createAntiNukeCase, findAntiNukeCase, markAntiNukeRestored } from "../database/antiNukeRepository.js";
import { logger } from "../logger.js";
import { hasAnyRole } from "../staff/permissions.js";
import { asMessageCreateOptions, asMessageEditOptions, confirmationContainer, errorContainer, noPermissionContainer } from "./containers.js";

const restorePrefix = "anti-nuke-restore";
const dangerousPermissions = [
  PermissionFlagsBits.Administrator,
  PermissionFlagsBits.ManageGuild,
  PermissionFlagsBits.ManageRoles,
  PermissionFlagsBits.ManageChannels,
  PermissionFlagsBits.ManageWebhooks,
  PermissionFlagsBits.BanMembers,
  PermissionFlagsBits.KickMembers
];
const auditActions = new Map<AuditLogEvent, NukeAction>([
  [AuditLogEvent.ChannelDelete, "channelDelete"],
  [AuditLogEvent.RoleDelete, "roleDelete"],
  [AuditLogEvent.ChannelCreate, "channelCreate"],
  [AuditLogEvent.RoleCreate, "roleCreate"],
  [AuditLogEvent.WebhookCreate, "webhookCreate"],
  [AuditLogEvent.MemberBanAdd, "removeMember"],
  [AuditLogEvent.MemberKick, "removeMember"],
  [AuditLogEvent.MemberPrune, "prune"]
]);

const recentActions = new Map<string, number[]>();
/** Stops one nuke from giving many alerts. */
const handledAt = new Map<string, number>();

/** Roles that can hurt the server, and staff ranks, because those give access to the bot's own /ban and /kick. */
function isPowerRole(role: Role): boolean {
  return role.permissions.any(dangerousPermissions) || chainOfCommand.some(({ roleId }) => roleId === role.id);
}

async function removePower(member: GuildMember): Promise<string[]> {
  const removed = member.roles.cache.filter(
    (role) => role.id !== member.guild.id && !role.managed && role.editable && isPowerRole(role)
  );

  if (removed.size > 0) {
    await member.roles.remove([...removed.keys()], "Anti-nuke: too many dangerous actions");
  }

  return [...removed.keys()];
}

async function stopMember(guild: Guild, userId: string): Promise<{ result: string; removedRoleIds: string[] }> {
  try {
    const member = await guild.members.fetch({ user: userId, force: true });

    if (trustedBotIds.includes(userId)) {
      return { result: "Nothing. This is one of your own bots, so please check it now.", removedRoleIds: [] };
    }

    if (member.user.bot) {
      await member.kick("Anti-nuke: too many dangerous actions");
      return { result: "The bot was kicked.", removedRoleIds: [] };
    }

    const removedRoleIds = await removePower(member);
    return {
      result: removedRoleIds.length
        ? `These roles were removed: ${removedRoleIds.map((roleId) => `<@&${roleId}>`).join(" ")}`
        : "Nothing. They have no roles the bot can remove.",
      removedRoleIds
    };
  } catch (error) {
    logger.error("Anti-nuke could not stop a member", { userId, error });
    return { result: "The bot could not stop them. Please act now.", removedRoleIds: [] };
  }
}

async function stopNuke(guild: Guild, userId: string, action: NukeAction, count: number): Promise<void> {
  // Stopping comes first. Saving and the alert must never delay it.
  const { result, removedRoleIds } = await stopMember(guild, userId);
  logger.warn("Anti-nuke was triggered", { userId, action, count, removedRoleIds });

  const saved = removedRoleIds.length
    ? await createAntiNukeCase({ guildId: guild.id, userId, removedRoleIds, createdAt: new Date() }).catch((error: unknown) => {
        logger.error("Could not save the anti-nuke case", { userId, removedRoleIds, error });
        return null;
      })
    : null;
  const container = new ContainerBuilder().addTextDisplayComponents(
    new TextDisplayBuilder().setContent(
      [
        "## Anti-Nuke",
        hrBoardRoleIds.map((roleId) => `<@&${roleId}>`).join(" "),
        `**User:** <@${userId}> (${userId})`,
        `**What they did:** ${nukeLimits[action].label}, ${count} in less than ${nukeWindowMs / 1_000} seconds`,
        `**What the bot did:** ${result}`
      ].join("\n")
    )
  );

  if (saved) {
    container.addActionRowComponents(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId(`${restorePrefix}:${saved.caseNumber}`)
          .setLabel("Give Roles Back")
          .setStyle(ButtonStyle.Secondary)
      )
    );
  }

  const channel = await guild.channels.fetch(securityLogChannelId);

  if (!channel?.isSendable()) {
    throw new Error("The security log channel cannot be used.");
  }

  await channel.send({
    components: [container],
    flags: MessageFlags.IsComponentsV2,
    allowedMentions: { roles: hrBoardRoleIds }
  });
}

/** Counts one dangerous action. Also used for /ban and /kick, because Discord only sees that the bot did those. */
export function trackNukeAction(guild: Guild, userId: string, action: NukeAction): void {
  // Nobody can take roles from the server owner.
  if (guild.id !== env.discordGuildId || userId === guild.ownerId || userId === guild.client.user.id) {
    return;
  }

  const now = Date.now();
  const key = `${userId}:${action}`;
  const times = [...(recentActions.get(key) ?? []).filter((time) => now - time < nukeWindowMs), now];
  recentActions.set(key, times);

  if (times.length < nukeLimits[action].limit || now - (handledAt.get(userId) ?? 0) < nukeWindowMs) {
    return;
  }

  recentActions.delete(key);
  handledAt.set(userId, now);
  void stopNuke(guild, userId, action, times.length).catch((error: unknown) => {
    logger.error("Anti-nuke alert failed", { userId, action, error });
  });
}

export function startAntiNuke(client: Client<true>): void {
  client.on(Events.GuildAuditLogEntryCreate, (entry, guild) => {
    const action = auditActions.get(entry.action);

    if (action && entry.executorId) {
      trackNukeAction(guild, entry.executorId, action);
    }
  });

  setInterval(() => {
    const now = Date.now();

    for (const [key, times] of recentActions) {
      if (now - times.at(-1)! >= nukeWindowMs) {
        recentActions.delete(key);
      }
    }

    for (const [userId, time] of handledAt) {
      if (now - time >= nukeWindowMs) {
        handledAt.delete(userId);
      }
    }
  }, nukeWindowMs);
}

export const antiNukeRestoreHandler: ComponentHandler = {
  customId: restorePrefix,
  match: (customId) => customId.startsWith(`${restorePrefix}:`),
  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    if (!interaction.inGuild() || !interaction.guild) {
      return;
    }

    const { guild, user } = interaction;
    const deny = (description: string) =>
      interaction.editReply(asMessageEditOptions(errorContainer("Anti-Nuke", description)));
    const [issuer, saved] = await Promise.all([
      guild.members.fetch({ user: user.id, force: true }),
      findAntiNukeCase(guild.id, Number(interaction.customId.split(":")[1]))
    ]);

    if (user.id !== guild.ownerId && !hasAnyRole(issuer, foundershipAndAboveRoleIds)) {
      await interaction.editReply(asMessageEditOptions(noPermissionContainer()));
      return;
    }

    if (!saved || saved.restoredBy) {
      await deny(saved ? "The roles have already been given back." : "That case does not exist.");
      return;
    }

    if (saved.userId === user.id) {
      await deny("Someone else must give your roles back.");
      return;
    }

    try {
      const member = await guild.members.fetch({ user: saved.userId, force: true });
      await member.roles.add(
        saved.removedRoleIds.filter((roleId) => guild.roles.cache.has(roleId)),
        `Anti-nuke: roles given back by ${user.tag}`
      );
    } catch (error) {
      logger.error("Could not give roles back after anti-nuke", { userId: saved.userId, error });
      await deny("The roles could not be given back. The member may have left the server.");
      return;
    }

    await markAntiNukeRestored(guild.id, saved.caseNumber, user.id);
    await interaction.editReply(asMessageEditOptions(confirmationContainer(`<@${saved.userId}> has their roles back.`)));
    await interaction.channel
      ?.send(asMessageCreateOptions(confirmationContainer(`<@${user.id}> gave <@${saved.userId}> their roles back.`)))
      .catch((error: unknown) => logger.warn("Could not post that roles were given back", error));
  }
};
