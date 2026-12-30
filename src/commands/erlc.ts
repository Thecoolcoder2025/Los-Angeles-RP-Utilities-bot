import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  MessageFlags,
  SectionBuilder,
  SeparatorBuilder,
  SlashCommandBuilder,
  TextDisplayBuilder,
  ThumbnailBuilder,
  type ChatInputCommandInteraction,
  type Guild
} from "discord.js";
import {
  fetchErlcServer,
  runErlcCommand,
  splitPlayer,
  type ErlcPlayer,
  type ErlcServerInfo,
  type ErlcVehicle
} from "../services/erlcApi.js";
import { erlcCommandPermissionTiers, onDutyRoleId } from "../config/staffManagement.js";
import {
  canViewErlcServer,
  canRunErlcAdminCommand,
  canRunErlcCoOwnerCommand,
  canRunErlcModCommand
} from "../staff/permissions.js";
import type { ComponentHandler } from "../components/types.js";
import { asMessageCreateOptions, asMessageEditOptions, errorContainer, noPermissionContainer } from "../utils/containers.js";
import type { SlashCommand } from "./types.js";

type LogType = "all" | "join" | "kill" | "command" | "modcall" | "emergency";
type ErlcCommandTier = "mod" | "admin" | "coOwner";

function text(content: string): TextDisplayBuilder {
  return new TextDisplayBuilder().setContent(content);
}

function separator(): SeparatorBuilder {
  return new SeparatorBuilder();
}

function truncate(value: string, maxLength = 900): string {
  if (value.length <= maxLength) {
    return value;
  }

  return `${value.slice(0, maxLength - 3)}...`;
}

function payload(container: ContainerBuilder) {
  return {
    components: [container],
    flags: MessageFlags.IsComponentsV2 as MessageFlags.IsComponentsV2,
    allowedMentions: {
      parse: [],
      repliedUser: false
    }
  };
}

function timestamp(value: number | undefined): string {
  return value ? `<t:${value}:f>` : "Unknown";
}

function playerLabel(player: ErlcPlayer): string {
  const parsed = splitPlayer(player.Player);
  return `${parsed.name} (${parsed.id})`;
}

function formatPlayer(player: ErlcPlayer): string {
  const location = player.Location
    ? `${player.Location.StreetName ?? "Unknown street"} ${player.Location.BuildingNumber ?? ""} / Postal ${player.Location.PostalCode ?? "Unknown"}`
    : "Unknown";

  return [
    `**Player:** ${playerLabel(player)}`,
    `**Team:** ${player.Team ?? "Unknown"}`,
    `**Permission:** ${player.Permission ?? "Unknown"}`,
    `**Callsign:** ${player.Callsign ?? "None"}`,
    `**Wanted Stars:** ${player.WantedStars ?? 0}`,
    `**Location:** ${location}`
  ].join("\n");
}

function formatVehicle(vehicle: ErlcVehicle): string {
  return [
    `**Vehicle:** ${vehicle.Name ?? "Unknown"}`,
    `**Owner:** ${vehicle.Owner ?? "Unknown"}`,
    `**Plate:** ${vehicle.Plate ?? "Unknown"}`,
    `**Texture:** ${vehicle.Texture ?? "None"}`,
    `**Color:** ${vehicle.ColorName ?? "Unknown"}${vehicle.ColorHex ? ` (${vehicle.ColorHex})` : ""}`
  ].join("\n");
}

const infoRefreshButtonId = "erlc-info-refresh";

/** The Staff list from the API holds everyone with a staff role, also when they are offline, so players are counted instead. */
function countStaffOnline(players: ErlcPlayer[]): number {
  return players.filter((player) => player.Permission && player.Permission !== "Normal").length;
}

async function countOnDuty(guild: Guild): Promise<number> {
  // The list is normally complete already, because the member status loads it when the bot starts.
  if (guild.members.cache.size < guild.memberCount) {
    await guild.members.fetch();
  }

  return guild.members.cache.filter((member) => member.roles.cache.has(onDutyRoleId)).size;
}

