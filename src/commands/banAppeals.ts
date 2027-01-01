import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  DiscordAPIError,
  MessageFlags,
  ModalBuilder,
  RESTJSONErrorCodes,
  SeparatorBuilder,
  TextDisplayBuilder,
  TextInputBuilder,
  TextInputStyle,
  escapeMarkdown,
  type Client,
  type Guild,
  type GuildBan,
  type GuildMember
} from "discord.js";
import type { ComponentHandler } from "../components/types.js";
import { env } from "../config/env.js";
import {
  appealServerChannelId,
  banAppealChannelId,
  banAppealWaitMs,
  foundershipAndAboveRoleIds,
  serverInviteUrl
} from "../config/staffManagement.js";
import {
  addToAppealBlacklist,
  createBanAppeal,
  decideBanAppeal,
  deleteBanAppeal,
  findBanAppeal,
  findLatestBanAppeal,
  isAppealBlacklisted,
  reopenBanAppeal,
  setBanAppealMessage,
  type BanAppealDocument
} from "../database/banAppealRepository.js";
import { countModerationCasesByUserId, findLatestCase } from "../database/moderationRepository.js";
import { logger } from "../logger.js";
import type { ModalHandler } from "../modals/types.js";
import { canManageBanAppeals, hasAnyRole } from "../staff/permissions.js";
import { banAppealButton, banAppealOpenPrefix } from "../utils/banAppealButton.js";
import {
  asMessageCreateOptions,
  asMessageEditOptions,
  confirmationContainer,
  errorContainer,
  noPermissionContainer
} from "../utils/containers.js";
import { emojis } from "../utils/emojis.js";
import { toDiscordTimestamp } from "../utils/discordTime.js";
import { recordModerationCase } from "./moderation.js";

const title = "Ban Appeal";
const formPrefix = "ban-appeal-form";
const decisionPrefix = "ban-appeal-decide";
const decisionFormPrefix = "ban-appeal-decision-form";

function text(content: string): TextDisplayBuilder {
  return new TextDisplayBuilder().setContent(content);
}

function textInput(id: string, label: string, minLength: number, maxLength: number) {
  return new ActionRowBuilder<TextInputBuilder>().addComponents(
    new TextInputBuilder()
      .setCustomId(id)
      .setLabel(label)
      .setStyle(TextInputStyle.Paragraph)
      .setMinLength(minLength)
      .setMaxLength(maxLength)
      .setRequired(true)
  );
}

async function fetchBan(guild: Guild, userId: string): Promise<GuildBan | null> {
  try {
    return await guild.bans.fetch({ user: userId, force: true });
  } catch (error) {
    if (error instanceof DiscordAPIError && error.code === RESTJSONErrorCodes.UnknownBan) {
      return null;
    }

    throw error;
  }
}

type AppealCheck =
  | { message: string }
  | { message: null; guild: Guild; ban: GuildBan; banCase: Awaited<ReturnType<typeof findLatestCase>> };

/** The message is shown instead of the form when the user cannot appeal now. It is also how they see the answer. */
async function checkAppeal(client: Client, guildId: string | undefined, userId: string): Promise<AppealCheck> {
  const guild = guildId ? client.guilds.cache.get(guildId) : undefined;

  if (!guild) {
    return { message: "The server could not be found." };
  }

  const [ban, blacklisted, appeal, banCase] = await Promise.all([
    fetchBan(guild, userId),
    isAppealBlacklisted(guild.id, userId),
    findLatestBanAppeal(guild.id, userId),
    findLatestCase(guild.id, userId, "ban")
  ]);

  if (!ban) {
    return {
      message:
        appeal?.status === "Accepted"
          ? `Your ban appeal was accepted. You can join again: ${serverInviteUrl}\n**Reason:** ${appeal.decisionReason}`
          : `You are not banned. You can join here: ${serverInviteUrl}`
    };
  }

  if (blacklisted) {
    return { message: "You cannot appeal this ban." };
  }

  if (appeal?.status === "Pending") {
    return { message: "Your ban appeal has not been answered yet. You will get a DM when it has." };
  }

  // A denied appeal for an older ban does not stop them from appealing a new one.
  if (appeal?.status === "Denied" && appeal.decidedAt && appeal.banCaseNumber === (banCase?.caseNumber ?? null)) {
    const nextAppeal = new Date(appeal.decidedAt.getTime() + banAppealWaitMs);

    if (nextAppeal > new Date()) {
      return {
        message: `Your ban appeal was denied. You can appeal again ${toDiscordTimestamp(nextAppeal, "R")}.\n**Reason:** ${appeal.decisionReason}`
      };
    }
  }

  return { message: null, guild, ban, banCase };
}

