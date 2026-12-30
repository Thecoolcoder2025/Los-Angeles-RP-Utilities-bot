import type { Client } from "discord.js";
import { logger } from "../logger.js";

const botDescription = [
  "The official bot for **New York Roleplay | Immersive**.",
  "Join our server: https://discord.gg/AUq8twcdru"
].join("\n");

/** Fills in the bot's "About Me". A description written in the Developer Portal is never overwritten. */
export async function ensureBotDescription(client: Client<true>): Promise<void> {
  const application = await client.application.fetch();

  if (application.description) {
    return;
  }

  await application.edit({ description: botDescription });
  logger.info("Bot description was set");
}
