import {
  ContainerBuilder,
  MessageFlags,
  SeparatorBuilder,
  TextDisplayBuilder,
  type Client
} from "discord.js";
import { automodRules, foundershipPingReason, spamReason, weeklyReportChannelId } from "../config/staffManagement.js";
import { findModerationCasesBetween, type ModerationCaseDocument } from "../database/moderationRepository.js";
import { claimWeeklyReport, releaseWeeklyReport } from "../database/weeklyReportRepository.js";
import { logger } from "../logger.js";
import { asMessageCreateOptions } from "./containers.js";
import { toDiscordTimestamp } from "./discordTime.js";
import { timeZoneOffsetMs } from "./loaDate.js";

const checkIntervalMs = 60_000;
const reportHour = 18;

/** The newest Sunday at 18:00 in Denmark that is not after `now`. */
export function lastWeekEnd(now: Date): Date {
  // The UTC fields of this date show the local time.
  const local = new Date(now.getTime() + timeZoneOffsetMs(now));
  const sunday = new Date(
    Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - local.getUTCDay(), reportHour)
  );

  if (sunday > local) {
    sunday.setUTCDate(sunday.getUTCDate() - 7);
  }

  return new Date(sunday.getTime() - timeZoneOffsetMs(sunday));
}

function previousWeekEnd(weekEnd: Date): Date {
  return lastWeekEnd(new Date(weekEnd.getTime() - 1));
}

function reportContainer(cases: ModerationCaseDocument[], botId: string, start: Date, end: Date): ContainerBuilder {
  const totals = [
    { label: "Warnings", action: "warn" },
    { label: "Timeouts", action: "timeout" },
    { label: "Kicks", action: "kick" },
    { label: "Bans", action: "ban" }
  ].map(({ label, action }) => {
    const matching = cases.filter((entry) => entry.action === action);
    const byBot = matching.filter((entry) => entry.moderatorId === botId).length;
    return `**${label}:** ${matching.length} (${byBot} by AutoMod, ${matching.length - byBot} by staff)`;
  });
  const botWarnings = cases.filter((entry) => entry.action === "warn" && entry.moderatorId === botId);
  const rules = [
    ...automodRules,
    { name: "Spam", reason: spamReason },
    { name: "Foundership pings", reason: foundershipPingReason }
  ].map(
    ({ name, reason }) => `**${name}:** ${botWarnings.filter((entry) => entry.reason.startsWith(reason)).length}`
  );
  const sections = [
    `## Weekly Report\n${toDiscordTimestamp(start, "f")} to ${toDiscordTimestamp(end, "f")}`,
    ["### Punishments", ...totals].join("\n"),
    ["### Warnings from AutoMod", ...rules].join("\n")
  ];
  const container = new ContainerBuilder();

  sections.forEach((section, index) => {
    if (index > 0) {
      container.addSeparatorComponents(new SeparatorBuilder());
    }

    container.addTextDisplayComponents(new TextDisplayBuilder().setContent(section));
  });

  return container;
}

async function postWeeklyReport(client: Client<true>): Promise<void> {
  const channel = await client.channels.fetch(weeklyReportChannelId);

  if (!channel?.isSendable() || channel.isDMBased()) {
    throw new Error("The weekly report channel cannot be used.");
  }

  const end = lastWeekEnd(new Date());
  const start = previousWeekEnd(end);

  if (!(await claimWeeklyReport(channel.guild.id, end))) {
    return;
  }

  try {
    const cases = await findModerationCasesBetween(channel.guild.id, start, end);
    await channel.send(
      asMessageCreateOptions({
        components: [reportContainer(cases, client.user.id, start, end)],
        flags: MessageFlags.IsComponentsV2
      })
    );
    logger.info("Weekly report posted", { channelId: channel.id, cases: cases.length });
  } catch (error) {
    await releaseWeeklyReport(channel.guild.id, start);
    throw error;
  }
}

/** Posts a report every Sunday at 18:00. A report missed while the bot was off is posted at the next start. */
export function startWeeklyReport(client: Client<true>): void {
  let running = false;

  const check = async (): Promise<void> => {
    if (running) {
      return;
    }

    running = true;

    try {
      await postWeeklyReport(client);
    } catch (error) {
      logger.error("Could not post the weekly report", { channelId: weeklyReportChannelId, error });
    } finally {
      running = false;
    }
  };

  setInterval(() => void check(), checkIntervalMs);
  void check();
}
