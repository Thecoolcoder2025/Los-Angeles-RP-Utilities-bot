import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  Events,
  MessageFlags,
  TextDisplayBuilder,
  type Client,
  type Guild,
  type GuildMember
} from "discord.js";
import { moderateAutomatically } from "../commands/moderation.js";
import type { ComponentHandler } from "../components/types.js";
import { env } from "../config/env.js";
import {
  hrBoardRoleIds,
  raidInvitePauseMs,
  raidJoinCount,
  raidJoinWindowMs,
  raidMinAccountAgeMs,
  raidModeMs,
  securityLogChannelId
} from "../config/staffManagement.js";
import { logger } from "../logger.js";
import { canUseModeration } from "../staff/permissions.js";
import { asMessageEditOptions, confirmationContainer, noPermissionContainer } from "./containers.js";

const endRaidId = "anti-raid-end";

let recentJoins: { member: GuildMember; time: number }[] = [];
let raidUntil = 0;

export function isRaidActive(): boolean {
  return Date.now() < raidUntil;
}

/** Discord's own pause. It ends by itself, also when the bot is off. */
async function pauseInvites(guild: Guild, until: Date | null): Promise<void> {
  await guild.setIncidentActions({
    invitesDisabledUntil: until,
    dmsDisabledUntil: guild.incidentsData?.dmsDisabledUntil ?? null
  });
}

/** Older accounts stay, because they can be real people who joined at a bad time. */
async function kickNewAccount(member: GuildMember): Promise<boolean> {
  if (Date.now() - member.user.createdTimestamp >= raidMinAccountAgeMs) {
    return false;
  }

  try {
    await moderateAutomatically(member, "kick", "Raid protection: your Discord account is too new.");
    return true;
  } catch (error) {
    logger.error("Could not kick a new account in a raid", { userId: member.id, error });
    return false;
  }
}

async function startRaidMode(guild: Guild, joined: GuildMember[]): Promise<void> {
  logger.warn("Raid mode started", { joined: joined.length });
  const paused = await pauseInvites(guild, new Date(Date.now() + raidInvitePauseMs)).then(
    () => true,
    (error: unknown) => {
      logger.error("Could not pause invites", error);
      return false;
    }
  );

  // Staff are told before the kicks, because those take some time.
  const channel = await guild.channels.fetch(securityLogChannelId);
  const container = new ContainerBuilder()
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        [
          "## Anti-Raid",
          hrBoardRoleIds.map((roleId) => `<@&${roleId}>`).join(" "),
          `**What happened:** ${joined.length} people joined in less than ${raidJoinWindowMs / 1_000} seconds`,
          `**Invites:** ${paused ? `Paused for ${raidInvitePauseMs / 60_000} minutes` : "Could not be paused. Please do it in Server Settings."}`,
          `**New accounts:** Accounts less than ${raidMinAccountAgeMs / 86_400_000} days old are kicked for the next ${raidModeMs / 60_000} minutes`,
          `**Joined:** ${joined.map(({ id }) => `<@${id}>`).join(" ")}`
        ].join("\n")
      )
    )
    .addActionRowComponents(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId(endRaidId).setLabel("End Raid Mode").setStyle(ButtonStyle.Secondary)
      )
    );

  if (channel?.isSendable()) {
    await channel
      .send({
        components: [container],
        flags: MessageFlags.IsComponentsV2,
        allowedMentions: { roles: hrBoardRoleIds }
      })
      .catch((error: unknown) => logger.error("Could not send the raid alert", error));
  }

  for (const member of joined) {
    // Someone may have ended raid mode while this was running.
    if (isRaidActive()) {
      await kickNewAccount(member);
    }
  }
}

export function startAntiRaid(client: Client<true>): void {
  client.on(Events.GuildMemberAdd, (member) => {
    if (member.user.bot || member.guild.id !== env.discordGuildId) {
      return;
    }

    if (isRaidActive()) {
      void kickNewAccount(member);
      return;
    }

    const now = Date.now();
    recentJoins = [...recentJoins.filter(({ time }) => now - time < raidJoinWindowMs), { member, time: now }];

    if (recentJoins.length < raidJoinCount) {
      return;
    }

    const joined = recentJoins.map((entry) => entry.member);
    recentJoins = [];
    raidUntil = now + raidModeMs;
    void startRaidMode(member.guild, joined).catch((error: unknown) => {
      logger.error("Raid mode failed", error);
    });
  });
}

export const antiRaidEndHandler: ComponentHandler = {
  customId: endRaidId,
  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    if (!interaction.inGuild() || !interaction.guild) {
      return;
    }

    if (!canUseModeration(await interaction.guild.members.fetch(interaction.user.id))) {
      await interaction.editReply(asMessageEditOptions(noPermissionContainer()));
      return;
    }

    raidUntil = 0;
    await pauseInvites(interaction.guild, null);
    await interaction.editReply(asMessageEditOptions(confirmationContainer("Raid mode has ended and invites work again.")));
  }
};
