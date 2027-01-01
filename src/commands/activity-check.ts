import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  MessageFlags,
  SeparatorBuilder,
  SlashCommandBuilder,
  TextDisplayBuilder,
  type Client,
  type Guild,
  type GuildMember,
  type InteractionReplyOptions,
  type MessageCreateOptions,
  type MessageEditOptions
} from "discord.js";
import type { ComponentHandler } from "../components/types.js";
import { env } from "../config/env.js";
import { chainOfCommand, activityCheckLoaRoleId } from "../config/staffManagement.js";
import {
  addActivityCheckResponse,
  createActivityCheck,
  endActivityCheck,
  findActivityChecksWithPendingInfractions,
  findOpenActivityChecks,
  findActivityCheckByCaseNumber,
  setActivityCheckMessageId,
  type ActivityCheckDocument
} from "../database/activityCheckRepository.js";
import { logger } from "../logger.js";
import { infractInactiveStaff } from "../staff/activityCheckInfractions.js";
import { canUseActivityCheck } from "../staff/permissions.js";
import { activityCheckBannerUrl, footerBannerUrl } from "../utils/banners.js";
import {
  asMessageCreateOptions,
  asMessageEditOptions,
  errorContainer,
  noPermissionContainer,
  successContainer
} from "../utils/containers.js";
import { toDiscordTimestamp } from "../utils/discordTime.js";
import { getAllMembers } from "../utils/members.js";
import type { SlashCommand } from "./types.js";

const respondPrefix = "activity-check-respond";
const detailsPrefix = "activity-check-details";
const maxTimeoutMs = 2_147_483_647;
const durationUnits = {
  m: 60_000,
  h: 3_600_000,
  d: 86_400_000,
  w: 604_800_000
} as const;

function text(content: string): TextDisplayBuilder {
  return new TextDisplayBuilder().setContent(content);
}

function separator(): SeparatorBuilder {
  return new SeparatorBuilder();
}

function banner(): MediaGalleryBuilder {
  return new MediaGalleryBuilder().addItems(
    new MediaGalleryItemBuilder().setURL(activityCheckBannerUrl).setDescription("Activity check banner")
  );
}

function footerBanner(): MediaGalleryBuilder {
  return new MediaGalleryBuilder().addItems(
    new MediaGalleryItemBuilder().setURL(footerBannerUrl).setDescription("Footer banner")
  );
}

function parseCaseNumber(customId: string): number | null {
  const [, caseValue] = customId.split(":");
  const caseNumber = Number(caseValue);
  return Number.isInteger(caseNumber) && caseNumber > 0 ? caseNumber : null;
}

function parseDurationMs(value: string): number | null {
  const match = value.trim().toLowerCase().match(/^(\d+)\s*([mhdw])$/);

  if (!match) {
    return null;
  }

  const amount = Number(match[1]);
  const unit = match[2] as keyof typeof durationUnits;
  const durationMs = amount * durationUnits[unit];
  const maxDurationMs = 4 * durationUnits.w;

  if (!Number.isInteger(amount) || amount < 1 || durationMs > maxDurationMs) {
    return null;
  }

  return durationMs;
}

function mentionList(userIds: string[]): string {
  return userIds.length ? userIds.map((userId) => `<@${userId}>`).join("\n") : "None";
}

function uniqueSorted(values: string[]): string[] {
  return [...new Set(values)].sort((left, right) => left.localeCompare(right));
}

function splitActivity(check: ActivityCheckDocument): {
  responded: string[];
  didntRespond: string[];
  loaResponded: string[];
  onLoa: string[];
} {
  const loaUserIds = new Set(check.loaUserIds);
  const respondedUserIds = new Set(check.respondedUserIds);

  return {
    responded: check.respondedUserIds.filter((userId) => !loaUserIds.has(userId)),
    didntRespond: check.staffUserIds.filter((userId) => !loaUserIds.has(userId) && !respondedUserIds.has(userId)),
    loaResponded: check.respondedUserIds.filter((userId) => loaUserIds.has(userId)),
    onLoa: check.loaUserIds.filter((userId) => !respondedUserIds.has(userId))
  };
}

