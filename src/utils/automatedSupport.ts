import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  MessageFlags,
  StringSelectMenuBuilder,
  TextDisplayBuilder
} from "discord.js";
import { supportQuestions, type SupportQuestion } from "../config/supportQuestions.js";
import type { TicketType } from "../database/ticketRepository.js";

export const supportQuestionPrefix = "support-question";
export const supportTicketPrefix = "support-ticket";
export const supportHelpedId = "support-helped";

function payload(container: ContainerBuilder) {
  return { components: [container], flags: MessageFlags.IsComponentsV2 as const, allowedMentions: { parse: [] } };
}

function text(content: string): TextDisplayBuilder {
  return new TextDisplayBuilder().setContent(`### Automated Support\n\n${content}`);
}

/** The menu with questions. With a question, it also shows the answer. */
export function supportPayload(type: TicketType, chosen?: SupportQuestion) {
  const buttons = new ActionRowBuilder<ButtonBuilder>();

  if (chosen) {
    buttons.addComponents(
      new ButtonBuilder().setCustomId(supportHelpedId).setLabel("This Helped").setStyle(ButtonStyle.Success)
    );
  }

  buttons.addComponents(
    new ButtonBuilder().setCustomId(`${supportTicketPrefix}:${type}`).setLabel("Open Ticket").setStyle(ButtonStyle.Primary)
  );

  return payload(
    new ContainerBuilder()
      .addTextDisplayComponents(
        text(
          chosen
            ? `**${chosen.question}**\n${chosen.answer}`
            : "Choose your question to get an answer right away. If it is not here, press **Open Ticket**."
        )
      )
      .addActionRowComponents(
        new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
          new StringSelectMenuBuilder()
            .setCustomId(`${supportQuestionPrefix}:${type}`)
            .setPlaceholder(chosen ? "Choose another question" : "Choose your question")
            .addOptions(supportQuestions.map(({ id, question }) => ({ label: question, value: id })))
        )
      )
      .addActionRowComponents(buttons)
  );
}

export function supportHelpedPayload() {
  return payload(new ContainerBuilder().addTextDisplayComponents(text("Great! No ticket was opened.")));
}
