import {
  ContainerBuilder,
  Events,
  MessageFlags,
  SectionBuilder,
  SeparatorBuilder,
  TextDisplayBuilder,
  ThumbnailBuilder,
  escapeMarkdown,
  type Client,
  type GuildMember
} from "discord.js";
import { env } from "../config/env.js";
import { welcomeChannelId } from "../config/staffManagement.js";
import { logger } from "../logger.js";
import { isRaidActive } from "./antiRaid.js";
import { asMessageCreateOptionsWithUserMentions } from "./containers.js";
import { getAllMembers } from "./members.js";

function text(content: string): TextDisplayBuilder {
  return new TextDisplayBuilder().setContent(content);
}

function welcomeContainer(member: GuildMember, memberNumber: number): ContainerBuilder {
  const { guild } = member;
  const lines = [
    `## \u{1F44B} Welcome to ${escapeMarkdown(guild.name)}!`,
    `Hi <@${member.id}>, we are happy to have you here.`
  ];

  if (guild.rulesChannelId) {
    lines.push(`Please read the rules in <#${guild.rulesChannelId}>.`);
  }

  return new ContainerBuilder()
    .addSectionComponents(
      new SectionBuilder()
        .addTextDisplayComponents(text(lines.join("\n")))
        .setThumbnailAccessory(new ThumbnailBuilder().setURL(member.displayAvatarURL({ size: 256 })))
    )
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(text(`-# You are member number ${memberNumber}`));
}

async function sendWelcome(member: GuildMember): Promise<void> {
  const { guild } = member;
  const channel = await guild.channels.fetch(welcomeChannelId);

  if (!channel?.isSendable()) {
    logger.warn("Welcome channel was not found or the bot cannot send messages there", { channelId: welcomeChannelId });
    return;
  }

  // Bots are not counted, same as the member status and "Server Members" in /membercount.
  const memberNumber = (await getAllMembers(guild)).filter(({ user }) => !user.bot).size;

  await channel.send(
    asMessageCreateOptionsWithUserMentions(
      { components: [welcomeContainer(member, memberNumber)], flags: MessageFlags.IsComponentsV2 },
      [member.id]
    )
  );
}

/** Posts a welcome message when a person joins the server. */
export function startWelcomeMessages(client: Client<true>): void {
  client.on(Events.GuildMemberAdd, (member) => {
    // A raid must not fill the chat with welcome messages.
    if (isRaidActive() || member.user.bot || (env.discordGuildId && member.guild.id !== env.discordGuildId)) {
      return;
    }

    void sendWelcome(member).catch((error: unknown) => {
      logger.error("Could not send welcome message", { channelId: welcomeChannelId, userId: member.id, error });
    });
  });
}