function activityCheckPayload(check: ActivityCheckDocument): MessageCreateOptions {
  const groups = splitActivity(check);
  const isEnded = Boolean(check.endedAt);
  const container = new ContainerBuilder()
    .addMediaGalleryComponents(banner())
    .addTextDisplayComponents(
      text(
        [
          "## Staff Activity Check",
          `**Check #${check.caseNumber}**`,
          `**Started By:** <@${check.createdBy}>`,
          `**Started At:** ${toDiscordTimestamp(check.createdAt)}`,
          `**Ends At:** ${toDiscordTimestamp(check.endsAt)}`,
          `**Status:** ${isEnded ? "Ended" : "Open"}`,
          "",
          isEnded ? "Activity check ended." : "Staff response tracking overview."
        ].join("\n")
      )
    )
    .addSeparatorComponents(separator())
    .addTextDisplayComponents(
      text(
        [
          "### Summary",
          `**Responded:** ${groups.responded.length}`,
          `**Didn't Respond:** ${groups.didntRespond.length}`,
          `**LOA Responded:** ${groups.loaResponded.length}`,
          `**On LOA:** ${groups.onLoa.length}`
        ].join("\n")
      )
    )
    .addSeparatorComponents(separator())
    .addMediaGalleryComponents(footerBanner())
    .addSeparatorComponents(separator())
    .addActionRowComponents(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId(`${respondPrefix}:${check.caseNumber}`)
          .setLabel("Respond")
          .setStyle(ButtonStyle.Success)
          .setDisabled(isEnded),
        new ButtonBuilder()
          .setCustomId(`${detailsPrefix}:${check.caseNumber}`)
          .setLabel("View Details")
          .setStyle(ButtonStyle.Primary)
      )
    );

  return {
    components: [container],
    flags: MessageFlags.IsComponentsV2,
    allowedMentions: {
      parse: [],
      repliedUser: false
    }
  };
}

function activityCheckEditPayload(check: ActivityCheckDocument): MessageEditOptions {
  return activityCheckPayload(check) as MessageEditOptions;
}

function detailsPayload(check: ActivityCheckDocument): InteractionReplyOptions {
  const groups = splitActivity(check);
  const container = new ContainerBuilder()
    .addMediaGalleryComponents(banner())
    .addSeparatorComponents(separator())
    .addTextDisplayComponents(
      text(
        [
          "# Activity Check Details",
          `### Check #${check.caseNumber}`,
          "",
          `**Started By:** <@${check.createdBy}>`,
          `**Started At:** ${toDiscordTimestamp(check.createdAt)}`,
          `**Ends At:** ${toDiscordTimestamp(check.endsAt)}`,
          `**Status:** ${check.endedAt ? "Ended" : "Open"}`
        ].join("\n")
      )
    )
    .addSeparatorComponents(separator())
    .addTextDisplayComponents(text(`## Responded\n${mentionList(groups.responded)}`))
    .addSeparatorComponents(separator())
    .addTextDisplayComponents(text(`## Didn't Respond\n${mentionList(groups.didntRespond)}`))
    .addSeparatorComponents(separator())
    .addTextDisplayComponents(text(`## LOA Responded\n${mentionList(groups.loaResponded)}`))
    .addSeparatorComponents(separator())
    .addTextDisplayComponents(text(`## On LOA\n${mentionList(groups.onLoa)}`))
    .addSeparatorComponents(separator())
    .addMediaGalleryComponents(footerBanner());

  return {
    components: [container],
    flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2,
    allowedMentions: {
      parse: [],
      repliedUser: false
    }
  } as InteractionReplyOptions;
}

async function collectStaffSnapshot(guild: Guild): Promise<{
  staffUserIds: string[];
  loaUserIds: string[];
}> {
  const staffRoleIds = new Set(chainOfCommand.map((rank) => rank.roleId).filter(Boolean));
  const members = await getAllMembers(guild);
  const staffMembers = members.filter(
    (member) => !member.user.bot && member.roles.cache.some((role) => staffRoleIds.has(role.id))
  );
  const staffUserIds = uniqueSorted(staffMembers.map((member) => member.id));
  const loaUserIds = uniqueSorted(
    staffMembers.filter((member) => member.roles.cache.has(activityCheckLoaRoleId)).map((member) => member.id)
  );

  return { staffUserIds, loaUserIds };
}

