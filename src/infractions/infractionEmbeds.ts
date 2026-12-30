import type { Guild } from "discord.js";
import {
  findInfractionLogMessageByCaseNumber,
  setInfractionLogMessage,
  type InfractionDocument
} from "../database/infractionRepository.js";
import { logger } from "../logger.js";
import { asMessageCreateOptions, asMessageEditOptions, infractionContainer } from "../utils/containers.js";

function logContainer(infraction: InfractionDocument) {
  return infractionContainer(infraction, "STAFF INFRACTION", {
    showCaseUpdates: true,
    compactClosedCase: false,
    compactDetails: false,
    showStatus: true
  });
}

export async function sendInfractionLog(guild: Guild, channelId: string | undefined, infraction: InfractionDocument) {
  const storedLogMessage = await findInfractionLogMessageByCaseNumber(infraction.caseNumber);
  const targetChannelId = storedLogMessage?.logChannelId ?? channelId;

  if (!targetChannelId) {
    return;
  }

  const channel = await guild.channels.fetch(targetChannelId).catch((error) => {
    logger.warn("Could not fetch infraction log channel", { channelId: targetChannelId, error });
    return null;
  });

  if (!channel?.isTextBased()) {
    logger.warn("Configured infraction log channel is not text based", { channelId: targetChannelId });
    return;
  }

  if ("messages" in channel && storedLogMessage) {
    const existingMessage = await channel.messages.fetch(storedLogMessage.logMessageId).catch(() => null);

    if (existingMessage) {
      await existingMessage.edit(asMessageEditOptions(logContainer(infraction))).catch((error) => {
        logger.warn("Could not edit existing infraction log message", {
          channelId: targetChannelId,
          messageId: storedLogMessage.logMessageId,
          caseNumber: infraction.caseNumber,
          error
        });
      });
      return;
    }
  }

  if (infraction.status !== "Active") {
    logger.warn("Infraction log update skipped because no log message ID is stored", {
      channelId: targetChannelId,
      caseNumber: infraction.caseNumber,
      status: infraction.status
    });
    return;
  }

  await channel
    .send({
      content: `<@${infraction.staffId}>`,
      allowedMentions: {
        parse: [],
        users: [infraction.staffId],
        repliedUser: false
      }
    })
    .catch((error) => {
      logger.warn("Could not send infraction staff ping", {
        channelId: targetChannelId,
        caseNumber: infraction.caseNumber,
        staffId: infraction.staffId,
        error
      });
    });

  const logMessage = await channel.send(asMessageCreateOptions(logContainer(infraction))).catch((error) => {
    logger.warn("Could not send infraction log message", {
      channelId: targetChannelId,
      caseNumber: infraction.caseNumber,
      error
    });
    return null;
  });

  if (logMessage) {
    await setInfractionLogMessage({
      caseNumber: infraction.caseNumber,
      logChannelId: channel.id,
      logMessageId: logMessage.id
    });

    if (infraction.type === "Retirement") {
      await logMessage.react("\u{1FAE1}").catch((error) => {
        logger.warn("Could not add saluting reaction to retirement log message", {
          channelId: targetChannelId,
          caseNumber: infraction.caseNumber,
          error
        });
      });
    }
  }
}
