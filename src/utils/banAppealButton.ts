import { ActionRowBuilder, ButtonBuilder, ButtonStyle } from "discord.js";

export const banAppealOpenPrefix = "ban-appeal-open";

/** Shown in the ban DM. It has the server ID, because a button in a DM does not know the server. */
export function banAppealButton(guildId: string): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`${banAppealOpenPrefix}:${guildId}`)
      .setLabel("Appeal Ban")
      .setStyle(ButtonStyle.Primary)
  );
}