async function infoContainer(guild: Guild | null) {
  const [server, onDuty]: [ErlcServerInfo, number | null] = await Promise.all([
    fetchErlcServer({ Players: true, Queue: true }),
    guild ? countOnDuty(guild) : null
  ]);
  const iconUrl = guild?.iconURL({ size: 256 }) ?? null;
  const players = server.Players ?? [];
  const mainText = [
    `## ${server.Name ?? "ER:LC Server"}`,
    "### General",
    `> **Server Name:** \`${server.Name ?? "Unknown"}\``,
    `> **Join Code:** \`${server.JoinKey ?? "Unknown"}\``,
    "### Players",
    `> **Current Players:** \`${server.CurrentPlayers ?? players.length}/${server.MaxPlayers ?? "Unknown"}\``,
    `> **Queue:** \`${server.Queue?.length ?? 0} players\``,
    `> **Staff Online:** \`${countStaffOnline(players)}\``,
    `> **On Duty:** \`${onDuty ?? "Unknown"}\``
  ].join("\n");
  const container = new ContainerBuilder().setAccentColor(0x57f287);

  if (iconUrl) {
    container.addSectionComponents(
      new SectionBuilder().addTextDisplayComponents(text(mainText)).setThumbnailAccessory(new ThumbnailBuilder().setURL(iconUrl))
    );
  } else {
    container.addTextDisplayComponents(text(mainText));
  }

  const buttons = new ActionRowBuilder<ButtonBuilder>();

  if (server.JoinKey) {
    buttons.addComponents(
      new ButtonBuilder()
        .setLabel("Join Server")
        .setStyle(ButtonStyle.Link)
        .setURL(`https://erlc.gg/join/${encodeURIComponent(server.JoinKey)}`)
    );
  }

  buttons.addComponents(
    new ButtonBuilder().setCustomId(infoRefreshButtonId).setLabel("Refresh").setStyle(ButtonStyle.Secondary)
  );

  return payload(
    container
      .addSeparatorComponents(separator())
      .addTextDisplayComponents(text(`-# Updated <t:${Math.floor(Date.now() / 1000)}:T>`))
      .addActionRowComponents(buttons)
  );
}

export const erlcInfoRefreshHandler: ComponentHandler = {
  customId: infoRefreshButtonId,
  async execute(interaction) {
    await interaction.deferUpdate();

    try {
      await interaction.editReply(asMessageEditOptions(await infoContainer(interaction.guild)));
    } catch (error) {
      // The old information stays visible, and the error is shown below it.
      const message = error instanceof Error ? error.message : "The ER:LC API request failed.";
      await interaction.followUp({
        ...asMessageCreateOptions(errorContainer("ER:LC API", message)),
        flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2
      });
    }
  }
};

function playersContainer(players: ErlcPlayer[]) {
  const grouped = new Map<string, ErlcPlayer[]>();

  for (const player of players) {
    const team = player.Team ?? "Unknown";
    grouped.set(team, [...(grouped.get(team) ?? []), player]);
  }

  const lines = [...grouped.entries()].map(([team, teamPlayers]) =>
    [`### ${team} (${teamPlayers.length})`, teamPlayers.slice(0, 25).map(playerLabel).join("\n")].join("\n")
  );
  const container = new ContainerBuilder()
    .addTextDisplayComponents(text(`## ER:LC Players\n**Total:** ${players.length}`));

  if (lines.length) {
    for (const line of lines.slice(0, 8)) {
      container.addSeparatorComponents(separator()).addTextDisplayComponents(text(truncate(line)));
    }
  } else {
    container.addSeparatorComponents(separator()).addTextDisplayComponents(text("No players found."));
  }

  return payload(container);
}

function playerCheckContainer(player: ErlcPlayer | null, query: string) {
  const container = new ContainerBuilder();

  if (!player) {
    container.addTextDisplayComponents(text(`## Player Check\nNo in-game player matched **${query}**.`));
    return payload(container);
  }

  container.addTextDisplayComponents(text(`## Player Check\n${formatPlayer(player)}`));
  return payload(container);
}

function vehiclesContainer(vehicles: ErlcVehicle[], ownerFilter: string | null) {
  const filtered = ownerFilter
    ? vehicles.filter((vehicle) => vehicle.Owner?.toLowerCase().includes(ownerFilter.toLowerCase()))
    : vehicles;
  const container = new ContainerBuilder()
    .addTextDisplayComponents(
      text(`## ER:LC Vehicles\n**Showing:** ${filtered.length}/${vehicles.length}${ownerFilter ? `\n**Owner Filter:** ${ownerFilter}` : ""}`)
    );

  for (const vehicle of filtered.slice(0, 10)) {
    container.addSeparatorComponents(separator()).addTextDisplayComponents(text(formatVehicle(vehicle)));
  }

  if (filtered.length === 0) {
    container.addSeparatorComponents(separator()).addTextDisplayComponents(text("No vehicles found."));
  }

  return payload(container);
}

