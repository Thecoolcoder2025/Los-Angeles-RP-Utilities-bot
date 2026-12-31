import { DiscordAPIError, RESTJSONErrorCodes, type Client } from "discord.js";
import { recordModerationCase } from "../commands/moderation.js";
import {
  deleteTemporaryBan,
  findExpiredTemporaryBans,
  type TemporaryBanDocument
} from "../database/temporaryBanRepository.js";
import { logger } from "../logger.js";

const checkIntervalMs = 30_000;

function isUnknownBan(error: unknown): boolean {
  return error instanceof DiscordAPIError && error.code === RESTJSONErrorCodes.UnknownBan;
}

async function endTemporaryBan(client: Client<true>, temporaryBan: TemporaryBanDocument): Promise<void> {
  const guild = client.guilds.cache.get(temporaryBan.guildId);

  if (!guild) {
    return;
  }

  try {
    const ban = await guild.bans.fetch({ user: temporaryBan.userId, force: true });

    // Someone unbanned the user and banned them again, so this newer ban must stay.
    if (!ban.reason?.includes(temporaryBan.marker)) {
      await deleteTemporaryBan(temporaryBan);
      return;
    }

    await guild.bans.remove(temporaryBan.userId, "The ban time is over.");
  } catch (error) {
    if (!isUnknownBan(error)) {
      throw error;
    }

    // Already unbanned by staff.
    await deleteTemporaryBan(temporaryBan);
    return;
  }

  await deleteTemporaryBan(temporaryBan);
  await recordModerationCase(guild, {
    guildId: guild.id,
    action: "unban",
    userId: temporaryBan.userId,
    moderatorId: client.user.id,
    reason: "The ban time is over.",
    durationMs: null,
    dmSent: null,
    createdAt: new Date()
  });
  logger.info("Temporary ban ended", { userId: temporaryBan.userId });
}

/** Unbans people when their ban time is over. Bans that ended while the bot was off are handled at the next start. */
export function startTemporaryBanTimer(client: Client<true>): void {
  let running = false;

  const check = async (): Promise<void> => {
    if (running) {
      return;
    }

    running = true;

    try {
      for (const temporaryBan of await findExpiredTemporaryBans(new Date())) {
        // One failed unban must not stop the others. It is tried again at the next check.
        await endTemporaryBan(client, temporaryBan).catch((error: unknown) => {
          logger.error("Could not end temporary ban", { userId: temporaryBan.userId, error });
        });
      }
    } catch (error) {
      logger.error("Could not check temporary bans", error);
    } finally {
      running = false;
    }
  };

  setInterval(() => void check(), checkIntervalMs);
  void check();
}
