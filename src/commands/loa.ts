import {
  ContainerBuilder,
  MessageFlags,
  SeparatorBuilder,
  SlashCommandBuilder,
  TextDisplayBuilder,
  type ChatInputCommandInteraction,
  type Guild,
  type GuildMember
} from "discord.js";
import type { ComponentHandler } from "../components/types.js";
import { activityCheckLoaRoleId } from "../config/staffManagement.js";
import { changeLoaStatus, findActiveLoas, findLoa, findOpenLoa } from "../database/loaRepository.js";
import { logger } from "../logger.js";
import {
  addLoaRole,
  endActiveLoa,
  fetchLoaMember,
  loaDecisionPrefix,
  postLoa,
  removeLoaRole,
  sendLoaDm,
  updateLoaMessage
} from "../staff/loa.js";
import { applyLoaNickname, restoreLoaNickname } from "../staff/loaNicknames.js";
import { canManageLoa, getHighestStaffRank } from "../staff/permissions.js";
import {
  asMessageEditOptions,
  confirmationContainer,
  errorContainer,
  noPermissionContainer
} from "../utils/containers.js";
import { toDiscordTimestamp } from "../utils/discordTime.js";
import { parseLoaEnd } from "../utils/loaDate.js";
import { getAllMembers } from "../utils/members.js";
import type { SlashCommand } from "./types.js";

const title = "Leave of Absence";
const invalidDate = "Write the end date like `31/01/2027`, `7d` or `2w`. It must be in the future and at most 1 year away.";
const endDateDescription = "When the leave ends. Example: 31/01/2027 (day/month/year), 7d or 2w.";
// Discord allows 4000 characters of text in one message.
const maxListLength = 3500;

type CommandInput = { interaction: ChatInputCommandInteraction; guild: Guild; member: GuildMember };

function deny({ interaction }: CommandInput, description: string) {
  return interaction.editReply(asMessageEditOptions(errorContainer(title, description)));
}

function confirm({ interaction }: CommandInput, message: string) {
  return interaction.editReply(asMessageEditOptions(confirmationContainer(message)));
}

function hasLoaRole(member: GuildMember): boolean {
  return member.roles.cache.has(activityCheckLoaRoleId);
}

async function request(input: CommandInput): Promise<void> {
  const { interaction, guild, member } = input;
  const endsAt = parseLoaEnd(interaction.options.getString("end_date", true));

  if (!endsAt) {
    await deny(input, invalidDate);
    return;
  }

  const openLoa = await findOpenLoa(guild.id, member.id);

  if (openLoa || hasLoaRole(member)) {
    await deny(
      input,
      openLoa?.status === "Pending"
        ? "You already have a request waiting for an answer. Use /loa end to cancel it."
        : "You are already on LOA. Use /loa end to end it."
    );
    return;
  }

  await postLoa(guild, {
    guildId: guild.id,
    userId: member.id,
    reason: interaction.options.getString("reason", true),
    status: "Pending",
    createdAt: new Date(),
    endsAt
  });
  await confirm(input, "Your LOA request has been sent.");
}

async function forceStart(input: CommandInput): Promise<void> {
  const { interaction, guild, member } = input;
  const user = interaction.options.getUser("user", true);
  const endsAt = parseLoaEnd(interaction.options.getString("end_date", true));

  if (!endsAt) {
    await deny(input, invalidDate);
    return;
  }

  const target = await fetchLoaMember(guild, user.id);

  if (!target) {
    await deny(input, "The selected member could not be found in this server.");
    return;
  }

  if (!getHighestStaffRank(target)) {
    await deny(input, "Only staff members can be put on LOA.");
    return;
  }

  const openLoa = await findOpenLoa(guild.id, user.id);

  if (openLoa || hasLoaRole(target)) {
    await deny(
      input,
      openLoa?.status === "Pending"
        ? "This member already has a request waiting for an answer. Accept or deny it in the LOA channel."
        : "This member is already on LOA."
    );
    return;
  }

  await addLoaRole(target, `LOA started by ${interaction.user.tag}`);

  let caseNumber: number;

  try {
    ({ caseNumber } = await postLoa(guild, {
      guildId: guild.id,
      userId: user.id,
      reason: interaction.options.getString("reason", true),
      status: "Active",
      createdAt: new Date(),
      endsAt,
      decidedBy: member.id
    }));
  } catch (error) {
    // Without a saved LOA the role would never be removed.
    await target.roles.remove(activityCheckLoaRoleId, "LOA could not be saved").catch(() => undefined);
    throw error;
  }

  await applyLoaNickname(target, caseNumber);
  await confirm(input, `<@${user.id}> has been put on LOA.`);
  await sendLoaDm(target, `You have been put on LOA until ${toDiscordTimestamp(endsAt)}.`);
}