function logsContainer(server: ErlcServerInfo, type: LogType) {
  const sections: string[] = [];

  if (type === "all" || type === "join") {
    const lines = (server.JoinLogs ?? [])
      .slice(0, 8)
      .map((log) => `${log.Join ? "Joined" : "Left"} - ${log.Player ?? "Unknown"} - ${timestamp(log.Timestamp)}`);
    sections.push(["### Join Logs", lines.join("\n") || "None"].join("\n"));
  }

  if (type === "all" || type === "kill") {
    const lines = (server.KillLogs ?? [])
      .slice(0, 8)
      .map((log) => `${log.Killer ?? "Unknown"} killed ${log.Killed ?? "Unknown"} - ${timestamp(log.Timestamp)}`);
    sections.push(["### Kill Logs", lines.join("\n") || "None"].join("\n"));
  }

  if (type === "all" || type === "command") {
    const lines = (server.CommandLogs ?? [])
      .slice(0, 8)
      .map((log) => `${log.Player ?? "Unknown"} ran \`${log.Command ?? "Unknown"}\` - ${timestamp(log.Timestamp)}`);
    sections.push(["### Command Logs", lines.join("\n") || "None"].join("\n"));
  }

  if (type === "all" || type === "modcall") {
    const lines = (server.ModCalls ?? [])
      .slice(0, 8)
      .map((log) => `${log.Caller ?? "Unknown"} -> ${log.Moderator ?? "Unclaimed"} - ${timestamp(log.Timestamp)}`);
    sections.push(["### Mod Call Logs", lines.join("\n") || "None"].join("\n"));
  }

  if (type === "all" || type === "emergency") {
    const lines = (server.EmergencyCalls ?? [])
      .slice(0, 8)
      .map((call) => `#${call.CallNumber ?? "?"} ${call.Team ?? "Unknown"} - ${call.Description ?? "No description"} - ${timestamp(call.StartedAt)}`);
    sections.push(["### Emergency Calls", lines.join("\n") || "None"].join("\n"));
  }

  const container = new ContainerBuilder().addTextDisplayComponents(text("## ER:LC Logs"));

  for (const section of sections) {
    container.addSeparatorComponents(separator()).addTextDisplayComponents(text(truncate(section)));
  }

  return payload(container);
}

async function requireStaff(interaction: ChatInputCommandInteraction): Promise<boolean> {
  if (!interaction.inGuild() || !interaction.guild) {
    await interaction.editReply(asMessageEditOptions(errorContainer("ER:LC", "This command can only be used in a server.")));
    return false;
  }

  const member = await interaction.guild.members.fetch(interaction.user.id);

  if (!canViewErlcServer(member)) {
    await interaction.editReply(asMessageEditOptions(noPermissionContainer()));
    return false;
  }

  return true;
}

function commandToken(command: string): string {
  return command.trim().split(/\s+/)[0]?.toLowerCase() ?? "";
}

function erlcCommandTier(command: string): ErlcCommandTier | null {
  const token = commandToken(command);

  if (erlcCommandPermissionTiers.coOwner.includes(token)) {
    return "coOwner";
  }

  if (erlcCommandPermissionTiers.admin.includes(token)) {
    return "admin";
  }

  if (erlcCommandPermissionTiers.mod.includes(token)) {
    return "mod";
  }

  return null;
}

function tierLabel(tier: ErlcCommandTier): string {
  if (tier === "coOwner") {
    return "BoE+ / Co-owner";
  }

  if (tier === "admin") {
    return "BoA+ / Admin";
  }

  return "BoM+ / Mod";
}

async function requireErlcRunPermission(interaction: ChatInputCommandInteraction, command: string): Promise<ErlcCommandTier | null> {
  if (!interaction.inGuild() || !interaction.guild) {
    await interaction.editReply(asMessageEditOptions(errorContainer("ER:LC", "This command can only be used in a server.")));
    return null;
  }

  const tier = erlcCommandTier(command);

  if (!tier) {
    await interaction.editReply(
      asMessageEditOptions(
        errorContainer(
          "ER:LC",
          `That in-game command is not configured for API use: \`${truncate(commandToken(command), 80) || "unknown"}\`.`
        )
      )
    );
    return null;
  }

  const member = await interaction.guild.members.fetch(interaction.user.id);
  const allowed =
    tier === "coOwner"
      ? canRunErlcCoOwnerCommand(member)
      : tier === "admin"
        ? canRunErlcAdminCommand(member)
        : canRunErlcModCommand(member);

  if (!allowed) {
    await interaction.editReply(
      asMessageEditOptions(noPermissionContainer())
    );
    return null;
  }

  return tier;
}

