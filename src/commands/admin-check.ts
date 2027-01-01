import {
  ContainerBuilder,
  MessageFlags,
  PermissionFlagsBits,
  SeparatorBuilder,
  SlashCommandBuilder,
  TextDisplayBuilder,
  type GuildMember
} from "discord.js";
import { canUseAdminCheck } from "../staff/permissions.js";
import { asMessageEditOptions, errorContainer, noPermissionContainer } from "../utils/containers.js";
import { getAllMembers } from "../utils/members.js";
import type { SlashCommand } from "./types.js";

const title = "Admin Permission Check";
// Discord allows 4000 characters per message, shared by up to three lists.
const maxListLength = 1200;

function text(content: string): TextDisplayBuilder {
  return new TextDisplayBuilder().setContent(content);
}

function list(lines: string[]): string {
  const shown: string[] = [];
  let length = 0;

  for (const line of lines) {
    if (length + line.length + 1 > maxListLength) {
      break;
    }

    shown.push(line);
    length += line.length + 1;
  }

  if (shown.length < lines.length) {
    shown.push(`-# ...and ${lines.length - shown.length} more`);
  }

  return shown.join("\n") || "None";
}

function isAdmin(member: GuildMember): boolean {
  return member.permissions.has(PermissionFlagsBits.Administrator);
}

/** Where the member's admin permission comes from: server ownership and/or roles. */
function adminSources(member: GuildMember): string {
  const roles = [...member.roles.cache.filter((role) => role.permissions.has(PermissionFlagsBits.Administrator)).values()].sort(
    (a, b) => b.comparePositionTo(a)
  );
  const sources = roles.slice(0, 3).map((role) => `<@&${role.id}>`);

  if (roles.length > 3) {
    sources.push(`+${roles.length - 3} more`);
  }

  if (member.id === member.guild.ownerId) {
    sources.unshift("**Server Owner**");
  }

  return sources.join(", ");
}

export const adminCheckCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("admin-check")
    .setDescription("Check who has Administrator permission in the server.")
    .addUserOption((option) =>
      option.setName("user").setDescription("Check only this member. Leave empty to check everyone.").setRequired(false)
    ),
  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    if (!interaction.inGuild() || !interaction.guild) {
      await interaction.editReply(asMessageEditOptions(errorContainer(title, "This command can only be used in a server.")));
      return;
    }

    const { guild } = interaction;
    const issuer = await guild.members.fetch(interaction.user.id);

    if (!canUseAdminCheck(issuer)) {
      await interaction.editReply(asMessageEditOptions(noPermissionContainer()));
      return;
    }

    const container = new ContainerBuilder();
    const targetUser = interaction.options.getUser("user");

    if (targetUser) {
      const target = await guild.members.fetch(targetUser.id).catch(() => null);

      if (!target) {
        await interaction.editReply(asMessageEditOptions(errorContainer(title, "The selected member could not be found in this server.")));
        return;
      }

      container.addTextDisplayComponents(
        text(
          isAdmin(target)
            ? `## ${title}\n<@${target.id}> **has** Administrator permission.\n**From:** ${adminSources(target)}`
            : `## ${title}\n<@${target.id}> does **not** have Administrator permission.`
        )
      );
    } else {
      const members = await getAllMembers(guild);
      const admins = [...members.filter(isAdmin).values()].sort((a, b) => b.roles.highest.comparePositionTo(a.roles.highest));
      const people = admins.filter((member) => !member.user.bot);
      const bots = admins.filter((member) => member.user.bot);
      const roles = [...guild.roles.cache.filter((role) => role.permissions.has(PermissionFlagsBits.Administrator)).values()].sort(
        (a, b) => b.comparePositionTo(a)
      );
      const memberLine = (member: GuildMember) => `<@${member.id}> - ${adminSources(member)}`;

      container
        .addTextDisplayComponents(text(`## ${title}`))
        .addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(
          text(`### Roles with admin (${roles.length})\n${list(roles.map((role) => `<@&${role.id}> - ${role.members.size} ${role.members.size === 1 ? "member" : "members"}`))}`)
        )
        .addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(text(`### Members with admin (${people.length})\n${list(people.map(memberLine))}`))
        .addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(text(`### Bots with admin (${bots.length})\n${list(bots.map(memberLine))}`));
    }

    await interaction.editReply(asMessageEditOptions({ components: [container], flags: MessageFlags.IsComponentsV2 }));
  }
};