/** Used by both /loa end and /loa forceend. */
async function end(input: CommandInput, userId: string): Promise<void> {
  const { guild, member } = input;
  const isOwn = userId === member.id;
  const loa = await findOpenLoa(guild.id, userId);

  if (loa?.status === "Pending" && isOwn) {
    const cancelled = await changeLoaStatus(loa.caseNumber, "Pending", { status: "Cancelled" });

    if (!cancelled) {
      await deny(input, "Your request has just been answered. Try again.");
      return;
    }

    await updateLoaMessage(guild, cancelled);
    await confirm(input, "Your LOA request has been cancelled.");
    return;
  }

  if (loa?.status === "Active") {
    await endActiveLoa(guild, loa, member.id);
  } else {
    // Someone may have been given the role by hand.
    const target = await fetchLoaMember(guild, userId);

    if (!target || !hasLoaRole(target)) {
      await deny(input, isOwn ? "You are not on LOA." : "This member is not on LOA.");
      return;
    }

    await removeLoaRole(target, "LOA ended");
    await restoreLoaNickname(target, undefined);
  }

  await confirm(input, isOwn ? "Your LOA has ended. Welcome back!" : `<@${userId}> is no longer on LOA.`);
}

async function showActive({ interaction, guild }: CommandInput): Promise<void> {
  const loas = await findActiveLoas(guild.id);
  const savedUserIds = new Set(loas.map((loa) => loa.userId));
  const roleOnly = (await getAllMembers(guild)).filter((member) => hasLoaRole(member) && !savedUserIds.has(member.id));
  const entries = [
    ...loas.map(
      (loa) =>
        `<@${loa.userId}> \u2022 LOA #${loa.caseNumber}\n**Back:** ${toDiscordTimestamp(loa.endsAt)} (${toDiscordTimestamp(loa.endsAt, "R")})\n**Reason:** ${loa.reason.length > 150 ? `${loa.reason.slice(0, 147)}...` : loa.reason}`
    ),
    ...roleOnly.map((member) => `<@${member.id}>\n**Back:** No end date. The role was given by hand.`)
  ];
  const shown: string[] = [];

  for (const entry of entries) {
    if (shown.join("\n\n").length + entry.length > maxListLength) {
      break;
    }

    shown.push(entry);
  }

  if (shown.length < entries.length) {
    shown.push(`-# And ${entries.length - shown.length} more.`);
  }

  const container = new ContainerBuilder()
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(`## Staff on LOA\n**Total:** ${entries.length}`))
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(shown.join("\n\n") || "Nobody is on LOA."));

  await interaction.editReply(asMessageEditOptions({ components: [container], flags: MessageFlags.IsComponentsV2 }));
}

