import type { MessageComponentInteraction } from "discord.js";

export type ComponentHandler = {
  customId: string;
  match?(customId: string): boolean;
  execute(interaction: MessageComponentInteraction): Promise<void>;
};
