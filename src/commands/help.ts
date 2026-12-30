import { ContainerBuilder, MessageFlags, SeparatorBuilder, SlashCommandBuilder, TextDisplayBuilder } from "discord.js";
import { asMessageEditOptions } from "../utils/containers.js";
import { commands } from "./index.js";
import type { SlashCommand } from "./types.js";

type HelpGroup = {
  title: string;
  /** Must match the real checks in staff/permissions.ts. */
  access: string;
  commandNames: string[];
  note?: string;
};

const groups: HelpGroup[] = [
  { title: "General", access: "Everyone", commandNames: ["help", "afk", "membercount", "suggestions"] },
  {
    title: "Moderation",
    access: "Internal Affairs and over, and anyone with Administrator permission",
    commandNames: [
      "mute",
      "unmute",
      "deafen",
      "undeafen",
      "fullmute",
      "unfullmute",
      "timeout",
      "untimeout",
      "kick",
      "ban",
      "unban",
      "modlookup"
    ]
  },
  {
    title: "Infractions",
    access: "Internal Affairs and over",
    commandNames: ["infract", "massinfract", "infractions", "infraction-view"]
  },
  {
    title: "Management",
    access: "Management and over",
    commandNames: [
      "infraction-appeal",
      "infraction-revoke",
      "promotion",
      "masspromotion",
      "promotions",
      "promotion-view",
      "activity-check",
      "nick",
      "endafk",
      "ticket-panel"
    ]
  },
  { title: "Staff", access: "All staff", commandNames: ["retirement"] },
  {
    title: "Tickets",
    access: "The support team for that ticket",
    commandNames: ["claim", "unclaim", "move", "useradd", "userdelete", "close-request", "forceclose"]
  },
  {
    title: "Sessions and ER:LC",
    access: "Board of Executives and over",
    commandNames: ["session", "erlc"],
    note: "`/erlc run` also works for Moderation and Administration, but only with the in-game commands for their rank."
  },
  {
    title: "Foundership",
    access: "Foundership only",
    commandNames: ["admin-check", "say", "shutdown", "media-posted"],
    note: "`/media-posted` also works for the media role."
  }
];

/** The descriptions come from the commands, so the help always matches what Discord shows. */
function helpContainer(): ContainerBuilder {
  const descriptions = new Map(commands.map(({ data }) => [data.name, data.description]));
  const container = new ContainerBuilder().addTextDisplayComponents(
    new TextDisplayBuilder().setContent("## Bot Commands\nWhat each command does and who can use it.")
  );

  for (const group of groups) {
    const lines = [
      `### ${group.title}`,
      `**Who can use it:** ${group.access}`,
      ...group.commandNames.map((name) => `\`/${name}\` ${descriptions.get(name) ?? ""}`)
    ];

    if (group.note) {
      lines.push(`-# ${group.note}`);
    }

    container
      .addSeparatorComponents(new SeparatorBuilder())
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(lines.join("\n")));
  }

  return container;
}

export const helpCommand: SlashCommand = {
  data: new SlashCommandBuilder().setName("help").setDescription("See what each command does and who can use it."),
  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    await interaction.editReply(
      asMessageEditOptions({ components: [helpContainer()], flags: MessageFlags.IsComponentsV2 })
    );
  }
};