function appealPayload(appeal: BanAppealDocument, caseCount: number) {
  const container = new ContainerBuilder()
    .addTextDisplayComponents(text(`## Ban Appeal #${appeal.appealNumber}`))
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(
      text(
        [
          `**User:** <@${appeal.userId}> (${appeal.userId})`,
          `**Ban Case:** ${appeal.banCaseNumber === null ? "Not found" : `#${appeal.banCaseNumber}`}`,
          `**Ban Reason:** ${appeal.banReason}`,
          ...(appeal.bannedBy ? [`**Banned By:** <@${appeal.bannedBy}>`] : []),
          `**Cases:** ${caseCount}, see \`/modlookup\``,
          `**Status:** ${appeal.status}${appeal.blacklisted ? " and blacklisted" : ""}`
        ].join("\n")
      )
    )
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(
      text(`**Why were you banned?**\n${appeal.whyBanned}\n\n**Why should we unban you?**\n${appeal.whyUnban}`)
    )
    .addSeparatorComponents(new SeparatorBuilder());

  if (appeal.decidedBy) {
    container.addTextDisplayComponents(
      text(`**${appeal.status} By:** <@${appeal.decidedBy}>\n**Reason:** ${appeal.decisionReason}`)
    );
  } else {
    container.addActionRowComponents(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId(`${decisionPrefix}:accept:${appeal.appealNumber}`)
          .setLabel("Accept")
          .setStyle(ButtonStyle.Success),
        new ButtonBuilder()
          .setCustomId(`${decisionPrefix}:deny:${appeal.appealNumber}`)
          .setLabel("Deny")
          .setStyle(ButtonStyle.Danger),
        new ButtonBuilder()
          .setCustomId(`${decisionPrefix}:blacklist:${appeal.appealNumber}`)
          .setLabel("Blacklist")
          .setStyle(ButtonStyle.Secondary)
      )
    );
  }

  return { components: [container], flags: MessageFlags.IsComponentsV2 as const };
}

/** Posts the message with the button in the appeal server, if it is not there already. */
export async function ensureAppealPanel(client: Client<true>): Promise<void> {
  const guild = env.discordGuildId ? client.guilds.cache.get(env.discordGuildId) : undefined;
  const channel = await client.channels.fetch(appealServerChannelId);

  if (!guild || !channel?.isSendable()) {
    throw new Error("The server or the appeal channel could not be found.");
  }

  const button = banAppealButton(guild.id);
  const messages = await channel.messages.fetch({ limit: 50 });

  // The button is inside a container, so the whole message is searched for its ID.
  if (
    messages.some(
      ({ author, components }) =>
        author.id === client.user.id && JSON.stringify(components).includes(`${banAppealOpenPrefix}:${guild.id}`)
    )
  ) {
    return;
  }

  const container = new ContainerBuilder()
    .addTextDisplayComponents(
      text(
        [
          "## Ban Appeals",
          `Were you banned from **${escapeMarkdown(guild.name)}**? Press the button and fill in the form.`,
          "",
          "You will get the answer in a DM, so keep your DMs open. You can also press the button again to see it.",
          `If your appeal is denied, you must wait ${banAppealWaitMs / 86_400_000} days before you can appeal again.`
        ].join("\n")
      )
    )
    .addSeparatorComponents(new SeparatorBuilder())
    .addActionRowComponents(button);

  await channel.send(asMessageCreateOptions({ components: [container], flags: MessageFlags.IsComponentsV2 }));
  logger.info("Ban appeal button posted", { channelId: channel.id });
}

