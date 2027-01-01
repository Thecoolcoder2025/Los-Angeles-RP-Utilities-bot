import type { Client, GuildMember } from "discord.js";
import { escapeMarkdown } from "discord.js";
import { activityCheckInfractionType, activityCheckLoaRoleId } from "../config/staffManagement.js";
import {
  claimActivityCheckReminder,
  findActivityChecksWithoutReminder,
  finishActivityCheckReminders,
  type ActivityCheckDocument
} from "../database/activityCheckRepository.js";
import { logger } from "../logger.js";
import { toDiscordTimestamp } from "../utils/discordTime.js";
import { fetchMember, wasPosted } from "./activityCheckInfractions.js";
import { getHighestStaffRank } from "./permissions.js";

const checkIntervalMs = 30_000;
const maxReminderMs = 24 * 60 * 60_000;
// Discord can flag bots that send many DMs at once.
const dmPauseMs = 1_000;

/** The reminder is sent when a quarter of the time is left, but never more than 24 hours before the end. */
export function reminderTime(check: Pick<ActivityCheckDocument, "createdAt" | "endsAt">): number {
  const duration = check.endsAt.getTime() - check.createdAt.getTime();
  return check.endsAt.getTime() - Math.min(duration / 4, maxReminderMs);
}

async function sendReminder(member: GuildMember, check: ActivityCheckDocument): Promise<void> {
  const link = `https://discord.com/channels/${check.guildId}/${check.channelId}/${check.messageId}`;

  await member
    .send({
      content: [
        `You have not responded to staff activity check #${check.caseNumber} yet.`,
        `It ends ${toDiscordTimestamp(check.endsAt, "R")}. Press **Respond** before then, or you will get a ${activityCheckInfractionType}.`,
        `**Activity Check:** ${link}`,
        `**Server:** ${escapeMarkdown(member.guild.name)}`
      ].join("\n"),
      allowedMentions: { parse: [] }
    })
    .catch((error: unknown) => {
      logger.warn("Activity check reminder could not be sent", { userId: member.id, error });
    });
}

export async function remindInactiveStaff(client: Client<true>, check: ActivityCheckDocument): Promise<void> {
  const guild = client.guilds.cache.get(check.guildId);

  if (!guild) {
    return;
  }

  // A deleted message means the check was cancelled.
  if (await wasPosted(guild, check)) {
    const skippedUserIds = new Set([...check.respondedUserIds, ...check.loaUserIds]);

    for (const userId of check.staffUserIds.filter((id) => !skippedUserIds.has(id))) {
      try {
        const member = await fetchMember(guild, userId);

        if (!member || !getHighestStaffRank(member) || member.roles.cache.has(activityCheckLoaRoleId)) {
          continue;
        }

        // False when they responded in the meantime, were already reminded, or the check has ended.
        if (await claimActivityCheckReminder(check.caseNumber, userId)) {
          await sendReminder(member, check);
          await new Promise((resolve) => setTimeout(resolve, dmPauseMs));
        }
      } catch (error) {
        logger.error("Could not remind staff member about activity check", { checkNumber: check.caseNumber, userId, error });
      }
    }
  }

  await finishActivityCheckReminders(check.caseNumber);
}

/** Reminders missed while the bot was off are sent at the next start, if the check is still open. */
export function startActivityCheckReminderTimer(client: Client<true>): void {
  let running = false;

  const check = async (): Promise<void> => {
    if (running) {
      return;
    }

    running = true;

    try {
      for (const activityCheck of await findActivityChecksWithoutReminder(new Date())) {
        if (reminderTime(activityCheck) <= Date.now()) {
          await remindInactiveStaff(client, activityCheck).catch((error: unknown) => {
            logger.error("Could not send activity check reminders", { checkNumber: activityCheck.caseNumber, error });
          });
        }
      }
    } catch (error) {
      logger.error("Could not check activity check reminders", error);
    } finally {
      running = false;
    }
  };

  setInterval(() => void check(), checkIntervalMs);
  void check();
}
