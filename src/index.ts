import dns from "node:dns";
import { Client, Events, GatewayIntentBits, MessageFlags } from "discord.js";
import { restoreActivityCheckTimers } from "./commands/activity-check.js";
import { startActivityCheckReminderTimer } from "./staff/activityCheckReminders.js";
import { ensureAppealPanel } from "./commands/banAppeals.js";
import { commandMap } from "./commands/index.js";
import { componentHandlerMap } from "./components/index.js";
import { env } from "./config/env.js";
import { clearAfk, findAfk, findAfkStatuses } from "./database/afkRepository.js";
import { mongo } from "./database/mongo.js";
import { logger } from "./logger.js";
import { modalHandlerMap } from "./modals/index.js";
import { startLoaTimer } from "./staff/loa.js";
import { restoreAfkNickname } from "./staff/afkNicknames.js";
import { isCommandBlacklisted } from "./staff/permissions.js";
import {
  afkNoticeContainer,
  afkClearedContainer,
  asMessageCreateOptions,
  asMessageCreateOptionsWithUserMentions,
  asMessageEditOptions,
  errorContainer
} from "./utils/containers.js";
import { startAntiNuke } from "./utils/antiNuke.js";
import { startAntiRaid } from "./utils/antiRaid.js";
import { startAutomod } from "./utils/automod.js";
import { ensureBotDescription } from "./utils/botDescription.js";
import { sendCommandUsageLog, sendComponentUsageLog, sendModalUsageLog } from "./utils/commandLogs.js";
import { startMemberStatus } from "./utils/memberStatus.js";
import { startTemporaryBanTimer } from "./utils/temporaryBans.js";
import { startWeeklyReport } from "./utils/weeklyReport.js";
import { startWelcomeMessages } from "./utils/welcome.js";

dns.setDefaultResultOrder("ipv4first");

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.GuildMembers, GatewayIntentBits.AutoModerationExecution, GatewayIntentBits.MessageContent, GatewayIntentBits.GuildModeration]
});

client.once(Events.ClientReady, (readyClient) => {
  logger.info("Discord bot is ready", {
    username: readyClient.user.tag,
    clientId: readyClient.user.id,
    commandLogChannelId: env.commandLogChannelId ?? "not configured"
  });

  startMemberStatus(readyClient);
  startAntiNuke(readyClient);
  startAntiRaid(readyClient);
  startWelcomeMessages(readyClient);
  startAutomod(readyClient);
  void ensureAppealPanel(readyClient).catch((error) => {
    logger.error("Could not post the ban appeal button", error);
  });
  startWeeklyReport(readyClient);
  startTemporaryBanTimer(readyClient);
  startLoaTimer(readyClient);

  void ensureBotDescription(readyClient).catch((error) => {
    logger.error("Could not set the bot description", error);
  });

  startActivityCheckReminderTimer(readyClient);
  void restoreActivityCheckTimers(readyClient).catch((error) => {
    logger.error("Could not restore activity check timers", error);
  });
});

client.on(Events.MessageCreate, async (message) => {
  if (!message.guild || message.author.bot) {
    return;
  }

  try {
    const afkStatus = await findAfk(message.guild.id, message.author.id);

    if (afkStatus) {
      const member = message.member ?? (await message.guild.members.fetch(message.author.id));
      await restoreAfkNickname(member, afkStatus.previousNickname);
      await clearAfk(message.guild.id, message.author.id);
      await message.reply({
        content: `<@${message.author.id}>`,
        allowedMentions: {
          parse: [],
          users: [message.author.id],
          repliedUser: false
        }
      });
      await message.channel.send(
        asMessageCreateOptions(afkClearedContainer({ reason: afkStatus.reason, createdAt: afkStatus.createdAt }))
      );
    }

    const mentionedUserIds = message.mentions.users
      .filter((user) => user.id !== message.author.id && !user.bot)
      .map((user) => user.id);

    if (mentionedUserIds.length === 0) {
      return;
    }

    const afkStatuses = await findAfkStatuses(message.guild.id, mentionedUserIds);

    if (afkStatuses.length > 0) {
      await message.reply(
        asMessageCreateOptionsWithUserMentions(
          afkNoticeContainer({
            statuses: afkStatuses,
            notifiedUserId: message.author.id
          }),
          [message.author.id]
        )
      );
    }
  } catch (error) {
    logger.error("Unhandled message event error", error);
    await message.reply(asMessageCreateOptions(errorContainer("Bot Error", "An unexpected error occurred. Check the server log for details.")));
  }
});

