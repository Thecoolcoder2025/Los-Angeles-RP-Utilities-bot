import { GatewayRateLimitError, type Collection, type Guild, type GuildMember } from "discord.js";
import { logger } from "../logger.js";

const maxAttempts = 3;
const loading = new Map<string, Promise<void>>();

async function requestAllMembers(guild: Guild): Promise<void> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await guild.members.fetch();
      return;
    } catch (error) {
      if (!(error instanceof GatewayRateLimitError) || attempt === maxAttempts) {
        throw error;
      }

      const waitMs = error.data.retry_after * 1_000 + 500;
      logger.info("Waiting before loading the member list again", { guildId: guild.id, waitMs });
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
  }
}

/**
 * Use this instead of guild.members.fetch(), because Discord only allows loading the full list about every 30 seconds.
 * discord.js keeps the list up to date once it is loaded, so it is only loaded again when members are missing.
 */
export async function getAllMembers(
  guild: Guild,
  options: { refresh?: boolean } = {}
): Promise<Collection<string, GuildMember>> {
  if (options.refresh || guild.members.cache.size < guild.memberCount) {
    let request = loading.get(guild.id);

    if (!request) {
      request = requestAllMembers(guild).finally(() => loading.delete(guild.id));
      loading.set(guild.id, request);
    }

    await request;
  }

  return guild.members.cache;
}