export const loaCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName("loa")
    .setDescription("Manage leave of absence.")
    .addSubcommand((subcommand) =>
      subcommand
        .setName("request")
        .setDescription("Request a leave of absence.")
        .addStringOption((option) =>
          option.setName("end_date").setDescription(endDateDescription).setMaxLength(20).setRequired(true)
        )
        .addStringOption((option) =>
          option.setName("reason").setDescription("Why you need leave.").setMinLength(3).setMaxLength(1000).setRequired(true)
        )
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName("forcestart")
        .setDescription("Put a member on leave without a request from them.")
        .addUserOption((option) => option.setName("user").setDescription("The staff member.").setRequired(true))
        .addStringOption((option) =>
          option.setName("end_date").setDescription(endDateDescription).setMaxLength(20).setRequired(true)
        )
        .addStringOption((option) =>
          option.setName("reason").setDescription("The reason.").setMinLength(3).setMaxLength(1000).setRequired(true)
        )
    )
    .addSubcommand((subcommand) =>
      subcommand.setName("end").setDescription("End your own leave now and come back early.")
    )
    .addSubcommand((subcommand) =>
      subcommand
        .setName("forceend")
        .setDescription("End a member's leave now.")
        .addUserOption((option) => option.setName("user").setDescription("The staff member.").setRequired(true))
    )
    .addSubcommand((subcommand) =>
      subcommand.setName("active").setDescription("Everyone currently on leave, and when they are back.")
    ),
  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    if (!interaction.inGuild() || !interaction.guild) {
      await interaction.editReply(asMessageEditOptions(errorContainer(title, "This command can only be used in a server.")));
      return;
    }

    const { guild } = interaction;
    const member = await guild.members.fetch({ user: interaction.user.id, force: true });
    const input = { interaction, guild, member };
    const subcommand = interaction.options.getSubcommand();
    const isForStaff = subcommand === "request" || subcommand === "end";

    if (isForStaff ? !getHighestStaffRank(member) : !canManageLoa(member)) {
      await interaction.editReply(asMessageEditOptions(noPermissionContainer()));
      return;
    }

    try {
      switch (subcommand) {
        case "request":
          await request(input);
          break;
        case "forcestart":
          await forceStart(input);
          break;
        case "end":
          await end(input, member.id);
          break;
        case "forceend":
          await end(input, interaction.options.getUser("user", true).id);
          break;
        case "active":
          await showActive(input);
          break;
      }
    } catch (error) {
      logger.error("LOA command failed", { subcommand, userId: member.id, error });
      await deny(input, "The action could not be completed. Check the server log for details.");
    }
  }
};

export const loaDecisionHandler: ComponentHandler = {
  customId: loaDecisionPrefix,
  match: (customId) => customId.startsWith(`${loaDecisionPrefix}:`),
  async execute(interaction) {
    if (!interaction.isButton() || !interaction.guild) {
      return;
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const { guild } = interaction;
    const deny = (description: string) => interaction.editReply(asMessageEditOptions(errorContainer(title, description)));

    if (!canManageLoa(await guild.members.fetch({ user: interaction.user.id, force: true }))) {
      await interaction.editReply(asMessageEditOptions(noPermissionContainer()));
      return;
    }

    const [, decision, caseValue] = interaction.customId.split(":");
    const loa = await findLoa(guild.id, Number(caseValue));

    if (loa?.status !== "Pending") {
      await deny("This request has already been answered.");
      return;
    }

    const accepted = decision === "accept";
    const member = await fetchLoaMember(guild, loa.userId);

    if (accepted && (!member || !getHighestStaffRank(member))) {
      await deny("This person is not staff anymore, so the request cannot be accepted. You can deny it.");
      return;
    }

    if (accepted && loa.endsAt <= new Date()) {
      await deny("The end date has already passed.");
      return;
    }

    // Changed before the role is given, so two people cannot answer the same request.
    const updated = await changeLoaStatus(loa.caseNumber, "Pending", {
      status: accepted ? "Active" : "Denied",
      decidedBy: interaction.user.id
    });

    if (!updated) {
      await deny("This request has already been answered.");
      return;
    }

    if (accepted && member) {
      try {
        await addLoaRole(member, `LOA #${loa.caseNumber} accepted by ${interaction.user.tag}`);
      } catch (error) {
        logger.error("Could not give LOA role", { caseNumber: loa.caseNumber, error });
        await changeLoaStatus(loa.caseNumber, "Active", { status: "Pending" });
        await deny("The LOA role could not be given, so the request is still waiting. Check the server log for details.");
        return;
      }
    }

    if (accepted && member) {
      await applyLoaNickname(member, loa.caseNumber);
    }

    await updateLoaMessage(guild, updated);
    await interaction.editReply(
      asMessageEditOptions(confirmationContainer(`<@${loa.userId}>'s LOA has been ${accepted ? "accepted" : "denied"}.`))
    );

    if (member) {
      await sendLoaDm(
        member,
        accepted
          ? `Your LOA request has been accepted. Your LOA ends ${toDiscordTimestamp(loa.endsAt)}.`
          : "Your LOA request has been denied."
      );
    }
  }
};
