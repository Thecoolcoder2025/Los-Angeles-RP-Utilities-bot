import { PermissionFlagsBits, type GuildMember, type Role } from "discord.js";
import { env } from "../config/env.js";
import { chainOfCommand, chainOfCommandBypassRoleIds, staffBlacklistRoleId, staffPermissions } from "../config/staffManagement.js";

export type RankResult = {
  name: string;
  roleId: string;
  position: number;
};

type ChainOfCommandCheckResult = {
  allowed: boolean;
  issuerRank: RankResult | null;
  targetRank: RankResult | null;
  reason?: string;
};

export function hasAnyRole(member: GuildMember, roleIds: string[]): boolean {
  const configuredRoleIds = roleIds.filter(Boolean);
  return configuredRoleIds.some((roleId) => member.roles.cache.has(roleId));
}

export function getHighestStaffRank(member: GuildMember): RankResult | null {
  for (let index = chainOfCommand.length - 1; index >= 0; index -= 1) {
    const rank = chainOfCommand[index];

    if (rank?.roleId && member.roles.cache.has(rank.roleId)) {
      return {
        name: rank.name,
        roleId: rank.roleId,
        position: index
      };
    }
  }

  return null;
}

export function canBypassChainOfCommand(member: GuildMember): boolean {
  return hasAnyRole(member, chainOfCommandBypassRoleIds);
}

function canActOnTarget(issuer: GuildMember, target: GuildMember, action: "infract" | "promote" | "moderate"): ChainOfCommandCheckResult {
  const issuerRank = getHighestStaffRank(issuer);
  const targetRank = getHighestStaffRank(target);

  if (canBypassChainOfCommand(issuer)) {
    return { allowed: true, issuerRank, targetRank };
  }

  if (!issuerRank) {
    return {
      allowed: false,
      issuerRank,
      targetRank,
      reason: "Your highest staff rank could not be found in the Chain of Command configuration."
    };
  }

  if (!targetRank) {
    return { allowed: true, issuerRank, targetRank };
  }

  if (issuerRank.position <= targetRank.position) {
    return {
      allowed: false,
      issuerRank,
      targetRank,
      reason: `You cannot ${action} this staff member because their position is equal to or higher than yours.`
    };
  }

  return { allowed: true, issuerRank, targetRank };
}

export function canInfractTarget(issuer: GuildMember, target: GuildMember): ChainOfCommandCheckResult {
  return canActOnTarget(issuer, target, "infract");
}

export const canInfract = canInfractTarget;

export function canIssueInfraction(member: GuildMember): boolean {
  return hasAnyRole(member, staffPermissions.infract) || canBypassChainOfCommand(member);
}

export function canModerateTarget(issuer: GuildMember, target: GuildMember): ChainOfCommandCheckResult {
  // Administrators without a staff rank may still act on members who are not staff.
  if (!getHighestStaffRank(target)) {
    return { allowed: true, issuerRank: getHighestStaffRank(issuer), targetRank: null };
  }

  return canActOnTarget(issuer, target, "moderate");
}

export function canUseModeration(member: GuildMember): boolean {
  return (
    hasAnyRole(member, staffPermissions.moderationAllowedRoles) || member.permissions.has(PermissionFlagsBits.Administrator)
  );
}

export function canManageBanAppeals(member: GuildMember): boolean {
  return (
    hasAnyRole(member, staffPermissions.banAppealAllowedRoles) || member.permissions.has(PermissionFlagsBits.Administrator)
  );
}

/** These people get no automatic warnings, timeouts or bans. */
export function canBypassAutomod(member: GuildMember): boolean {
  return (
    hasAnyRole(member, staffPermissions.automodBypassRoles) || member.permissions.has(PermissionFlagsBits.Administrator)
  );
}

export function canPromoteTarget(issuer: GuildMember, target: GuildMember): ChainOfCommandCheckResult {
  return canActOnTarget(issuer, target, "promote");
}

export function canPromoteToRank(issuer: GuildMember, newRankRoleId: string): {
  allowed: boolean;
  issuerRank: RankResult | null;
  newRank: RankResult | null;
  reason?: string;
} {
  const issuerRank = getHighestStaffRank(issuer);
  const newRankIndex = chainOfCommand.findIndex((rank) => rank.roleId === newRankRoleId);
  const newRank = newRankIndex === -1 ? null : { ...chainOfCommand[newRankIndex]!, position: newRankIndex };

  if (canBypassChainOfCommand(issuer)) {
    return { allowed: true, issuerRank, newRank };
  }

  if (!issuerRank) {
    return {
      allowed: false,
      issuerRank,
      newRank,
      reason: "Your highest staff rank could not be found in the Chain of Command configuration."
    };
  }

  if (!newRank) {
    return {
      allowed: false,
      issuerRank,
      newRank,
      reason: "The selected new rank could not be found in the Chain of Command configuration."
    };
  }

  if (issuerRank.position <= newRank.position) {
    return {
      allowed: false,
      issuerRank,
      newRank,
      reason: "You cannot promote a staff member to a rank that is equal to or higher than yours."
    };
  }

  return { allowed: true, issuerRank, newRank };
}