export const erlcCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("erlc")
    .setDescription("ER:LC API tools.")
    .addSubcommand((subcommand) => subcommand.setName("info").setDescription("Show live ER:LC server information."))
    .addSubcommand((subcommand) => subcommand.setName("players").setDescription("Show live in-game players."))
    .addSubcommand((subcommand) =>
      subcommand
        .setName("player-check")
        .setDescription("Check one in-game player.")
        .addStringOption((option) =>
          option.setName("player").setDescription("Roblox username or user ID.").setMinLength(1).setMaxLength(100).setRequired(true)
        )
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName("vehicles")
        .setDescription("Show spawned vehicles.")
        .addStringOption((option) =>
          option.setName("owner").setDescription("Optional owner username filter.").setMinLength(1).setMaxLength(100)
        )
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName("logs")
        .setDescription("Show ER:LC logs.")
        .addStringOption((option) =>
          option
            .setName("type")
            .setDescription("Which logs to show.")
            .setRequired(true)
            .addChoices(
              { name: "All", value: "all" },
              { name: "Join Logs", value: "join" },
              { name: "Kill Logs", value: "kill" },
              { name: "Command Logs", value: "command" },
              { name: "Mod Calls", value: "modcall" },
              { name: "Emergency Calls", value: "emergency" }
            )
        )
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName("run")
        .setDescription("Run an in-game command through ER:LC API.")
        .addStringOption((option) =>
          option
            .setName("command")
            .setDescription("Example: :h Session is now active.")
            .setMinLength(2)
            .setMaxLength(200)
            .setRequired(true)
        )
    ),
  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const subcommand = interaction.options.getSubcommand();

    try {
      if (subcommand === "run") {
        const command = interaction.options.getString("command", true);
        const tier = await requireErlcRunPermission(interaction, command);

        if (!tier) {
          return;
        }

        const result = await runErlcCommand(command);

        await interaction.editReply(
          asMessageEditOptions(
            payload(
              new ContainerBuilder()
                .addTextDisplayComponents(
                  text(
                    `## In-game Command\n**Status:** ${result}\n**Tier:** ${tierLabel(tier)}\n**Command:** \`${truncate(command, 180)}\``
                  )
                )
            )
          )
        );
        return;
      }

      // Everyone may see the server information.
      if (subcommand !== "info" && !(await requireStaff(interaction))) {
        return;
      }

      if (subcommand === "info") {
        await interaction.editReply(asMessageEditOptions(await infoContainer(interaction.guild)));
        return;
      }

      if (subcommand === "players") {
        const server = await fetchErlcServer({ Players: true });
        await interaction.editReply(asMessageEditOptions(playersContainer(server.Players ?? [])));
        return;
      }

      if (subcommand === "player-check") {
        const query = interaction.options.getString("player", true).toLowerCase();
        const server = await fetchErlcServer({ Players: true });
        const player =
          server.Players?.find((entry) => {
            const parsed = splitPlayer(entry.Player);
            return parsed.name.toLowerCase().includes(query) || parsed.id === query;
          }) ?? null;

        await interaction.editReply(asMessageEditOptions(playerCheckContainer(player, query)));
        return;
      }

      if (subcommand === "vehicles") {
        const owner = interaction.options.getString("owner");
        const server = await fetchErlcServer({ Vehicles: true });
        await interaction.editReply(asMessageEditOptions(vehiclesContainer(server.Vehicles ?? [], owner)));
        return;
      }

      if (subcommand === "logs") {
        const type = interaction.options.getString("type", true) as LogType;
        const server = await fetchErlcServer({
          JoinLogs: type === "all" || type === "join",
          KillLogs: type === "all" || type === "kill",
          CommandLogs: type === "all" || type === "command",
          ModCalls: type === "all" || type === "modcall",
          EmergencyCalls: type === "all" || type === "emergency"
        });

        await interaction.editReply(asMessageEditOptions(logsContainer(server, type)));
        return;
      }

      await interaction.editReply(asMessageEditOptions(errorContainer("ER:LC", "Unknown ER:LC subcommand.")));
    } catch (error) {
      const message = error instanceof Error ? error.message : "The ER:LC API request failed.";
      await interaction.editReply(asMessageEditOptions(errorContainer("ER:LC API", message)));
    }
  }
};