async function fetchActivityCheckChannel(guild: Guild) {
  if (!env.activityCheckChannelId) {
    return null;
  }

  const channel = await guild.channels.fetch(env.activityCheckChannelId).catch(() => null);
  return channel?.isTextBased() && "send" in channel ? channel : null;
}

async function editActivityCheckMessage(client: Client, check: ActivityCheckDocument): Promise<void> {
  if (!check.messageId) {
    return;
  }

  const channel = await client.channels.fetch(check.channelId).catch(() => null);

  if (!channel?.isTextBased() || !("messages" in channel)) {
    return;
  }

  const message = await channel.messages.fetch(check.messageId).catch(() => null);
  await message?.edit(activityCheckEditPayload(check));
}

async function closeActivityCheck(client: Client, caseNumber: number): Promise<void> {
  const { check, justEnded } = await endActivityCheck(caseNumber);

  if (!check) {
    return;
  }

  await editActivityCheckMessage(client, check).catch((error: unknown) => {
    logger.error("Could not update ended activity check message", { caseNumber, error });
  });

  if (justEnded) {
    await startInfractions(client, check);
  }
}

async function startInfractions(client: Client, check: ActivityCheckDocument): Promise<void> {
  if (!client.isReady()) {
    return;
  }

  await infractInactiveStaff(client, check).catch((error: unknown) => {
    logger.error("Could not give activity check infractions", { caseNumber: check.caseNumber, error });
  });
}

function scheduleActivityCheckEnd(client: Client, check: ActivityCheckDocument): void {
  const delay = check.endsAt.getTime() - Date.now();

  if (delay <= 0) {
    void closeActivityCheck(client, check.caseNumber);
    return;
  }

  // Node cannot wait longer than about 24 days at once, so long checks wait again until the real end.
  setTimeout(() => {
    scheduleActivityCheckEnd(client, check);
  }, Math.min(delay, maxTimeoutMs));
}

export async function restoreActivityCheckTimers(client: Client): Promise<void> {
  for (const check of await findActivityChecksWithPendingInfractions()) {
    await startInfractions(client, check);
  }

  const checks = await findOpenActivityChecks();

  for (const check of checks) {
    scheduleActivityCheckEnd(client, check);
  }
}

export const activityCheckCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("activity-check")
    .setDescription("Start a staff activity check.")
    .addStringOption((option) =>
      option
        .setName("duration")
        .setDescription("How long it stays open. Example: 30m, 2h, 1d, 1w.")
        .setMinLength(2)
        .setMaxLength(4)
        .setRequired(true)
    ),
  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    if (!interaction.inGuild() || !interaction.guild) {
      await interaction.editReply(asMessageEditOptions(errorContainer("ACTIVITY CHECK", "This command can only be used in a server.")));
      return;
    }

    const member = await interaction.guild.members.fetch(interaction.user.id);

    if (!canUseActivityCheck(member)) {
      await interaction.editReply(
        asMessageEditOptions(noPermissionContainer())
      );
      return;
    }

    const channel = await fetchActivityCheckChannel(interaction.guild);

    if (!channel) {
      await interaction.editReply(asMessageEditOptions(errorContainer("ACTIVITY CHECK", "The configured activity check channel could not be found.")));
      return;
    }

    const snapshot = await collectStaffSnapshot(interaction.guild);

    if (snapshot.staffUserIds.length === 0) {
      await interaction.editReply(asMessageEditOptions(errorContainer("ACTIVITY CHECK", "No staff members with the configured staff roles were found.")));
      return;
    }

    const durationMs = parseDurationMs(interaction.options.getString("duration", true));

    if (!durationMs) {
      await interaction.editReply(
        asMessageEditOptions(errorContainer("Activity Check", "Use a valid duration like `30m`, `2h`, `1d`, or `1w`. The maximum is `4w`."))
      );
      return;
    }

    const check = await createActivityCheck({
      guildId: interaction.guild.id,
      channelId: channel.id,
      createdBy: interaction.user.id,
      endsAt: new Date(Date.now() + durationMs),
      staffUserIds: snapshot.staffUserIds,
      loaUserIds: snapshot.loaUserIds
    });
    const message = await channel.send(activityCheckPayload(check));
    await setActivityCheckMessageId(check.caseNumber, message.id);
    scheduleActivityCheckEnd(interaction.client, {
      ...check,
      messageId: message.id
    });

    await interaction.editReply(
      asMessageEditOptions(successContainer("ACTIVITY CHECK", `Activity check #${check.caseNumber} posted in <#${channel.id}>.`))
    );
  }
};

