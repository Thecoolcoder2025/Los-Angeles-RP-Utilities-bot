import { banAppealDecisionFormHandler, banAppealFormHandler } from "../commands/banAppeals.js";
import { massInfractModalHandler } from "../commands/massinfract.js";
import { massPromotionModalHandler } from "../commands/masspromotion.js";
import { sessionStartOverrideModalHandler } from "../commands/sessions.js";
import { suggestionDecisionModalHandler } from "../commands/suggestions.js";
import { ticketReasonModalHandler } from "../commands/tickets.js";
import type { ModalHandler } from "./types.js";

export const modalHandlers: ModalHandler[] = [
  banAppealFormHandler,
  banAppealDecisionFormHandler,
  massInfractModalHandler,
  massPromotionModalHandler,
  sessionStartOverrideModalHandler,
  suggestionDecisionModalHandler,
  ticketReasonModalHandler
];

export const modalHandlerMap = new Map(modalHandlers.map((handler) => [handler.customId, handler]));
