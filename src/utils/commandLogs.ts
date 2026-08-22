import {
  ChannelType,
  type ChatInputCommandInteraction,
  type CommandInteractionOption,
  type MessageComponentInteraction,
  type ModalSubmitInteraction
} from "discord.js";
import { env } from "../config/env.js";
import { findInfractionByCaseNumber } from "../database/infractionRepository.js";
import { logger } from "../logger.js";
import { asMessageCreateOptions, commandUsageLogContainer } from "./containers.js";

type LoggedInteraction = ChatInputCommandInteraction | MessageComponentInteraction | ModalSubmitInteraction;
type LogDetail = { label: string; value: string };

function userList(userIds: string[]): string {
  return userIds.length ? userIds.map((userId) => `<@${userId}> (${userId})`).join("\n") : "None";
}

function roleList(roleIds: string[]): string {
  return roleIds.length ? roleIds.map((roleId) => `<@&${roleId}> (${roleId})`).join("\n") : "None";
}

function formatOptionValue(option: CommandInteractionOption): string {
  if (option.user) {
    return `<@${option.user.id}> (${option.user.id})`;
  }

  if (option.role) {
    return `<@&${option.role.id}> (${option.role.id})`;
  }

  if (option.channel) {
    return `<#${option.channel.id}> (${option.channel.id})`;
  }

  if (option.attachment) {
    return `${option.attachment.name} (${option.attachment.url})`;
  }

  if (option.value !== undefined) {
    return String(option.value);
  }

  if (option.options?.length) {
    return option.options.map((nestedOption) => `${nestedOption.name}: ${formatOptionValue(nestedOption)}`).join("\n");
  }

  return "None";
}

function slashOptionDetails(interaction: ChatInputCommandInteraction): LogDetail[] {
  return interaction.options.data.map((option) => ({
    label: `Option: ${option.name}`,
    value: formatOptionValue(option)
  }));
}

function componentDetails(interaction: MessageComponentInteraction): LogDetail[] {
  if (interaction.isUserSelectMenu()) {
    return [{ label: "Selected Users", value: userList(interaction.values) }];
  }

  if (interaction.isRoleSelectMenu()) {
    return [{ label: "Selected Roles", value: roleList(interaction.values) }];
  }

  if (interaction.isStringSelectMenu()) {
    return [{ label: "Selected Values", value: interaction.values.join(", ") || "None" }];
  }

  if (interaction.isButton()) {
    const details: LogDetail[] = [{ label: "Action", value: "Button pressed" }];
    const [prefix, caseValue, statusValue] = interaction.customId.split(":");

    if (prefix?.startsWith("suggestion-") && caseValue) {
      details.push({ label: "Suggestion Case", value: `#${caseValue}` });
      details.push({ label: "Suggestion Action", value: prefix.replace("suggestion-", "") });
    }

    if (statusValue) {
      details.push({ label: "Decision", value: statusValue });
    }

    return details;
  }

  return [];
}

function modalDetails(interaction: ModalSubmitInteraction): LogDetail[] {
  if (interaction.customId === "massinfract-form") {
    const reason = interaction.fields.getTextInputValue("reason");
    const ranksDown = interaction.fields.getTextInputValue("ranks_down").trim();

    return [
      { label: "Reason", value: reason },
      { label: "Ranks Down", value: ranksDown || "Not provided" }
    ];
  }

  if (interaction.customId === "masspromotion-form") {
    return [{ label: "Reason", value: interaction.fields.getTextInputValue("reason") }];
  }

  if (interaction.customId.startsWith("suggestion-decision-form:")) {
    const [, caseValue, statusValue] = interaction.customId.split(":");

    return [
      { label: "Suggestion Case", value: caseValue ? `#${caseValue}` : "Unknown" },
      { label: "Decision", value: statusValue ?? "Unknown" },
      { label: "Decision Reason", value: interaction.fields.getTextInputValue("reason") }
    ];
  }

  return [];
}

async function commandDetails(interaction: ChatInputCommandInteraction): Promise<LogDetail[]> {
  const details: LogDetail[] = slashOptionDetails(interaction);

  if (interaction.commandName === "infraction-revoke" || interaction.commandName === "infraction-appeal") {
    const caseNumber = interaction.options.getInteger("case");
    const reason = interaction.options.getString("reason");
    const infraction = caseNumber ? await findInfractionByCaseNumber(caseNumber).catch(() => null) : null;

    if (caseNumber) {
      details.push({ label: "Case", value: `#${caseNumber}` });
    }

    if (infraction) {
      details.push({ label: "Staff Member", value: `<@${infraction.staffId}> (${infraction.staffId})` });
    }

    if (reason) {
      details.push({
        label: interaction.commandName === "infraction-revoke" ? "Revocation Reason" : "Appeal Reason",
        value: reason
      });
    }
  }

  return details;
}

async function sendUsageLog(
  interaction: LoggedInteraction,
  commandName: string,
  status: "Completed" | "Failed",
  details: LogDetail[] = []
): Promise<void> {
  if (!env.commandLogChannelId) {
    logger.warn("Command log channel is not configured. Set COMMAND_LOG_CHANNEL_ID in .env.");
    return;
  }

  const channel = await interaction.client.channels.fetch(env.commandLogChannelId).catch((error) => {
    logger.warn("Could not fetch command log channel", {
      channelId: env.commandLogChannelId,
      error
    });
    return null;
  });

  if (!channel?.isTextBased() || channel.type === ChannelType.DM || !("send" in channel)) {
    logger.warn("Configured command log channel is not text based", {
      channelId: env.commandLogChannelId,
      channelType: channel?.type
    });
    return;
  }

  await channel
    .send(
      asMessageCreateOptions(
        commandUsageLogContainer({
          commandName,
          userId: interaction.user.id,
          userTag: interaction.user.tag,
          guildId: interaction.guildId,
          channelId: interaction.channelId,
          interactionId: interaction.id,
          status,
          usedAt: new Date(),
          details
        })
      )
    )
    .catch((error: unknown) => {
      logger.error("Could not send command usage log. Check View Channel and Send Messages permissions.", {
        channelId: env.commandLogChannelId,
        commandName,
        userId: interaction.user.id,
        error
      });
    });
}

export async function sendCommandUsageLog(
  interaction: ChatInputCommandInteraction,
  status: "Completed" | "Failed",
  extraDetails: LogDetail[] = []
): Promise<void> {
  await sendUsageLog(interaction, interaction.commandName, status, [...(await commandDetails(interaction)), ...extraDetails]);
}

export async function sendComponentUsageLog(
  interaction: MessageComponentInteraction,
  status: "Completed" | "Failed"
): Promise<void> {
  await sendUsageLog(interaction, `component:${interaction.customId}`, status, componentDetails(interaction));
}

export async function sendModalUsageLog(
  interaction: ModalSubmitInteraction,
  status: "Completed" | "Failed"
): Promise<void> {
  await sendUsageLog(interaction, `modal:${interaction.customId}`, status, modalDetails(interaction));
}