async function canRespondToCheck(member: GuildMember, check: ActivityCheckDocument): Promise<boolean> {
  return check.staffUserIds.includes(member.id);
}

export const activityCheckRespondHandler: ComponentHandler = {
  customId: respondPrefix,
  match: (customId) => customId.startsWith(`${respondPrefix}:`),
  async execute(interaction) {
    if (!interaction.isButton() || !interaction.inGuild() || !interaction.guild) {
      return;
    }

    const caseNumber = parseCaseNumber(interaction.customId);

    if (!caseNumber) {
      await interaction.reply({
        ...asMessageCreateOptions(errorContainer("ACTIVITY CHECK", "Invalid activity check.")),
        flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2
      });
      return;
    }

    const check = await findActivityCheckByCaseNumber(caseNumber);

    if (!check) {
      await interaction.reply({
        ...asMessageCreateOptions(errorContainer("ACTIVITY CHECK", "That activity check could not be found.")),
        flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2
      });
      return;
    }

    const member = await interaction.guild.members.fetch(interaction.user.id);

    if (check.endedAt || check.endsAt.getTime() <= Date.now()) {
      await closeActivityCheck(interaction.client, check.caseNumber);
      await interaction.reply({
        ...asMessageCreateOptions(errorContainer("Activity Check", "This activity check has ended.")),
        flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2
      });
      return;
    }

    if (!(await canRespondToCheck(member, check))) {
      await interaction.reply({
        ...asMessageCreateOptions(errorContainer("ACTIVITY CHECK", "You are not included in this staff activity check.")),
        flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2
      });
      return;
    }

    const updatedCheck = await addActivityCheckResponse({ caseNumber, userId: interaction.user.id });

    if (!updatedCheck) {
      await interaction.reply({
        ...asMessageCreateOptions(errorContainer("ACTIVITY CHECK", "That activity check could not be updated.")),
        flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2
      });
      return;
    }

    await interaction.update(activityCheckEditPayload(updatedCheck));
  }
};

export const activityCheckDetailsHandler: ComponentHandler = {
  customId: detailsPrefix,
  match: (customId) => customId.startsWith(`${detailsPrefix}:`),
  async execute(interaction) {
    if (!interaction.isButton() || !interaction.inGuild() || !interaction.guild) {
      return;
    }

    const caseNumber = parseCaseNumber(interaction.customId);

    if (!caseNumber) {
      await interaction.reply({
        ...asMessageCreateOptions(errorContainer("ACTIVITY CHECK", "Invalid activity check.")),
        flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2
      });
      return;
    }

    const member = await interaction.guild.members.fetch(interaction.user.id);

    if (!canUseActivityCheck(member)) {
      await interaction.reply({
        ...asMessageCreateOptions(errorContainer("ACTIVITY CHECK", "Only Executives, Directors, and Foundership can view activity check details.")),
        flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2
      });
      return;
    }

    const check = await findActivityCheckByCaseNumber(caseNumber);

    if (!check) {
      await interaction.reply({
        ...asMessageCreateOptions(errorContainer("ACTIVITY CHECK", "That activity check could not be found.")),
        flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2
      });
      return;
    }

    await interaction.reply(detailsPayload(check));
  }
};
