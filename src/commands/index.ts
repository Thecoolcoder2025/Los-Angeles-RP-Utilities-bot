import type { SlashCommand } from "./types.js";
import { appealBlacklistCommand } from "./appeal-blacklist.js";
import { automodCommand } from "./automod.js";
import { unwarnCommand } from "./unwarn.js";
import { activityCheckCommand } from "./activity-check.js";
import { adminCheckCommand } from "./admin-check.js";
import { afkCommand } from "./afk.js";
import { endAfkCommand } from "./endafk.js";
import { erlcCommand } from "./erlc.js";
import { helpCommand } from "./help.js";
import { infractionAppealCommand } from "./infraction-appeal.js";
import { infractionRevokeCommand } from "./infraction-revoke.js";
import { infractionViewCommand } from "./infraction-view.js";
import { infractionsCommand } from "./infractions.js";
import { infractCommand } from "./infract.js";
import { loaCommand } from "./loa.js";
import { massInfractCommand } from "./massinfract.js";
import { massPromotionCommand } from "./masspromotion.js";
import { mediaPostedCommand } from "./media-posted.js";
import { memberCountCommand } from "./membercount.js";
import { moderationCommands } from "./moderation.js";
import { modLookupCommand } from "./modlookup.js";
import { nickCommand } from "./nick.js";
import { promotionCommand } from "./promotion.js";
import { promotionViewCommand } from "./promotion-view.js";
import { promotionsCommand } from "./promotions.js";
import { retirementCommand } from "./retirement.js";
import { sayCommand } from "./say.js";
import { sessionCommand } from "./sessions.js";
import { shutdownCommand } from "./shutdown.js";
import { suggestionsCommand } from "./suggestions.js";
import {
  claimCommand,
  closeRequestCommand,
  forceCloseCommand,
  moveCommand,
  ticketPanelCommand,
  unclaimCommand,
  userAddCommand,
  userDeleteCommand
} from "./tickets.js";

export const commands: SlashCommand[] = [
  activityCheckCommand,
  adminCheckCommand,
  afkCommand,
  endAfkCommand,
  erlcCommand,
  helpCommand,
  infractCommand,
  massInfractCommand,
  retirementCommand,
  infractionsCommand,
  infractionViewCommand,
  infractionAppealCommand,
  infractionRevokeCommand,
  loaCommand,
  mediaPostedCommand,
  memberCountCommand,
  ...moderationCommands,
  unwarnCommand,
  modLookupCommand,
  automodCommand,
  appealBlacklistCommand,
  nickCommand,
  promotionCommand,
  massPromotionCommand,
  promotionsCommand,
  promotionViewCommand,
  suggestionsCommand,
  ticketPanelCommand,
  moveCommand,
  forceCloseCommand,
  closeRequestCommand,
  claimCommand,
  unclaimCommand,
  userAddCommand,
  userDeleteCommand,
  sessionCommand,
  sayCommand,
  shutdownCommand
];

export const commandMap = new Map(commands.map((command) => [command.data.name, command]));