/** The answer does not stop anything if it cannot be delivered, because the button shows it too. */
async function sendDecisionDm(guild: Guild, appeal: BanAppealDocument): Promise<boolean> {
  const accepted = appeal.status === "Accepted";

  try {
    const user = await guild.client.users.fetch(appeal.userId);
    await user.send({
      content: [
        `${emojis.banned} Your ban appeal in **${escapeMarkdown(guild.name)}** was ${accepted ? "accepted" : "denied"}.`,
        `**Reason:** ${appeal.decisionReason}`,
        accepted
          ? `You can join again: ${serverInviteUrl}`
          : appeal.blacklisted
            ? "You cannot appeal again."
            : `You can appeal again ${toDiscordTimestamp(new Date(Date.now() + banAppealWaitMs), "R")}.`
      ].join("\n"),
      allowedMentions: { parse: [] }
    });
    return true;
  } catch (error) {
    logger.warn("Ban appeal DM could not be sent", { userId: appeal.userId, error });
    return false;
  }
}

/** The button in the appeal server. */
export const banAppealOpenHandler: ComponentHandler = {
  customId: banAppealOpenPrefix,
  match: (customId) => customId.startsWith(`${banAppealOpenPrefix}:`),
  async execute(interaction) {
    const guildId = interaction.customId.split(":")[1];
    const check = await checkAppeal(interaction.client, guildId, interaction.user.id);

    if (check.message !== null) {
      await interaction.reply({
        content: check.message,
        allowedMentions: { parse: [] },
        ...(interaction.inGuild() ? { flags: MessageFlags.Ephemeral as const } : {})
      });
      return;
    }

    await interaction.showModal(
      new ModalBuilder()
        .setCustomId(`${formPrefix}:${guildId}`)
        .setTitle(title)
        .addComponents(
          textInput("why_banned", "Why were you banned?", 10, 800),
          textInput("why_unban", "Why should we unban you?", 20, 1_000)
        )
    );
  }
};

export const banAppealFormHandler: ModalHandler = {
  customId: formPrefix,
  match: (customId) => customId.startsWith(`${formPrefix}:`),
  async execute(interaction) {
    await interaction.deferReply(interaction.inGuild() ? { flags: MessageFlags.Ephemeral } : {});
    const reply = (content: string) => interaction.editReply({ content, allowedMentions: { parse: [] } });
    const check = await checkAppeal(interaction.client, interaction.customId.split(":")[1], interaction.user.id);

    if (check.message !== null) {
      await reply(check.message);
      return;
    }

    const { guild, ban, banCase } = check;
    const channel = await guild.channels.fetch(banAppealChannelId);

    if (!channel?.isSendable()) {
      throw new Error("The ban appeal channel cannot be used.");
    }

    const caseCount = await countModerationCasesByUserId(guild.id, interaction.user.id);
    const appeal = await createBanAppeal({
      guildId: guild.id,
      userId: interaction.user.id,
      banCaseNumber: banCase?.caseNumber ?? null,
      banReason: banCase?.reason ?? ban.reason ?? "Not provided",
      bannedBy: banCase?.moderatorId ?? null,
      whyBanned: interaction.fields.getTextInputValue("why_banned").trim(),
      whyUnban: interaction.fields.getTextInputValue("why_unban").trim(),
      createdAt: new Date()
    });

    if (!appeal) {
      await reply("You already have an open ban appeal.");
      return;
    }

    try {
      const message = await channel.send(asMessageCreateOptions(appealPayload(appeal, caseCount)));
      await setBanAppealMessage(appeal.appealNumber, message.id);
    } catch (error) {
      // Nobody can see the appeal, so the user must be able to send it again.
      await deleteBanAppeal(appeal.appealNumber);
      throw error;
    }

    await reply("Your ban appeal has been sent. You will get a DM with the answer. You can also press **Appeal Ban** again to see it.");
  }
};

/** Returns why this person may not answer the appeal, or null when they may. */
function decisionProblem(member: GuildMember, appeal: BanAppealDocument | null) {
  if (!canManageBanAppeals(member)) {
    return noPermissionContainer();
  }

  if (!appeal) {
    return errorContainer(title, "That ban appeal does not exist.");
  }

  if (appeal.status !== "Pending") {
    return errorContainer(title, "That ban appeal has already been answered.");
  }

  if (appeal.bannedBy === member.id && !hasAnyRole(member, foundershipAndAboveRoleIds)) {
    return errorContainer(title, "You issued this ban, so someone else must answer the appeal.");
  }

  return null;
}

