import {
  activityCheckDetailsHandler,
  activityCheckRespondHandler
} from "../commands/activity-check.js";
import {
  massInfractContinueHandler,
  massInfractStaffHandler,
  massInfractTypeHandler
} from "../commands/massinfract.js";
import {
  massPromotionContinueHandler,
  massPromotionRankHandler,
  massPromotionStaffHandler
} from "../commands/masspromotion.js";
import { banAppealDecisionHandler, banAppealOpenHandler } from "../commands/banAppeals.js";
import { antiNukeRestoreHandler } from "../utils/antiNuke.js";
import { antiRaidEndHandler } from "../utils/antiRaid.js";
import { erlcInfoRefreshHandler } from "../commands/erlc.js";
import { infractionsPageHandler } from "../commands/infractions.js";
import { loaDecisionHandler } from "../commands/loa.js";
import { modLookupPageHandler } from "../commands/modlookup.js";
import { promotionsPageHandler } from "../commands/promotions.js";
import { sessionComponentHandler } from "../commands/sessions.js";
import {
  suggestionAcceptHandler,
  suggestionDenyHandler,
  suggestionDownvoteHandler,
  suggestionUpvoteHandler
} from "../commands/suggestions.js";
import {
  ticketCloseRequestAcceptHandler,
  ticketCloseRequestDenyHandler,
  ticketSelectHandler
} from "../commands/tickets.js";
import type { ComponentHandler } from "./types.js";

export const componentHandlers: ComponentHandler[] = [
  activityCheckDetailsHandler,
  activityCheckRespondHandler,
  antiNukeRestoreHandler,
  antiRaidEndHandler,
  banAppealOpenHandler,
  banAppealDecisionHandler,
  massInfractStaffHandler,
  massInfractTypeHandler,
  massInfractContinueHandler,
  massPromotionStaffHandler,
  massPromotionRankHandler,
  massPromotionContinueHandler,
  erlcInfoRefreshHandler,
  infractionsPageHandler,
  loaDecisionHandler,
  modLookupPageHandler,
  promotionsPageHandler,
  suggestionUpvoteHandler,
  suggestionDownvoteHandler,
  suggestionAcceptHandler,
  suggestionDenyHandler,
  ticketCloseRequestAcceptHandler,
  ticketCloseRequestDenyHandler,
  ticketSelectHandler,
  sessionComponentHandler
];

export const componentHandlerMap = new Map(componentHandlers.map((handler) => [handler.customId, handler]));
