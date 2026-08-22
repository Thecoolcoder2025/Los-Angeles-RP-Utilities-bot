import { ChannelType, MessageFlags, SlashCommandBuilder, type GuildTextBasedChannel } from "discord.js";
import { canUseSayCommand } from "../staff/permissions.js";
import { asMessageEditOptions, errorContainer } from "../utils/containers.js";
import type { SlashCommand } from "./types.js";

export const sayCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("say")
    .setDescription("Send a message as the bot. Foundership only.")
    .addStringOption((option) =>
      option
        .setName("message")
        .setDescription("The message the bot should send.")
        .setMinLength(1)
        .setMaxLength(1900)
        .setRequired(true)
    )
    .addChannelOption((option) =>
      option
        .setName("channel")
        .setDescription("Optional channel to send the message in.")
        .addChannelTypes(
          ChannelType.GuildText,
          ChannelType.GuildAnnouncement,
          ChannelType.PublicThread,
          ChannelType.PrivateThread
        )
        .setRequired(false)
    ),
  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    if (!interaction.inGuild() || !interaction.guild) {
      await interaction.editReply(asMessageEditOptions(errorContainer("SAY COMMAND", "This command can only be used in a server.")));
      return;
    }

    const member = await interaction.guild.members.fetch(interaction.user.id);

    if (!canUseSayCommand(member)) {
      await interaction.editReply(asMessageEditOptions(errorContainer("SAY COMMAND", "Only Foundership can use this command.")));
      return;
    }

    const selectedChannel = interaction.options.getChannel("channel");
    const targetChannel = selectedChannel
      ? await interaction.guild.channels.fetch(selectedChannel.id)
      : interaction.channel;

    if (!targetChannel?.isTextBased() || !("send" in targetChannel)) {
      await interaction.editReply(asMessageEditOptions(errorContainer("SAY COMMAND", "The selected channel cannot receive messages.")));
      return;
    }

    await (targetChannel as GuildTextBasedChannel).send({
      content: interaction.options.getString("message", true),
      allowedMentions: {
        parse: [],
        repliedUser: false
      }
    });

    await interaction.editReply("Message sent.");
  }
};
