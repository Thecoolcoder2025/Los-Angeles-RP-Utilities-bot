import { MessageFlags, SlashCommandBuilder } from "discord.js";
import {
  mediaPostedChannelId,
  mediaPostedCcRoleId
} from "../config/staffManagement.js";
import { canUseMediaPosted } from "../staff/permissions.js";
import { asMessageEditOptions, errorContainer, successContainer } from "../utils/containers.js";
import type { SlashCommand } from "./types.js";

export const mediaPostedCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("media-posted")
    .setDescription("Post a media notification.")
    .addAttachmentOption((option) =>
      option
        .setName("media")
        .setDescription("Upload the media file.")
        .setRequired(true)
    ),
  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    if (!interaction.inGuild() || !interaction.guild) {
      await interaction.editReply(asMessageEditOptions(errorContainer("Media Posted", "This command can only be used in a server.")));
      return;
    }

    const member = await interaction.guild.members.fetch(interaction.user.id);

    if (!canUseMediaPosted(member)) {
      await interaction.editReply(asMessageEditOptions(errorContainer("Media Posted", "You do not have permission to use this command.")));
      return;
    }

    const channel = await interaction.guild.channels.fetch(mediaPostedChannelId).catch(() => null);

    if (!channel?.isTextBased() || !("send" in channel)) {
      await interaction.editReply(asMessageEditOptions(errorContainer("Media Posted", "The configured media channel could not be found.")));
      return;
    }

    const uploadedMedia = interaction.options.getAttachment("media", true);

    await channel.send({
      content: `<@${interaction.user.id}> <@&${mediaPostedCcRoleId}>`,
      allowedMentions: {
        parse: [],
        users: [interaction.user.id],
        roles: [mediaPostedCcRoleId],
        repliedUser: false
      }
    });

    await channel.send({
      files: [
        {
          attachment: uploadedMedia.url,
          name: uploadedMedia.name
        }
      ]
    });

    await interaction.editReply(
      asMessageEditOptions(successContainer("Media Posted", `Media notification posted in <#${mediaPostedChannelId}>.`))
    );
  }
};
