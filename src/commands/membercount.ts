import {
  ContainerBuilder,
  MessageFlags,
  SeparatorBuilder,
  SlashCommandBuilder,
  TextDisplayBuilder
} from "discord.js";
import { asMessageCreateOptions, asMessageEditOptions, errorContainer } from "../utils/containers.js";
import { getAllMembers } from "../utils/members.js";
import type { SlashCommand } from "./types.js";

function text(content: string): TextDisplayBuilder {
  return new TextDisplayBuilder().setContent(content);
}

function separator(): SeparatorBuilder {
  return new SeparatorBuilder();
}

export const memberCountCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("membercount")
    .setDescription("View the server member count."),
  async execute(interaction) {
    if (!interaction.inGuild() || !interaction.guild) {
      await interaction.reply({
        ...asMessageCreateOptions(errorContainer("Member Count", "This command can only be used in a server.")),
        flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2
      });
      return;
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const members = await getAllMembers(interaction.guild);

    const humanMembers = members.filter((member) => !member.user.bot);
    const botMembers = members.filter((member) => member.user.bot);

    const container = new ContainerBuilder()
      .addTextDisplayComponents(text("## Member Count"))
      .addSeparatorComponents(separator())
      .addTextDisplayComponents(
        text(
          [
            `**Server Members:** ${humanMembers.size}`,
            `**Bots:** ${botMembers.size}`,
            `**Total Accounts:** ${members.size}`
          ].join("\n")
        )
      );

    await interaction.editReply(asMessageEditOptions({ components: [container], flags: MessageFlags.IsComponentsV2 }));
  }
};
