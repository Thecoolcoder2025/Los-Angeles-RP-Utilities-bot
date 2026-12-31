import { ActivityType, Events, type Client, type Guild } from "discord.js";
import { env } from "../config/env.js";
import { logger } from "../logger.js";
import { getAllMembers } from "./members.js";

// Discord limits how often a bot may change status, so many joins at once give one update.
const updateDelayMs = 10_000;
// Corrects the number and sets the status again if the connection was lost for a while.
const refreshIntervalMs = 10 * 60_000;
const switchIntervalMs = 15_000;
const greeting = "Happy New Year \u{1F389}";

/** Switches between "Watching X members" and the greeting. Bots are not counted, same as "Server Members" in /membercount. */
export function startMemberStatus(client: Client<true>): void {
  let pendingUpdate: NodeJS.Timeout | null = null;
  let showGreeting = false;

  const findGuild = (): Guild | undefined =>
    env.discordGuildId ? client.guilds.cache.get(env.discordGuildId) : client.guilds.cache.first();

  const showStatus = (guild: Guild): void => {
    if (showGreeting) {
      client.user.setActivity(greeting, { type: ActivityType.Custom });
      return;
    }

    const count = guild.members.cache.filter((member) => !member.user.bot).size;
    client.user.setActivity(`${count} ${count === 1 ? "member" : "members"}`, { type: ActivityType.Watching });
  };

  const refresh = async (): Promise<void> => {
    const guild = findGuild();

    if (!guild) {
      logger.warn("Member status could not find the server", { guildId: env.discordGuildId });
      return;
    }

    try {
      await getAllMembers(guild, { refresh: true });
      showStatus(guild);
    } catch (error) {
      logger.warn("Could not update member status", { guildId: guild.id, error });
    }
  };

  // discord.js adds and removes members in its list before it sends these events.
  const scheduleUpdate = (guildId: string): void => {
    if (pendingUpdate || guildId !== findGuild()?.id) {
      return;
    }

    pendingUpdate = setTimeout(() => {
      pendingUpdate = null;
      const guild = findGuild();

      if (guild && !showGreeting) {
        showStatus(guild);
      }
    }, updateDelayMs);
  };

  client.on(Events.GuildMemberAdd, (member) => scheduleUpdate(member.guild.id));
  client.on(Events.GuildMemberRemove, (member) => scheduleUpdate(member.guild.id));
  setInterval(() => void refresh(), refreshIntervalMs);
  setInterval(() => {
    const guild = findGuild();
    showGreeting = !showGreeting;

    if (guild) {
      showStatus(guild);
    }
  }, switchIntervalMs);
  void refresh();
}