client.on(Events.InteractionCreate, async (interaction) => {
  if (interaction.isMessageComponent()) {
    const handler =
      componentHandlerMap.get(interaction.customId) ??
      [...componentHandlerMap.values()].find((componentHandler) => componentHandler.match?.(interaction.customId));

    if (!handler) {
      logger.warn("Received unknown component interaction", { customId: interaction.customId });
      return;
    }

    let componentStatus: "Completed" | "Failed" = "Completed";

    try {
      logger.info("Executing component interaction", {
        customId: interaction.customId,
        userId: interaction.user.id,
        guildId: interaction.guildId
      });

      await handler.execute(interaction);
    } catch (error) {
      componentStatus = "Failed";
      logger.error("Unhandled component error", error);

      const errorPayload = errorContainer("Bot Error", "An unexpected error occurred. Check the server log for details.");

      if (interaction.deferred || interaction.replied) {
        await interaction.editReply(asMessageEditOptions(errorPayload));
        return;
      }

      await interaction.reply({
        ...asMessageCreateOptions(errorPayload),
        flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2
      });
    } finally {
      await sendComponentUsageLog(interaction, componentStatus);
    }

    return;
  }

  if (interaction.isModalSubmit()) {
    const handler =
      modalHandlerMap.get(interaction.customId) ??
      [...modalHandlerMap.values()].find((modalHandler) => modalHandler.match?.(interaction.customId));

    if (!handler) {
      logger.warn("Received unknown modal submit", { customId: interaction.customId });
      return;
    }

    let modalStatus: "Completed" | "Failed" = "Completed";

    try {
      logger.info("Executing modal submit", {
        customId: interaction.customId,
        userId: interaction.user.id,
        guildId: interaction.guildId
      });

      await handler.execute(interaction);
    } catch (error) {
      modalStatus = "Failed";
      logger.error("Unhandled modal error", error);

      const errorPayload = errorContainer("Bot Error", "An unexpected error occurred. Check the server log for details.");

      if (interaction.deferred || interaction.replied) {
        await interaction.editReply(asMessageEditOptions(errorPayload));
        return;
      }

      await interaction.reply({
        ...asMessageCreateOptions(errorPayload),
        flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2
      });
    } finally {
      await sendModalUsageLog(interaction, modalStatus);
    }

    return;
  }

  if (!interaction.isChatInputCommand()) {
    return;
  }

  if (interaction.inGuild() && interaction.guild) {
    const member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);

    if (member && isCommandBlacklisted(member)) {
      await interaction.reply({
        ...asMessageCreateOptions(
          errorContainer("COMMAND BLACKLIST", "You are blacklisted from using bot commands.")
        ),
        flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2
      });
      await sendCommandUsageLog(interaction, "Failed", [
        { label: "Blocked By", value: "Command Blacklist" },
        { label: "Blacklist Role", value: "1535989259922579496" }
      ]);
      return;
    }
  }

  const command = commandMap.get(interaction.commandName);

  if (!command) {
    logger.warn("Received unknown command", { commandName: interaction.commandName });
    await interaction.reply({
      ...asMessageCreateOptions(errorContainer("Command", "Unknown command.")),
      flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2
    });
    return;
  }

  let commandStatus: "Completed" | "Failed" = "Completed";

  try {
    logger.info("Executing command", {
      commandName: interaction.commandName,
      userId: interaction.user.id,
      guildId: interaction.guildId
    });

    await command.execute(interaction);
  } catch (error) {
    commandStatus = "Failed";
    logger.error("Unhandled command error", error);

    const errorPayload = errorContainer("Bot Error", "An unexpected error occurred. Check the server log for details.");

    if (interaction.deferred || interaction.replied) {
      await interaction.editReply(asMessageEditOptions(errorPayload));
      return;
    }

    await interaction.reply({
      ...asMessageCreateOptions(errorPayload),
      flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2
    });
  } finally {
    await sendCommandUsageLog(interaction, commandStatus);
  }
});

async function shutdown(signal: NodeJS.Signals): Promise<void> {
  logger.info("Shutdown signal received", { signal });

  try {
    client.destroy();
    await mongo.close();
    process.exit(0);
  } catch (error) {
    logger.error("Shutdown failed", error);
    process.exit(1);
  }
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

process.on("unhandledRejection", (reason) => {
  logger.error("Unhandled promise rejection", reason);
});

process.on("uncaughtException", (error) => {
  logger.error("Uncaught exception", error);
  process.exit(1);
});

try {
  logger.info("Starting Discord bot");
  await mongo.connect();
  await client.login(env.discordToken);
} catch (error) {
  logger.error("Startup failed", error);
  await mongo.close();
  process.exit(1);
}
