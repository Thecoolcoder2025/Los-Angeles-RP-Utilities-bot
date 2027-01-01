import {
  ApplicationCommandOptionType,
  ContainerBuilder,
  MessageFlags,
  SeparatorBuilder,
  SlashCommandBuilder,
  TextDisplayBuilder
} from "discord.js";
import { erlcCommandPermissionTiers, erlcInGameOnlyCommands } from "../config/staffManagement.js";
import { asMessageCreateOptions, asMessageEditOptions } from "../utils/containers.js";
import { commands } from "./index.js";
import type { SlashCommand } from "./types.js";

type HelpGroup = {
  title: string;
  /** Must match the real checks in staff/permissions.ts. */
  access: string;
  /** Use "erlc info" for a subcommand. */
  commandNames: string[];
  note?: string;
};

// Discord allows 4000 characters of text in one message.
const maxMessageLength = 3800;

function commandList(commandNames: string[]): string {
  return commandNames.map((command) => `\`${command}\``).join(" ");
}

const groups: HelpGroup[] = [
  { title: "General", access: "Everyone", commandNames: ["help", "afk", "membercount", "suggestions", "erlc info"] },
  {
    title: "Moderation",
    access: "Internal Affairs and over, and anyone with Administrator permission",
    commandNames: [
      "warn",
      "unwarn",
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
      "modlookup",
      "automod"
    ]
  },
  {
    title: "Unban and Ban Appeals",
    access: "Board of Executives and over, and anyone with Administrator permission",
    commandNames: ["unban", "appeal-blacklist add", "appeal-blacklist remove", "appeal-blacklist list"],
    note: "-# The same people can answer ban appeals."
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
  { title: "Staff", access: "All staff", commandNames: ["retirement", "loa request", "loa end"] },
  {
    title: "LOA Management",
    access: "Board of Executives and over",
    commandNames: ["loa forcestart", "loa forceend", "loa active"]
  },
  {
    title: "Tickets",
    access: "The support team for that ticket",
    commandNames: ["claim", "unclaim", "move", "useradd", "userdelete", "close-request", "forceclose"]
  },
  { title: "Sessions", access: "Board of Executives and over", commandNames: ["session manage", "session master-info"] },
  {
    title: "ER:LC",
    access: "All staff",
    commandNames: ["erlc players", "erlc player-check", "erlc vehicles", "erlc logs"]
  },
  {
    title: "ER:LC In-Game Commands",
    access: "Depends on the in-game command",
    commandNames: ["erlc run"],
    note: [
      `**Board of Moderation and over:** ${commandList(erlcCommandPermissionTiers.mod)}`,
      `**Board of Administration and over:** ${commandList(erlcCommandPermissionTiers.admin)}`,
      `**Board of Executives and over:** ${commandList(erlcCommandPermissionTiers.coOwner)}`,
      `**Only inside the game, needs in-game Moderator:** ${commandList(erlcInGameOnlyCommands)}`,
      "**Only inside the game, everyone:** `!mod` `!help`"
    ].join("\n")
  },
  {
    title: "Foundership",
    access: "Foundership only",
    commandNames: ["admin-check", "say", "shutdown", "media-posted"],
    note: "-# `/media-posted` also works for the media role."
  }
];

/** The descriptions come from the commands, so the help always matches what Discord shows. */
function commandDescriptions(): Map<string, string> {
  const descriptions = new Map<string, string>();

  for (const command of commands) {
    const data = command.data.toJSON();
    descriptions.set(data.name, data.description);

    for (const option of data.options ?? []) {
      if (option.type === ApplicationCommandOptionType.Subcommand) {
        descriptions.set(`${data.name} ${option.name}`, option.description);
      }
    }
  }

  return descriptions;
}

/** Starts a new message when the next group would not fit. */
function helpPages(): ContainerBuilder[] {
  const descriptions = commandDescriptions();
  const pages: string[][] = [["## Bot Commands\nWhat each command does and who can use it."]];

  for (const group of groups) {
    const section = [
      `### ${group.title}`,
      `**Who can use it:** ${group.access}`,
      ...group.commandNames.map((name) => `\`/${name}\` ${descriptions.get(name) ?? ""}`),
      ...(group.note ? [group.note] : [])
    ].join("\n");
    const page = pages.at(-1)!;

    if (page.join("").length + section.length > maxMessageLength) {
      pages.push([section]);
    } else {
      page.push(section);
    }
  }

  return pages.map((sections) => {
    const container = new ContainerBuilder();

    sections.forEach((section, index) => {
      if (index > 0) {
        container.addSeparatorComponents(new SeparatorBuilder());
      }

      container.addTextDisplayComponents(new TextDisplayBuilder().setContent(section));
    });

    return container;
  });
}

export const helpCommand: SlashCommand = {
  data: new SlashCommandBuilder().setName("help").setDescription("See what each command does and who can use it."),
  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const [firstPage, ...otherPages] = helpPages();
    await interaction.editReply(asMessageEditOptions({ components: [firstPage!], flags: MessageFlags.IsComponentsV2 }));

    for (const page of otherPages) {
      await interaction.followUp({
        ...asMessageCreateOptions({ components: [page], flags: MessageFlags.IsComponentsV2 }),
        flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2
      });
    }
  }
};
