import type { GuildMember } from "discord.js";
import type { InfractionDocument } from "../database/infractionRepository.js";
import type { PromotionDocument } from "../database/promotionRepository.js";
import { logger } from "../logger.js";
import { asMessageCreateOptions, infractionContainer, infractionStatusDmContainer, promotionContainer } from "./containers.js";

export async function sendInfractionDm(member: GuildMember, infraction: InfractionDocument): Promise<void> {
  const payload =
    infraction.status === "Revoked" || infraction.status === "Appealed"
      ? infractionStatusDmContainer(infraction)
      : infractionContainer(infraction, "STAFF INFRACTION", { showStatus: true });

  await member
    .send(asMessageCreateOptions(payload))
    .catch((error: unknown) => {
      logger.warn("Could not DM infraction notification to staff member", {
        staffId: member.id,
        guildId: member.guild.id,
        caseNumber: infraction.caseNumber,
        error
      });
    });
}

export async function sendPromotionDm(
  member: GuildMember,
  promotion: PromotionDocument,
  newRankName: string
): Promise<void> {
  await member
    .send(asMessageCreateOptions(promotionContainer(promotion, newRankName)))
    .catch((error: unknown) => {
      logger.warn("Could not DM promotion notification to staff member", {
        staffId: member.id,
        guildId: member.guild.id,
        caseNumber: promotion.caseNumber,
        error
      });
    });
}
