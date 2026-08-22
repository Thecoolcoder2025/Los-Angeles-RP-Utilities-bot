import { REST, Routes } from "discord.js";
import { commands } from "./commands/index.js";
import { env } from "./config/env.js";
import { logger } from "./logger.js";

const rest = new REST({ version: "10" }).setToken(env.discordToken);
const body = commands.map((command) => command.data.toJSON());

try {
  const route = env.discordGuildId
    ? Routes.applicationGuildCommands(env.discordClientId, env.discordGuildId)
    : Routes.applicationCommands(env.discordClientId);

  logger.info("Deploying slash commands", {
    scope: env.discordGuildId ? "guild" : "global",
    commandCount: body.length
  });

  await rest.put(route, { body });

  logger.info("Slash commands deployed");
} catch (error) {
  logger.error("Slash command deployment failed", error);
  process.exitCode = 1;
}
