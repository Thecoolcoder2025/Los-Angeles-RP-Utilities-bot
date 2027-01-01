import { ActionRowBuilder, ButtonBuilder, ButtonStyle } from "discord.js";
import { appealServerInviteUrl } from "../config/staffManagement.js";

export const banAppealOpenPrefix = "ban-appeal-open";

/** Shown in the ban DM. A normal button does not work there after a ban, so this opens the appeal server. */
export function appealServerButton(): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setURL(appealServerInviteUrl).setLabel("Appeal Ban").setStyle(ButtonStyle.Link)
  );
}

/** Shown in the appeal server. It has the ID of the server the ban is in. */
export function banAppealButton(guildId: string): ActionRowBuilder<ButtonBuilder> {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`${banAppealOpenPrefix}:${guildId}`)
      .setLabel("Appeal Ban")
      .setStyle(ButtonStyle.Primary)
  );
}
