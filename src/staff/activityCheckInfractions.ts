import { DiscordAPIError, RESTJSONErrorCodes, type Client, type Guild, type GuildMember } from "discord.js";
import { env } from "../config/env.js";
import { activityCheckInfractionType, activityCheckLoaRoleId } from "../config/staffManagement.js";
import {
  claimActivityCheckInfraction,
  finishActivityCheckInfractions,
  releaseActivityCheckInfraction,
  type ActivityCheckDocument
} from "../database/activityCheckRepository.js";
import { createInfraction } from "../database/infractionRepository.js";
import { sendInfractionLog } from "../infractions/infractionEmbeds.js";
import { logger } from "../logger.js";
import { sendInfractionDm } from "../utils/staffNotifications.js";
import { getHighestStaffRank } from "./permissions.js";

const reason = "Did not respond to the activity check.";

export async function fetchMember(guild: Guild, userId: string): Promise<GuildMember | null> {
  try {
    return await guild.members.fetch({ user: userId, force: true });
  } catch (error) {
    if (error instanceof DiscordAPIError && error.code === RESTJSONErrorCodes.UnknownMember) {
      return null;
    }

    throw error;
  }
}

/** False when staff deleted the message to cancel the check, or when it was never posted. */
export async function wasPosted(guild: Guild, check: ActivityCheckDocument): Promise<boolean> {
  if (!check.messageId) {
    return false;
  }

  try {
    const channel = await guild.channels.fetch(check.channelId);

    if (!channel?.isTextBased()) {
      return false;
    }

    await channel.messages.fetch({ message: check.messageId, force: true });
    return true;
  } catch (error) {
    if (
      error instanceof DiscordAPIError &&
      (error.code === RESTJSONErrorCodes.UnknownMessage || error.code === RESTJSONErrorCodes.UnknownChannel)
    ) {
      return false;
    }

    throw error;
  }
}

async function infractMember(client: Client<true>, check: ActivityCheckDocument, member: GuildMember): Promise<void> {
  // Makes sure nobody gets two infractions for the same check, e.g. after a restart.
  if (!(await claimActivityCheckInfraction(check.caseNumber, member.id))) {
    return;
  }

  const infraction = await createInfraction({
    staffId: member.id,
    type: activityCheckInfractionType,
    reason,
    issuerId: client.user.id
  }).catch(async (error: unknown) => {
    await releaseActivityCheckInfraction(check.caseNumber, member.id);
    throw error;
  });

  logger.info("Activity check infraction created", {
    checkNumber: check.caseNumber,
    caseNumber: infraction.caseNumber,
    staffId: member.id
  });
  await sendInfractionLog(member.guild, env.infractionLogChannelId, infraction).catch((error: unknown) => {
    logger.error("Could not post activity check infraction", { caseNumber: infraction.caseNumber, error });
  });
  await sendInfractionDm(member, infraction);
}

/**
 * Infracts staff who did not respond to an ended activity check. Staff on LOA are skipped, both when they
 * were on LOA at the start and when they are at the end. If something fails, it is tried again at the next start.
 */
export async function infractInactiveStaff(client: Client<true>, check: ActivityCheckDocument): Promise<void> {
  const guild = client.guilds.cache.get(check.guildId);

  if (!guild) {
    return;
  }

  if (!(await wasPosted(guild, check))) {
    logger.info("Activity check has no message, so no infractions were given", { checkNumber: check.caseNumber });
    await finishActivityCheckInfractions(check.caseNumber);
    return;
  }

  const skippedUserIds = new Set([...check.respondedUserIds, ...check.loaUserIds]);
  let failed = false;

  for (const userId of check.staffUserIds.filter((id) => !skippedUserIds.has(id))) {
    try {
      const member = await fetchMember(guild, userId);

      if (member && getHighestStaffRank(member) && !member.roles.cache.has(activityCheckLoaRoleId)) {
        await infractMember(client, check, member);
      }
    } catch (error) {
      failed = true;
      logger.error("Could not infract staff member after activity check", { checkNumber: check.caseNumber, userId, error });
    }
  }

  if (!failed) {
    await finishActivityCheckInfractions(check.caseNumber);
  }
}
