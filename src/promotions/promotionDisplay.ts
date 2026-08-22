import type { Guild } from "discord.js";
import type { PromotionDocument } from "../database/promotionRepository.js";
import { logger } from "../logger.js";
import { asMessageCreateOptions, promotionContainer } from "../utils/containers.js";

export async function sendPromotionLog(
  guild: Guild,
  channelId: string | undefined,
  promotion: PromotionDocument,
  newRankName: string
) {
  if (!channelId) {
    return;
  }

  const channel = await guild.channels.fetch(channelId).catch((error) => {
    logger.warn("Could not fetch promotion log channel", { channelId, error });
    return null;
  });

  if (!channel?.isTextBased()) {
    logger.warn("Configured promotion log channel is not text based", { channelId });
    return;
  }

  await channel
    .send({
      content: `<@${promotion.staffId}>`,
      allowedMentions: {
        parse: [],
        users: [promotion.staffId],
        repliedUser: false
      }
    })
    .catch((error) => {
      logger.warn("Could not send promotion staff ping", {
        channelId,
        caseNumber: promotion.caseNumber,
        staffId: promotion.staffId,
        error
      });
    });

  await channel.send(asMessageCreateOptions(promotionContainer(promotion, newRankName))).catch((error) => {
    logger.warn("Could not send promotion log message", {
      channelId,
      caseNumber: promotion.caseNumber,
      error
    });
  });
}
