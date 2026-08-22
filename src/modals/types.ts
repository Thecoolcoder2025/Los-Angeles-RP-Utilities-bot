import type { ModalSubmitInteraction } from "discord.js";

export type ModalHandler = {
  customId: string;
  match?(customId: string): boolean;
  execute(interaction: ModalSubmitInteraction): Promise<void>;
};