export const banAppealDecisionHandler: ComponentHandler = {
  customId: decisionPrefix,
  match: (customId) => customId.startsWith(`${decisionPrefix}:`),
  async execute(interaction) {
    if (!interaction.inGuild() || !interaction.guild) {
      return;
    }

    const [, decision, appealNumber] = interaction.customId.split(":");
    const [member, appeal] = await Promise.all([
      interaction.guild.members.fetch(interaction.user.id),
      findBanAppeal(interaction.guild.id, Number(appealNumber))
    ]);
    const problem = decisionProblem(member, appeal);

    if (problem) {
      await interaction.reply({
        ...asMessageCreateOptions(problem),
        flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2
      });
      return;
    }

    await interaction.showModal(
      new ModalBuilder()
        .setCustomId(`${decisionFormPrefix}:${decision}:${appealNumber}`)
        .setTitle(
          decision === "accept" ? "Accept Ban Appeal" : decision === "blacklist" ? "Deny and Blacklist" : "Deny Ban Appeal"
        )
        .addComponents(textInput("reason", "Reason (the user can see it)", 3, 300))
    );
  }
};

export const banAppealDecisionFormHandler: ModalHandler = {
  customId: decisionFormPrefix,
  match: (customId) => customId.startsWith(`${decisionFormPrefix}:`),
  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    if (!interaction.inGuild() || !interaction.guild) {
      return;
    }

    const { guild, user } = interaction;
    const [, decision, number] = interaction.customId.split(":");
    const appealNumber = Number(number);
    const accepted = decision === "accept";
    const blacklisted = decision === "blacklist";
    const problem = decisionProblem(await guild.members.fetch(user.id), await findBanAppeal(guild.id, appealNumber));

    if (problem) {
      await interaction.editReply(asMessageEditOptions(problem));
      return;
    }

    const reason = interaction.fields.getTextInputValue("reason").trim();
    const appeal = await decideBanAppeal(appealNumber, {
      status: accepted ? "Accepted" : "Denied",
      decidedBy: user.id,
      decisionReason: reason,
      decidedAt: new Date(),
      blacklisted
    });

    if (!appeal) {
      await interaction.editReply(asMessageEditOptions(errorContainer(title, "That ban appeal has already been answered.")));
      return;
    }

    if (accepted) {
      try {
        // They may already be unbanned by hand.
        if (await fetchBan(guild, appeal.userId)) {
          await guild.bans.remove(appeal.userId, `Ban appeal #${appealNumber} accepted (by ${user.tag})`);
        }
      } catch (error) {
        await reopenBanAppeal(appealNumber);
        logger.error("Could not unban after an accepted appeal", { appealNumber, error });
        await interaction.editReply(asMessageEditOptions(errorContainer(title, "The user could not be unbanned. Try again.")));
        return;
      }
    }

    if (blacklisted) {
      try {
        // They may already be blacklisted with /appeal-blacklist.
        await addToAppealBlacklist({
          guildId: guild.id,
          userId: appeal.userId,
          reason,
          addedBy: user.id,
          createdAt: new Date()
        });
      } catch (error) {
        await reopenBanAppeal(appealNumber);
        logger.error("Could not blacklist after a ban appeal", { appealNumber, error });
        await interaction.editReply(asMessageEditOptions(errorContainer(title, "The user could not be blacklisted. Try again.")));
        return;
      }
    }

    const result = accepted
      ? "was accepted and they are unbanned"
      : blacklisted
        ? "was denied and they can no longer appeal"
        : "was denied";
    await interaction.editReply(
      asMessageEditOptions(confirmationContainer(`<@${appeal.userId}>'s appeal ${result}.`))
    );
    const dmSent = await sendDecisionDm(guild, appeal);
    await recordModerationCase(guild, {
      guildId: guild.id,
      action: accepted ? "unban" : blacklisted ? "appealblacklist" : "banappealdenied",
      userId: appeal.userId,
      moderatorId: user.id,
      reason: `${reason} (ban appeal #${appealNumber})`,
      durationMs: null,
      dmSent,
      createdAt: new Date()
    });

    try {
      const caseCount = await countModerationCasesByUserId(guild.id, appeal.userId);
      await interaction.message?.edit(asMessageEditOptions(appealPayload(appeal, caseCount)));
    } catch (error) {
      logger.warn("Could not update the ban appeal message", { appealNumber, error });
    }
  }
};