export function canIssuePromotion(member: GuildMember): boolean {
  return hasAnyRole(member, staffPermissions.promotionAllowedRoles) || canBypassChainOfCommand(member);
}

export function canIssueMassPromotion(member: GuildMember): boolean {
  return hasAnyRole(member, staffPermissions.massPromotionAllowedRoles) || canBypassChainOfCommand(member);
}

export function canViewPromotions(member: GuildMember): boolean {
  return hasAnyRole(member, staffPermissions.promotionViewAllowedRoles);
}

export function canIssueMassInfraction(member: GuildMember): boolean {
  return (
    hasAnyRole(member, [...staffPermissions.massInfractAllowedRoles, ...staffPermissions.massInfract]) ||
    canBypassChainOfCommand(member)
  );
}

export function canViewInfractions(member: GuildMember): boolean {
  return hasAnyRole(member, staffPermissions.viewInfractions);
}

export function canAppealInfraction(member: GuildMember): boolean {
  return hasAnyRole(member, staffPermissions.appealInfractions);
}

export function canRevokeInfraction(member: GuildMember): boolean {
  return hasAnyRole(member, staffPermissions.revokeInfractions);
}

export function canManageNicknames(member: GuildMember): boolean {
  return hasAnyRole(member, staffPermissions.nicknameAllowedRoles) || canBypassChainOfCommand(member);
}

export function canManageAfk(member: GuildMember): boolean {
  return hasAnyRole(member, staffPermissions.afkManagementAllowedRoles) || canBypassChainOfCommand(member);
}

export function canManageTickets(member: GuildMember): boolean {
  return hasAnyRole(member, staffPermissions.ticketManagementAllowedRoles) || canBypassChainOfCommand(member);
}

export function isCommandBlacklisted(member: GuildMember): boolean {
  return hasAnyRole(member, [staffBlacklistRoleId]);
}

export function canUseSayCommand(member: GuildMember): boolean {
  return hasAnyRole(member, staffPermissions.sayAllowedRoles);
}

export function canDecideSuggestions(member: GuildMember): boolean {
  return hasAnyRole(member, staffPermissions.suggestionDecisionAllowedRoles);
}

export function canUseMediaPosted(member: GuildMember): boolean {
  return hasAnyRole(member, staffPermissions.mediaPostedAllowedRoles);
}

export function canUseActivityCheck(member: GuildMember): boolean {
  return hasAnyRole(member, staffPermissions.activityCheckAllowedRoles);
}

export function canManageLoa(member: GuildMember): boolean {
  return hasAnyRole(member, staffPermissions.loaManagementAllowedRoles);
}

export function canUseAdminCheck(member: GuildMember): boolean {
  return hasAnyRole(member, staffPermissions.adminCheckAllowedRoles);
}

export function canManageSessions(member: GuildMember): boolean {
  return hasAnyRole(member, env.sessionManagerRoleIds) || canUseBoeSessions(member);
}

export function canUseBoeSessions(member: GuildMember): boolean {
  return hasAnyRole(member, env.boeRoleIds);
}

/** The ER:LC lookups: players, player-check, vehicles and logs. */
export function canViewErlcServer(member: GuildMember): boolean {
  return getHighestStaffRank(member) !== null || canManageSessions(member);
}

export function canRunErlcModCommand(member: GuildMember): boolean {
  return hasAnyRole(member, staffPermissions.erlcModCommandAllowedRoles) || canBypassChainOfCommand(member);
}

export function canRunErlcAdminCommand(member: GuildMember): boolean {
  return hasAnyRole(member, staffPermissions.erlcAdminCommandAllowedRoles) || canBypassChainOfCommand(member);
}

export function canRunErlcCoOwnerCommand(member: GuildMember): boolean {
  return hasAnyRole(member, staffPermissions.erlcCoOwnerCommandAllowedRoles) || canUseBoeSessions(member) || canBypassChainOfCommand(member);
}

export function roleDisplayName(role: Role | null | undefined, fallbackRoleId: string): string {
  return role?.name ?? `Unknown Role (${fallbackRoleId})`;
}
